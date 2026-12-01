const { contextBridge, ipcRenderer } = require('electron');

const call = (name) => (arg) => ipcRenderer.invoke(name, arg);

contextBridge.exposeInMainWorld('fox', {
  state: call('state'),
  rescan: call('rescan'),
  toggle: call('toggle'),
  pickEmulator: call('pickEmulator'),
  useBundled: call('useBundled'),
  addFolder: call('addFolder'),
  removeFolder: call('removeFolder'),
  launch: call('launch'),
  pickGameExe: call('pickGameExe'),
  pickGameIcon: call('pickGameIcon'),
  saveGame: call('saveGame'),
  removeGame: call('removeGame'),
  changeIcon: call('changeIcon'),
  desktopGames: call('desktopGames'),
  addDesktop: call('addDesktop'),
  addProfile: call('addProfile'),
  removeProfile: call('removeProfile'),
  quit: call('quit'),
  onGameClosed: (fn) => ipcRenderer.on('game-closed', () => fn()),
});
