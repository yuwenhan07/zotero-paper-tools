const fs = require('node:fs');
const path = require('node:path');

function checkLocalization(source) {
  const header = source.match(/^zoterolocalchat-header\s*=([^\n]*)(\n(?:[ \t]+[^\n]*\n?)*)/m);
  if (!header || header[1].trim() || !/^\s+\.label\s*=\s*\S/m.test(header[2])) {
    throw new Error('Zotero section localization must have an empty message value and a .label attribute; a message value replaces the section children.');
  }
  const sidenav = source.match(/^zoterolocalchat-sidenav\s*=([^\n]*)(\n(?:[ \t]+[^\n]*\n?)*)/m);
  if (!sidenav || sidenav[1].trim() || !/^\s+\.tooltiptext\s*=\s*\S/m.test(sidenav[2])) {
    throw new Error('Zotero sidenav localization must use .tooltiptext.');
  }
}
function checkAddonLocalization(addon) {
  for (const locale of ['en-US', 'zh-CN']) {
    checkLocalization(fs.readFileSync(path.join(addon,'locale',locale,'zoterolocalchat.ftl'),'utf8'));
  }
}
module.exports = {checkLocalization, checkAddonLocalization};
