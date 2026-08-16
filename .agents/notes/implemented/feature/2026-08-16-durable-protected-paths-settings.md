# Agent Note: Durable protected paths — a settings-managed union over the deployment baseline

Status: implemented

English | [中文](2026-08-16-durable-protected-paths-settings.zh.md)

## Problem

The [protected-paths fence](2026-08-16-fs-protected-paths.md) made the deny-list a deployment-config key (`sandbox-policy.protectedPaths`) enforced by the filesystem provider. That is durable but static: changing it means editing cordis.yml and restarting. A first interactive version shipped as a session-local dynamic plugin (settings row + `tools/pre-execute` veto), which proved the UX but dies with the process — the user asked for protection that survives restarts without configuration edits.

## Decision

Two coordinated pieces, both in the repo (the dynamic plugin is the temporary stand-in until a deployment rebuilds with these).

### `dsh-sandbox-policy` registers the `protected-paths` settings section

The policy home — the single owner of policy state — registers the `protected-paths` settings namespace (`{ paths: string[] }`, empty base) through the canonical optional-settings wiring (`installSettingsSection`), so a composition without a settings provider behaves exactly as configured. `resolve()` unions the deployment baseline with the section and canonicalizes the union per call (the existing `resolveWorkspaceRoot` treatment), deduplicated by canonical identity.

Union, not override, is the contract: the settings resolution would let a user section replace a base layer wholesale, so the base is deliberately empty and the baseline lives only in `Config`; a user-managed section can add protected roots but never remove a deployment-locked one. The sandbox context clause and the fence need no changes — both already consume `policy.protectedPaths`, so a user addition is model-visible and enforced by the next mutation, without a restart.

### `@deepseek-ai/dsh-client-ui-protected-paths` — the General-settings row

A new client plugin registers the `protected-paths` entry (order 30) of `settings.general.item`, mirroring the `ui-permission-presets` shape: a `ProtectedPathsSettingsController` over the Settings wire (`describe`/`mutate` with the descriptor revision — concurrent tabs conflict-check instead of clobbering), invalidation on the forwarded `settings/document-updated` event for its own namespace plus `connection/reset`, and a pure-props row component (list with per-entry removal, add input, write state as the row alert). The list is stored in the settings document (`$DSH_HOME/settings.yaml`), so it survives restarts. Bundle wiring follows the client checklist: `tsconfig.client.json` aggregate, `tsconfig.base.json` path alias, a `dsh.client` row in the web-app bundle patch, and the bundle dependency.

## Alternatives considered

- **Extend the dynamic plugin with file-backed persistence** — rejected: the plugin itself does not survive restart, so a durable file with no loader is protection theater; durability required the enforcement owner (the policy home) and the composition to ship as packages.
- **A `storage-domain` record instead of a settings namespace** — rejected: settings provides schema validation, conflict-checked writes, the `settings/updated`/`settings/document-updated` events, and the existing client wire (`describe`/`mutate`) — the storage hub would need all four re-invented.
- **User section replaces the baseline (settings' native merge)** — rejected: a security list the UI can silently truncate is a footgun; the union keeps deployment-locked roots authoritative.
- **The client writes the deployment cordis.yml** — rejected: runtime config edits do not hot-reload and conflate user state with deployment state.

## Consequences

- A path added in General settings is enforced by the provider fence in every mode (including `danger-full-access` and approved escalations) on the next mutation, appears in the model's `sandbox:policy` clause, survives restarts, and cannot be removed by the UI when it is also a deployment-baseline root.
- The union is canonicalized per `resolve()` call — a handful of realpath syscalls per capability call, accepted as the price of "no cache to invalidate" (no staleness window between a settings commit and the next enforcement).
- Shell runners still ignore protected roots under `danger-full-access`; the UI and both READMEs state the boundary (kernel-level shell deny rules remain the deferred phase).
- The dynamic plugin `prot-1` stays running until a deployment rebuild replaces it; its slot id (`protected-paths`) collides with the shipped row, so the plugin must be removed once the bundle updates.

## Testing

- Unit, `dsh-sandbox-policy`: namespace registration, union + canonical dedupe, deployment-locked roots surviving user sections, session resolution carrying the union, the context clause rendering the merged list, config-only fallback without a settings provider, and namespace disposal with the fiber (HMR safety).
- Client: controller specs (load/add/remove with revision conflict-checking, blank/duplicate/writable guards, failure and stale-response containment, disposal), row specs (list render, add via button and Enter, removal, error alert, unavailable null, busy/read-only disabling), and a real-context plugin spec (row registration, inject face, namespace-scoped invalidation, connection-reset refresh, HMR disposal).
- The pre-existing suites pin that an unconfigured deployment renders and resolves byte-identically to before.
