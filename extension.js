'use strict';
const vscode = require('vscode');
const path = require('path');
const os = require('os');
const { listSessions, hiddenBySetting, AGENT_HOST_MAX_AGE_MS } = require('./lib/sessions');
const login = require('./lib/login');
const controls = require('./lib/controls');

const CMD = {
    open: 'claudeAgentsLauncher.openWorkspaceSessions',
    showAll: 'claudeAgentsLauncher.showAllWorkspaceSessions',
    setup: 'claudeAgentsLauncher.setupLogin',
    signOut: 'claudeAgentsLauncher.removeLogin',
    ultracode: 'claudeAgentsLauncher.toggleUltracode',
};
const SHOW_EXTERNAL = 'chat.agentSessions.showExternal';
const NEVER_ASK_KEY = 'claudeAgentsLauncher.neverAskVisibility';
const RESTART_AGENT_HOST = 'workbench.action.chat.restartLocalAgentHost';

let statusItem;

// ---------- sessions ----------

function workspaceFolders() {
    return (vscode.workspace.workspaceFolders ?? []).filter(f => f.uri.scheme === 'file');
}

function workspaceSessions() {
    return workspaceFolders().flatMap(f => listSessions(f.uri.fsPath));
}

async function ensureVisibility(context, sessions, { force } = {}) {
    const cfg = vscode.workspace.getConfiguration();
    const hidden = hiddenBySetting(sessions, cfg.get(SHOW_EXTERNAL, 'last7Days'));
    if (hidden === 0) return;
    const mode = vscode.workspace.getConfiguration('claudeAgentsLauncher').get('adjustSettings', 'ask');
    if (!force && (mode === 'never' || context.globalState.get(NEVER_ASK_KEY))) return;
    if (!force && mode === 'ask') {
        const pick = await vscode.window.showInformationMessage(
            `${hidden} of this folder's Claude sessions are older than the Agents window shows. Show sessions from the last 30 days?`,
            { modal: true, detail: `Sets ${SHOW_EXTERNAL} to "last30Days" in your user settings.` },
            'Show Them', 'Not Now', 'Never Ask'
        );
        if (pick === undefined) throw new vscode.CancellationError();
        if (pick === 'Never Ask') await context.globalState.update(NEVER_ASK_KEY, true);
        if (pick !== 'Show Them') return;
    }
    try {
        await cfg.update(SHOW_EXTERNAL, 'last30Days', vscode.ConfigurationTarget.Global);
    } catch (err) {
        vscode.window.showWarningMessage(`Could not change ${SHOW_EXTERNAL}: ${err?.message ?? err}`);
    }
}

async function openAgentsWindow() {
    try {
        await vscode.commands.executeCommand('workbench.action.openWorkspaceInAgentsWindow');
    } catch {
        await vscode.commands.executeCommand('workbench.action.openAgentsWindow');
    }
}

// ---------- login ----------

async function restartAgentHost() {
    try {
        await vscode.commands.executeCommand(RESTART_AGENT_HOST);
        return true;
    } catch {
        return false;
    }
}

async function finishLogin(message) {
    refreshStatus();
    const restarted = await restartAgentHost();
    if (restarted) {
        const pick = await vscode.window.showInformationMessage(`${message} Your Claude models are now in the Agents window.`, 'Open Agents Window');
        if (pick) await openAgentsWindow();
    } else {
        vscode.window.showInformationMessage(`${message} Restart VS Code once to see your Claude models in the Agents window.`);
    }
}

async function setupLogin() {
    const exe = login.findClaudeExe();
    if (!exe) {
        const pick = await vscode.window.showErrorMessage(
            'Claude Code is not downloaded yet. In the Agents window, pick the Claude harness for a new session once (VS Code downloads Claude then), and try again.',
            'Open Agents Window'
        );
        if (pick) await openAgentsWindow();
        return;
    }
    let token;
    try {
        token = await vscode.window.withProgress({
            location: vscode.ProgressLocation.Notification,
            title: 'Sign in to Claude on the page that opened in your browser…',
            cancellable: true,
        }, (_progress, cancel) => {
            let signInUrl;
            let finished = false;
            let provideCode;
            const codePromise = new Promise(r => { provideCode = r; });
            // Fallback for when the browser didn't open, or Claude's page shows a code to paste.
            const helpTimer = setTimeout(async () => {
                if (finished) return;
                const pick = await vscode.window.showInformationMessage(
                    'Still signing in to Claude. Did the page not open, or does it show a code?',
                    'Open Sign-In Page', 'Enter Code'
                );
                if (finished || !pick) return;
                if (pick === 'Open Sign-In Page' && signInUrl) await vscode.env.openExternal(vscode.Uri.parse(signInUrl));
                const code = await vscode.window.showInputBox({
                    title: 'Claude sign-in',
                    prompt: 'After you sign in, Claude\'s page shows a code. Paste it here.',
                    ignoreFocusOut: true,
                });
                if (!finished) provideCode(code);
            }, 30000);
            return login.obtainToken(exe, cancel, {
                onSignInUrl: url => { signInUrl = url; },
                codeNeeded: () => codePromise,
            }).finally(() => { finished = true; clearTimeout(helpTimer); });
        });
    } catch (err) {
        vscode.window.showErrorMessage(`Claude login failed: ${err?.message ?? err}`, 'Try Again')
            .then(p => p && setupLogin());
        return;
    }
    if (!token) return; // cancelled
    try {
        login.writeLogin(token);
    } catch (err) {
        vscode.window.showErrorMessage(`Could not save your Claude login to ${login.settingsFile()}: ${err?.message ?? err}`);
        return;
    }
    await finishLogin('Signed in to Claude.');
}

/** Move a login saved by version 0.2.x (encrypted file + launcher) into ~/.claude/settings.json. */
async function migrateLegacyLogin() {
    if (login.hasLogin()) { login.deleteLegacyFiles(); return; }
    const token = await login.readLegacyToken();
    if (!token) return;
    try {
        login.writeLogin(token);
        login.deleteLegacyFiles();
        await finishLogin('Your saved Claude login is now active.');
    } catch (err) {
        vscode.window.showWarningMessage(`Could not move your saved Claude login: ${err?.message ?? err}`);
    }
}

/** When there is no Claude login, explain and offer the one action that fixes it. */
async function offerLoginFix() {
    const pick = await vscode.window.showWarningMessage(
        'Claude in the Agents window has no models until you sign in with your Claude subscription.',
        { modal: true, detail: 'Sign in once on Claude\'s page in your browser. Nothing to copy or paste.' },
        'Sign In to Claude', 'Open Agents Window Anyway'
    );
    if (pick === 'Sign In to Claude') { await setupLogin(); return 'handled'; }
    return pick === 'Open Agents Window Anyway' ? 'continue' : 'cancelled';
}

function hasCredential() {
    return login.hasLogin() || !!process.env.CLAUDE_CODE_OAUTH_TOKEN || !!process.env.ANTHROPIC_API_KEY;
}

// ---------- Ultracode ----------
// The Agents window's model menu only draws effort and context-size options, so Ultracode can't
// appear there. Until VS Code adds it, this command toggles "ultracode" in ~/.claude/settings.json,
// which Claude applies to every new session (including the Agents window's Claude harness).

async function toggleUltracode() {
    const on = !controls.getControls().ultracode;
    try {
        controls.setUltracode(on);
    } catch (err) {
        vscode.window.showErrorMessage(`Could not change Ultracode: ${err?.message ?? err}`);
        return;
    }
    vscode.window.showInformationMessage(on
        ? 'Ultracode is on for new Claude sessions (Agents window and other Claude Code apps on this PC).'
        : 'Ultracode is off.');
}
// ---------- status bar ----------

function refreshStatus() {
    if (!statusItem) return;
    if (!vscode.workspace.getConfiguration('claudeAgentsLauncher').get('showStatusBar', true)) {
        statusItem.hide();
        return;
    }
    const sessions = workspaceSessions();
    const recent = sessions.filter(s => Date.now() - s.modified <= AGENT_HOST_MAX_AGE_MS);
    const signedIn = hasCredential();
    statusItem.text = `$(agent) Agents${recent.length ? ` (${recent.length})` : ''}${signedIn ? '' : ' $(warning)'}`;
    statusItem.backgroundColor = signedIn ? undefined : new vscode.ThemeColor('statusBarItem.warningBackground');
    const md = new vscode.MarkdownString(undefined, true);
    md.isTrusted = { enabledCommands: [CMD.setup] };
    md.appendMarkdown('**Open this folder in the Agents window**\n\n');
    if (workspaceFolders().length) {
        md.appendMarkdown(`Claude Code sessions here: ${sessions.length} (${recent.length} from the last 30 days, the most the Agents window shows)\n\n`);
    }
    md.appendMarkdown(signedIn
        ? '$(check) Signed in to Claude'
        : `$(warning) Not signed in to Claude. [Sign In](command:${CMD.setup})`);
    statusItem.tooltip = md;
    statusItem.show();
}

// ---------- activation ----------

function activate(context) {
    statusItem = vscode.window.createStatusBarItem('claudeAgentsLauncher.status', vscode.StatusBarAlignment.Left, 50);
    statusItem.name = 'Claude Sessions in Agents Window';
    statusItem.command = CMD.open;
    context.subscriptions.push(statusItem);

    const reg = (id, fn) => context.subscriptions.push(vscode.commands.registerCommand(id, fn));

    reg(CMD.open, async () => {
        if (!hasCredential()) {
            const r = await offerLoginFix();
            if (r !== 'continue') return;
        }
        try {
            await ensureVisibility(context, workspaceSessions());
        } catch (err) {
            if (err instanceof vscode.CancellationError) return;
            vscode.window.showWarningMessage(`Opening the Agents window anyway: ${err?.message ?? err}`);
        }
        await openAgentsWindow();
    });
    reg(CMD.showAll, async () => {
        await context.globalState.update(NEVER_ASK_KEY, undefined);
        await ensureVisibility(context, workspaceSessions(), { force: true });
        vscode.window.showInformationMessage('The Agents window now shows Claude sessions from the last 30 days.');
    });
    reg(CMD.setup, setupLogin);
    reg(CMD.ultracode, toggleUltracode);
    reg(CMD.signOut, async () => {
        const ok = await vscode.window.showWarningMessage(
            'Sign out of Claude for the Agents window?',
            { modal: true, detail: `Removes ${login.TOKEN_VAR} from ${login.settingsFile()}. You can also revoke the token at claude.ai.` },
            'Sign Out'
        );
        if (ok !== 'Sign Out') return;
        try {
            login.removeLogin();
            login.deleteLegacyFiles();
        } catch (err) {
            vscode.window.showErrorMessage(`Could not sign out: ${err?.message ?? err}`);
            return;
        }
        refreshStatus();
        await restartAgentHost();
        vscode.window.showInformationMessage('Signed out of Claude.');
    });

    // Keep the status bar current: new sessions, and logins changed outside VS Code.
    const claude = vscode.Uri.file(path.join(os.homedir(), '.claude'));
    let timer;
    const debounced = () => { clearTimeout(timer); timer = setTimeout(refreshStatus, 1000); };
    for (const glob of ['projects/*/*.jsonl', 'settings.json']) {
        const w = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(claude, glob));
        w.onDidCreate(debounced); w.onDidChange(debounced); w.onDidDelete(debounced);
        context.subscriptions.push(w);
    }
    context.subscriptions.push({ dispose: () => clearTimeout(timer) });
    context.subscriptions.push(vscode.workspace.onDidChangeWorkspaceFolders(refreshStatus));
    context.subscriptions.push(vscode.workspace.onDidChangeConfiguration(e => {
        if (e.affectsConfiguration('claudeAgentsLauncher')) refreshStatus();
    }));
    refreshStatus();
    migrateLegacyLogin().catch(() => { /* reported inside */ });
}

function deactivate() {}

module.exports = { activate, deactivate };
