# @deepseek-ai/dsh-host-stats-balance

平台余额网关：为 Web GUI 提供"当前模型所属平台的账户余额"查询。

## 行为

`GET /api/plugin/stats-balance?session=<id>[&provider=<route>]`

- `provider` 缺省时从该会话 live agent 的最新 `request/header` 解析；
- 通过凭证通道（`ctx.credentials`，回退环境变量）解析账号 API key，key 只存在于
  host 进程内，绝不下发浏览器；
- 请求余额端点并规范化 `balance_infos`，按 `cacheSeconds`（默认 60 秒）缓存；
- 响应恒为 `200` + JSON `BalanceOutcome`：
  - `{ ok: true, balances: [{ currency, total, granted, toppedUp }], cachedAt }`
  - `{ ok: false, reason: 'invalid-provider' | 'unconfigured' | 'unsupported' | 'fetch-failed', message? }`

## 配置

```yaml
- id: stats-balance
  name: '@deepseek-ai/dsh-host-stats-balance'
  config:
    cacheSeconds: 60
    providers:
      deepseek-official: {}            # 默认: DEEPSEEK_API_KEY + <base>/user/balance
      my-gateway:
        balanceUrl: https://gateway.example/api/balance
        keyRef: MY_GATEWAY_API_KEY     # 缺省按 <ROUTE>_API_KEY 约定推导
```

官方 DeepSeek 路由（`deepseek-official`）无需配置：keyRef 默认
`DEEPSEEK_API_KEY`，余额地址默认 `$DEEPSEEK_BASE_URL`（未设则
`https://api.deepseek.com`）下的 `/user/balance`。自定义路由不配
`balanceUrl` 即视为不支持，返回 `unsupported`。

同一平台的其他路由（如 llm-deepseek 适配器注册的 `deepseek-vision`）与官方
路由共用同一个账户，在 profile 的用户补丁层补一行即可（余额地址/key 与官方
路由相同）：

```yaml
- id: stats-balance
  config:
    providers:
      deepseek-vision:
        balanceUrl: https://api.deepseek.com/user/balance
        keyRef: DEEPSEEK_API_KEY
```

profile 用户层支持热更新（HMR 监视 cordis.patch.yml），改完无需重启。

## Known Limitations and Deferred Work

- 余额是账号维度（按 provider 路由），不是模型维度；同一路由下切换模型不会改变余额。
- 会话侧只读 `request/header` 的最近一次日志；空白会话（尚无请求）返回
  `invalid-provider`，由客户端隐藏该段。
- 多币种余额原样逐条返回，客户端只取第一条展示。
- 平台余额可能延迟（DeepSeek 官方余额接口为准），缓存窗口内不重查。
