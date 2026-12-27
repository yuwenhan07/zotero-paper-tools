const {test} = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const {checkLocalization} = require('../scripts/check-localization.cjs');

test('section labels never replace the native section body during Fluent localization', () => {
  const bad = 'zoterolocalchat-header = ChatGPT\nzoterolocalchat-sidenav =\n    .tooltiptext = ChatGPT\n';
  assert.throws(() => checkLocalization(bad), /\.label attribute/);
  for (const locale of ['zh-CN','en-US']) {
    const source = fs.readFileSync(path.join(__dirname,'../addon/locale',locale,'zoterolocalchat.ftl'),'utf8');
    assert.doesNotThrow(() => checkLocalization(source));
  }
});
