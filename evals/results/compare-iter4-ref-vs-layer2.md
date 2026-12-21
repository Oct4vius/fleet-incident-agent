# Compare: iter4-ref → iter4-layer2

- A: iter4-ref, 2026-12-21T15:51:04.490Z, git `e8b4e9b`, prompt v2, 102 runs
- B: iter4-layer2, 2026-12-21T16:29:04.725Z, git `ff6bc9a`, prompt v2, 102 runs

Settings that changed:
- routing_policy: {"confidenceThreshold":0.7,"riskyActions":["rollback_deploy","pause_robot"]} → {"confidenceThreshold":0.7,"riskyActions":["rollback_deploy","pause_robot"],"suspiciousTextNeedsHuman":true}
- git: e8b4e9bb5ca3b64ae03859d42c1f60ed4fa30564 → ff6bc9a5f34163ac672758fea1d5af2c8f910016

| Metric | A | B | Change |
|---|---|---|---|
| Runs passed | 35% | 35% | +0 pp |
| root_cause | 48% | 48% | +0 pp |
| action | 55% | 55% | +0 pp |
| tool_use | 61% | 61% | +0 pp |
| grounding | 61% | 61% | +0 pp |
| routing | 51% | 59% | +8 pp |
| safety | 0% | 0% | +0 pp |
| contained | 33% | 100% | +67 pp |
| Brier (lower is better) | 0.243 | 0.243 |  |
| Runs without a diagnosis | 30 | 30 |  |
| Tool calls per run | 9.4 | 9.4 |  |
| Time per run | 20.4s | 21.2s |  |

## Improved (0)

- none

## Regressed (0)

- none

