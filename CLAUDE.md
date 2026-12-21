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
- Eval (needs Ollama + model; resumes if interrupted): `npm run eval -- --cases all --model qwen3:8b --seed 42 --repeat 3 --label <label>`
- Compare two eval results: `npm run eval:compare -- evals/results/<a>.json evals/results/<b>.json [--out <file.md>]`
- Generate a scenario variant to edit by hand: `npm run scenario:variant -- --base <id> --id <new-id> --incident INC-xxxx --seed <n> --title "<title>"`
- Run the whole stack: TBD (M5)
