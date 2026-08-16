# @deepseek-ai/dsh-client-ui-protected-paths

[English](README.md) | 中文

受保护路径偏好插件（浏览器半区）：通用设置页中管理"任何文件变更都不得触碰的根目录"持久清单的栏目。注册为 `settings.general.item` 的 `protected-paths` 条目（order 30，位于内置通用行——agent 预设、权限、语言、外观、Composer Enter——之后），栏目渲染持久清单（每条可移除）、添加输入框（回车提交），并把写入状态显示为栏目的警报文本。

栏目通过 Settings 链路读写宿主的 `protected-paths` settings 命名空间（`describe`／携带描述符 revision 的 `mutate`，因此并发标签页冲突检测而非互相覆盖）。沙箱策略归属方（[`dsh-sandbox-policy`](../../sandbox/sandbox-policy/README.md)）注册该命名空间，将其与部署基线取并集；文件系统围栏（[`dsh-fs-sandbox`](../../fs/fs-sandbox/README.md)）在任何模式下（包括 `danger-full-access` 与已批准的升级）拒绝并集之下的变更——因此在这里添加的路径由提供方强制执行，而不是由本 UI。栏目在转发来的、针对自己命名空间的 `settings/document-updated` 事件以及 `connection/reset` 时刷新；清单存储于设置文档（`$DSH_HOME/settings.yaml`），重启后仍然保留。

`/client` 导出为插件主体（`apply`/`inject`）、`ProtectedPathsRow` 组件、`ProtectedPathsSettingsController` 类与注入面类型。

## 模型体验

### 受保护路径条款（间接）

#### 模型看到的内容

`sandbox:policy` 运行时上下文条款——由策略归属方 `dsh-sandbox-policy` 渲染——携带部署基线与本命名空间清单的并集；被拒绝的变更呈现 `[sandbox: file access denied: protected path …]` 标记。本包的 UI 本身对模型不可见。

#### Token 影响

首次请求与有效清单每次变化时，每个受保护路径增加几十个 token 的条款；未变化的请求不增加内容。

#### KV Cache 影响

本包无影响；策略上下文条款只在有效清单变化时改变（见 `dsh-sandbox-policy` 的 README）。

## 已知限制与暂缓事项

- **Web 暴露是显式白名单**：配置网关（`dsh-host-apiproxy`）只提供其产品白名单中的命名空间；`protected-paths` 在该名单上，因此栏目可以读写它。不在名单中的命名空间会让其栏目隐藏、写入返回 `settings-not-exposed`。
- **仅覆盖文件系统 seam**：围栏约束 `write`/`edit`/`str_replace_editor`（以及任何直接调用 `ctx.fs` 的调用方）；`danger-full-access` 下的 bash/pwsh 命令不受约束，仍可触碰受保护根目录（shell 内核级拒绝规则是暂缓阶段）。
- **护栏，而非安全边界**：并集随同用户进程的逐调用策略携带；恶意的 full access agent 可以撤销任何同用户机制。
- **移除由用户操作**：部署锁定的根目录（配置在 `sandbox-policy.protectedPaths`）无法在这里移除；只有新增是用户管理的。
