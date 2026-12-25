import { app, BrowserWindow, dialog, ipcMain, Menu, nativeImage, nativeTheme, session, shell, Tray } from 'electron';
import { mkdirSync } from 'node:fs';
import { extname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { LOCAL_ORIGIN, isLocalUrl, allowedExternalUrl, allowClipboardWrite, allowQuestionExport, allowDesktopIpc } from './policy.mjs';

// A separate test port is honored only with an explicit isolated QA profile.
const qaPort = process.env.CHENXI_DESKTOP_DATA_DIR && process.env.CHENXI_DESKTOP_TEST_PORT;
const port = qaPort && /^\d+$/.test(qaPort) && Number(qaPort) >= 1024 && Number(qaPort) <= 65535 ? Number(qaPort) : 3210;
const localOrigin = port === 3210 ? LOCAL_ORIGIN : `http://127.0.0.1:${port}`;
const localUrl = value => isLocalUrl(value, localOrigin);

app.setName('晨曦本地题库');
const userData = process.env.CHENXI_DESKTOP_DATA_DIR
  ? resolve(process.env.CHENXI_DESKTOP_DATA_DIR)
  : join(app.getPath('appData'), 'chenxi-local');
let dataInitializationError;
try {
  mkdirSync(userData, { recursive: true });
  app.setPath('userData', userData);
} catch (error) { dataInitializationError = error; }
app.setAppUserModelId('cc.chenxi.localquestionbank');

let mainWindow;
let localService;
let shuttingDown = false;
let shutdownPromise;
let focusWhenReady = false;
let startupErrorShown = false;
let tray;

async function openDataFolder() {
  const error = await shell.openPath(join(userData, 'data'));
  return { ok: !error, message: error ? '数据目录暂时无法打开，请稍后重试。' : '' };
}

function createTray() {
  if (tray) return;
  const icon = nativeImage.createFromPath(fileURLToPath(new URL('./assets/icon.png', import.meta.url))).resize({ width: 20, height: 20 });
  tray = new Tray(icon);
  tray.setToolTip('晨曦题库 · 本地服务运行中');
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: '显示题库', click: focusWindow },
    { label: '打开数据目录', click: () => { void openDataFolder(); } },
    { type: 'separator' },
    { label: '退出题库', click: () => { void shutdown(); } },
  ]));
  tray.on('double-click', focusWindow);
  tray.on('click', focusWindow);
}

function registerDesktopIpc() {
  const owned = event => allowDesktopIpc({
    senderId: event.sender.id, mainId: mainWindow?.webContents.id,
    sourceUrl: event.sender.getURL(), frameUrl: event.senderFrame?.url,
    isMainFrame: event.senderFrame === mainWindow?.webContents.mainFrame, localOrigin,
  });
  const handle = (channel, action) => ipcMain.handle(channel, async event => {
    if (shuttingDown || !mainWindow || mainWindow.isDestroyed() || !owned(event)) throw new Error('此操作只能在本地题库窗口使用。');
    return action();
  });
  handle('chenxi:state', () => ({
    version: app.getVersion(),
    platform: process.platform,
    dataDirectoryLabel: process.platform === 'win32' ? '%APPDATA%\\chenxi-local\\data' : join(userData, 'data'),
    serviceOrigin: localOrigin,
  }));
  handle('chenxi:open-data', openDataFolder);
  handle('chenxi:background', () => { createTray(); mainWindow.hide(); return { ok: true }; });
}

function focusWindow() {
  if (!mainWindow || mainWindow.isDestroyed()) { focusWhenReady = true; return; }
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function shutdown(exitCode = 0) {
  if (shutdownPromise) return shutdownPromise;
  shuttingDown = true;
  shutdownPromise = (async () => {
    if (mainWindow && !mainWindow.isDestroyed()) mainWindow.hide();
    tray?.destroy(); tray = null;
    // Give an in-flight local request a short chance to finish, then release its
    // socket so createLocalApp.close() can close SQLite before the process exits.
    const socketsTimer = setTimeout(() => localService?.server.closeAllConnections(), 1500);
    const exitTimer = setTimeout(() => app.exit(exitCode || 1), 6000);
    socketsTimer.unref(); exitTimer.unref();
    try {
      await localService?.close();
      clearTimeout(socketsTimer); clearTimeout(exitTimer);
      app.exit(exitCode);
    } catch {
      clearTimeout(socketsTimer); clearTimeout(exitTimer);
      app.exit(1);
    }
  })();
  return shutdownPromise;
}

async function failStartup(error) {
  if (startupErrorShown || shuttingDown) return;
  startupErrorShown = true;
  const occupied = error?.code === 'EADDRINUSE';
  await dialog.showMessageBox({
    type: 'error', title: '晨曦本地题库', buttons: ['关闭'], noLink: true,
    message: occupied ? `本地端口 ${port} 已被占用` : '本地题库无法启动',
    detail: occupied
      ? '请先关闭正在运行的旧版题库或其他占用此端口的程序，再重新打开晨曦本地题库。'
      : '请检查本机应用数据目录的写入权限。若恢复过备份，请确认数据库与 master.key 来自同一份完整备份。',
  });
  await shutdown(1);
}

function openOnlineService(value) {
  const destination = allowedExternalUrl(value);
  if (!destination || shuttingDown || !mainWindow || mainWindow.isDestroyed() || !localUrl(mainWindow.webContents.getURL())) return;
  void shell.openExternal(destination).catch(() => {
    if (mainWindow && !mainWindow.isDestroyed()) void dialog.showMessageBox(mainWindow, {
      type: 'info', title: '晨曦本地题库', message: '暂时无法打开在线题库',
      detail: '可在浏览器中访问 https://tiku.wankk.cn/online。', buttons: ['知道了'], noLink: true,
    });
  });
}

function protectSession(desktopSession) {
  const ownedContents = webContents => Boolean(mainWindow && !mainWindow.isDestroyed() && webContents === mainWindow.webContents && !webContents.isDestroyed());
  desktopSession.setPermissionCheckHandler((webContents, permission, requestingOrigin, details = {}) =>
    ownedContents(webContents) && allowClipboardWrite({
      permission, sourceUrl: webContents.getURL(), requestingUrl: details.requestingUrl || requestingOrigin,
      isMainFrame: details.isMainFrame !== false, localOrigin,
    }));
  desktopSession.setPermissionRequestHandler((webContents, permission, callback, details = {}) => {
    callback(ownedContents(webContents) && allowClipboardWrite({
      permission, sourceUrl: webContents.getURL(), requestingUrl: details.requestingUrl,
      isMainFrame: details.isMainFrame !== false, localOrigin,
    }));
  });
  desktopSession.setDevicePermissionHandler(() => false);
  desktopSession.on('will-download', (event, item, webContents, frame) => {
    const valid = ownedContents(webContents) && localUrl(webContents.getURL()) &&
      (!frame || frame === webContents.mainFrame) && allowQuestionExport({
        url: item.getURL(), filename: item.getFilename(), mimeType: item.getMimeType(),
        initiatorOrigin: item.getInitiatorOrigin(), userGesture: item.hasUserGesture(), localOrigin,
      });
    if (!valid) { event.preventDefault(); return; }
    // This synchronous native dialog ensures no export is written before a
    // person selects a path, including when Chromium remembers a prior folder.
    let destination;
    try {
      destination = dialog.showSaveDialogSync(mainWindow, {
        title: '导出本地题库', buttonLabel: '保存题库',
        defaultPath: join(app.getPath('downloads'), item.getFilename()),
        filters: [{ name: 'JSON 题库文件', extensions: ['json'] }],
        properties: ['createDirectory', 'showOverwriteConfirmation'],
      });
    } catch { event.preventDefault(); return; }
    if (!destination || extname(destination).toLowerCase() !== '.json') { event.preventDefault(); return; }
    item.setSavePath(destination);
    item.once('done', (_event, state) => {
      if (state === 'interrupted' && mainWindow && !mainWindow.isDestroyed()) void dialog.showMessageBox(mainWindow, {
        type: 'error', title: '晨曦本地题库', message: '题库文件未能保存',
        detail: '请检查所选位置的写入权限和剩余空间后重新导出。', buttons: ['知道了'], noLink: true,
      });
    });
  });
}

function createWindow(desktopSession) {
  mainWindow = new BrowserWindow({
    title: '晨曦本地题库', width: 1200, height: 820, minWidth: 900, minHeight: 640,
    show: false, autoHideMenuBar: true, backgroundColor: '#faf9fd',
    titleBarStyle: 'hidden',
    ...(process.platform === 'darwin' ? { trafficLightPosition: { x: 14, y: 14 } } : { titleBarOverlay: { color: '#faf9fd', symbolColor: '#35405a', height: 40 } }),
    icon: fileURLToPath(new URL('./assets/icon.png', import.meta.url)),
    webPreferences: {
      session: desktopSession, sandbox: true, contextIsolation: true, nodeIntegration: false,
      nodeIntegrationInSubFrames: false, nodeIntegrationInWorker: false,
      webSecurity: true, webviewTag: false, safeDialogs: true,
      preload: fileURLToPath(new URL('./preload.cjs', import.meta.url)),
    },
  });
  mainWindow.removeMenu();
  mainWindow.setMenuBarVisibility(false);
  const contents = mainWindow.webContents;
  contents.setWindowOpenHandler(({ url }) => { openOnlineService(url); return { action: 'deny' }; });
  contents.on('will-navigate', (event, legacyUrl) => {
    const destination = event.url || legacyUrl;
    if (!localUrl(destination)) { event.preventDefault(); openOnlineService(destination); }
  });
  contents.on('will-frame-navigate', event => {
    if (event.isMainFrame === false && !localUrl(event.url)) event.preventDefault();
  });
  contents.on('will-redirect', (event, legacyUrl) => {
    if (!localUrl(event.url || legacyUrl)) event.preventDefault();
  });
  contents.on('will-attach-webview', event => event.preventDefault());
  mainWindow.on('close', event => {
    if (!shuttingDown) { event.preventDefault(); void shutdown(); }
  });
  mainWindow.on('closed', () => { mainWindow = null; });
  return mainWindow;
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => { if (!shuttingDown) focusWindow(); });
  app.on('activate', () => { if (!shuttingDown) focusWindow(); });
  app.on('window-all-closed', () => { void shutdown(); });
  app.on('before-quit', event => {
    event.preventDefault();
    void shutdown();
  });
  void app.whenReady().then(async () => {
    if (dataInitializationError) throw dataInitializationError;
    if (process.platform === 'darwin') {
      // macOS needs native app/edit menus for Cmd+Q and Cmd+C/V/A shortcuts to work.
      Menu.setApplicationMenu(Menu.buildFromTemplate([
        { role: 'appMenu' },
        { role: 'editMenu' },
        {
          label: '窗口',
          submenu: [
            { role: 'minimize', label: '最小化' },
            { label: '后台运行（隐藏到托盘）', accelerator: 'CmdOrCtrl+Shift+H', click: () => { if (mainWindow && !mainWindow.isDestroyed()) { createTray(); mainWindow.hide(); } } },
          ],
        },
      ]));
    } else {
      Menu.setApplicationMenu(null);
    }
    nativeTheme.themeSource = 'light';
    // Explicit AppData storage avoids attempting to write into app.asar or the
    // portable EXE extraction directory. No prior user's data is auto-imported.
    const { createLocalApp } = await import('../local-app/server.mjs');
    localService = createLocalApp({ dataDir: join(userData, 'data') });
    await new Promise((resolveListen, rejectListen) => {
      const onError = error => { localService.server.off('listening', onListening); rejectListen(error); };
      const onListening = () => { localService.server.off('error', onError); resolveListen(); };
      localService.server.once('error', onError);
      localService.server.once('listening', onListening);
      localService.server.listen(port, '127.0.0.1');
    });
    localService.server.on('error', error => { void failStartup(error); });
    if (shuttingDown) return;
    const desktopSession = session.fromPartition('chenxi-local-desktop', { cache: false });
    protectSession(desktopSession);
    const window = createWindow(desktopSession);
    registerDesktopIpc();
    createTray();
    await window.loadURL(localOrigin);
    if (!shuttingDown && !window.isDestroyed()) {
      window.show();
      if (focusWhenReady) focusWindow();
    }
  }).catch(failStartup);
}
