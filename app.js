/* ════════════════════════════════════════════════════════════════
   CarbEngine v3.0 — Application Logic
   System-wide digital sustainability tracker:
   Global device activity + Internet usage → Combined carbon footprint
   Uses Python monitor service for OS-level input tracking
   ════════════════════════════════════════════════════════════════ */

const CarbEngine = (() => {
  'use strict';

  // ── State ──
  const state = {
    isMonitoring: false,
    sessionStart: null,
    clicks: 0,
    keystrokes: 0,
    totalTimeMs: 0,
    activeTimeMs: 0,
    idleTimeMs: 0,
    lastActivityTime: null,
    isUserIdle: false,
    idleStartTime: null,

    // System monitor service
    monitorWs: null,
    monitorServiceAvailable: false,
    systemWideActive: false, // true when Python service is providing data

    // Internet tracking
    net: {
      available: false,     // Whether Electron network API is available
      download: 0,          // bytes received (session delta)
      upload: 0,            // bytes sent (session delta)
      downloadSpeed: 0,     // bytes/sec current
      uploadSpeed: 0,       // bytes/sec current
    },

    // Timelines for charts
    timeline: {
      labels: [],
      clicks: [],
      keys: [],
      energy: [],
      netDown: [],   // cumulative MB download
      netUp: [],     // cumulative MB upload
    },

    // Session history (stored in localStorage)
    sessions: [],

    // Feed items
    feedItems: [],
    maxFeedItems: 60,
  };

  // ── Config (from settings inputs) ──
  const config = {
    get devicePower() { return parseFloat(document.getElementById('device-power')?.value) || 50; },
    get emissionFactor() { return parseFloat(document.getElementById('emission-factor')?.value) || 700; },
    get idleThreshold() { return (parseFloat(document.getElementById('idle-threshold')?.value) || 12) * 1000; },
    get chartInterval() { return parseInt(document.getElementById('chart-interval')?.value) || 2000; },
    get netEnergyFactor() { return parseFloat(document.getElementById('net-energy-factor')?.value) || 0.1; },
    get netPollInterval() { return parseInt(document.getElementById('net-poll-interval')?.value) || 2000; },
  };

  // ── Intervals / Timers ──
  let timerInterval = null;
  let chartInterval = null;
  let idleCheckInterval = null;
  let netPollInterval = null;

  // ── Charts ──
  let activityTimelineChart = null;
  let carbonSplitChart = null;  // Dashboard: Device vs Internet CO₂
  let activeIdleChart = null;
  let energyTimelineChart = null;
  let sourceSplitChart = null;   // Analytics: Carbon source split
  let activityDistChart = null;
  let netTimelineChart = null;   // Internet: data over time
  let netSplitChart = null;      // Internet: upload vs download

  // ══════════════════ INITIALIZATION ══════════════════

  function init() {
    setupNavigation();
    setupTitleBar();
    setupColorTheme();
    loadSessions();
    initCharts();
    bindActivityListeners();
    detectNetworkCapability();
    updateStorageUsed();
    updateSystemMonitorBadge();

    // Listen for service stopped events
    if (window.electronAPI && window.electronAPI.onMonitorServiceStopped) {
      window.electronAPI.onMonitorServiceStopped(() => {
        if (state.isMonitoring) {
          state.systemWideActive = false;
          updateSystemMonitorBadge();
          addFeedItem('idle-event', 'System monitor service disconnected');
        }
      });
    }

    console.log('%c🌿 CarbEngine v3.0 Initialized', 'color: #22c55e; font-weight: bold; font-size: 14px;');
  }

  // ══════════════════ NAVIGATION ══════════════════

  function setupNavigation() {
    const navItems = document.querySelectorAll('.nav-item');
    navItems.forEach(item => {
      item.addEventListener('click', () => {
        const section = item.dataset.section;
        navItems.forEach(n => n.classList.remove('active'));
        item.classList.add('active');
        document.querySelectorAll('.content-section').forEach(s => s.classList.remove('active'));
        document.getElementById(`section-${section}`).classList.add('active');

        // Refresh charts when switching sections
        setTimeout(() => {
          if (section === 'analytics') { energyTimelineChart?.resize(); activityDistChart?.resize(); sourceSplitChart?.resize(); }
          if (section === 'internet') { netTimelineChart?.resize(); netSplitChart?.resize(); }
        }, 100);
      });
    });
  }

  // ══════════════════ TITLE BAR (Electron) ══════════════════

  function setupTitleBar() {
    if (window.electronAPI) {
      document.getElementById('btn-minimize')?.addEventListener('click', () => window.electronAPI.minimizeWindow());
      document.getElementById('btn-maximize')?.addEventListener('click', () => window.electronAPI.maximizeWindow());
      document.getElementById('btn-close')?.addEventListener('click', () => window.electronAPI.closeWindow());
    } else {
      const titlebar = document.getElementById('titlebar');
      if (titlebar) titlebar.style.display = 'none';
      document.getElementById('app-container').style.height = '100vh';
    }
  }

  // ══════════════════ NETWORK CAPABILITY DETECTION ══════════════════

  function detectNetworkCapability() {
    if (window.electronAPI && typeof window.electronAPI.networkGetStats === 'function') {
      state.net.available = true;
      console.log('%c🌐 Network monitoring available (Electron)', 'color: #06b6d4;');
    } else {
      state.net.available = false;
      console.log('%c⚠️ Network monitoring unavailable (browser mode)', 'color: #f97316;');
    }
  }

  // ══════════════════ SYSTEM MONITOR SERVICE ══════════════════

  async function startMonitorService() {
    // Start Python process via Electron main
    if (window.electronAPI && window.electronAPI.startMonitorService) {
      try {
        const result = await window.electronAPI.startMonitorService();
        if (!result.success) {
          console.warn('Failed to start monitor service:', result.error);
          addFeedItem('idle-event', 'System monitor failed to start — install Python deps');
          return false;
        }
      } catch (err) {
        console.warn('Monitor service launch error:', err);
        return false;
      }
    }

    // Connect WebSocket to monitor service
    return new Promise((resolve) => {
      try {
        const ws = new WebSocket('ws://localhost:18923');

        ws.onopen = () => {
          console.log('%c🔗 Connected to system monitor service', 'color: #22c55e;');
          state.monitorWs = ws;
          state.monitorServiceAvailable = true;
          state.systemWideActive = true;
          updateSystemMonitorBadge();

          // Send start command
          ws.send(JSON.stringify({ command: 'start' }));
          addFeedItem('active-event', 'System-wide monitor connected ✓');
          resolve(true);
        };

        ws.onmessage = (event) => {
          try {
            const data = JSON.parse(event.data);
            if (data.type === 'data') {
              handleMonitorData(data);
            }
          } catch (e) { /* ignore parse errors */ }
        };

        ws.onclose = () => {
          console.log('%c⚡ Monitor WebSocket closed', 'color: #f97316;');
          state.monitorWs = null;
          state.systemWideActive = false;
          updateSystemMonitorBadge();
        };

        ws.onerror = (err) => {
          console.warn('Monitor WebSocket error — service may not be running');
          state.monitorWs = null;
          state.systemWideActive = false;
          updateSystemMonitorBadge();
          resolve(false);
        };

        // Timeout if connection takes too long
        setTimeout(() => {
          if (!state.monitorWs) {
            ws.close();
            resolve(false);
          }
        }, 4000);
      } catch (e) {
        console.warn('WebSocket creation failed:', e);
        resolve(false);
      }
    });
  }

  function stopMonitorService() {
    if (state.monitorWs && state.monitorWs.readyState === WebSocket.OPEN) {
      state.monitorWs.send(JSON.stringify({ command: 'stop' }));
      state.monitorWs.close();
    }
    state.monitorWs = null;
    state.systemWideActive = false;
    updateSystemMonitorBadge();

    // Stop Python process
    if (window.electronAPI && window.electronAPI.stopMonitorService) {
      window.electronAPI.stopMonitorService();
    }
  }

  function handleMonitorData(data) {
    if (!state.isMonitoring) return;

    // Update global click/keystroke counts from Python service
    state.clicks = data.clicks || 0;
    state.keystrokes = data.keystrokes || 0;

    // Update network data from Python service (system-wide via psutil)
    if (data.net_rx !== undefined) {
      state.net.download = data.net_rx;
      state.net.upload = data.net_tx;
    }

    // System-wide idle detection from Python service
    if (data.idle_seconds !== undefined) {
      const idleMs = data.idle_seconds * 1000;
      if (idleMs >= config.idleThreshold) {
        if (!state.isUserIdle) {
          markIdle(idleMs);
        }
      } else {
        state.lastActivityTime = Date.now();
        if (state.isUserIdle) {
          markActive();
        }
      }
    }

    // Update UI
    updateDashCounters();
    updateNetworkUI();
  }

  function updateSystemMonitorBadge() {
    const badge = document.getElementById('system-monitor-badge');
    const text = document.getElementById('system-monitor-text');
    if (!badge) return;

    if (state.systemWideActive) {
      badge.classList.add('active');
      if (text) text.textContent = 'System-wide';
    } else {
      badge.classList.remove('active');
      if (text) text.textContent = 'App-only';
    }
  }

  // ══════════════════ ACTIVITY TRACKING ══════════════════

  function bindActivityListeners() {
    // These are kept as fallback for when the Python service isn't running
    document.addEventListener('click', onUserClick);
    document.addEventListener('keydown', onUserKeystroke);
    document.addEventListener('mousemove', onUserActivity);
    document.addEventListener('scroll', onUserActivity);
  }

  function onUserClick(e) {
    if (!state.isMonitoring) return;
    if (state.systemWideActive) return; // Python service handles this
    if (e.target.closest('.header-actions') || e.target.closest('.sidebar-nav') || e.target.closest('#titlebar') || e.target.closest('.settings-card')) return;
    state.clicks++;
    state.lastActivityTime = Date.now();
    markActive();
    updateDashCounters();
    addFeedItem('click', 'Mouse click detected');
  }

  function onUserKeystroke(e) {
    if (!state.isMonitoring) return;
    if (state.systemWideActive) return; // Python service handles this
    if (['Control', 'Alt', 'Shift', 'Meta'].includes(e.key)) return;
    state.keystrokes++;
    state.lastActivityTime = Date.now();
    markActive();
    updateDashCounters();
    addFeedItem('key', `Keystroke detected`);
  }

  function onUserActivity() {
    if (!state.isMonitoring) return;
    if (state.systemWideActive) return; // Python service handles idle
    state.lastActivityTime = Date.now();
    if (state.isUserIdle) markActive();
  }

  function markActive() {
    if (state.isUserIdle) {
      if (state.idleStartTime) {
        state.idleTimeMs += Date.now() - state.idleStartTime;
        state.idleStartTime = null;
      }
      state.isUserIdle = false;
      updateStatusBanner('monitoring', 'Monitoring — Active');
      addFeedItem('active-event', 'User became active (system-wide)');
    }
  }

  function markIdle(sysIdleMs = 0) {
    if (!state.isUserIdle) {
      state.isUserIdle = true;
      if (sysIdleMs > 0 && state.sessionStart) {
        const maxBackdate = Date.now() - state.sessionStart;
        const effectiveSysIdleMs = Math.min(sysIdleMs, maxBackdate);
        state.idleStartTime = Date.now() - effectiveSysIdleMs;
      } else {
        state.idleStartTime = Date.now();
      }
      updateStatusBanner('user-idle', 'Monitoring — Idle');
      addFeedItem('idle-event', 'User went idle (system-wide)');
    }
  }

  async function checkIdle() {
    if (!state.isMonitoring) return;
    if (state.systemWideActive) return; // Python service handles idle

    // Fallback: use Electron powerMonitor
    if (window.electronAPI && typeof window.electronAPI.getSystemIdleTime === 'function') {
      try {
        const sysIdleSeconds = await window.electronAPI.getSystemIdleTime();
        const sysIdleMs = sysIdleSeconds * 1000;

        if (sysIdleMs >= config.idleThreshold) {
          if (!state.isUserIdle) markIdle(sysIdleMs);
        } else {
          if (state.isUserIdle) markActive();
        }
      } catch (err) {
        console.error('System idle check error:', err);
      }
    } else {
      if (!state.lastActivityTime) return;
      if (Date.now() - state.lastActivityTime >= config.idleThreshold && !state.isUserIdle) {
        markIdle(Date.now() - state.lastActivityTime);
      }
    }
  }

  // ══════════════════ MONITORING CONTROLS ══════════════════

  async function startMonitoring() {
    if (state.isMonitoring) return;

    state.isMonitoring = true;
    state.sessionStart = Date.now();
    state.lastActivityTime = Date.now();
    state.clicks = 0;
    state.keystrokes = 0;
    state.totalTimeMs = 0;
    state.activeTimeMs = 0;
    state.idleTimeMs = 0;
    state.isUserIdle = false;
    state.idleStartTime = null;
    state.net.download = 0;
    state.net.upload = 0;
    state.net.downloadSpeed = 0;
    state.net.uploadSpeed = 0;
    state.timeline = { labels: [], clicks: [], keys: [], energy: [], netDown: [], netUp: [] };
    state.feedItems = [];

    // Clear live feed
    document.getElementById('live-feed').innerHTML = '';

    // UI updates
    document.getElementById('btn-start').disabled = true;
    document.getElementById('btn-stop').disabled = false;
    updateStatusBanner('monitoring', 'Monitoring — Active');
    updateMonitorIndicator(true);
    updateNetIndicator(true);
    updateDashCounters();

    // Try to start system-wide monitor service
    addFeedItem('net-event', 'Starting system monitor service...');
    const serviceStarted = await startMonitorService();

    if (serviceStarted) {
      showToast('success', 'System-wide monitoring started', 'Tracking all activity across the OS');
      addFeedItem('active-event', 'System-wide tracking active ✓');
    } else {
      showToast('info', 'Monitoring started (app-only)', 'Install Python + pynput + psutil for system-wide tracking');
      addFeedItem('idle-event', 'Falling back to app-only tracking');

      // Fallback: use Electron network baseline
      if (state.net.available) {
        try {
          await window.electronAPI.networkResetBaseline();
          addFeedItem('net-event', 'Network monitoring baseline set (Electron)');
        } catch (e) {
          console.warn('Network baseline failed:', e);
        }
      }
    }

    // Start intervals
    timerInterval = setInterval(updateTimer, 100);
    idleCheckInterval = setInterval(checkIdle, 1000);
    chartInterval = setInterval(snapshotTimeline, config.chartInterval);

    // Start Electron network polling as fallback
    if (!state.systemWideActive && state.net.available) {
      netPollInterval = setInterval(pollNetworkStats, config.netPollInterval);
    }

    addFeedItem('active-event', 'Monitoring session started');
  }

  function stopMonitoring() {
    if (!state.isMonitoring) return;

    state.isMonitoring = false;

    if (state.isUserIdle && state.idleStartTime) {
      state.idleTimeMs += Date.now() - state.idleStartTime;
      state.idleStartTime = null;
    }

    state.totalTimeMs = Date.now() - state.sessionStart;
    state.activeTimeMs = state.totalTimeMs - state.idleTimeMs;

    clearInterval(timerInterval);
    clearInterval(chartInterval);
    clearInterval(idleCheckInterval);
    clearInterval(netPollInterval);

    // Stop system monitor service
    stopMonitorService();

    document.getElementById('btn-start').disabled = false;
    document.getElementById('btn-stop').disabled = true;
    updateStatusBanner('idle', 'Monitoring stopped');
    updateMonitorIndicator(false);
    updateNetIndicator(false);

    saveSession();

    showToast('info', 'Monitoring stopped', `Session recorded: ${formatDuration(state.totalTimeMs)}`);
    addFeedItem('idle-event', 'Monitoring session ended');
  }

  // ══════════════════ NETWORK POLLING (FALLBACK) ══════════════════

  async function pollNetworkStats() {
    if (!state.isMonitoring || !state.net.available) return;
    if (state.systemWideActive) return; // Python provides network data

    try {
      const result = await window.electronAPI.networkGetStats();
      if (result.success) {
        state.net.download = result.data.rx;
        state.net.upload = result.data.tx;
        state.net.downloadSpeed = result.data.rx_sec;
        state.net.uploadSpeed = result.data.tx_sec;
        updateNetworkUI();
      }
    } catch (e) {
      // Silently handle — network stats may fail intermittently
    }
  }

  function updateNetworkUI() {
    const downMB = bytesToMB(state.net.download);
    const upMB = bytesToMB(state.net.upload);
    const totalMB = downMB + upMB;
    const totalGB = totalMB / 1024;

    // Internet energy & carbon
    const netEnergyKWh = totalGB * config.netEnergyFactor;
    const netCarbonG = netEnergyKWh * config.emissionFactor;

    // Tree absorption equivalent (avg tree absorbs ~22kg CO₂/year ≈ 0.042g/min)
    const treeMinutes = netCarbonG > 0 ? (netCarbonG / 0.042).toFixed(1) : '0';

    // Dashboard internet cards
    setText('dash-net-data', totalMB.toFixed(2));
    setText('dash-net-down', downMB.toFixed(2));
    setText('dash-net-up', upMB.toFixed(2));
    setText('dash-net-carbon', netCarbonG.toFixed(3));

    // Internet page
    setText('inet-total-data', formatDataSize(totalMB));
    setText('inet-download', formatDataSize(downMB));
    setText('inet-upload', formatDataSize(upMB));
    setText('inet-down-speed', formatSpeed(state.net.downloadSpeed));
    setText('inet-up-speed', formatSpeed(state.net.uploadSpeed));
    setText('inet-energy', netEnergyKWh.toFixed(5));
    setText('inet-carbon', netCarbonG.toFixed(4));
    setText('inet-tree-equiv', treeMinutes);

    // Internet progress bars (scale to 100MB for visual)
    setBar('bar-net-total', (totalMB / 100) * 100);
    setBar('bar-net-down', (downMB / 100) * 100);
    setBar('bar-net-up', (upMB / 100) * 100);

    // Internet doughnut (upload vs download)
    if (netSplitChart) {
      netSplitChart.data.datasets[0].data = [downMB || 0.001, upMB || 0.001];
      netSplitChart.update('none');
      setText('net-split-total', formatDataSize(totalMB));
    }

    // Update total carbon banner on dashboard
    updateTotalCarbonBanner();
  }

  // ══════════════════ TIME & CALCULATIONS ══════════════════

  function updateTimer() {
    if (!state.isMonitoring) return;

    const now = Date.now();
    state.totalTimeMs = now - state.sessionStart;

    let currentIdle = state.idleTimeMs;
    if (state.isUserIdle && state.idleStartTime) {
      currentIdle += now - state.idleStartTime;
    }
    state.activeTimeMs = state.totalTimeMs - currentIdle;

    setText('session-timer', formatDuration(state.totalTimeMs));
    setText('mon-active-time', formatDuration(state.activeTimeMs));
    setText('mon-idle-time', formatDuration(currentIdle));

    const activePct = state.totalTimeMs > 0 ? (state.activeTimeMs / state.totalTimeMs) * 100 : 0;
    const idlePct = state.totalTimeMs > 0 ? (currentIdle / state.totalTimeMs) * 100 : 0;
    setBar('bar-active', activePct);
    setBar('bar-idle', idlePct);

    updateEnergyCarbon();
    updateAnalytics(currentIdle);
  }

  function getDeviceEnergy() {
    const activeHours = state.activeTimeMs / 3600000;
    return config.devicePower * activeHours; // Wh
  }

  function getDeviceCarbon(energyWh) {
    return (energyWh / 1000) * config.emissionFactor; // g CO₂
  }

  function getNetEnergy() {
    const totalGB = (bytesToMB(state.net.download) + bytesToMB(state.net.upload)) / 1024;
    return totalGB * config.netEnergyFactor; // kWh
  }

  function getNetCarbon() {
    return getNetEnergy() * config.emissionFactor; // g CO₂
  }

  function updateEnergyCarbon() {
    const deviceEnergy = getDeviceEnergy();
    const deviceCarbon = getDeviceCarbon(deviceEnergy);

    setText('dash-energy', deviceEnergy.toFixed(3));
    setText('dash-carbon', deviceCarbon.toFixed(4));

    updateTotalCarbonBanner();
  }

  function updateTotalCarbonBanner() {
    const deviceCarbon = getDeviceCarbon(getDeviceEnergy());
    const netCarbon = getNetCarbon();
    const totalCarbon = deviceCarbon + netCarbon;

    setText('dash-total-carbon', `${totalCarbon.toFixed(3)} g CO₂`);
    setText('dash-split-device', `${deviceCarbon.toFixed(3)} g`);
    setText('dash-split-internet', `${netCarbon.toFixed(3)} g`);

    // Update carbon split doughnut on dashboard
    if (carbonSplitChart) {
      carbonSplitChart.data.datasets[0].data = [
        deviceCarbon || 0.001,
        netCarbon || 0.001
      ];
      carbonSplitChart.update('none');
      setText('carbon-split-total', `${totalCarbon.toFixed(2)} g`);
    }
  }

  // ══════════════════ UI UPDATES ══════════════════

  function updateDashCounters() {
    animateCounter('dash-clicks', state.clicks);
    animateCounter('dash-keystrokes', state.keystrokes);
    animateCounter('mon-clicks', state.clicks);
    animateCounter('mon-keystrokes', state.keystrokes);

    setBar('bar-clicks', Math.min((state.clicks / 500) * 100, 100));
    setBar('bar-keystrokes', Math.min((state.keystrokes / 2000) * 100, 100));
  }

  function animateCounter(elementId, value) {
    const el = document.getElementById(elementId);
    if (!el) return;
    el.textContent = typeof value === 'number' && value % 1 !== 0 ? value.toFixed(3) : value;
    el.classList.add('bump');
    setTimeout(() => el.classList.remove('bump'), 150);
  }

  function setText(id, text) {
    const el = document.getElementById(id);
    if (el) el.textContent = text;
  }

  function setBar(id, pct) {
    const el = document.getElementById(id);
    if (el) el.style.width = `${Math.min(pct, 100)}%`;
  }

  function updateStatusBanner(status, text) {
    const banner = document.getElementById('status-banner');
    banner.className = `status-banner ${status}`;
    banner.querySelector('.status-text').textContent = text;
  }

  function updateMonitorIndicator(active) {
    const indicator = document.getElementById('monitor-indicator');
    const text = document.getElementById('monitor-status-text');
    if (active) { indicator.classList.add('active'); text.textContent = 'Active'; }
    else { indicator.classList.remove('active'); text.textContent = 'Inactive'; }
  }

  function updateNetIndicator(active) {
    const indicator = document.getElementById('net-indicator');
    const text = document.getElementById('net-status-text');
    if (!indicator) return;
    if (active && (state.net.available || state.systemWideActive)) {
      indicator.classList.add('active'); text.textContent = 'Tracking';
    } else if (active && !state.net.available) {
      text.textContent = 'Electron required';
    } else {
      indicator.classList.remove('active'); text.textContent = 'Not tracking';
    }
  }

  function updateAnalytics(currentIdle) {
    const totalMs = state.totalTimeMs;
    const activeMs = state.activeTimeMs;

    setText('an-total-time', formatDurationLong(totalMs));

    const activePct = totalMs > 0 ? Math.round((activeMs / totalMs) * 100) : 0;
    const idlePct = 100 - activePct;
    setText('an-ratio', `${activePct}% / ${idlePct}%`);

    // Combined energy (device Wh + internet kWh→Wh)
    const deviceEnergy = getDeviceEnergy();
    const netEnergyWh = getNetEnergy() * 1000;
    const totalEnergyWh = deviceEnergy + netEnergyWh;
    setText('an-energy', `${totalEnergyWh.toFixed(4)} Wh`);

    // Combined carbon
    const deviceCarbon = getDeviceCarbon(deviceEnergy);
    const netCarbon = getNetCarbon();
    const totalCarbon = deviceCarbon + netCarbon;
    setText('an-carbon', `${totalCarbon.toFixed(4)} g`);

    // Internet analytics
    const netDataMB = bytesToMB(state.net.download) + bytesToMB(state.net.upload);
    setText('an-net-data', `${netDataMB.toFixed(2)} MB`);
    setText('an-net-carbon', `${netCarbon.toFixed(4)} g`);

    // Active/Idle doughnut
    setText('active-percent', `${activePct}%`);
    if (activeIdleChart) {
      activeIdleChart.data.datasets[0].data = [activePct, idlePct];
      activeIdleChart.update('none');
    }

    // Carbon source split (Analytics)
    if (sourceSplitChart) {
      const devPct = totalCarbon > 0 ? Math.round((deviceCarbon / totalCarbon) * 100) : 50;
      sourceSplitChart.data.datasets[0].data = [deviceCarbon || 0.001, netCarbon || 0.001];
      sourceSplitChart.update('none');
      setText('source-split-pct', `${devPct}%`);
    }
  }

  // ══════════════════ LIVE FEED ══════════════════

  function addFeedItem(type, text) {
    const feed = document.getElementById('live-feed');
    const placeholder = feed.querySelector('.feed-placeholder');
    if (placeholder) placeholder.remove();

    const timeStr = new Date().toLocaleTimeString('en-US', { hour12: false });

    const iconMap = {
      'click': { class: 'click', icon: 'bi-cursor-fill' },
      'key': { class: 'key', icon: 'bi-keyboard-fill' },
      'idle-event': { class: 'idle-event', icon: 'bi-moon-fill' },
      'active-event': { class: 'active-event', icon: 'bi-lightning-charge-fill' },
      'net-event': { class: 'net-event', icon: 'bi-globe2' },
    };

    const cfg = iconMap[type] || iconMap['click'];

    const item = document.createElement('div');
    item.className = 'feed-item';
    item.innerHTML = `
      <span class="feed-time">${timeStr}</span>
      <div class="feed-icon ${cfg.class}"><i class="bi ${cfg.icon}"></i></div>
      <span class="feed-text">${text}</span>
    `;

    feed.insertBefore(item, feed.firstChild);
    while (feed.children.length > state.maxFeedItems) {
      feed.removeChild(feed.lastChild);
    }
  }

  // ══════════════════ CHARTS ══════════════════

  function initCharts() {
    const C = {
      clicks: '#60a5fa', keys: '#a78bfa', active: '#22c55e', idle: '#f97316',
      energy: '#fbbf24', grid: 'rgba(255,255,255,0.04)', tick: 'rgba(255,255,255,0.3)',
      deviceCarbon: '#f87171', netCarbon: '#fb923c',
      netDown: '#22d3ee', netUp: '#818cf8',
    };

    const defaultOpts = {
      responsive: true, maintainAspectRatio: false,
      plugins: { legend: { display: false } },
      scales: {
        x: { grid: { color: C.grid }, ticks: { color: C.tick, font: { family: "'Inter'", size: 10 }, maxTicksLimit: 12 } },
        y: { grid: { color: C.grid }, ticks: { color: C.tick, font: { family: "'Inter'", size: 10 } }, beginAtZero: true },
      },
      animation: { duration: 400, easing: 'easeInOutQuart' },
    };

    // 1. Activity Timeline (Dashboard)
    const ctxAT = document.getElementById('chart-activity-timeline');
    if (ctxAT) {
      activityTimelineChart = new Chart(ctxAT, {
        type: 'line',
        data: {
          labels: [],
          datasets: [
            { label: 'Clicks', data: [], borderColor: C.clicks, backgroundColor: rgba(C.clicks, 0.08), fill: true, tension: 0.4, borderWidth: 2, pointRadius: 0, pointHoverRadius: 4 },
            { label: 'Keystrokes', data: [], borderColor: C.keys, backgroundColor: rgba(C.keys, 0.05), fill: true, tension: 0.4, borderWidth: 2, pointRadius: 0, pointHoverRadius: 4 },
          ],
        },
        options: { ...defaultOpts },
      });
    }

    // 2. Carbon Split Doughnut (Dashboard) — Device vs Internet
    const ctxCS = document.getElementById('chart-carbon-split');
    if (ctxCS) {
      carbonSplitChart = new Chart(ctxCS, {
        type: 'doughnut',
        data: {
          labels: ['Device CO₂', 'Internet CO₂'],
          datasets: [{
            data: [0.001, 0.001],
            backgroundColor: [rgba(C.deviceCarbon, 0.7), rgba(C.netCarbon, 0.7)],
            borderColor: 'transparent', borderWidth: 0, cutout: '72%', borderRadius: 6, spacing: 3,
          }],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: {
            legend: { display: false },
            tooltip: { callbacks: { label: ctx => `${ctx.label}: ${ctx.raw.toFixed(3)} g` } },
          },
          animation: { duration: 600 },
        },
      });
    }

    // 3. Active vs Idle Doughnut (Analytics)
    const ctxAI = document.getElementById('chart-active-idle');
    if (ctxAI) {
      activeIdleChart = new Chart(ctxAI, {
        type: 'doughnut',
        data: {
          labels: ['Active', 'Idle'],
          datasets: [{
            data: [100, 0],
            backgroundColor: [C.active, C.idle],
            borderColor: 'transparent', borderWidth: 0, cutout: '75%', borderRadius: 6, spacing: 3,
          }],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => `${ctx.label}: ${ctx.raw}%` } } },
          animation: { duration: 600 },
        },
      });
    }

    // 4. Energy Timeline (Analytics)
    const ctxET = document.getElementById('chart-energy-timeline');
    if (ctxET) {
      energyTimelineChart = new Chart(ctxET, {
        type: 'bar',
        data: {
          labels: [],
          datasets: [{
            label: 'Energy (Wh)', data: [],
            backgroundColor: rgba(C.energy, 0.5), borderColor: C.energy,
            borderWidth: 1, borderRadius: 4, barPercentage: 0.6,
          }],
        },
        options: {
          ...defaultOpts,
          plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => `Energy: ${ctx.raw.toFixed(5)} Wh` } } },
        },
      });
    }

    // 5. Carbon Source Split (Analytics) — Device vs Internet
    const ctxSS = document.getElementById('chart-source-split');
    if (ctxSS) {
      sourceSplitChart = new Chart(ctxSS, {
        type: 'doughnut',
        data: {
          labels: ['Device', 'Internet'],
          datasets: [{
            data: [0.001, 0.001],
            backgroundColor: [rgba(C.deviceCarbon, 0.6), rgba(C.netCarbon, 0.6)],
            borderColor: 'transparent', borderWidth: 0, cutout: '72%', borderRadius: 6, spacing: 3,
          }],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => `${ctx.label}: ${ctx.raw.toFixed(4)} g CO₂` } } },
          animation: { duration: 600 },
        },
      });
    }

    // 6. Activity Distribution (Analytics)
    const ctxAD = document.getElementById('chart-activity-dist');
    if (ctxAD) {
      activityDistChart = new Chart(ctxAD, {
        type: 'polarArea',
        data: {
          labels: ['Clicks', 'Keystrokes', 'Active %', 'Idle %'],
          datasets: [{
            data: [0, 0, 0, 0],
            backgroundColor: [rgba(C.clicks, 0.5), rgba(C.keys, 0.5), rgba(C.active, 0.5), rgba(C.idle, 0.5)],
            borderColor: [C.clicks, C.keys, C.active, C.idle],
            borderWidth: 1,
          }],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { position: 'bottom', labels: { color: 'rgba(255,255,255,0.5)', font: { family: "'Inter'", size: 10 }, padding: 12, usePointStyle: true, pointStyleWidth: 8 } } },
          scales: { r: { grid: { color: 'rgba(255,255,255,0.04)' }, ticks: { display: false } } },
          animation: { duration: 400 },
        },
      });
    }

    // 7. Network Timeline (Internet page)
    const ctxNT = document.getElementById('chart-net-timeline');
    if (ctxNT) {
      netTimelineChart = new Chart(ctxNT, {
        type: 'line',
        data: {
          labels: [],
          datasets: [
            { label: 'Download (MB)', data: [], borderColor: C.netDown, backgroundColor: rgba(C.netDown, 0.08), fill: true, tension: 0.4, borderWidth: 2, pointRadius: 0, pointHoverRadius: 4 },
            { label: 'Upload (MB)', data: [], borderColor: C.netUp, backgroundColor: rgba(C.netUp, 0.05), fill: true, tension: 0.4, borderWidth: 2, pointRadius: 0, pointHoverRadius: 4 },
          ],
        },
        options: { ...defaultOpts },
      });
    }

    // 8. Network Upload vs Download (Internet page)
    const ctxNS = document.getElementById('chart-net-split');
    if (ctxNS) {
      netSplitChart = new Chart(ctxNS, {
        type: 'doughnut',
        data: {
          labels: ['Download', 'Upload'],
          datasets: [{
            data: [0.001, 0.001],
            backgroundColor: [rgba(C.netDown, 0.7), rgba(C.netUp, 0.7)],
            borderColor: 'transparent', borderWidth: 0, cutout: '72%', borderRadius: 6, spacing: 3,
          }],
        },
        options: {
          responsive: true, maintainAspectRatio: false,
          plugins: { legend: { display: false }, tooltip: { callbacks: { label: ctx => `${ctx.label}: ${ctx.raw.toFixed(2)} MB` } } },
          animation: { duration: 600 },
        },
      });
    }
  }

  function snapshotTimeline() {
    if (!state.isMonitoring) return;

    const label = new Date().toLocaleTimeString('en-US', { hour12: false, hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const energy = getDeviceEnergy();
    const downMB = bytesToMB(state.net.download);
    const upMB = bytesToMB(state.net.upload);

    state.timeline.labels.push(label);
    state.timeline.clicks.push(state.clicks);
    state.timeline.keys.push(state.keystrokes);
    state.timeline.energy.push(energy);
    state.timeline.netDown.push(downMB);
    state.timeline.netUp.push(upMB);

    const maxPoints = 60;
    Object.values(state.timeline).forEach(arr => { while (arr.length > maxPoints) arr.shift(); });

    // Update activity timeline
    if (activityTimelineChart) {
      activityTimelineChart.data.labels = [...state.timeline.labels];
      activityTimelineChart.data.datasets[0].data = [...state.timeline.clicks];
      activityTimelineChart.data.datasets[1].data = [...state.timeline.keys];
      activityTimelineChart.update('none');
    }

    // Update energy timeline
    if (energyTimelineChart) {
      energyTimelineChart.data.labels = [...state.timeline.labels];
      energyTimelineChart.data.datasets[0].data = [...state.timeline.energy];
      energyTimelineChart.update('none');
    }

    // Update network timeline
    if (netTimelineChart) {
      netTimelineChart.data.labels = [...state.timeline.labels];
      netTimelineChart.data.datasets[0].data = [...state.timeline.netDown];
      netTimelineChart.data.datasets[1].data = [...state.timeline.netUp];
      netTimelineChart.update('none');
    }

    // Update activity distribution
    if (activityDistChart) {
      const activePct = state.totalTimeMs > 0 ? Math.round((state.activeTimeMs / state.totalTimeMs) * 100) : 0;
      activityDistChart.data.datasets[0].data = [
        Math.min(state.clicks, 100),
        Math.min(state.keystrokes / 10, 100),
        activePct,
        100 - activePct,
      ];
      activityDistChart.update('none');
    }
  }

  // ══════════════════ REPORT ══════════════════

  function generateReport() {
    if (state.totalTimeMs === 0 && !state.isMonitoring) {
      showToast('warning', 'No data', 'Start a monitoring session first');
      return;
    }

    const totalMs = state.totalTimeMs;
    let currentIdle = state.idleTimeMs;
    if (state.isUserIdle && state.idleStartTime) currentIdle += Date.now() - state.idleStartTime;
    const activeMs = totalMs - currentIdle;

    const deviceEnergy = getDeviceEnergy();
    const deviceCarbon = getDeviceCarbon(deviceEnergy);
    const netEnergyKWh = getNetEnergy();
    const netCarbon = getNetCarbon();
    const totalCarbon = deviceCarbon + netCarbon;

    const downMB = bytesToMB(state.net.download);
    const upMB = bytesToMB(state.net.upload);
    const totalDataMB = downMB + upMB;

    // Device stats
    setText('rpt-total-time', formatDurationLong(totalMs));
    setText('rpt-active-time', formatDurationLong(activeMs));
    setText('rpt-idle-time', formatDurationLong(currentIdle));
    setText('rpt-clicks', state.clicks.toLocaleString());
    setText('rpt-keystrokes', state.keystrokes.toLocaleString());
    setText('rpt-device-energy', `${deviceEnergy.toFixed(4)} Wh`);
    setText('rpt-device-carbon', `${deviceCarbon.toFixed(4)} g`);

    // Internet stats
    setText('rpt-net-total', formatDataSize(totalDataMB));
    setText('rpt-net-download', formatDataSize(downMB));
    setText('rpt-net-upload', formatDataSize(upMB));
    setText('rpt-net-energy', `${netEnergyKWh.toFixed(6)} kWh`);
    setText('rpt-net-carbon', `${netCarbon.toFixed(4)} g`);

    // Combined totals
    setText('rpt-combined-device', `${deviceCarbon.toFixed(3)} g CO₂`);
    setText('rpt-combined-internet', `${netCarbon.toFixed(3)} g CO₂`);
    setText('rpt-combined-total', `${totalCarbon.toFixed(3)} g CO₂`);

    // Eco score
    const ecoScore = calculateEcoScore(totalMs, activeMs, currentIdle, state.clicks, state.keystrokes, totalDataMB);
    updateEcoScore(ecoScore);

    // Suggestions
    generateSuggestions(totalMs, activeMs, currentIdle, state.clicks, state.keystrokes, ecoScore, totalDataMB, netCarbon, deviceCarbon);

    showToast('success', 'Report generated', 'Your complete carbon report is ready');
  }

  function calculateEcoScore(totalMs, activeMs, idleMs, clicks, keystrokes, dataMB) {
    if (totalMs === 0) return 0;

    const activeRatio = activeMs / totalMs;
    const activeScore = activeRatio * 30;

    const totalMinutes = totalMs / 60000;
    const activityPerMin = totalMinutes > 0 ? (clicks + keystrokes) / totalMinutes : 0;
    const densityScore = Math.min(activityPerMin / 60, 1) * 25;

    const idleRatio = idleMs / totalMs;
    const idleScore = (1 - idleRatio) * 25;

    // Internet efficiency: penalize high data usage relative to active time
    const dataMBPerMinActive = (activeMs / 60000) > 0 ? dataMB / (activeMs / 60000) : 0;
    // < 5 MB/min is efficient, > 20 MB/min is heavy
    const netScore = Math.max(0, 20 - Math.min(dataMBPerMinActive / 20, 1) * 20);

    const total = Math.round(activeScore + densityScore + idleScore + netScore);
    return Math.min(Math.max(total, 0), 100);
  }

  function updateEcoScore(score) {
    const scoreEl = document.getElementById('eco-score');
    const ringEl = document.getElementById('eco-ring');
    const ratingEl = document.getElementById('eco-rating');
    const starsEl = document.getElementById('eco-stars');

    animateNumber(scoreEl, 0, score, 1200);

    const circumference = 326.73;
    setTimeout(() => { ringEl.style.strokeDashoffset = circumference - (score / 100) * circumference; }, 200);

    if (score >= 80) { ringEl.style.stroke = '#22c55e'; ratingEl.textContent = 'Excellent! You\'re a digital eco-warrior 🌟'; }
    else if (score >= 60) { ringEl.style.stroke = '#4ade80'; ratingEl.textContent = 'Good efficiency. Room for improvement!'; }
    else if (score >= 40) { ringEl.style.stroke = '#fbbf24'; ratingEl.textContent = 'Moderate. Consider reducing idle & data usage.'; }
    else if (score >= 20) { ringEl.style.stroke = '#f97316'; ratingEl.textContent = 'Low efficiency. Too much idle time or data usage.'; }
    else { ringEl.style.stroke = '#ef4444'; ratingEl.textContent = 'Critical. Your digital habits need attention!'; }

    const starCount = Math.ceil(score / 20);
    starsEl.querySelectorAll('i').forEach((star, i) => {
      star.className = i < starCount ? 'bi bi-star-fill filled' : 'bi bi-star';
    });
  }

  function animateNumber(el, start, end, duration) {
    const startTime = performance.now();
    const diff = end - start;
    function step(currentTime) {
      const progress = Math.min((currentTime - startTime) / duration, 1);
      el.textContent = Math.round(start + diff * (1 - Math.pow(1 - progress, 4)));
      if (progress < 1) requestAnimationFrame(step);
    }
    requestAnimationFrame(step);
  }

  function generateSuggestions(totalMs, activeMs, idleMs, clicks, keystrokes, score, dataMB, netCarbon, deviceCarbon) {
    const list = document.getElementById('suggestions-list');
    list.innerHTML = '';
    const suggestions = [];

    const idleRatio = totalMs > 0 ? idleMs / totalMs : 0;
    const totalMinutes = totalMs / 60000;
    const activityPerMin = totalMinutes > 0 ? (clicks + keystrokes) / totalMinutes : 0;

    // Idle analysis
    if (idleRatio > 0.4) {
      suggestions.push({ type: 'bad', icon: 'bi-exclamation-triangle-fill', title: 'High idle time detected',
        text: `${Math.round(idleRatio * 100)}% of your session was idle. Enable auto-sleep or turn off your screen during breaks.` });
    } else if (idleRatio > 0.2) {
      suggestions.push({ type: 'warn', icon: 'bi-exclamation-circle-fill', title: 'Moderate idle time',
        text: `${Math.round(idleRatio * 100)}% idle time. Try structured breaks instead of leaving your device idle.` });
    } else {
      suggestions.push({ type: 'good', icon: 'bi-check-circle-fill', title: 'Great active ratio!',
        text: `Only ${Math.round(idleRatio * 100)}% idle. You're using your device efficiently.` });
    }

    // Internet suggestions
    if (dataMB > 500) {
      suggestions.push({ type: 'net', icon: 'bi-globe2', title: 'High data usage detected',
        text: `${dataMB.toFixed(0)} MB transferred this session. Reduce video streaming and large file downloads to lower your internet carbon footprint.` });
    } else if (dataMB > 100) {
      suggestions.push({ type: 'warn', icon: 'bi-globe2', title: 'Moderate internet usage',
        text: `${dataMB.toFixed(0)} MB transferred. Consider optimizing background downloads and app update schedules.` });
    } else if (dataMB > 0) {
      suggestions.push({ type: 'good', icon: 'bi-globe2', title: 'Low internet footprint',
        text: `Only ${dataMB.toFixed(1)} MB transferred. Your internet usage is minimal!` });
    }

    // Combined insight
    if (netCarbon > deviceCarbon && dataMB > 50) {
      suggestions.push({ type: 'warn', icon: 'bi-bar-chart-fill', title: 'Internet dominates your carbon footprint',
        text: `Internet activity (${netCarbon.toFixed(2)}g) exceeds device usage (${deviceCarbon.toFixed(2)}g). Reducing streaming and large downloads would have the biggest impact.` });
    }

    if (idleRatio > 0.3 && dataMB > 100) {
      suggestions.push({ type: 'bad', icon: 'bi-exclamation-diamond-fill', title: 'High idle + network usage',
        text: 'Your device was idle while network activity continued. Check for background apps consuming bandwidth unnecessarily.' });
    }

    // Activity density
    if (activityPerMin > 100) {
      suggestions.push({ type: 'good', icon: 'bi-check-circle-fill', title: 'High productivity',
        text: `${Math.round(activityPerMin)} actions/min indicates focused, productive work.` });
    }

    // Eco tips
    suggestions.push({ type: 'good', icon: 'bi-lightbulb-fill', title: 'Reduce screen brightness',
      text: 'Lowering brightness by 20% can reduce energy consumption by ~10%. Use dark mode for OLED screens.' });

    if (totalMinutes > 60) {
      suggestions.push({ type: 'warn', icon: 'bi-clock-fill', title: 'Long session',
        text: `${Math.round(totalMinutes)} min active. Regular breaks improve both productivity and energy savings.` });
    }

    if (score >= 80) {
      suggestions.push({ type: 'good', icon: 'bi-trophy-fill', title: 'Eco Champion! 🏆',
        text: 'Your digital habits are exemplary. Keep it up!' });
    }

    suggestions.forEach(s => {
      const item = document.createElement('div');
      item.className = 'suggestion-item';
      item.innerHTML = `
        <div class="suggestion-icon ${s.type}"><i class="bi ${s.icon}"></i></div>
        <div><strong>${s.title}</strong><p>${s.text}</p></div>
      `;
      list.appendChild(item);
    });
  }

  // ══════════════════ SESSION STORAGE ══════════════════

  function saveSession() {
    const deviceEnergy = getDeviceEnergy();
    const deviceCarbon = getDeviceCarbon(deviceEnergy);
    const netCarbon = getNetCarbon();
    const downMB = bytesToMB(state.net.download);
    const upMB = bytesToMB(state.net.upload);

    const session = {
      date: new Date().toISOString(),
      totalTimeMs: state.totalTimeMs,
      activeTimeMs: state.activeTimeMs,
      idleTimeMs: state.idleTimeMs,
      clicks: state.clicks,
      keystrokes: state.keystrokes,
      deviceEnergy: deviceEnergy,
      deviceCarbon: deviceCarbon,
      netDownloadMB: downMB,
      netUploadMB: upMB,
      netCarbon: netCarbon,
      totalCarbon: deviceCarbon + netCarbon,
      systemWide: state.systemWideActive,
    };

    state.sessions.push(session);
    try { localStorage.setItem('carbengine_sessions', JSON.stringify(state.sessions)); } catch (e) { console.warn('Save failed:', e); }
    updateSessionHistory();
    updateStorageUsed();
  }

  function loadSessions() {
    try {
      const data = localStorage.getItem('carbengine_sessions');
      if (data) { state.sessions = JSON.parse(data); updateSessionHistory(); }
    } catch (e) { state.sessions = []; }
  }

  function updateSessionHistory() {
    const container = document.getElementById('session-history');
    if (state.sessions.length === 0) {
      container.innerHTML = '<div class="feed-placeholder"><i class="bi bi-clock-history"></i><p>No sessions recorded yet</p></div>';
      return;
    }

    container.innerHTML = state.sessions.slice(-20).reverse().map(s => {
      const d = new Date(s.date);
      const dateStr = `${d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' })} ${d.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })}`;
      const netData = ((s.netDownloadMB || 0) + (s.netUploadMB || 0)).toFixed(1);
      const modeIcon = s.systemWide ? '🖥️' : '📱';
      return `
        <div class="session-item">
          <span class="session-date">${dateStr}</span>
          <div class="session-detail">
            <span>${modeIcon} <strong>${s.systemWide ? 'System' : 'App'}</strong></span>
            <span>⏱ <strong>${formatDuration(s.totalTimeMs)}</strong></span>
            <span>🖱 <strong>${s.clicks}</strong></span>
            <span>⌨ <strong>${s.keystrokes}</strong></span>
            <span>🖥 <strong>${(s.deviceCarbon || s.carbon || 0).toFixed(3)}g</strong></span>
            <span>🌐 <strong>${(s.netCarbon || 0).toFixed(3)}g</strong></span>
            <span>📊 <strong>${netData} MB</strong></span>
            <span>☁ <strong>${(s.totalCarbon || s.carbon || 0).toFixed(3)}g</strong></span>
          </div>
        </div>`;
    }).join('');
  }

  function updateStorageUsed() {
    const data = localStorage.getItem('carbengine_sessions') || '';
    const kb = (new Blob([data]).size / 1024).toFixed(1);
    setText('storage-used', `${kb} KB`);
  }

  // ══════════════════ EXPORT ══════════════════

  async function exportPDF() {
    const reportContent = document.getElementById('report-content');
    if (!reportContent) return;

    showToast('info', 'Generating PDF', 'Please wait...');

    try {
      const canvas = await html2canvas(reportContent, {
        backgroundColor: '#0a0f1a', scale: 2, useCORS: true, logging: false,
      });

      const { jsPDF } = window.jspdf;
      const pdf = new jsPDF('p', 'mm', 'a4');
      const imgWidth = 190;
      const imgHeight = (canvas.height * imgWidth) / canvas.width;

      pdf.setFillColor(6, 11, 22);
      pdf.rect(0, 0, 210, 297, 'F');
      pdf.setTextColor(34, 197, 94);
      pdf.setFontSize(22);
      pdf.text('CarbEngine Report', 10, 15);
      pdf.setTextColor(148, 163, 184);
      pdf.setFontSize(10);
      pdf.text(`Generated: ${new Date().toLocaleString()}`, 10, 22);

      pdf.addImage(canvas.toDataURL('image/png'), 'PNG', 10, 28, imgWidth, Math.min(imgHeight, 250));
      pdf.save(`CarbEngine_Report_${new Date().toISOString().split('T')[0]}.pdf`);
      showToast('success', 'PDF exported', 'Report saved successfully');
    } catch (error) {
      console.error('PDF export error:', error);
      showToast('error', 'Export failed', 'Unable to generate PDF');
    }
  }

  function exportSessionData() {
    const blob = new Blob([JSON.stringify(state.sessions, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `carbengine_sessions_${new Date().toISOString().split('T')[0]}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast('success', 'Data exported', 'Session data saved as JSON');
  }

  function clearAllData() {
    if (!confirm('Clear all session data? This cannot be undone.')) return;
    state.sessions = [];
    localStorage.removeItem('carbengine_sessions');
    updateSessionHistory();
    updateStorageUsed();
    showToast('info', 'Data cleared', 'All session data removed');
  }

  // ══════════════════ THEME ══════════════════

  function setupColorTheme() {
    const colorBtns = document.querySelectorAll('.color-btn');
    const colorMap = {
      green: { accent: '#22c55e', light: '#4ade80', dark: '#16a34a' },
      teal: { accent: '#14b8a6', light: '#2dd4bf', dark: '#0d9488' },
      blue: { accent: '#3b82f6', light: '#60a5fa', dark: '#2563eb' },
      purple: { accent: '#a855f7', light: '#c084fc', dark: '#9333ea' },
      amber: { accent: '#f59e0b', light: '#fbbf24', dark: '#d97706' },
    };

    colorBtns.forEach(btn => {
      btn.addEventListener('click', () => {
        colorBtns.forEach(b => b.classList.remove('active'));
        btn.classList.add('active');
        const c = colorMap[btn.dataset.color];
        if (c) {
          document.documentElement.style.setProperty('--accent', c.accent);
          document.documentElement.style.setProperty('--accent-light', c.light);
          document.documentElement.style.setProperty('--accent-dark', c.dark);
          document.documentElement.style.setProperty('--accent-glow', rgba(c.accent, 0.25));
          document.documentElement.style.setProperty('--accent-glow-strong', rgba(c.accent, 0.5));
          document.documentElement.style.setProperty('--border-glass', rgba(c.accent, 0.12));
          document.documentElement.style.setProperty('--border-hover', rgba(c.accent, 0.3));
        }
      });
    });
  }

  // ══════════════════ TOAST ══════════════════

  function showToast(type, title, message) {
    const container = document.getElementById('toast-container');
    const iconMap = { success: 'bi-check-circle-fill', info: 'bi-info-circle-fill', warning: 'bi-exclamation-triangle-fill', error: 'bi-x-circle-fill' };

    const toast = document.createElement('div');
    toast.className = `toast ${type}`;
    toast.innerHTML = `
      <i class="bi ${iconMap[type]} toast-icon"></i>
      <div><strong>${title}</strong><div style="font-size: 0.78rem; color: var(--text-secondary); margin-top: 2px;">${message}</div></div>
    `;

    container.appendChild(toast);
    setTimeout(() => { toast.classList.add('out'); setTimeout(() => toast.remove(), 300); }, 3500);
  }

  // ══════════════════ UTILITIES ══════════════════

  function formatDuration(ms) {
    const s = Math.floor(ms / 1000);
    return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
  }

  function formatDurationLong(ms) {
    const s = Math.floor(ms / 1000);
    const h = Math.floor(s / 3600), m = Math.floor((s % 3600) / 60), sec = s % 60;
    let parts = [];
    if (h > 0) parts.push(`${h}h`);
    parts.push(`${m}m`, `${sec}s`);
    return parts.join(' ');
  }

  function pad(n) { return n.toString().padStart(2, '0'); }

  function bytesToMB(bytes) { return bytes / (1024 * 1024); }

  function formatDataSize(mb) {
    if (mb >= 1024) return `${(mb / 1024).toFixed(2)} GB`;
    return `${mb.toFixed(2)} MB`;
  }

  function formatSpeed(bytesPerSec) {
    if (bytesPerSec >= 1048576) return `${(bytesPerSec / 1048576).toFixed(1)} MB/s`;
    if (bytesPerSec >= 1024) return `${(bytesPerSec / 1024).toFixed(0)} KB/s`;
    return `${Math.round(bytesPerSec)} B/s`;
  }

  function rgba(hex, alpha) {
    const r = parseInt(hex.slice(1, 3), 16);
    const g = parseInt(hex.slice(3, 5), 16);
    const b = parseInt(hex.slice(5, 7), 16);
    return `rgba(${r}, ${g}, ${b}, ${alpha})`;
  }

  // ══════════════════ BOOT ══════════════════

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();

  return { startMonitoring, stopMonitoring, generateReport, exportPDF, exportSessionData, clearAllData };
})();
