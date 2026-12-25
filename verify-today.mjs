// The Today start screen on narrow phones in three languages, on a fixed Thursday (3 December 2026, 09:00 in Fribourg): it opens first, the
// bar of five views fits and stays clear of the content and of keyboard focus, the days and the picks work, and axe finds nothing.
import path from 'node:path';
import assert from 'node:assert/strict';
import {loadPlaywright} from './playwright-loader.mjs';
import {engineName,artifactDirectory,serveSite,prepareContext,expectFocus,clippedLabels} from './scripts/browser-support.mjs';
import {scanPage,assertAccessible} from './scripts/axe-checks.mjs';

const engine=engineName(),directory=artifactDirectory('today'),reports=[];
const fixture=await serveSite(),url=fixture.url;
const sizes=[{width:320,height:640},{width:390,height:844}];
let browser;
try{
  browser=await loadPlaywright()[engine].launch({headless:true});
  for(const lang of ['en','de','fr'])for(const viewport of sizes){
    const name=`${lang}-${viewport.width}`;
    const context=await browser.newContext({viewport,isMobile:true,hasTouch:true,deviceScaleFactor:2,locale:'en-GB',timezoneId:'Europe/Zurich',reducedMotion:'reduce',serviceWorkers:'block'});
    try{
      const errors=await prepareContext(context,url,{date:'2026-12-03T08:00:00Z'}),page=await context.newPage();
      await page.goto(url+'?lang='+lang);
      await page.waitForSelector('#todayBox .pick, #todayBox .t-empty');
      await page.waitForFunction(lang=>document.documentElement.lang===lang,lang);

      // It opens on Today, with the Today view marked in the bar.
      assert.equal(await page.evaluate(()=>document.body.dataset.view),'today',`${name}: the start screen is not Today`);
      assert.equal(await page.locator('#todayBox').isVisible(),true);
      assert.equal(await page.locator('.tab[data-view="today"]').getAttribute('aria-pressed'),'true',`${name}: Today is not the current view`);
      assert(await page.locator('#todayBox .pick').count()>0,`${name}: no picks on a Thursday`);

      // Five views in one row on the bottom edge, each whole, at least 44 px, and no word broken inside itself (a line may end after a hyphen,
      // a slash or a dash, as in 'parents-enfants').
      const bar=await page.evaluate(()=>{
        const nav=document.querySelector('nav.tabs'),box=nav.getBoundingClientRect();
        const brokenWords=el=>{const out=[];const walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
          for(let node;(node=walker.nextNode());){const re=/[^\s/\-–]+/g;for(let m;(m=re.exec(node.data));){const range=document.createRange();range.setStart(node,m.index);range.setEnd(node,m.index+m[0].length);
            const tops=new Set([...range.getClientRects()].filter(r=>r.width>0).map(r=>Math.round(r.top)));if(tops.size>1)out.push(m[0]);}}return out;};
        return {position:getComputedStyle(nav).position,bottom:Math.round(box.bottom),top:box.top,innerHeight,
          tabs:[...nav.querySelectorAll('.tab')].map(tab=>{const r=tab.getBoundingClientRect(),label=tab.querySelector('.tab-label');
            return {view:tab.dataset.view,top:Math.round(r.top),left:r.left,right:r.right,width:r.width,height:r.height,visible:getComputedStyle(tab).visibility!=='hidden',
              cut:label.scrollWidth>label.clientWidth+1||label.scrollHeight>label.clientHeight+1,broken:brokenWords(label),icon:!!tab.querySelector('svg.tab-icon')};}),
          picks:[...document.querySelectorAll('#todayBox .pick, #todayBox .trow')].flatMap(brokenWords)};
      });
      assert.equal(bar.position,'fixed',`${name}: the bar is not fixed`);
      assert.equal(bar.bottom,bar.innerHeight,`${name}: the bar is not on the bottom edge`);
      assert.deepEqual(bar.tabs.map(tab=>tab.view),['today','catalog','map','saved','childcare'],`${name}: views in the wrong order`);
      assert.equal(new Set(bar.tabs.map(tab=>tab.top)).size,1,`${name}: the views wrap`);
      for(const tab of bar.tabs){
        assert(tab.visible&&tab.icon,`${name}: ${tab.view} has no visible icon`);
        assert(tab.width>=44&&tab.height>=44,`${name}: ${tab.view} is below 44 px (${tab.width}x${tab.height})`);
        assert(tab.left>=0&&tab.right<=viewport.width+0.5,`${name}: ${tab.view} is off screen`);
        assert(!tab.cut,`${name}: the label of ${tab.view} is cut off`);
        assert.deepEqual(tab.broken,[],`${name}: a word breaks inside the label of ${tab.view}`);
      }
      assert.deepEqual(bar.picks,[],`${name}: a word breaks inside a pick row`);
      assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,`${name}: horizontal scroll`);
      assert.deepEqual(await clippedLabels(page),[],`${name}: a label is cut off`);

      // The last thing on the page scrolls fully above the bar.
      await page.evaluate(()=>window.scrollTo(0,document.documentElement.scrollHeight));
      const end=await page.evaluate(()=>{const last=[...document.querySelectorAll('footer.foot *')].filter(el=>el.getClientRects().length&&el.textContent.trim()).pop();
        return {last:last.getBoundingClientRect().bottom,bar:document.querySelector('nav.tabs').getBoundingClientRect().top};});
      assert(end.last<=end.bar+0.5,`${name}: the end of the page stays under the bar (${end.last} > ${end.bar})`);
      await page.evaluate(()=>window.scrollTo(0,0));

      if(viewport.width===390){await page.screenshot({path:path.join(directory,`today-${lang}-390.png`),fullPage:true});reports.push(await scanPage(page,name));}

      // Pressing another day changes the heading and the pressed state.
      const heading=await page.locator('#todayTitle').textContent();
      const day=page.locator('#todayBox .t-day[data-pick-day="2026-12-05"]');
      await day.click();
      await page.waitForFunction(text=>document.querySelector('#todayTitle')?.textContent!==text,heading);
      assert.equal(await page.locator('#todayBox .t-day[data-pick-day="2026-12-05"]').getAttribute('aria-pressed'),'true',`${name}: the chosen day is not pressed`);
      assert.equal(await page.locator('#todayBox .t-day[aria-current="date"]').getAttribute('data-pick-day'),'2026-12-03',`${name}: today lost aria-current`);
      await page.locator('#todayBox .t-day[data-pick-day="2026-12-03"]').click();
      await page.waitForFunction(text=>document.querySelector('#todayTitle')?.textContent===text,heading);

      // The strip: a day is a whole 44 px target, the marks of a day are in its name, the note on holidays opens and keeps its state.
      const days=await page.locator('#todayBox .t-day').evaluateAll(list=>list.map(el=>{const r=el.getBoundingClientRect();return {w:r.width,h:r.height,name:el.textContent};}));
      assert.equal(days.length,7);for(const d of days)assert(d.w>=44&&d.h>=44,`${name}: a day is below 44 px (${d.w}x${d.h})`);
      await page.locator('#todayBox .t-day[data-pick-day="2026-12-08"]').click();
      await page.locator('#todayBox .t-notice summary').click();
      assert.equal(await page.locator('#todayBox .t-notice').evaluate(el=>el.open),true,`${name}: the note does not open`);
      assert.deepEqual(await clippedLabels(page),[],`${name}: a label of the open note is cut off`);
      if(viewport.width===390)reports.push(await scanPage(page,name+' holiday'));
      await page.locator('#todayBox .t-day[data-pick-day="2026-12-03"]').click();
      await page.waitForFunction(text=>document.querySelector('#todayTitle')?.textContent===text,heading);

      // A pick opens its card, and closing it brings focus back to the pick.
      const pick=page.locator('#todayBox .pick').first(),id=await pick.getAttribute('data-id');
      await pick.click();
      await page.waitForFunction(()=>document.querySelector('#detail').open);
      await page.keyboard.press('Escape');
      await page.waitForFunction(()=>!document.querySelector('#detail').open);
      await expectFocus(page,`#todayBox .pick[data-id="${id}"]`,`${name}: closing the card does not return focus to its pick`);

      // Tab reaches the bar, and no focused element on the way hides under it.
      await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0);});
      const hidden=[];let reached=false;
      for(let i=0;i<250&&!reached;i++){
        await page.keyboard.press('Tab');
        const focus=await page.evaluate(()=>{const el=document.activeElement;if(!el||el===document.body)return null;const r=el.getBoundingClientRect(),nav=document.querySelector('nav.tabs');
          return {inBar:nav.contains(el),bottom:r.bottom,top:r.top,height:r.height,barTop:nav.getBoundingClientRect().top,what:el.tagName+'.'+el.className+' '+(el.textContent||'').trim().slice(0,30)};});
        if(!focus)continue;
        if(focus.inBar){reached=true;break;}
        if(focus.height&&focus.top>=0&&focus.top<focus.barTop-1&&focus.bottom>focus.barTop+1)hidden.push(focus.what);
        else if(focus.height&&focus.top>=focus.barTop-1)hidden.push(focus.what);
      }
      assert(reached,`${name}: Tab never reaches the bar of views`);
      assert.deepEqual(hidden,[],`${name}: focus goes under the bar`);
      assert.deepEqual(errors,[],`${name}: page errors`);
    }finally{await context.close();}
  }
  assertAccessible(reports);
}finally{await browser?.close();await fixture.close();}
console.log(JSON.stringify({result:'PASS',engine,url,sizes:sizes.map(s=>s.width+'x'+s.height),languages:['en','de','fr'],checks:['opens on Today','five views on one line, 44 px, not cut, no broken words','no horizontal scroll','end of page above the bar','day strip changes the heading','pick opens the card and focus returns','Tab reaches the bar with focus never under it','axe on Today','screenshots at 390 px']},null,2));
