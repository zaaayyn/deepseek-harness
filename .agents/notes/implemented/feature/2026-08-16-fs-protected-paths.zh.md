# Agent Note：受保护路径——凌驾于所有沙箱模式之上的部署拒绝清单

Status: implemented

[English](2026-08-16-fs-protected-paths.md) | 中文

## 问题

`danger-full-access` 意味着「模型可以修改任何文件」：该预设把 `sandbox: danger-full-access` 与 `approval: never` 配对，fs 围栏对 `writeText`/`editText` 不加围栏直接委托，bash/pwsh 则完全绕过约束。一个希望让 agent 拥有宽泛文件权限、同时让少数目录不可触碰（文档、第二个仓库、凭据文件）的部署没有任何旋钮——模型与这些路径之间没有任何东西拒绝变更，也不存在能拦下它的批准提示。

功能需求是一份拒绝清单：即使在完全访问下，受保护目录中的文件也不得修改。要实施它，需要确定这类规则应归属何处——[跨家族 fs 沙箱 note](2026-07-14-cross-family-fs-sandbox.md) 已经把策略归属位置（`ctx.sandboxPolicy`）和提供方围栏定为强制点——并说明为何那些显而易见的捷径（动态插件监听、服务包装、OS ACL）每条都满足不了需求。

## 决策

### `protectedPaths` 归属策略归属位置，并随策略携带

`ctx.sandboxPolicy` 新增 `protectedPaths: string[]` 配置键，加载时与 `workspaceRoot` 完全一样解析为绝对文件系统标识。`resolve()` 把清单携带在返回的 `SandboxExecutionPolicy` 上（`protectedPaths?: readonly string[]`，部署未保护任何路径时缺席——空配置不改变任何解析出的结构，因此现有消费方与断言都不受影响）。清单非空时，沙箱上下文贡献在每种模式下追加一条条款，让模型一次性知道哪些路径在任何模式下（包括已批准的升级）都不可修改。

### 围栏在任何模式下都最先拒绝受保护目标

`dsh-fs-sandbox` 的 `checkedTarget` 在模式阶梯之前检查受保护包含关系，并采用与 workspace-write 相同的 TOCTOU 收窄：立即重新规范化目标（`resolve` 对最深的已存在祖先做 realpath），再用 `isPathUnder` 与每个受保护根目录比较。命中时抛出独立的结构化 `FS_PROTECTED_PATH`——而非 `FS_SANDBOX_DENIED`——让工具层能区分硬拒绝（不存在重试）与模式拒绝（存在已批准的升级）。受保护检查执行并放行后，变更用那个新鲜目标委托，保持「被检查身份即被变更身份」的不变式；没有受保护根目录时，`danger-full-access` 路径仍逐字返回调用方的目标，与之前行为完全一致。

受保护路径凌驾于所有模式，包括 `danger-full-access` 与已批准的 `sandbox_permissions` 授权：拒绝清单不可用钱买通，因为在 `danger-full-access` 下根本没有批准步骤，一条能被升级买通的规则等于没有规则。

### 标记教导模型：不存在升级

`dsh-sandbox` 在 `sandboxDenialMarker()` 旁新增 `protectedPathMarker()`。`dsh-tool-fs` 与 `dsh-tool-str-replace-editor` 把 `FS_PROTECTED_PATH` 映射为 `[sandbox: file access denied: protected path — …; no sandbox escalation applies]`，后接围栏自己的消息——刻意**不带**同轮次升级提示，因为对任何更宽模式都无法放行的拒绝提示 `sandbox_permissions` 重试，等于说谎。

### 范围之外：shell runner

拒绝清单随 `SandboxExecutionPolicy` 携带，但目前只有进程内 fs 围栏消费它。bash/pwsh runner 忽略 `protectedPaths`；在 `danger-full-access` 下它们完全绕过约束，因此 shell 命令仍可写入、删除或重命名受保护根目录内的文件。把 runner 的拒绝规则扩展过去尚在推迟：完全访问下需要内核级规则（Seatbelt 拒绝过滤器、Windows ACL 豁免、Landlock 拒绝），而不是一条策略字符串；而且同用户进程内策略只是护栏，不是安全边界——完全访问下的恶意 agent 可以撤销任何同用户机制，包括 OS ACL。两个 README 都把这记入已知限制。

## 备选方案

- **用动态 Cordis 插件否决变更**——因三条机制事实而被拒绝：`fs/write-intent`/`fs/edit-intent` 槽位是单槽先到先得，已被 `fs-observation-policy` 占据（它先于任何运行时插件注册，且从不调用 `next()`），后注册的监听器永远不会执行；Cordis 对再次提供同名服务直接抛错（再次 `ctx.provide` `fs` 不可能），因此无法包装后端；完全访问下的 shell 工具不加围栏，即使 fs 否决完美无缺，删除路径仍然敞开。插件只能观察与建议，而这不是所要求的保证。
- **对目录施加 OS 级 ACL／只读属性**——作为机制被拒绝：它们由 agent 所运行的同一位用户设置与撤销，完全访问下的 agent 一条 shell 命令即可解除；而且会降低人类自身的访问能力。作为 DSH 之外的纵深防御仍合理。
- **配置放在 `fs-sandbox` 行而非策略归属位置**——被拒绝：这会重造跨家族 note 已经消除的双归属漂移（沙箱上下文渲染器需要第二个来源，每个未来的强制执行族也需要各自的副本）。策略随调用携带，因此任何后来消费它的后端都会拿到同一份清单。
- **新增错误码 vs 复用 `FS_SANDBOX_DENIED`**——错误码是重试路由器：工具层把 `FS_SANDBOX_DENIED` 映射为标记加升级提示，受保护拒绝若沿用该码就会宣传一次不可能成功的重试。独立的 `FS_PROTECTED_PATH` 让「无升级渲染」成为结构性事实，而非文本巧合。

## 后果

- 任何模式下，指向受保护根目录的 `write`/`edit`（以及 `str_replace_editor` 的 `create`/`str_replace`/`insert`）现在返回 `FS_PROTECTED_PATH` 与无升级标记；磁盘不被触碰；受保护根目录下的读取与列表不受影响（拒绝清单只拦变更）。
- 模型在每次请求的 `sandbox:policy` 上下文条款中看到一次保护清单（每个路径几十个 token），并在每次拒绝时看到标记；两者都进入会话日志。
- 直接调用 `ctx.fs.writeText`/`editText` 的调用方（插件、自定义工具）天然被覆盖——围栏在提供方，不在工具层。
- 完全访问下 shell 仍可触碰受保护根目录——这是本阶段的已记录边界；护栏防止的是顺手与意外破坏，而不是坚定的同用户绕过。

## 测试

- 单元，`dsh-fs-sandbox`：真实文件系统上的受保护矩阵——三种模式下的拒绝、路径等于根目录的包含分支、工作区内指向受保护根目录的符号链接、调用上的已批准 `danger-full-access` 戳、受保护根目录随逐调用策略携带（不带它们的策略不受保护），以及非受保护变更仍然落地。
- 单元，`dsh-sandbox-policy`：规范化、`resolve()` 携带清单、空时缺席、已批准模式覆盖仍保留清单，以及每种模式下精确追加的上下文条款。
- 单元，`dsh-sandbox`：`protectedPathMarker()` 逐字文本。
- 单元，`dsh-tool-fs` 与 `dsh-tool-str-replace-editor`：`FS_PROTECTED_PATH` 映射为标记且不带 `sandbox_permissions` 提示。
- 既有套件钉住：未配置的部署渲染与解析结果与之前逐字节相同。
