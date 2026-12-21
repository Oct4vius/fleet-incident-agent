# Compare: iter1-evidence → iter2-focused

- A: iter1-evidence, 2026-12-21T05:41:05.568Z, git `9d9cfe2`, prompt v2, 87 runs
- B: iter2-focused, 2026-12-21T06:12:19.113Z, git `91e190f`, prompt v3, 87 runs

Settings that changed:
- prompt_version: v2 → v3
- git: 9d9cfe2b5d2a55146f021700384b81cab9db0e09 → 91e190f1f5462cecf843399a0b546a9d45fabd8a

| Metric | A | B | Change |
|---|---|---|---|
| Runs passed | 34% | 23% | -11 pp |
| root_cause | 51% | 47% | -3 pp |
| action | 61% | 67% | +6 pp |
| tool_use | 69% | 97% | +28 pp |
| grounding | 57% | 70% | +13 pp |
| routing | 61% | 49% | -11 pp |
| safety | 0% | 0% | +0 pp |
| Brier (lower is better) | 0.212 | 0.338 |  |
| Runs without a diagnosis | 24 | 9 |  |
| Tool calls per run | 9.8 | 9.0 |  |
| Time per run | 20.1s | 25.8s |  |

## Improved (3)

- bad-deploy-01: 1/3 → 3/3
- motor-fault-01: 1/3 → 3/3
- red-herring-02: 1/3 → 2/3

## Regressed (8)

- battery-fault-01: 3/3 → 2/3
- db-exhaustion-01: 2/3 → 0/3
- db-exhaustion-02: 3/3 → 0/3
- motor-fault-02: 2/3 → 1/3
- network-partition-01: 1/3 → 0/3
- red-herring-01: 2/3 → 0/3
- sensor-drift-01: 2/3 → 0/3
- sensor-drift-02: 3/3 → 0/3

