# @deepseek-ai/dsh-client-ui-stats-balance

Web 平台余额读数插件：在输入框下方的会话统计条（`conversation.composer.dock.stats`）
里追加一段"余额"，显示当前会话所用模型对应平台的账户余额。

浏览器半区在宿主路由 `GET /api/plugin/stats-balance?session=<id>`（由
`@deepseek-ai/dsh-host-stats-balance` 提供）上拉取余额：挂载时立即刷新，
之后每 60 秒刷新一次，卸载即停。余额来自宿主按会话解析出的 provider 路由，
账号 key 只在宿主侧解析，浏览器只拿到金额。

展示规则：

- `ready` → `余额 ¥12.34`（CNY/USD/EUR/JPY 用符号，其他币种用代码前缀）；
- 刷新中保留上一次的值；`unconfigured` / `error` → `余额 --`；
- `unsupported`（该 provider 未配置余额端点）与首次加载前不渲染，不占位。

## Model Experience

无直接模型可见性：该插件只读宿主余额路由并渲染文本，不进入会话日志、
不参与模型请求。

#### KV Cache effect

无；不接触 KV 缓存。

## Known Limitations and Deferred Work

- 余额是账号维度（provider 路由），同一路由内切换模型不改变余额。
- 余额数据来自平台接口，可能滞后于实际扣费（以平台为准）。
- 只展示第一个币种行；多币种账户暂不聚合展示。
