'use strict';
// Ultracode for Claude sessions: "ultracode": true in ~/.claude/settings.json, which Claude applies to
// every new session on this machine (the Agents window's Claude harness included).
// Effort is not handled here: the Agents window's own model menu ("High ›") already sets it per session.

const { updateSettings, readSettingsSafe } = require('./login');

function getControls(dir) {
    return { ultracode: readSettingsSafe(dir).ultracode === true };
}

function setUltracode(on, dir) {
    updateSettings(s => {
        if (on) s.ultracode = true; else delete s.ultracode;
    }, dir);
}

module.exports = { getControls, setUltracode };
