(function(root){
 'use strict';
 const schema=properties=>({type:'object',properties,required:Object.keys(properties),additionalProperties:false});
 const number={type:'integer',minimum:1,maximum:500};
 const specs=[
  {type:'function',name:'zotero_pdf_index',description:'Read the attached original PDF page count and figure/table caption index. This reads the existing PDF text layer and never uses OCR. Only the current paper is accessible.',inputSchema:schema({})},
  {type:'function',name:'zotero_pdf_page',description:'View one original PDF page as an image and read its native text layer. Use this before choosing or cropping a figure/table. Page numbers start at 1; no OCR is performed.',inputSchema:schema({page:number})},
  {type:'function',name:'zotero_pdf_crop',description:'Crop an important original figure/table WITH its entire original caption. Coordinates [left,top,right,bottom] are normalized 0..1 from the page top-left. caption must be copied exactly from that page text layer. Inspect the returned crop image: include complete labels, legends, axes, values, and caption; use a full-page crop if boundaries are uncertain. Never redraw results.',inputSchema:schema({page:number,rect:{type:'array',items:{type:'number',minimum:0,maximum:1},minItems:4,maxItems:4},caption:{type:'string',minLength:8,maxLength:6000}})},
  {type:'function',name:'zotero_pdf_upload',description:'Upload a previously viewed crop to Notion as an internal attachment, only when the user requested saving this paper to Notion. Set reviewed=true after visually inspecting the returned crop for completeness and readability. Returns durable embed source, original caption, and page. Embed near the relevant analysis, then fetch the page to verify attachment persistence. No public image hosting is used.',inputSchema:schema({assetId:{type:'string',minLength:1,maxLength:100},reviewed:{type:'boolean'}})},
 ];
 for(const spec of specs)spec.description+=' Return value is JSON TEXT, not a JavaScript object. When calling via tools in Code Mode, normalize with typeof result === "string" ? JSON.parse(result) : result before reading any fields. Never interpolate undefined into Notion content.';
 function unwrap(result){
  if(result?.isError)throw new Error('Notion 工具执行失败。');
  if(result?.structuredContent&&Object.keys(result.structuredContent).length)return result.structuredContent;
  for(const item of result?.content||[])if(item.type==='text'){try{return JSON.parse(item.text)}catch{}}
  throw new Error('无法读取 Notion 文件上传结果。');
 }
 class PdfTools {
  constructor(host){this.host=host;this.assets=new Map();}
  async prepare(paper){return this.host.prepare(paper)}
  async handle(session,name,args,alive,client){
   if(!alive())throw new Error('当前问题已经停止。');
   if(!session.document)throw new Error('请先点击“附上 PDF”，再发送需要查看图表的问题。');
   const document=await this.host.resolve(session.document,session.key);
   if(!alive())throw new Error('当前问题已经停止。');
   let output;
   if(name==='zotero_pdf_index') {
    output={documentId:document.documentId,filename:document.filename,pageCount:document.pageCount,pages:document.pages,ocr:false};
   } else if(name==='zotero_pdf_page'||name==='zotero_pdf_crop') {
    if(!Number.isInteger(args.page)||args.page<1||args.page>document.pageCount)throw new Error('PDF 页码超出范围。');
    if(name==='zotero_pdf_crop'&&(!Array.isArray(args.rect)||typeof args.caption!=='string'||args.caption.trim().length<8))throw new Error('请提供完整裁切范围和原始图注。');
    const asset=await this.host.run({operation:'render',...document,page:args.page,
     rect:name==='zotero_pdf_crop'?args.rect:null,caption:name==='zotero_pdf_crop'?args.caption:''});
    if(!alive())throw new Error('当前问题已经停止。');
    this.assets.set(asset.assetId,{...asset,key:session.key,cropped:name==='zotero_pdf_crop'});
    const {path,imageUrl,...visible}=asset;
    return {success:true,contentItems:[{type:'inputText',text:JSON.stringify(visible)},{type:'inputImage',imageUrl}]};
   } else if(name==='zotero_pdf_upload') {
    if(!session.allowNotionUploads)throw new Error('用户尚未要求将当前论文保存到 Notion，不能上传图表。');
    const asset=this.assets.get(args.assetId);
    if(!asset||asset.key!==session.key||asset.documentId!==document.documentId||!asset.cropped)throw new Error('只能上传当前论文已裁切并查看的图表。');
    if(args.reviewed!==true)throw new Error('请先检查裁切图像的完整性，再上传。');
    if(asset.uploaded)return {success:true,contentItems:[{type:'inputText',text:JSON.stringify(asset.uploaded)}]};
    const ticket=unwrap(await client.request('mcpServer/tool/call',{threadId:session.threadId,server:'codex_apps',tool:'notion.notion-create-file-upload',arguments:{filename:`paper-page-${asset.page}-${asset.assetId}.png`}}));
    if(!alive())throw new Error('当前问题已经停止，未上传图片。');
    const uploaded=await this.host.run({operation:'upload',path:asset.path,ticket});
    let markdown_source=uploaded.markdown_source,suggested_markdown=uploaded.suggested_markdown;
    if(!markdown_source){
     const attachment=unwrap(await client.request('mcpServer/tool/call',{threadId:session.threadId,server:'codex_apps',tool:'notion.notion-create-attachment',arguments:{source_file_id:ticket.file_upload_id}}));
     markdown_source=attachment.markdown_source;suggested_markdown=attachment.suggested_markdown;
    }
    if(!markdown_source||!/^file-upload:\/\//.test(markdown_source))throw new Error('Notion 未返回可嵌入的内部附件引用。');
    output={assetId:asset.assetId,page:asset.page,caption:asset.caption,status:'uploaded',markdown_source,
     suggested_markdown:suggested_markdown||`![原论文图表，第 ${asset.page} 页](${markdown_source})`};
    asset.uploaded=output;
   } else throw new Error('不支持该工具。');
   return {success:true,contentItems:[{type:'inputText',text:JSON.stringify(output)}]};
  }
 }
 const api={PdfTools,specs,unwrap};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.ZoteroChatPdf=api;
})(typeof _zoteroChatScope!=='undefined'?_zoteroChatScope:globalThis);
