# Agent Note: LLM 图片准入新增按路由覆盖的扩展点

Status: implemented

English | [English](2026-08-16-llm-image-admission-override.md) | 中文

## 问题

Web 图片准入的两道门——`api-proxy` 里的 `prompt` 上传检查和 `selectModel` 图片锁——仅凭 `resolveModelInfo(...).inputModalities` 决定路由是否接受图片输入（[Web 多模态图片输入与持久附件](../feature/2026-07-22-web-multimodal-image-input-and-durable-attachments.md)）。明确声明纯文本的路由（交付的 DeepSeek 路由）因此拒绝一切上传，也拒绝切换到任何含图片的会话。一个在请求时把图片块转成文本的桥接插件（`agent/pre-step` 重写）需要这些门禁放行它所覆盖的纯文本路由，但适配器注册对已占用的路由抛 `DUPLICATE_ADAPTER`，而且 catalog 必须继续报告该路由真实的纯文本能力，模型选择器才不至于说谎。在「适配器声明了什么」与「该部署是否允许在这条路由上接受图片」之间没有任何扩展点。

## 决策

`LlmRuntime` 拥有一个按路由的图片准入覆盖注册表，与适配器注册一样绑定生命周期：

- `declareImageInput(provider, model?)` 把某一个确切模型或整条路由标记为可接受图片输入，并返回释放函数。声明按 key 引用计数，因此一个释放的调用方不能撤销另一个仍存活的调用方所声明的路由，而重载中的插件会随其 fiber 一并释放声明。
- `isImageAdmitted(provider, model, signal?)` 回答门禁：路由被声明，或解析出的元数据没有明确排除图片（显式 `image` 模态，或模态缺席——即原有的「未知即放行」行为）时为真。只有明确纯文本且无声明的路由才被拒绝。

`api-proxy` 的两道门（`prompt` 上传准入与 `selectModel` 图片锁）现在改问 `isImageAdmitted`，不再内联模态检查。没有任何声明时行为与原来逐字节一致，因此该扩展点是纯增量的。`read_image` 工具的门禁（tool-fs 里的 `assertImageCapableRoute`，见[最小 read-image 工具](../feature/2026-08-10-minimal-read-image-tool.md)）刻意保持严格：工具结果会进入持久历史，无法携带图片的路由必须继续拒绝。

## 曾考虑的替代方案

- **替换已占用路由上的适配器**：否决——`registerAdapter` 按设计抛 `DUPLICATE_ADAPTER`，插件不能遮蔽交付路由，遮蔽也会伪造模型 catalog。
- **让图片完全不进消息**（粘贴转路径式，ModLens 路线）：对 harness 扩展点而言否决——准入门禁的存在正是为了不让 ImageBlock 落到无法序列化它们的路由上，而持久日志应当保留真实图片以供回放和展示，只有模型绑定的请求携带文本。
- **单独的新注册表服务**：否决——该决策是 llm 路由属性，门禁本就持有 `ctx.llm`，为一张 map 新增服务只会带来组合行和注入边。

## 结果

- 桥接插件可以放行它所转换的纯文本路由上的图片上传与切换，而无需改动适配器元数据：模型 catalog 继续报告 `['text']`，选择器保持诚实。
- 未知模态路由继续放行；显式纯文本路由在声明前继续拒绝；声明按 effect 作用域并引用计数。
- 生成的 cordis API/catalog 文档与 `llm-streaming` 子系统页面已携带这两个新方法。
