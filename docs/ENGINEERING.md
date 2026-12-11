# Engineering

> **In short**
>
> - Everything runs from the repository alone (Node.js 24 and npm). The build needs no network beyond `npm ci`: the two engine files come from `node_modules`.
> - `npm run verify:release` runs every check in order. Green means the zip can be released.
> - The build checks refuse an undocumented permission, `eval`, remote code, a changed engine file, and a zip over 6 MiB (the 0.1.1 zip is about 4.6 MB).
> - To release: update CHANGELOG.md, run `npm version`, run `npm run verify:release`, then push a tag `vx.y.z`. The workflow does not upload to the Chrome Web Store.
> - Dependencies use exact pins, same major version, at least 14 days old. A major update is a recorded decision with a reason.

How to build, test, release and update WebAIAssist. Everything here runs from the repository
alone.

## Requirements

- Node.js 24 (`.nvmrc`) and npm. `.npmrc` sets exact versions and strict engines.
- For the browser tests: `npx playwright install chromium` once. If a test says "Executable doesn't exist", the installed Playwright wants a Chromium build the shared browser folder lacks: run `PLAYWRIGHT_SKIP_BROWSER_GC=1 npx playwright install chromium` (the variable keeps Playwright from deleting other projects' browsers), or point `PLAYWRIGHT_BROWSERS_PATH` at a folder inside the project, for example `node_modules/.cache/ms-playwright`.
- No network at the build beyond `npm ci`: the llama.cpp engine (`wllama.wasm`) and the query
  engine (`oxigraph.wasm`) come from `node_modules`, and the build checks their size and SHA-256
  every time (`scripts/model-libs.json`).
- After a rebuild, press **Reload** on `chrome://extensions`, or use a new browser profile. Chrome keeps
  the service worker script of an unpacked extension for as long as its version stays the same, so a
  profile that loaded an older build of the same version runs the old background script with the new
  panel and shows no tools (found on 16 Nov 2026 in two test profiles kept since 13 Nov). Store updates
  always carry a higher version, which makes Chrome take the new script.

## Commands

| Command                        | What it does                                                                                                                                                                                                                                                                                                                              |
| ------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `npm ci`                       | Installs the exact versions from `package-lock.json`.                                                                                                                                                                                                                                                                                     |
| `npm run verify`               | ESLint, Prettier, both type checks, the core-import rule, the scenario check, unit tests with coverage (core at least 90 %), markdownlint.                                                                                                                                                                                                |
| `npm test`                     | Unit tests (Vitest) with no coverage report. `npm run test:coverage` adds the report and the core threshold.                                                                                                                                                                                                                              |
| `npm run typecheck`            | `tsc -p tsconfig.json`.                                                                                                                                                                                                                                                                                                                   |
| `npm run lint`                 | ESLint (no warnings allowed) and Prettier check. `npm run format` rewrites the files.                                                                                                                                                                                                                                                     |
| `npm run lint:md`              | markdownlint over the Markdown files.                                                                                                                                                                                                                                                                                                     |
| `npm run check:core-boundary`  | Compiles `src/core` without DOM types and lints it: no browser API, no adapter import.                                                                                                                                                                                                                                                    |
| `npm run gen:validators`       | Regenerates the compiled message validators (`src/protocol`) from the JSON schemas.                                                                                                                                                                                                                                                       |
| `npm run build`                | Builds `dist/` and checks it (`scripts/check-dist.mjs`).                                                                                                                                                                                                                                                                                  |
| `npm run zip`                  | Packs `dist/` into `webaiassist-<version>.zip`, the same bytes for the same build.                                                                                                                                                                                                                                                        |
| `npm run check:zip`            | Content test of the zip (`scripts/check-zip.mjs`).                                                                                                                                                                                                                                                                                        |
| `npm run test:smoke`           | Builds `dist-smoke/` and runs the browser tests in `test/smoke/` (smoke and accessibility).                                                                                                                                                                                                                                               |
| `npm run test:bdd`             | Builds `dist-smoke/` and runs the Gherkin scenarios of `features/` that are tagged `@smoke` (`test/bdd/`).                                                                                                                                                                                                                                |
| `npm run screenshots`          | Builds `dist-smoke/` and takes four headless screenshots (scripted model, test page) into `docs/eval/screenshots/*-headless.png`. The real ones come from `npm run eval:gpu`.                                                                                                                                                             |
| `npm run shots:readme`         | Takes the README pictures (`docs/images/*.png`) from the development build with the scripted test model and test pages (`test/smoke/readme-shots.spec.ts`). Run it when the interface changes.                                                                                                                                            |
| `npm run scenarios`            | Rewrites the table in [SCENARIOS.md](SCENARIOS.md) from `features/`. `npm run check:scenarios` fails when it is stale.                                                                                                                                                                                                                    |
| `npm run verify:release`       | All of the above, in that order. Green means the zip can be released.                                                                                                                                                                                                                                                                     |
| `npm run icons`                | Renders `static/icons/icon.svg` to the four PNG sizes. Run after changing the SVG.                                                                                                                                                                                                                                                        |
| `npm run build:smoke`          | Builds the development build `dist-smoke/`: scripted test model, fake processor engine with four test models, `?tab=` override, browser check (spike) page.                                                                                                                                                                               |
| `npm run eval:cpu`             | Builds `dist-eval/` and runs the real processor model (llama.cpp; `--model 0.6b`, `1.7b` or `qwen35-2b`, default `0.6b`) in headless Chromium: five prompts on the stub node, then a second start from the stored copy. Needs the network once (397 MB to 1.3 GB). Writes `docs/eval/EVAL-CPU-<model>-<date>.json`. Not part of the gate. |
| `npm run build:eval`           | Builds `dist-eval/` (the extension plus install-time access to `localhost`, `127.0.0.1` and `agenticsystemcore.com`) and checks it.                                                                                                                                                                                                       |
| `npm run eval:gpu`             | Builds `dist-eval/` and runs the model evaluation on a computer with a GPU: visible browser windows, 20 prompts, the model of `--models` (default `qwen17`; also `qwen`, `qwen35`, `llama`, `gemma4`; run one model per run), each question in a new chat, a report in `docs/eval/`. Not part of the gate. See [EVAL.md](EVAL.md).        |
| `npm run eval:gpu:win`         | From WSL: runs the same evaluation on the Windows side and copies the report back.                                                                                                                                                                                                                                                        |
| `npm run eval:nano`            | Chrome's built-in model for real, in Google Chrome. Writes `docs/eval/EVAL-NANO-<date>-<version>.json`. Not part of the gate.                                                                                                                                                                                                             |
| `npm run eval:nano:win`        | From WSL: the same on the Windows side.                                                                                                                                                                                                                                                                                                   |
| `npm run build:demos`          | Builds `dist-eval/` with one more install-time host, `googlechromelabs.github.io` (Google's demo pages), and checks it. Never the release build.                                                                                                                                                                                          |
| `npm run eval:conformance`     | The WebMCP conformance page in Google Chrome (`-- --extension` for the panel stage, `-- --demos` for Google's demo pages). Writes `docs/eval/EVAL-CONFORMANCE-<date>-<version>.json`. Not part of the gate.                                                                                                                               |
| `npm run eval:conformance:win` | From WSL: the same on the Windows side.                                                                                                                                                                                                                                                                                                   |
| `npm run eval:demos`           | Only the demo-page stage of the conformance run.                                                                                                                                                                                                                                                                                          |
| `npm run eval:endpoint`        | Five questions through the real endpoint runtime against the address, model and key of `WEBAIASSIST_ENDPOINT_URL`, `_MODEL` and `_KEY` (environment only). Opt-in, uses the network, not part of the gate. See [EVAL.md](EVAL.md).                                                                                                        |
| `npm run promo`                | Renders the store tiles and the link-preview card into `docs/store/`.                                                                                                                                                                                                                                                                     |
| `npm run spike:serve`          | Serves the browser check page of `dist-smoke/` on <http://localhost:8080> (run `npm run build:smoke` first).                                                                                                                                                                                                                              |

If no browser can start, the browser tests fail and say how to install Chromium. On a machine
without one, `WEBAIASSIST_ALLOW_NO_BROWSER=1 npm run test:smoke` skips them instead; never use it
for a release.

## What the build checks refuse

`scripts/check-dist.mjs` (every build) and `scripts/check-zip.mjs` (the zip) fail on:

- a permission, host permission or CSP other than the documented ones; declared content
  scripts; `web_accessible_resources`; `externally_connectable`; no 128-pixel icon;
- `eval`, `new Function`, a remote `<script>`, the scripted test model (release build);
- anything of the development build in the release build or the zip: a `spike/` file, the
  link to it, or code that reads the `?tab=` override (`checkDevOnly`);
- remote code: any mention of `raw.githubusercontent.com`, a remote `.wasm` URL, a remote
  `import()` or `importScripts()` (`scripts/check-remote-code.mjs`);
- an engine file (`wllama.wasm`, `oxigraph.wasm`) that is missing, changed (size or SHA-256), or not pinned;
- in the zip only: a file that is not in `dist/`, a missing file, a source map or
  source-map comment, a version other than `package.json`, more than 6 MiB (the 0.1.1 zip is about 4.6 MB, 4.3 MiB; the 0.1.0 zip was about 11.5 MB with four compiled model libraries that are no longer shipped).

## Tests

- `test/core`, `test/adapters`, `test/ui`, `test/protocol`, `test/spike`: unit tests (Vitest, jsdom
  for UI). The four model paths are tested against fakes: `wllama-runtime*.test.ts` (graphics card and
  processor, fake engine), `prompt-api-*.test.ts` (Chrome's built-in model, fake `LanguageModel`),
  `endpoint-runtime.test.ts`. `default-model.test.ts`
  holds the order in which the panel picks a default.
- `test/replay`: the ten AgenticSystemCore tools through the whole message path.
- `test/security` and `test/security-review`: the adversarial pass of
  [THREAT-MODEL.md](THREAT-MODEL.md) and the review tests of the audit (forged frames, tool
  changes during the question, turn markers, endpoint rules, saved results fenced again).
  `docs-review.test.ts` and `docs-agree.test.ts` check the documents against the manifest, the
  dependencies, the models and the commands, so a document cannot drift from the code.
- `test/scripts`: the build, zip, remote-code, workflow, scenario and release-notes checks.
- `test/eval`: the scoring and the plan of the evaluation scripts.
- `test/smoke`: the built extension in headless Chromium with the WebMCP testing feature, local
  pages (two tools, no tools, a throwing tool, a tool result with turn markers, thirty tools, an
  AgenticSystemCore node page), site files served by the test server (including a `robots.txt`
  with `Content-Signal: ai-input=no`), a fake `LanguageModel` for Chrome's built-in model
  (`test/smoke/fake-language-model.ts`), and the scripted test model, which exists only
  in `dist-smoke/`. The scripted model reads `/tool name {json}` (one call, then an answer with
  the result), `/loop name {json}` (a call at every step, each with a new `step` argument) and
  `/repeat name {json}` (the same call every time); asked to repair a reply it sends the same
  call again. Results of the accessibility part are in [A11Y.md](A11Y.md).
- `features/` and `test/bdd`: the behaviour in Gherkin, one file per area, and the steps that
  run the `@smoke` scenarios in the same browser set-up as `test/smoke` (Playwright with
  `playwright-bdd`). Every scenario, its test and its status are in [SCENARIOS.md](SCENARIOS.md).
  To add a step, see "Scenarios" below.

Tests use fixed past dates and no network. A real model never runs in these tests; the
evaluations with real models are `npm run eval:cpu` and `npm run eval:gpu` ([EVAL.md](EVAL.md)),
and Chrome's built-in model is checked by hand ([MANUAL-CHECKS.md](MANUAL-CHECKS.md)).

## Scenarios

The behaviour of the first public version is written in `features/*.feature` (Gherkin, plain
language). A scenario has tags: `@smoke` (runs in `npm run test:bdd`), `@unit` (proved by the test
named in a `# test:` comment above it), `@gpu`, `@cpu`, `@nano`, `@manual`, and
`@pending-wp1` to `@pending-wp7` while a later work package still builds the behaviour (none is
pending now, and a test keeps it so; see [MANUAL-CHECKS.md](MANUAL-CHECKS.md)). A
`# req:` comment lists the requirement rows it covers. The rules are in
[SCENARIOS.md](SCENARIOS.md) and are checked by `npm run check:scenarios`.

- To add a scenario: write it at the end of the right feature file with a kind tag, then
  `npm run scenarios`. Use the phrases of the existing steps (`test/bdd/steps/*.steps.ts`);
  `npx bddgen -c playwright.bdd.config.ts` lists any phrase that has no step.
- To build a scenario that is waiting for a later package: write its steps, delete its `@pending-wp` tag, run
  `npm run scenarios` and `npm run test:bdd`.
- Steps reuse `test/smoke/harness.ts`. A new test page goes into `test/smoke/` and the server
  list in the harness. Text in a step may use `{host}` and `{origin}` for the page under test.

## CI

- `.github/workflows/test.yml`: on each push to `main` and each pull request. Installs, audits
  the runtime dependencies (`npm audit --omit=dev`), caches the Playwright browser and the model
  libraries, installs Chromium, runs `npm run verify:release`. No GPU.
- `.github/workflows/release.yml`: on a tag `v*`, two jobs. `build` (read access only) checks
  that the tag equals the version in `package.json`, runs `npm run verify:release` and keeps the
  zip, its `.sha256` file and the release notes as an artifact. `publish` (write access, runs no
  installed code) attests the zip's build provenance and creates the GitHub release with the
  CHANGELOG section as its text and both files attached. Check a downloaded zip with
  `gh attestation verify webaiassist-x.y.z.zip -R andreibesleaga/webaiassist`. It does not upload
  to the Chrome Web Store.
- Every action is pinned to a full commit SHA with its version in a comment;
  `test/scripts/workflows.test.ts` enforces this and the permissions.
- `.github/dependabot.yml`: npm and GitHub Actions, weekly, same-major updates only, versions at
  least 14 days old.
- Keep a dated log of every CI change outside the code: a workflow turned on or off, each
  failure with its cause and fix, each held-back or breaking update, each Dependabot or
  code-scanning change.

## Release

1. Update `CHANGELOG.md`: the items of the release sit under `## [x.y.z] - not yet released`; put the release date there (`## [x.y.z] - YYYY-MM-DD`), and open the next version's section above it for later changes.
2. Run `npm version x.y.z --no-git-tag-version`: it sets the version in `package.json` and
   `package-lock.json`; the build copies it into the manifest.
3. Run `npm run verify:release` on a clean checkout. It runs `npm run test:dist` after the build
   and the zip, so the checks of the built package always run.
4. Commit, then push a tag `vx.y.z`. `release.yml` creates the GitHub release with the zip.
5. Upload the same zip to the Chrome Web Store. The listing text and the permission reasons are in
   [STORE-LISTING.md](STORE-LISTING.md); the dashboard steps are kept by the maintainer, outside this repository.

## Updates

- Dependencies: exact pins, same major version, published at least 14 days earlier. Check
  the date with `npm view <package> time --json`. A major update is a recorded decision with a
  reason. The exceptions today are `@w3c/webmcp-polyfill` 0.1.0, its only version, and `minimatch` 11.0.10 (below).
- `npm audit` reports nothing on 16 Nov 2026, for what ships in the extension and for the development
  tools. To get there the development tools took one major update with a reason (open security
  advisories): `vitest` and `@vitest/coverage-v8` 3.2.7 to 4.1.12, `markdownlint-cli2` 0.18.1 to 0.24.0.
  Five patched packages under them are pinned with `overrides` in `package.json`: `js-yaml` 4.3.2,
  `markdown-it` 14.3.3, `re2js` 2.8.8, `katex` 0.18.11, and `minimatch` 11.0.10 under
  `@typescript-eslint/typescript-estree`. Remove an override when the tool above it ships the patched
  version itself. `minimatch` 11.0.10 is an exception to the 14-day rule: it was pinned on 11 Dec 2026,
  11 days after it was published, because every earlier 11.x version has an open advisory (11.0.9
  included). It is a development tool only; the extension's zip does not contain it.
- wllama (`@wllama/wllama`): a new version can change the engine file and the llama.cpp build.
  1. Update the exact pin in `package.json` and `package-lock.json`.
  2. Update `scripts/model-libs.json`: the package, the file's size and SHA-256 (`sha256sum` of
     `node_modules/@wllama/wllama/esm/wasm/wllama.wasm`).
  3. Run `npm run build`: it copies the file and checks it. If the build says the compatibility
     addresses were not found exactly twice, read how the new version names them and update
     `wllamaNoRemote` in `scripts/model-libs.mjs`.
  4. Check the Hugging Face commits pinned in `src/adapters/cpu-models.ts` (and
     [MODEL-LICENCES.md](MODEL-LICENCES.md)) and run a real model by hand ([EVAL.md](EVAL.md)) on
     the processor and on a graphics card.
- WebMCP: the specification is a draft. Re-read it before each release and record the date in
  [SOURCES.md](SOURCES.md).
