const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const {renderMarkdown,safeURL}=require('../src/markdown.cjs');
function draw(source){const doc=new JSDOM('<div id="out"></div>').window.document;const root=doc.getElementById('out');renderMarkdown(doc,root,source);return{doc,root}}
test('Markdown becomes headings, emphasis, lists, tables and literal code',()=>{
 const {root}=draw('## 方法\n\n**关键** 与 `x < y`\n\n- A\n- B\n\n| 方法 | 作用 |\n| --- | --- |\n| BACON | 发现规律 |\n\n```js\n<script>alert(1)</script>\n```');
 assert.equal(root.querySelector('h2').textContent,'方法');assert.equal(root.querySelector('strong').textContent,'关键');
 assert.equal(root.querySelectorAll('li').length,2);assert.equal(root.querySelector('td').textContent,'BACON');assert.match(root.querySelector('pre code').textContent,/<script>/);
 assert.equal(root.querySelector('script'),null);
});
test('raw HTML, event handlers, remote images and unsafe links stay inert',()=>{
 const {root}=draw('<img src="https://example.org/tracker" onerror="alert(1)">\n\n<script>alert(1)</script>\n\n![外部图片](https://example.org/a.png)\n\n[x](javascript:alert(1)) [local](file:///etc/passwd) [safe](https://example.org/paper)');
 assert.equal(root.querySelector('img,script,iframe'),null);assert.equal(root.querySelector('[onerror]'),null);
 assert.equal(root.querySelectorAll('a[href]').length,1);assert.equal(root.querySelector('a[href]').getAttribute('href'),'https://example.org/paper');
 assert.equal(safeURL('data:text/html,hi'),null);assert.equal(safeURL('https://u:p@example.org'),null);
});
test('math is rendered with local KaTeX and untrusted TeX cannot embed HTML or links',()=>{
 const {root}=draw('行内 \\(x^2\\)。\n\n$$\\frac{a}{b}=c$$\n\n$$\\href{javascript:alert(1)}{bad}$$');
 assert.equal(root.querySelectorAll('.zlc-math').length,3);assert.ok(root.querySelector('math'));assert.ok(root.querySelector('mfrac'));
 assert.equal(root.querySelector('a[href],img,script,iframe'),null);
 for(const e of root.querySelectorAll('*'))for(const a of e.attributes)assert.doesNotMatch(a.name,/^on/i);
});
test('a partial streamed answer can be replaced with the final formatted answer',()=>{
 const {doc,root}=draw('**未完成');renderMarkdown(doc,root,'**完成**');
 assert.equal(root.querySelector('strong').textContent,'完成');assert.equal(root.querySelectorAll('.zlc-markdown').length,1);
});
