// The quick conditions of the list and the numbers in its filter panel, on a phone and on a desktop, in three languages.
import path from 'node:path';
import assert from 'node:assert/strict';
import {loadPlaywright} from './playwright-loader.mjs';
import {engineName,artifactDirectory,serveSite,prepareContext,contextOptions,targets,expectFocus,clippedLabels,panelChip,panelControl,showScreen,openFilters,search} from './scripts/browser-support.mjs';
const engine=engineName(),screenshots=artifactDirectory('list-filters'),fixture=await serveSite(),url=fixture.url;
const quick=key=>`#fchips [data-quick="${key}"]`,remove=key=>`#fchips [data-remove="${key}"]`;
let browser;
try{
  browser=await loadPlaywright()[engine].launch({headless:true});
  for(const target of targets){
    const context=await browser.newContext(contextOptions(target)),errors=await prepareContext(context,url),page=await context.newPage();
    page.setDefaultTimeout(5000);
    await page.goto(url+'#view=catalog');await page.waitForSelector('#list .row');
    const phone=target.name==='phone',open=async()=>{if(phone)await openFilters(page);},close=async()=>{if(phone)await page.locator('#sheetDone').click();};
    const count=async()=>Number(await page.locator('#count b').first().textContent());
    const number=(kind,val)=>page.locator(`.chip[data-kind="${kind}"][data-val="${val}"] .num`).textContent().then(Number);
    const pressed=(kind,val)=>page.locator(`.chip[data-kind="${kind}"][data-val="${val}"]`).getAttribute('aria-pressed');
    const all=await count(),groups=await number('fmt','meet'),label=target.name;
    assert.deepEqual(await page.locator('#fchips [data-quick]').evaluateAll(list=>list.map(el=>el.dataset.quick)),['indoor','fmt:meet','preset:walkin']);
    await page.screenshot({path:path.join(screenshots,label+'-list.png')});
    // By keyboard: on, the chip has the focus and the panel agrees; off, the focus is back on the button.
    await page.locator(quick('fmt:meet')).focus();await page.keyboard.press('Enter');
    await expectFocus(page,remove('fmt:meet'),label+': the chip of the condition takes the focus');
    assert.equal(await page.locator(quick('fmt:meet')).count(),0);assert.equal(await count(),groups,'the number promised the list');
    assert.equal(await pressed('fmt','meet'),'true');
    await page.locator(quick('preset:walkin')).focus();await page.keyboard.press('Space');
    await expectFocus(page,remove('preset'),label+': the second chip');
    const both=await count();assert.ok(both<groups);assert.equal(await pressed('preset','walkin'),'true');assert.equal(await number('fmt','meet'),both);
    assert.equal(await page.locator('#fchips [data-remove]').count(),2,'one chip each');
    // The note says what a meet-up is and how many are left out because nothing is said about booking; its button shows those.
    const left=Number((await page.locator('#meetNote').textContent()).match(/\d+/)[0]);await page.screenshot({path:path.join(screenshots,label+'-meet.png')});
    await page.locator('#meetNote [data-action="meet-ask"]').focus();await page.keyboard.press('Enter');await expectFocus(page,remove('preset'),label+': the chip of the other state');
    assert.equal(await count(),left);assert.equal(await pressed('preset','bookask'),'true');
    await page.locator(remove('preset')).click();await page.locator(quick('preset:walkin')).click();assert.equal(await count(),both);
    await page.locator(remove('fmt:meet')).focus();await page.keyboard.press('Enter');
    await expectFocus(page,quick('fmt:meet'),label+': back on the button');
    // The panel in turn: another format takes the quick group away, another preset takes "no booking".
    await open();await (await panelChip(page,'fmt','self')).click();await (await panelChip(page,'preset','short')).click();await close();
    assert.deepEqual(await page.locator('#fchips [data-quick]').evaluateAll(list=>list.map(el=>el.dataset.quick)),['indoor']);
    // Zeros, then reset.
    await search(page,'zebra platypus');await page.waitForFunction(()=>document.querySelector('#count b')?.textContent==='0');
    assert.equal(await page.locator('.chip[data-kind="cat"] .num').evaluateAll(list=>list.every(el=>el.textContent==='0')),true);
    await page.locator('#resetTop').click();await page.waitForFunction(n=>document.querySelector('#count b')?.textContent===String(n),all);
    assert.equal(await number('fmt','meet'),groups);assert.equal(await page.locator('#fchips [data-remove]').count(),0);assert.equal(await page.locator('#fchips [data-quick]').count(),3);
    // A desktop column keeps every group in view; a phone's sheet opens on a first screen whose buttons set the same filters as the groups,
    // whose links lead to a group and back, Escape too.
    if(!phone){
      assert.equal(await page.locator('#fhome').isVisible(),false);assert.equal(await page.locator('#fBack').isVisible(),false);
      for(const id of ['#g-age','#g-place','#g-fmt','#g-lang','#g-sort'])assert.equal(await page.locator(id).isVisible(),true,label+' '+id);
    }else{
    await open();
    assert.equal(await page.locator('#fhome').isVisible(),true,label+': the filters open on their first screen');
    assert.equal(await page.locator('#panel .group:visible').count(),0,label+': no group before a link is followed');
    await page.locator('#fhome [data-fkind="fmt"][data-fval="meet"]').click();
    assert.equal(await page.locator('#fhome [data-fkind="fmt"][data-fval="meet"]').getAttribute('aria-pressed'),'true');assert.equal(await pressed('fmt','meet'),'true');
    await page.locator('#fhome [data-fkind="preset"][data-fval="walkin"]').focus();await page.keyboard.press('Enter');assert.equal(await pressed('preset','walkin'),'true');
    assert.equal(await count(),both,label+': the same list as the quick buttons');
    assert.match(await page.locator('#sheetDone').textContent(),new RegExp(`\\b${both}\\b`),'the button says how many');
    assert.equal(await page.locator('#sheetDone').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(53, 101, 84)');
    assert.equal(await page.locator('#fsum').evaluate(el=>getComputedStyle(el).backgroundColor),'rgb(223, 245, 232)','the mint summary row');
    assert.equal(await page.locator('#fbar').isVisible(),false,'no second set of filter controls beside the summary');
    await page.locator('#fhome [data-fscreen="things"]').focus();await page.keyboard.press('Enter');
    assert.equal(await page.locator('#fhome').isVisible(),false);assert.equal(await page.locator('#g-fmt').isVisible(),true);assert.equal(await page.locator('#g-age').isVisible(),false);
    await expectFocus(page,'#fBack',label+': the screen starts at its way back');
    await page.keyboard.press('Escape');
    assert.equal(await page.locator('#fhome').isVisible(),true,label+': Escape goes back to the first screen');
    assert.equal(await page.locator('#sheet').evaluate(el=>el.open),true,'and does not close the sheet');
    await expectFocus(page,'#fhome [data-fscreen="things"]',label+': back on the link that was followed');
    await page.keyboard.press('Escape');
    await page.waitForFunction(()=>!document.querySelector('#sheet').open);
    await open();
    await page.locator('#fhome [data-fkind="fmt"][data-fval="meet"]').click();await page.locator('#fhome [data-fkind="preset"][data-fval="walkin"]').click();
    assert.equal(await count(),all);
    // More filters repeats no button of the first screen; a booking or day chosen there stays visible beside its alternatives.
    const chip=(kind,val)=>page.locator(`#panel .chip[data-kind="${kind}"][data-val="${val}"]`);
    await showScreen(page,'extra');
    for(const [kind,val] of [['when','today'],['when','weekend'],['when','week'],['preset','walkin'],['price','free'],['indoor','1']])assert.equal(await chip(kind,val).isVisible(),false,`${label}: ${kind}:${val} is offered once`);
    for(const [kind,val] of [['when','upcoming'],['preset','booked'],['preset','bookask'],['price','visit'],['day','2']])assert.equal(await chip(kind,val).isVisible(),true,`${label}: ${kind}:${val}`);
    await (await panelChip(page,'preset','walkin')).click();await showScreen(page,'extra');
    assert.equal(await chip('preset','walkin').isVisible(),true,label+': the chosen booking keeps its context');
    await chip('preset','walkin').focus();await page.keyboard.press('Enter');
    assert.equal(await chip('preset','walkin').isVisible(),false);
    await expectFocus(page,'#panel .chip[data-kind="preset"][data-val="booked"]',label+': the focus stays in the group');
    assert.equal(await count(),all);
    // The desktop column shows every chip after a resize, the sheet hides the repeats again.
    await close();await page.setViewportSize(targets[1].viewport);
    await page.waitForFunction(()=>document.querySelector('#panel .chip[data-kind="indoor"]').checkVisibility());
    await page.setViewportSize(target.viewport);
    await page.waitForFunction(()=>document.querySelector('#panel .chip[data-kind="indoor"]').hidden);
    }
    // Kinds of places and animals: the panel's number is the list, on the map too; a word that names one offers it beside the mentions.
    const numberOf=async(kind,val)=>{const n=await number(kind,val);await open();await (await panelChip(page,kind,val)).click();if(kind==='kind')await page.screenshot({path:path.join(screenshots,label+'-panel.png')});await close();return n;};
    const rides=await number('animal','ride'),playgrounds=await numberOf('kind','playground');assert.equal(await count(),playgrounds);
    await page.goto(url+'#view=map');await page.waitForFunction(()=>document.body.dataset.view==='map');assert.equal(await count(),playgrounds,'the map has the same activities');
    assert.match(await page.locator('#mapBox .hint').first().textContent(),new RegExp(`\\b${playgrounds}\\b`),'the map says how many of them have a point');
    await page.goto(url+'#view=catalog');await page.waitForFunction(()=>document.body.dataset.view==='catalog');
    assert.equal(await numberOf('animal','ride'),0);assert.equal(await count(),0,'between groups both hold, and the number said so');
    // An empty list: one condition less, by keyboard, and only that one is taken off.
    await page.screenshot({path:path.join(screenshots,label+'-empty.png')});
    assert.deepEqual((await page.locator('#empty [data-remove]').allTextContents()).map(text=>Number(text.match(/\d+$/)[0])).sort((a,b)=>a-b),[playgrounds,rides].sort((a,b)=>a-b));
    await page.locator('#empty [data-remove="animal:ride"]').focus();await page.keyboard.press('Enter');
    assert.equal(await count(),playgrounds);assert.equal(await pressed('kind','playground'),'true');assert.equal(await page.evaluate(()=>document.activeElement!==document.body),true,'the focus is kept');
    await page.locator('#resetTop').click();
    await search(page,'museum');await page.waitForSelector('#themeNote:not([hidden])');const mentions=await count();
    await page.locator('#themeNote [data-action="theme-only"]').focus();await page.keyboard.press('Enter');await expectFocus(page,remove('kind:museum'),label+': the chip of the kind');
    assert.ok(await count()<mentions);assert.equal(await page.locator('#q').inputValue(),'');assert.equal(await page.locator('#themeNote').isHidden(),true);
    await page.locator('#resetTop').click();
    // A topic takes the place of what is chosen in its own group, as its button says; every other condition stays. Twice, on the narrowest phone.
    if(phone)await page.setViewportSize({width:320,height:640});
    await numberOf('animal','contact');await numberOf('fmt','group');
    for(const [query,on,off] of [['Ponyreiten','ride','contact'],['Streichelzoo','contact','ride']]){
      await search(page,query);await page.waitForFunction(()=>document.querySelector('#themeNote [data-action="theme-only"]'));
      const note=await page.locator('#themeNote').textContent(),promised=Number(note.match(/: (\d+)\./)[1]);assert.match(note,/instead of/);
      await page.screenshot({path:path.join(screenshots,`${label}-topic-${on}.png`)});
      await page.locator('#themeNote [data-action="theme-only"]').focus();await page.keyboard.press('Enter');await expectFocus(page,remove('animal:'+on),label+': the chip of the topic');
      assert.equal(await count(),promised,query+': the number of the button is the list');assert.equal(await page.locator('#q').inputValue(),'');
      assert.deepEqual([await pressed('animal',on),await pressed('animal',off),await pressed('fmt','group')],['true','false','true']);
      assert.equal(await page.evaluate(()=>{const box=document.activeElement.getBoundingClientRect();return box.top>=0&&box.bottom<=innerHeight&&box.left>=0&&box.right<=innerWidth;}),true,'the focused chip is in view');
    }
    await page.locator('#resetTop').click();if(phone)await page.setViewportSize(target.viewport);
    // Other views keep their one switch and the numbers of the whole catalogue.
    await search(page,'piscine');await page.waitForFunction(n=>document.querySelector('#count b')?.textContent!==String(n),all);
    await page.goto(url+'#view=week');await page.waitForFunction(()=>document.body.dataset.view==='week');
    assert.deepEqual(await page.locator('#fchips [data-quick]').evaluateAll(list=>list.map(el=>el.dataset.quick)),['indoor']);assert.equal(await number('fmt','meet'),groups);
    await open();assert.equal(await page.locator('#fhome').isVisible(),false,'other views show the groups at once');assert.equal(await page.locator('#g-fmt').isVisible(),true);await close();
    await page.goto(url+'#view=catalog');await page.waitForFunction(()=>document.body.dataset.view==='catalog');await page.locator('#resetTop').click();
    for(const lang of ['de','fr','en'])for(const width of phone?[320,393]:[target.viewport.width]){
      await page.setViewportSize({...target.viewport,width});await page.locator(`#langSeg button[data-lang="${lang}"]`).click();await page.waitForFunction(lang=>document.documentElement.lang===lang,lang);
      // The card texts of a language arrive after its words and draw the row again: wait until the list shows them.
      await page.waitForFunction(lang=>{
        // A name that only this language has. A row with a summary shows the kind of activity instead of the name and says nothing here.
        const plain=text=>(text||'').replace(/\s+/g,' ').trim(),cards=window.MINITANDEM_CARDS||{};
        const name=(id,lang)=>plain(lang==='en'?ACTIVITIES.find(a=>a.id===id).name:cards[lang]?.[id]?.strings.name);
        return [...document.querySelectorAll('#list .row')].some(row=>{
          const id=row.dataset.id,own=name(id,lang);
          return own&&plain(row.querySelector('.r-name span').textContent)===own&&['de','fr','en'].every(other=>other===lang||name(id,other)!==own);
        });
      },lang);
      // The buttons are looked up and measured in one synchronous step: a list found earlier may hold buttons a redraw has replaced, and those measure 0.
      const boxes=await page.evaluate(()=>[...document.querySelectorAll('#fchips [data-quick]')].map(el=>{
        const {width,height,left,right,top}=el.getBoundingClientRect();
        return {key:el.dataset.quick,width,height,left,right,top:Math.round(top),visible:el.checkVisibility({opacityProperty:true,visibilityProperty:true})};
      })),shown=boxes.filter(box=>box.visible);
      // A phone shows the two quick buttons of the List (meet-ups, no booking); "indoors" is one tap away in the filters' first screen.
      assert.equal(boxes.length,3);assert.deepEqual(shown.map(box=>box.key),phone?['fmt:meet','preset:walkin']:['indoor','fmt:meet','preset:walkin'],`${lang} ${width}`);
      assert.ok(shown.every(box=>box.width>0&&box.height>=44&&box.left>=0&&box.right<=width),`${lang} ${width} ${JSON.stringify(boxes)}`);
      assert.ok(new Set(shown.map(box=>box.top)).size<=2,`${lang} ${width}: at most two rows`);
      assert.deepEqual((await clippedLabels(page)).filter(x=>x.includes('chip')||x.startsWith('the page')),[],`${lang} ${width}`);
      await page.screenshot({path:path.join(screenshots,`${label}-${width}-${lang}.png`)});
    }
    // The phone's head, as a visitor uses it: the magnifier, the words kept while the field is closed, one chip per choice, the days and
    // times under a time of day, by keyboard and in three languages.
    if(phone){
      await page.setViewportSize(target.viewport);await page.locator('#langSeg button[data-lang="en"]').click();await page.locator('#resetTop:visible').click({timeout:1000}).catch(()=>{});
      // A visit that starts here has the field closed. The searches above left it open in this one: it is closed as a visitor does.
      const fresh=await context.newPage();await fresh.goto(url+'#view=catalog');await fresh.waitForSelector('#list .row');
      assert.equal(await fresh.locator('#q').isVisible(),false,'a fresh load keeps the field behind the magnifier');
      assert.equal(await fresh.locator('#searchOpen').isVisible(),true);await fresh.close();
      if(await page.locator('#q').isVisible())await page.locator('#searchClose').click();
      assert.equal(await page.locator('#q').isVisible(),false,'the field waits behind the magnifier');
      assert.equal(await page.locator('#fsumText').isVisible(),true,'an empty summary still says what it opens');
      await page.locator('#searchOpen').focus();await page.keyboard.press('Enter');await expectFocus(page,'#q','the magnifier focuses the field');
      await page.keyboard.type('museum');const found=await count();
      await page.keyboard.press('Escape');await expectFocus(page,'#searchOpen','closing returns to the magnifier');
      assert.equal(await page.locator('#q').isVisible(),false);assert.equal(await count(),found,'closing keeps the words');
      assert.match(await page.locator(remove('query')).textContent(),/museum/);
      await page.locator('#searchOpen').click();assert.equal(await page.locator('#q').inputValue(),'museum');assert.equal(await page.locator(remove('query')).count(),0,'said once');
      await page.locator('#searchClose').click();await page.locator(remove('query')).focus();await page.keyboard.press('Enter');
      assert.equal(await count(),all);await expectFocus(page,'#fsumEdit','the focus goes to the way into the filters');

      await openFilters(page);await page.locator('#timeSel').selectOption('from');await page.locator('#fhome [data-fkind="preset"][data-fval="walkin"]').click();await page.locator('#sheetDone').click();
      await expectFocus(page,'#fsumEdit','the sheet returns the focus to the pencil');
      assert.equal(await page.locator('#period').textContent(),'Next 7 days');assert.equal(await page.locator('#fchips [data-remove]').count(),2);
      for(const el of await page.locator('#fchips [data-remove], #fsumIco, #fsumEdit, #searchOpen').all()){const box=await el.boundingBox();assert.ok(box.width>=44&&box.height>=44,'below 44px');}
      // Under a time of day the summary is the only row above the results: both choices on one line, the time first.
      const bare=async where=>{for(const selector of ['#fchips [data-quick]','#resetTop','#nearOpen'])assert.equal(await page.locator(selector+':visible').count(),0,`${where}: ${selector}`);};
      await page.setViewportSize({...target.viewport,width:390});await page.locator('#langSeg button[data-lang="fr"]').click();await page.waitForFunction(()=>document.documentElement.lang==='fr');
      await page.evaluate(()=>window.scrollTo(0,0));await bare('fr 390');
      const line=await page.locator('#fchipList [data-remove]').evaluateAll(list=>list.map(el=>({key:el.dataset.remove,top:Math.round(el.getBoundingClientRect().top),label:el.getAttribute('aria-label')})));
      assert.deepEqual(line.map(x=>x.key),['time','preset']);assert.equal(line[0].top,line[1].top,'one line at 390 px in French');
      assert.ok(line.every(x=>x.label.startsWith('Retirer le filtre')),'each × says what it removes');
      const first=await page.locator('#list .dgroup h2').first().boundingBox();assert.ok(first.y<=290,'the first day starts at '+first.y);
      await page.screenshot({path:path.join(screenshots,label+'-timed-390.png')});
      await page.setViewportSize(target.viewport);await page.locator('#langSeg button[data-lang="en"]').click();await page.waitForFunction(()=>document.documentElement.lang==='en');
      // The slider picture opens the sheet too; "Near me", meet-ups and Reset are in it, and closing returns to the pencil.
      await page.locator('#fsumIco').click();assert.equal(await page.locator('#sheet').evaluate(el=>el.open),true);
      for(const selector of ['#fNear','#fhome [data-fkind="fmt"][data-fval="meet"]','#sheet [data-reset]'])assert.equal(await page.locator(selector).isVisible(),true,selector);
      await page.locator('#fNear').focus();await page.keyboard.press('Enter');await expectFocus(page,'#nearGeo','"Near me" leads to the distance controls');
      await page.keyboard.press('Escape');assert.equal(await page.locator('#fhome').isVisible(),true);
      await page.keyboard.press('Escape');await page.waitForFunction(()=>!document.querySelector('#sheet').open);
      await expectFocus(page,'#fsumEdit','back on the pencil');
      // Dated headings run forward in time, places with a date among them, and the count is that of the rows.
      const timed=await count();while(await page.locator('#more').isVisible())await page.locator('#moreBtn').click();
      assert.equal(await page.locator('#list .row').count(),timed,'headings add no result and take none away');
      const order=await page.evaluate(()=>[...document.querySelectorAll('#list > li')].map(li=>li.classList.contains('dgroup')?'# '+li.textContent:li.querySelector('.row').dataset.id));
      const headings=order.filter(x=>x.startsWith('# ')).map(x=>x.slice(2));
      assert.ok(headings.length>0&&order[0].startsWith('# '),'rows stand under headings');assert.equal(new Set(headings).size,headings.length,'each heading once');
      const days=headings.map(x=>Date.parse(x.replace(/^\D+?(?=\d)/,'')+' 2026'));
      assert.ok(days.every(Number.isFinite),'every heading is a day: '+headings.join(', '));assert.deepEqual(days,[...days].sort((a,b)=>a-b));
      // Cards without a confirmed time stand apart, are reachable and are not counted.
      const unsure=page.locator('#unconfirmed summary');
      if(await unsure.count()){
        const n=Number((await unsure.textContent()).match(/\d+/)[0]);assert.equal(await page.locator('#unconfirmed .row').count(),0);
        await unsure.focus();await page.keyboard.press('Enter');await page.waitForFunction(n=>document.querySelectorAll('#unconfirmed .row').length===n,n);
        assert.equal(await count(),timed);
        const id=await page.locator('#unconfirmed .row').first().getAttribute('data-id');
        await page.locator('#unconfirmed .row').first().click();await page.waitForFunction(()=>document.querySelector('#detail').open);
        await page.locator('#detail [data-close]').click();await expectFocus(page,`#unconfirmed [data-id="${id}"]`,'back to the row it was opened from');
      }
      for(const lang of ['de','fr','en'])for(const width of [320,393]){
        await page.setViewportSize({...target.viewport,width});await page.locator(`#langSeg button[data-lang="${lang}"]`).click();await page.waitForFunction(lang=>document.documentElement.lang===lang,lang);
        await page.evaluate(()=>window.scrollTo(0,0));await bare(`${lang} ${width}`);
        assert.deepEqual((await clippedLabels(page)).filter(x=>/chip|fsum|period|count|dgroup|the page/.test(x)),[],`${lang} ${width}`);
        await page.screenshot({path:path.join(screenshots,`${label}-timed-${width}-${lang}.png`)});
      }
      // Each chip removes its own choice only.
      await page.locator(remove('preset')).click();assert.equal(await page.locator(remove('time')).count(),1);
      await page.locator(remove('time')).click();assert.equal(await count(),all);
      assert.equal(await page.locator('#period').isHidden(),true);assert.equal(await page.locator('#list .dgroup').count(),0);assert.equal(await page.locator('#unconfirmed').isHidden(),true);
      assert.equal(await page.locator('#fchips [data-quick]:visible').count(),2,'the quick choices return with no filter on');
      // With a time on: search, map, place and age, each removed by one tap, and the sheet's Reset.
      await openFilters(page);await page.locator('#timeSel').selectOption('from');await page.locator('#sheetDone').click();
      const evening=await count();
      await search(page,'museum');await page.locator('#searchClose').click();
      await page.locator(remove('query')).click();assert.equal(await count(),evening);
      await page.goto(url+'#view=map');await page.waitForFunction(()=>document.body.dataset.view==='map');assert.equal(await count(),evening,'the map has the same activities');
      await page.goto(url+'#view=catalog');await page.waitForFunction(()=>document.body.dataset.view==='catalog');
      await openFilters(page);await (await panelControl(page,'#place','place')).selectOption('d:sense');await page.locator('#sheetDone').click();
      await page.locator(remove('place')).click();assert.equal(await count(),evening);
      await openFilters(page);await showScreen(page,'age');await page.locator('#sheet .chip[data-age="3"]').click();await page.locator('#sheetDone').click();
      await page.locator(remove('age')).click();assert.equal(await count(),evening);
      await openFilters(page);await page.locator('#sheet [data-reset]').click();await page.locator('#sheetDone').click();
      assert.equal(await count(),all);assert.equal(await page.locator('#fchips [data-remove]').count(),0);await expectFocus(page,'#fsumEdit','back on the pencil after Reset');
    }
    assert.deepEqual(errors,[],label);
    await context.close();console.log(`${engine} ${label}: ${all} cards, meet-ups ${groups}, without booking ${both}`);
  }
}finally{await browser?.close();await fixture.close();}
