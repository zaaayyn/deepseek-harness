/** `settings.local-dev-plugins` namespace dictionaries (the tab's copy). */

/** Simplified Chinese dictionary (the key-set source of truth). */
export const zh = {
  'tab': '本地开发插件',
  'description': '本会话中开发过的插件台账，按生命周期分类展示。',
  'status.available': '可用',
  'status.archived': '已废弃',
  'status.removed': '已移除',
  'kind.repo': '仓库正式包',
  'kind.dynamic': '动态插件',
  'kind.standalone': '独立项目',
  'record.protected-paths.name': 'Protected Paths（受保护路径）',
  'record.protected-paths.purpose': '通用设置中管理受保护路径；文件围栏在任何模式下拒绝其下的变更，清单持久化于 settings.yaml。',
  'record.protected-paths.detail': '仓库包 ui-protected-paths + sandbox-policy 设置分区 + fs-sandbox 围栏 + apiproxy 暴露白名单。',
  'record.stats-balance.name': 'Stats Balance（余额读数）',
  'record.stats-balance.purpose': '在输入框下方的会话统计条中显示当前模型的平台余额读数。',
  'record.stats-balance.detail': '独立项目 dsh-stats-balance，并已并入仓库工作区（host/stats-balance + ui-stats-balance）。',
  'record.vision-v2.name': 'Vision Bridge v2（dsh-visual-plugin）',
  'record.vision-v2.purpose': '主模型无视觉能力时，自动把图片转为结构化证据文本（agent/pre-step + llm/stream），带 OpenAI 兼容引擎故障切换链、可选的 DeepSeek OCR 前置层与 SSRF 防护的 URL 读取。',
  'record.vision-v2.detail': '独立项目 dsh-vision-v2（v0.3.0），部署为 vision-bridge 行；配置在 设置 → 插件 → 插件配置。',
  'record.protected-paths-guard.name': 'Protected Paths Guard（prot-1）',
  'record.protected-paths-guard.purpose': '第一版交互原型：设置栏目 + tools/pre-execute 分发前否决。',
  'record.protected-paths-guard.detail': '动态插件，被正式实现取代，随进程消失。',
  'record.settings-probe.name': 'Settings Probe（prob-1）',
  'record.settings-probe.purpose': '诊断探针：向运行时上下文输出 settings 命名空间清单与策略保护根。',
  'record.settings-probe.detail': '动态插件，定位问题后已移除。',
} satisfies Record<string, string>

/** The settings.local-dev-plugins namespace key union. */
export type DevPluginsLocaleKey = keyof typeof zh

/** English dictionary, checked complete against the zh key set. */
export const en = {
  'tab': 'Local dev plugins',
  'description': 'The record of plugins developed in this harness session, grouped by lifecycle category.',
  'status.available': 'Available',
  'status.archived': 'Archived',
  'status.removed': 'Removed',
  'kind.repo': 'Repo package',
  'kind.dynamic': 'Dynamic plugin',
  'kind.standalone': 'Standalone project',
  'record.protected-paths.name': 'Protected Paths',
  'record.protected-paths.purpose': 'Manages protected paths in General settings; the filesystem fence refuses mutations under them in every mode, persisted in settings.yaml.',
  'record.protected-paths.detail': 'Repo packages: ui-protected-paths + sandbox-policy settings section + fs-sandbox fence + apiproxy exposure allowlist.',
  'record.stats-balance.name': 'Stats Balance',
  'record.stats-balance.purpose': 'Shows the platform balance of the in-use model as a segment in the composer stats row.',
  'record.stats-balance.detail': 'Standalone project dsh-stats-balance, also merged into the harness workspace (host/stats-balance + ui-stats-balance).',
  'record.vision-v2.name': 'Vision Bridge v2 (dsh-visual-plugin)',
  'record.vision-v2.purpose': 'When the main model has no vision, images are converted to structured evidence text automatically (agent/pre-step + llm/stream), with an OpenAI-compatible engine failover chain, optional DeepSeek OCR pre-layer, and SSRF-guarded URL reads.',
  'record.vision-v2.detail': 'Standalone project dsh-vision-v2 (v0.3.0), deployed as the vision-bridge row; configured in Settings → Plugins → Plugin configuration.',
  'record.protected-paths-guard.name': 'Protected Paths Guard (prot-1)',
  'record.protected-paths-guard.purpose': 'First interactive prototype: settings row + tools/pre-execute dispatch veto.',
  'record.protected-paths-guard.detail': 'Dynamic plugin, replaced by the shipped implementation, gone with the process.',
  'record.settings-probe.name': 'Settings Probe (prob-1)',
  'record.settings-probe.purpose': 'Diagnostic probe: reported the live settings namespaces and policy protected roots into the runtime context.',
  'record.settings-probe.detail': 'Dynamic plugin, removed after diagnosing the exposure issue.',
} satisfies Record<DevPluginsLocaleKey, string>
