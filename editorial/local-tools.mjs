// Programs on this Mac that turn a source into text: pdftotext for a PDF, tesseract for a poster image.
// The timer (launchd) and the night run start with a short PATH that leaves Homebrew out, and Homebrew is where both programs live.
// There a PDF failed with "spawn pdftotext ENOENT": on 31 October and 1 November 2026 the monitor filed 16 such sources as not
// answering, and until 4 December the workers could not read them and checked the same cards in a circle (about 2100 model runs in
// the last five nights, no approval). So the program is looked up in its own folders as well, and a run that reads sources refuses
// to start when one is missing.
import fs from 'node:fs';
import path from 'node:path';

export const TOOL_FOLDERS=['/opt/homebrew/bin','/usr/local/bin'];
export const SOURCE_TOOLS=['pdftotext','tesseract'];
const runnable=file=>{try{fs.accessSync(file,fs.constants.X_OK);return fs.statSync(file).isFile();}catch{return false;}};

// The full path of the program, or null. PATH comes first so that a deliberate choice of the caller wins.
export function findTool(name,{env=process.env,folders=TOOL_FOLDERS,isRunnable=runnable}={}){
  for(const folder of [...String(env.PATH||'').split(path.delimiter),...folders]){
    if(!path.isAbsolute(folder))continue;
    const file=path.join(folder,name);if(isRunnable(file))return file;
  }
  return null;
}
// What to hand to execFile: the full path when the program is found, the bare name otherwise (the start then fails as it always did).
export const toolCommand=(name,options)=>findTool(name,options)||name;
export const missingSourceTools=options=>SOURCE_TOOLS.filter(name=>!findTool(name,options));
export function requireSourceTools(options){
  const missing=missingSourceTools(options);
  if(missing.length)throw Object.assign(Error(`This run reads sources and cannot start without ${missing.join(' and ')} (looked in PATH and ${(options?.folders||TOOL_FOLDERS).join(', ')}). Install: brew install poppler tesseract`),{code:'LOCAL_TOOL_MISSING',missing});
}
// A program of this Mac that did not start says nothing about the source it was meant to read.
export const localToolFailure=error=>error?.code==='LOCAL_TOOL_MISSING'||error?.code==='ENOENT'&&/^spawn /.test(String(error?.syscall||''));
