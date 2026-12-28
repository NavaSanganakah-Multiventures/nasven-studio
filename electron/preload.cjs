const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  isDesktop: true,
  platform: process.platform,
  selectFolder: () => ipcRenderer.invoke('desktop:select-folder'),
  openPath: (targetPath) => ipcRenderer.invoke('desktop:open-path', targetPath),
  getInfo: () => ipcRenderer.invoke('desktop:get-info'),
  onAction: (cb) => {
    const handler = (_event, action) => cb(action);
    ipcRenderer.on('desktop:action', handler);
    return () => ipcRenderer.removeListener('desktop:action', handler);
  },
  onWorkspaceSelected: (cb) => {
    const handler = (_evt, folderPath) => cb(folderPath);
    ipcRenderer.on('desktop:workspace-selected', handler);
    return () => ipcRenderer.removeListener('desktop:workspace-selected', handler);
  },
});
