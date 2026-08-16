# Agent Note: Protected paths — a deployment deny-list that outranks every sandbox mode

Status: implemented

English | [中文](2026-08-16-fs-protected-paths.zh.md)

## Problem

`danger-full-access` means "the model may modify any file": the preset pairs `sandbox: danger-full-access` with `approval: never`, the fs fence delegates `writeText`/`editText` unfenced, and bash/pwsh bypass confinement entirely. A deployment that wants the agent to work with wide file access while a few directories stay untouchable (documents, a second repository, credential files) has no knob — nothing between the model and those paths refuses a mutation, and no approval prompt exists to catch it.

The feature request is a deny-list: protected directories whose files cannot be modified even under full access. Enforcing it required deciding where such a rule belongs, given the [cross-family fs sandbox note](2026-07-14-cross-family-fs-sandbox.md) already fixed the policy home (`ctx.sandboxPolicy`) and the provider fence as the enforcement point, and why the obvious quick routes (a dynamic plugin listener, service wrapping, OS ACLs) each fail the requirement.

## Decision

### `protectedPaths` lives on the policy home and rides the policy

`ctx.sandboxPolicy` gains a `protectedPaths: string[]` config key, canonicalized to absolute filesystem identity at load exactly like `workspaceRoot`. `resolve()` carries the list on the returned `SandboxExecutionPolicy` (`protectedPaths?: readonly string[]`, absent when the deployment protects nothing — empty config changes no resolved shape, so no existing consumer or assertion moves). The sandbox context contribution appends one clause in every mode when the list is non-empty, so the model is told once which paths no operation may modify, in any mode, including approved escalations.

### The fence refuses protected targets FIRST, in every mode

`dsh-fs-sandbox`'s `checkedTarget` checks protected containment before the mode ladder, with the same TOCTOU narrowing workspace-write already uses: the target is re-canonicalized NOW (`resolve` realpaths the deepest existing ancestor) and compared against each protected root with `isPathUnder`. A hit throws the distinct structured `FS_PROTECTED_PATH` — not `FS_SANDBOX_DENIED` — so the tool layer can tell a hard deny (no retry exists) from a mode deny (an approved escalation exists). When the protected check ran and cleared, the mutation delegates with THAT fresh target, preserving the checked-identity-is-mutated-identity invariant; with no protected roots the `danger-full-access` path still returns the caller's target verbatim, byte-for-byte the prior behavior.

Protected paths outrank every mode, including `danger-full-access` and an approved `sandbox_permissions` grant: the deny-list is not purchasable, because under `danger-full-access` there is no approval step at all and a rule that escalation could buy would be no rule.

### The marker teaches that no escalation exists

`dsh-sandbox` owns a `protectedPathMarker()` next to `sandboxDenialMarker()`. `dsh-tool-fs` and `dsh-tool-str-replace-editor` map `FS_PROTECTED_PATH` to `[sandbox: file access denied: protected path — …; no sandbox escalation applies]` followed by the fence's own message — deliberately WITHOUT the same-turn escalation hint, because hinting a `sandbox_permissions` retry on a refusal that no wider mode could pass would be a lie.

### Out of scope: shell runners

The deny-list rides `SandboxExecutionPolicy`, but only the in-process fs fence consumes it. Bash/pwsh runners ignore `protectedPaths`; under `danger-full-access` they bypass confinement entirely, so a shell command can still write, delete, or rename inside a protected root. Extending the runners' deny rules is deferred: in full access it needs kernel-level rules (Seatbelt deny filters, a Windows ACL carve-out, Landlock denies) rather than a policy string, and the same-user in-process policy is a guardrail, not a security boundary — a hostile agent in full access could undo any same-user mechanism, including OS ACLs. Both READMEs record this as a Known Limitation.

## Alternatives considered

- **A dynamic Cordis plugin that vetoes mutations** — rejected on three mechanical facts: the `fs/write-intent`/`fs/edit-intent` slots are single-slot first-wins already occupied by `fs-observation-policy` (registered before any runtime plugin, and it never calls `next()`), so a later listener never fires; Cordis throws on re-providing an existing service (`ctx.provide` of `fs` again), so wrapping the backend is impossible; and the shell tools in full access run unfenced, so even a perfect fs veto leaves the deletion path open. A plugin can only observe and advise, which the requested guarantee is not.
- **OS-level ACLs / read-only attributes on the directories** — rejected as the mechanism: they are set and removable by the same user the agent runs as, so a full-access agent can undo them with one shell command; and they degrade the human's own access. Still reasonable as an optional defense-in-depth layer outside DSH.
- **Config on the `fs-sandbox` row instead of the policy home** — rejected: it recreates the two-homes-for-one-fact drift the cross-family note eliminated (the sandbox context renderer would need a second source, and every future enforcing family would need its own copy). The policy rides the call, so any backend that later consumes it gets the same list.
- **A new error code vs. reusing `FS_SANDBOX_DENIED`** — the code is the retry router: the tool layer maps `FS_SANDBOX_DENIED` to marker plus escalation hint, so a protected refusal under that code would advertise a retry that cannot succeed. The distinct `FS_PROTECTED_PATH` makes the no-escalation rendering structural, not textual.

## Consequences

- Under any mode, `write`/`edit` (and `str_replace_editor`'s `create`/`str_replace`/`insert`) targeting a protected root now return `FS_PROTECTED_PATH` with the no-escalation marker; the disk is untouched; reads and listings under protected roots are unaffected (the deny-list gates mutations only).
- The model sees the protected list once per request in the `sandbox:policy` context clause (a few dozen tokens per path) and the marker on each refusal; both are session-logged.
- Direct `ctx.fs.writeText`/`editText` callers (plugins, custom tools) are covered by construction — the fence is in the provider, not the tool layer.
- Shell can still touch protected roots under full access — the documented boundary of this phase; the guardrail prevents accidental and incidental damage, not a determined same-user bypass.

## Testing

- Unit, `dsh-fs-sandbox`: the protected matrix on a real filesystem — denial under all three modes, path-equals-root containment, a symlink inside the workspace pointing into a protected root, an approved `danger-full-access` stamp on the call, protected roots riding the per-call policy (a policy without them is not protected), and non-protected mutations still landing.
- Unit, `dsh-sandbox-policy`: canonicalization, `resolve()` carrying the list, absent-when-empty, approved-mode override retaining the list, and the exact appended context clause in every mode.
- Unit, `dsh-sandbox`: the `protectedPathMarker()` verbatim text.
- Unit, `dsh-tool-fs` and `dsh-tool-str-replace-editor`: `FS_PROTECTED_PATH` maps to the marker with no `sandbox_permissions` hint.
- The pre-existing suites pin that an unconfigured deployment renders and resolves byte-identically to before.
