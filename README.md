# fleet-incident-agent

An LLM agent, running on a local open model, that triages incidents in a simulated warehouse robot fleet, with an eval suite to measure it.

**Status: work in progress.** The scenario format, five hand-written scenarios and the agent's tools exist and are tested. The agent loop, evals and operator console are not built yet. No model has been run, so there are no results to report.

All data is synthetic. Services, robots, logs and authors (`eng-04`, ...) are invented.

## Requirements

- Node.js 26 (see `.nvmrc`)

## Commands

```bash
npm install
npm test           # unit tests (no model needed)
npm run typecheck
npm run lint
```

## Layout

```
agent/src/scenario/  Scenario file schema (zod), integrity checks, loader
agent/src/fleet/     FleetData: the read interface the tools use; fixture-backed implementation
agent/src/tools/     Tool definitions, registry, JSON Schema generation, call validation
data/scenarios/      One JSON file per incident scenario
data/runbooks/       Shared runbook library, one markdown file per topic, seen by every scenario
```

A scenario fully determines what every tool returns for one incident, so runs are reproducible. Each file has an `expected` block with the ground truth for the eval; the loader removes it before any tool can see the data.
