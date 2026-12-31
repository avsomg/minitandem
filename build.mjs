import fs from 'node:fs';
import {familySyncEnabled, calendarFeedEnabled, weatherEnabled, adviceEnabled} from './features.mjs';
import path from 'node:path';
import vm from 'node:vm';
import crypto from 'node:crypto';
import {execFileSync} from 'node:child_process';
import { fileURLToPath } from 'node:url';
import {generatePublicPages,site} from './public-pages.mjs';
import {generateCaseStudy} from './case-study.mjs';
import {generateLegalPages,generateNotFoundPage} from './legal-pages.mjs';
import {generateDaycareGuides} from './daycare-guides.mjs';
import {summariesScript} from './editorial/summary-contract.mjs';
import {linksScript} from './editorial/link-status.mjs';
import {SCRIPTS,LAZY_SCRIPTS,STATIC,ASSETS,GENERATED,BUILD_INFO} from './ui-files.mjs';
import {preparePublicOutput} from './public-output.mjs';
import {externalReviewReport,assertPublicationReviewed,readExternalReviewInputs} from './editorial/external-review.mjs';
import {currentPipelineReport,assertEditorialReady} from './editorial/external-pipeline.mjs';

const root = path.dirname(fileURLToPath(import.meta.url));
const output = path.join(root, '.publish');
// The generators are quiet when they succeed; when one fails, its own error output is shown, not only "Command failed".
const generate=(parts,args=[])=>{
  try{return execFileSync(process.execPath,[path.join(root,...parts),...args],{stdio:'pipe',encoding:'utf8'});}
  catch(error){process.stderr.write(error.stderr||'');throw error;}
};
// Without --public the approved-update journal is also checked against the private approval artifacts; a missing one fails.
const publicOnly=process.argv.includes('--public');
const {privateCrossCheck:approvalCrossCheck}=JSON.parse(generate(['editorial','compile-review.mjs'],publicOnly?['--public']:[]));
generate(['maintain.mjs']);
generate(['editorial','compile-geo.mjs']);
const context = { window: {}, structuredClone };
for(const file of ['data.js','data-reviewed.js','data-practical.js','regions.js','data-geo.js']) vm.runInNewContext(fs.readFileSync(path.join(root,file),'utf8'), context);
const records = context.window.ACTIVITIES;
// The short fields of the cards, current ones only (editorial/summary-contract.mjs).
fs.writeFileSync(path.join(root,'data-summaries.js'),summariesScript(JSON.parse(fs.readFileSync(path.join(root,'editorial','approved-summaries.json'),'utf8')),records));
// The links whose page is gone (editorial/link-check.mjs), and what takes their place.
const linkStatus=JSON.parse(fs.readFileSync(path.join(root,'editorial','link-status.json'),'utf8'));
fs.writeFileSync(path.join(root,'data-links.js'),linksScript(linkStatus,records));
if(context.window.STALE_UPDATES?.length)throw Error('Approved updates need reapproval against changed base: '+context.window.STALE_UPDATES.map(s=>s.id).join(', '));
// research.md links a newer course flyer as the pages do (planning.js forParents); the findings' texts stay.
for(const file of ['planning.js','data-links.js']) vm.runInNewContext(fs.readFileSync(path.join(root,file),'utf8'), context);
const today=new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Zurich'});
// The publication gates read private evidence (external review receipts, the visitor check) that is not in the public repository.
// Without it the gates cannot be evaluated. That is allowed only when asked for with --public, and the summary below says so.
const evidenceFiles=['external-review-receipts.json','family-venues-visitor-check-2026-09-27.json'];
const privateEvidence=evidenceFiles.every(file=>fs.existsSync(path.join(root,'editorial',file)));
if(!privateEvidence&&!publicOnly)throw Error('Private editorial evidence is missing ('+evidenceFiles.join(', ')+'), so the publication gates cannot run. Use --public (npm run build) to build the site from the tracked files without them.');
if(privateEvidence){
  const {receipts,legacyRecords,baseline}=readExternalReviewInputs();
  assertPublicationReviewed(externalReviewReport(records,receipts,legacyRecords,baseline,today));
  assertEditorialReady(currentPipelineReport(records,receipts,today));
}
const publicationGates=privateEvidence?'checked':'skipped: no private editorial evidence in this checkout';
const statuses = {active:'Current information available',check:'Needs confirmation',future:'For later; see age and conditions',closed:'Closed',excluded:'Archive / not included'};
const parent = {yes:'Together with an adult',no:'Separate format',unknown:'To be confirmed'};
const latestReview=records.reduce((latest,a)=>a.research?.date>latest?a.research.date:latest,'2026-09-27');
// A finding headed by the name of a card field ("parentDetails") gets the English label of that field, as on the card page (views.js).
const ui={window:{}};
for(const file of ['strings-en.js','views.js'])vm.runInNewContext(fs.readFileSync(path.join(root,file),'utf8'),ui);
const findingHeading=field=>{const key=ui.window.MinitandemViews.fieldLabel(field);return key?ui.window.MINITANDEM_STRINGS.en[key]:field;};
const lines = ['# Minitandem: catalogue with sources', '', `Catalogue updated ${latestReview}. The date of the in-depth check is shown on each card. Free places and future work are not guaranteed. All prices are in CHF; payment units are stated separately. Personal notes are not part of this file.`, ''];
// A gone page (data-links.js) is still named, as the source of what was read there, but not linked. The page that took
// its place is linked apart from it, so that nothing checked on the old one is put down to the new one.
const webAddress=url=>/^https:\/\//i.test(url||'');
const linked=(label,url)=>{
  const links=context.window.MINITANDEM_LINKS,{gone,instead}=links[url]||{};
  if(!gone)return webAddress(url)?`[${label}](${url})`:label;
  return `${label} (unavailable since ${gone})${webAddress(instead)&&!links[instead]?.gone?` [Current page](${instead})`:''}`;
};
for (const a of records) {
  const parents=context.window.MinitandemPlanning.forParents(a,context.window.MINITANDEM_LINKS);
  const cite=(label,url)=>url===parents.supersededFlyer?'':` ${linked(label,url)}`;
  lines.push(`## ${a.name}`, '', `- Status: ${statuses[a.status]}`, `- Place: ${a.town}`, `- District: ${context.window.CATALOG_REGIONS[a.region]}`, `- Checked: ${a.checked}`, `- Address: ${a.address || 'To be confirmed'}${a.addressPrecision==='area'?' (descriptive area, exact entrances not established)':''}`, `- Age: ${a.age}`, `- Adult: ${a.parentDetails || parent[a.parent]}`, `- Language: ${a.languages.join(', ') || 'To be confirmed'}`, `- Schedule: ${a.schedule}`, `- Price: ${a.price}`);
  for (const c of a.contacts) lines.push(`- Contact: ${[c.name,c.phone,c.email].filter(Boolean).join('; ')}`);
  for (const e of a.events) lines.push(`- Date: ${e.date} ${e.start || 'time to be confirmed'}${e.end ? '–'+e.end : ''}${e.title?' · '+e.title:''}${e.address?' · '+e.address:''}`);
  for (const note of a.notes) lines.push(`- ${note}`);
  if(a.research){
    lines.push('',`### Additional check: ${a.research.date}`,'');
    const kinds={official:'Organiser source',visitor:'Visitor experience',historical:'Historical information',inference:'Assessment from a source'};
    for(const f of a.research.findings) lines.push(`- **${findingHeading(f.field)}** (${kinds[f.kind]}): ${f.text}${cite('Source',f.url)}`);
    if(a.research.remaining.length) lines.push('','To confirm before visiting:',...a.research.remaining.map(q=>`- ${q}`),'');
  }
  for (const s of parents.sources.filter(s=>!s.repeated)) lines.push(`- ${linked(s.replaced?'Organiser source':context.window.MinitandemPlanning.technicalSource(s.label)?ui.window.MINITANDEM_STRINGS.en['card.source']:s.label,s.url)}`);
  if(a.practical){
    lines.push('','### Visit conditions','');
    const labels={booking:'Booking',deadline:'Registration deadline',singleVisit:'Single visit',checkPlaces:'Availability',observe:'Observation',trial:'Trial',leave:'Leaving early',commitment:'Course payment',groupSize:'Group size',leader:'Leader',standardGerman:'Hochdeutsch',duration:'Duration',indoor:'Indoors',parking:'Parking',access:'Pushchair access',changing:'Changing table',toilet:'Toilet',feeding:'Feeding',playArea:'Play area',costNote:'Cost calculation'};
    for(const [key,label] of Object.entries(labels)){const f=a.practical[key];if(f)lines.push(`- ${label}: ${f.text}${cite('Source',f.source)}`);}
    for(const warning of a.practical.warnings||[])lines.push(`- Important: ${warning}`);
    if(a.practical.tariff)lines.push(`- Family calculation: ${a.practical.tariff.note}${cite('Tariff',a.practical.tariff.source)}`);
    if(a.practical.photo)lines.push(`- Photo: ${a.practical.photo.caption} ${linked(a.practical.photo.credit,a.practical.photo.source)}`);
    if(a.practical.gallery)lines.push(`- ${linked("Organiser's photographs",a.practical.gallery)}`);
  }
  if(a.geo)lines.push(`- Coordinates of the address (not the entrance): ${a.geo.lat}, ${a.geo.lon}. ${linked('Address register',a.geo.source)}`);
  lines.push('');
}
fs.writeFileSync(path.join(root, 'research.md'), lines.join('\n'));
// The catalogue as published: its layers, the German and French card texts and the Daycare places that the app loads on demand.
const revisionInputs=['data.js','data-reviewed.js','data-practical.js','data-geo.js','regions.js','data-summaries.js','data-links.js',...LAZY_SCRIPTS];
const revision=crypto.createHash('sha256').update(revisionInputs.map(file=>fs.readFileSync(path.join(root,file))).join('\n')).digest('hex').slice(0,16);
const revisionDir=path.join(root,'editorial','catalog-versions',revision);
if(!fs.existsSync(revisionDir)){
  fs.mkdirSync(revisionDir,{recursive:true});
  for(const file of revisionInputs)fs.copyFileSync(path.join(root,file),path.join(revisionDir,file));
  fs.writeFileSync(path.join(revisionDir,'manifest.json'),JSON.stringify({revision,createdAt:new Date().toISOString(),records:records.length,files:revisionInputs},null,2)+'\n');
}
preparePublicOutput(output);
// Only these files may be published; local research, test output and backups stay outside.
// index.html, robots.txt and the manifest are static: they must name the one site origin from site.mjs.
for(const [file,needle] of [['index.html','rel="canonical" href="'+site+'/"'],['index.html','og:url" content="'+site+'/"'],['robots.txt','Sitemap: '+site+'/sitemap.xml']])
  if(!fs.readFileSync(path.join(root,file),'utf8').includes(needle))throw Error(file+' does not name the site origin '+site);
for (const file of [...STATIC,...GENERATED,...new Set(SCRIPTS),...LAZY_SCRIPTS,'.vercelignore']) fs.copyFileSync(path.join(root,file),path.join(output,file));
fs.writeFileSync(path.join(output,'features.js'), 'window.MINITANDEM_FEATURES = Object.freeze(' + JSON.stringify({familySync:familySyncEnabled(),calendarFeed:calendarFeedEnabled(),weather:weatherEnabled(),advice:adviceEnabled()}) + ');\n');
// Which catalogue this build holds, for /healthz and for the deploy script. Deterministic: the revision is a content hash, the date is the latest review.
const published=records.filter(record=>!['closed','excluded'].includes(record.status)).length;
fs.writeFileSync(path.join(output,BUILD_INFO),JSON.stringify({revision,catalogueUpdated:latestReview,records:records.length,published,archived:records.length-published},null,2)+'\n');
// German and French card texts: a card whose English changed after it was translated is shown in English. Reported, never a failure.
const i18n={window:{},structuredClone,TextEncoder};
// The cards as the page has them: with their short fields, which are part of the translated text.
const summarizedContext={window:{ACTIVITIES:structuredClone(records)},structuredClone};
vm.runInNewContext(fs.readFileSync(path.join(root,'data-summaries.js'),'utf8'),summarizedContext);
const summarized=summarizedContext.window.ACTIVITIES;
for(const file of ['catalogue-i18n.js','views.js',...LAZY_SCRIPTS])vm.runInNewContext(fs.readFileSync(path.join(root,file),'utf8'),i18n,{filename:file});
const translations=Object.fromEntries(i18n.window.MinitandemCatalogueI18n.LANGS.map(lang=>{
  const shown=i18n.window.MinitandemCatalogueI18n.overlay(summarized,i18n.window.MINITANDEM_CARDS?.[lang],i18n.window.MinitandemViews.PRACTICAL_ORDER);
  return [lang,{translated:shown.count,stale:shown.stale.length,missing:shown.missing.length,unmapped:shown.unmapped.length,...(shown.stale.length?{staleCards:shown.stale}:{})}];
}));
fs.mkdirSync(path.join(output,'assets'),{recursive:true});
for (const file of ASSETS) fs.copyFileSync(path.join(root,'assets',file),path.join(output,'assets',file));
const publicPages=generatePublicPages(records,context.window.CATALOG_REGIONS,output,new Date().toLocaleDateString('en-CA',{timeZone:'Europe/Zurich'}),{revision,summaries:summarizedContext.window.MINITANDEM_SUMMARIES});
generateCaseStudy(root,output);
generateLegalPages(root,output);
generateNotFoundPage(output);
const daycareGuides=generateDaycareGuides(root,output);
console.log(JSON.stringify({output,revision,records:records.length,publicationGates,approvalCrossCheck,translations,publicPages,daycareGuides,files:fs.readdirSync(output)},null,2));
