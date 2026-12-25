# gruitlog-releases

[![OpenSSF Scorecard](https://api.scorecard.dev/projects/github.com/gruitlog-org/gruitlog-releases/badge)](https://scorecard.dev/viewer/?uri=github.com/gruitlog-org/gruitlog-releases)

Built release bundles of [gruitlog](https://github.com/gruitlog-org), for
self-hosted installations deployed by
[gruitlog-installer](https://github.com/gruitlog-org/gruitlog-installer). No
source code lives here — every release's `manifest.json` links the exact
commit of each component repo it was built from.

No release has been made yet. The builder comes from
[arcanum-releases](https://github.com/arcanum-pos/arcanum-releases) (commit
`0b42bff`), without container images and development builds.

## A release contains

| File | What |
|---|---|
| `gruitlog-<worker>.json` (×3) | the Worker's bundled code (exactly what `wrangler deploy` uploads) + a descriptor: bindings by logical name, compatibility date, and its env contract |
| `gruitlog-frontends-assets.json` + `-assets-NN.json` | the asset manifest (path → hash, size, content type, chunk; hashed with wrangler's own algorithm) and the contents in ~250 KB chunks — small enough for an installer on the Workers Free plan |
| `gruitlog-installer.json` | the installer itself, same shape as a Worker file — **not** one of the three components (`manifest.components` doesn't list it): `manifest.installer` = `{ file, commit, sha256 }`. Its logo and fonts are `data` modules (base64). The bootstrapper (gruitlog.kaboutersoft.be) uploads it onto a new account; an installer uploads it over itself before updating gruitlog to this release |
| `database.json` | `schema.sql` + migrations per D1 database |
| `LICENSE`, `THIRD_PARTY_NOTICES.txt` | AGPL-3.0-or-later, and the licenses of bundled dependencies |
| `manifest.json` | version, source commit per component (and of the installer), size + sha256 of every file |

`releases.json` on this repo's `main` branch lists every release (newest
first, plus `latest`); the installer reads it instead of the GitHub API.

The env contract (`scripts/components.mjs`) says for every setting whether
it is fixed, generated per installation, shared between Workers, asked by
the installer, derived from the address, or optional. A build fails when a
component repo has a setting that isn't classified there.
The installer has its own contract there (`INSTALLER`): its index URL
(fixed), the release it comes from (`release_version`), and the secrets
whoever uploads it handles — `INSTALLER_STATE_KEY` and `BOOTSTRAP_CONFIG`
(`bootstrap`: set by the bootstrapper). Module types in a Worker file: `esm` and `text`
(UTF-8 `content`), `compiled_wasm` and `data` (`base64`).

## Making a release

First write what's new in `notes/<version>.md` — for the people running an
installation: what they get, what changes for them, anything to do when
updating. The build puts it on the release page above the source commits
(a release without one only lists the commits).

Then Actions → **Release** → Run workflow (version, component ref, pre-release),
or `gh workflow run release.yml -R gruitlog-org/gruitlog-releases -f version=0.1.0`.
It runs the component and installer test suites first — a failing test means no release.

Locally: clone the three repos and gruitlog-installer side by side, then
`npm ci && npm test && node scripts/build-release.mjs --version 0.1.0 --work .. --out dist`.

## License

AGPL-3.0-or-later — see [LICENSE](LICENSE).
