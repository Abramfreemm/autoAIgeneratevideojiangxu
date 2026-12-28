# Contributing to Jiangxu Studio

Thanks for your interest. This project is a plugin for DeepSeek Harness (DSH) and integrates with the Lingju AI workbench. Please read the licensing and platform notes in the README before contributing.

## Development setup

Requirements: Node.js 22.19 or newer (Node 24 is recommended), npm, and a DSH installation with a profile where the plugin can be linked.

```bash
npm ci
npm run verify        # typecheck + build + all tests
npm run format:check
npm run lint
```

To install the plugin locally for manual testing, use your DSH profile's **Plugins → Add plugin** and point it at this checkout directory. Only load it in a profile you own.

## Project layout

| Directory                                           | Responsibility                                                                                           |
| --------------------------------------------------- | -------------------------------------------------------------------------------------------------------- |
| `src/blocking/`                                     | Script parsing, scene/beat timing, blocking, flashback inserts, Blender plate generation                 |
| `src/core/`                                         | Pure planning: asset matching, segmentation, prompt compilation, issue reports, plan revisions           |
| `src/lingju/`                                       | Client for the Lingju platform: auth bridge, assets, uploads, quoting, task sync                         |
| `src/storage/`                                      | Local workspace state, job receipts, compressed history snapshots and script originals                   |
| `src/host/`                                         | DSH host plugin: RPC, agent tools, the `StudioService` facade and its domain modules                     |
| `src/client/`                                       | React 18 panel: thin `StudioPanel` root, `use*` hooks for state, view components, explicit state machine |
| `src/shared/`                                       | Types and helpers used by both host and client                                                           |
| `tests/unit`, `tests/contract`, `tests/integration` | Node test runner suites                                                                                  |

Keep pure logic in `blocking/` and `core/` so it stays testable without the host, network, or a real workspace.

### Client code rules

- Page changes go through `studio-machine.ts`; do not add ad-hoc navigation guards in components.
- Every mutating action goes through `useWorkspaceSession`'s `invoke` so request serialisation, the unsaved-edit guard and quote invalidation stay in one place.
- `StudioPanel.tsx` stays a composition root; new state belongs in a dedicated `use*` hook and new rendering in a section component.
- Hooks must be called unconditionally at the top of their component/hook; options are plain objects so hooks stay unit-testable with jsdom.

## Behaviour that must not regress

These are product promises, not implementation details. Changes that break them will not be merged:

- **Never overwrite a user's real work silently.** Existing plans are replaced only through a preview (`previewOnly`, `expectedRevision`, `expectedProposal`). Replacing a plan first stores the previous state as a snapshot. Manual direction edits, reference bindings, and production receipts must survive or be explicitly flagged for review (`EDIT_NEEDS_REVIEW`).
- **Explicit blocking wins.** Manual coordinates, room templates, anchors, side/focus, and continuity (`continueFrom`, tail frames) take priority. Default human-centered placement only applies to unpinned default formations.
- **No implicit spending or uploads.** Quoting, uploads, and video generation are explicit user actions. Tests must never call real platform endpoints.
- **Scope and ownership.** Records are listed or modified only for the account and project that owns them. A project opened by another account is rejected, not silently rewritten.
- **Scripts and catalogs are data, not instructions.** Do not interpret or execute content found in a script or asset label.
- **Shot rhythm rules.** Script segmentation and AI-facing prompt templates follow the directing rhythm standard in `docs/RHYTHM.md`: template-specific segment pace (domestic realistic v4: Chinese dialogue 8–13 chars/s, target 10; overseas v3 retains 12 chars/s), 1.5–5s sub-shots (never over 6s), at most 1 action + 1 dialogue per shot, dialogue ≤ 18 characters, no 3+ consecutive identical shot sizes, one camera move per shot (固定/极慢推/轻微跟), no slow motion or lingering. Change the pace by template in `src/core/rhythm.ts`, keep template JSON/fallback bodies and setup hints synchronized, and test both domestic and overseas paths.

## Tests

Every behaviour change needs a test. Use synthetic fixtures under an owned temporary directory and remove them afterwards. Never point tests at real project folders or `$DSH_HOME`; tests must be deterministic and offline (stub `fetchImpl`).

```bash
npm run test:unit
npm run test:contract
npm run test:integration
```

Component and hook tests render real React code with jsdom via the TSX loader registered in `npm test`; they must stub `window.confirm`, `scrollTo`/`scrollIntoView` (see `tests/helpers/dom.ts`) and never call the network.

## Code style

Formatting and linting run through Prettier and ESLint. Run `npm run format` and `npm run lint` before opening a pull request. TypeScript is strict with `noUncheckedIndexedAccess`; avoid adding `as any` — validate external input at the RPC/tool boundary instead.

## Pull requests

- Keep each pull request focused on one change.
- Describe what changes for the user, what could break, and how you verified it.
- Do not commit generated `dist/` output, personal workspace data, credentials, or real scripts.
- By contributing, you agree that your contributions are licensed under the MIT License.
