const {test}=require('node:test');
const assert=require('node:assert/strict');
const {JSDOM}=require('jsdom');
const Web=require('../addon/chrome/content/web-pane.js');
const fs=require('node:fs');
const vm=require('node:vm');

const A={key:'1:A',itemId:1,title:'Paper A'};
const B={key:'1:B',itemId:2,title:'Paper B'};
const CHAT_A='https://chatgpt.com/c/aaaa-1111';
const CHAT_B='https://chatgpt.com/c/bbbb-2222';
const PREF='extensions.zoterolocalchat.webConversations';
const tick=()=>new Promise(resolve=>setTimeout(resolve,5));
function setup(initial={}) {
  const doc=new JSDOM('<div id="body"></div>').window.document;
  const prefs=new Map([[PREF,typeof initial==='string'?initial:JSON.stringify(initial)]]),queries=[],selection=new Map();
  const items=new Map([1,2].map(id=>[id,{id,libraryID:1,key:id===1?'A':'B',isPDFAttachment:()=>true,getFilePathAsync:async()=>`/papers/${id===1?'A':'B'}.pdf`}]));
  doc.createXULElement=tag=>{
    const b=doc.createElement(tag);
    b.loadURI=uri=>{b.currentURI=uri};
    b.addProgressListener=listener=>{b.listener=listener};
    b.removeProgressListener=()=>{};
    return b;
  };
  const Zotero={Prefs:{get:key=>prefs.get(key),set:(key,value)=>prefs.set(key,value)},Items:{get:id=>items.get(id)}};
  const originals=[];
  const manager=Web.createManager({Zotero,
    Services:{io:{newURI:spec=>({spec})},scriptSecurityManager:{getSystemPrincipal:()=>({})}},
    Components:{interfaces:{nsIWebProgressListener:{STATE_STOP:16}}},
    ChromeUtils:{generateQI:()=>function(){}},
    getSelection:id=>selection.get(id),
    fileFromPath:async path=>{const file={name:path.split('/').pop(),size:5263313};originals.push({path,file});return file},
    query:async(browser,name,data)=>{queries.push({browser,name,data});return{ok:true}},
  });
  const view=manager.createView(doc.getElementById('body'));
  const button=text=>[...view.root.querySelectorAll('button')].find(b=>b.textContent===text);
  return {doc,prefs,queries,selection,items,manager,view,button,originals};
}
test('web conversation URLs persist per paper and reject auth queries and outside origins',async()=>{
  const e=setup({'1:A':CHAT_A,'1:B':CHAT_B});
  e.manager.setPaper(e.view,A);await tick();const a=e.view.active;
  assert.equal(a.browser.currentURI.spec,CHAT_A);
  e.manager.setPaper(e.view,B);await tick();
  assert.equal(e.view.active.browser.currentURI.spec,CHAT_B);assert.equal(a.browser.hidden,true);
  e.manager.setPaper(e.view,A);assert.equal(e.view.active,a);assert.equal(a.browser.hidden,false);
  a.listener.onLocationChange(null,null,{spec:'https://chatgpt.com/c/aaaa-3333?secret=do-not-save#fragment'});
  assert.equal(JSON.parse(e.prefs.get(PREF))['1:A'],'https://chatgpt.com/c/aaaa-3333');
  assert.equal(JSON.parse(e.prefs.get(PREF))['1:B'],CHAT_B);
  for(const url of ['https://chatgpt.com/auth/callback?code=secret','https://evil.test/c/aaaa','https://chatgpt.com.evil.test/c/aaaa','javascript:alert(1)']) assert.equal(Web.conversationURL(url),null);
  e.manager.close();
});
test('web selection is a click-time snapshot, and never automatically submits',async()=>{
  const e=setup();e.manager.setPaper(e.view,A);await tick();
  e.selection.set(1,{text:'selected alpha',page:'9'});
  e.manager.refreshSelection(e.view);
  e.button('带入选区').click();e.selection.set(1,{text:'later beta',page:'10'});await tick();
  assert.equal(e.queries.length,1);assert.equal(e.queries[0].name,'insertText');
  assert.match(e.queries[0].data.text,/selected alpha/);assert.doesNotMatch(e.queries[0].data.text,/later beta/);
  assert.match(e.queries[0].data.text,/页码：9/);e.manager.close();
});
test('web PDF action passes the original File; delayed paper A cannot upload to B',async()=>{
  const e=setup();e.manager.setPaper(e.view,A);await tick();
  e.button('附上当前 PDF').click();await tick();
  assert.equal(e.queries.length,1);assert.equal(e.queries[0].name,'attachPdf');
  assert.equal(e.originals[0].path,'/papers/A.pdf');assert.equal(e.queries[0].data.file,e.originals[0].file);
  let finish;e.items.get(1).getFilePathAsync=()=>new Promise(resolve=>{finish=resolve});
  e.button('附上当前 PDF').click();e.manager.setPaper(e.view,B);finish('/papers/A.pdf');await tick();
  assert.equal(e.queries.length,1); // The second action was cancelled, not redirected.
  assert.equal(e.view.active.paper.key,B.key);e.manager.close();
});
test('Notion drafting requires a real target and keeps unsent targets separate across papers',async()=>{
  const e=setup();e.manager.setPaper(e.view,A);await tick();
  e.view.notionURL.value='https://app.notion.com/p/12345678901234567890123456789012';
  e.manager.setPaper(e.view,A);assert.match(e.view.notionURL.value,/app.notion.com/);
  e.button('带入整理要求').click();await tick();
  assert.equal(e.queries[0].name,'insertText');assert.match(e.queries[0].data.text,/Notion 内部附件/);
  assert.match(e.queries[0].data.text,/重新读取页面/);
  e.manager.setPaper(e.view,B);assert.equal(e.view.notionURL.value,'');
  e.manager.setPaper(e.view,A);assert.match(e.view.notionURL.value,/app.notion.com/);
  assert.throws(()=>Web.notionPrompt(A,'https://notion.so.evil.test/page'));
  e.manager.close();
});
test('malformed conversation preferences are retained rather than overwritten',async()=>{
  const e=setup('{broken');e.manager.setPaper(e.view,A);await tick();
  e.view.active.browser.listener.onLocationChange(null,null,{spec:CHAT_A});
  assert.equal(e.prefs.get(PREF),'{broken');e.manager.close();
});

function child(doc, extras={}) {
  const scope={JSWindowActorChild:class{},...extras};vm.createContext(scope);
  const source=fs.readFileSync(require.resolve('../addon/chrome/content/ChatGPTWebChild.mjs'),'utf8').replace('export class ','class ');
  vm.runInContext(source+'\nthis.Child=ZoteroLocalChatWebChild;',scope);
  const c=new scope.Child();c.document=doc;c.contentWindow=doc.defaultView;return c;
}
test('content actor appends literal selected text and does not send it or execute HTML',async()=>{
  const doc=new JSDOM('<textarea id="prompt-textarea">Existing draft</textarea><button>Send</button>',{url:'https://chatgpt.com/'}).window.document;
  const field=doc.querySelector('textarea');field.getClientRects=()=>[{}];let sent=0;doc.querySelector('button').onclick=()=>sent++;
  const c=child(doc);const result=await c.receiveMessage({name:'insertText',data:{text:'<img onerror="bad()"> plain text'}});
  assert.equal(result.ok,true);assert.equal(field.value,'Existing draft\n\n<img onerror="bad()"> plain text');
  assert.equal(doc.querySelector('img'),null);assert.equal(sent,0);
  c.document=new JSDOM('',{url:'https://example.com'}).window.document;
  assert.equal((await c.receiveMessage({name:'insertText',data:{text:'private'}})).ok,false);
});
test('content actor attaches a File referencing the original PDF through the file input',async()=>{
  const doc=new JSDOM('<textarea id="prompt-textarea"></textarea><input type="file" accept=".pdf,.doc">',{url:'https://chatgpt.com/'}).window.document;
  doc.querySelector('textarea').getClientRects=()=>[{}];
  const original={name:'Original.pdf',size:5263313};let chosen,changed=0;
  const input=doc.querySelector('input');input.mozSetFileArray=files=>chosen=files;
  input.addEventListener('change',()=>changed++);
  const c=child(doc);
  const result=await c.receiveMessage({name:'attachPdf',data:{file:original}});
  assert.equal(result.ok,true);assert.equal(chosen[0],original);assert.equal(changed,1);
});
