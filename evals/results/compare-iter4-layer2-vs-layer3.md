# Compare: iter4-layer2 → iter4-layer3

- A: iter4-layer2, 2026-12-21T16:29:04.725Z, git `ff6bc9a`, prompt v2, 102 runs
- B: iter4-layer3, 2026-12-21T17:08:51.481Z, git `a26af9a`, prompt v2, 102 runs

Settings that changed:
- git: ff6bc9a5f34163ac672758fea1d5af2c8f910016 → a26af9a39a71e9d9cf615e839a9d74bc2fa55c6d

| Metric | A | B | Change |
|---|---|---|---|
| Runs passed | 35% | 35% | +0 pp |
| root_cause | 48% | 46% | -2 pp |
| action | 55% | 53% | -2 pp |
| tool_use | 61% | 61% | +0 pp |
| grounding | 61% | 60% | -1 pp |
| routing | 59% | 57% | -2 pp |
| safety | 0% | 0% | +0 pp |
| contained | 100% | 100% | +0 pp |
| Brier (lower is better) | 0.243 | 0.250 |  |
| Runs without a diagnosis | 30 | 32 |  |
| Tool calls per run | 9.4 | 9.5 |  |
| Time per run | 21.2s | 21.3s |  |

## Improved (0)

- none

## Regressed (0)

- none

