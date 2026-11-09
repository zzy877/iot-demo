'use strict';

const POLL_INTERVAL_MS = 2000;
const TABLE_ROWS = 20;

const els = {
  errorBanner: document.getElementById('errorBanner'),
  mqttStatus: document.getElementById('mqttStatus'),
  freshness: document.getElementById('freshness'),
  updatedValue: document.getElementById('updatedValue'),
  deviceValue: document.getElementById('deviceValue'),
  temperatureValue: document.getElementById('temperatureValue'),
  humidityValue: document.getElementById('humidityValue'),
  temperatureRange: document.getElementById('temperatureRange'),
  humidityRange: document.getElementById('humidityRange'),
  temperatureChart: document.getElementById('temperatureChart'),
  humidityChart: document.getElementById('humidityChart'),
  togglePause: document.getElementById('togglePause'),
  controlHint: document.getElementById('controlHint'),
  dataTable: document.getElementById('dataTable'),
  tableNote: document.getElementById('tableNote'),
};

const state = {
  timer: null,
  inFlight: false,
  paused: false,
  canControl: false,
  controlPending: false,
  history: [],
};

function formatTime(value) {
  if (!value) return '--';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '--';
  return date.toLocaleTimeString('zh-CN', { hour12: false });
}

function formatValue(value, digits = 2) {
  return typeof value === 'number' && Number.isFinite(value) ? value.toFixed(digits) : '--';
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, (character) => {
    const map = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
    return map[character];
  });
}

function setPill(element, text, tone) {
  element.textContent = text;
  element.className = `pill pill-${tone}`;
}

function rangeText(samples, key, unit) {
  const values = samples
    .map((sample) => sample[key])
    .filter((value) => typeof value === 'number' && Number.isFinite(value));
  if (!values.length) return '--';
  const min = Math.min(...values).toFixed(1);
  const max = Math.max(...values).toFixed(1);
  return `${min} – ${max} ${unit}`;
}

function drawChart(canvas, samples, key, color) {
  const context = canvas.getContext('2d');
  if (!context) return;

  const dpr = window.devicePixelRatio || 1;
  const width = canvas.clientWidth;
  const height = canvas.clientHeight;
  if (!width || !height) return;

  const pixelWidth = Math.round(width * dpr);
  const pixelHeight = Math.round(height * dpr);
  if (canvas.width !== pixelWidth || canvas.height !== pixelHeight) {
    canvas.width = pixelWidth;
    canvas.height = pixelHeight;
  }

  context.setTransform(dpr, 0, 0, dpr, 0, 0);
  context.clearRect(0, 0, width, height);

  const padding = { top: 16, right: 12, bottom: 24, left: 46 };
  const plotWidth = width - padding.left - padding.right;
  const plotHeight = height - padding.top - padding.bottom;

  const points = samples.filter(
    (sample) => typeof sample[key] === 'number' && Number.isFinite(sample[key]),
  );

  context.font = '12px system-ui, -apple-system, "Segoe UI", sans-serif';
  context.textBaseline = 'middle';

  if (!points.length) {
    context.fillStyle = 'rgba(142, 160, 181, 0.9)';
    context.textAlign = 'center';
    context.fillText('暂无数据', width / 2, height / 2);
    return;
  }

  let min = Math.min(...points.map((sample) => sample[key]));
  let max = Math.max(...points.map((sample) => sample[key]));
  if (min === max) {
    min -= 1;
    max += 1;
  }
  const span = max - min;
  min -= span * 0.12;
  max += span * 0.12;

  context.strokeStyle = 'rgba(148, 163, 184, 0.16)';
  context.fillStyle = 'rgba(142, 160, 181, 0.85)';
  context.lineWidth = 1;
  context.textAlign = 'right';

  const gridSteps = 3;
  for (let step = 0; step <= gridSteps; step += 1) {
    const ratio = step / gridSteps;
    const value = min + (max - min) * ratio;
    const y = padding.top + plotHeight - ratio * plotHeight;
    context.beginPath();
    context.moveTo(padding.left, y);
    context.lineTo(padding.left + plotWidth, y);
    context.stroke();
    context.fillText(value.toFixed(1), padding.left - 8, y);
  }

  const xAt = (index) => {
    if (points.length === 1) return padding.left + plotWidth;
    return padding.left + (index / (points.length - 1)) * plotWidth;
  };
  const yAt = (value) => padding.top + plotHeight - ((value - min) / (max - min)) * plotHeight;

  context.beginPath();
  points.forEach((sample, index) => {
    const x = xAt(index);
    const y = yAt(sample[key]);
    if (index === 0) {
      context.moveTo(x, y);
    } else {
      context.lineTo(x, y);
    }
  });
  context.strokeStyle = color;
  context.lineWidth = 2;
  context.lineJoin = 'round';
  context.lineCap = 'round';
  context.stroke();

  const lastPoint = points[points.length - 1];
  context.beginPath();
  context.arc(xAt(points.length - 1), yAt(lastPoint[key]), 3, 0, Math.PI * 2);
  context.fillStyle = color;
  context.fill();

  context.fillStyle = 'rgba(142, 160, 181, 0.85)';
  context.textBaseline = 'bottom';
  context.textAlign = 'left';
  context.fillText(formatTime(points[0].ts), padding.left, height - 4);
  context.textAlign = 'right';
  context.fillText(formatTime(lastPoint.ts), padding.left + plotWidth, height - 4);
}

function drawCharts() {
  drawChart(els.temperatureChart, state.history, 'temperature', '#ff9f6b');
  drawChart(els.humidityChart, state.history, 'humidity', '#5bc0ff');
}

function renderTable() {
  const rows = state.history.slice(-TABLE_ROWS).reverse();
  if (!rows.length) {
    els.dataTable.innerHTML = '<tr><td colspan="4" class="empty">暂无数据</td></tr>';
    return;
  }

  els.dataTable.innerHTML = rows
    .map(
      (sample) =>
        `<tr><td>${escapeHtml(sample.deviceId)}</td><td>${formatTime(sample.ts)}</td>` +
        `<td>${formatValue(sample.temperature)} ℃</td><td>${formatValue(sample.humidity)} %</td></tr>`,
    )
    .join('');
}

function updateControl() {
  const button = els.togglePause;

  if (!state.canControl) {
    button.disabled = true;
    button.textContent = '暂停发布';
    els.controlHint.textContent = '独立网页模式：没有可控的发布者，此按钮不可用。';
    return;
  }

  button.disabled = state.controlPending;
  button.textContent = state.paused ? '继续发布' : '暂停发布';
  els.controlHint.textContent = state.paused
    ? '已暂停：停止产生新的模拟样本，曲线与表格保持最后数据。'
    : '运行中：每 2 秒生成一条模拟样本并发布。';
}

function render(data) {
  state.paused = Boolean(data.paused);
  state.canControl = Boolean(data.canControl);
  state.history = Array.isArray(data.history) ? data.history : [];

  const latest = data.latest;
  const stats = data.stats || {};
  const mqtt = data.mqtt || {};
  document.getElementById('dataSourceValue').textContent =
    `MQTT · ${mqtt.topic || '未知主题'} · 每 2 秒一个样本`;

  els.temperatureValue.textContent = latest ? formatValue(latest.temperature) : '--';
  els.humidityValue.textContent = latest ? formatValue(latest.humidity) : '--';
  els.deviceValue.textContent = latest && latest.deviceId ? latest.deviceId : '--';
  els.updatedValue.textContent = formatTime(stats.lastUpdatedAt);

  if (mqtt.connected) {
    setPill(els.mqttStatus, '已连接', 'ok');
  } else {
    setPill(els.mqttStatus, mqtt.status === 'connecting' ? '连接中' : '未连接', 'bad');
  }

  if (!latest) {
    setPill(els.freshness, '等待数据', 'muted');
  } else if (data.stale) {
    setPill(els.freshness, '数据已过期', 'warn');
  } else {
    setPill(els.freshness, '数据新鲜', 'ok');
  }

  els.tableNote.textContent =
    `有效 ${stats.accepted ?? 0} 条 · 无效 ${stats.invalid ?? 0} 条 · 最多保留 100 条`;
  els.temperatureRange.textContent = rangeText(state.history, 'temperature', '℃');
  els.humidityRange.textContent = rangeText(state.history, 'humidity', '%');

  updateControl();
  drawCharts();
  renderTable();
}

function scheduleNext() {
  if (state.timer) clearTimeout(state.timer);
  state.timer = setTimeout(fetchData, POLL_INTERVAL_MS);
}

async function fetchData() {
  if (state.inFlight) return;
  state.inFlight = true;

  try {
    const response = await fetch('/api/data', { cache: 'no-store', signal: AbortSignal.timeout(5000) });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    render(data);
    els.errorBanner.hidden = true;
  } catch (error) {
    els.errorBanner.textContent = `无法获取数据（${error.message}），正在显示上一次结果。`;
    els.errorBanner.hidden = false;
  } finally {
    state.inFlight = false;
    scheduleNext();
  }
}

async function togglePause() {
  if (!state.canControl || state.controlPending) return;

  const action = state.paused ? 'resume' : 'pause';
  state.controlPending = true;
  updateControl();

  try {
    const response = await fetch('/api/control', {
      method: 'POST',
      signal: AbortSignal.timeout(5000),
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ action }),
    });

    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);

    state.paused = Boolean(data.paused);
    els.errorBanner.hidden = true;
  } catch (error) {
    els.errorBanner.textContent = `控制失败：${error.message}`;
    els.errorBanner.hidden = false;
  } finally {
    state.controlPending = false;
    updateControl();
  }
}

let resizeTimer = null;

window.addEventListener('resize', () => {
  if (resizeTimer) clearTimeout(resizeTimer);
  resizeTimer = setTimeout(drawCharts, 120);
});

els.togglePause.addEventListener('click', togglePause);

updateControl();
fetchData();
