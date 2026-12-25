// A cold start on a slow connection: the page is painted before its scripts have arrived. What a visitor presses or types in that time is
// carried out once the app is ready (boot.js), in both engines, on a phone and on a desktop.
import assert from 'node:assert/strict';
import {loadPlaywright} from './playwright-loader.mjs';
import {contextOptions,engineName,prepareContext,serveSite,targets} from './scripts/browser-support.mjs';

const engine=engineName(),fixture=process.env.APP_URL?null:await serveSite(),url=process.env.APP_URL||fixture.url;
const playwright=await loadPlaywright();
let browser;
try{
  browser=await playwright[engine].launch({headless:true});
  await Promise.all(targets.flatMap(target=>[
    ['a view',page=>page.locator('.tab[data-view="catalog"]').click(),async page=>{await page.waitForSelector('#list .row');assert.equal(await page.evaluate(()=>document.body.dataset.view),'catalog');}],
    ['a language',page=>page.locator('#langSeg [data-lang="fr"]').click(),page=>page.waitForFunction(()=>document.documentElement.lang==='fr')],
    ['two views, the last one counts',async page=>{await page.locator('.tab[data-view="catalog"]').click();await page.locator('.tab[data-view="saved"]').click();},page=>page.waitForFunction(()=>document.body.dataset.view==='saved')],
    ['a search',page=>page.locator('.tab[data-view="catalog"]').click().then(()=>page.evaluate(()=>{document.querySelector('#q').value='krabbel';})),page=>page.waitForFunction(()=>{const rows=[...document.querySelectorAll('#list .row')];return rows.length>0&&rows.length<24;})],
    ['nothing',async()=>{},page=>page.waitForFunction(()=>document.body.dataset.view==='today')]
  ].map(async([what,act,check])=>{
    const name=`${engine} ${target.name}: ${what}`,context=await browser.newContext(contextOptions(target)),errors=await prepareContext(context,url);
    let release;const held=new Promise(resolve=>{release=resolve;});
    // The catalogue is held back, as on a slow line; the page, its styles and boot.js are there.
    await context.route('**/data.js',async route=>{await held;await route.fallback();});
    const page=await context.newPage();
    await page.goto(url,{waitUntil:'commit'});
    await page.locator('.tab[data-view="catalog"]').waitFor();
    await page.waitForFunction(()=>[...document.scripts].some(script=>script.src.endsWith('/app.js')));
    await act(page);
    assert.equal(await page.evaluate(()=>Boolean(window.MinitandemViews)),false,`${name}: the app had started already, so this proves nothing`);
    release();
    try{await check(page);}catch(error){throw Error(`${name} was pressed before the app was ready and got lost (${error.message.split('\n')[0]})`);}
    assert.equal(await page.locator('[data-pending]').count(),0,`${name}: still marked as waiting`);
    assert.deepEqual(errors,[],name);
    await context.close();
  })));
  console.log(`${engine}: what is pressed before the app is ready is carried out, phone and desktop.`);
}finally{await browser?.close();await fixture?.close();}
