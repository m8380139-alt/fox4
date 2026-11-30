// PS4 backend: runs games with shadPS4. See docs/ARCHITECTURE.md for the backend contract.
const fs = require('node:fs');
const path = require('node:path');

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

function launchArgs(config, game) {
  const args = ['-g', game.eboot, '-f', String(config.fullscreen)];
  if (config.showFps) args.push('--show-fps');
  return args;
}

// The file picked by the user wins; otherwise use the copy shipped inside Fox4. Returns '' if neither exists.
function findEmulator(custom, resourcesDir) {
  if (custom && fs.existsSync(custom)) return custom;
  const bundled = path.join(resourcesDir, 'shadps4', 'shadPS4.exe');
  return fs.existsSync(bundled) ? bundled : '';
}

module.exports = { id: 'shadps4', name: 'shadPS4', console: 'PS4', parseSfo, readGame, launchArgs, findEmulator };
