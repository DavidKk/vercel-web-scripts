import { VWS_WEBMCP_PAGE_TOOL_HINTS_KEY, VWS_WEBMCP_TOOL_REGISTRY_KEY } from '@shared/webmcp/constants'

/**
 * Build MAIN-world JavaScript that lists WebMCP tools and MagickMonkey metadata.
 * Probes all standard WebMCP entry points: navigator.modelContextTesting, navigator.modelContext, and document.modelContext.
 * @returns Executable source for `chrome.userScripts.execute`
 */
export function buildListToolsProbeCode(): string {
  // Keep as an IIFE string: runs in the page MAIN world via userScripts.execute.
  // Registry may live on __GLOBAL__ (preset) or globalThis/window — merge all Maps.
  return `(async()=>{
  const REGISTRY_KEY=${JSON.stringify(VWS_WEBMCP_TOOL_REGISTRY_KEY)};
  const PAGE_HINTS_KEY=${JSON.stringify(VWS_WEBMCP_PAGE_TOOL_HINTS_KEY)};
  const out={ok:false,reason:"api_missing",tools:[],registryEntries:[],pageHintEntries:[],details:{}};
  try{
    const isSecure=typeof window!=="undefined"&&window.isSecureContext;
    const origin=typeof window!=="undefined"?window.location.origin:null;
    const testing=typeof navigator!=="undefined"?navigator.modelContextTesting:null;
    const navCtx=typeof navigator!=="undefined"?navigator.modelContext:null;
    const docCtx=typeof document!=="undefined"?document.modelContext:null;
    const hosts=[];
    try{if(globalThis.__GLOBAL__&&typeof globalThis.__GLOBAL__==="object"){hosts.push(globalThis.__GLOBAL__);}}catch(_){}
    hosts.push(globalThis);
    if(typeof window!=="undefined"){hosts.push(window);}
    const registryMap=new Map();
    const pageHintsMap=new Map();
    for(const host of hosts){
      const registry=host[REGISTRY_KEY];
      if(registry&&typeof registry.entries==="function"){
        for(const [name,rec] of registry.entries()){if(!registryMap.has(name)){registryMap.set(name,rec);}}
      }
      const pageHints=host[PAGE_HINTS_KEY];
      if(pageHints&&typeof pageHints.entries==="function"){
        for(const [name,hint] of pageHints.entries()){if(!pageHintsMap.has(name)){pageHintsMap.set(name,hint);}}
      }
    }
    const registryEntries=Array.from(registryMap.entries());
    const pageHintEntries=Array.from(pageHintsMap.entries());
    const hasListTools=typeof testing?.listTools==="function";
    const hasNavGetTools=typeof navCtx?.getTools==="function";
    const hasDocGetTools=typeof docCtx?.getTools==="function";
    const hasGetTools=hasNavGetTools||hasDocGetTools;
    const hasExecuteTool=typeof testing?.executeTool==="function"||typeof navCtx?.executeTool==="function"||typeof docCtx?.executeTool==="function";
    out.details={isSecure,origin,hasTesting:Boolean(testing),hasListTools,hasExecuteTool,hasGetTools};
    if(!isSecure){out.reason="no_secure_context";return out;}
    let tools=[];
    if(hasListTools){tools=await testing.listTools();}
    else if(hasNavGetTools){tools=await navCtx.getTools();}
    else if(hasDocGetTools){tools=await docCtx.getTools();}
    const liveScopes=globalThis.__VWS_LIVE_PAGE_SCOPES__;
    const liveTools=[];
    if(liveScopes&&typeof liveScopes.values==="function"){
      for(const list of liveScopes.values()){if(Array.isArray(list)){for(const t of list){if(t&&typeof t.name==="string"){liveTools.push(t);}}}}
    }
    if(!Array.isArray(tools)){tools=[];}
    const mergedByName=new Map();
    for(const t of tools){if(t&&t.name){mergedByName.set(t.name,t);}}
    for(const t of liveTools){if(t&&t.name&&!mergedByName.has(t.name)){mergedByName.set(t.name,t);}}
    if(!hasListTools&&!hasGetTools&&mergedByName.size===0){out.reason=isSecure?"api_missing":"no_secure_context";return out;}
    tools=Array.from(mergedByName.values());
    const normalizeReadOnly=(tool)=>{
      if(!tool||typeof tool!=="object"){return false;}
      if(tool.annotations&&tool.annotations.readOnlyHint===true){return true;}
      if(tool.annotations&&tool.annotations.readOnly===true){return true;}
      if(tool.readOnlyHint===true){return true;}
      return false;
    };
    out.ok=true;
    out.reason="supported";
    out.tools=Array.isArray(tools)?tools.map((tool)=>({
      name:tool&&tool.name,
      description:tool&&tool.description,
      inputSchema:tool&&tool.inputSchema,
      annotations:{readOnlyHint:normalizeReadOnly(tool)}
    })):[];
    out.registryEntries=registryEntries.map(([name,rec])=>({
      name,
      providerId:rec&&rec.providerId,
      scriptKey:rec&&rec.scriptKey,
      scriptFile:rec&&rec.scriptFile,
      localName:rec&&rec.localName,
      readOnlyHint:rec&&rec.readOnlyHint,
      description:rec&&rec.description
    }));
    out.pageHintEntries=pageHintEntries.map(([name,hint])=>({
      name,
      readOnlyHint:Boolean(hint&&hint.readOnlyHint===true)
    }));
    return out;
  }catch(e){
    out.reason="internal_error";
    out.message=e instanceof Error?e.message:String(e);
    return out;
  }
})();`.replace(/\n\s*/g, '')
}

/**
 * Build MAIN-world JavaScript that executes a WebMCP tool by canonical name.
 * Chrome `modelContextTesting.executeTool` requires args as a JSON **string**
 * (not a plain object); passing an object yields "Failed to parse input arguments".
 * Newer Chrome `document.modelContext.executeTool` / `navigator.modelContext.executeTool`
 * expect a `Tool` object returned by `getTools()`; falls back cleanly to `(name, args)`
 * and `tool.execute(args)` for older runtimes.
 * @param name Canonical tool name
 * @param args Tool arguments
 */
export function buildExecuteToolCode(name: string, args: Record<string, unknown>): string {
  const nameLiteral = JSON.stringify(name)
  const argsLiteral = JSON.stringify(args ?? {})
  return [
    `(async()=>{`,
    `const name=${nameLiteral};const args=${argsLiteral};`,
    `const testing=typeof navigator!=="undefined"?navigator.modelContextTesting:null;`,
    `const navCtx=typeof navigator!=="undefined"?navigator.modelContext:null;`,
    `const docCtx=typeof document!=="undefined"?document.modelContext:null;`,
    `const parse=(r)=>{if(typeof r==="string"){try{return JSON.parse(r);}catch(_){}}return r;};`,
    `const runCtx=async(ctx)=>{`,
    `if(!ctx){return null;}`,
    `let found=null;`,
    `if(typeof ctx.getTools==="function"){`,
    `const list=await ctx.getTools();`,
    `if(Array.isArray(list)){found=list.find((t)=>t&&t.name===name)||null;}`,
    `}`,
    `if(typeof ctx.executeTool==="function"){`,
    `if(found){`,
    `try{return{hit:true,result:await ctx.executeTool(found,args)};}`,
    `catch(e){if(!(e instanceof TypeError)){throw e;}}`,
    `}`,
    `try{return{hit:true,result:await ctx.executeTool(name,args)};}`,
    `catch(e){if(!(e instanceof TypeError)||!found||typeof found.execute!=="function"){throw e;}}`,
    `}`,
    `if(found&&typeof found.execute==="function"){return{hit:true,result:await found.execute(args)};}`,
    `return null;`,
    `};`,
    `try{`,
    `const liveScopes=globalThis.__VWS_LIVE_PAGE_SCOPES__;`,
    `if(liveScopes&&typeof liveScopes.values==="function"){`,
    `for(const list of liveScopes.values()){`,
    `if(Array.isArray(list)){`,
    `const live=list.find((t)=>t&&t.name===name&&typeof t.execute==="function");`,
    `if(live){const result=await live.execute(args);return{ok:true,result:parse(result)};}`,
    `}}}`,
    `if(typeof testing?.executeTool==="function"){`,
    `const result=await testing.executeTool(name,JSON.stringify(args));`,
    `return{ok:true,result:parse(result)};`,
    `}`,
    `const navRes=typeof navCtx?.executeTool==="function"||typeof navCtx?.getTools==="function"?await runCtx(navCtx):null;`,
    `if(navRes&&navRes.hit){return{ok:true,result:parse(navRes.result)};}`,
    `const docRes=typeof docCtx?.executeTool==="function"||typeof docCtx?.getTools==="function"?await runCtx(docCtx):null;`,
    `if(docRes&&docRes.hit){return{ok:true,result:parse(docRes.result)};}`,
    `return{ok:false,reason:"api_missing",message:"executeTool unavailable"};`,
    `}catch(e){return{ok:false,reason:"tool_execute_failed",message:e instanceof Error?e.message:String(e)};}`,
    `})();`,
  ].join('')
}
