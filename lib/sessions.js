'use strict';
// Finds the Claude Code sessions that belong to a workspace folder.
// Claude Code stores each session as ~/.claude/projects/<encoded folder path>/<sessionId>.jsonl,
// where the folder path has every character other than A-Z, a-z and 0-9 replaced by '-'.

const fs = require('fs');
const os = require('os');
const path = require('path');

const DAY_MS = 24 * 60 * 60 * 1000;

function claudeConfigDir() {
    return process.env.CLAUDE_CONFIG_DIR || path.join(os.homedir(), '.claude');
}

function encodeFolder(fsPath) {
    return fsPath.replace(/[^A-Za-z0-9]/g, '-');
}

/** Returns the project directories under ~/.claude/projects that match a folder (case-insensitive on Windows). */
function findProjectDirs(folderFsPath, projectsRoot) {
    const root = projectsRoot || path.join(claudeConfigDir(), 'projects');
    const wanted = encodeFolder(folderFsPath);
    const caseInsensitive = process.platform === 'win32' || process.platform === 'darwin';
    let names;
    try {
        names = fs.readdirSync(root, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
    } catch {
        return [];
    }
    return names
        .filter(n => (caseInsensitive ? n.toLowerCase() === wanted.toLowerCase() : n === wanted))
        .map(n => path.join(root, n));
}

/**
 * Lists the folder's sessions, newest first: { id, file, modified (ms) }.
 * Only top-level .jsonl files count; subagent transcripts live in subfolders.
 */
function listSessions(folderFsPath, projectsRoot) {
    const sessions = [];
    for (const dir of findProjectDirs(folderFsPath, projectsRoot)) {
        let entries;
        try {
            entries = fs.readdirSync(dir, { withFileTypes: true });
        } catch {
            continue;
        }
        for (const e of entries) {
            if (!e.isFile() || !e.name.endsWith('.jsonl')) continue;
            const file = path.join(dir, e.name);
            try {
                const st = fs.statSync(file);
                if (st.size === 0) continue;
                sessions.push({ id: e.name.slice(0, -'.jsonl'.length), file, modified: st.mtimeMs });
            } catch {
                // file vanished between readdir and stat
            }
        }
    }
    sessions.sort((a, b) => b.modified - a.modified);
    return sessions;
}

// Values of VS Code's chat.agentSessions.showExternal setting, narrowest first, with the age each one shows.
const SHOW_EXTERNAL_WINDOWS = [
    { value: 'none', maxAgeMs: -1 },
    { value: 'recent', maxAgeMs: 7 * DAY_MS }, // at most 2 sessions
    { value: 'last24Hours', maxAgeMs: DAY_MS },
    { value: 'last7Days', maxAgeMs: 7 * DAY_MS },
    { value: 'last30Days', maxAgeMs: 30 * DAY_MS },
];
// The Agents window never discovers external sessions older than this, whatever the setting says.
const AGENT_HOST_MAX_AGE_MS = 30 * DAY_MS;

/** How many of the sessions the given showExternal value hides (only counting ones the Agents window could show at all). */
function hiddenBySetting(sessions, showExternal, now) {
    const t = now ?? Date.now();
    const eligible = sessions.filter(s => t - s.modified <= AGENT_HOST_MAX_AGE_MS);
    const win = SHOW_EXTERNAL_WINDOWS.find(w => w.value === showExternal) ?? SHOW_EXTERNAL_WINDOWS[3];
    if (win.value === 'recent') return Math.max(0, eligible.length - 2);
    return eligible.filter(s => t - s.modified > win.maxAgeMs).length;
}

module.exports = { encodeFolder, findProjectDirs, listSessions, hiddenBySetting, AGENT_HOST_MAX_AGE_MS, DAY_MS };
