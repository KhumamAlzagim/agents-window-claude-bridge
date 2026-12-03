'use strict';
// Effort and Ultracode for Claude sessions, stored where Claude reads them on every session start:
//   effort    -> env.CLAUDE_CODE_EFFORT_LEVEL in ~/.claude/settings.json (overrides the effort a host passes)
//   ultracode -> "ultracode": true in ~/.claude/settings.json
// Both apply to every Claude Code session on this machine, not only the Agents window.

const { updateSettings, readSettingsSafe } = require('./login');

const EFFORT_VAR = 'CLAUDE_CODE_EFFORT_LEVEL';

const EFFORT_LEVELS = [
    { id: 'low', label: 'Low', detail: 'Fastest replies, light reasoning' },
    { id: 'medium', label: 'Medium', detail: 'Balanced speed and reasoning' },
    { id: 'high', label: 'High', detail: 'Thorough reasoning (Claude\'s usual default)' },
    { id: 'xhigh', label: 'Extra high', detail: 'Deeper reasoning for hard problems' },
    { id: 'max', label: 'Max', detail: 'Most reasoning; slowest and uses the most of your plan' },
];

function getControls(dir) {
    const s = readSettingsSafe(dir);
    const effort = s.env?.[EFFORT_VAR];
    return {
        effort: EFFORT_LEVELS.some(l => l.id === effort) ? effort : undefined, // undefined = the session's own choice
        ultracode: s.ultracode === true,
    };
}

/** level undefined removes the override, so the Agents window's own effort picker applies again. */
function setEffort(level, dir) {
    if (level !== undefined && !EFFORT_LEVELS.some(l => l.id === level)) throw new Error(`Unknown effort level: ${level}`);
    updateSettings(s => {
        if (level === undefined) {
            if (s.env) delete s.env[EFFORT_VAR];
        } else {
            s.env = { ...(s.env || {}), [EFFORT_VAR]: level };
        }
    }, dir);
}

function setUltracode(on, dir) {
    updateSettings(s => {
        if (on) s.ultracode = true; else delete s.ultracode;
    }, dir);
}

/** "●●●○○" style meter, like Claude Code's effort slider. */
function effortMeter(level) {
    const i = EFFORT_LEVELS.findIndex(l => l.id === level);
    return EFFORT_LEVELS.map((_, k) => (k === i ? '●' : '○')).join(' ');
}

module.exports = { EFFORT_LEVELS, getControls, setEffort, setUltracode, effortMeter };
