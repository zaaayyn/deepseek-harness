# @deepseek-ai/dsh-client-ui-local-dev-plugins

English | [中文](README.zh.md)

Local-dev-plugins record tab plugin, browser half: the read-only ledger of plugins developed in this harness session, contributed as the `local-dev` tab (order 20) of the Plugins settings section — beside the shipped `configurable` (plugin configuration) and `all` (plugin inventory) tabs. The tab groups records by lifecycle category (`available` 可用 / `archived` 已废弃 / `removed` 已移除) and renders one card per record: name, implementation-form badge (`repo` package / `dynamic` plugin / `standalone` project), purpose, and a detail line.

The record lives in `src/client/records.ts` as a static curated array; localized copy lives in the locale dictionary under `record.<id>.*`. Updating the record is one entry plus its locale copy, then a rebuild — the tab itself is read-only and makes no wire calls, so the plugin needs only the `slots` and `locale` services.

The `/client` exports are the plugin body (`apply`/`inject`), the `DevPluginsTab` component, the record types, and the locale key union.

## Model Experience

### None (record tab)

#### What the model sees

None: the tab renders a static record and never enters the session log, the model context, or telemetry.

#### Token effect

None; no request-time content is added by this package.

#### KV Cache effect

None; no history tail is touched.

## Known Limitations and Deferred Work

- **Static record** — adding a plugin to the ledger is a code change plus rebuild; there is no UI for editing entries.
- **Harness-session record only** — the entries document the plugins developed in this session; they are not derived from the runtime Loader inventory (that is the `all` tab's job).
