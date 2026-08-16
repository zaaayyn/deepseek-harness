# Agent Note: LLM image admission gains a per-route override seam

Status: implemented

English | [中文](2026-08-16-llm-image-admission-override.zh.md)

## Problem

The Web image-admission gates — the `prompt` upload check and the `selectModel` image lock, both in `api-proxy` — decided whether a route admits image input from `resolveModelInfo(...).inputModalities` alone ([Web multimodal image input](../feature/2026-07-22-web-multimodal-image-input-and-durable-attachments.md)). A positively text-only route (the shipped DeepSeek route) therefore refuses every upload and refuses every switch onto a session that holds images. A bridge plugin that converts image blocks to text at request time (`agent/pre-step` rewrite) needs those gates to admit uploads on the text-only routes it covers, yet adapter registration throws `DUPLICATE_ADAPTER` on an owned route, and the catalog must keep reporting the route's real text-only capability so the model picker stays honest. There was no seam between "what the adapter declares" and "whether this deployment may admit image content on this route".

## Decision

`LlmRuntime` owns a per-route image-admission override registry, effect-bound like an adapter registration:

- `declareImageInput(provider, model?)` marks one exact model or the whole route image-admissible and returns a disposer. Declarations are refcounted per key, so one disposing caller cannot revoke a route another live caller still declares, and a reloading plugin releases its declarations with its fiber.
- `isImageAdmitted(provider, model, signal?)` answers the gates: true when the route is declared, or when the resolved metadata does not positively exclude images (explicit `image` modality, or absent modalities — the pre-existing unknown-admits behavior). Only a positively text-only route with no declaration is refused.

Both `api-proxy` gates (`prompt` upload admission and `selectModel`'s image lock) now consult `isImageAdmitted` instead of inlining the modality check. With no declarations the behavior is byte-identical to before, so the seam is additive. The `read_image` tool gate (`assertImageCapableRoute` in tool-fs, [the minimal read-image tool](../feature/2026-08-10-minimal-read-image-tool.md)) deliberately stays strict: a tool result enters durable history, so a route that cannot carry images must keep refusing.

## Alternatives considered

- **Replacing the adapter on the owned route**: rejected — `registerAdapter` throws `DUPLICATE_ADAPTER` by design so plugins cannot shadow shipped routes, and shadowing would falsify the model catalog.
- **Keeping images out of the message entirely** (paste-to-path style, ModLens route): rejected for the harness seam — the admission gates exist precisely to keep ImageBlocks off routes that cannot serialize them, and the durable log should keep the real image for replay and display while only the model-bound request carries text.
- **A separate registry service**: rejected — the decision is an llm-route property, the gates already hold `ctx.llm`, and a new service would add a composition row and an injection edge for one map.

## Consequences

- A bridge plugin can admit image uploads and switches on the text-only routes it converts, without touching adapter metadata: the model catalog keeps reporting `['text']` and the picker stays honest.
- Unknown-modality routes keep admitting; explicit text-only routes keep refusing until declared; declarations are effect-scoped and refcounted.
- The generated cordis API/catalog docs and the `llm-streaming` subsystem page carry the two new methods.
