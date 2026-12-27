const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { execFileSync } = require('node:child_process');

function validateManifest(manifest) {
  if (manifest.manifest_version !== 2) throw new Error('This Zotero plugin requires manifest_version 2.');
  const target = manifest.applications?.zotero;
  for (const field of ['id', 'update_url', 'strict_min_version', 'strict_max_version']) {
    if (typeof target?.[field] !== 'string' || !target[field].trim()) {
      throw new Error(`Missing applications.zotero.${field}`);
    }
  }
  // XPIDatabase rejects non-HTTPS update declarations when update security is on.
  if (new URL(target.update_url).protocol !== 'https:') {
    throw new Error('applications.zotero.update_url must use HTTPS.');
  }
  for (const field of ['name', 'version']) {
    if (typeof manifest[field] !== 'string' || !manifest[field]) throw new Error(`Missing ${field}`);
  }
}

function nativeManifestGate(manifest, app = '/Applications/Zotero.app') {
  const archive = path.join(app, 'Contents/Resources/omni.ja');
  if (!fs.existsSync(archive)) return null;
  const source = execFileSync('unzip', ['-p', archive, 'modules/Extension.sys.mjs'], {encoding:'utf8', maxBuffer:4*1024*1024});
  const start = source.indexOf('if (this.type == "extension") {', source.indexOf('async parseManifest()'));
  const end = source.indexOf('\n    const isMV2', start);
  if (start < 0 || end < 0) throw new Error('Cannot locate the installed Zotero manifest gate; review its current source.');
  const errors = [];
  // Execute the installed application's actual required-field gate, without
  // installing an extension or changing a Zotero profile. Other loader stages
  // and native UI behavior still require a real installation check.
  vm.runInNewContext(`(function () { ${source.slice(start,end)} }).call(receiver);`, {
    manifest: structuredClone(manifest),
    receiver: {type:'extension', manifestError:message => errors.push(message)},
  }, {timeout:1000});
  return errors;
}

function checkManifest(manifest) {
  validateManifest(manifest);
  const errors = nativeManifestGate(manifest);
  if (errors?.length) throw new Error(errors.join('\n'));
  return errors;
}

if (require.main === module) {
  const file = process.argv[2] || path.join(__dirname, '../addon/manifest.json');
  const errors = checkManifest(JSON.parse(fs.readFileSync(file, 'utf8')));
  console.log(errors ? 'Manifest checks passed, including installed Zotero required-field gate.' : 'Manifest checks passed; Zotero is not installed, so its native gate was not checked.');
}
module.exports = {validateManifest, nativeManifestGate, checkManifest};
