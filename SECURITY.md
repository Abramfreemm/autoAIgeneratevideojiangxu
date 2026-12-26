# Security Policy

## Supported versions

Security fixes are applied to the latest released version (currently 1.4.x).

## Reporting a vulnerability

Please do not open a public issue for a security problem. Once the repository is public, use GitHub's private **Report a vulnerability** (Security Advisories) feature on the repository's Security tab. Include affected version, steps to reproduce, and impact. You should receive a response within a few days.

## What the plugin stores

Jiangxu Studio keeps its data under `<DSH_HOME>/jiangxu-studio` on your machine:

- `workspaces/<key>/workspace-state.v1.json` — current plan, manual edits, settings.
- `workspaces/<key>/jobs.v1.json`, `tail-frames.v1.json` — production receipts and continuation frames.
- `workspaces/<key>/archive-v1/` — compressed snapshots and stored script originals.

No account passwords are stored by this plugin. It reads the existing hosting plugin's credential records through DSH's credentials service and keeps tokens in memory only. Archived snapshots are compressed, not encrypted; protect the data directory as you would the project files themselves.

## Out of scope

The Lingju platform, the DSH host, and project media hosted on third-party CDNs are outside this repository's security boundary.
