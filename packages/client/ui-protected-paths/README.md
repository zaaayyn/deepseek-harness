# @deepseek-ai/dsh-client-ui-protected-paths

English | [中文](README.zh.md)

Protected-paths preference plugin, browser half: the General-settings row that manages the durable list of roots no file mutation may touch. Registered as the `protected-paths` entry (order 30) of `settings.general.item` — after the shipped General rows (agent preset, permission, language, appearance, composer Enter) — the row renders the persisted list with per-entry removal, an add input (Enter submits), and the write state as the row's alert.

The row reads and writes the host `protected-paths` settings namespace through the Settings wire (`describe` / `mutate` with the descriptor revision, so concurrent tabs conflict-check instead of clobbering). The sandbox policy home ([`dsh-sandbox-policy`](../../sandbox/sandbox-policy/README.md)) registers that namespace, unions it with the deployment baseline, and the filesystem fence ([`dsh-fs-sandbox`](../../fs/fs-sandbox/README.md)) refuses mutations under the union in every mode — including `danger-full-access` and approved escalations — so a path added here is enforced by the provider, not by this UI. The row refreshes on the forwarded `settings/document-updated` event for its own namespace and on `connection/reset`; the list is stored in the settings document (`$DSH_HOME/settings.yaml`), so it survives restarts.

The `/client` exports are the plugin body (`apply`/`inject`), the `ProtectedPathsRow` component, the `ProtectedPathsSettingsController` class, and the injected face types.

## Model Experience

### The protected-paths clause (indirect)

#### What the model sees

The `sandbox:policy` runtime-context clause — rendered by the policy owner `dsh-sandbox-policy` — carries the union of the deployment baseline and this namespace's list, and a refused mutation surfaces the `[sandbox: file access denied: protected path …]` marker. This package's UI itself is not model-visible.

#### Token effect

The clause adds a few dozen tokens per protected path on the first request and each effective-list change; unchanged requests add nothing.

#### KV Cache effect

None from this package; the policy context clause changes only when the effective list changes (see `dsh-sandbox-policy`'s README).

## Known Limitations and Deferred Work

- **Web exposure is an explicit allowlist** — the configuration gateway (`dsh-host-apiproxy`) serves only its product allowlist namespaces; `protected-paths` is on that list, so the row reads and writes it. A namespace absent from the list renders its row hidden and its writes `settings-not-exposed`.
- **Filesystem seam only** — the fence governs `write`/`edit`/`str_replace_editor` (and any direct `ctx.fs` caller); bash/pwsh commands under `danger-full-access` are not confined and can still touch a protected root (kernel-level shell deny rules are the deferred phase).
- **Guardrail, not a security boundary** — the union rides the per-call policy of a same-user process; a hostile full-access agent could undo any same-user mechanism.
- **Removal is user-mediated** — a deployment-locked root (configured in `sandbox-policy.protectedPaths`) cannot be removed here; only additions are user-managed.
