# fleet-incident-agent

An LLM agent, running on a local open model, that triages incidents in a simulated warehouse robot fleet, with an eval suite to measure it.

**Status: work in progress.** 34 scenarios with one eval case each (golden cases, seeded variants, red herrings, prompt injection through five different paths, insufficient evidence, conflicting signals), the agent's tools, the agent loop, the scorers and the eval runner exist and are tested. A baseline and four iterations (three on the prompt, one on an injection defence in code), each with its result and comparison, are in `evals/results/`; [`evals/ITERATIONS.md`](evals/ITERATIONS.md) says what each changed, what happened and which were kept. An operator console shows runs live, takes approve/reject decisions (recorded only: there is no simulator to act on yet) and reads the committed eval results.

All data is synthetic. Services, robots, logs and authors (`eng-04`, ...) are invented.

## Requirements

- Node.js 26 (see `.nvmrc`), or Docker with Compose for the console
- For local mode only: [Ollama](https://ollama.com) and a model that supports tool calling (`ollama pull qwen3:8b`). Nothing leaves your machine.

## Run the console

```bash
docker compose up --build
```

Then open http://localhost:8080. Without a model, pick an alert marked "recorded run": the agent replays a real run of `qwen3:8b` recorded from an eval, against the same scenario data, so every tool call runs for real. With `ollama serve` running on your machine and `qwen3:8b` pulled, "Local model" runs the agent live; the container reaches Ollama at `host.docker.internal:11434` (set `OLLAMA_HOST` to change it). Incidents and decisions persist in a Docker volume. The console listens on 127.0.0.1 only: it has no login.

Without Docker: `npm run serve` (API on port 3000) and `npm run web` (console on http://localhost:5173).

Recordings are made from an eval result with `npm run record-runs -- --result evals/results/<file>.json`: one run per case (the first that passed every scorer, else the first with a diagnosis), kept only if replaying it reaches the same status and diagnosis.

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

Run the eval suite against the local model. It checks that Ollama is up and the model is pulled, prints progress per case, and writes `evals/results/<timestamp>-<label>.json` plus a Markdown summary. If a run is interrupted, the same command resumes it.

```bash
npm run eval -- --cases all --model qwen3:8b --seed 42 --repeat 3 --label baseline
npm run eval -- --cases bad-deploy-01,false-alarm-01 --label quick
npm run eval:compare -- evals/results/<a>.json evals/results/<b>.json
```

`--repeat 3` runs every case three times, with seeds 42, 43 and 44: local inference is not fully deterministic, so one run per case cannot tell a real change from noise. The report shows each case as passed/runs.

New scenarios: `npm run scenario:variant` makes a seeded variant of a hand-written scenario (new ids and dates, same story), to be edited and reviewed by hand before it gets an eval case.

## Layout

```
agent/src/scenario/  Scenario file schema (zod), integrity checks, loader
agent/src/fleet/     FleetData: the read interface the tools use; fixture-backed implementation
agent/src/tools/     Tool definitions, registry, JSON Schema generation, call validation
agent/src/llm/       LlmProvider interface: OllamaProvider (local model) and ScriptedProvider (replays)
agent/src/agent/     Agent loop, system prompt, human-routing policy, trace format
agent/src/eval/      Eval case format, deterministic scorers, runner, Markdown report
agent/src/server/    HTTP API for the console (Fastify): incidents, decisions, eval results
agent/src/cli/       Command-line entry points
agent/fixtures/      Recorded transcripts (scripts/ for tests, recordings/ for the console)
web/                 Operator console (Vite, React, plain CSS)
deploy/              Dockerfiles and nginx config; compose.yaml is at the root
data/scenarios/      One JSON file per incident scenario
data/runbooks/       Shared runbook library, one markdown file per topic, seen by every scenario
evals/cases/         Eval cases: scoring rules for one scenario each
evals/results/       Committed eval results and comparisons (JSON and Markdown)
evals/ITERATIONS.md  What each prompt iteration changed and what it did
```

A scenario fully determines what every tool returns for one incident, so the data is the same on every run. The model's answers can still differ between runs with the same seed: local GPU inference is not fully deterministic. Each file has an `expected` block with the ground truth for the eval; the loader removes it before any tool can see the data.
