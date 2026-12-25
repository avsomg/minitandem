// The links families see on the published cards: opens each with a full GET (a HEAD answer is wrong on some servers) and keeps, in
// link-status.json, the ones whose page is gone. The build turns that file into data-links.js, and the app, the plain pages and
// catalogue.json stop offering such a link: the next working source of the card becomes its button, the dead one is named without a link.
//
//   node editorial/link-check.mjs [--id=card] [--dry-run]
//
// It changes no card, no status and no date, and closes nothing: that a page is gone does not mean that the activity is. The facts go
// through the queue as always. A dead answer counts only when a second request a few seconds later says the same; a block, a server
// error or no answer leaves the entry as it was and is listed for a person. An entry goes when the page answers again.
// instead: a page of the same publisher that takes the place of an address; written by hand after reading it, except for the rule below.
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {pageState,DEAD_STATES} from './page-state.mjs';
import {decodeBytes} from './page-text.mjs';
import {STATUS_FILE,emptyStatus,publishedLinks} from './link-status.mjs';

// A Tockify address names one occurrence and dies when it is over; the calendar itself stays. Its ICS feed is for programs, not for families.
export function calendarPage(url){
  const m=/^https:\/\/tockify\.com\/(?:api\/feeds\/ics\/([a-z0-9.]+)$|([a-z0-9.]+)\/detail\/)/i.exec(url);
  return m?`https://tockify.com/${m[1]||m[2]}/agenda`:null;
}
// The next status from the answers of a run. answers: Map url -> [{state,why}, ...] (one, or two when the first was dead).
export function nextStatus(status,answers,today){
  const links={},review=[];
  for(const [url,entry] of Object.entries(status.links))if(!answers.has(url))links[url]=entry;
  for(const [url,seen] of answers){
    const last=seen.at(-1),prior=status.links[url],dead=seen.length>1&&seen.every(answer=>DEAD_STATES.includes(answer.state));
    const instead=prior?.instead||calendarPage(url);
    if(dead)links[url]={state:last.state,why:last.why,since:prior?.since||today,...(instead?{instead}:{})};
    // A page that only says that a part of it is over is a page that is there; the part is for a person to read.
    else if(['ok','partial'].includes(last.state)){if(instead)links[url]={state:'ok',instead};if(last.state==='partial')review.push({url,...last});}
    else{if(prior)links[url]=prior;review.push({url,...last});}
  }
  return {status:{schema:1,checkedOn:today,links:Object.fromEntries(Object.entries(links).sort(([a],[b])=>a.localeCompare(b)))},review};
}
const HEADERS={'user-agent':'Mozilla/5.0 (compatible; MinitandemLinkCheck/1.0)','accept':'text/html,application/pdf;q=0.9,*/*;q=0.8','accept-language':'de-CH,fr-CH;q=0.9,en;q=0.5'};
export async function ask(url,{fetchImpl=fetch,timeoutMs=20000}={}){
  try{
    const response=await fetchImpl(url,{headers:HEADERS,redirect:'follow',signal:AbortSignal.timeout(timeoutMs)}),type=response.headers.get('content-type')||'';
    if(!/html/i.test(type)){await response.body?.cancel?.();return pageState({status:response.status,type});}
    return pageState({status:response.status,type,html:decodeBytes(Buffer.from(await response.arrayBuffer()),type)});
  }catch(error){return pageState({error:error.cause?.code||error.name||'error'});}
}
// One request at a time per host, hosts side by side.
export async function checkLinks(urls,{askImpl=ask,pauseMs=400,againMs=4000,parallel=24,sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))}={}){
  const byHost=new Map(),answers=new Map();
  for(const url of urls){const host=new URL(url).hostname;if(!byHost.has(host))byHost.set(host,[]);byHost.get(host).push(url);}
  const hosts=[...byHost.values()].sort((a,b)=>b.length-a.length);
  await Promise.all(Array.from({length:parallel},async()=>{
    for(let list;(list=hosts.shift());){
      for(const url of list){answers.set(url,[await askImpl(url)]);await sleep(pauseMs);}
      const dead=list.filter(url=>DEAD_STATES.includes(answers.get(url)[0].state));
      if(dead.length)await sleep(againMs);
      for(const url of dead){answers.get(url).push(await askImpl(url));await sleep(pauseMs);}
    }
  }));
  return answers;
}
async function cli(args){
  const {loadCatalog}=await import('./quality.mjs');
  const status=fs.existsSync(STATUS_FILE)?JSON.parse(fs.readFileSync(STATUS_FILE,'utf8')):emptyStatus();
  const only=args.filter(a=>a.startsWith('--id=')).map(a=>a.slice(5)),links=publishedLinks(loadCatalog().ACTIVITIES);
  const urls=[...links].filter(([,ids])=>!only.length||ids.some(id=>only.includes(id))).map(([url])=>url);
  const answers=await checkLinks(urls),today=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Zurich'});
  // Most answers missing: this Mac is offline, and nothing is learned about the pages.
  const silent=[...answers.values()].filter(seen=>seen[0].state==='no-answer').length;
  if(silent*2>urls.length)throw Error(`${silent} of ${urls.length} links gave no answer: check the network; nothing was recorded.`);
  const result=nextStatus(status,answers,today);
  if(only.length)result.status.checkedOn=status.checkedOn;
  if(!args.includes('--dry-run')){const tmp=STATUS_FILE+'.tmp-'+process.pid;fs.writeFileSync(tmp,JSON.stringify(result.status,null,1)+'\n');fs.renameSync(tmp,STATUS_FILE);}
  const dead=Object.entries(result.status.links).filter(([,entry])=>entry.since);
  console.log(JSON.stringify({checked:urls.length,dead:dead.map(([url,entry])=>({url,cards:links.get(url)||[],...entry})),review:result.review.map(row=>({...row,cards:links.get(row.url)}))},null,2));
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))cli(process.argv.slice(2)).catch(error=>{console.error(error.message);process.exitCode=1;});
