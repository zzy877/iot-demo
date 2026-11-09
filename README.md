# iot-demo

物联网设计与创新课程实践项目：用 MQTT 传输温湿度数据，并通过 Express 网页看板展示。

> **数据声明：本项目的数据由 `publisher.js` 使用 `Math.random()` 随机生成，属于模拟传感器数据，不是真实硬件采集，不能用于真实监测、告警或结论分析。**

## 数据链路

```text
publisher.js（每 2 秒随机生成 sensor-001 的样本）
   → 本机 MQTT Broker（aedes，127.0.0.1:1883）
   → server.js 订阅 iot/demo/temperature，只把实际收到的消息写入缓存
   → 浏览器每 2 秒轮询 GET /api/data，用 Canvas 绘制趋势
```

- 主题：`iot/demo/temperature`，QoS 0（至多一次，可能丢消息）。
- 样本字段：`deviceId`、`ts`（毫秒时间戳）、`temperature`（℃）、`humidity`（%RH）。
- 历史缓存最多 100 条；超过 6 秒没有新的有效样本标记为 `stale`。
- 页面数据不会用随机数生成，完全来自 MQTT 链路。

## 主要文件

| 文件 | 说明 |
|---|---|
| `publisher.js` | 发布端，可独立运行；导出 `startPublisher`、`createSample` |
| `subscriber.js` | 原订阅端，保持原样，用于命令行验证链路 |
| `broker.js` | 本机 MQTT Broker（aedes + node:net），可独立运行 |
| `server.js` | Express 网页服务与 API，订阅 MQTT 并维护缓存 |
| `demo.js` | 一键启动 Broker、发布者和网页，统一处理 Ctrl+C |
| `store.js` | 数据校验、历史上限、统计与 stale 计算，可独立测试 |
| `public/` | 中文深色看板（原生 Canvas，无外部 CDN） |

## 快速开始（一键演示）

```bash
npm ci
npm start
```

打开 `http://127.0.0.1:3000`。`demo.js` 会先等待 Broker 监听成功，再启动发布者和网页；按 Ctrl+C 会依次停止发布、网页与 Broker。

如果本机 `npm` 不在 PATH，请用可用的包管理工具安装依赖后直接执行：

```bash
node demo.js
```

## 独立运行

分别开终端执行（建议先 Broker，再网页，最后发布者）：

```bash
npm run broker   # 127.0.0.1:1883
npm run web      # http://127.0.0.1:3000
npm run pub      # 每 2 秒发布一条模拟数据
npm run sub      # 可选：命令行订阅验证
```

独立 `web` 模式下没有可控发布者，网页的“暂停发布”按钮会被禁用，后端 `POST /api/control` 返回 409。

## 配置

复制 `.env.example` 为 `.env` 后修改，或直接设置环境变量：

| 变量 | 默认值 | 说明 |
|---|---|---|
| `MQTT_URL` | `mqtt://127.0.0.1:1883` | MQTT Broker 地址 |
| `TOPIC` | `iot/demo/temperature` | 发布与订阅主题 |
| `PORT` | `3000` | 网页 HTTP 端口 |
| `MQTT_USERNAME` | 空 | 可选 MQTT 用户名 |
| `MQTT_PASSWORD` | 空 | 可选 MQTT 密码 |

HTTP 服务只监听 `127.0.0.1`。

## API

### `GET /api/data`

```json
{
  "latest": { "deviceId": "sensor-001", "ts": 1760000000000, "temperature": 22.31, "humidity": 44.82 },
  "history": [],
  "stats": { "received": 12, "accepted": 11, "invalid": 1, "lastUpdatedAt": 1760000000000 },
  "mqtt": { "status": "connected", "connected": true },
  "stale": false,
  "paused": false,
  "canControl": true
}
```

- 无数据时 `latest` 为 `null`，`history` 为 `[]`。
- `history` 按样本时间戳升序排列，保留时间最新的 100 条；乱序到达不会使最新读数倒退。
- 无效 JSON、非有限数值、非法时间戳、越界湿度会被拒绝，只计入 `stats.invalid`，不进入图表。

### `POST /api/control`

只接受 JSON 请求体：

```bash
curl -X POST http://127.0.0.1:3000/api/control \
  -H "Content-Type: application/json" \
  -d "{\"action\":\"pause\"}"
```

- `action` 只能是 `pause` 或 `resume`。
- 缺失或非法动作返回 400；独立网页模式返回 409。
- 暂停只停止产生新的模拟样本，MQTT 连接与定时器保留，继续后下一个周期恢复发布。

## 验证

安装依赖后运行 `npm test`。测试使用临时本地 Broker 和随机端口，覆盖 MQTT 到 HTTP 的真实传输、非法数据过滤、历史上限、暂停恢复、断连和服务关闭。2026 年 11 月 9 日验证：15 项通过，0 项失败。浏览器验收记录见 `VALIDATION.md`。

1. `npm run sub` 应每 2 秒打印一条 `iot/demo/temperature` 消息。
2. 打开看板，温度/湿度卡片与曲线应每 2 秒更新。
3. `curl http://127.0.0.1:3000/api/data` 检查 `stats.accepted` 递增。
4. 在一键演示模式下点击“暂停发布”，曲线停止增长；约 6 秒后新鲜度变为“数据已过期”；点击“继续发布”后恢复。

## 可测试导出

- `store.js`：`validateSample(sample, now)`、`createStore({ historyLimit, staleMs, now })`。
- `broker.js`：`startBroker({ host, port })`，传 `port: 0` 使用随机端口，返回的 `close()` 可关闭 TCP 服务。
- `publisher.js`：`startPublisher({ url, topic, intervalMs, silent })`，返回 `pause()`、`resume()`、`stop()`。
- `server.js`：`startDashboardServer({ port: 0, url, topic, publisherControl, store })`，返回 `close()`。

所有定时器、MQTT 客户端、HTTP 与 TCP 服务都可通过对应的 `stop()` / `close()` 关闭。

## 限制

- 数据全部为随机模拟，不接真实传感器。
- 只演示单个设备 `sensor-001`，缓存保存在内存，重启即丢失。
- QoS 0 不保证送达；订阅端离线期间的消息可能丢失。
- Broker 与网页均无鉴权/TLS，仅监听本机回环地址，不适合公网部署。
- 历史只保留最近 100 条，页面表格展示最近 20 条。

## 开发与依赖说明

本项目由 TRAE 内置 Agent 协助生成，经独立测试后修正了控制接口错误码、Broker 关闭时的等待问题和乱序样本排序。保留了原 `subscriber.js`。发布者在断连期间跳过样本，避免在内存中积压待发数据。

`package.json` 的 `uuid` override 使用兼容的 11.x 修复版本，以消除 Aedes 间接依赖的已知漏洞；锁文件记录实际版本。`npm audit` 的结果会随漏洞库变化，以重新运行的结果为准。

需要可用的 Node.js 与 npm。本次验证使用 Node.js 24.22.1、npm 11.21.2。端口 1883 和 3000 应未被其他程序占用。一键模式使用本机 Broker；使用外部 Broker 时请分别运行 web 与 pub。
