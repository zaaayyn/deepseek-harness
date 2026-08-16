# Agent Note：持久化受保护路径——部署基线之上的设置托管并集

Status: implemented

[English](2026-08-16-durable-protected-paths-settings.md) | 中文

## 问题

[受保护路径围栏](2026-08-16-fs-protected-paths.md)把拒绝清单做成了部署配置键（`sandbox-policy.protectedPaths`），由文件系统提供方强制执行。它持久但静态：修改意味着编辑 cordis.yml 并重启。第一版交互形态以会话内动态插件交付（设置栏目 + `tools/pre-execute` 否决），验证了交互设计，但随进程消亡——用户要求的是无需改配置、重启后仍然有效的保护。

## 决策

两块协调的仓库级改动（动态插件在部署重建前只是临时替身）。

### `dsh-sandbox-policy` 注册 `protected-paths` settings 分区

策略归属方——策略状态的唯一所有者——通过规范的"可选 settings 消费"接线（`installSettingsSection`）注册 `protected-paths` settings 命名空间（`{ paths: string[] }`，空 base），因此没有 settings 提供方的组合行为与配置完全一致。`resolve()` 把部署基线与该分区取并集，并逐调用规范化（沿用现有 `resolveWorkspaceRoot` 处理），按规范身份去重。

契约是并集而非覆盖：settings 的解析会让用户分区整体替换 base 层，因此 base 刻意为空，基线只存在于 `Config`；用户管理的分区可以新增受保护根目录，但永远无法移除部署锁定的根目录。沙箱上下文条款与围栏无需改动——两者都已消费 `policy.protectedPaths`，因此用户新增项对模型可见，并在下一次变更时被强制执行，无需重启。

### `@deepseek-ai/dsh-client-ui-protected-paths`——通用设置栏目

新客户端插件注册 `settings.general.item` 的 `protected-paths` 条目（order 30），镜像 `ui-permission-presets` 的形态：基于 Settings 链路（`describe`／携带描述符 revision 的 `mutate`——并发标签页冲突检测而非互相覆盖）的 `ProtectedPathsSettingsController`、对转发来的、针对自己命名空间的 `settings/document-updated` 事件与 `connection/reset` 的失效刷新，以及纯 props 的栏目组件（清单逐条移除、添加输入框、写入状态作为栏目警报）。清单存储于设置文档（`$DSH_HOME/settings.yaml`），重启后仍然有效。打包接线遵循客户端清单：`tsconfig.client.json` 聚合、`tsconfig.base.json` 路径别名、web-app bundle 补丁中的 `dsh.client` 行，以及 bundle 依赖。

## 备选方案

- **给动态插件加文件持久化**——被拒绝：插件本身不随重启存活，没有加载者的持久文件只是保护表演；持久化要求强制执行归属方（策略归属位置）与组合以正式包形态交付。
- **用 `storage-domain` 记录替代 settings 命名空间**——被拒绝：settings 提供 schema 校验、冲突检测写入、`settings/updated`／`settings/document-updated` 事件与现成的客户端链路（`describe`/`mutate`）——存储中枢需要全部重新发明。
- **用户分区替换基线（settings 的原生合并）**——被拒绝：会被 UI 静默截断的安全清单是隐患；并集让部署锁定的根目录保持权威。
- **客户端直接写部署 cordis.yml**——被拒绝：运行时配置编辑不会热加载，且混淆用户状态与部署状态。

## 后果

- 在通用设置中添加的路径，在下一次变更时即被提供方围栏在任何模式下强制执行（包括 `danger-full-access` 与已批准的升级）、出现在模型的 `sandbox:policy` 条款中、重启后仍然有效；当它同时也是部署基线根目录时，UI 无法将其移除。
- 并集在每次 `resolve()` 调用时规范化——每次能力调用几次 realpath 系统调用，作为"无缓存可失效"（settings 提交与下一次强制执行之间不存在陈旧窗口）的代价被接受。
- shell runner 在 `danger-full-access` 下仍然忽略受保护根目录；UI 与两个 README 都写明该边界（内核级 shell 拒绝规则仍是暂缓阶段）。
- 动态插件 `prot-1` 在部署重建替换它之前保持运行；其槽位 id（`protected-paths`）与正式栏目冲突，因此 bundle 更新后必须移除该插件。

## 测试

- 单元，`dsh-sandbox-policy`：命名空间注册、并集与规范去重、用户分区下部署锁定根目录仍保留、携带并集的会话解析、渲染合并清单的上下文条款、无 settings 提供方时的仅配置回退，以及随 fiber 的命名空间释放（HMR 安全）。
- 客户端：controller 规格（带 revision 冲突检测的 load/add/remove、空白/重复/可写性防护、失败与过期响应遏制、dispose）、栏目规格（清单渲染、按钮与回车添加、移除、错误警报、不可用时 null、忙/只读禁用），以及真实上下文的插件规格（栏目注册、注入面、按命名空间过滤的失效、connection-reset 刷新、HMR 释放）。
- 既有套件钉住：未配置的部署渲染与解析结果与之前逐字节相同。
