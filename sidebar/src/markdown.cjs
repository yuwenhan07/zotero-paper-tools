const MarkdownIt = require('markdown-it');
const texmath = require('markdown-it-texmath');
const katex = require('katex');
const md = new MarkdownIt({html:false, linkify:false, breaks:false})
  .use(texmath,{engine:katex,delimiters:['dollars','brackets']});
const HTML = 'http://www.w3.org/1999/xhtml';
const blockTags = new Set(['p','h1','h2','h3','h4','h5','h6','ul','ol','li','blockquote','table','thead','tbody','tr','th','td','em','strong','s']);
const mathTags = new Set(['span','svg','path','line','math','semantics','annotation','mrow','mi','mo','mn','mtext','mspace','msub','msup','msubsup','mfrac','msqrt','mroot','mtable','mtr','mtd','mover','munder','munderover','mpadded','mstyle','menclose','mmultiscripts','mprescripts','none']);
const mathAttrs = new Set(['class','title','aria-hidden','aria-label','role','xmlns','display','encoding','mathvariant','mathsize','mathcolor','stretchy','fence','separator','accent','accentunder','linethickness','lspace','rspace','columnalign','rowspacing','columnspacing','displaystyle','scriptlevel','width','height','depth','voffset','rowalign','columnlines','rowlines','viewBox','preserveAspectRatio','d','x','y','x1','x2','y1','y2','fill','stroke','stroke-width','focusable']);
function element(doc,tag,text) {
  const e=doc.createElementNS(HTML,tag);if(text!==undefined)e.textContent=text;return e;
}
function safeURL(value) {
  try {const u=new URL(value);return ['https:','http:'].includes(u.protocol)&&!u.username&&!u.password?u.href:null} catch{return null}
}
function safeMathClone(doc,node) {
  if(node.nodeType===3)return doc.createTextNode(node.textContent);
  if(node.nodeType!==1)return null;
  if(!mathTags.has(node.localName))return doc.createTextNode(node.textContent);
  const e=doc.createElementNS(node.namespaceURI||HTML,node.localName);
  for(const a of node.attributes) {
    if(mathAttrs.has(a.name))e.setAttribute(a.name,a.value);
    else if(a.name==='style') {
      for(const part of a.value.split(';')) {
        const at=part.indexOf(':'), key=part.slice(0,at).trim(), value=part.slice(at+1).trim();
        if(/^(height|width|vertical-align|margin(-left|-right|-top|-bottom)?|padding(-left|-right|-top|-bottom)?|top|left|right|bottom|font-size|line-height|min-width|max-width|border-(top|bottom|left|right)-width|position|color|background-color|display)$/.test(key)
          && /^[-a-z0-9.%#(),\s]+$/i.test(value)&&!/(url|expression|var)\s*\(/i.test(value)) e.style.setProperty(key,value);
      }
    }
  }
  for(const child of node.childNodes){const c=safeMathClone(doc,child);if(c)e.append(c)}
  return e;
}
function math(doc,token) {
  const display=token.type.startsWith('math_block')||token.type==='math_inline_double';
  const wrap=element(doc,display?'div':'span');wrap.className=display?'zlc-math zlc-math-display':'zlc-math';
  try {
    const html=katex.renderToString(token.content,{displayMode:display,throwOnError:false,trust:false,strict:'ignore',maxSize:12,maxExpand:1000,output:'htmlAndMathml'});
    // Parse only KaTeX-generated markup into an inert document, then copy a
    // restricted tree. Model-supplied HTML is never interpreted as markup.
    const parsed=new doc.defaultView.DOMParser().parseFromString(html,'text/html');
    for(const child of parsed.body.childNodes){const safe=safeMathClone(doc,child);if(safe)wrap.append(safe)}
  } catch {wrap.textContent=token.content}
  return wrap;
}
function tokensInto(doc,parent,tokens,onLink) {
  const stack=[parent];
  for(const t of tokens) {
    const current=stack.at(-1);
    if(t.type==='inline'){tokensInto(doc,current,t.children||[],onLink);continue}
    if(t.type==='text'){current.append(doc.createTextNode(t.content));continue}
    if(t.type==='softbreak'){current.append(doc.createTextNode('\n'));continue}
    if(t.type==='hardbreak'){current.append(element(doc,'br'));continue}
    if(t.type==='code_inline'){current.append(element(doc,'code',t.content));continue}
    if(t.type==='fence'||t.type==='code_block') {
      const pre=element(doc,'pre');pre.append(element(doc,'code',t.content));current.append(pre);continue;
    }
    if(t.type.startsWith('math_')){current.append(math(doc,t));continue}
    if(t.type==='image'){current.append(element(doc,'span',t.content||'图片'));continue}
    if(t.type==='hr'){current.append(element(doc,'hr'));continue}
    if(t.nesting===-1){if(stack.length>1)stack.pop();continue}
    if(t.nesting===1) {
      const tag=t.type==='link_open'?'a':blockTags.has(t.tag)?t.tag:'span';
      const e=element(doc,tag);
      if(tag==='a') {
        const url=safeURL(t.attrGet('href'));
        if(url){e.setAttribute('href',url);e.setAttribute('rel','noopener noreferrer');e.addEventListener('click',event=>{event.preventDefault();if(onLink)onLink(url)})}
      }
      if(tag==='ol'){const start=t.attrGet('start');if(/^\d+$/.test(start||''))e.setAttribute('start',start)}
      if(tag==='th'||tag==='td') {
        const align=(t.attrGet('style')||'').match(/^text-align:(left|center|right)$/)?.[1];
        if(align)e.style.textAlign=align;
      }
      if(t.hidden)e.className='zlc-tight-paragraph';
      if(tag==='table'){const scroll=element(doc,'div');scroll.className='zlc-table-scroll';scroll.append(e);current.append(scroll)}
      else current.append(e);
      stack.push(e);continue;
    }
    if(t.content)current.append(doc.createTextNode(t.content));
  }
}
function renderMarkdown(doc,target,source,options={}) {
  const body=element(doc,'div');body.className='zlc-markdown';
  tokensInto(doc,body,md.parse(String(source||''),{}),options.onLink);
  target.replaceChildren(body);
}
module.exports={renderMarkdown,safeURL};
