const { app, BrowserWindow, ipcMain, dialog, nativeImage, shell } = require('electron');
const { spawn } = require('node:child_process');
const crypto = require('node:crypto');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const core = require('./core');
const backend = require('./backends/shadps4');

let win;
let config;
let games = [];
let running = null;
let draft = null; // PC game being added: { exe, icon (data URL or null) }
const configFile = () => path.join(app.getPath('userData'), 'config.json');
const iconDir = () => path.join(app.getPath('userData'), 'icons');
const href = (file) => (file && fs.existsSync(file) ? pathToFileURL(file).href : null);

const emulator = () => backend.findEmulator(config.emulatorPath, process.resourcesPath);

// The page never receives file system access: it only sends ids and setting names.
function state() {
  return {
    config,
    emulator: !emulator() ? 'none' : emulator() === config.emulatorPath ? 'custom' : 'bundled',
    games: [
      ...config.pcGames.map((g) => ({ id: g.id, title: g.title, serial: 'PC', pc: true, icon: href(g.icon) })),
      ...games.map((g) => ({ id: g.id, title: g.title, serial: g.serial, icon: href(g.icon) })),
    ],
    running: Boolean(running),
  };
}

function update(changes) {
  config = core.cleanConfig({ ...config, ...changes });
  core.saveConfig(configFile(), config);
  games = core.scanGames(config.gameFolders);
  return state();
}

ipcMain.handle('state', () => state());
ipcMain.handle('rescan', () => update({}));
ipcMain.handle('toggle', (_e, key) => {
  if (!['fullscreen', 'showFps', 'highPriority', 'sound', 'lite'].includes(key)) return state();
  return update({ [key]: !config[key] });
});
ipcMain.handle('pickEmulator', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'فایل shadPS4 را انتخاب کن',
    properties: ['openFile'],
    filters: process.platform === 'win32' ? [{ name: 'shadPS4', extensions: ['exe'] }] : [],
  });
  return r.canceled ? state() : update({ emulatorPath: r.filePaths[0] });
});
ipcMain.handle('addFolder', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'پوشه‌ی بازی‌ها را انتخاب کن', properties: ['openDirectory'] });
  return r.canceled ? state() : update({ gameFolders: [...config.gameFolders, r.filePaths[0]] });
});
ipcMain.handle('useBundled', () => update({ emulatorPath: '' }));
ipcMain.handle('removeFolder', (_e, folder) => update({ gameFolders: config.gameFolders.filter((f) => f !== folder) }));
ipcMain.handle('quit', () => app.quit());

const draftView = () => draft && { exe: draft.exe, title: core.gameTitle('', draft.exe), icon: draft.icon };

ipcMain.handle('pickGameExe', async () => {
  const r = await dialog.showOpenDialog(win, {
    title: 'فایل اجرایی بازی را انتخاب کن',
    properties: ['openFile'],
    filters: process.platform === 'win32' ? [{ name: 'بازی', extensions: ['exe'] }] : [],
  });
  if (r.canceled) return null;
  const exe = r.filePaths[0];
  let icon = null;
  try { icon = (await app.getFileIcon(exe, { size: 'large' })).toDataURL(); } catch { /* no icon */ }
  draft = { exe, icon };
  return draftView();
});
// Returns the chosen picture as a data URL, or null.
async function pickImage() {
  const r = await dialog.showOpenDialog(win, {
    title: 'عکس آیکون بازی را انتخاب کن',
    properties: ['openFile'],
    filters: [{ name: 'عکس', extensions: ['png', 'jpg', 'jpeg'] }],
  });
  if (r.canceled) return null;
  const image = nativeImage.createFromPath(r.filePaths[0]);
  if (image.isEmpty()) return null;
  return (image.getSize().width > 512 ? image.resize({ width: 512 }) : image).toDataURL();
}

// The picture is copied into the app folder, so moving the original does not break it.
function storeIcon(dataUrl) {
  if (!dataUrl) return null;
  const file = path.join(iconDir(), `${crypto.randomUUID()}.png`);
  fs.mkdirSync(iconDir(), { recursive: true });
  fs.writeFileSync(file, nativeImage.createFromDataURL(dataUrl).toPNG());
  return file;
}

function deleteIcon(file) {
  if (file && path.dirname(file) === iconDir()) fs.rmSync(file, { force: true });
}

function addPcGame(game, iconData) {
  const entry = { id: `pc-${crypto.randomUUID()}`, ...game, icon: storeIcon(iconData) };
  return update({ pcGames: [...config.pcGames, entry] });
}

ipcMain.handle('pickGameIcon', async () => {
  if (!draft) return null;
  draft.icon = (await pickImage()) || draft.icon;
  return draftView();
});
ipcMain.handle('saveGame', (_e, title) => {
  if (!draft) return state();
  const { exe, icon } = draft;
  draft = null;
  return addPcGame({ title: core.gameTitle(title, exe), exe }, icon);
});
ipcMain.handle('changeIcon', async (_e, id) => {
  const game = config.pcGames.find((g) => g.id === id);
  const data = game && (await pickImage());
  if (!data) return state();
  deleteIcon(game.icon);
  const icon = storeIcon(data);
  return update({ pcGames: config.pcGames.map((g) => (g.id === id ? { ...g, icon } : g)) });
});

const fileIcon = async (file) => {
  try { return (await app.getFileIcon(file, { size: 'large' })).toDataURL(); } catch { return null; }
};
const sameGame = (a, b) => a.exe === b.exe && (a.args || '') === (b.args || '');
let desktop = new Map(); // key -> entry; the page only sends the key back

ipcMain.handle('desktopGames', async () => {
  const dirs = [app.getPath('desktop')];
  if (process.env.PUBLIC) dirs.push(path.join(process.env.PUBLIC, 'Desktop'));
  const entries = core.desktopEntries(dirs, (file) => shell.readShortcutLink(file));
  desktop = new Map(entries.map((e) => [e.key, e]));
  return Promise.all(entries.map(async (e) => ({
    key: e.key, title: e.title, icon: await fileIcon(e.exe), added: config.pcGames.some((g) => sameGame(g, e)),
  })));
});
ipcMain.handle('addDesktop', async (_e, key) => {
  const entry = desktop.get(key);
  if (!entry || config.pcGames.some((g) => sameGame(g, entry))) return state();
  const icon = await fileIcon(entry.exe);
  return addPcGame({ title: core.gameTitle(entry.title, entry.exe), exe: entry.exe, args: entry.args, cwd: entry.cwd }, icon);
});

// Profiles are local names on this computer only; there is no password or online account.
ipcMain.handle('addProfile', (_e, name) => {
  const clean = typeof name === 'string' ? name.trim().slice(0, 24) : '';
  if (!clean || config.profiles.length >= 6) return state();
  const profile = { id: crypto.randomUUID(), name: clean, hue: (250 + config.profiles.length * 67) % 360 };
  return update({ profiles: [...config.profiles, profile] });
});
ipcMain.handle('removeProfile', (_e, id) => update({ profiles: config.profiles.filter((p) => p.id !== id) }));
// Removes the entry and our copy of the icon; the game itself is never touched.
ipcMain.handle('removeGame', (_e, id) => {
  const game = config.pcGames.find((g) => g.id === id);
  if (!game) return state();
  deleteIcon(game.icon);
  return update({ pcGames: config.pcGames.filter((g) => g.id !== id) });
});

ipcMain.handle('launch', (_e, id) => {
  const pc = config.pcGames.find((g) => g.id === id);
  const game = pc || games.find((g) => g.id === id);
  if (!game) return { error: 'بازی پیدا نشد.' };
  if (running) return { error: 'یک بازی در حال اجراست.' };
  if (pc && !fs.existsSync(pc.exe)) return { error: 'فایل بازی پیدا نشد. شاید جابه‌جا یا حذف شده.' };
  const file = pc ? pc.exe : emulator();
  if (!file) return { error: 'اول از تنظیمات، فایل shadPS4 را انتخاب کن.' };
  const args = pc ? [] : backend.launchArgs(config, game);
  return new Promise((resolve) => {
    const fail = (err) => { running = null; resolve({ error: `اجرا نشد: ${err.message}` }); };
    let child;
    const options = { cwd: path.dirname(file), stdio: 'ignore', detached: Boolean(pc) };
    if (pc?.cwd && fs.existsSync(pc.cwd)) options.cwd = pc.cwd;
    // A shortcut stores its arguments as one ready-made Windows command line, so pass it unchanged (no shell).
    if (pc?.args) Object.assign(options, { windowsVerbatimArguments: true, argv0: `"${file}"` });
    try {
      // detached: closing Fox4 must not close a PC game.
      child = spawn(file, pc?.args ? [pc.args] : args, options);
    } catch (err) { return fail(err); }
    running = child;
    const done = () => { running = null; if (win && !win.isDestroyed()) { win.restore(); win.focus(); win.webContents.send('game-closed'); } };
    child.once('error', fail);
    child.once('spawn', () => {
      if (config.highPriority) {
        try { os.setPriority(child.pid, os.constants.priority.PRIORITY_HIGH); } catch { /* not allowed on this system */ }
      }
      child.once('exit', done);
      win.minimize();
      resolve({ ok: true });
    });
  });
});

if (!app.requestSingleInstanceLock()) app.quit();
else {
  app.on('second-instance', () => { win?.restore(); win?.focus(); });
  app.whenReady().then(() => {
    config = core.loadConfig(configFile());
    games = core.scanGames(config.gameFolders);
    win = new BrowserWindow({
      fullscreen: true,
      backgroundColor: '#0d0716',
      autoHideMenuBar: true,
      webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false },
    });
    win.removeMenu();
    win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    win.webContents.on('will-navigate', (e) => e.preventDefault());
    win.loadFile(path.join(__dirname, 'ui', 'index.html'));
  });
  app.on('window-all-closed', () => app.quit());
}
