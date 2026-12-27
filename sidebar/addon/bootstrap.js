/* Local Zotero plugin. Uses Zotero's public section and reader-event APIs. */
var chromeHandle;
var controller;
var ID = "zotero-local-chat@wenhanyu.local";
var NS = "zoterolocalchat";

function install() {}
function uninstall() {}

async function startup({ rootURI, resourceURI }, reason) {
  rootURI = rootURI || resourceURI.spec;
  await Promise.all([Zotero.initializationPromise, Zotero.unlockPromise, Zotero.uiReadyPromise]);
  const aom = Components.classes["@mozilla.org/addons/addon-manager-startup;1"].getService(Components.interfaces.amIAddonManagerStartup);
  chromeHandle = aom.registerChrome(Services.io.newURI(rootURI + "manifest.json"), [["content", NS, rootURI + "chrome/content/"]]);
  const { setTimeout, clearTimeout } = ChromeUtils.importESModule("resource://gre/modules/Timer.sys.mjs");
  const scope = { setTimeout, clearTimeout, URL };
  scope._zoteroChatScope = scope;
  Services.scriptloader.loadSubScript(rootURI + "chrome/content/core.js", scope);
  Services.scriptloader.loadSubScript(rootURI + "chrome/content/markdown.js", scope);
  Services.scriptloader.loadSubScript(rootURI + "chrome/content/pdf-tools.js", scope);
  Services.scriptloader.loadSubScript(rootURI + "chrome/content/web-pane.js", scope);
  controller = await createController(scope.ZoteroChatCore, scope.ZoteroChatMarkdown, scope.ZoteroChatPdf, rootURI, scope.ZoteroChatWeb);
  for (const window of Zotero.getMainWindows()) addLocalization(window);
  controller.register();
}

function addLocalization(window) {
  window.MozXULElement?.insertFTLIfNeeded(`${NS}.ftl`);
}
function onMainWindowLoad({ window }) { addLocalization(window); }
function onMainWindowUnload() {}
function shutdown() {
  controller?.close(); controller = null;
  for (const window of Zotero.getMainWindows()) window.document.querySelector(`link[href="${NS}.ftl"]`)?.remove();
  chromeHandle?.destruct(); chromeHandle = null;
}

async function createController(Core, Markup, Pdf, rootURI, Web) {
  const { Subprocess } = ChromeUtils.importESModule("resource://gre/modules/Subprocess.sys.mjs");
  const views = new Set();
  const viewByBody = new WeakMap();
  const selections = new Map();
  const drafts = new Map();
  const fulltexts = new Map();
  const web = Web?.createManager({Zotero, Services, Components, ChromeUtils,
    getSelection:itemId=>selections.get(itemId),
    fileFromPath:path=>Zotero.getMainWindow().File.createFromNsIFile(Zotero.File.pathToFile(path)),
  });
  let sectionKey = "";
  let connection = "未连接";
  let storeError = "";
  let savingBlocked = false;
  const directory = Zotero.DataDirectory.dir + "/zotero-local-chat";
  await Zotero.File.createDirectoryIfMissingAsync(directory, { unixMode: 0o700 });
  const storePath = directory + "/conversations.json";
  const workdir = directory + "/work";
  await Zotero.File.createDirectoryIfMissingAsync(workdir, { unixMode: 0o700 });
  let pdfRuntime;
  const pdfDocuments=new Map();
  async function preparePdfRuntime(){
    if(pdfRuntime)return pdfRuntime;
    const exists=path=>{try{const f=Components.classes['@mozilla.org/file/local;1'].createInstance(Components.interfaces.nsIFile);f.initWithPath(path);return f.exists()&&f.isExecutable()}catch{return false}};
    const home=Services.dirsvc.get('Home',Components.interfaces.nsIFile).path;
    const python=[Zotero.Prefs.get('extensions.zoterolocalchat.pythonPath',true),home+'/.cache/codex-runtimes/codex-primary-runtime/dependencies/python/bin/python3','/opt/homebrew/bin/python3','/usr/local/bin/python3','/usr/bin/python3'].find(p=>p&&exists(p));
    const renderer=[Zotero.Prefs.get('extensions.zoterolocalchat.pdftoppmPath',true),'/opt/homebrew/bin/pdftoppm','/usr/local/bin/pdftoppm'].find(p=>p&&exists(p));
    if(!python||!renderer)throw new Error('PDF 图表功能需要 Python（pypdf、Pillow）和 Poppler。此操作不使用 OCR；可设置 pythonPath、pdftoppmPath 指定位置。');
    const helper=directory+'/pdf-helper-0.3.0.py';
    await Zotero.File.putContentsAsync(helper,await Zotero.File.getResourceAsync(rootURI+'chrome/content/pdf-helper.py'));
    const assets=directory+'/pdf-assets';await Zotero.File.createDirectoryIfMissingAsync(assets,{unixMode:0o700});
    return pdfRuntime={python,renderer,helper,directory:assets};
  }
  async function runPdf(request){
    const runtime=await preparePdfRuntime();
    const process=await Subprocess.call({command:runtime.python,arguments:['-u',runtime.helper],workdir,stderr:'pipe'});
    const timeout=setTimeout(()=>process.kill(300).catch(()=>{}),90000);
    (async()=>{try{while(await process.stderr.readString()) {}}catch{}})();
    try{
      await process.stdin.write(JSON.stringify({...request,renderer:runtime.renderer,directory:runtime.directory})+'\n');
      let output='',chunk;while((chunk=await process.stdout.readString())){output+=chunk;if(output.length>8_000_000)throw new Error('PDF 图像返回过大。')}
      const result=JSON.parse(output);if(!result.ok)throw new Error(result.error||'PDF 处理失败。');return result.result;
    } finally {clearTimeout(timeout);await process.kill(300).catch(()=>{});}
  }
  const pdfTools=Pdf?new Pdf.PdfTools({
    run:runPdf,
    async prepare(paper){
      const item=Zotero.Items.get(paper.itemId);
      if(!item?.isPDFAttachment())throw new Error('请在 PDF 附件中使用此功能。');
      const path=await item.getFilePathAsync();if(!path)throw new Error('PDF 文件不在本机，请先下载附件。');
      const metadata=await runPdf({operation:'metadata',path});
      const document={...metadata,key:paper.key,itemId:paper.itemId,path};pdfDocuments.set(paper.key,document);
      const {pages,path:localPath,...publicMetadata}=document;return publicMetadata;
    },
    async resolve(reference,key){
      if(reference.key!==key)throw new Error('PDF 与当前论文不匹配。');
      const item=Zotero.Items.get(reference.itemId);
      if(!item||`${item.libraryID}:${item.key}`!==key)throw new Error('无法恢复已附 PDF，请重新附上。');
      await this.prepare({key,itemId:reference.itemId});
      const document=pdfDocuments.get(key);
      if(document.documentId!==reference.documentId)throw new Error('PDF 已发生变化，请重新附上。');
      return document;
    }
  }):null;

  async function executable() {
    const configured = Zotero.Prefs.get("extensions.zoterolocalchat.codexPath", true);
    const candidates = [configured, "/Applications/ChatGPT.app/Contents/Resources/codex-cli/CodexCLI.app/Contents/MacOS/codex", "/Applications/Codex.app/Contents/Resources/codex", "/opt/homebrew/bin/codex", "/usr/local/bin/codex"].filter(Boolean);
    for (const path of candidates) {
      const file = Components.classes["@mozilla.org/file/local;1"].createInstance(Components.interfaces.nsIFile);
      try { file.initWithPath(path); if (file.exists() && file.isExecutable()) return path; } catch (_) {}
    }
    try { return await Subprocess.pathSearch("codex"); } catch (_) {}
    throw new Error("未找到本机 Codex。请安装并登录 Codex；自定义路径可设置 extensions.zoterolocalchat.codexPath。");
  }
  const client = new Core.RpcClient(async () => {
    connection = "正在连接本机 Codex…"; renderAll();
    const process = await Subprocess.call({ command: await executable(), arguments: ["app-server", "--listen", "stdio://"], workdir, stderr: "pipe" });
    // Drain diagnostics without placing tokens or original documents in logs.
    (async () => { try { while (await process.stderr.readString()) {} } catch (_) {} })();
    return process;
  });
  client.onExit(error => { connection = error.message; renderAll(); });
  const manager = new Core.Conversations(client, {
    cwd: workdir,
    pdfTools,pdfSpecs:Pdf?.specs||[],
    authorize:async request=>{
      request.session.activity='等待确认 Notion 操作…';renderAll();
      const target=request.arguments?.page_id||request.arguments?.parent?.page_id||'见操作说明';
      return Zotero.getMainWindow().confirm(`Codex 要求确认这次 Notion 操作。\n\n${request.question}\n\n工具：${request.tool}\n目标页面：${target}\n\n确认仅用于这一次操作，取消会停止该写入。`);
    },
    save: async data => {
      if (savingBlocked) throw new Error(storeError);
      await Zotero.File.putContentsAsync(storePath, JSON.stringify(data));
      try {
        const file = Components.classes["@mozilla.org/file/local;1"].createInstance(Components.interfaces.nsIFile);
        file.initWithPath(storePath); file.permissions = 0o600;
      } catch (_) {}
    },
    changed: session => { for (const view of views) if (view.key === session.key) {
      if(!session.running){clearTimeout(view.renderTimer);view.renderTimer=null;render(view)}
      else if(!view.renderTimer)view.renderTimer=setTimeout(()=>{view.renderTimer=null;render(view)},80);
    } },
  });
  const storeFile = Components.classes["@mozilla.org/file/local;1"].createInstance(Components.interfaces.nsIFile);
  storeFile.initWithPath(storePath);
  if (storeFile.exists()) {
    try { manager.restore(JSON.parse(await Zotero.File.getContentsAsync(storePath))); }
    catch (error) { savingBlocked = true; storeError = "本地记录无法读取，原文件已保留：" + error.message; connection = storeError; }
  }

  function el(doc, tag, className, text) {
    const node = doc.createElementNS("http://www.w3.org/1999/xhtml", tag);
    if (className) node.className = className;
    if (text !== undefined) node.textContent = text;
    return node;
  }
  function currentPaper(view, fallback) {
    const win = view.body.ownerDocument.defaultView;
    const tabID = win.Zotero_Tabs?.selectedID;
    const reader = tabID ? Zotero.Reader.getByTabID(tabID) : null;
    const attachment = Zotero.Items.get(reader?.itemID || fallback?.id);
    if (!attachment) return null;
    const parent = attachment.parentItemID ? Zotero.Items.get(attachment.parentItemID) : attachment;
    return { key: `${attachment.libraryID}:${attachment.key}`, itemId: attachment.id,
      title: parent?.getField("title") || attachment.getField("title") || "当前论文" };
  }
  function rememberDraft(view) {
    if (view.key) drafts.set(view.key, { question: view.question.value, context: view.context });
  }
  function setPaper(view, item) {
    const paper = currentPaper(view, item);
    if (!paper) return;
    if (view.key !== paper.key) {
      rememberDraft(view);
      view.key = paper.key; view.nodes.clear(); view.transcript.replaceChildren(view.empty);
      const draft = drafts.get(paper.key);
      view.question.value = draft?.question || ""; view.context = draft?.context || null;
    }
    view.paper = paper; manager.session(paper.key, paper.title);
    if (view.web && view.mode.value === 'web') web.setPaper(view.web,paper);
    render(view);
  }
  function contextLabel(context) {
    if (!context) return "未附论文原文";
    if(context.pdf)return `原 PDF · ${context.pdf.pageCount} 页 · 文本层 ${context.text.length.toLocaleString()} 字符${context.truncated?'（文本已截断）':''} · 图表按需查看 · 无 OCR`;
    const kind = context.kind === "fulltext" ? "论文全文文本" : "所选原文";
    return `${kind}${context.page ? ` · 第 ${context.page} 页` : ""} · ${context.text.length.toLocaleString()} 字符${context.truncated ? "（已截断）" : ""}`;
  }
  function render(view) {
    if (!view.body.isConnected || !view.key) return;
    if (view.web) web.refreshSelection(view.web);
    const session = manager.session(view.key);
    view.title.textContent = view.paper.title;
    view.status.textContent = session.error || storeError || (session.running ? (session.activity || "正在回答…") : session.model ? `本机 Codex · ${Core.MODEL} · 中等` : connection);
    view.toolsStatus.textContent = manager.notion.checked ? manager.notion.available ? "Notion 已连接 · 可指定目标页面整理保存" : "Notion 未连接 · 可以继续阅读问答" : "Notion：待检查连接";
    view.status.classList.toggle("zlc-error", !!(session.error || storeError));
    view.send.disabled = session.running || savingBlocked;
    view.stop.disabled = !session.running;
    view.fresh.disabled = session.running;
    view.selected.disabled = !selections.get(view.paper.itemId)?.text;
    view.contextBox.hidden = !view.context;
    view.contextTitle.textContent = contextLabel(view.context);
    view.contextText.textContent = view.context?.text || "";
    const nearBottom = view.transcript.scrollHeight - view.transcript.scrollTop - view.transcript.clientHeight < 80;
    view.empty.hidden = session.messages.length > 0;
    for (const message of session.messages) {
      let node = view.nodes.get(message.id);
      if (!node) {
        const card = el(view.doc, "div", `zlc-message zlc-${message.role}`);
        card.append(el(view.doc, "div", "zlc-role", message.role === "user" ? "你" : "ChatGPT"));
        if (message.context?.text) {
          const details = el(view.doc, "details", "zlc-sent-context");
          details.append(el(view.doc, "summary", "", contextLabel(message.context)), el(view.doc, "div", "zlc-quote", message.context.text));
          card.append(details);
        }
        const content = el(view.doc, "div", "zlc-content");
        const footer = el(view.doc, "div", "zlc-footer");
        if (message.role === "assistant") {
          const source = el(view.doc, "button", "zlc-copy", "查看源码"); source.type = "button";
          source.addEventListener('click',()=>{const state=view.nodes.get(message.id);state.sourceMode=!state.sourceMode;state.lastText=null;source.textContent=state.sourceMode?'阅读视图':'查看源码';render(view)});
          const copy = el(view.doc, "button", "zlc-copy", "复制 Markdown"); copy.type = "button";
          copy.addEventListener("click", () => {
            Components.classes["@mozilla.org/widget/clipboardhelper;1"].getService(Components.interfaces.nsIClipboardHelper).copyString(message.text);
          });
          footer.append(source,copy);
        }
        card.append(content, footer); view.transcript.append(card);
        node = { card, content, sourceMode:false, lastText:null }; view.nodes.set(message.id, node);
      }
      const text=message.text || (message.status === "streaming" ? "正在思考…" : "");
      if(node.lastText!==text) {
        if(message.role==='assistant'&&!node.sourceMode&&Markup) {
          try {Markup.renderMarkdown(view.doc,node.content,text,{onLink:url=>Zotero.launchURL(url)})}
          catch {node.content.textContent=text}
        } else node.content.textContent=text;
        node.lastText=text;
      }
      node.card.classList.toggle("zlc-failed", message.status === "failed");
    }
    if (nearBottom || session.messages.length <= 2) view.transcript.scrollTop = view.transcript.scrollHeight;
  }
  function renderAll() { for (const view of views) render(view); }
  function report(view, error) { view.status.textContent = error.message || String(error); view.status.classList.add("zlc-error"); }

  function createView(body) {
    if (viewByBody.has(body)) return viewByBody.get(body);
    const doc = body.ownerDocument;
    const root = el(doc, "section", "zlc-root");
    const link = el(doc, "link"); link.rel = "stylesheet"; link.href = `chrome://${NS}/content/sidebar.css?v=0.4.3`; root.append(link);
    const mathStyle=el(doc,'link');mathStyle.rel='stylesheet';mathStyle.href=`chrome://${NS}/content/katex/katex.min.css`;root.append(mathStyle);
    const title = el(doc, "div", "zlc-title", "当前论文");
    const status = el(doc, "div", "zlc-status", connection); status.setAttribute("role", "status");
    const actions = el(doc, "div", "zlc-actions");
    const connect = el(doc, "button", "", "检查连接");
    const fresh = el(doc, "button", "", "新对话");
    connect.type = fresh.type = "button"; actions.append(connect, fresh);
    const toolsStatus=el(doc,'div','zlc-tools-status','Notion：待检查连接');
    const transcript = el(doc, "div", "zlc-transcript"); transcript.setAttribute("aria-label", "论文问答记录");
    const empty = el(doc, "div", "zlc-empty", "边阅读边提问。可先点击“带入选区”或“附上 PDF”，检查材料后再发送。原 PDF 通过文本层与按需查看的页面图像提供，不使用 OCR。");
    transcript.append(empty);
    const contextBox = el(doc, "details", "zlc-context");
    const contextTitle = el(doc, "summary", "", "未附论文原文");
    const contextText = el(doc, "div", "zlc-quote"); contextBox.append(contextTitle, contextText); contextBox.hidden = true;
    const contextActions = el(doc, "div", "zlc-actions");
    const selected = el(doc, "button", "", "带入选区");
    const fulltext = el(doc, "button", "", "附上 PDF");
    fulltext.title='读取原 PDF 文本层，并按需查看原始页面及图表；不使用 OCR，也不是直接向模型上传整个 PDF 文件。';
    const clear = el(doc, "button", "", "移除材料");
    for (const button of [selected, fulltext, clear]) button.type = "button";
    contextActions.append(selected, fulltext, clear);
    const question = el(doc, "textarea", "zlc-question"); question.rows = 3; question.maxLength = 12000;
    question.placeholder = "输入问题，例如：这段话中的假设是什么？"; question.setAttribute("aria-label", "向 ChatGPT 提问");
    const bottom = el(doc, "div", "zlc-bottom");
    const hint = el(doc, "span", "zlc-hint", "⌘ / Ctrl + Enter 发送");
    const stop = el(doc, "button", "", "停止"); stop.type = "button";
    const send = el(doc, "button", "zlc-primary", "发送"); send.type = "button"; bottom.append(hint, stop, send);
    const note = el(doc, "div", "zlc-note", "问题及已附材料会发送到已登录账号对应的 ChatGPT 服务，并使用 Codex 额度。选区不会自动发送。");
    root.append(title, status, actions, toolsStatus, transcript, contextBox, contextActions, question, bottom, note);
    body.replaceChildren(root);
    const view = { body, doc, root, title, status, toolsStatus, transcript, empty, contextBox, contextTitle, contextText, question, connect, fresh, selected, fulltext, clear, send, stop,
      key: null, paper: null, context: null, nodes: new Map() };
    if (web) {
      const modes = el(doc,'div','zlc-modebar');
      const mode = el(doc,'select','zlc-mode'); mode.setAttribute('aria-label','ChatGPT 侧栏模式');
      for (const [value,label] of [['web','ChatGPT 网页'],['codex','本机 Codex']]) {
        const option=el(doc,'option','',label);option.value=value;mode.append(option);
      }
      mode.value=Zotero.Prefs.get('extensions.zoterolocalchat.mode',true)==='codex'?'codex':'web';
      const modeLabel=el(doc,'span','zlc-note','模式'); modes.append(modeLabel,mode);
      const webBody=el(doc,'div','zlc-web-host');
      body.replaceChildren(modes,webBody,root);
      const style=el(doc,'link');style.rel='stylesheet';style.href=`chrome://${NS}/content/sidebar.css?v=0.4.3`;modes.prepend(style);
      view.web=web.createView(webBody);view.mode=mode;
      const switchMode=()=>{
        root.hidden=mode.value==='web';webBody.hidden=mode.value!=='web';
        root.style.display=mode.value==='web'?'none':'flex';
        webBody.style.display=mode.value==='web'?'block':'none';
        if(mode.value==='web'&&view.paper)web.setPaper(view.web,view.paper);
      };
      mode.addEventListener('change',()=>{Zotero.Prefs.set('extensions.zoterolocalchat.mode',mode.value,true);switchMode();});
      switchMode();
    }
    views.add(view); viewByBody.set(body, view);
    connect.addEventListener("click", async () => {
      connect.disabled = true;
      try { await manager.checkConnection(); connection = `本机 ChatGPT 账号已连接 · ${Core.MODEL} · 中等`; renderAll(); }
      catch (error) { connection = error.message; report(view, error); }
      finally { connect.disabled = false; }
    });
    selected.addEventListener("click", () => {
      const selection = selections.get(view.paper?.itemId);
      if (!selection?.text) return;
      view.context = { ...selection, kind: "selection" }; rememberDraft(view); render(view);
    });
    clear.addEventListener("click", () => { view.context = null; rememberDraft(view); render(view); });
    fulltext.addEventListener("click", async () => {
      if (!view.paper) return;
      const paper = { ...view.paper }; fulltext.disabled = true; status.textContent = "正在读取原 PDF（不使用 OCR）…";
      try {
        const pdf=pdfTools?await pdfTools.prepare(paper):null;
        let context = fulltexts.get(paper.key);
        if (!context || (pdf&&context.pdf?.documentId!==pdf.documentId)) {
          const result = pdf?await runPdf({operation:'text',path:pdfDocuments.get(paper.key).path,documentId:pdf.documentId}):await Zotero.PDFWorker.getFullText(paper.itemId, null, true);
          const text = String(result?.text || "").trim();
          if (!text) throw new Error("此 PDF 没有可提取的文本，请使用可选中的原文段落。");
          context = { kind: "fulltext", text: text.slice(0, 120000), truncated: !!result.truncated||text.length > 120000,...(pdf?{pdf}:{}) };
          fulltexts.set(paper.key, context);
        }
        if (view.key === paper.key) { view.context = { ...context }; rememberDraft(view); render(view); }
      } catch (error) { if (view.key === paper.key) report(view, error); }
      finally { fulltext.disabled = false; }
    });
    question.addEventListener("input", () => rememberDraft(view));
    async function submit() {
      if (!view.paper || !question.value.trim()) return;
      const key = view.key, paper = { ...view.paper }, text = question.value.trim();
      const context = view.context ? { ...view.context } : null;
      if (manager.session(key).running) return;
      const result = manager.ask(key, paper.title, text, context);
      question.value = ""; view.context = null; rememberDraft(view); render(view);
      try { await result; } catch (error) { if (view.key === key) report(view, error); }
    }
    send.addEventListener("click", submit);
    question.addEventListener("keydown", event => {
      if (event.key === "Enter" && (event.metaKey || event.ctrlKey) && !event.isComposing) { event.preventDefault(); submit(); }
    });
    stop.addEventListener("click", () => manager.cancel(view.key).catch(error => report(view, error)));
    fresh.addEventListener("click", async () => {
      if (!view.key || manager.session(view.key).running) return;
      if (manager.session(view.key).messages.length && !doc.defaultView.confirm("为当前论文开始新对话？现有 Codex 会话仍保留在本机，侧栏将显示新的对话。")) return;
      try { await manager.newChat(view.key); view.nodes.clear(); transcript.replaceChildren(empty); render(view); }
      catch (error) { report(view, error); }
    });
    return view;
  }
  function selectionListener(event) {
    const annotation = event.params.annotation;
    const text = String(annotation.text || "").trim();
    if (!text) return;
    const pageIndex = annotation.position?.pageIndex;
    selections.set(event.reader.itemID, { text, page: annotation.pageLabel || (Number.isInteger(pageIndex) ? String(pageIndex + 1) : null) });
    for (const view of views) if (view.paper?.itemId === event.reader.itemID) render(view);
  }
  return {
    register() {
      web?.register();
      sectionKey = Zotero.ItemPaneManager.registerSection({
        paneID: "local-chat", pluginID: ID,
        header: { l10nID: `${NS}-header`, l10nArgs: "{}", icon: `chrome://${NS}/content/chatgpt-16.svg`, darkIcon: `chrome://${NS}/content/chatgpt-16-dark.svg` },
        sidenav: { l10nID: `${NS}-sidenav`, l10nArgs: "{}", icon: `chrome://${NS}/content/chatgpt-20.svg`, darkIcon: `chrome://${NS}/content/chatgpt-20-dark.svg`, orderable: true },
        onInit: ({ body }) => createView(body),
        onItemChange: ({ body, item, tabType, setEnabled }) => { setEnabled(tabType === "reader"); if (tabType === "reader") setPaper(createView(body), item); return true; },
        onRender: ({ body, item, tabType }) => { if (tabType === "reader") setPaper(createView(body), item); },
        onDestroy: ({ body }) => { const view = viewByBody.get(body); if (view) { clearTimeout(view.renderTimer);rememberDraft(view); if(view.web)web.destroy(view.web); views.delete(view); viewByBody.delete(body); } },
      });
      if (!sectionKey) throw new Error("Zotero 未能注册 ChatGPT 侧栏。");
      Zotero.Reader.registerEventListener("renderTextSelectionPopup", selectionListener, ID);
    },
    close() {
      web?.close();
      if (sectionKey) Zotero.ItemPaneManager.unregisterSection(sectionKey);
      Zotero.Reader.unregisterEventListener("renderTextSelectionPopup", selectionListener);
      for(const view of views)clearTimeout(view.renderTimer);
      manager.close().catch(() => {}); client.close().catch(() => {}); views.clear();
    },
  };
}
