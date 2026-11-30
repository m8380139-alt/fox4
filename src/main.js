const { app, BrowserWindow, ipcMain, dialog, nativeImage } = require('electron');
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
  if (!['fullscreen', 'showFps', 'highPriority', 'sound'].includes(key)) return state();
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
ipcMain.handle('pickGameIcon', async () => {
  if (!draft) return null;
  const r = await dialog.showOpenDialog(win, {
    title: 'عکس آیکون بازی را انتخاب کن',
    properties: ['openFile'],
    filters: [{ name: 'عکس', extensions: ['png', 'jpg', 'jpeg'] }],
  });
  if (!r.canceled) {
    const image = nativeImage.createFromPath(r.filePaths[0]);
    if (!image.isEmpty()) {
      const small = image.getSize().width > 512 ? image.resize({ width: 512 }) : image;
      draft.icon = small.toDataURL();
    }
  }
  return draftView();
});
// The picture is copied into the app folder, so moving the original does not break it.
ipcMain.handle('saveGame', (_e, title) => {
  if (!draft) return state();
  const id = `pc-${crypto.randomUUID()}`;
  let icon = null;
  if (draft.icon) {
    icon = path.join(iconDir(), `${id}.png`);
    fs.mkdirSync(iconDir(), { recursive: true });
    fs.writeFileSync(icon, nativeImage.createFromDataURL(draft.icon).toPNG());
  }
  const game = { id, title: core.gameTitle(title, draft.exe), exe: draft.exe, icon };
  draft = null;
  return update({ pcGames: [...config.pcGames, game] });
});
// Removes the entry and our copy of the icon; the game itself is never touched.
ipcMain.handle('removeGame', (_e, id) => {
  const game = config.pcGames.find((g) => g.id === id);
  if (!game) return state();
  if (game.icon && path.dirname(game.icon) === iconDir()) fs.rmSync(game.icon, { force: true });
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
    try {
      // detached: closing Fox4 must not close a PC game.
      child = spawn(file, args, { cwd: path.dirname(file), stdio: 'ignore', detached: Boolean(pc) });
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
