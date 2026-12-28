// Launch the real main process with an isolated profile and exercise the renderer.
const { app, Menu } = require('electron');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'nasven-electron-'));
app.setPath('userData', profile);
const timer = setTimeout(() => {
  console.error('Desktop startup timed out');
  app.exit(1);
}, 45000);

app.once('browser-window-created', (_, win) => {
  win.webContents.once('did-finish-load', async () => {
    const evaluate = script => win.webContents.executeJavaScript(script);
    async function waitFor(condition) {
      for (let n = 0; n < 100; n++) {
        if (await evaluate(condition)) return;
        await new Promise(resolve => setTimeout(resolve, 100));
      }
      throw new Error('Renderer condition timed out: ' + condition);
    }
    try {
      await waitFor("document.querySelector('#chat-composer-input') !== null && document.querySelector('.task-context summary')?.textContent.includes('5 plugin tools')");
      assert.equal(await evaluate('window.desktopAPI.isDesktop'), true);
      const info = await evaluate('window.desktopAPI.getInfo()');
      assert.equal(info.dataDir, path.join(profile, 'workspace-data'));
      const menu = Menu.getApplicationMenu().items.find(item => item.label === 'Agent');
      const click = label => menu.submenu.items.find(item => item.label === label).click();
      click('Plugins and tools');
      await waitFor("document.body.innerText.includes('coding-workbench')");
      click('Coding workspace');
      await waitFor("!!document.querySelector('.task-context summary')");
      await evaluate("document.querySelector('.task-context summary').click()");
      await evaluate("Array.from(document.querySelectorAll('.plugin-tools button')).find(b=>b.textContent.trim()==='project map').click()");
      await waitFor("document.querySelector('#chat-send-btn')?.disabled === false");
      await evaluate("document.querySelector('#chat-send-btn').click()");
      await waitFor("document.body.innerText.includes('fileCount') && document.body.innerText.includes('Turn ended') && !document.querySelector('.btn-danger')");
      console.log('Desktop smoke passed: preload, isolated profile, agent menu, plugin tool and completed demo turn');
      clearTimeout(timer);
      app.quit();
    } catch (error) {
      console.error(error);
      app.exit(1);
    }
  });
});
require('../electron/main.cjs');
