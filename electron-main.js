const { app, BrowserWindow, globalShortcut, Tray, Menu, nativeImage, ipcMain, session } = require('electron');
const path = require('path');
const http = require('http');
const chatTest = process.argv.includes('--ovi-chat-test');
const localDesktop = process.argv.includes('--ovi-local');
const isolated = chatTest || localDesktop;
const webOrigin = 'http://localhost:' + (localDesktop ? Number(process.env.OVI_WEB_PORT) : 3000);
const apiOrigin = 'http://localhost:' + (localDesktop ? Number(process.env.NEXT_PUBLIC_OVI_API_PORT) : 8000);
const isDev = isolated || require('electron-is-dev');
if (isolated) {
  if ((localDesktop ? process.env.OVI_LOCAL : process.env.OVI_CHAT_TEST) !== '1' || !process.env.OVI_TEST_PROFILE) {
    console.error('Start the desktop test with scripts/test_desktop_chat.py');
    process.exit(1);
  }
  app.setPath('userData', process.env.OVI_TEST_PROFILE);
  app.commandLine.appendSwitch('disable-background-networking');
  app.commandLine.appendSwitch('no-proxy-server');
  app.commandLine.appendSwitch('host-resolver-rules', 'MAP localhost 127.0.0.1, MAP * ~NOTFOUND');
}
const { spawn } = require('child_process');

let mainWindow;
let tray;
let isQuitting = false;
let pythonProcess = null;
let dashboardProcess = null;

function ensureOllama() {
  const { exec } = require('child_process');
  exec('tasklist /FI "IMAGENAME eq ollama.exe"', (err, stdout) => {
    if (!stdout.includes('ollama.exe')) {
      console.log('Ollama not detected. Starting Ollama...');
      spawn('ollama', ['serve'], { detached: true, stdio: 'ignore' }).unref();
    } else {
      console.log('Ollama is already running.');
    }
  });
}

function startBackend() {
  const pythonPath = path.join(__dirname, 'venv', 'Scripts', 'python.exe');
  console.log('Starting Python backend...');

  pythonProcess = spawn(pythonPath, ['-m', 'core.main'], {
    cwd: __dirname,
    env: {
      ...process.env,
      PYTHONUNBUFFERED: '1',
      PYTHONPATH: __dirname
    }
  });

  pythonProcess.stdout.on('data', (data) => console.log(`[Backend]: ${data}`));
  pythonProcess.stderr.on('data', (data) => console.error(`[Backend Error]: ${data}`));
}

function startDashboard() {
  if (!isDev) return;

  console.log('Starting Dashboard (Next.js)...');
  const dashboardPath = path.join(__dirname, 'apps', 'web');

  // Use npm.cmd on Windows
  const npmCmd = process.platform === 'win32' ? 'npm.cmd' : 'npm';

  dashboardProcess = spawn(npmCmd, ['run', 'dev'], {
    cwd: dashboardPath,
    shell: true
  });

  dashboardProcess.stdout.on('data', (data) => console.log(`[Dashboard]: ${data}`));
  dashboardProcess.stderr.on('data', (data) => console.error(`[Dashboard Error]: ${data}`));
}

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1200,
    height: 800,
    show: false,
    frame: false,
    transparent: true,
    backgroundColor: '#00000000',
    titleBarStyle: 'hidden',
    backgroundMaterial: 'mica',
    webPreferences: {
      nodeIntegration: false, // Security best practice
      contextIsolation: true, // Required for contextBridge
      preload: path.join(__dirname, 'preload.js'),
      devTools: isDev
    },
  });

  // Disable zooming and standard browser shortcuts
  mainWindow.webContents.on('before-input-event', (event, input) => {
    if ((input.control || input.meta) && (input.key === '=' || input.key === '-' || input.key === '0')) {
      event.preventDefault();
    }
    if (!isDev && (input.control || input.meta) && input.key.toLowerCase() === 'r') {
      event.preventDefault();
    }
  });

  const startURL = isDev
    ? webOrigin
    : `file://${path.join(__dirname, './out/index.html')}`;

  function loadWhenReady() {
    if (!isDev) {
      mainWindow.loadURL(startURL);
      return;
    }
    const req = http.get(startURL, () => {
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.loadURL(startURL);
      }
    });
    req.on('error', () => {
      setTimeout(loadWhenReady, 500);
    });
    req.end();
  }

  mainWindow.webContents.on('did-fail-load', (_event, errorCode) => {
    if (isDev && errorCode !== -3) {
      setTimeout(loadWhenReady, 500);
    }
  });

  loadWhenReady();

  mainWindow.once('ready-to-show', () => {
    mainWindow.show();
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && !isolated) {
      event.preventDefault();
      mainWindow.hide();
    }
    return false;
  });

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

function createTray() {
  const iconPath = path.join(__dirname, 'assets/icon.png');
  const icon = nativeImage.createFromPath(iconPath).resize({ width: 16, height: 16 });

  tray = new Tray(icon);
  const contextMenu = Menu.buildFromTemplate([
    {
      label: 'Show O.V.I.',
      click: () => {
        mainWindow.show();
        mainWindow.focus();
      }
    },
    { type: 'separator' },
    {
      label: 'Quit O.V.I.',
      click: () => {
        isQuitting = true;
        app.quit();
      }
    }
  ]);

  tray.setToolTip('O.V.I. Sentinel');
  tray.setContextMenu(contextMenu);

  tray.on('double-click', () => {
    mainWindow.show();
    mainWindow.focus();
  });
}

function registerHotkeys() {
  globalShortcut.unregisterAll();
  globalShortcut.register('CommandOrControl+O', () => {
    if (mainWindow) {
      if (mainWindow.isVisible()) {
        mainWindow.hide();
      } else {
        mainWindow.show();
        mainWindow.focus();
      }
    }
  });
}

app.on('ready', () => {
  if (isolated) {
    const ses = session.defaultSession;
    ses.setPermissionCheckHandler(() => false);
    ses.setPermissionRequestHandler((_wc, _permission, done) => done(false));
    ses.webRequest.onBeforeRequest(({ url }, done) => {
      const origin = new URL(url).origin;
      done({ cancel: ![webOrigin, apiOrigin, webOrigin.replace('http:', 'ws:')].includes(origin) });
    });
    createWindow();
    mainWindow.webContents.setAudioMuted(true);
    mainWindow.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
    if (chatTest) require('./scripts/chat-probe')(mainWindow.webContents)
      .then(() => app.exit(0), err => { console.error(err); app.exit(1); });
    return;
  }
  ensureOllama();
  startBackend();
  startDashboard();
  createWindow();
  createTray();
  registerHotkeys();

  // Permission Handler (Now inside ready)
  session.defaultSession.setPermissionCheckHandler((webContents, permission, requestingOrigin) => {
    if (permission === 'media') return true;
    return false;
  });

  session.defaultSession.setPermissionRequestHandler((webContents, permission, callback) => {
    if (permission === 'media') return callback(true);
    callback(false);
  });
});

app.on('window-all-closed', () => {
  if (process.platform !== 'darwin') {
    app.quit();
  }
});

// Ensure Python backend dies when Electron dies
app.on('will-quit', () => {
  if (pythonProcess) {
    console.log('Stopping Python backend...');
    pythonProcess.kill();
  }
  if (dashboardProcess) {
    console.log('Stopping Dashboard...');
    dashboardProcess.kill();
  }
});

app.on('activate', () => {
  if (mainWindow === null) {
    createWindow();
  }
});


app.on('web-contents-created', (event, contents) => {
  contents.on('will-navigate', (event, navigationUrl) => {
    const parsedUrl = new URL(navigationUrl);
    if (parsedUrl.origin !== webOrigin) {
      event.preventDefault();
    }
  });
});

// IPC Listeners for Window Controls
ipcMain.on('window-toggle-maximize', (event) => {
  if (!mainWindow || event.sender !== mainWindow.webContents) return;
  if (mainWindow.isMaximized()) mainWindow.unmaximize();
  else mainWindow.maximize();
});

ipcMain.on('window-minimize', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.on('window-close', () => {
  if (mainWindow) mainWindow.close(); // This will trigger the 'close' event (hide to tray)
});
