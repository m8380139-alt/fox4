// Pure logic (no Electron) so it can be tested with plain Node.
const fs = require('node:fs');
const path = require('node:path');
const backend = require('./backends/shadps4');

const DEFAULTS = { emulatorPath: '', gameFolders: [], pcGames: [], fullscreen: true, showFps: false, highPriority: false, sound: true };

// Keep only known keys with the expected types; the file on disk may be edited or broken.
function cleanConfig(raw) {
  const out = structuredClone(DEFAULTS);
  if (!raw || typeof raw !== 'object') return out;
  if (typeof raw.emulatorPath === 'string') out.emulatorPath = raw.emulatorPath;
  if (Array.isArray(raw.gameFolders)) out.gameFolders = [...new Set(raw.gameFolders.filter((f) => typeof f === 'string' && f))];
  if (Array.isArray(raw.pcGames)) {
    out.pcGames = raw.pcGames
      .filter((g) => g && ['id', 'title', 'exe'].every((k) => typeof g[k] === 'string' && g[k]))
      .map((g) => ({ id: g.id, title: g.title, exe: g.exe, icon: typeof g.icon === 'string' ? g.icon : null }));
  }
  for (const k of ['fullscreen', 'showFps', 'highPriority', 'sound']) if (typeof raw[k] === 'boolean') out[k] = raw[k];
  return out;
}

function loadConfig(file) {
  try { return cleanConfig(JSON.parse(fs.readFileSync(file, 'utf8'))); } catch { return cleanConfig(null); }
}

function saveConfig(file, config) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(cleanConfig(config), null, 2));
}

// The name typed by the user, or the file name when it is left empty.
function gameTitle(title, exe) {
  const typed = typeof title === 'string' ? title.trim().slice(0, 80) : '';
  return typed || path.parse(exe).name;
}

// Looks at each chosen folder and its direct subfolders.
function scanGames(folders, engine = backend) {
  const games = new Map();
  for (const folder of folders) {
    let dirs;
    try {
      dirs = [folder, ...fs.readdirSync(folder, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !/-(UPDATE|patch)$/i.test(d.name))
        .map((d) => path.join(folder, d.name))];
    } catch { continue; }
    for (const dir of dirs) {
      const game = engine.readGame(dir);
      if (game) games.set(game.id, game);
    }
  }
  return [...games.values()].sort((a, b) => a.title.localeCompare(b.title));
}

module.exports = { DEFAULTS, cleanConfig, loadConfig, saveConfig, scanGames, gameTitle };
