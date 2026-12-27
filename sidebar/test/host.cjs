(function(root){
  function prepareHost(target, doc) {
    const host={section:null,selection:null,clients:[],saved:null,manual:false,fullText:null,reply:'## 阅读笔记\n\n这是界面预览中的**示例回答**。\n\n- **BACON**：早期方程发现系统。\n- **符号回归**：搜索表达式的结构和参数。\n\n| 方法 | 主要作用 |\n| --- | --- |\n| BACON | 构造乘积和比值 |\n| SINDy | 稀疏回归 |\n\n公式示例：$$E=mc^2$$\n\n> 以上为模拟内容，未连接账号。'};
    const items=new Map([
      [1,{id:1,key:'PDF_A',libraryID:1,parentItemID:101,getField:()=> 'A.pdf'}],
      [2,{id:2,key:'PDF_B',libraryID:1,parentItemID:102,getField:()=> 'B.pdf'}],
      [101,{id:101,getField:()=> '论文 A：科学发现与智能体'}],
      [102,{id:102,getField:()=> '论文 B：独立的阅读会话'}],
    ]);
    doc.defaultView.Zotero_Tabs={selectedID:'tab-a'};
    target.Zotero={initializationPromise:Promise.resolve(),unlockPromise:Promise.resolve(),uiReadyPromise:Promise.resolve(),
      DataDirectory:{dir:'/test-zotero'},Prefs:{get:()=>undefined},
      File:{createDirectoryIfMissingAsync:async()=>{},putContentsAsync:async(_path,text)=>{host.saved=JSON.parse(text)},getContentsAsync:async()=>JSON.stringify(host.saved)},
      Items:{get:id=>items.get(id)},Reader:{getByTabID:id=>({itemID:id==='tab-a'?1:2}),registerEventListener:(_type,fn)=>{host.selection=fn},unregisterEventListener(){}},
      ItemPaneManager:{registerSection:options=>{host.section=options;return 'test-chat-section'},unregisterSection(){}},
      PDFWorker:{getFullText:async()=>host.fullText?await host.fullText:{text:'Example full paper text.'}},
      getMainWindows:()=>[],
    };
    target.Components={classes:new Proxy({}, {get:()=>({
      createInstance:()=>({initWithPath(){},exists:()=>false,isExecutable:()=>false}),
      getService:()=>({copyString:text=>{host.copied=text}}),
    })}),interfaces:{nsIFile:{}}};
    target.ChromeUtils={importESModule:()=>({Subprocess:{pathSearch:async()=>'/test/codex',call:async()=>{throw new Error('preview uses mock Codex')}}})};
    class PreviewClient {
      constructor(){this.notifications=[];this.exits=[];this.requests=[];this.id=0;host.clients.push(this)}
      onNotification(fn){this.notifications.push(fn);return()=>{}}
      onExit(fn){this.exits.push(fn);return()=>{}}
      async ready(){return{type:'chatgpt',plan:'preview'}}
      emit(method,params){for(const fn of this.notifications)fn(method,params)}
      async request(method,params){
        this.requests.push({method,params});
        if(method==='app/list')return{data:[{id:'preview-notion',name:'Notion',isAccessible:true,isEnabled:true}]};
        if(method==='mcpServerStatus/list')return{data:[{name:'codex_apps',tools:{'notion.search':{},'notion.fetch':{},'notion.notion-create-pages':{},'notion.notion-update-page':{},'notion.notion-send-message-to-session':{}}}]};
        if(method==='config/read')return{config:{mcp_servers:{'computer-use':{},node_repl:{}}}};
        if(method==='thread/start')return{thread:{id:`preview-thread-${++this.id}`},model:'示例模型'};
        if(method==='thread/resume')return{thread:{id:params.threadId},model:'示例模型'};
        if(method==='turn/start'){
          const turnId=`preview-turn-${++this.id}`;
          if(!host.manual)queueMicrotask(()=>this.complete(params.threadId,turnId,host.reply));
          return{turn:{id:turnId}};
        }
        return{};
      }
      complete(threadId,turnId,text){
        this.emit('item/completed',{threadId,turnId,item:{id:'answer',type:'agentMessage',text}});
        this.emit('turn/completed',{threadId,turn:{id:turnId,status:'completed'}});
      }
      async close(){}
    }
    host.fakeCore=core=>({...core,RpcClient:PreviewClient});
    return host;
  }
  if(typeof module!=='undefined'&&module.exports)module.exports={prepareHost};
  else root.prepareZoteroChatHost=prepareHost;
})(globalThis);
