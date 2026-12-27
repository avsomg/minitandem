import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import test from 'node:test';
import {generateLegalPages,LEGAL_URLS,LEGAL_LABELS,legalURL,legalDescription,projectURL,notFoundPage} from './legal-pages.mjs';
import {loadStack} from './test-support.mjs';
import {SITE_ORIGIN,THEME_COLOR} from './site.mjs';
const root=path.dirname(new URL(import.meta.url).pathname);
const read=file=>fs.readFileSync(path.join(root,file),'utf8');

test('six script-free notices have canonical and alternate links, contacts, and translated footers',t=>{
  const output=fs.mkdtempSync(path.join(os.tmpdir(),'minitandem-legal-'));t.after(()=>fs.rmSync(output,{recursive:true,force:true}));
  generateLegalPages(root,output);
  assert.equal(LEGAL_URLS.length,6);
  for(const lang of ['de','fr','en'])for(const kind of ['impressum','datenschutz']){
    const url=legalURL(kind,lang),html=fs.readFileSync(path.join(output,url,'index.html'),'utf8');
    assert.ok(html.includes(`<html lang="${lang}">`));
    assert.ok(html.includes(`<link rel="canonical" href="${SITE_ORIGIN}${url}">`));
    for(const other of ['de','fr','en'])assert.ok(html.includes(`hreflang="${other}" href="${SITE_ORIGIN}${legalURL(kind,other)}"`));
    assert.ok(html.includes(`hreflang="x-default" href="${SITE_ORIGIN}${legalURL(kind,'de')}"`));
    assert.match(html,/<link rel="stylesheet" href="\/styles.css">/);
    assert.doesNotMatch(html,/<script|<style|\sstyle=|\son[a-z]+=|[\u0400-\u04ff]/i);
    assert.ok(html.includes('Alex Shamrai'));assert.ok(html.includes('Hauptstrasse 15, 1716 Plaffeien, '+{de:'Schweiz',fr:'Suisse',en:'Switzerland'}[lang]));
    assert.deepEqual([...new Set(html.match(/[\w.+-]+@[\w.-]+\.[a-z]{2,}/gi))],['hello@minitandem.ch']);
    const footer=html.match(/<footer\b[^>]*>(.*?)<\/footer>/s)[1];
    for(const key of ['impressum','datenschutz'])assert.ok(footer.includes(`href="${legalURL(key,lang)}">${LEGAL_LABELS[lang][key]}</a>`));
    if(kind==='datenschutz')for(const fact of ['wmts.geo.admin.ch','Google Maps','IPv4','IPv6','/24','/48','Infomaniak Network SA','Gmail'])assert.ok(html.includes(fact));
  }
});

test('built app, project pages, directory and every card link to existing legal pages, with sitemap entries',()=>{
  const sitemap=read('.publish/sitemap.xml');
  for(const url of LEGAL_URLS)assert.ok(sitemap.includes(`<loc>${SITE_ORIGIN}${url}</loc>`));
  const pages=['.publish/index.html','.publish/projekt/index.html','.publish/projekt/en/index.html','.publish/places/index.html'];
  for(const folder of fs.readdirSync(path.join(root,'.publish/places'),{withFileTypes:true}).filter(entry=>entry.isDirectory())){
    pages.push(`.publish/places/${folder.name}/index.html`);
    // A place has its German and French page in a folder of its own; a language folder (places/de/) is the directory.
    for(const lang of ['de','fr'])if(fs.existsSync(path.join(root,`.publish/places/${folder.name}/${lang}/index.html`)))pages.push(`.publish/places/${folder.name}/${lang}/index.html`);
  }
  for(const file of pages){
    // The plain pages are in the language of their folder (places/de/, places/<id>/fr/), English otherwise.
    const html=read(file),lang=file.match(/places\/(?:[^/]+\/)?(de|fr)\/index\.html$/)?.[1]||(file.includes('/projekt/index')?'de':file.endsWith('.publish/index.html')?'de':'en');
    const footer=html.match(/<footer\b[^>]*>(.*?)<\/footer>/s)[1];
    for(const kind of ['impressum','datenschutz'])assert.ok(footer.includes(`href="${legalURL(kind,lang)}"`),file+' '+kind);
  }
  assert.match(read('app.js'),/node\.dataset\.legal.*I\.lang\(\)/);
});

test('the home page and every plain page but the case study itself link the case study from the footer, French to the English one, with the dictionaries\' labels',()=>{
  const pages=['.publish/impressum/index.html','.publish/impressum/fr/index.html','.publish/impressum/en/index.html','.publish/datenschutz/index.html','.publish/places/index.html','.publish/places/de/index.html','.publish/places/fr/index.html'];
  for(const folder of fs.readdirSync(path.join(root,'.publish/daycare'),{withFileTypes:true}).filter(entry=>entry.isDirectory()))
    for(const file of [`.publish/daycare/${folder.name}/index.html`,`.publish/daycare/${folder.name}/de/index.html`,`.publish/daycare/${folder.name}/fr/index.html`])if(fs.existsSync(path.join(root,file)))pages.push(file);
  assert.ok(pages.length>10);
  for(const file of pages){
    const html=read(file),lang=html.match(/<html lang="(de|fr|en)">/)[1],footer=html.match(/<footer\b[^>]*>(.*?)<\/footer>/s)[1];
    assert.ok(footer.includes(`href="${projectURL(lang)}"`)&&footer.includes(LEGAL_LABELS[lang].project),file);
    assert.equal(footer.includes('hreflang="en"'),lang!=='de',file);
  }
  for(const file of ['.publish/projekt/index.html','.publish/projekt/en/index.html'])assert.doesNotMatch(read(file).match(/<footer\b[^>]*>(.*?)<\/footer>/s)[1],/projekt/,file);
  assert.deepEqual([projectURL('de'),projectURL('fr'),projectURL('en')],['/projekt/','/projekt/en/','/projekt/en/']);
  for(const lang of ['de','fr','en'])assert.equal(loadStack({lang}).t('foot.project'),LEGAL_LABELS[lang].project,lang);
  // The home page: one link in its footer, pointed to the interface language by app.js.
  assert.match(read('index.html'),/<a class="linkbtn" href="\/projekt\/en\/" hreflang="en" data-project data-i18n="foot.project">/);
  assert.match(read('app.js'),/\[data-project\][\s\S]{0,120}I\.lang\(\) === 'de' \? '\/projekt\/' : '\/projekt\/en\/'/);
});

test('an address that does not exist gets one script-free page in the three languages, not indexed, with absolute links back to the app and the case study',()=>{
  const html=notFoundPage();
  assert.equal(read('.publish/404.html'),html);
  assert.match(html,/<meta name="robots" content="noindex">/);
  assert.doesNotMatch(html,/<script|<style|\sstyle=|\son[a-z]+=|\p{Script=Cyrillic}/iu);
  assert.doesNotMatch(html,/(?:href|src)="(?!\/|https:\/\/|#content")/,'every link is absolute or the skip link: the page is served at any path');
  for(const heading of ['Seite nicht gefunden','Page introuvable','Page not found'])assert.ok(html.includes(heading),heading);
  assert.ok(html.includes('<section lang="fr">')&&html.includes('<section lang="en">'));
  for(const href of ['/','/projekt/','/projekt/en/'])assert.ok(html.includes(`href="${href}"`),href);
});

test('legal footer labels match the dictionaries and French notice typography uses no-break spaces',()=>{
  for(const lang of ['de','fr','en']){
    const {t}=loadStack({lang});
    assert.equal(t('foot.impressum'),LEGAL_LABELS[lang].impressum);assert.equal(t('foot.privacy'),LEGAL_LABELS[lang].datenschutz);
  }
  for(const kind of ['impressum','datenschutz']){
    const text=read(`content/${kind}.fr.md`);
    assert.doesNotMatch(text,/ [;:?!]|« | »/);
  }
});

test('every notice has a description taken from its own text, the preview tags of the case study, and a language switch that marks the page\'s own language',t=>{
  const output=fs.mkdtempSync(path.join(os.tmpdir(),'minitandem-legal-head-'));t.after(()=>fs.rmSync(output,{recursive:true,force:true}));
  generateLegalPages(root,output);
  const descriptions=new Map();
  for(const lang of ['de','fr','en'])for(const kind of ['impressum','datenschutz']){
    const url=legalURL(kind,lang),html=fs.readFileSync(path.join(output,url,'index.html'),'utf8'),where=url;
    const description=html.match(/<meta name="description" content="([^"]+)">/)?.[1];
    assert.ok(description,where+': a meta description');
    assert.equal(html.match(/<meta name="description"/g).length,1,where);
    assert.ok(description.length>=60&&description.length<=170,where+': about one line of a search result, not '+description.length);
    assert.equal(description,legalDescription(read(`content/${kind}.${lang}.md`)).replace(/&/g,'&amp;'),where);
    assert.ok(read(`content/${kind}.${lang}.md`).replace(/\s+/g,' ').includes(description),where+': the description is the notice\'s own sentence, no new wording');
    assert.ok(!descriptions.has(description),where+': a description of its own');descriptions.set(description,url);
    for(const tag of [`<meta name="color-scheme" content="light">`,`<meta name="robots" content="index, follow">`,`<meta property="og:description" content="${description}">`,`<meta property="og:title" content="${LEGAL_LABELS[lang][kind]} · Minitandem">`,
      `<meta property="og:url" content="${SITE_ORIGIN}${url}">`,`<meta name="theme-color" content="${THEME_COLOR}">`])assert.ok(html.includes(tag),where+': '+tag);
    // One switch with every language side by side, in a nav named in the page's language; only the page's own language is current.
    const nav=html.match(/<nav class="langnav" aria-label="([^"]+)">(.*?)<\/nav>/);
    assert.equal(nav[1],LEGAL_LABELS[lang].language,where);
    const links=[...nav[2].matchAll(/<a href="([^"]+)" hreflang="(\w+)" lang="\w+"( aria-current="page")?>/g)];
    assert.deepEqual(links.map(m=>m[2]),['de','fr','en'],where);
    assert.deepEqual(links.filter(m=>m[3]).map(m=>m[2]),[lang],where+': exactly the own language is aria-current');
    for(const m of links)assert.equal(m[1],legalURL(kind,m[2]),where);
  }
  assert.equal(descriptions.size,6);
});

test('the language switch of the notices is a row of words, 44 px high, the current language bold with a bar under it, not told by colour alone',()=>{
  const css=read('styles.css');
  assert.match(css,/\.langnav \{[^}]*display: flex;[^}]*gap: 2px;[^}]*margin-left: auto;/);
  assert.match(css,/\.langnav a \{[^}]*min-height: 44px;/);
  // The same rules draw the app's own switch.
  assert.match(css,/\.top \.seg button\[aria-pressed="true"\], \.langnav a\[aria-current="page"\] \{[^}]*color: var\(--brand\); font-weight: 800;/);
  assert.match(css,/\.top \.seg button\[aria-pressed="true"\]::after, \.langnav a\[aria-current="page"\]::after \{[^}]*height: 4px;[^}]*background: currentColor;/);
  assert.match(css,/\.top \{[^}]*flex-wrap: wrap;/,'the header wraps on every page, so the switch goes on its own line when the logo leaves no room');
  assert.match(css,/\.top \.seg \{ margin-left: auto;/);
});

test('the description of a notice is the first sentences under its second heading, at most about one line of a search result',()=>{
  assert.equal(legalDescription('# T\n\nStand: 1.\n\n## A\n\nOwner.\n\n## B\n\n- list\n\nOne here. Two there. Three. '+'Word '.repeat(40)),'One here. Two there. Three.');
  assert.equal(legalDescription('# T\n\n## A\n\nx\n\n## B\n\nOnly one sentence'),'Only one sentence');
  assert.throws(()=>legalDescription('# T\n\n## A\n\nOwner'),/second heading/);
});
