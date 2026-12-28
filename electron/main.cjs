const path = require('node:path');
const fs = require('node:fs');
const { pathToFileURL } = require('node:url');
const { app, BrowserWindow, Menu, dialog, ipcMain, shell } = require('electron');

let mainWindow = null;
let serverHandle = null;
let stopAllServicesFn = null;

function readBrandTitle(dataRoot) {
  const candidates = [
    path.join(dataRoot, 'config', 'brand.json'),
    path.join(__dirname, '..', 'config', 'brand.json'),
  ];
  for (const file of candidates) {
    try {
      if (fs.existsSync(file)) {
        const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
        if (parsed.appName) return parsed.appName;
      }
    } catch {
      // ignore
    }
  }
  return 'Nasven Studio';
}

async function startEmbeddedBackend() {
  const userDataDir = path.join(app.getPath('userData'), 'workspace-data');
  process.env.AGENT_STUDIO_DATA_DIR = userDataDir;

  const serverEntry = path.join(__dirname, '..', 'server', 'index.js');
  const mod = await import(pathToFileURL(serverEntry).href);
  stopAllServicesFn = mod.stopAllServices;

  // Try preferred port 4100, fall back to any free local port if already in use
  try {
    serverHandle = await mod.startServer({ port: 4100, host: '127.0.0.1' });
  } catch (err) {
    if (err.code !== 'EADDRINUSE') throw err;
    serverHandle = await mod.startServer({ port: 0, host: '127.0.0.1' });
  }
  return serverHandle.url;
}

function buildAppMenu(appName) {
  const action = (label, name, accelerator) => ({
    label, accelerator,
    click: () => mainWindow?.webContents.send('desktop:action', name),
  });
  const template = [
    {
      label: 'File',
      submenu: [
        {
          label: 'Choose Workspace Folder…',
          accelerator: 'CmdOrCtrl+O',
          click: async () => {
            if (!mainWindow) return;
            const res = await dialog.showOpenDialog(mainWindow, {
              title: 'Select Workspace Folder',
              properties: ['openDirectory', 'createDirectory'],
            });
            if (!res.canceled && res.filePaths[0]) {
              mainWindow.webContents.send('desktop:workspace-selected', res.filePaths[0]);
            }
          },
        },
        {
          label: 'Open Data Folder',
          click: () => {
            const dataDir = process.env.AGENT_STUDIO_DATA_DIR || app.getPath('userData');
            shell.openPath(dataDir);
          },
        },
        { type: 'separator' },
        { role: 'quit', label: `Quit ${appName}` },
      ],
    },
    {
      label: 'Agent',
      submenu: [
        action('New task', 'new', 'CmdOrCtrl+N'),
        action('Command palette', 'palette', 'CmdOrCtrl+K'),
        { type: 'separator' },
        action('Coding workspace', 'workspace'),
        action('External agents', 'agents'),
        action('Plugins and tools', 'plugins'),
        action('Skills library', 'skills'),
        action('MCP servers', 'mcp'),
        { type: 'separator' },
        action('Model and settings', 'settings', 'CmdOrCtrl+,'),
      ],
    },
    {
      label: 'Edit',
      submenu: [
        { role: 'undo' },
        { role: 'redo' },
        { type: 'separator' },
        { role: 'cut' },
        { role: 'copy' },
        { role: 'paste' },
        { role: 'selectAll' },
      ],
    },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        { role: 'forceReload' },
        { role: 'toggleDevTools' },
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

function createWindow(url, appName) {
  const iconPath = path.join(__dirname, '..', 'build', 'icon.png');
  mainWindow = new BrowserWindow({
    width: 1400,
    show: false,
    height: 900,
    minWidth: 920,
    minHeight: 620,
    title: appName,
    backgroundColor: '#0d1117',
    icon: fs.existsSync(iconPath) ? iconPath : undefined,
    autoHideMenuBar: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  const win = mainWindow;
  win.once('ready-to-show', () => win.show());
  win.loadURL(url).catch(err => {
    if (!win.isDestroyed()) {
      dialog.showErrorBox('Workspace unavailable', err.message);
      win.close();
    }
  });

  // Open external links in default OS browser
  mainWindow.webContents.setWindowOpenHandler(({ url: targetUrl }) => {
    if (URL.canParse(targetUrl) && ['https:', 'http:'].includes(new URL(targetUrl).protocol)) {
      void shell.openExternal(targetUrl);
    }
    return { action: 'deny' };
  });

  win.webContents.on('will-navigate', (event, target) => {
    if (!URL.canParse(target) || new URL(target).origin !== new URL(url).origin) event.preventDefault();
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// Native IPC handlers for desktop app integration
ipcMain.handle('desktop:select-folder', async () => {
  if (!mainWindow) return null;
  const res = await dialog.showOpenDialog(mainWindow, {
    title: 'Select Workspace Folder',
    properties: ['openDirectory', 'createDirectory'],
  });
  return res.canceled ? null : res.filePaths[0] || null;
});

ipcMain.handle('desktop:open-path', async (_evt, targetPath) => {
  if (!targetPath) return false;
  await shell.openPath(String(targetPath));
  return true;
});

ipcMain.handle('desktop:get-info', () => ({
  isDesktop: true,
  platform: process.platform,
  appVersion: app.getVersion(),
  dataDir: process.env.AGENT_STUDIO_DATA_DIR || app.getPath('userData'),
}));

const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (mainWindow) {
      if (mainWindow.isMinimized()) mainWindow.restore();
      mainWindow.focus();
    }
  });

  app.whenReady().then(async () => {
    try {
      const url = await startEmbeddedBackend();
      const appName = readBrandTitle(process.env.AGENT_STUDIO_DATA_DIR || app.getPath('userData'));
      app.setName(appName);
      buildAppMenu(appName);
      createWindow(url, appName);

      app.on('activate', () => {
        if (BrowserWindow.getAllWindows().length === 0 && serverHandle?.url) {
          createWindow(serverHandle.url, appName);
        }
      });
    } catch (err) {
      dialog.showErrorBox('Startup Error', `Failed to start local agent backend:\n\n${err.message}`);
      app.quit();
    }
  });
}

app.on('before-quit', () => {
  try {
    stopAllServicesFn?.();
    serverHandle?.server?.close();
  } catch {
    // ignore shutdown errors
  }
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});
