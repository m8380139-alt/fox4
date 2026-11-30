// Pure logic (no Electron) so it can be tested with plain Node.
const fs = require('node:fs');
const path = require('node:path');

const DEFAULTS = { emulatorPath: '', gameFolders: [], fullscreen: true, showFps: false, highPriority: false, sound: true };

// Keep only known keys with the expected types; the file on disk may be edited or broken.
function cleanConfig(raw) {
  const out = structuredClone(DEFAULTS);
  if (!raw || typeof raw !== 'object') return out;
  if (typeof raw.emulatorPath === 'string') out.emulatorPath = raw.emulatorPath;
  if (Array.isArray(raw.gameFolders)) out.gameFolders = [...new Set(raw.gameFolders.filter((f) => typeof f === 'string' && f))];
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

// Reads the string entries of a PS4 param.sfo file. Returns {} if the file is invalid.
function parseSfo(buf) {
  const out = {};
  if (buf.length < 20 || buf.readUInt32BE(0) !== 0x00505346) return out;
  const keys = buf.readUInt32LE(8), data = buf.readUInt32LE(12), count = buf.readUInt32LE(16);
  for (let i = 0; i < count; i++) {
    const e = 20 + i * 16;
    if (e + 16 > buf.length) break;
    const format = buf.readUInt16LE(e + 2);
    if (format !== 0x0204 && format !== 0x0004) continue;
    const keyStart = keys + buf.readUInt16LE(e);
    const keyEnd = buf.indexOf(0, keyStart);
    const start = data + buf.readUInt32LE(e + 12);
    const end = start + buf.readUInt32LE(e + 4);
    if (keyStart >= buf.length || keyEnd < 0 || end > buf.length) continue;
    out[buf.toString('utf8', keyStart, keyEnd)] = buf.toString('utf8', start, end).replace(/\0+$/, '');
  }
  return out;
}

// A game is a folder with eboot.bin. Returns null for anything else.
function readGame(dir) {
  const eboot = path.join(dir, 'eboot.bin');
  if (!fs.existsSync(eboot)) return null;
  let info = {};
  try { info = parseSfo(fs.readFileSync(path.join(dir, 'sce_sys', 'param.sfo'))); } catch { /* optional */ }
  const icon = path.join(dir, 'sce_sys', 'icon0.png');
  return {
    id: dir,
    title: info.TITLE || path.basename(dir),
    serial: info.TITLE_ID || '',
    eboot,
    icon: fs.existsSync(icon) ? icon : null,
  };
}

// Looks at each chosen folder and its direct subfolders.
function scanGames(folders) {
  const games = new Map();
  for (const folder of folders) {
    let dirs;
    try {
      dirs = [folder, ...fs.readdirSync(folder, { withFileTypes: true })
        .filter((d) => d.isDirectory() && !/-(UPDATE|patch)$/i.test(d.name))
        .map((d) => path.join(folder, d.name))];
    } catch { continue; }
    for (const dir of dirs) {
      const game = readGame(dir);
      if (game) games.set(game.id, game);
    }
  }
  return [...games.values()].sort((a, b) => a.title.localeCompare(b.title));
}

function launchArgs(config, game) {
  const args = ['-g', game.eboot, '-f', String(config.fullscreen)];
  if (config.showFps) args.push('--show-fps');
  return args;
}

module.exports = { DEFAULTS, cleanConfig, loadConfig, saveConfig, parseSfo, scanGames, launchArgs };
