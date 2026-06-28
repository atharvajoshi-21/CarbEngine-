const { app, BrowserWindow, ipcMain, powerMonitor } = require('electron');
const path = require('path');
const si = require('systeminformation');
const { spawn } = require('child_process');

let mainWindow;
let networkBaseline = null;
let pythonProcess = null;

function createWindow() {
  mainWindow = new BrowserWindow({
    width: 1400,
    height: 900,
    minWidth: 1100,
    minHeight: 700,
    frame: false,
    transparent: false,
    backgroundColor: '#0a0f1a',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false
    },
    icon: path.join(__dirname, 'assets', 'icon.png')
  });

  mainWindow.loadFile('index.html');

  // Open DevTools in dev mode
  if (process.argv.includes('--dev')) {
    mainWindow.webContents.openDevTools();
  }

  mainWindow.on('closed', () => {
    mainWindow = null;
  });
}

// ── Network Stats IPC ──

// Reset baseline when monitoring starts
ipcMain.handle('network-reset-baseline', async () => {
  try {
    const stats = await si.networkStats();
    const totals = stats.reduce(
      (acc, iface) => {
        acc.rx += iface.rx_bytes || 0;
        acc.tx += iface.tx_bytes || 0;
        return acc;
      },
      { rx: 0, tx: 0 }
    );
    networkBaseline = { rx: totals.rx, tx: totals.tx, time: Date.now() };
    return { success: true, baseline: networkBaseline };
  } catch (err) {
    console.error('Network baseline error:', err);
    return { success: false, error: err.message };
  }
});

// Get current network stats (delta from baseline)
ipcMain.handle('network-get-stats', async () => {
  try {
    const stats = await si.networkStats();
    const totals = stats.reduce(
      (acc, iface) => {
        acc.rx += iface.rx_bytes || 0;
        acc.tx += iface.tx_bytes || 0;
        acc.rx_sec += iface.rx_sec || 0;
        acc.tx_sec += iface.tx_sec || 0;
        return acc;
      },
      { rx: 0, tx: 0, rx_sec: 0, tx_sec: 0 }
    );

    // Calculate delta from baseline
    const delta = networkBaseline
      ? {
          rx: Math.max(0, totals.rx - networkBaseline.rx),
          tx: Math.max(0, totals.tx - networkBaseline.tx),
          rx_sec: totals.rx_sec,
          tx_sec: totals.tx_sec,
          elapsed: Date.now() - networkBaseline.time,
        }
      : { rx: 0, tx: 0, rx_sec: 0, tx_sec: 0, elapsed: 0 };

    return { success: true, data: delta };
  } catch (err) {
    console.error('Network stats error:', err);
    return { success: false, error: err.message };
  }
});

// ── System Idle IPC ──
ipcMain.handle('get-system-idle-time', () => {
  try {
    return powerMonitor.getSystemIdleTime();
  } catch (err) {
    return 0;
  }
});

// ── Python Monitor Service IPC ──

ipcMain.handle('start-monitor-service', async () => {
  if (pythonProcess) {
    return { success: true, message: 'Already running' };
  }

  try {
    const scriptPath = path.join(__dirname, 'monitor_service.py');

    // Try 'python' first, fall back to 'python3'
    const pythonCmd = process.platform === 'win32' ? 'python' : 'python3';

    pythonProcess = spawn(pythonCmd, [scriptPath], {
      stdio: ['pipe', 'pipe', 'pipe'],
      windowsHide: true,
    });

    pythonProcess.stdout.on('data', (data) => {
      console.log(`[Monitor] ${data.toString().trim()}`);
    });

    pythonProcess.stderr.on('data', (data) => {
      console.error(`[Monitor ERR] ${data.toString().trim()}`);
    });

    pythonProcess.on('close', (code) => {
      console.log(`[Monitor] Process exited with code ${code}`);
      pythonProcess = null;
      if (mainWindow && !mainWindow.isDestroyed()) {
        mainWindow.webContents.send('monitor-service-stopped');
      }
    });

    pythonProcess.on('error', (err) => {
      console.error('[Monitor] Failed to start:', err.message);
      pythonProcess = null;
    });

    // Wait briefly for the server to start
    await new Promise(resolve => setTimeout(resolve, 1500));

    return { success: true };
  } catch (err) {
    console.error('Failed to start monitor service:', err);
    return { success: false, error: err.message };
  }
});

ipcMain.handle('stop-monitor-service', async () => {
  if (pythonProcess) {
    pythonProcess.kill('SIGTERM');
    // On Windows, SIGTERM may not work, so use taskkill
    if (process.platform === 'win32') {
      try {
        spawn('taskkill', ['/pid', pythonProcess.pid.toString(), '/f', '/t'], { windowsHide: true });
      } catch (e) { /* ignore */ }
    }
    pythonProcess = null;
  }
  return { success: true };
});

// ── Window Control IPC ──

ipcMain.on('minimize-window', () => {
  if (mainWindow) mainWindow.minimize();
});

ipcMain.on('maximize-window', () => {
  if (mainWindow) {
    if (mainWindow.isMaximized()) {
      mainWindow.unmaximize();
    } else {
      mainWindow.maximize();
    }
  }
});

ipcMain.on('close-window', () => {
  if (mainWindow) mainWindow.close();
});

app.whenReady().then(createWindow);

app.on('window-all-closed', () => {
  // Clean up Python process on exit
  if (pythonProcess) {
    pythonProcess.kill();
    if (process.platform === 'win32') {
      try {
        spawn('taskkill', ['/pid', pythonProcess.pid.toString(), '/f', '/t'], { windowsHide: true });
      } catch (e) { /* ignore */ }
    }
  }
  if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
  if (BrowserWindow.getAllWindows().length === 0) createWindow();
});

// Ensure cleanup on quit
app.on('before-quit', () => {
  if (pythonProcess) {
    pythonProcess.kill();
    if (process.platform === 'win32') {
      try {
        spawn('taskkill', ['/pid', pythonProcess.pid.toString(), '/f', '/t'], { windowsHide: true });
      } catch (e) { /* ignore */ }
    }
    pythonProcess = null;
  }
});
