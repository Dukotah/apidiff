# APIDiff

[![CI](https://github.com/Dukotah/apidiff/actions/workflows/ci.yml/badge.svg)](https://github.com/Dukotah/apidiff/actions/workflows/ci.yml)
[![License: MIT](https://img.shields.io/badge/License-MIT-blue.svg)](LICENSE)

**Paste two OpenAPI/Swagger spec versions and instantly see every breaking and non-breaking change — nothing leaves your browser.**

Live demo: **https://dukotah.github.io/apidiff/**

APIDiff is the paste-and-look version of an API diff. No install, no CLI, no upload, no account. Drop in the old and new spec, hit compare, and read a color-coded list of removed endpoints, newly-required parameters, shrunken response contracts, tightened auth, and more — plus a Markdown report you can paste straight into a pull request.

## Features

- **Breaking-change detection** across paths, methods, parameters, request bodies, responses, schemas, enums, and security schemes.
- **JSON _or_ YAML** input, **OpenAPI 3.x _or_ Swagger 2.0** — Swagger 2.0 is normalized internally (basePath, `in: body` → `requestBody`, `definitions` → `components.schemas`).
- **Local `$ref` resolution** with a cycle guard, so a change hidden behind a shared schema is still caught.
- **Three severities**: 🔴 breaking, 🟢 non-breaking, 🔵 info — each with a plain-English sentence, the JSON-pointer of the change, and old → new values.
- **Filterable results** and a **summary banner** (N breaking / M non-breaking / K info).
- **Exports**: copy a Markdown PR report, or download the report as `.md` or `.json`.
- **Graceful errors**: a malformed spec shows a per-document error panel, never a blank screen.
- **Fully client-side.** No network calls, no telemetry. Your specs stay in the tab.
- **Built-in examples** you can load in one click (Petstore v1 → v2, a Swagger 2 → OpenAPI 3 migration, and an identical-spec sanity check).

## How it works

1. **Parse** — each pane is parsed as JSON first, then YAML (via a vendored, single-file [js-yaml](https://github.com/nodeca/js-yaml), MIT). Non-objects and syntax errors surface as friendly messages.
2. **Normalize** (`src/normalize.js`) — Swagger 2.0 and OpenAPI 3.x are folded into one internal shape, and local `$ref`s are resolved (`src/refs.js`) with cycle protection.
3. **Diff** (`src/diff.js`, pure) — walks every path × method, classifying each difference by how it affects an *existing* client. Request-side and response-side required/enum semantics are handled differently (e.g. an enum value removed from a *request* is breaking; removed from a *response* is not).
4. **Report** (`src/report.js`) — turns the change list into Markdown or JSON.

The core (`src/`) is pure, dependency-free ES modules with no DOM access — the page imports them and so do the tests.

### How changes are classified

| Breaking | Non-breaking | Info |
| --- | --- | --- |
| Removed endpoint / method | Added endpoint / method / response | operationId rename |
| New required param / property / body | Added optional param / property | Summary / tag change |
| Field became required (request) | Field became optional | `info.version` bump |
| Response field removed | Marked deprecated | |
| Param moved (query → path) | Request enum widened | |
| Type / format change | Description change | |
| Request enum narrowed / response enum widened | Auth scheme removed | |
| Auth scheme added or strengthened | | |
| Request/response content-type removed | | |

## Comparison

| | **APIDiff** | [oasdiff](https://github.com/Tufin/oasdiff) | [Optic](https://github.com/opticdev/optic) (archived) |
| --- | --- | --- | --- |
| Runs | In the browser | CLI (Go) | CLI / cloud |
| Install | None | Binary / Docker | npm + account for full features |
| Best for | Paste-and-look, PR reviews | CI gates, scripting | CI gates, API governance |
| OpenAPI 3.x | ✅ | ✅ | ✅ |
| Swagger 2.0 | ✅ (normalized) | ✅ | Partial |
| Breaking-change rules | Heuristic, ~40 change kinds | Extensive, configurable | Extensive |
| Offline / private | ✅ (never leaves the tab) | ✅ | Depends on mode |
| Markdown PR report | ✅ | Via flags | ✅ |

**APIDiff is the paste-and-look version, not a CI gate.** If you need a configurable, scriptable breaking-change gate in your pipeline, use oasdiff. APIDiff is for the moment you have two spec files open and just want to *see* what changed.

## Limitations

Honest about what it does **not** do:

- **Local `$ref`s only.** External refs (other files, URLs) are shown as opaque values, not fetched — this tool never makes network requests.
- **Heuristic classification.** Severity is a best-effort judgment that errs toward flagging risk. Some changes are context-dependent (e.g. removing a required *request* parameter is reported as non-breaking because existing requests still succeed, but it may signal a real contract change). Read the diff; don't outsource the decision.
- **Structural, not behavioral.** It compares the documents, not the running APIs. A spec that lies about the implementation will produce a diff that lies too.
- **Schema depth is bounded** (recursion guard) to stay fast and cycle-safe.
- **A focused subset of JSON Schema** is diffed (type, format, properties, required, items, enum). Advanced composition keywords (`allOf`/`oneOf`/`anyOf` internals, `patternProperties`, etc.) are not deeply diffed.
- **No callbacks / webhooks / links** object diffing.

## Local development

Requires Node 22+ (only for the test runner — the app itself is dependency-free static files).

```bash
git clone https://github.com/Dukotah/apidiff
cd apidiff

# run the test suite
node --test

# serve the static site locally (any static server works)
python3 -m http.server 8080
# then open http://localhost:8080
```

There is no build step. `index.html` loads ES modules from `src/` directly.

### Project layout

```
index.html          # the whole UI shell
src/                # pure, DOM-free core logic
  parse.js          #   JSON/YAML parsing
  refs.js           #   local $ref resolution (+ cycle guard)
  normalize.js      #   Swagger 2.0 / OpenAPI 3.x -> internal model
  diff.js           #   the classification engine
  report.js         #   Markdown / JSON output
  analyze.js        #   parse -> normalize -> diff orchestration
  app.js            #   thin DOM glue (the only file that touches the DOM)
data/examples.js    # built-in example spec pairs
vendor/js-yaml.mjs  # vendored YAML parser (MIT)
test/               # node:test suites (100+ cases)
styles/main.css
```

## License

MIT © 2026 Dukotah — Part of the [Dukotah toolkit](https://github.com/Dukotah).
