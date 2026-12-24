# CLAUDE.md

Fleet Incident Triage Agent: an LLM agent, running on a local model, that triages incidents in a simulated warehouse robot fleet and is measured by an eval suite.
Read `PROJECT_BRIEF.md` in full before starting any milestone. The brief holds the design; this file holds the working rules.
The brief is local-only and gitignored on purpose: never commit it. If it is missing, ask the user for it.

## Communication

- Talk to the user in Spanish.
- Write code, comments, commit messages, README and docs in English.

## Zero cost (non-negotiable)

- Run the model locally with Ollama. Use nothing else for inference.
- Never use paid APIs, hosted LLM APIs, Ollama cloud models (`*-cloud` tags, anything that needs `ollama signin`), free tiers that require a card, or any paid service.
- If a step might cost money, stop and ask before doing it.

## Large downloads

- Never install Ollama or pull models yourself. The user runs them.
- Give the exact command (e.g. `ollama pull qwen3:8b`) and the download size from the official model page, then wait until the user confirms it finished.
- Treat any other multi-GB download the same way.

## Pace of work

- Work on one milestone at a time (brief, section 11). Do not start the next one until the user says so.
- Leave the decisions in brief section 10 to the user. Ask; do not assume.
- Make small, focused commits.
- Explain each technical decision in 2-3 lines, naming the alternative you rejected and why.

## Code design: SOLID and DRY

- Single responsibility: one module, class or function does one job. Split long functions by what they decide, not by line count.
- Open/closed: add behaviour by adding a rule, scorer, tool or provider to a list, not by editing a switch in the caller.
- Liskov: every implementation of an interface (`LlmProvider`, `FleetData`, `Tool`) must work wherever the interface is used, tests included.
- Interface segregation: depend on the narrowest type that does the job (`Pick<>`, small interfaces), not on a whole module.
- Dependency inversion: core logic takes its dependencies as parameters (providers, stores, directories, clocks); only `cli/` entry points wire real ones.
- DRY: each piece of knowledge has one source of truth (schemas, enums, ids, file layouts, error messages). Extract a helper the second time the same logic appears, not the first time two lines look alike.
- Do not abstract ahead of need. A refactor must not change behaviour: what the model reads (prompt, tool schemas and descriptions, error messages) stays byte for byte the same unless the change is a measured iteration.

## Closing a milestone

- Check the milestone's "Done when" criterion by running it, and show the output.
- Then write a summary in Spanish with:
  - what was built and why;
  - the trade-offs made;
  - 2-3 interview questions about it, each with an answer the user could give.

## Data honesty

- Use synthetic data only. No real company names, logos or branding.
- Put no number in the README unless it comes from an eval result file committed in the repo.
- Never describe something as built or measured if it was not.

## Verify libraries

- Before writing code against Ollama, its npm package, zod, or any other library or SDK, check its current documentation. Do not rely on memory.
- If the docs disagree with the brief, follow the docs and tell the user.

## Security

- Never commit secrets. Keep `.env` in `.gitignore`; ship `.env.example` with placeholders only.
- Agent actions may only touch the simulator. Never let a tool act on the host machine, real services, or anything outside the simulator.
- Execute an action only after a human approves it.

## Project commands

Run from the repo root. Node 26 (`.nvmrc`). Add commands here as they come to exist; never list one that does not.

- Install: `npm install`
- Tests: `npm test` (no model needed)
- Typecheck: `npm run typecheck`
- Lint: `npm run lint`
- Run one incident (writes `traces/<run>.json`): `npm run incident -- --scenario <id>` (needs Ollama + model), or add `--provider scripted --script fixtures/scripts/bad-deploy-01.demo.json` for no model
- Eval (needs Ollama + model; resumes if interrupted): `npm run eval -- --cases all --model qwen3:8b --seed 42 --repeat 3 --label <label>`; add `--sim http://127.0.0.1:8090` to read robots from the running simulator (also works on `npm run incident`)
- Compare two eval results: `npm run eval:compare -- evals/results/<a>.json evals/results/<b>.json [--out <file.md>]`
- Start the console API (http://127.0.0.1:3000/api): `npm run serve` (set `SIM_URL` to read robots from the simulator and run approved pauses there)
- Start the console in dev mode (http://localhost:5173, proxies /api to the API above): `npm run web`
- Record one real run per case of an eval result for the console to replay without a model: `npm run record-runs -- --result evals/results/<file>.json`
- Generate a scenario variant to edit by hand: `npm run scenario:variant -- --base <id> --id <new-id> --incident INC-xxxx --seed <n> --title "<title>"`
- Simulator (from `sim/`, Go 1.27): `go test ./...`; serve on http://127.0.0.1:8090: `go run ./cmd/sim serve`; rewrite the snapshots in `data/fleet/` after editing a scenario's `fleet` block: `go run ./cmd/sim export` (`-check` only compares)
- Check the simulator serves the snapshots (simulator running): `SIM_URL=http://127.0.0.1:8090 npm test`
- Run the whole stack (console on http://localhost:8080): `docker compose up --build`
