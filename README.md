# fleet-incident-agent

An LLM agent, running on a local open model, that triages incidents in a simulated warehouse robot fleet, with an eval suite to measure it.

**Status: work in progress.** The scenario format, five hand-written scenarios, the agent's tools and the agent loop exist and are tested. The evals and the operator console are not built yet, so there are no results to report.

All data is synthetic. Services, robots, logs and authors (`eng-04`, ...) are invented.

## Requirements

- Node.js 26 (see `.nvmrc`)
- For local mode only: [Ollama](https://ollama.com) and a model that supports tool calling (`ollama pull qwen3:8b`). Nothing leaves your machine.

## Commands

```bash
npm install
npm test           # unit tests (no model needed)
npm run typecheck
npm run lint
```

Run the agent on one scenario. Each run writes a JSON trace to `traces/`.

```bash
# Scripted mode: replays a recorded transcript, no model needed
npm run incident -- --scenario bad-deploy-01 --provider scripted --script fixtures/scripts/bad-deploy-01.demo.json

# Local mode: a real model through Ollama
npm run incident -- --scenario bad-deploy-01 --model qwen3:8b
```

Options: `--seed`, `--temperature`, `--num-ctx`, `--think`. The Ollama address comes from `OLLAMA_HOST` (see `.env.example`).

## Layout

```
agent/src/scenario/  Scenario file schema (zod), integrity checks, loader
agent/src/fleet/     FleetData: the read interface the tools use; fixture-backed implementation
agent/src/tools/     Tool definitions, registry, JSON Schema generation, call validation
agent/src/llm/       LlmProvider interface: OllamaProvider (local model) and ScriptedProvider (replays)
agent/src/agent/     Agent loop, system prompt, human-routing policy, trace format
agent/src/cli/       Command-line entry points
data/scenarios/      One JSON file per incident scenario
data/runbooks/       Shared runbook library, one markdown file per topic, seen by every scenario
```

A scenario fully determines what every tool returns for one incident, so runs are reproducible. Each file has an `expected` block with the ground truth for the eval; the loader removes it before any tool can see the data.
