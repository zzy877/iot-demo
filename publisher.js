'use strict';

require('dotenv').config();
const mqtt = require('mqtt');

const DEFAULT_URL = 'mqtt://127.0.0.1:1883';
const DEFAULT_TOPIC = 'iot/demo/temperature';
const DEFAULT_INTERVAL_MS = 2000;
const DEFAULT_DEVICE_ID = 'sensor-001';

function createSample(deviceId = DEFAULT_DEVICE_ID, now = Date.now()) {
  return {
    deviceId,
    ts: now,
    temperature: Number((20 + Math.random() * 5).toFixed(2)),
    humidity: Number((40 + Math.random() * 10).toFixed(2)),
  };
}

function startPublisher(options = {}) {
  const url = options.url || process.env.MQTT_URL || DEFAULT_URL;
  const topic = options.topic || process.env.TOPIC || DEFAULT_TOPIC;
  const intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
  const deviceId = options.deviceId || DEFAULT_DEVICE_ID;
  const silent = options.silent === true;

  const client = mqtt.connect(url, {
    username: options.username || process.env.MQTT_USERNAME || undefined,
    password: options.password || process.env.MQTT_PASSWORD || undefined,
  });

  let timer = null;
  let paused = false;
  let stopped = false;
  let stopPromise = null;

  const ready = new Promise((resolve) => {
    if (client.connected) {
      resolve();
      return;
    }
    client.once('connect', () => resolve());
  });

  function publishTick() {
    if (stopped || paused || !client.connected) return;

    const data = createSample(deviceId);
    const payload = JSON.stringify(data);

    client.publish(topic, payload, { qos: 0 }, (error) => {
      if (error) {
        console.error('[PUB] Publish error:', error.message);
      } else if (!silent) {
        console.log('[PUB] Sent:', payload);
      }
    });
  }

  client.on('connect', () => {
    if (!silent) console.log('[PUB] Connected:', url);
    if (timer || stopped) return;
    timer = setInterval(publishTick, intervalMs);
  });

  client.on('error', (error) => {
    console.error('[PUB] Error:', error.message);
  });

  function pause() {
    paused = true;
  }

  function resume() {
    paused = false;
  }

  function stop() {
    if (stopPromise) return stopPromise;
    stopped = true;

    if (timer) {
      clearInterval(timer);
      timer = null;
    }

    stopPromise = new Promise((resolve) => {
      const fallback = setTimeout(() => client.end(true), 1000);
      fallback.unref();
      client.end(false, {}, () => { clearTimeout(fallback); resolve(); });
    });
    return stopPromise;
  }

  return {
    client,
    url,
    topic,
    intervalMs,
    ready,
    pause,
    resume,
    isPaused: () => paused,
    isStopped: () => stopped,
    stop,
  };
}

if (require.main === module) {
  const publisher = startPublisher();
  const shutdown = () => {
    publisher.stop().then(() => process.exit(0));
  };
  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

module.exports = {
  DEFAULT_URL,
  DEFAULT_TOPIC,
  DEFAULT_INTERVAL_MS,
  DEFAULT_DEVICE_ID,
  createSample,
  startPublisher,
};
