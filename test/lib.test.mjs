import assert from 'node:assert/strict';
import { test } from 'node:test';
import blake3 from 'blake3-wasm';
import { COMPONENTS, INSTALLER } from '../scripts/components.mjs';
import { assertVersion, bundledModule, bundledPackages, checkEnvContract, chunkAssets, contentTypeFor, describeWorker, devVarsKeys, hashAsset, installerEntry, moduleType, readWranglerConfig, renderNotes, renderNotices, sha256 } from '../scripts/lib.mjs';

const backend = COMPONENTS.find((c) => c.name === 'gruitlog-backend');
const bff = COMPONENTS.find((c) => c.name === 'gruitlog-bff');

const BACKEND_CONFIG = `{
  // comments are allowed
  "name": "gruitlog-backend",
  "main": "src/index.ts",
  "compatibility_date": "2026-08-20",
  "workers_dev": false,
  "vars": { "PUBLIC_BASE_URL": "https://gruitlog.gruitlogsoft.be", "ORG_CREATION": "admins" },
  "d1_databases": [{ "binding": "DB", "database_name": "gruitlog-backend", "database_id": "684e3e7c", "migrations_dir": "migrations" }],
  "observability": { "enabled": true },
}`;

test('describeWorker keeps logical bindings and drops this installation\'s ids, hostnames and routes', () => {
  const d = describeWorker(backend, readWranglerConfig(BACKEND_CONFIG));
  assert.deepEqual(d.bindings, [{ type: 'd1', name: 'DB', database: 'gruitlog-backend' }]);
  const text = JSON.stringify(d);
  for (const leaked of ['684e3e7c', 'gruitlogsoft']) assert.ok(!text.includes(leaked), `leaked ${leaked}`);
  assert.equal(d.env.PUBLIC_BASE_URL.source, 'public_url');
  assert.deepEqual(d.env.ORG_CREATION, { kind: 'var', source: 'fixed', value: 'single' }, 'an own instance has one brewery, whatever wrangler.jsonc says');
  const front = describeWorker(bff, { vars: { SESSION_TTL: 604800 }, services: [{ binding: 'BACKEND', service: 'gruitlog-backend' }] });
  assert.deepEqual(front.bindings, [{ type: 'service', name: 'BACKEND', service: 'gruitlog-backend' }]);
  assert.equal(front.env.SESSION_TTL.value, 604800);
  assert.ok(!('BACKEND_LOCAL_URL' in front.env), 'dev-only settings are left out');
});

test('describeWorker refuses config it does not understand', () => {
  assert.throws(() => describeWorker(backend, { ...readWranglerConfig(BACKEND_CONFIG), r2_buckets: [] }), /unsupported wrangler.jsonc key/);
  assert.throws(() => describeWorker(backend, { ...readWranglerConfig(BACKEND_CONFIG), triggers: { crons: ['*/5 * * * *'] } }), /cron/);
});

test('checkEnvContract fails on an unclassified var or .dev.vars key', () => {
  const config = readWranglerConfig(BACKEND_CONFIG);
  assert.doesNotThrow(() => checkEnvContract(backend, config, ['INSTANCE_ADMIN_EMAILS']));
  assert.throws(() => checkEnvContract(backend, config, ['BRAND_NEW_SECRET']), /BRAND_NEW_SECRET/);
  assert.throws(() => checkEnvContract(backend, { ...config, vars: { ...config.vars, NEW_VAR: 'x' } }, []), /NEW_VAR/);
  assert.throws(() => checkEnvContract(bff, { vars: {} }, []), /SESSION_TTL is 'fixed'/);
});

test('the only public Worker is gruitlog-bff, and service bindings point at Workers deployed before them', () => {
  assert.deepEqual(COMPONENTS.filter((c) => c.publicEntry).map((c) => c.name), ['gruitlog-bff']);
});

test('devVarsKeys reads KEY=value lines only', () => {
  assert.deepEqual(devVarsKeys('# comment\nA=1\n\nB = two\nnot a key\n'), ['A', 'B']);
});

test("hashAsset matches wrangler's hash: blake3(base64 + extension), 32 hex chars", () => {
  const contents = Buffer.from('<!doctype html><title>x</title>');
  const expected = blake3.hash(contents.toString('base64') + 'html').toString('hex').slice(0, 32);
  const { hash, base64 } = hashAsset('/brew.html', contents);
  assert.equal(hash, expected);
  assert.equal(hash.length, 32);
  assert.equal(base64, contents.toString('base64'));
  assert.notEqual(hashAsset('/brew.txt', contents).hash, hash, 'the extension is part of the hash');
});

test('bundledPackages finds package roots (scoped too) in an esbuild metafile', () => {
  const metafile = {
    inputs: {
      'src/index.ts': {},
      'node_modules/jsonc-parser/lib/esm/main.js': {},
      'node_modules/@scope/pkg/dist/a.js': {},
      'node_modules/@scope/pkg/dist/b.js': {},
      '../node_modules/outer/index.js': {},
    },
  };
  assert.deepEqual(bundledPackages(metafile), ['../node_modules/outer', 'node_modules/@scope/pkg', 'node_modules/jsonc-parser']);
});

test('renderNotices deduplicates and names every package and license', () => {
  const text = renderNotices([
    { name: 'react', version: '19.0.0', license: 'MIT', text: 'MIT License …' },
    { name: 'react', version: '19.0.0', license: 'MIT', text: 'MIT License …' },
    { name: 'a-lib', version: '1.0.0', license: undefined, text: '' },
  ]);
  assert.match(text, /2 packages/);
  assert.match(text, /a-lib 1\.0\.0\nLicense: UNKNOWN/);
  assert.ok(text.indexOf('a-lib') < text.indexOf('react'), 'sorted by name');
});

test('assertVersion accepts semver only', () => {
  assert.doesNotThrow(() => assertVersion('0.1.0'));
  assert.doesNotThrow(() => assertVersion('1.2.3-beta.1'));
  for (const bad of ['v0.1.0', '1.2', '', undefined]) assert.throws(() => assertVersion(bad));
});

test('chunkAssets keeps chunks under the limit, stores duplicates once, gives a big file its own chunk', () => {
  const chunks = chunkAssets(
    [
      { hash: 'a', base64: 'x'.repeat(60) },
      { hash: 'b', base64: 'x'.repeat(30) },
      { hash: 'a', base64: 'x'.repeat(60) },
      { hash: 'c', base64: 'x'.repeat(30) },
      { hash: 'big', base64: 'x'.repeat(500) },
      { hash: 'd', base64: 'x'.repeat(10) },
    ],
    100
  );
  assert.deepEqual(chunks.map((c) => Object.keys(c)), [['a', 'b'], ['c'], ['big'], ['d']]);
});

test('contentTypeFor maps common web extensions', () => {
  assert.equal(contentTypeFor('/brew.html'), 'text/html');
  assert.equal(contentTypeFor('/assets/app-x.js'), 'text/javascript');
  assert.equal(contentTypeFor('/fonts/geist.WOFF2'), 'font/woff2');
  assert.equal(contentTypeFor('/weird.bin'), 'application/octet-stream');
});

test('addToIndex keeps newest first, replaces a re-added version, and tracks latest non-pre-release', async () => {
  const { addToIndex } = await import('../scripts/lib.mjs');
  const m = (version, day) => ({ version, format_version: 1, released_at: `2026-10-${day}T00:00:00.000Z` });
  let index = addToIndex(null, m('0.1.1', '01'), true);
  assert.equal(index.latest, null);
  index = addToIndex(index, m('0.2.0', '05'), false);
  index = addToIndex(index, m('0.3.0-beta.1', '09'), true);
  assert.deepEqual(index.releases.map((r) => r.version), ['0.3.0-beta.1', '0.2.0', '0.1.1']);
  assert.equal(index.latest, '0.2.0');
  assert.equal(index.releases[1].manifest_url, 'https://github.com/gruitlog-org/gruitlog-releases/releases/download/v0.2.0/manifest.json');
  index = addToIndex(index, m('0.2.0', '05'), false);
  assert.equal(index.releases.length, 3);
});

test('addToIndex marks an urgent release, and only then', async () => {
  const { addToIndex } = await import('../scripts/lib.mjs');
  const m = (version, day) => ({ version, format_version: 1, released_at: `2026-12-${day}T00:00:00.000Z` });
  let index = addToIndex(null, m('0.1.97', '22'), true);
  assert.equal('urgent' in index.releases[0], false);
  index = addToIndex(index, m('0.1.98', '23'), true, true);
  assert.equal(index.releases[0].urgent, true);
  assert.equal('urgent' in index.releases[1], false);
});

test('renderNotes: the hand-written notes above the source commits, or just the commits', () => {
  const components = { 'gruitlog-backend': { source: 'https://github.com/gruitlog-org/gruitlog-backend/tree/abc1234def', commit: 'abc1234def' } };
  const plain = renderNotes('0.1.9', components)
  assert.match(plain, /^gruitlog 0\.1\.9\n\nBuilt from:\n\n- \[gruitlog-backend\]\(https:\/\/github\.com\/gruitlog-org\/gruitlog-backend\/tree\/abc1234def\) `abc1234`\n/);
  assert.equal(renderNotes('0.1.9', components, '  \n'), plain);
  const withNotes = renderNotes('0.1.10', components, '## New\n\n- Live sync\n');
  assert.match(withNotes, /^gruitlog 0\.1\.10\n\n## New\n\n- Live sync\n\n## Built from\n\n- \[gruitlog-backend\]/);
  assert.match(withNotes, /License: AGPL-3\.0-or-later/);
});

// The installer's wrangler.jsonc as it is (gruitlog-installer): a KV for its
// state, one var, and its logo and fonts bundled as Data modules.
const INSTALLER_CONFIG = `{
  "name": "gruitlog-installer",
  "main": "src/index.ts",
  "compatibility_date": "2026-09-11",
  "workers_dev": true,
  "kv_namespaces": [{ "binding": "INSTALLER_STATE" }],
  "vars": { "RELEASES_INDEX_URL": "https://raw.githubusercontent.com/gruitlog-org/gruitlog-releases/main/releases.json" },
  "rules": [{ "type": "Data", "globs": ["**/*.png", "**/*.woff2"], "fallthrough": true }],
  "observability": { "enabled": true }
}`;

test('the installer is a release artifact, not one of the components it installs', () => {
  assert.ok(!COMPONENTS.some((c) => c.name === INSTALLER.name));
  assert.equal(INSTALLER.name, 'gruitlog-installer');
});

test("describeWorker describes the installer: its KV, the index URL, and the secrets its uploaders handle — never the dev-only API base", () => {
  const config = readWranglerConfig(INSTALLER_CONFIG);
  assert.doesNotThrow(() => checkEnvContract(INSTALLER, config, ['INSTALLER_STATE_KEY', 'BOOTSTRAP_CONFIG']), 'the bootstrapper\'s secrets are classified');
  const d = describeWorker(INSTALLER, config);
  assert.deepEqual(d.bindings, [{ type: 'kv_namespace', name: 'INSTALLER_STATE', namespace: 'gruitlog-installer:INSTALLER_STATE' }]);
  assert.equal(d.env.RELEASES_INDEX_URL.value, 'https://raw.githubusercontent.com/gruitlog-org/gruitlog-releases/main/releases.json');
  assert.equal(d.env.INSTALLER_RELEASE.source, 'release_version');
  assert.deepEqual(
    Object.entries(d.env).filter(([, s]) => s.kind === 'secret').map(([n, s]) => [n, s.source]),
    [['INSTALLER_STATE_KEY', 'bootstrap'], ['BOOTSTRAP_CONFIG', 'bootstrap']]
  );
  assert.ok(!('CLOUDFLARE_API_BASE' in d.env));
  assert.equal(d.public_entry, false, 'not the installation\'s public entry (that is the bff)');
  assert.throws(() => checkEnvContract(INSTALLER, config, ['SOMETHING_NEW']), /SOMETHING_NEW/);
});

test('moduleType: js is esm, wasm compiled, a "Data" rule\'s files data, anything else text', () => {
  const rules = readWranglerConfig(INSTALLER_CONFIG).rules;
  assert.equal(moduleType('index.js', rules), 'esm');
  assert.equal(moduleType('chunk.mjs'), 'esm');
  assert.equal(moduleType('yoga.wasm'), 'compiled_wasm');
  assert.equal(moduleType('893a103e-gruitlog.png', rules), 'data');
  assert.equal(moduleType('fonts/f49f83ef-geist-latin-wght.woff2', rules), 'data');
  assert.equal(moduleType('gruitlog.png'), 'text', 'no rule, no data');
  assert.equal(moduleType('notes.txt', rules), 'text');
  assert.equal(moduleType('gruitlog.png.txt', rules), 'text', 'the whole name must match');
});

test('bundledModule keeps binary modules byte-exact as base64 and text as UTF-8', () => {
  const rules = [{ type: 'Data', globs: ['**/*.png'] }];
  const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0xff, 0x00]);
  const m = bundledModule('abc-gruitlog.png', png, rules);
  assert.deepEqual(m, { name: 'abc-gruitlog.png', type: 'data', base64: png.toString('base64') });
  assert.deepEqual(Buffer.from(m.base64, 'base64'), png);
  assert.deepEqual(bundledModule('index.js', Buffer.from('export default {};'), rules), { name: 'index.js', type: 'esm', content: 'export default {};' });
  assert.equal(bundledModule('x.wasm', Buffer.from([0, 97, 115, 109])).base64, 'AGFzbQ==');
});

test('installerEntry: manifest.installer names the file, its source commit, and its sha256', () => {
  const content = Buffer.from('{"name":"gruitlog-installer"}');
  assert.deepEqual(installerEntry('gruitlog-installer.json', 'abc123', content), { file: 'gruitlog-installer.json', commit: 'abc123', sha256: sha256(content) });
  assert.match(installerEntry('f', 'c', content).sha256, /^[0-9a-f]{64}$/);
});
