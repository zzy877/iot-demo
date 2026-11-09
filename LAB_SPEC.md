采用 Express 框架，为当前 publisher.js 添加数据可视化网页界面。这是课程真实实验，请先提供计划，等我确认后再执行。由当前内置 Agent 完成，不调用子智能体。

请实现以下范围：
1. 保留 publisher.js 每2秒生成 sensor-001 的 temperature、humidity、ts 并发布到 iot/demo/temperature 的原行为。明确标记数据是随机模拟传感器数据，不是真实硬件读数。可以导出 startPublisher 等可测试函数；保留 node publisher.js 独立入口与 npm run pub、npm run sub。
2. 新增 broker.js，使用 aedes 0.51.3 和 node:net 在 127.0.0.1:1883 运行本机 MQTT 服务；server.js 使用 mqtt 订阅同一主题，以实际收到的消息更新数据缓存。不能用页面随机数替代 MQTT 消息链路。
3. 新增 demo.js 和 npm start：协调启动本地 broker、发布者和 Express 网页服务，支持 Ctrl+C 干净退出；同时保留独立启动 broker/pub/sub/web 的脚本。HTTP 只监听 127.0.0.1，端口默认3000，支持 PORT、MQTT_URL、TOPIC 配置。先等 broker 监听，再启动其他模块，避免启动竞态。
4. GET /api/data 返回 latest、history(上限100)、接收统计、非法消息数量、MQTT连接状态、最近数据更新时间和暂停状态。校验 deviceId、ts、temperature、humidity，拒绝无效JSON、非有限数值、非法时间戳和越界湿度，不让坏数据污染图表。无数据时 latest=null、history=[]；超过6秒无新样本则标记 stale。
5. public/index.html、styles.css、app.js：中文深色温湿度监测看板，清晰的模拟数据标识、温度/湿度卡片、设备与更新时间、两条趋势曲线、最近数据表、MQTT连接与数据新鲜度状态。无需外部CDN，使用原生 Canvas 绘图。浏览器同源每2秒轮询，上一请求结束后再调度，连接错误时保留旧值并明确提示。
6. 演示模式提供“暂停发布/继续发布”按钮，对接 POST /api/control 的 pause/resume；暂停只停模拟样本产生，继续后下一周期恢复。独立网页模式若无可控发布者应禁用该按钮并明确说明。接口只接受已知动作，能处理缺失和非法请求。
7. exports 保持可测试：数据校验/缓存可独立调用，broker/publisher/dashboard 的启动与关闭可在测试中使用随机端口、短发布周期（默认仍2000ms）。所有 interval、MQTT clients、HTTP与TCP servers 都要能关闭。subscriber.js 尽量保留原代码。
8. package.json 增加 name/private/version/scripts 与 dependencies express(5.x)、aedes(0.51.3)，保留现有 mqtt/dotenv。提供 .env.example（仅本机示例值）和中文 README，说明数据链路、一键运行和独立运行、配置、验证与限制。

本机 node 可用，但 npm 不在 PATH。你先完成文件实现，不必安装依赖、启动常驻进程、执行 Git 提交或推送；我会用已准备的包管理工具安装并独立测试。不要读取项目外的账号配置或改写 D:\123 原项目，不要做全局环境设置。
