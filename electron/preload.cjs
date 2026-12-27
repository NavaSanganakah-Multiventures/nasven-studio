const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('desktopAPI', {
  isDesktop: true,
  platform: process.platform,
  selectFolder: () => ipcRenderer.invoke('desktop:select-folder'),
  openPath: (targetPath) => ipcRenderer.invoke('desktop:open-path', targetPath),
  getInfo: () => ipcRenderer.invoke('desktop:get-info'),
  onWorkspaceSelected: (cb) => {
    const handler = (_evt, folderPath) => cb(folderPath);
    ipcRenderer.on('desktop:workspace-selected', handler);
    return () => ipcRenderer.removeListener('desktop:workspace-selected', handler);
  },
});
