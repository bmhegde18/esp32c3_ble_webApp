// Web Bluetooth client for ESP32 BLE control and data plotting
(function () {
  const SERVICE_UUID = '12345678-1234-5678-1234-56789abcdef0';
  const CONTROL_CHAR_UUID = '12345678-1234-5678-1234-56789abcdef1';
  const NOTIFY_CHAR_UUID = '12345678-1234-5678-1234-56789abcdef2';

  let device, server, controlChar, notifyChar;
  const statusEl = document.getElementById('status');

  // Historical data storage: array of {timestamp, a0, a1, a2, a3}
  let allData = [];
  const colors = [
    'rgb(75, 192, 192)',
    'rgb(255, 99, 132)',
    'rgb(54, 162, 235)',
    'rgb(255, 206, 86)'
  ];
  const labels = ['A0', 'A1', 'A2', 'A3'];

  // Chart.js setup with 4 datasets
  const ctx = document.getElementById('dataChart').getContext('2d');
  const chartData = {
    labels: [],
    datasets: [
      { label: 'A0', data: [], borderColor: colors[0], fill: false, borderWidth: 2 },
      { label: 'A1', data: [], borderColor: colors[1], fill: false, borderWidth: 2 },
      { label: 'A2', data: [], borderColor: colors[2], fill: false, borderWidth: 2 },
      { label: 'A3', data: [], borderColor: colors[3], fill: false, borderWidth: 2 }
    ]
  };
  // Ensure zoom plugin is registered (works with several possible global names)
  try {
    if (window.Chart && !Chart.registry.plugins.get('zoom')) {
      const possible = [
        window.chartjsPluginZoom,
        window.ChartZoom,
        window.chartjs_plugin_zoom,
        window['chartjs-plugin-zoom']
      ];
      for (const p of possible) {
        if (p) { Chart.register(p); break; }
      }
    }
  } catch (e) { /* ignore */ }

  const chart = new Chart(ctx, {
    type: 'line',
    data: chartData,
    options: {
      responsive: true,
      animation: false,
      scales: {
        x: {
          type: 'linear',
          title: { display: true, text: 'Time' },
          ticks: {
            callback: function(value) { return new Date(value).toLocaleTimeString(); }
          }
        },
        y: { beginAtZero: false }
      },
      plugins: {
        zoom: {
          pan: { enabled: true, mode: 'x', modifierKey: 'ctrl' },
          zoom: { wheel: { enabled: true }, pinch: { enabled: true }, mode: 'x' },
          // plugin drag can be inconsistent on mac; we still leave drag disabled and implement our own
          drag: { enabled: false }
        }
      }
    }
  });

  function logStatus(s) { statusEl.textContent = s; }

  async function connect() {
    try {
      logStatus('Requesting device...');
      device = await navigator.bluetooth.requestDevice({
        filters: [{ services: [SERVICE_UUID] }],
        optionalServices: [SERVICE_UUID]
      });
      device.addEventListener('gattserverdisconnected', onDisconnected);

      logStatus('Connecting to GATT...');
      server = await device.gatt.connect();
      const service = await server.getPrimaryService(SERVICE_UUID);

      controlChar = await service.getCharacteristic(CONTROL_CHAR_UUID);
      notifyChar = await service.getCharacteristic(NOTIFY_CHAR_UUID);

      await notifyChar.startNotifications();
      notifyChar.addEventListener('characteristicvaluechanged', handleNotification);

      document.getElementById('connectBtn').disabled = true;
      document.getElementById('disconnectBtn').disabled = false;
      logStatus('Connected: ' + device.name);
    } catch (err) {
      console.error(err);
      logStatus('Connection failed');
    }
  }

  function onDisconnected() {
    logStatus('Disconnected');
    document.getElementById('connectBtn').disabled = false;
    document.getElementById('disconnectBtn').disabled = true;
  }

  async function disconnect() {
    if (!device) return;
    if (device.gatt.connected) device.gatt.disconnect();
    onDisconnected();
  }

  function handleNotification(event) {
    const value = event.target.value;
    try {
      const text = new TextDecoder().decode(value);
      const parts = text.split(',');
      if (parts.length === 4) {
        const a0 = parseFloat(parts[0]);
        const a1 = parseFloat(parts[1]);
        const a2 = parseFloat(parts[2]);
        const a3 = parseFloat(parts[3]);
        if (!isNaN(a0) && !isNaN(a1) && !isNaN(a2) && !isNaN(a3)) {
          pushData(a0, a1, a2, a3);
        }
      }
    } catch (e) { console.warn('Parse error', e); }
  }

  function pushData(a0, a1, a2, a3) {
    const now = Date.now();
    const record = { timestamp: now, a0, a1, a2, a3 };
    allData.push(record);
    // persist to IndexedDB (async)
    addRecord(record).catch(e => console.warn('Add record failed', e));
    updateChartView();
  }

  function updateChartView() {
    const startInput = document.getElementById('timeStart');
    const endInput = document.getElementById('timeEnd');
    let startTime = startInput ? new Date(startInput.value).getTime() : 0;
    let endTime = endInput ? new Date(endInput.value).getTime() : Date.now();
    if (startTime === 0 || isNaN(startTime)) startTime = 0;
    if (endTime === 0 || isNaN(endTime)) endTime = Date.now() + 86400000; // +1 day default
    
    // Filter data by time range
    const filtered = allData.filter(r => r.timestamp >= startTime && r.timestamp <= endTime);
    
    // Update chart with {x:timestamp, y:value} points so x axis can be numeric time
    chart.data.datasets[0].data = filtered.map(r => ({ x: r.timestamp, y: r.a0 }));
    chart.data.datasets[1].data = filtered.map(r => ({ x: r.timestamp, y: r.a1 }));
    chart.data.datasets[2].data = filtered.map(r => ({ x: r.timestamp, y: r.a2 }));
    chart.data.datasets[3].data = filtered.map(r => ({ x: r.timestamp, y: r.a3 }));
    // clear labels (not used with object x values)
    chart.data.labels = [];
    chart.update();
  }

  // Persistence using IndexedDB
  const DB_NAME = 'esp32_ble_db';
  const STORE_NAME = 'records';
  const DB_VERSION = 1;

  function openDB() {
    return new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = (e) => {
        const db = e.target.result;
        if (!db.objectStoreNames.contains(STORE_NAME)) {
          db.createObjectStore(STORE_NAME, { keyPath: 'timestamp' });
        }
      };
      req.onsuccess = (e) => resolve(e.target.result);
      req.onerror = (e) => reject(e.target.error);
    });
  }

  function addRecord(record) {
    return new Promise(async (resolve, reject) => {
      try {
        const db = await openDB();
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.put(record);
        req.onsuccess = () => resolve();
        req.onerror = (e) => reject(e.target.error);
      } catch (e) { reject(e); }
    });
  }

  function getAllRecords() {
    return new Promise(async (resolve, reject) => {
      try {
        const db = await openDB();
        const tx = db.transaction(STORE_NAME, 'readonly');
        const store = tx.objectStore(STORE_NAME);
        const req = store.getAll();
        req.onsuccess = (e) => resolve(e.target.result || []);
        req.onerror = (e) => reject(e.target.error);
      } catch (e) { reject(e); }
    });
  }

  function clearRecords() {
    return new Promise(async (resolve, reject) => {
      try {
        const db = await openDB();
        const tx = db.transaction(STORE_NAME, 'readwrite');
        const store = tx.objectStore(STORE_NAME);
        const req = store.clear();
        req.onsuccess = () => resolve();
        req.onerror = (e) => reject(e.target.error);
      } catch (e) { reject(e); }
    });
  }

  async function loadFromDB() {
    try {
      const records = await getAllRecords();
      // sort by timestamp
      records.sort((a,b) => a.timestamp - b.timestamp);
      allData = records.map(r => ({ timestamp: Number(r.timestamp), a0: r.a0, a1: r.a1, a2: r.a2, a3: r.a3 }));
      updateChartView();
    } catch (e) { console.warn('Load from DB failed', e); }
  }

  async function clearHistory() {
    allData = [];
    try { await clearRecords(); } catch (e) { console.warn('Clear DB failed', e); }
    updateChartView();
  }

  // Export and Import CSV
  async function exportCSV() {
    try {
      const records = await getAllRecords();
      if (!records.length) { alert('No records to export'); return; }
      const lines = [];
      lines.push('iso_ts,ts_ms,a0,a1,a2,a3');
      records.forEach(r => {
        lines.push(`${new Date(r.timestamp).toISOString()},${r.timestamp},${r.a0},${r.a1},${r.a2},${r.a3}`);
      });
      const blob = new Blob([lines.join('\n')], { type: 'text/csv' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `esp32_data_${Date.now()}.csv`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
    } catch (e) { console.warn('Export failed', e); }
  }

  async function importCSVFile(file) {
    if (!file) return;
    const text = await file.text();
    const lines = text.split(/\r?\n/).map(l => l.trim()).filter(l => l.length);
    if (!lines.length) return;
    // skip header if present
    const start = lines[0].toLowerCase().startsWith('iso_ts') ? 1 : 0;
    const toAdd = [];
    for (let i = start; i < lines.length; i++) {
      const parts = lines[i].split(',');
      if (parts.length >= 6) {
        const ts = Number(parts[1]) || Date.parse(parts[0]) || Date.now();
        const a0 = parseFloat(parts[2]);
        const a1 = parseFloat(parts[3]);
        const a2 = parseFloat(parts[4]);
        const a3 = parseFloat(parts[5]);
        if (!isNaN(ts)) toAdd.push({ timestamp: Number(ts), a0, a1, a2, a3 });
      }
    }
    // write to DB and reload
    for (const r of toAdd) {
      try { await addRecord(r); } catch (e) { console.warn('Import record failed', e); }
    }
    await loadFromDB();
  }

  // Zoom helpers: adjust x axis min/max programmatically
  function getXRange() {
    const scale = chart.scales['x'];
    return { min: scale.min, max: scale.max };
  }

  function applyZoomFactor(factor) {
    const scale = chart.scales['x'];
    const min = scale.min;
    const max = scale.max;
    const center = (min + max) / 2;
    const half = (max - min) / 2 * factor;
    chart.options.scales.x.min = Math.floor(center - half);
    chart.options.scales.x.max = Math.ceil(center + half);
    chart.update();
  }

  function resetZoom() {
    chart.options.scales.x.min = undefined;
    chart.options.scales.x.max = undefined;
    chart.update();
  }

  // wire zoom buttons
  const zoomInBtn = document.getElementById('zoomInBtn');
  const zoomOutBtn = document.getElementById('zoomOutBtn');
  const resetZoomBtn = document.getElementById('resetZoomBtn');
  if (zoomInBtn) zoomInBtn.addEventListener('click', () => applyZoomFactor(0.5));
  if (zoomOutBtn) zoomOutBtn.addEventListener('click', () => applyZoomFactor(2));
  if (resetZoomBtn) resetZoomBtn.addEventListener('click', resetZoom);

  // Clear history button
  const clearHistoryBtn = document.getElementById('clearHistoryBtn');
  if (clearHistoryBtn) clearHistoryBtn.addEventListener('click', clearHistory);

  // Export / Import buttons
  const exportBtn = document.getElementById('exportBtn');
  const importBtn = document.getElementById('importBtn');
  const importFile = document.getElementById('importFile');
  if (exportBtn) exportBtn.addEventListener('click', exportCSV);
  if (importBtn && importFile) importBtn.addEventListener('click', () => {
    const f = importFile.files && importFile.files[0];
    if (f) importCSVFile(f);
    else alert('Choose a CSV file first');
  });

  // Load persisted history on startup (IndexedDB)
  loadFromDB();

  // --- Custom select-area (box) zoom implementation ---
  let selectZoomEnabled = true;
  const toggleSelectZoomBtn = document.getElementById('toggleSelectZoomBtn');
  const chartContainer = document.getElementById('chart-container');
  const overlay = document.getElementById('chart-overlay');
  const selectRect = document.getElementById('select-rect');

  if (toggleSelectZoomBtn) {
    toggleSelectZoomBtn.addEventListener('click', () => {
      selectZoomEnabled = !selectZoomEnabled;
      toggleSelectZoomBtn.textContent = `Select Zoom: ${selectZoomEnabled ? 'On' : 'Off'}`;
    });
  }

  // Pan toggle: enable dragging to pan (no modifier) without disturbing other features
  const togglePanBtn = document.getElementById('togglePanBtn');
  let panEnabled = false;
  let prevSelectZoom = selectZoomEnabled;
  if (togglePanBtn) {
    togglePanBtn.addEventListener('click', () => {
      panEnabled = !panEnabled;
      togglePanBtn.textContent = `Pan Drag: ${panEnabled ? 'On' : 'Off'}`;
      // When pan dragging is enabled, disable select-zoom to avoid conflicts
      if (panEnabled) {
        prevSelectZoom = selectZoomEnabled;
        selectZoomEnabled = false;
        if (toggleSelectZoomBtn) toggleSelectZoomBtn.textContent = `Select Zoom: ${selectZoomEnabled ? 'On' : 'Off'}`;
        // allow panning by dragging (no modifier)
        if (chart.options && chart.options.plugins && chart.options.plugins.zoom) {
          chart.options.plugins.zoom.pan.enabled = true;
          chart.options.plugins.zoom.pan.modifierKey = undefined;
        }
      } else {
        // restore previous select-zoom setting
        selectZoomEnabled = prevSelectZoom;
        if (toggleSelectZoomBtn) toggleSelectZoomBtn.textContent = `Select Zoom: ${selectZoomEnabled ? 'On' : 'Off'}`;
        if (chart.options && chart.options.plugins && chart.options.plugins.zoom) {
          chart.options.plugins.zoom.pan.enabled = true;
          chart.options.plugins.zoom.pan.modifierKey = 'ctrl';
        }
      }
      chart.update();
    });
  }

  let selecting = false;
  let startX = 0;
  let startY = 0;
  let panning = false;
  let panStartX = 0;
  let panStartMin = undefined;
  let panStartMax = undefined;

  function toCanvasCoords(evt) {
    const rect = chartContainer.getBoundingClientRect();
    return { x: evt.clientX - rect.left, y: evt.clientY - rect.top };
  }

  chartContainer.addEventListener('mousedown', (evt) => {
    if (evt.button !== 0) return; // left button only
    const pos = toCanvasCoords(evt);
    // If pan mode is active, start panning
    if (panEnabled) {
      panning = true;
      panStartX = pos.x;
      // store current axis min/max (fall back to scale values)
      const scale = chart.scales && chart.scales.x;
      panStartMin = (chart.options && chart.options.scales && chart.options.scales.x && chart.options.scales.x.min !== undefined) ? chart.options.scales.x.min : (scale ? scale.min : undefined);
      panStartMax = (chart.options && chart.options.scales && chart.options.scales.x && chart.options.scales.x.max !== undefined) ? chart.options.scales.x.max : (scale ? scale.max : undefined);
      evt.preventDefault();
      return;
    }

    // Otherwise, if select-zoom is enabled, start selection
    if (!selectZoomEnabled) return;
    // prevent other interactions
    evt.preventDefault();
    selecting = true;
    startX = pos.x; startY = pos.y;
    overlay.style.display = 'block';
    selectRect.style.display = 'block';
    selectRect.style.left = `${startX}px`;
    selectRect.style.top = `${startY}px`;
    selectRect.style.width = `0px`;
    selectRect.style.height = `0px`;
  });

  window.addEventListener('mousemove', (evt) => {
    if (panning) {
      // compute pixel delta and convert to value delta
      const pos = toCanvasCoords(evt);
      try {
        const vStart = chart.scales.x.getValueForPixel(panStartX);
        const vNow = chart.scales.x.getValueForPixel(pos.x);
        const delta = vStart - vNow; // amount to shift axis
        if (panStartMin !== undefined && panStartMax !== undefined) {
          chart.options.scales.x.min = Math.floor(panStartMin + delta);
          chart.options.scales.x.max = Math.ceil(panStartMax + delta);
          chart.update('none');
        }
      } catch (e) { /* ignore conversion errors */ }
      return;
    }

    if (!selecting) return;
    const pos = toCanvasCoords(evt);
    const x = Math.min(pos.x, startX);
    const y = Math.min(pos.y, startY);
    const w = Math.abs(pos.x - startX);
    const h = Math.abs(pos.y - startY);
    selectRect.style.left = `${x}px`;
    selectRect.style.top = `${y}px`;
    selectRect.style.width = `${w}px`;
    selectRect.style.height = `${h}px`;
  });

  window.addEventListener('mouseup', (evt) => {
    if (panning) {
      panning = false;
      return;
    }
    if (!selecting) return;
    selecting = false;
    overlay.style.display = 'none';
    selectRect.style.display = 'none';
    const pos = toCanvasCoords(evt);
    const x1 = Math.min(pos.x, startX);
    const x2 = Math.max(pos.x, startX);
    // Convert canvas pixel positions to chart x values
    try {
      const v1 = chart.scales.x.getValueForPixel(x1);
      const v2 = chart.scales.x.getValueForPixel(x2);
      if (!isNaN(v1) && !isNaN(v2) && Math.abs(v2 - v1) > 0) {
        chart.options.scales.x.min = Math.floor(Math.min(v1, v2));
        chart.options.scales.x.max = Math.ceil(Math.max(v1, v2));
        chart.update();
      }
    } catch (e) { console.warn('Select zoom failed', e); }
  });

  async function writeGPIO(pin, value) {
    if (!controlChar) { console.warn('No control characteristic'); return; }
    const payload = `${pin},${value}`; // simple CSV protocol (GPIO)
    const data = new TextEncoder().encode(payload);
    try { await controlChar.writeValue(data); }
    catch (e) { console.error('Write failed', e); }
  }

  async function writeLED(r, g, b) {
    if (!controlChar) { console.warn('No control characteristic'); return; }
    const payload = `LED,${r},${g},${b}`; // LED control protocol
    const data = new TextEncoder().encode(payload);
    try { await controlChar.writeValue(data); }
    catch (e) { console.error('LED write failed', e); }
  }

  // UI wiring
  document.getElementById('connectBtn').addEventListener('click', connect);
  document.getElementById('disconnectBtn').addEventListener('click', disconnect);

  document.querySelectorAll('.gpio-btn').forEach(b => {
    b.addEventListener('click', () => {
      const pin = b.dataset.pin;
      const value = b.dataset.value !== undefined ? b.dataset.value : '1';
      writeGPIO(pin, value);
    });
  });

  // RGB buttons
  document.querySelectorAll('.rgb-btn').forEach(b => {
    b.addEventListener('click', () => {
      const r = parseInt(b.dataset.r || '0');
      const g = parseInt(b.dataset.g || '0');
      const bl = parseInt(b.dataset.b || '0');
      writeLED(r, g, bl);
    });
  });

  document.getElementById('rgbOffBtn').addEventListener('click', () => writeLED(0,0,0));

  document.getElementById('setColorBtn').addEventListener('click', () => {
    const hex = document.getElementById('colorPicker').value;
    const r = parseInt(hex.slice(1,3),16);
    const g = parseInt(hex.slice(3,5),16);
    const b = parseInt(hex.slice(5,7),16);
    writeLED(r,g,b);
  });

  // Time range update
  const updateRangeBtn = document.getElementById('updateRangeBtn');
  if (updateRangeBtn) {
    updateRangeBtn.addEventListener('click', updateChartView);
  }

  // expose for debugging
  window.ESP = { connect, disconnect, writeGPIO, pushData, updateChartView, allData };
})();
