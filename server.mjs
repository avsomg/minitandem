import http from 'node:http';
import {familySyncEnabled} from './features.mjs';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import {pipeline} from 'node:stream/promises';
import {fileURLToPath} from 'node:url';
import {loadCatalog, qualityReport} from './editorial/quality.mjs';
import {JobQueue} from './editorial/jobs.mjs';
import {operationsReport} from './editorial/operations-report.mjs';
import {SITE_ORIGIN} from './site.mjs';
import {BUILD_INFO} from './ui-files.mjs';
import {FEED_PATH, feedQuery, calendarFeeds, zurichToday} from './calendar-feed.mjs';
import {WEATHER_PATH, WEATHER_DAYS_PATH, WEATHER_HOURS_PATH, weatherCache, weatherPoints} from './weather.mjs';

const root=path.dirname(fileURLToPath(import.meta.url));
const stateDir=process.env.MINITANDEM_STATE_DIR||path.join(root,'server-state');
const dataFile=path.join(stateDir,'families.json');
const correctionDir=process.env.MINITANDEM_CORRECTION_DIR||path.join(root,'editorial/corrections');
const MAX_PENDING_CORRECTIONS=Number(process.env.MINITANDEM_MAX_PENDING_CORRECTIONS||500);
const queueFile=process.env.MINITANDEM_QUEUE_FILE||path.join(root,'editorial/workflow-state/jobs.sqlite');
// Which build is live: build.mjs writes this next to the pages. Read once, because the files of a running container do not change.
// Without it (the site was not built yet) /healthz still answers; revision and date are then null.
const buildInfo=(()=>{try{return JSON.parse(fs.readFileSync(path.join(root,'.publish',BUILD_INFO),'utf8'));}catch{return {};}})();
// The commit the deploy script put on the image (compose.yaml passes MINITANDEM_TAG); absent when the service runs outside a deployment.
const commit=process.env.MINITANDEM_COMMIT||null;
// With MINITANDEM_API_ONLY=1 the service answers /healthz and /api/* only; every public file then comes from Caddy. The deploy preview runs it so, which
// proves that Caddy's own files are complete. compose.yaml does not set it yet (docs/betrieb.md); without it the service serves .publish itself, for local use.
const apiOnly=process.env.MINITANDEM_API_ONLY==='1';
const catalog=loadCatalog();
const allowed=new Map(catalog.ACTIVITIES.map(a=>[a.id,a]));
const published=catalog.ACTIVITIES.filter(record=>!['closed','excluded'].includes(record.status)).length;
// The calendar feed reads the same catalogue; it needs no state and no key, so it answers whether family sync is on or off.
const calendarFeed=calendarFeeds(catalog.ACTIVITIES);
const statuses=new Set(['','discuss','contact','waiting','booked','visited','skip']);
const hash=value=>crypto.createHash('sha256').update(value).digest('hex');
const randomToken=()=>crypto.randomBytes(32).toString('base64url');
// The page's own origin, plus the two local ones of a development machine (npm start). The image sets NODE_ENV=production and gets only the site; more can be named in MINITANDEM_ORIGINS.
const origins=new Set([SITE_ORIGIN,...(process.env.NODE_ENV==='production'?[]:['http://localhost:8787','http://127.0.0.1:8787']),...(process.env.MINITANDEM_ORIGINS||'').split(',').filter(Boolean)]);
// The largest body a route reads is a family profile: one snapshot per saved card (all 321 cards: 167 KiB), notes of up to 10,000 characters,
// up to 200 visits. 512 KiB holds a family that saved every card and wrote a good deal; it does not hold one that fills every text field of all 200 visits.
// A correction is at most 2,000 characters of message and a 500-character link; an editor's review is one word.
const BODY_LIMITS={profile:512*1024,correction:16*1024,review:4*1024};
const MAX_BODY=Math.max(...Object.values(BODY_LIMITS));
// What another origin may ask of the API, for the preflight answer: the family routes with the methods the app uses. Nothing else, and nothing of the editor routes.
const PREFLIGHT_ROUTES=new Map([['/api/v1/family',['GET','PUT']],['/api/v1/corrections',['POST']]]);
const PREFLIGHT_HEADERS=['authorization','content-type'];
const mime={'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.png':'image/png','.json':'application/json','.webmanifest':'application/manifest+json','.txt':'text/plain; charset=utf-8','.xml':'application/xml','.md':'text/markdown; charset=utf-8','.jpg':'image/jpeg','.jpeg':'image/jpeg','.webp':'image/webp','.ico':'image/x-icon'};

function readDb(){
  try{return JSON.parse(fs.readFileSync(dataFile,'utf8'));}
  // A damaged file is the server's problem, not the caller's: it must not look like a bad request (a SyntaxError would be answered with 400).
  catch(error){if(error.code==='ENOENT')return {schema:1,adminHash:null,families:{}};throw Error('State file unreadable: '+dataFile,{cause:error});}
}
function writeAtomic(file,value){
  fs.mkdirSync(path.dirname(file),{recursive:true,mode:0o700});
  const temp=file+'.'+process.pid+'.tmp';
  fs.writeFileSync(temp,JSON.stringify(value,null,2)+'\n',{mode:0o600});
  fs.renameSync(temp,file);
}
function saveDb(db){
  if(fs.existsSync(dataFile)){
    const backup=path.join(stateDir,'backup-'+new Date().toISOString().replace(/[:.]/g,'-')+'-'+crypto.randomBytes(3).toString('hex')+'.json');
    fs.copyFileSync(dataFile,backup);
    const backups=fs.readdirSync(stateDir).filter(name=>name.startsWith('backup-')&&name.endsWith('.json')).sort();
    for(const name of backups.slice(0,-20))fs.unlinkSync(path.join(stateDir,name));
  }
  writeAtomic(dataFile,db);
}
function cleanProfile(raw){
  if(!raw||raw.version!==1||!Array.isArray(raw.favorites)||!raw.notes||typeof raw.notes!=='object'||!raw.statuses||typeof raw.statuses!=='object')throw Error('Invalid family profile');
  const notes=Object.fromEntries(Object.entries(raw.notes).filter(([id,value])=>allowed.has(id)&&typeof value==='string').map(([id,value])=>[id,value.slice(0,10000)]));
  const selected=Object.fromEntries(Object.entries(raw.statuses).filter(([id,value])=>allowed.has(id)&&statuses.has(value)));
  return {version:1,favorites:[...new Set(raw.favorites.filter(id=>typeof id==='string'&&allowed.has(id)))],notes,statuses:selected,
    visits:catalog.MinitandemPlanning.validateVisits(raw.visits,allowed),tracked:catalog.MinitandemPlanning.validateTracked(raw.tracked,allowed),
    age:Number.isFinite(raw.age)&&raw.age>=0&&raw.age<=18?raw.age:null,
    origin:typeof raw.origin==='string'?raw.origin.replace(/[\u0000-\u001f\u007f]/g,'').trim().slice(0,80):''};
}
function json(res,status,value,headers={}){res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store',...headers});res.end(JSON.stringify(value));}
// A body over the limit is answered with 413 and the connection is closed: what the sender still has to say is not read.
const tooLarge=()=>Object.assign(Error('Request too large'),{status:413});
async function body(req,res,limit){
  if(!/^application\/json(?:;|$)/i.test(req.headers['content-type']||''))throw Error('JSON required');
  // A size announced up front is refused before a byte is read. With Expect: 100-continue the sender has not sent the body yet and is told to go ahead only now.
  if(Number(req.headers['content-length'])>limit)throw tooLarge();
  if(/^100-continue$/i.test(req.headers.expect||''))res.writeContinue();
  let size=0,chunks=[];
  // destroyOnReturn:false, so that leaving the loop does not destroy the socket and the 413 can still be sent on it.
  for await(const chunk of req.iterator({destroyOnReturn:false})){size+=chunk.length;if(size>limit)throw tooLarge();chunks.push(chunk);}
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}
// Writes per family key and window. A leaked key must not be able to churn the disk: every accepted PUT copies the state file and rotates its 20 backups.
// The table is keyed by the digest of an authenticated key, so it is as small as the number of families; no address or other visitor data is kept, and a restart empties it.
// Returns 0 when the write may go ahead, otherwise the seconds until the window ends.
export function writeLimiter(limit,windowMs=60_000,now=Date.now){
  const windows=new Map();
  return key=>{
    const time=now();
    for(const [name,window] of windows)if(time-window.start>=windowMs)windows.delete(name);
    const window=windows.get(key)||{start:time,count:0};
    windows.set(key,window);
    return ++window.count<=limit?0:Math.ceil((window.start+windowMs-time)/1000);
  };
}
function auth(req,db,admin=false){
  const token=/^Bearer ([A-Za-z0-9_-]{40,})$/.exec(req.headers.authorization||'')?.[1];
  if(!token)return null;
  const digest=hash(token);
  return admin?(digest===db.adminHash?'admin':null):(db.families[digest]?digest:null);
}
function corrections(){
  if(!fs.existsSync(correctionDir))return [];
  return fs.readdirSync(correctionDir).filter(name=>/^[a-f0-9]{20}\.json$/.test(name)).map(name=>JSON.parse(fs.readFileSync(path.join(correctionDir,name),'utf8'))).sort((a,b)=>b.importedAt.localeCompare(a.importedAt));
}
const FILE_POLICY="default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: https://wmts.geo.admin.ch; connect-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'none'";
// Addresses people guess for the case study, sent to it as Caddy does (docker/site.caddy @caseAlias).
const CASE_ALIASES=new Set(['/project','/project/','/projekt/de','/projekt/de/']);
// An address that is not a public file gets the site's 404 page, as Caddy answers it; without a built page, the short refusal.
async function notFound(req,res){
  let page;
  try{page=await fs.promises.readFile(path.join(root,'.publish','404.html'));}catch{return json(res,404,{error:'Not found'});}
  res.writeHead(404,{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store','Content-Security-Policy':FILE_POLICY});
  res.end(req.method==='HEAD'?undefined:page);
}
async function staticFile(req,res,pathname){
  if(pathname.split('/').some(segment=>segment.startsWith('.')||segment==='..'))return json(res,404,{error:'Not found'});
  if(CASE_ALIASES.has(pathname)){res.writeHead(301,{Location:'/projekt/'});return res.end();}
  // The editor panel: its page, script and style, and the icon library it loads. The library lives in assets/ but is not part of the
  // public build (ui-files.mjs), so it is served at a path of its own, which Caddy refuses with the others.
  const panel={'/admin':['editorial','admin.html'],'/admin.js':['editorial','admin.js'],'/admin.css':['editorial','admin.css'],'/admin-icons.js':['assets','lucide.min.js']}[pathname];
  const editorial=Boolean(panel);
  let file=editorial?path.join(root,...panel):path.join(root,'.publish',pathname==='/'?'index.html':pathname.slice(1));
  const base=editorial?path.join(root,panel[0]):path.join(root,'.publish');
  if(!path.resolve(file).startsWith(path.resolve(base)+path.sep)||!fs.existsSync(file))return editorial?json(res,404,{error:'Not found'}):notFound(req,res);
  // A folder is served by its index.html, as static hosts do (/places/, /places/<id>/). Without the trailing slash the browser
  // is sent to the slashed path first, so the page's relative links resolve; the target is rebuilt from segments, never //host.
  if(!editorial&&fs.statSync(file).isDirectory()){
    if(!pathname.endsWith('/')){res.writeHead(301,{Location:'/'+pathname.split('/').filter(Boolean).join('/')+'/'});return res.end();}
    file=path.join(file,'index.html');
  }
  if(!fs.existsSync(file)||!fs.statSync(file).isFile())return editorial?json(res,404,{error:'Not found'}):notFound(req,res);
  const headers={'Content-Type':mime[path.extname(file)]||'application/octet-stream','Cache-Control':pathname==='/admin'||pathname==='/admin.js'||pathname==='/admin-icons.js'?'no-store':'public, max-age=0, must-revalidate','Content-Security-Policy':FILE_POLICY};
  if(req.method==='HEAD'){res.writeHead(200,headers);return res.end();}
  // The file is opened before the status line goes out: one that vanished or cannot be read is answered as such, not as a broken 200.
  // An error after the first byte can only cut the connection (see fail).
  let handle;
  try{handle=await fs.promises.open(file);}catch(error){if(['ENOENT','ENOTDIR','EISDIR'].includes(error.code))return json(res,404,{error:'Not found'});throw error;}
  res.writeHead(200,headers);
  await pipeline(handle.createReadStream(),res);
}
// A request the caller can fix: malformed JSON, an error from the planning and exchange modules (they carry a code such as
// 'plan.invalidVisit' or 'report.source'), or one of this file's own English messages. Operating-system errors also carry
// a string code (ENOENT, EACCES), so the code must have the dotted module form to count; those stay a 500.
const isClientError=error=>error instanceof SyntaxError||(typeof error?.code==='string'&&/^[a-z]+\.[A-Za-z]+$/.test(error.code))||/^(Invalid|JSON required)/.test(error?.message||'');
// What an error ends in. Before the reply has started it is a status and a short message, never a stack (that goes to the log);
// once bytes are out nothing can be corrected, so the connection is cut. A visitor who closed the page is not worth a log line.
// Log a fixed event and an allowlisted OS code only. Error messages, stacks and request objects can carry IPs or submitted data.
export function serviceError(error){
  const codes=new Set(['EACCES','ENOENT','ENOTDIR','EISDIR','ENOSPC','EIO','ERR_STREAM_PREMATURE_CLOSE']);
  console.error('Service error', codes.has(error?.code)?error.code:'INTERNAL');
}
function fail(res,error){
  if(res.headersSent){if(error?.code!=='ERR_STREAM_PREMATURE_CLOSE')serviceError(error);return res.destroy();}
  // The sender is gone: it closed the page, or was cut off for being too slow (see createServer). There is no one to answer and nothing to log.
  if(res.destroyed)return;
  if(error?.status===413)return json(res,413,{error:error.message},{Connection:'close'});
  if(isClientError(error))return json(res,400,{error:error.message});
  serviceError(error);return json(res,500,{error:'Server error'});
}
// One error boundary around the whole request: parsing the target, the static files and the API all run inside it, so nothing a
// request does can end as an unhandled rejection that stops the process. The last resort cuts the connection and keeps the process.
const guard=handler=>(req,res)=>handler(req,res).catch(error=>{try{fail(res,error);}catch(again){serviceError(again);res.destroy();}});
// A browser asks this only for a request from another origin, and the app is not one (connect-src 'self'): in practice a development page on
// an allowed origin. Answered for the family routes alone, with the methods and headers the app uses, and only while family sync is on.
// No wildcard and no credentials mode; the editor routes never need it, because the panel is served by this service itself.
function preflight(req,res,pathname){
  const origin=req.headers.origin,methods=PREFLIGHT_ROUTES.get(pathname);
  const asked=String(req.headers['access-control-request-headers']||'').split(',').map(name=>name.trim().toLowerCase()).filter(Boolean);
  if(!origin||!familySyncEnabled()||!methods?.includes(req.headers['access-control-request-method'])||!asked.every(name=>PREFLIGHT_HEADERS.includes(name)))
    return json(res,403,{error:'Preflight not allowed'});
  res.writeHead(204,{'Access-Control-Allow-Methods':methods.join(', '),'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Max-Age':'600'});
  res.end();
}
// The limits can be given for tests; the defaults are what runs. A whole request (head and body) must have arrived after 30 s and its head after 10 s,
// where Node allows five minutes and one. Caddy keeps an idle connection to this service for up to two minutes (its default), so Node keeps one a little longer
// than that: the proxy then never sends a request down a connection that Node has just closed. The check runs every second, not every thirty.
// today: the date in Zurich the calendar feed counts from; given by tests.
// weather: the options of the weather cache (weather.mjs weatherCache: fetch, now, log, timeoutMs); tests give a fetch that never leaves the process.
export function createServer({requestTimeout=30_000,headersTimeout=10_000,keepAliveTimeout=125_000,writesPerMinute=30,today=()=>zurichToday(),weather={}}={}){
  const writes=writeLimiter(writesPerMinute);
  const forecast=weatherCache({points:weatherPoints(catalog.ACTIVITIES),...weather});
  const tooMany=(res,wait)=>json(res,429,{error:'Too many writes, try again later',code:'rate.limit'},{'Retry-After':String(wait)});
  const handle=guard(async(req,res)=>{
    res.setHeader('X-Content-Type-Options','nosniff');
    res.setHeader('Referrer-Policy','no-referrer');
    const origin=req.headers.origin;
    if(origin)res.setHeader('Vary','Origin');
    if(origin&&!origins.has(origin))return json(res,403,{error:'Origin not allowed'});
    if(origin)res.setHeader('Access-Control-Allow-Origin',origin);
    // A body announced as larger than any route reads is refused before anything else, whatever the route.
    if(Number(req.headers['content-length'])>MAX_BODY)return fail(res,tooLarge());
    // A target that is not a URL ('//[') is the caller's mistake: 400, and the process goes on.
    let pathname,params;
    try{({pathname,searchParams:params}=new URL(req.url,'http://localhost'));}catch{return json(res,400,{error:'Malformed request target'});}
    if(req.method==='OPTIONS')return preflight(req,res,pathname);
    // For container health checks and uptime monitors: answers from memory, reads no state and needs no key.
    // It also says which build is live (revision of the catalogue files, date of the latest review, deployed commit); nothing in it is secret.
    if(pathname==='/healthz'&&['GET','HEAD'].includes(req.method)){
      res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'});
      return res.end(req.method==='HEAD'?undefined:JSON.stringify({status:'ok',records:allowed.size,published,archived:allowed.size-published,revision:buildInfo.revision??null,catalogueUpdated:buildInfo.catalogueUpdated??null,...(commit&&{commit})}));
    }
    if(apiOnly&&pathname!=='/healthz'&&!pathname.startsWith('/api/'))return json(res,404,{error:'Not found'});
    if(!pathname.startsWith('/api/'))return ['GET','HEAD'].includes(req.method)?staticFile(req,res,pathname):json(res,405,{error:'Method not allowed'});
    // The calendar a visitor subscribes to (calendar-feed.mjs): the saved card ids are in the address, nothing is stored or read from the state.
    // Before the family-sync gate, because it works without it. Calendar applications fetch it every few hours; an hour of caching is enough.
    if(pathname===FEED_PATH){
      if(!['GET','HEAD'].includes(req.method))return json(res,405,{error:'Method not allowed'},{Allow:'GET, HEAD'});
      let query;
      try{query=feedQuery(params);}catch(error){return json(res,400,{error:error.message});}
      const text=calendarFeed({...query,today:today()});
      res.writeHead(200,{'Content-Type':'text/calendar; charset=utf-8','Cache-Control':'public, max-age=3600','Content-Length':Buffer.byteLength(text)});
      return res.end(req.method==='HEAD'?undefined:text);
    }
    // The forecast for the public points of the catalogue (weather.mjs), from the copy in memory: a line per day, the next hours, and the first
    // version of the answer for pages loaded before these two. Like the calendar it needs no state and no key. The query is ignored and nothing
    // of the request reaches Open-Meteo: the upstream requests are the same for everyone and start at most once an hour.
    const weatherAnswer={[WEATHER_PATH]:'first',[WEATHER_DAYS_PATH]:'days',[WEATHER_HOURS_PATH]:'hours'}[pathname];
    if(weatherAnswer){
      if(!['GET','HEAD'].includes(req.method))return json(res,405,{error:'Method not allowed'},{Allow:'GET, HEAD'});
      const text=await forecast[weatherAnswer]();
      if(!text)return json(res,503,{error:'Weather is not available',code:'weather.unavailable'});
      res.writeHead(200,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'public, max-age='+(weatherAnswer==='first'?1800:600),'Content-Length':Buffer.byteLength(text)});
      return res.end(req.method==='HEAD'?undefined:text);
    }
    if(!familySyncEnabled() && (pathname==='/api/v1/family'||pathname.startsWith('/api/v1/family/')||pathname==='/api/v1/corrections'))
      return json(res,503,{error:'Family sync is disabled',code:'sync.disabled'});
    try{
      // Inside the try: a damaged state file must end in a 500 for this request, not in an unhandled rejection that stops the process.
      const db=readDb();
      if(pathname==='/api/v1/family'){
        const key=auth(req,db);if(!key)return json(res,401,{error:'Invalid family key'});
        const family=db.families[key];
        if(req.method==='GET')return json(res,200,{revision:family.revision,profile:family.profile});
        if(req.method!=='PUT')return json(res,405,{error:'Method not allowed'});
        const wait=writes(key);if(wait)return tooMany(res,wait);
        const submitted=await body(req,res,BODY_LIMITS.profile);
        const fresh=readDb(),currentKey=auth(req,fresh);
        if(!currentKey)return json(res,401,{error:'Invalid family key'});
        const current=fresh.families[currentKey];
        if(!Number.isInteger(submitted.revision)||submitted.revision!==current.revision)return json(res,409,{error:'Revision changed',revision:current.revision,profile:current.profile});
        const profile=cleanProfile(submitted.profile);
        current.profile=profile;current.revision++;current.updatedAt=new Date().toISOString();saveDb(fresh);
        return json(res,200,{revision:current.revision,profile});
      }
      if(pathname==='/api/v1/corrections'&&req.method==='POST'){
        const key=auth(req,db);if(!key)return json(res,401,{error:'Invalid family key'});
        const wait=writes(key);if(wait)return tooMany(res,wait);
        const report=catalog.MinitandemExchange.report(await body(req,res,BODY_LIMITS.correction),allowed);
        const id=hash(JSON.stringify(report)).slice(0,20),file=path.join(correctionDir,id+'.json');
        if(fs.existsSync(file))return json(res,200,{id,duplicate:true,status:'pending-review'});
        // Keys go only to families the owner knows, but a leaked key must not be able to fill the disk.
        if(corrections().filter(item=>item.status==='pending-review').length>=MAX_PENDING_CORRECTIONS)return json(res,429,{error:'Too many corrections are waiting for review'});
        writeAtomic(file,{id,status:'pending-review',assignedTo:null,importedAt:new Date().toISOString(),report});
        return json(res,201,{id,duplicate:false,status:'pending-review'});
      }
      if(pathname==='/api/v1/admin/queue'&&req.method==='GET'){
        if(!auth(req,db,true))return json(res,401,{error:'Invalid editor key'});
        const sources=JSON.parse(fs.readFileSync(path.join(root,'editorial/source-watch.json'),'utf8')).sources;
        const monitorFile=path.join(root,'editorial/monitor-state.json');
        const monitor=fs.existsSync(monitorFile)?JSON.parse(fs.readFileSync(monitorFile,'utf8')):null;
        const date=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Zurich'});
        const quality=qualityReport(loadCatalog().ACTIVITIES,sources,date,monitor);
        return json(res,200,{quality:{records:quality.records,stale:quality.stale,withoutMonitor:quality.withoutMonitor,sourceAffected:quality.sourceAffected,queue:quality.queue.slice(0,50)},corrections:corrections()});
      }
      if(pathname==='/api/v1/admin/operations'&&req.method==='GET'){
        if(!auth(req,db,true))return json(res,401,{error:'Invalid editor key'});
        if(!fs.existsSync(queueFile))return json(res,503,{error:'Editorial queue is not initialized'});
        const queue=new JobQueue(queueFile,{readOnly:true});
        try{return json(res,200,operationsReport(queue));}finally{queue.close();}
      }
      if(pathname.startsWith('/api/v1/admin/corrections/')&&req.method==='POST'){
        if(!auth(req,db,true))return json(res,401,{error:'Invalid editor key'});
        const id=pathname.split('/').at(-1);
        if(!/^[a-f0-9]{20}$/.test(id))return json(res,404,{error:'Not found'});
        const file=path.join(correctionDir,id+'.json');
        if(!fs.existsSync(file))return json(res,404,{error:'Not found'});
        const update=await body(req,res,BODY_LIMITS.review);
        if(!['pending-review','ready-to-apply','rejected'].includes(update.status))return json(res,400,{error:'Invalid status'});
        const current=JSON.parse(fs.readFileSync(file,'utf8'));
        writeAtomic(file,{...current,status:update.status,reviewedAt:new Date().toISOString()});
        return json(res,200,{id,status:update.status,catalogChanged:false});
      }
      return json(res,404,{error:'Not found'});
    }catch(error){
      return fail(res,error);
    }
  });
  const server=http.createServer({requestTimeout,headersTimeout,keepAliveTimeout,connectionsCheckingInterval:1000},handle);
  // A sender that asks "may I send the body?" is answered by the route that wants it (see body), not before the route is known.
  server.on('checkContinue',handle);
  return server;
}

if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  const command=process.argv[2]||'start';
  if(command==='new-family'||command==='new-admin'){
    if(command==='new-family'&&!familySyncEnabled()){console.error('Family sync is disabled');process.exit(1);}
    const db=readDb(),token=randomToken();
    if(command==='new-admin')db.adminHash=hash(token);
    else db.families[hash(token)]={revision:0,profile:null,updatedAt:null};
    saveDb(db);console.log(token);
  }else if(command==='start'){
    const host=process.env.MINITANDEM_HOST||'127.0.0.1',port=Number(process.env.MINITANDEM_PORT||8787);
    createServer().listen(port,host,()=>console.log(`Minitandem Mac service: http://${host}:${port}`));
  }else throw Error('Use start, new-family or new-admin');
}
