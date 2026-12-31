// The links of the generated research.md (npm pretest builds it), against the current records and link status.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';

const read=file=>fs.readFileSync(new URL(file,import.meta.url),'utf8');
const context={window:{},structuredClone};
for(const file of ['data.js','data-reviewed.js','data-practical.js','regions.js','data-geo.js','planning.js','data-links.js'])vm.runInNewContext(read(file),context);
const {ACTIVITIES:records,MINITANDEM_LINKS:links,MinitandemPlanning:planning}=context.window;
const research=read('research.md');

test('research.md has no link to a gone page and no address that is not https',()=>{
  for(const [url,entry] of Object.entries(links))if(entry.gone)assert.ok(!research.includes(`](${url})`),url);
  for(const [,href] of research.matchAll(/\]\(([^\n]*?)\)(?=\s|$)/g))assert.match(href,/^https:\/\//i);
});

test('each citation keeps its own label: linked while its page is there, dated and apart from the current page when gone',()=>{
  const sections=research.split('\n## ').slice(1);
  assert.equal(sections.length,records.length);
  const citation=(label,url)=>{
    const {gone,instead}=links[url]||{};
    if(!gone)return /^https:\/\//i.test(url||'')?`[${label}](${url})`:label;
    return `${label} (unavailable since ${gone})${instead&&!links[instead]?.gone?` [Current page](${instead})`:''}`;
  };
  const conditions={booking:'Booking',deadline:'Registration deadline',singleVisit:'Single visit',checkPlaces:'Availability',observe:'Observation',trial:'Trial',leave:'Leaving early',commitment:'Course payment',groupSize:'Group size',leader:'Leader',standardGerman:'Hochdeutsch',duration:'Duration',indoor:'Indoors',parking:'Parking',access:'Pushchair access',changing:'Changing table',toilet:'Toilet',feeding:'Feeding',playArea:'Play area',costNote:'Cost calculation'};
  records.forEach((a,i)=>{
    const section=sections[i],parents=planning.forParents(a,links),p=a.practical||{};
    const has=text=>assert.ok(section.includes(text+'\n'),`${a.id}: ${text}`);
    const cited=(before,label,url)=>has(url===parents.supersededFlyer?before:`${before} ${citation(label,url)}`);
    for(const f of a.research?.findings||[])cited(`): ${f.text}`,'Source',f.url);
    for(const s of parents.sources.filter(s=>!s.repeated)){
      // A label naming a card field is a machine key: it reads "Source", with the same link. Listed here, apart from planning.js, so a change there shows.
      const technical=/^Additional check: (?:practical\.[A-Za-z]+|intro|parentDetails|age|schedule|price|address|languages|format|events|notes)$/.test(s.label);
      has(`\n- ${citation(s.replaced?'Organiser source':technical?'Source':s.label,s.url)}`);
      if(technical)assert.ok(!section.includes(s.label),`${a.id}: raw label ${s.label}`);
    }
    for(const [key,label] of Object.entries(conditions))if(p[key])cited(`\n- ${label}: ${p[key].text}`,'Source',p[key].source);
    if(p.tariff)cited(`\n- Family calculation: ${p.tariff.note}`,'Tariff',p.tariff.source);
    if(p.photo)has(`\n- Photo: ${p.photo.caption} ${citation(p.photo.credit,p.photo.source)}`);
    if(p.gallery)has(`\n- ${citation("Organiser's photographs",p.gallery)}`);
    if(a.geo)has(`. ${citation('Address register',a.geo.source)}`);
  });
});
