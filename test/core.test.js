const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const core = require('../src/core');
const shadps4 = require('../src/backends/shadps4');

function makeSfo(entries) {
  const names = Object.keys(entries);
  const keys = Buffer.from(names.map((n) => n + '\0').join(''));
  const values = names.map((n) => Buffer.from(entries[n] + '\0'));
  const head = Buffer.alloc(20 + names.length * 16);
  head.writeUInt32BE(0x00505346, 0);
  head.writeUInt32LE(head.length, 8);
  head.writeUInt32LE(head.length + keys.length, 12);
  head.writeUInt32LE(names.length, 16);
  let k = 0, d = 0;
  names.forEach((n, i) => {
    const e = 20 + i * 16;
    head.writeUInt16LE(k, e);
    head.writeUInt16LE(0x0204, e + 2);
    head.writeUInt32LE(values[i].length, e + 4);
    head.writeUInt32LE(d, e + 12);
    k += n.length + 1;
    d += values[i].length;
  });
  return Buffer.concat([head, keys, ...values]);
}

const tmp = () => fs.mkdtempSync(path.join(os.tmpdir(), 'fox4-'));

test('parseSfo reads strings and rejects junk', () => {
  assert.deepStrictEqual(shadps4.parseSfo(makeSfo({ TITLE: 'بازی من', TITLE_ID: 'CUSA00001' })), { TITLE: 'بازی من', TITLE_ID: 'CUSA00001' });
  assert.deepStrictEqual(shadps4.parseSfo(Buffer.from('not an sfo file at all......')), {});
  assert.doesNotThrow(() => shadps4.parseSfo(makeSfo({ TITLE: 'x' }).subarray(0, 30)));
});

test('scanGames finds game folders and skips updates', () => {
  const root = tmp();
  for (const name of ['CUSA00001', 'CUSA00001-UPDATE', 'empty']) fs.mkdirSync(path.join(root, name, 'sce_sys'), { recursive: true });
  for (const name of ['CUSA00001', 'CUSA00001-UPDATE']) fs.writeFileSync(path.join(root, name, 'eboot.bin'), '');
  fs.writeFileSync(path.join(root, 'CUSA00001', 'sce_sys', 'param.sfo'), makeSfo({ TITLE: 'Test Game' }));
  const games = core.scanGames([root, path.join(root, 'missing')]);
  assert.strictEqual(games.length, 1);
  assert.strictEqual(games[0].title, 'Test Game');
});

test('config is cleaned and survives a broken file', () => {
  const file = path.join(tmp(), 'config.json');
  fs.writeFileSync(file, '{broken');
  assert.deepStrictEqual(core.loadConfig(file), core.DEFAULTS);
  core.saveConfig(file, { fullscreen: 'yes', showFps: true, gameFolders: ['a', 'a', 5], extra: 1 });
  assert.deepStrictEqual(core.loadConfig(file), { ...core.DEFAULTS, showFps: true, gameFolders: ['a'] });
});

test('PC games are validated and named', () => {
  const good = { id: 'pc-1', title: 'G', exe: 'C:/g/g.exe', icon: null };
  assert.deepStrictEqual(core.cleanConfig({ pcGames: [good, { id: 'x' }, null, 5] }).pcGames, [good]);
  assert.strictEqual(core.gameTitle('  ', '/games/My Game.exe'), 'My Game');
  assert.strictEqual(core.gameTitle(' نام ', '/g/a.exe'), 'نام');
});

test('findEmulator prefers the user file, then the bundled one', () => {
  const res = tmp();
  assert.strictEqual(shadps4.findEmulator('', res), '');
  fs.mkdirSync(path.join(res, 'shadps4'));
  const bundled = path.join(res, 'shadps4', 'shadPS4.exe');
  fs.writeFileSync(bundled, '');
  assert.strictEqual(shadps4.findEmulator(path.join(res, 'gone.exe'), res), bundled);
  const own = path.join(res, 'own.exe');
  fs.writeFileSync(own, '');
  assert.strictEqual(shadps4.findEmulator(own, res), own);
});

test('desktopEntries keeps working programs and drops the rest', () => {
  const dir = tmp(), games = tmp();
  for (const f of ['game.exe', 'unins000.exe']) fs.writeFileSync(path.join(games, f), '');
  for (const f of ['My Game.lnk', 'Copy.lnk', 'Remove.lnk', 'Gone.lnk', 'Doc.lnk', 'Broken.lnk', 'notes.txt', 'Direct.exe']) fs.writeFileSync(path.join(dir, f), '');
  const targets = { 'My Game.lnk': 'game.exe', 'Copy.lnk': 'game.exe', 'Remove.lnk': 'unins000.exe', 'Gone.lnk': 'no.exe', 'Doc.lnk': 'a.pdf' };
  const found = core.desktopEntries([dir, path.join(dir, 'missing')], (file) => {
    const t = targets[path.basename(file)];
    if (!t) throw new Error('bad link');
    return { target: path.join(games, t), args: '', cwd: games };
  });
  assert.deepStrictEqual(found.map((e) => path.basename(e.exe)).sort(), ['Direct.exe', 'game.exe']);
});

test('profiles and shortcut fields are validated', () => {
  const p = { id: 'a', name: 'محمد', hue: 200 };
  assert.deepStrictEqual(core.cleanConfig({ profiles: [p, { id: 'b' }, null] }).profiles, [p]);
  const g = { id: 'pc-1', title: 'G', exe: 'g.exe', icon: null, args: '-x', cwd: 'd' };
  assert.deepStrictEqual(core.cleanConfig({ pcGames: [g] }).pcGames, [g]);
});

test('launchArgs', () => {
  const game = { eboot: 'C:\\my games\\eboot.bin' };
  assert.deepStrictEqual(shadps4.launchArgs({ fullscreen: false, showFps: true }, game), ['-g', game.eboot, '-f', 'false', '--show-fps']);
});
