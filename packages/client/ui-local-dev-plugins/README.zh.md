# @deepseek-ai/dsh-client-ui-local-dev-plugins

[English](README.md) | 中文

本地开发插件记录标签插件（浏览器半区）：本 harness 会话中开发过的插件的只读台账，注册为插件设置分区的 `local-dev` 标签（order 20）——与内置的 `configurable`（插件配置）和 `all`（插件列表）标签并列。标签按生命周期分类（`available` 可用／`archived` 已废弃／`removed` 已移除）分组展示，每条记录一张卡片：名称、实现形态徽标（`repo` 仓库正式包／`dynamic` 动态插件／`standalone` 独立项目）、用途与说明行。

记录以静态策划数组的形式存放在 `src/client/records.ts`；本地化文案位于语言字典的 `record.<id>.*` 键下。更新记录 = 一条数据加一段文案，然后重建——标签本身只读、不做任何网络调用，因此插件只需要 `slots` 与 `locale` 两个服务。

`/client` 导出为插件主体（`apply`/`inject`）、`DevPluginsTab` 组件、记录类型与语言键联合。

## 模型体验

### 无（记录标签）

#### 模型看到的内容

无：该标签渲染静态记录，永不进入会话日志、模型上下文或遥测。

#### Token 影响

无；本包不增加任何请求时内容。

#### KV Cache 影响

无；不触碰历史尾部。

## 已知限制与暂缓事项

- **静态记录**：向台账添加插件需要改代码并重建；没有 UI 编辑入口。
- **仅记录本会话的插件**：条目记录的是本会话开发的插件，不从运行时 Loader 清单推导（那是 `all` 标签的职责）。
