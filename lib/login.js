'use strict';
// One-click Claude subscription login for the VS Code Agents window.
//   1. runs `claude setup-token` in an invisible console (VS Code's own node-pty), so the user only sees
//      Claude's sign-in page in the browser, and reads the long-lived token from its output
//   2. writes it to the "env" block of ~/.claude/settings.json as CLAUDE_CODE_OAUTH_TOKEN, which the
//      Claude harness reads no matter how VS Code was started (see microsoft/vscode#350538)
//   3. restarts VS Code's local agent host so the Claude harness re-checks the login

const vscode = require('vscode');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const TOKEN_VAR = 'CLAUDE_CODE_OAUTH_TOKEN';
const TOKEN_RE = /sk-ant-oat\d+-[A-Za-z0-9_-]{20,}/;
const LEGACY_DPAPI_FILE = path.join(process.env.LOCALAPPDATA || path.join(os.homedir(), 'AppData', 'Local'), 'ClaudeVSCode', 'oauth-token.dpapi');

function claudeDir() {
    return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

function settingsFile(dir = claudeDir()) {
    return path.join(dir, 'settings.json');
}

// ---------- ~/.claude/settings.json ----------

function readSettings(file) {
    let text;
    try {
        text = fs.readFileSync(file, 'utf8');
    } catch (err) {
        if (err.code === 'ENOENT') return {};
        throw err;
    }
    text = text.replace(/^﻿/, '');
    if (!text.trim()) return {};
    const parsed = JSON.parse(text); // throws on invalid JSON: never overwrite a file we can't read
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`${file} is not a JSON object`);
    return parsed;
}

function writeSettings(file, settings) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    const backup = file + '.before-claude-agents-launcher';
    if (fs.existsSync(file) && !fs.existsSync(backup)) fs.copyFileSync(file, backup);
    const tmp = `${file}.${process.pid}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(settings, null, 2) + '\n', { encoding: 'utf8', mode: 0o600 });
    fs.renameSync(tmp, file);
}

/** True when ~/.claude/settings.json carries a subscription token. */
function hasLogin(dir) {
    try {
        const v = readSettings(settingsFile(dir)).env?.[TOKEN_VAR];
        return typeof v === 'string' && TOKEN_RE.test(v);
    } catch {
        return false;
    }
}

function writeLogin(token, dir) {
    if (!TOKEN_RE.test(token)) throw new Error('Not a Claude subscription token');
    const file = settingsFile(dir);
    const s = readSettings(file);
    if (s.env !== undefined && (typeof s.env !== 'object' || Array.isArray(s.env))) throw new Error(`"env" in ${file} is not an object`);
    s.env = { ...(s.env || {}), [TOKEN_VAR]: token };
    writeSettings(file, s);
}

function removeLogin(dir) {
    const file = settingsFile(dir);
    const s = readSettings(file);
    let changed = false;
    if (s.env && TOKEN_VAR in s.env) {
        delete s.env[TOKEN_VAR];
        if (Object.keys(s.env).length === 0) delete s.env;
        writeSettings(file, s);
        changed = true;
    }
    return changed;
}

// ---------- obtaining the token ----------

/** The Claude Code binary: VS Code's own downloaded Agent SDK copy (newest), else `claude` on PATH. */
function findClaudeExe() {
    if (process.platform === 'win32') {
        const appData = process.env.APPDATA || path.join(os.homedir(), 'AppData', 'Roaming');
        const arch = process.arch === 'arm64' ? 'win32-arm64' : 'win32-x64';
        for (const product of ['Code', 'Code - Insiders']) {
            const base = path.join(appData, product, 'agent-host', 'sdk-cache', 'claude');
            let versions = [];
            try { versions = fs.readdirSync(base).sort((a, b) => b.localeCompare(a, undefined, { numeric: true })); } catch { continue; }
            for (const v of versions) {
                const exe = path.join(base, v, arch, 'node_modules', '@anthropic-ai', `claude-agent-sdk-${arch}`, 'claude.exe');
                if (fs.existsSync(exe)) return exe;
            }
        }
    }
    const names = process.platform === 'win32' ? ['claude.exe', 'claude.cmd'] : ['claude'];
    for (const dir of (process.env.PATH || '').split(path.delimiter)) {
        for (const name of names) {
            const p = path.join(dir, name);
            if (dir && fs.existsSync(p)) return p;
        }
    }
    return undefined;
}

/** Strips terminal escape codes and ALL whitespace (Ink positions text with cursor moves, so spaces are unreliable). */
function flatten(raw) {
    return raw
        .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
        .replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, '')
        .replace(/\x1b[@-_]/g, '')
        .replace(/\s+/g, '');
}

/** Pulls the token out of raw console output. */
function extractToken(raw) {
    const flat = flatten(raw);
    const start = flat.lastIndexOf('YourOAuthtoken');
    const scope = start >= 0 ? flat.slice(start) : flat;
    const end = scope.indexOf('Storethistoken');
    const m = TOKEN_RE.exec(end >= 0 ? scope.slice(0, end) : scope);
    return m ? m[0] : undefined;
}

/** The manual sign-in link Claude shows under "Browser didn't open?". */
function extractSignInUrl(raw) {
    const m = /https:\/\/[a-z.]*claude\.(?:com|ai)\/[A-Za-z0-9/._-]*oauth\/authorize\?[A-Za-z0-9%&=._~:/?-]*?&state=[A-Za-z0-9_-]{43}/.exec(flatten(raw));
    return m ? m[0] : undefined;
}

/** Loads node-pty from VS Code's own installation (the library VS Code's terminals use). */
function loadPty() {
    const root = vscode.env.appRoot;
    for (const p of [path.join(root, 'node_modules.asar', 'node-pty'), path.join(root, 'node_modules', 'node-pty')]) {
        try { return require(p); } catch { /* try next */ }
    }
    return undefined;
}

/**
 * Runs `claude setup-token` in an invisible console and resolves with the token.
 * Claude opens its sign-in page in the browser itself; the only thing the user does is sign in.
 *   ui.onSignInUrl(url)  the manual sign-in link, for a "page didn't open?" fallback
 *   ui.codeNeeded()      resolves with the code the browser shows if the automatic return fails
 * Resolves undefined when cancelled; rejects with the last lines of output on failure.
 */
function obtainToken(exe, cancel, ui = {}) {
    const pty = loadPty();
    if (!pty) return Promise.reject(new Error("VS Code's terminal library could not be loaded"));
    return new Promise((resolve, reject) => {
        const env = { ...process.env };
        delete env.ELECTRON_RUN_AS_NODE;
        let proc;
        try {
            proc = pty.spawn(exe, ['setup-token'], { name: 'xterm-256color', cols: 400, rows: 60, cwd: os.homedir(), env });
        } catch (err) {
            reject(err);
            return;
        }
        let raw = '';
        let cancelled = false;
        let urlSent = false;
        const timeout = setTimeout(() => { cancelled = true; proc.kill(); }, 15 * 60 * 1000);
        const cancelSub = cancel?.onCancellationRequested(() => { cancelled = true; proc.kill(); });
        if (ui.codeNeeded) {
            ui.codeNeeded().then(code => {
                if (code && !cancelled) proc.write(code.trim() + '\r');
            }, () => { /* ignore */ });
        }
        proc.onData(d => {
            raw += d;
            if (raw.length > 4_000_000) raw = raw.slice(-500_000);
            if (!urlSent && ui.onSignInUrl) {
                const url = extractSignInUrl(raw);
                if (url) { urlSent = true; ui.onSignInUrl(url); }
            }
        });
        proc.onExit(() => {
            clearTimeout(timeout);
            cancelSub?.dispose();
            const token = extractToken(raw);
            if (token) return resolve(token);
            if (cancelled) return resolve(undefined);
            const text = raw
                .replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '')
                .replace(/\x1b\[[0-9;?]*[ -\/]*[@-~]/g, ' ')
                .replace(/[^\x20-\x7e\n]/g, ' ')
                .replace(/https:\/\/\S+/g, '<link>');
            const tail = text.split(/\r?\n/).map(l => l.replace(/\s+/g, ' ').trim()).filter(Boolean).slice(-2).join(' / ');
            reject(new Error(`sign-in did not finish${tail ? ` (${tail.slice(0, 300)})` : ''}`));
        });
    });
}

/** Token saved by version 0.2.x (Windows DPAPI file), if any. */
function readLegacyToken() {
    if (process.platform !== 'win32' || !fs.existsSync(LEGACY_DPAPI_FILE)) return Promise.resolve(undefined);
    const script = "$s = (Get-Content -LiteralPath $env:CAL_FILE -Raw).Trim() | ConvertTo-SecureString; $b = [Runtime.InteropServices.Marshal]::SecureStringToBSTR($s); try { [Console]::Out.Write([Runtime.InteropServices.Marshal]::PtrToStringBSTR($b)) } finally { [Runtime.InteropServices.Marshal]::ZeroFreeBSTR($b) }";
    return new Promise(resolve => {
        const env = { ...process.env, CAL_FILE: LEGACY_DPAPI_FILE };
        delete env.ELECTRON_RUN_AS_NODE;
        cp.execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', script], { env, windowsHide: true }, (err, stdout) => {
            const t = String(stdout || '').trim();
            resolve(!err && TOKEN_RE.test(t) ? t : undefined);
        });
    });
}

function deleteLegacyFiles() {
    const dir = path.dirname(LEGACY_DPAPI_FILE);
    for (const f of ['oauth-token.dpapi', 'launch-vscode.ps1']) {
        try { fs.unlinkSync(path.join(dir, f)); } catch { /* none */ }
    }
    try { fs.rmdirSync(dir); } catch { /* not empty or missing */ }
}

/** Read-modify-write of ~/.claude/settings.json (keeps every other key; refuses files it can't parse). */
function updateSettings(mutate, dir) {
    const file = settingsFile(dir);
    const s = readSettings(file);
    mutate(s);
    if (s.env && typeof s.env === 'object' && Object.keys(s.env).length === 0) delete s.env;
    writeSettings(file, s);
}

function readSettingsSafe(dir) {
    try { return readSettings(settingsFile(dir)); } catch { return {}; }
}

module.exports = {
    updateSettings, readSettingsSafe,
    hasLogin, writeLogin, removeLogin, findClaudeExe, extractToken, extractSignInUrl, obtainToken,
    readLegacyToken, deleteLegacyFiles, settingsFile, TOKEN_VAR,
};
