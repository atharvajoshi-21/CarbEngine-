const { contextBridge, ipcRenderer } = require('electron');

contextBridge.exposeInMainWorld('electronAPI', {
  minimizeWindow: () => ipcRenderer.send('minimize-window'),
  maximizeWindow: () => ipcRenderer.send('maximize-window'),
  closeWindow: () => ipcRenderer.send('close-window'),

  // Network monitoring
  networkResetBaseline: () => ipcRenderer.invoke('network-reset-baseline'),
  networkGetStats: () => ipcRenderer.invoke('network-get-stats'),

  // System Idle monitoring
  getSystemIdleTime: () => ipcRenderer.invoke('get-system-idle-time'),

  // Python Monitor Service
  startMonitorService: () => ipcRenderer.invoke('start-monitor-service'),
  stopMonitorService: () => ipcRenderer.invoke('stop-monitor-service'),

  // Listen for service stopped event
  onMonitorServiceStopped: (callback) => {
    ipcRenderer.on('monitor-service-stopped', callback);
  },
});
