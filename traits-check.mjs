// Which entries of data-traits.js the published cards no longer bear out. Reads only; nothing depends on its result.
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {fileURLToPath} from 'node:url';
export function traitsReport(root){
  const context={window:{},structuredClone,Intl,Date};
  for(const file of ['data.js','data-reviewed.js','data-practical.js','regions.js','data-geo.js','data-traits.js','planning.js','catalogue.js'])vm.runInNewContext(fs.readFileSync(path.join(root,file),'utf8'),context,{filename:file});
  const {MinitandemCatalogue:K,ACTIVITIES,MINITANDEM_TRAITS}=context.window,byId=new Map(ACTIVITIES.map(a=>[a.id,a])),report={shown:{},silent:[]};
  for(const [trait,entries] of Object.entries(MINITANDEM_TRAITS)){
    report.shown[trait]=0;
    for(const [id,words] of Object.entries(entries)){
      const card=byId.get(id);
      if(card&&!K.isArchive(card)&&K.cardSays(card,words))report.shown[trait]++;
      else report.silent.push({trait,id,why:!card?'no such card':K.isArchive(card)?'the card is in the archive':'the card no longer says it'});
    }
  }
  return report;
}
if(process.argv[1]&&path.resolve(process.argv[1])===fileURLToPath(import.meta.url))console.log(JSON.stringify(traitsReport(path.dirname(fileURLToPath(import.meta.url))),null,2));
