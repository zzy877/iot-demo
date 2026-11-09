require('dotenv').config();
const mqtt = require('mqtt');

const url = process.env.MQTT_URL || 'mqtt://127.0.0.1:1883';
const topic = process.env.TOPIC || 'iot/demo/temperature';
const client = mqtt.connect(url, {
  username: process.env.MQTT_USERNAME || undefined,
  password: process.env.MQTT_PASSWORD || undefined,
  reconnectPeriod: 1000,
});

client.on('connect', () => {
  console.log('[SUB] Connected:', url);
  client.subscribe(topic, { qos: 0 }, (error) => {
    if (error) {
      console.error('[SUB] Subscribe error:', error.message);
    } else {
      console.log('[SUB] Subscribed to:', topic);
    }
  });
});

client.on('message', (receivedTopic, payload) => {
  console.log(`[SUB] ${receivedTopic} => ${payload.toString()}`);
});

client.on('error', (error) => {
  console.error('[SUB] Error:', error.message);
});
