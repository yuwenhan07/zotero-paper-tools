const {test}=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const Core=require('../addon/chrome/content/core.js');
const {prepareHost}=require('./host.cjs');
const {JSDOM}=require('jsdom');
const Markup=require('../src/markdown.cjs');
class Element {
  constructor(doc,tag){this.ownerDocument=doc;this.tagName=tag;this.children=[];this.listeners={};this.isConnected=true;this.value='';this.className='';this.hidden=false;this.scrollTop=0;this.scrollHeight=100;this.clientHeight=200;this.classList={toggle(){}}}
  append(...children){this.children.push(...children)}
  replaceChildren(...children){this.children=[...children]}
  setAttribute(){}
  addEventListener(event,fn){(this.listeners[event]||=[]).push(fn)}
  async emit(event){await Promise.all((this.listeners[event]||[]).map(fn=>fn({key:'',preventDefault(){}})))}
  find(name){if(this.className.split(' ').includes(name))return this;for(const child of this.children){const match=child.find(name);if(match)return match}}
  allText(){return [this.textContent||'',...this.children.map(c=>c.allText())].join('\n')}
}
async function view(){
  const doc={defaultView:{confirm:()=>true},createElementNS(_ns,tag){return new Element(doc,tag)}};
  const sandbox={console,setTimeout,clearTimeout,queueMicrotask};const host=prepareHost(sandbox,doc);
  vm.createContext(sandbox);vm.runInContext(fs.readFileSync(path.join(__dirname,'../addon/bootstrap.js'),'utf8'),sandbox);
  const controller=await sandbox.createController(host.fakeCore(Core));controller.register();
  const body=new Element(doc,'div');host.section.onInit({body});host.section.onRender({body,item:{id:1},tabType:'reader'});
  return{host,body,doc,controller,find:name=>body.find(name),switchPaper(){doc.defaultView.Zotero_Tabs.selectedID='tab-b';host.section.onRender({body,item:{id:2},tabType:'reader'})}};
}
const tick=()=>new Promise(resolve=>setImmediate(resolve));
async function until(fn){for(let i=0;i<80;i++){if(fn())return;await tick()}throw new Error('condition not reached')}
test('sidebar registers independently and has question, selection and stopping controls',async()=>{
  const e=await view();assert.equal(e.host.section.pluginID,'zotero-local-chat@wenhanyu.local');
  assert.equal(e.find('zlc-title').textContent,'论文 A：科学发现与智能体');
  assert.equal(e.find('zlc-question').value,'');assert.equal(e.find('zlc-primary').textContent,'发送');e.controller.close();
});
test('selected material is pinned at click time and is not replaced by a later selection',async()=>{
  const e=await view();
  const selected=e.find('zlc-actions').children[0]; // first row is connection controls
  const contextActions=e.body.children[0].children.find(c=>c.className==='zlc-actions'&&c.children[0]?.textContent==='带入选区');
  e.host.selection({reader:{itemID:1},params:{annotation:{text:'alpha',pageLabel:'9'}}});
  await contextActions.children[0].emit('click');
  e.host.selection({reader:{itemID:1},params:{annotation:{text:'beta',pageLabel:'10'}}});
  assert.equal(e.find('zlc-quote').textContent,'alpha');
  e.find('zlc-question').value='Explain this';await e.find('zlc-primary').emit('click');
  const request=e.host.clients[0].requests.find(r=>r.method==='turn/start');
  const prompt=request.params.input[0].text;assert.match(prompt,/alpha/);assert.doesNotMatch(prompt,/beta/);
  e.controller.close();
});
test('switching papers keeps the draft separate and hides answers for the other paper',async()=>{
  const e=await view();e.host.manual=true;
  e.find('zlc-question').value='Question A';const job=e.find('zlc-primary').emit('click');
  await until(()=>e.host.clients[0].requests.some(r=>r.method==='turn/start'));
  const c=e.host.clients[0],turn=c.requests.find(r=>r.method==='turn/start');
  e.switchPaper();e.find('zlc-question').value='Draft B';await e.find('zlc-question').emit('input');
  c.complete(turn.params.threadId,'preview-turn-2','Answer only for A');await job;
  assert.doesNotMatch(e.find('zlc-transcript').allText(),/Answer only for A/);
  e.doc.defaultView.Zotero_Tabs.selectedID='tab-a';e.host.section.onRender({body:e.body,item:{id:1},tabType:'reader'});
  assert.match(e.find('zlc-transcript').allText(),/Answer only for A/);
  e.switchPaper();assert.equal(e.find('zlc-question').value,'Draft B');e.controller.close();
});
test('a late full-text extraction cannot attach paper A to a question in paper B',async()=>{
  const e=await view();let finish;e.host.fullText=new Promise(resolve=>{finish=resolve});
  const actions=e.body.children[0].children.find(c=>c.className==='zlc-actions'&&c.children[0]?.textContent==='带入选区');
  const pending=actions.children[1].emit('click');e.switchPaper();finish({text:'private text for A'});await pending;
  assert.equal(e.find('zlc-context').hidden,true);assert.doesNotMatch(e.find('zlc-context').allText(),/private text/);e.controller.close();
});
test('the actual controller renders old Markdown and can switch back to source',async()=>{
 const doc=new JSDOM('<div id="sidebar"></div>').window.document;
 const sandbox={console,setTimeout,clearTimeout,queueMicrotask};const host=prepareHost(sandbox,doc);
 vm.createContext(sandbox);vm.runInContext(fs.readFileSync(path.join(__dirname,'../addon/bootstrap.js'),'utf8'),sandbox);
 const controller=await sandbox.createController(host.fakeCore(Core),Markup);controller.register();
 const body=doc.getElementById('sidebar');host.section.onInit({body});host.section.onRender({body,item:{id:1},tabType:'reader'});
 const input=body.querySelector('.zlc-question');input.value='Explain';body.querySelector('.zlc-primary').click();
 await until(()=>body.querySelector('.zlc-assistant h2'));
 assert.ok(body.querySelector('.zlc-assistant strong'));assert.ok(body.querySelector('.zlc-assistant table'));assert.ok(body.querySelector('.zlc-assistant math'));
 const source=[...body.querySelectorAll('button')].find(b=>b.textContent==='查看源码');source.click();
 assert.equal(body.querySelector('.zlc-assistant h2'),null);assert.match(body.querySelector('.zlc-assistant .zlc-content').textContent,/## 阅读笔记/);
 source.click();assert.ok(body.querySelector('.zlc-assistant h2'));controller.close();
});
test('the installed hybrid controller defaults to web and shows only the chosen mode',async()=>{
 const doc=new JSDOM('<div id="sidebar"></div>').window.document;
 const services={io:{newURI:spec=>({spec})},scriptSecurityManager:{getSystemPrincipal:()=>({})}};
 const sandbox={console,setTimeout,clearTimeout,queueMicrotask,Services:services};const host=prepareHost(sandbox,doc);
 const prefs=new Map();sandbox.Zotero.Prefs={get:key=>prefs.get(key),set:(key,value)=>prefs.set(key,value)};
 sandbox.ChromeUtils.registerWindowActor=()=>{};sandbox.ChromeUtils.unregisterWindowActor=()=>{};
 sandbox.ChromeUtils.generateQI=()=>function(){};
 doc.createXULElement=tag=>{const b=doc.createElement(tag);b.addProgressListener=()=>{};b.removeProgressListener=()=>{};b.loadURI=uri=>{b.currentURI=uri};return b};
 vm.createContext(sandbox);vm.runInContext(fs.readFileSync(path.join(__dirname,'../addon/bootstrap.js'),'utf8'),sandbox);
 const controller=await sandbox.createController(host.fakeCore(Core),Markup,null,'',require('../addon/chrome/content/web-pane.js'));controller.register();
 const body=doc.getElementById('sidebar');host.section.onInit({body});host.section.onRender({body,item:{id:1},tabType:'reader'});
 const mode=body.querySelector('.zlc-mode'),native=body.querySelector('.zlc-root'),web=body.querySelector('.zlc-web-host');
 assert.equal(mode.value,'web');assert.equal(native.style.display,'none');assert.equal(web.style.display,'block');
 assert.equal(host.clients[0].requests.length,0); // Web does not consume a Codex turn.
 mode.value='codex';mode.dispatchEvent(new doc.defaultView.Event('change'));
 assert.equal(native.style.display,'flex');assert.equal(web.style.display,'none');
 mode.value='web';mode.dispatchEvent(new doc.defaultView.Event('change'));
 assert.equal(native.style.display,'none');assert.equal(body.querySelectorAll('.zlc-web-browser').length,1);
 controller.close();
});
