const {test}=require('node:test'),assert=require('node:assert/strict');
const {PdfTools,specs}=require('../addon/chrome/content/pdf-tools.js');
const doc={documentId:'hash-a',key:'paper-a',filename:'paper.pdf',pageCount:3,pages:[{page:2,captionCandidates:['Fig. 1 A real caption.']}],path:'/local/paper.pdf'};
function setup(){
 const requests=[];
 const host={resolve:async()=>doc,run:async r=>{requests.push(r);if(r.operation==='render')return{assetId:'crop-1',documentId:'hash-a',page:r.page,path:'/private/crop.png',caption:r.caption,imageUrl:'data:image/png;base64,aW1hZ2U='};return{status:'uploaded',markdown_source:'file-upload://uploaded-image'}}};
 const session={key:'paper-a',threadId:'thread-a',document:{documentId:'hash-a'},allowNotionUploads:true};
 return{requests,host,session,tools:new PdfTools(host),client:{async request(){return{content:[{type:'text',text:JSON.stringify({file_upload_id:'id',upload_url:'not-logged'})}]}}}};
}
test('PDF tools only expose the attached document index without local paths',async()=>{
 const e=setup(),r=await e.tools.handle(e.session,'zotero_pdf_index',{},()=>true,e.client);
 assert.equal(JSON.parse(r.contentItems[0].text).pageCount,3);assert.doesNotMatch(r.contentItems[0].text,/local\/paper/);
 await assert.rejects(e.tools.handle({key:'paper-a'},'zotero_pdf_index',{},()=>true,e.client),/附上/);
 assert.equal(specs.length,4);
});
test('PDF pages return actual image content, and uploads require a viewed crop and review',async()=>{
 const e=setup();await e.tools.handle(e.session,'zotero_pdf_page',{page:2},()=>true,e.client);
 await assert.rejects(e.tools.handle(e.session,'zotero_pdf_upload',{assetId:'crop-1',reviewed:true},()=>true,e.client),/已裁切/);
 const r=await e.tools.handle(e.session,'zotero_pdf_crop',{page:2,rect:[0,.1,1,.9],caption:'Fig. 1 A real caption.'},()=>true,e.client);
 assert.equal(r.contentItems[1].type,'inputImage');assert.doesNotMatch(r.contentItems[0].text,/private\/crop/);
 await assert.rejects(e.tools.handle(e.session,'zotero_pdf_upload',{assetId:'crop-1',reviewed:false},()=>true,e.client),/检查/);
 const uploaded=await e.tools.handle(e.session,'zotero_pdf_upload',{assetId:'crop-1',reviewed:true},()=>true,e.client);
 assert.equal(JSON.parse(uploaded.contentItems[0].text).markdown_source,'file-upload://uploaded-image');
 assert.equal(e.requests.filter(r=>r.operation==='upload').length,1);
});
test('PDF assets cannot cross papers and cancellation prevents an upload',async()=>{
 const e=setup();await e.tools.handle(e.session,'zotero_pdf_crop',{page:2,rect:[0,0,1,1],caption:'Fig. 1 A real caption.'},()=>true,e.client);
 await assert.rejects(e.tools.handle({...e.session,key:'paper-b'},'zotero_pdf_upload',{assetId:'crop-1',reviewed:true},()=>true,e.client),/当前论文/);
 let alive=true;e.client.request=async()=>{alive=false;return{structuredContent:{file_upload_id:'id'}}};
 await assert.rejects(e.tools.handle(e.session,'zotero_pdf_upload',{assetId:'crop-1',reviewed:true},()=>alive,e.client),/停止/);
 assert.equal(e.requests.filter(r=>r.operation==='upload').length,0);
});
test('invalid pages and a stopped question cannot read PDF content',async()=>{
 const e=setup();await assert.rejects(e.tools.handle(e.session,'zotero_pdf_page',{page:99},()=>true,e.client),/页码/);
 await assert.rejects(e.tools.handle(e.session,'zotero_pdf_page',{page:1},()=>false,e.client),/停止/);
 assert.equal(e.requests.length,0);
 await assert.rejects(e.tools.handle({...e.session,allowNotionUploads:false},'zotero_pdf_upload',{assetId:'crop-1',reviewed:true},()=>true,e.client),/尚未要求/);
});
