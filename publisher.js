require('dotenv').config();
const mqtt = require('mqtt');

const url = process.env.MQTT_URL || 'mqtt://127.0.0.1:1883';
const topic = process.env.TOPIC || 'iot/demo/temperature';
const client = mqtt.connect(url, {
  username: process.env.MQTT_USERNAME || undefined,
  password: process.env.MQTT_PASSWORD || undefined,
});
let timer;

client.on('connect', () => {
  console.log('[PUB] Connected:', url);
  if (timer) return;

  timer = setInterval(() => {
    const data = {
      deviceId: 'sensor-001',
      ts: Date.now(),
      temperature: Number((20 + Math.random() * 5).toFixed(2)),
      humidity: Number((40 + Math.random() * 10).toFixed(2)),
    };
    const payload = JSON.stringify(data);

    client.publish(topic, payload, { qos: 0 }, (error) => {
      if (error) {
        console.error('[PUB] Publish error:', error.message);
      } else {
        console.log('[PUB] Sent:', payload);
      }
    });
  }, 2000);
});

client.on('error', (error) => {
  console.error('[PUB] Error:', error.message);
});

process.on('SIGINT', () => {
  clearInterval(timer);
  client.end(false, {}, () => process.exit(0));
});
