const { app, BrowserWindow, ipcMain, dialog } = require('electron');
const { spawn } = require('node:child_process');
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
const configFile = () => path.join(app.getPath('userData'), 'config.json');

// The page never receives file system access: it only sends ids and setting names.
function state() {
  return {
    config,
    games: games.map((g) => ({ id: g.id, title: g.title, serial: g.serial, icon: g.icon ? pathToFileURL(g.icon).href : null })),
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
ipcMain.handle('removeFolder', (_e, folder) => update({ gameFolders: config.gameFolders.filter((f) => f !== folder) }));
ipcMain.handle('quit', () => app.quit());

ipcMain.handle('launch', (_e, id) => {
  const game = games.find((g) => g.id === id);
  if (!game) return { error: 'بازی پیدا نشد.' };
  if (running) return { error: 'یک بازی در حال اجراست.' };
  if (!config.emulatorPath || !fs.existsSync(config.emulatorPath)) return { error: 'اول از تنظیمات، فایل shadPS4 را انتخاب کن.' };
  return new Promise((resolve) => {
    const child = spawn(config.emulatorPath, backend.launchArgs(config, game), {
      cwd: path.dirname(config.emulatorPath),
      stdio: 'ignore',
    });
    running = child;
    const done = () => { running = null; if (win && !win.isDestroyed()) { win.restore(); win.focus(); win.webContents.send('game-closed'); } };
    child.once('error', (err) => { running = null; resolve({ error: `اجرا نشد: ${err.message}` }); });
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
