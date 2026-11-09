'use strict';

require('dotenv').config();
const { startBroker } = require('./broker');
const { startPublisher } = require('./publisher');
const { startDashboardServer } = require('./server');

const DEFAULT_MQTT_URL = 'mqtt://127.0.0.1:1883';
const DEFAULT_TOPIC = 'iot/demo/temperature';
const DEFAULT_MQTT_PORT = 1883;

function getBrokerPort(url) {
  try {
    const parsed = new URL(url);
    return Number(parsed.port) || DEFAULT_MQTT_PORT;
  } catch (error) {
    return DEFAULT_MQTT_PORT;
  }
}

async function main() {
  const mqttUrl = process.env.MQTT_URL || DEFAULT_MQTT_URL;
  const topic = process.env.TOPIC || DEFAULT_TOPIC;
  const brokerPort = getBrokerPort(mqttUrl);

  let broker = null;
  let publisher = null;
  let web = null;
  let shuttingDown = false;

  async function shutdown(signal, exitCode = 0) {
    if (shuttingDown) return;
    shuttingDown = true;

    console.log(`[DEMO] ${signal}，正在关闭...`);

    const forceTimer = setTimeout(() => {
      console.error('[DEMO] 关闭超时，强制退出');
      process.exit(1);
    }, 5000);
    forceTimer.unref();

    try {
      if (publisher) await publisher.stop();
      if (web) await web.close();
      if (broker) await broker.close();
    } catch (error) {
      console.error('[DEMO] Shutdown error:', error.message);
    } finally {
      clearTimeout(forceTimer);
    }

    process.exit(exitCode);
  }

  process.on('SIGINT', () => shutdown('收到 SIGINT'));
  process.on('SIGTERM', () => shutdown('收到 SIGTERM'));

  try {
    broker = await startBroker({ host: '127.0.0.1', port: brokerPort });
    publisher = startPublisher({ url: mqttUrl, topic });
    web = await startDashboardServer({
      url: mqttUrl,
      topic,
      publisherControl: publisher,
    });

    console.log('[DEMO] 模拟数据看板已启动（数据为随机生成，非真实硬件采集）');
    console.log(`[DEMO] Broker: ${broker.url}`);
    console.log(`[DEMO] Web:    ${web.url}`);
    console.log('[DEMO] 按 Ctrl+C 停止所有模块');
  } catch (error) {
    console.error('[DEMO] 启动失败:', error.message);
    await shutdown('启动失败', 1);
  }
}

main();
