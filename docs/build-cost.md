# Build cost

Total running cost in Claude Code to build the Hermione app and model, captured on `2026-11-27T17:42:46.218Z`.

## Summary

| Metric | Value |
| --- | --- |
| **Total cost** | $271.31 |
| **Model** | Opus 5.5 |
| **Input tokens** | 5.8K |
| **Output tokens** | 2.4M |
| **Cache read tokens** | 786.3M |
| **Cache write tokens** | 6.4M |
| **API time** | 442m |
| **Wall time** | 709m |
| **Local activity (24h)** | 1,966 requests |
| **Local activity (7d)** | 4,925 requests |

## Runpod GPU training cost & results

Captured on `2026-11-28` across three Secure Cloud pods (`EPOCHS=1`, `COUNT=30000`, 500-request held-out eval with 85% exact-match release gate):

| Metric | Value |
| --- | --- |
| **Total Runpod GPU spend** | $19.06 ($0.71 credit remaining, $0/hr active) |
| **Combined build + training cost** | **$290.37** ($271.31 Claude Code + $19.06 Runpod) |
| **Pods used** | NVIDIA A40 ($0.59/hr), NVIDIA L40S ($1.09/hr), NVIDIA H100 SXM ($4.39/hr) |
| **`hermione-2b` (Recommended)** | v2 (Nov 30, all 54 tools): **95.8% exact** / **100% right tools** (+53.3 points over the base model's 42.5%), one RTX 4090 for about $0.60 — live on Hugging Face. v1: 92.6% / 97.2% on the first 19 tools |
| **`hermione-2b-web`** | v2 (Nov 30, all 54 tools plus web): **96.7% exact** / **99.2% right tools** (+44.6 points over the base model's 52.1%), one RTX 3090 for about $0.55 — live on Hugging Face. v1: 91.2% / 96.2% on the first 21 tools |
| **`hermione-4b`** | 74.8% exact / 76.8% right tools — held back (< 85% gate). Most misses are tool calls the server failed to parse from Qwen3-4B's chat template, not wrong answers; the app now reads calls written as text (PR #27). Not retrained since; see docs/audit/2026-11-28-launch-audit.md |

See [How Hermione Was Built](how-it-works.md) and [Technical Deep Dive](technical-deep-dive.md) for the full breakdown.

## Raw Claude Code usage report

```text
Claude Code usage report (2026-11-27T17:42:46.218Z)
Client: Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Claude/6.28899.6 Chrome/156.0.8078.100 Electron/45.3.3 Safari/537.36

Plan limits:
- session-0: 81% (resets 2026-11-27T19:19:59.899934+00:00)
- weekly_all-1: 72% (resets 2026-11-27T22:59:59.899955+00:00)

Session:
- Opus 5.5: 5.8K in / 2.4M out / 786.3M cache read / 6.4M cache write
- Cost: $271.31 | API 442m | Wall 709m

Local activity: 1966 requests (24h) | 4925 (7d)
```
