// Mobile flow on an iPhone 15 (393 x 852) in the selected engine: the release check "mobile-flow".
// It drives the real interface: the list and its bounded batches, the filter sheet, the way back to the filters, the card page,
// saved records and their merge between tabs, downloads, the map, the three languages, and the layout from 320 px to desktop.
import path from 'node:path';
import fs from 'node:fs';
import assert from 'node:assert/strict';
import {loadPlaywright} from './playwright-loader.mjs';
import {engineName,artifactDirectory,serveSite,prepareContext,contextOptions,targets,expectFocus,showScreen,panelControl,openFilters,search} from './scripts/browser-support.mjs';
const engine=engineName(),playwright=loadPlaywright();
const screenshots=artifactDirectory('mobile');
const fixture=await serveSite(),url=fixture.url;
const FAMILY='minitandem-family-v1';
let browser;
try{
  browser=await playwright[engine].launch({headless:true});
  const context=await browser.newContext(contextOptions(targets[0]));
  const errors=await prepareContext(context,url);
  const page=await context.newPage();
  page.setDefaultTimeout(5000);
  // Today is the start screen (verify-today.mjs); these checks are about the list, so they open it by its address.
  await page.goto(url+'#view=catalog');
  await page.waitForSelector('#list .row');
  const noOverflow=async()=>assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false,'horizontal overflow');
  const rows=()=>page.locator('#list .row').count();
  // A card with short fields keeps its dates in a closed block: the visitor taps its heading.
  const openDates=async()=>{const box=page.locator('#detail details.more:not(.how)').filter({has:page.locator('[data-ics],[data-plan]')});if(await box.count()&&!await box.first().evaluate(el=>el.open))await box.first().locator('summary').click();};
  const catalogTotal=await page.evaluate(()=>ACTIVITIES.filter(a=>!['closed','excluded'].includes(a.status)).length);

  // First screen: a bounded batch, "show more", and no filter control stays fixed while the list scrolls.
  assert.equal(await rows(),24);
  assert.equal(await page.evaluate(()=>document.documentElement.lang),'en');
  assert.match(await page.locator('#moreBtn').textContent(),new RegExp(`24 of ${catalogTotal}`));
  assert.match(await page.locator('#count').textContent(),new RegExp(`${catalogTotal} activities`));
  const sticky=await page.evaluate(()=>[...document.querySelectorAll('body *')].filter(el=>['fixed','sticky'].includes(getComputedStyle(el).position)&&el.getClientRects().length).map(el=>el.tagName+'#'+el.id+'.'+el.className));
  // The one exception is the bar of views, fixed to the bottom edge; no filter control floats.
  assert.deepEqual(sticky,['NAV#.tabs'],'Only the bar of views may be fixed on a phone');
  assert.equal(await page.locator('nav.tabs').evaluate(el=>Math.round(el.getBoundingClientRect().bottom)===innerHeight),true,'The bar of views sits on the bottom edge');
  await page.screenshot({path:path.join(screenshots,'iphone15-list.png')});
  await page.evaluate(()=>window.scrollTo(0,1400));
  assert.equal(await page.locator('#fsum').evaluate(el=>el.getBoundingClientRect().bottom<0),true,'The filter row scrolls away with the page');
  await page.evaluate(()=>window.scrollTo(0,0));
  assert.equal(await page.locator('#search').count()+await page.locator('#q').count(),1);
  assert.equal(await page.locator('#q').evaluate(el=>getComputedStyle(el).fontSize),'16px');

  // Tap targets of at least 44 px for everything pressed with a thumb on the first screen.
  for(const selector of ['#langSeg button','.tab','#searchOpen','#fsumEdit','#moreBtn']){
    for(const el of await page.locator(selector).all()){
      const box=await el.boundingBox();assert(box.width>=44&&box.height>=44,'Tap target below 44px: '+selector);assert(box.x>=0&&box.x+box.width<=393,'Off screen: '+selector);
    }
  }
  for(const el of (await page.locator('#list .row').all()).slice(0,5))assert((await el.boundingBox()).height>=44,'Row below 44px');

  // The bounded batch and the way back to the filters, also at the end of a long list.
  await page.locator('#moreBtn').click();
  assert.equal(await rows(),48);
  await noOverflow();
  assert.equal(await page.locator('#endnav').isVisible(),true);
  await page.locator('#toFilters').scrollIntoViewIfNeeded();
  assert.equal(await page.locator('#toFilters').evaluate(el=>getComputedStyle(el.closest('#endnav')).position),'static','Back to filters is a plain block, never floating');
  await page.locator('#toFilters').click();
  await expectFocus(page,'#fsumEdit','Back to the filters moves focus to the way into the filters');
  assert.equal(await page.locator('#searchOpen').evaluate(el=>el.getBoundingClientRect().top>=0&&el.getBoundingClientRect().top<400),true,'The search is back in view');

  // Filter sheet: district, then the count and the reset.
  await openFilters(page);
  assert.equal(await page.locator('#sheet').evaluate(el=>el.open),true);
  // The List's sheet opens on its first screen; its controls and those of every screen behind it are large enough to tap.
  const tappable=async where=>{
    for(const el of await page.locator('#sheet .chip,#sheet #sheetDone,#sheet #sheetClose,#sheet .switch,#sheet .fday,#sheet .fpref,#sheet .fgo,#sheet #fBack').all()){
      if(!await el.isVisible())continue;
      const box=await el.boundingBox();assert(box.height>=44,'Sheet control below 44px '+where);
    }
  };
  assert.equal(await page.locator('#fhome').isVisible(),true,'The filters open on their first screen');
  await tappable('on the first screen');
  // The time of day stands on this first screen: a select and, for a start time of one's own, a clock field.
  const time=page.locator('#fhome #timeSel'),timeFrom=page.locator('#fhome #timeFrom');
  const reachable=async(control,what)=>{
    assert.equal(await control.isVisible(),true,what+' is not visible on the first screen');
    await control.click({trial:true});
    assert((await control.boundingBox()).height>=44,what+' below 44px');
  };
  const neutral=async when=>{
    assert.equal(await time.inputValue(),'','A time is still chosen '+when);
    assert.equal(await timeFrom.inputValue(),'','A start time is left over '+when);
    assert.equal(await timeFrom.isVisible(),false,'The clock field still shows '+when);
    assert.equal(await page.locator('#fcount').textContent(),'','A filter is still counted '+when);
  };
  await reachable(time,'The time select');
  await neutral('at the start');
  await time.selectOption('from');
  await reachable(timeFrom,'The start time');
  assert.equal(await timeFrom.inputValue(),'15:00');
  await timeFrom.fill('16:15');
  assert.match(await page.locator('#fcount').textContent(),/1 filter active/);
  // A cleared clock field gets the time in use back when it loses focus.
  await timeFrom.fill('');
  // Focus moves to the adjacent time select instead of calling blur(): in Chromium with iPhone emulation,
  // timeFrom.blur() was traced to leave the field as the active element, with no blur or focusout fired.
  await time.focus();
  assert.equal(await time.evaluate(el=>el===document.activeElement),true,'The time select did not gain focus');
  assert.equal(await timeFrom.inputValue(),'16:15','The time in use is not shown again after the field was cleared');
  assert.match(await page.locator('#fchips [data-remove="time"]').textContent(),/16:15/);
  assert.match(await page.locator('#fcount').textContent(),/1 filter active/);
  await page.locator('#sheet [data-reset]').first().click();
  await neutral('after the reset');
  // A start time chosen again begins at the default, not at the one removed.
  await time.selectOption('from');
  assert.equal(await timeFrom.inputValue(),'15:00','The removed start time came back');
  await page.locator('#sheet [data-reset]').first().click();
  await neutral('after the second reset');
  for(const screen of ['things','language','extra']){await showScreen(page,screen);await tappable('on '+screen);}
  // The exact age is offered only with 0, 1 or 2 years: it is the one select of its screen that may be out of sight, measured once shown.
  // A select counts on the screen that shows its group.
  // The time select is the one exception: it belongs to the first screen (measured there above) and is put away with it on every other.
  const selects=async()=>page.locator('#sheet select.field').evaluateAll(list=>list.filter(el=>el.id!=='timeSel'&&!el.closest('.group')?.hidden).map(el=>({id:el.id,shown:el.checkVisibility(),height:el.getBoundingClientRect().height})));
  const timeAway=async when=>assert.deepEqual(await page.locator('#timeSel').evaluateAll(list=>list.map(el=>({homeHidden:el.closest('#fhome')?.hidden,shown:el.checkVisibility()}))),[{homeHidden:true,shown:false}],'The time select is not put away with the first screen '+when);
  const measured=async(hidden,when)=>{await timeAway(when);const list=await selects();assert.deepEqual(list.filter(el=>!el.shown).map(el=>el.id),hidden,'Out of sight '+when);assert(list.filter(el=>el.shown).every(el=>el.height>=44),'Select below 44px '+when);};
  const year=n=>page.locator(`#sheet .chip[data-age="${n}"]`);
  await measured([],'on the screen of more filters');
  await showScreen(page,'age');await tappable('on the age');
  await measured(['ageMonths'],'without an age');
  for(const n of [0,1,2]){await year(n).click();await measured([],`at ${n}`);}
  await year(3).click();await measured(['ageMonths'],'at 3');
  await year(2).click();await measured([],'at 2 again');await page.locator('#sheet [data-reset]').first().click();await measured(['ageMonths'],'after the reset');
  await page.screenshot({path:path.join(screenshots,'iphone15-sheet.png')});
  await showScreen(page,'place');await tappable('on the place');await measured([],'on the place screen');
  await page.locator('#place').selectOption('d:gruyere');
  await page.locator('#sheetDone').click();
  assert.equal(await rows(),24,'The district filter uses the same bounded batches');
  assert.match(await page.locator('#fpPlaceV').textContent(),/Gruy/);
  assert.match(await page.locator('#fcount').textContent(),/1 filter active/);
  await page.locator('[data-open="fritime-piccolo-bulle"]').first().waitFor().catch(()=>{});
  assert.match(await page.locator('#fchips [data-remove="place"]').textContent(),/Gruy/,'The district is named in the summary');
  await search(page,'Fritime Piccolo');
  await page.locator('#list .row[data-id="fritime-piccolo-bulle"]').click();
  assert.equal(await page.locator('#detail').evaluate(el=>el.open),true);
  assert.equal(await page.locator('#detail a.go').count(),1,'One primary action: open the organiser\'s page');
  assert.equal(await page.locator('#detail a[href="https://ludothequegruyere.ch/fritime-piccolo/"]').count()>0,true);
  await page.screenshot({path:path.join(screenshots,'iphone15-card.png')});
  await page.locator('#detail [data-close]').click();
  await page.waitForFunction(()=>!document.querySelector('#detail').open);

  // Filters survive a reload; browser back and forward move between the list and the card.
  await page.locator('#q').fill('');
  await page.reload();await page.waitForSelector('#list .row');
  assert.equal(await page.locator('#place').inputValue(),'d:gruyere','District filter must survive reload');
  await search(page,'Hostellerie');
  assert.equal(await page.locator('#list .row[data-id="hostellerie"]').count(),0,'The Sense card is outside the Gruyère filter');
  await openFilters(page);await (await panelControl(page,'#place','place')).selectOption('d:sense');await page.locator('#sheetDone').click();
  await page.locator('#list .row[data-id="hostellerie"]').click();
  assert.equal(await page.locator('#detail').evaluate(el=>el.open),true);
  await page.goBack();
  await page.waitForFunction(()=>!document.querySelector('#detail').open);
  assert.equal(await page.locator('#place').inputValue(),'d:sense','Back must preserve filters');
  await page.goForward();
  await page.waitForFunction(()=>document.querySelector('#detail').open);
  await page.locator('#detail [data-close]').click();
  await page.waitForFunction(()=>!document.querySelector('#detail').open);
  await page.locator('[data-reset]').first().click().catch(()=>{});
  await page.locator('#resetTop').click();
  assert.equal(await page.locator('#place').inputValue(),'');

  // Notes, status, favourites and the calendar entry on a card; a stale second tab must not erase them.
  await search(page,'krabbel');
  await page.locator('#list .row[data-id="krabbel-plaffeien"]').click();
  await page.locator('#personal-status').selectOption('contact');
  await page.locator('#personal-note').fill('Check: ask the organiser a question.');
  await page.locator('#detail-save [data-save]').focus();
  await page.locator('#detail-save [data-save]').press('Enter');
  assert.equal(await page.locator('#detail-save [data-save]').evaluate(el=>el===document.activeElement),true,'Focus stays on the save button');
  assert.equal(await page.locator('#detail-save [data-save]').getAttribute('aria-pressed'),'true');
  const expectedStart=await page.locator('#detail [data-ics]').first().evaluate(button=>{
    const a=ACTIVITIES.find(a=>a.id===button.dataset.ics),event=a.events[Number(button.dataset.event)];
    return event.date.replaceAll('-','')+'T'+event.start.replace(':','')+'00';
  });
  // A card with short fields folds its dates into a closed block; the visitor opens it first.
  await openDates();
  const icsPromise=page.waitForEvent('download');
  await page.locator('#detail [data-ics]').first().click();
  const ics=await icsPromise;const icsText=fs.readFileSync(await ics.path(),'utf8');
  assert.match(icsText,/BEGIN:VTIMEZONE/);assert(icsText.includes('DTSTART;TZID=Europe/Zurich:'+expectedStart));assert.match(icsText,/PRODID:-\/\/Minitandem\/\//);
  assert.doesNotMatch(icsText,/Check: ask the organiser/);
  await page.locator('#detail [data-close]').click();
  await page.waitForFunction(()=>!document.querySelector('#detail').open);
  const stale=await context.newPage();
  await stale.addInitScript(()=>window.addEventListener('storage',event=>event.stopImmediatePropagation(),true));
  await stale.goto(url+'#view=catalog');await stale.waitForSelector('#list .row');
  await page.locator('#list .row[data-id="krabbel-plaffeien"]').click();
  await page.locator('#personal-note').fill('New note from tab A.');
  await search(stale,'hostellerie');
  await stale.locator('#list .row[data-id="hostellerie"]').click();
  await stale.locator('#detail-save [data-save]').click();
  const stored=await stale.evaluate(key=>JSON.parse(localStorage.getItem(key)),FAMILY);
  assert.equal(stored.notes['krabbel-plaffeien'],'New note from tab A.','A stale tab must not erase newer notes');
  assert(stored.favorites.includes('hostellerie')&&stored.favorites.includes('krabbel-plaffeien'));
  await stale.close();
  await page.locator('#detail [data-close]').click();
  await page.waitForFunction(()=>!document.querySelector('#detail').open);
  await search(page,'');
  await page.locator('.tab[data-view="saved"]').click();
  assert.equal(await rows(),2);
  assert.match(await page.locator('.tab[data-view="saved"]').textContent(),/2/);
  await page.screenshot({path:path.join(screenshots,'iphone15-saved.png')});
  await page.locator('.tab[data-view="catalog"]').click();

  // Visit planning from a card, and the plan in the saved view.
  await search(page,'krabbel');
  await page.locator('#list .row[data-id="krabbel-plaffeien"]').click();
  await openDates();
  await page.locator('#detail [data-plan]').first().click();
  assert.equal(await page.locator('#utility').evaluate(el=>el.open),true);
  await page.locator('#visit-date').fill('2027-01-20');await page.locator('#visit-time').fill('09:30');
  await page.locator('#visit-form button[type="submit"]').click();
  await page.waitForFunction(()=>!document.querySelector('#utility').open);
  assert.match(await page.locator('#detail .visit-plans').textContent(),/20 Jan 2027/);
  await page.locator('#detail [data-close]').click();
  await page.waitForFunction(()=>!document.querySelector('#detail').open);
  assert.equal(JSON.parse(await page.evaluate(key=>localStorage.getItem(key),FAMILY)).visits&&Object.keys(JSON.parse(await page.evaluate(key=>localStorage.getItem(key),FAMILY)).visits).length,1);
  await search(page,'');

  // Age: set from the filter sheet; cards for older ages and unknown ages.
  await openFilters(page);
  await (await panelControl(page,'#age','age')).fill('8');
  assert.match(await page.locator('#ageHint').textContent(),/whole number/);
  await page.locator('#age').fill('6');
  await page.locator('#sheetDone').click();
  assert.equal(await page.locator('#fpAgeV').textContent(),'6 years');
  await search(page,'museum');
  assert.equal(await page.locator('#list .row[data-id="museum"]').count(),1,'The museum age is a recommendation, not a limit');
  await search(page,'Snowli');
  assert.equal(await page.locator('#list .row[data-id="snowli"]').count(),0,'An over-age child does not grow into Snowli');
  await search(page,'ElKi Plaffeien');
  assert.equal(await page.locator('#list .row[data-id="elki-plaffeien"]').count(),1,'An uncertain upper bound stays visible while unknown ages are included');
  await openFilters(page);await (await panelControl(page,'#unk','age')).click();await page.locator('#sheetDone').click();
  assert.equal(await page.locator('#list .row[data-id="elki-plaffeien"]').count(),0,'...and leaves when only confirmed ages are wanted');
  assert.equal(await page.locator('#empty').isVisible(),true);
  await page.locator('#empty [data-action="include-unknown"]').click();
  assert.equal(await page.locator('#list .row[data-id="elki-plaffeien"]').count(),1);
  await search(page,'no-matches-xyz');
  assert.equal(await page.locator('#empty').isVisible(),true);
  await page.locator('#empty [data-reset]').click();
  assert.equal(await page.locator('#fpAgeV').textContent(),'Any');
  assert.equal(JSON.parse(await page.evaluate(key=>localStorage.getItem(key),FAMILY)).age,null);

  // Map.
  await page.locator('.tab[data-view="map"]').click();
  await page.waitForSelector('#places-map .place-marker, #places-map .place-cluster',{timeout:15000});
  assert((await page.locator('#places-map .place-marker, #places-map .place-cluster').count())>0);
  await noOverflow();
  await page.locator('.tab[data-view="catalog"]').click();

  // Languages: switch, remember, default from the browser; card texts in the chosen language where a current translation exists.
  // In every language the search placeholder and the two filter pills must be readable in full on the first screen.
  const labelsFit=async label=>{
    // The placeholder is measured on the open field.
    if(!await page.locator('#q').isVisible())await page.locator('#searchOpen').click();
    const result=await page.evaluate(()=>{
      const input=document.querySelector('#q'),style=getComputedStyle(input),context=document.createElement('canvas').getContext('2d');context.font=style.font;
      const placeholder=context.measureText(input.placeholder).width<=input.clientWidth-parseFloat(style.paddingLeft)-parseFloat(style.paddingRight);
      const pills=[...document.querySelectorAll('.fp small,.fp b')].filter(el=>el.scrollWidth>el.clientWidth+1||el.scrollHeight>el.clientHeight+1).map(el=>el.textContent);
      return {placeholder,pills};
    });
    assert.equal(result.placeholder,true,label+': search placeholder is clipped');
    assert.deepEqual(result.pills,[],label+': a filter pill label is clipped');
  };
  await labelsFit('en');
  await page.locator('#langSeg [data-lang="de"]').click();
  await labelsFit('de');
  assert.equal(await page.evaluate(()=>document.documentElement.lang),'de');
  assert.notEqual(await page.locator('#fpAge small').textContent(),'Child’s age');
  // The German card texts arrive from data-de.js; every card is current, so nothing is said about English.
  await page.waitForFunction(()=>window.MINITANDEM_CARDS?.de);
  assert.equal(await page.locator('#contentNote').isVisible(),false,'No card falls back to English, so no note');
  const firstId=await page.locator('#list .row').first().getAttribute('data-id');
  await page.locator('#list .row').first().click();
  assert.notEqual(await page.locator('#detail a.go').textContent(),'Open the organiser’s page');
  const cardName=(await page.locator('#detail .d-name').textContent()).replace(/\u00a0/g,' ');
  assert.equal(cardName,await page.evaluate(id=>window.MINITANDEM_CARDS.de[id].strings.name,firstId),'The card shows its German name');
  assert.equal(await page.locator('#detail .d-english').count(),0);
  await page.locator('#detail [data-close]').click();
  await page.waitForFunction(()=>!document.querySelector('#detail').open);
  // French, with one card whose English changed after it was translated (a different digest): that card alone stays English and is counted.
  await page.evaluate(async id=>{const text=await (await fetch('data-fr.js')).text();const data=JSON.parse(text.slice(text.indexOf('= {')+2,text.lastIndexOf('};')+1));
    data[id].rev='0'.repeat(64);window.MINITANDEM_CARDS={...window.MINITANDEM_CARDS,fr:data};},firstId);
  await page.locator('#langSeg [data-lang="fr"]').click();
  assert.equal(await page.evaluate(()=>document.documentElement.lang),'fr');
  assert.match(await page.locator('#contentNote').textContent(),/^1 activité est affichée ici en anglais/);
  const names=await page.evaluate(()=>[...document.querySelectorAll('#list .row')].slice(0,2).map(row=>({id:row.dataset.id,name:row.querySelector('.r-name').firstChild.textContent.replace(/\u00a0/g,' ')})));
  assert.equal(names[0].id,firstId);
  assert.equal(names[0].name,await page.evaluate(id=>ACTIVITIES.find(a=>a.id===id).name,names[0].id),'The changed card is shown in English');
  assert.equal(names[1].name,await page.evaluate(id=>window.MINITANDEM_CARDS.fr[id].strings.name,names[1].id),'The next card is shown in French');
  await page.locator('#list .row').first().click();
  assert.equal(await page.locator('#detail .d-english').count(),1,'Its card page says it is shown in English');
  await page.locator('#detail [data-close]').click();
  await page.waitForFunction(()=>!document.querySelector('#detail').open);
  await labelsFit('fr');
  await noOverflow();
  await page.reload();await page.waitForSelector('#list .row');
  assert.equal(await page.evaluate(()=>document.documentElement.lang),'fr','The chosen language is remembered');
  assert.equal(await page.evaluate(()=>localStorage.getItem('minitandem-lang-v1')),'fr');
  await page.locator('#langSeg [data-lang="en"]').click();
  for(const [locale,expected] of [['de-CH','de'],['fr-FR','fr'],['ru-RU','en'],['pt-BR','en']]){
    const other=await browser.newContext({viewport:{width:393,height:852},locale});
    const p=await other.newPage();await p.goto(url+'#view=catalog');await p.waitForSelector('#list .row');
    assert.equal(await p.evaluate(()=>document.documentElement.lang),expected,'Default language for '+locale);
    await other.close();
  }

  // Near me: a position that arrives after a town was chosen meanwhile is ignored; the town stays.
  await page.evaluate(()=>{navigator.geolocation.getCurrentPosition=ok=>setTimeout(()=>ok({coords:{latitude:46.8,longitude:7.15,accuracy:1000}}),400);});
  await page.locator('#nearOpen').click();
  await page.locator('#nearGeo').click();
  await page.locator('#nearTown').selectOption('Plaffeien');
  await page.waitForTimeout(700);
  assert.match(await page.locator('#nearText').textContent(),/Plaffeien/,'The town chosen while locating stays');
  await page.locator('#sheetClose').click();
  await page.locator('#nearOff').click();
  assert.equal(await page.locator('#nearNote').isVisible(),false);

  // Backup download, and a storage failure must be reported, not hidden.
  await page.locator('#openData').click();
  const backupPromise=page.waitForEvent('download');await page.locator('[data-action="backup-export"]').click();
  const backup=await backupPromise;
  const backupData=JSON.parse(fs.readFileSync(await backup.path(),'utf8'));
  assert(backupData.favorites.includes('hostellerie'));assert.match(backup.suggestedFilename(),/^minitandem-backup-/);
  await page.locator('#utility [data-close-utility]').first().click();
  await page.evaluate(()=>{Storage.prototype.setItem=function(){throw new DOMException('Quota','QuotaExceededError');};});
  await page.locator('#importFile').setInputFiles({name:'backup.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify({version:1,favorites:['museum'],notes:{museum:'Temporary import'},statuses:{},age:2}))});
  await page.locator('#confirm-import').click();
  assert.match(await page.locator('#toast').textContent(),/kept only until you close or reload this page/);
  await page.reload();
  await page.setViewportSize({width:320,height:740});await noOverflow();
  await page.setViewportSize({width:852,height:393});await noOverflow();
  await page.setViewportSize({width:1440,height:1000});await noOverflow();
  // The five views share one line on a 320, a 360 and a 390 px phone in every language, each still a 44 px target.
  for(const width of [320,360,390]){
    await page.setViewportSize({width,height:800});
    for(const lang of ['en','de','fr']){
      await page.locator(`#langSeg [data-lang="${lang}"]`).click();
      const tabs=await page.locator('.tabs .tab').evaluateAll(list=>list.map(tab=>{const box=tab.getBoundingClientRect();return {top:Math.round(box.top),width:box.width,height:box.height};}));
      assert.equal(new Set(tabs.map(tab=>tab.top)).size,1,`The views wrap at ${width} px in ${lang}`);
      assert(tabs.every(tab=>tab.width>=44&&tab.height>=44),`A view below 44 px at ${width} px in ${lang}`);
    }
  }
  // The Daycare tab: its guides are one line under the introduction that opens them, so the switch of its parts and the search stay on a
  // phone's first screen in every language.
  await page.locator('.tab[data-view="childcare"]').click();await page.waitForSelector('#childcareBox .row');
  for(const width of [360,390]){
    await page.setViewportSize({width,height:844});
    for(const lang of ['en','de','fr']){
      await page.locator(`#langSeg [data-lang="${lang}"]`).click();await page.evaluate(()=>window.scrollTo(0,0));
      const top=await page.evaluate(()=>({line:document.querySelector('#viewGuides summary').getBoundingClientRect().height,links:document.querySelectorAll('#viewGuides a').length,
        open:document.querySelector('#viewGuides details').open,search:document.querySelector('.search').getBoundingClientRect().bottom}));
      assert(top.line>=44&&top.line<=48&&top.links===4&&!top.open,`The guides are not one closed line of four links at ${width} px in ${lang}`);
      assert(top.search<=844,`The guides push the search off the first screen at ${width} px in ${lang}`);
    }
  }
  await page.locator('#langSeg [data-lang="en"]').click();
  assert.deepEqual(errors,[]);
  console.log(JSON.stringify({result:'PASS',engine,target:'iPhone 15, 393x852 @3x',url,checks:['bounded batch and show more','only the bar of views fixed on a phone','44px tap targets','16px inputs','way back to the filters','district filter and reload','browser back and forward','notes, status and favourites','ICS timezone','cross-tab merge','saved view','visit planning','age boundaries and unknown ages','empty state and reset','map','three languages and defaults','backup download','storage failure warning','320px, landscape and desktop overflow','one line of views at 320, 360 and 390 px','the Daycare guides in one line above the search','no JavaScript errors']},null,2));
}finally{if(browser)await browser.close();await fixture.close();}
