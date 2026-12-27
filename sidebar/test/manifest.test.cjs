const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const {execFileSync} = require('node:child_process');
const path = require('node:path');
const {validateManifest, nativeManifestGate} = require('../scripts/check-manifest.cjs');
const current = require('../addon/manifest.json');

test('manifest preflight catches the missing update_url in the delivered 0.1.0 package', () => {
  const file = path.join(__dirname, '../dist/zotero-local-chat-0.1.0.xpi');
  const original = fs.existsSync(file)
    ? JSON.parse(execFileSync('unzip', ['-p',file,'manifest.json'], {encoding:'utf8'}))
    : {...current, applications:{zotero:{id:current.applications.zotero.id,strict_min_version:'7.9.9',strict_max_version:'10.9.9'}}};
  assert.throws(() => validateManifest(original), /Missing applications\.zotero\.update_url/);
  assert.doesNotThrow(() => validateManifest(current));
});

test('an insecure update declaration cannot be used to work around the required field', () => {
  for (const url of ['http://example.invalid/update.json', 'data:application/json,{}']) {
    const bad = structuredClone(current); bad.applications.zotero.update_url = url;
    assert.throws(() => validateManifest(bad), /must use HTTPS/);
  }
  assert.equal(new URL(current.applications.zotero.update_url).hostname, 'zotero-local-chat.invalid');
});

test('installed Zotero source rejects the old declaration and accepts the corrected one', t => {
  if (!fs.existsSync('/Applications/Zotero.app/Contents/Resources/omni.ja')) return t.skip('Native Zotero source is not available.');
  const broken = structuredClone(current); delete broken.applications.zotero.update_url;
  assert.deepEqual(nativeManifestGate(broken), ['applications.zotero.update_url not provided']);
  assert.deepEqual(nativeManifestGate(current), []);
});
