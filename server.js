'use strict';

require('dotenv').config();
const http = require('node:http');
const path = require('node:path');
const express = require('express');
const mqtt = require('mqtt');
const { createStore, validateSample } = require('./store');

const DEFAULT_URL = 'mqtt://127.0.0.1:1883';
const DEFAULT_TOPIC = 'iot/demo/temperature';
const DEFAULT_PORT = 3000;
const HOST = '127.0.0.1';

function startDashboardServer(options = {}) {
  const url = options.url || process.env.MQTT_URL || DEFAULT_URL;
  const topic = options.topic || process.env.TOPIC || DEFAULT_TOPIC;
  const port = options.port ?? (Number.parseInt(process.env.PORT, 10) || DEFAULT_PORT);
  const silent = options.silent === true;
  const store = options.store || createStore();

  const candidateControl = options.publisherControl || null;
  const publisherControl =
    candidateControl &&
    typeof candidateControl.pause === 'function' &&
    typeof candidateControl.resume === 'function' &&
    typeof candidateControl.isPaused === 'function'
      ? candidateControl
      : null;
  const canControl = publisherControl !== null;

  const client =
    options.client ||
    mqtt.connect(url, {
      reconnectPeriod: 1000,
      username: options.username || process.env.MQTT_USERNAME || undefined,
      password: options.password || process.env.MQTT_PASSWORD || undefined,
    });

  let mqttStatus = client.connected ? 'connected' : 'connecting';

  let markReady = () => {};
  const ready = new Promise((resolve) => {
    markReady = resolve;
  });

  function subscribe() {
    client.subscribe(topic, { qos: 0 }, (error) => {
      if (error) {
        console.error('[WEB] Subscribe error:', error.message);
      } else if (!silent) {
        console.log('[WEB] Subscribed to:', topic);
      }
      markReady();
    });
  }

  client.on('connect', () => {
    mqttStatus = 'connected';
    if (!silent) console.log('[WEB] MQTT connected:', url);
    subscribe();
  });

  if (client.connected) {
    subscribe();
  }

  client.on('reconnect', () => {
    mqttStatus = 'connecting';
  });

  client.on('offline', () => {
    mqttStatus = 'disconnected';
  });

  client.on('close', () => {
    mqttStatus = 'disconnected';
  });

  client.on('error', (error) => {
    console.error('[WEB] MQTT error:', error.message);
  });

  client.on('message', (receivedTopic, payload) => {
    if (receivedTopic !== topic) return;
    store.ingest(payload.toString());
  });

  const app = express();
  app.disable('x-powered-by');
  app.use(express.json({ limit: '16kb' }));
  app.use(express.urlencoded({ extended: false, limit: '16kb' }));

  app.get('/api/data', (req, res) => {
    const snapshot = store.snapshot();

    let paused = false;
    if (publisherControl) {
      try {
        paused = Boolean(publisherControl.isPaused());
      } catch (error) {
        paused = false;
      }
    }

    res.set('Cache-Control', 'no-store');
    res.json({
      ...snapshot,
      mqtt: { status: mqttStatus, connected: mqttStatus === 'connected', topic },
      paused,
      canControl,
    });
  });

  app.post('/api/control', (req, res) => {
    const action = req.body && req.body.action;
    if (typeof action !== 'string' || (action !== 'pause' && action !== 'resume')) {
      res.status(400).json({ ok: false, error: 'action 只接受 pause 或 resume' });
      return;
    }
    if (!publisherControl) {
      res.status(409).json({
        ok: false,
        error: '当前为独立网页模式，没有可控的发布者',
      });
      return;
    }

    try {
      if (action === 'pause') {
        publisherControl.pause();
      } else {
        publisherControl.resume();
      }
    } catch (error) {
      res.status(500).json({ ok: false, error: '发布控制执行失败' });
      return;
    }

    res.json({ ok: true, paused: Boolean(publisherControl.isPaused()) });
  });

  app.use('/api', (req, res) => {
    res.status(404).json({ ok: false, error: 'unknown api' });
  });

  app.use(express.static(path.join(__dirname, 'public'), { index: 'index.html' }));

  app.use((err, req, res, next) => {
    if (err && err.type === 'entity.parse.failed') {
      res.status(400).json({ ok: false, error: '请求体不是合法 JSON' });
      return;
    }
    if (err && Number.isInteger(err.status) && err.status >= 400 && err.status < 500) {
      res.status(err.status).json({ ok: false, error: '请求体不符合接口要求' });
      return;
    }
    console.error('[WEB] Error:', err && err.message ? err.message : err);
    if (res.headersSent) {
      next(err);
      return;
    }
    res.status(500).json({ ok: false, error: '服务器内部错误' });
  });

  const httpServer = http.createServer(app);
  let closed = false;

  async function close() {
    if (closed) return;
    closed = true;

    await new Promise((resolve) => {
      client.end(false, {}, () => resolve());
    });

    await new Promise((resolve) => {
      httpServer.close(() => resolve());
      if (typeof httpServer.closeAllConnections === 'function') {
        httpServer.closeAllConnections();
      }
    });
  }

  return new Promise((resolve, reject) => {
    function onStartupError(error) {
      httpServer.removeListener('listening', onListening);
      client.end(true, {}, () => reject(error));
    }

    function onListening() {
      httpServer.removeListener('error', onStartupError);

      const address = httpServer.address();
      const actualPort = address && typeof address === 'object' ? address.port : port;

      if (!silent) {
        console.log(`[WEB] Listening on http://${HOST}:${actualPort}`);
      }

      httpServer.on('error', (error) => {
        if (!silent) console.error('[WEB] Server error:', error.message);
      });

      resolve({
        app,
        httpServer,
        client,
        store,
        host: HOST,
        port: actualPort,
        url: `http://${HOST}:${actualPort}`,
        ready,
        close,
      });
    }

    httpServer.once('listening', onListening);
    httpServer.once('error', onStartupError);
    httpServer.listen(port, HOST);
  });
}

if (require.main === module) {
  startDashboardServer()
    .then((web) => {
      console.log('[WEB] 独立网页模式：没有可控发布者，暂停按钮将禁用');
      const shutdown = () => {
        web.close().then(() => process.exit(0));
      };
      process.on('SIGINT', shutdown);
      process.on('SIGTERM', shutdown);
    })
    .catch((error) => {
      console.error('[WEB] Failed to start:', error.message);
      process.exit(1);
    });
}

module.exports = {
  DEFAULT_URL,
  DEFAULT_TOPIC,
  DEFAULT_PORT,
  HOST,
  startDashboardServer,
  validateSample,
  createStore,
};
