'use strict';

const HISTORY_LIMIT = 100;
const STALE_MS = 6000;
const TIMESTAMP_MIN = Date.UTC(2020, 0, 1);
const TIMESTAMP_FUTURE_TOLERANCE_MS = 60 * 1000;

function isFiniteNumber(value) {
  return typeof value === 'number' && Number.isFinite(value);
}

function validateSample(input, now = Date.now()) {
  if (input === null || typeof input !== 'object' || Array.isArray(input)) {
    return { ok: false, reason: 'sample must be a JSON object' };
  }

  const { deviceId, ts, temperature, humidity } = input;

  if (typeof deviceId !== 'string' || deviceId.trim() === '') {
    return { ok: false, reason: 'deviceId must be a non-empty string' };
  }

  if (!Number.isInteger(ts) || ts < TIMESTAMP_MIN || ts > now + TIMESTAMP_FUTURE_TOLERANCE_MS) {
    return { ok: false, reason: 'ts must be a valid millisecond timestamp' };
  }

  if (!isFiniteNumber(temperature)) {
    return { ok: false, reason: 'temperature must be a finite number' };
  }

  if (!isFiniteNumber(humidity) || humidity < 0 || humidity > 100) {
    return { ok: false, reason: 'humidity must be a finite number between 0 and 100' };
  }

  return {
    ok: true,
    value: { deviceId: deviceId.trim(), ts, temperature, humidity },
  };
}

function createStore(options = {}) {
  const historyLimit = options.historyLimit ?? HISTORY_LIMIT;
  const staleMs = options.staleMs ?? STALE_MS;
  const now = options.now || Date.now;

  let latest = null;
  let lastAcceptedAt = null;
  const history = [];
  const stats = { received: 0, accepted: 0, invalid: 0, lastUpdatedAt: null };

  function ingest(raw) {
    stats.received += 1;
    const at = now();

    let parsed = raw;
    if (typeof raw === 'string') {
      try {
        parsed = JSON.parse(raw);
      } catch (error) {
        stats.invalid += 1;
        return { ok: false, reason: 'payload is not valid JSON' };
      }
    }

    const result = validateSample(parsed, at);
    if (!result.ok) {
      stats.invalid += 1;
      return result;
    }

    history.push({ ...result.value });
    history.sort((a, b) => a.ts - b.ts);
    if (history.length > historyLimit) {
      history.splice(0, history.length - historyLimit);
    }
    latest = { ...history[history.length - 1] };

    lastAcceptedAt = at;
    stats.accepted += 1;
    stats.lastUpdatedAt = at;

    return { ok: true, value: { ...latest } };
  }

  function snapshot() {
    const at = now();
    return {
      latest: latest ? { ...latest } : null,
      history: history.map((sample) => ({ ...sample })),
      stats: { ...stats },
      stale: latest === null || at - lastAcceptedAt > staleMs,
    };
  }

  return {
    ingest,
    snapshot,
    getLatest: () => (latest ? { ...latest } : null),
    getHistory: () => history.map((sample) => ({ ...sample })),
    getStats: () => ({ ...stats }),
  };
}

module.exports = {
  HISTORY_LIMIT,
  STALE_MS,
  TIMESTAMP_MIN,
  TIMESTAMP_FUTURE_TOLERANCE_MS,
  validateSample,
  createStore,
};
