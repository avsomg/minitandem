import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {SITE_ORIGIN,LOGO,THEME_COLOR} from './site.mjs';
import {SCRIPTS,LAZY_SCRIPTS,STATIC,ASSETS,LAZY_ASSETS,GENERATED,BUILD_INFO,MACHINE_READABLE} from './ui-files.mjs';
import {root} from './test-support.mjs';

const read=file=>fs.readFileSync(path.join(root,file),'utf8');

test('the site origin is one constant and the static files agree with it',()=>{
  assert.equal(SITE_ORIGIN,'https://minitandem.ch');
  const index=read('index.html');
  assert.ok(index.includes(`<link rel="canonical" href="${SITE_ORIGIN}/">`));
  assert.ok(index.includes(`<meta property="og:url" content="${SITE_ORIGIN}/">`));
  assert.ok(read('robots.txt').includes(`Sitemap: ${SITE_ORIGIN}/sitemap.xml`));
  // No other site origin is named in the static files.
  for(const file of ['index.html','robots.txt','manifest.webmanifest','vercel.json'])
    for(const [origin] of read(file).matchAll(/https?:\/\/[a-z0-9.-]+/gi))
      assert.ok([SITE_ORIGIN,'https://wmts.geo.admin.ch','https://openapi.vercel.sh','https://www.w3.org'].includes(origin)||/^https?:\/\/(?:localhost|127\.0\.0\.1)/.test(origin),file+' names '+origin);
  for(const file of ['server.mjs','public-pages.mjs','build.mjs'])assert.ok(!read(file).includes('https://minitandem.ch'),file+' must import the constant instead of repeating it');
});
test('the page is English by default, light only, and named Minitandem',()=>{
  const index=read('index.html');
  assert.match(index,/<html lang="en">/);
  assert.match(index,/<meta name="color-scheme" content="light">/);
  assert.match(index,/<title>Minitandem/);
  const manifest=JSON.parse(read('manifest.webmanifest'));
  assert.equal(manifest.short_name,'Minitandem');assert.match(manifest.name,/^Minitandem/);assert.equal(manifest.lang,'en');
  assert.equal(manifest.theme_color,THEME_COLOR);assert.ok(index.includes(`<meta name="theme-color" content="${THEME_COLOR}">`));
  assert.ok(!/prefers-color-scheme\s*:\s*dark/.test(read('styles.css')),'light theme only');
});
test('one logo everywhere: the app carries the markup of the plain pages, the favicon the same birds, all as plain shapes; the header is its mint',()=>{
  const index=read('index.html'),icon=read('assets/favicon.svg'),css=read('styles.css');
  assert.ok(index.includes(`aria-label="Minitandem, start page">${LOGO}</a>`));
  for(const art of [LOGO,icon])assert.ok(!/<(?:script|image|text|foreignObject)|href|url\(|style=| on\w+=/i.test(art),'shapes only');
  const birds=[...LOGO.matchAll(/<path fill="#[^"]+" d="[^"]+"\/>/g)].map(m=>m[0]);
  assert.ok(birds.length>=3);for(const shape of birds)assert.ok(icon.includes(shape));
  assert.ok(css.includes(`--mint: ${THEME_COLOR};`));
});
test('the colours of the interface keep 4.5:1 for words on every ground they stand on',()=>{
  const css=read('styles.css'),value=name=>css.match(new RegExp(`--${name}: (#[0-9a-f]{3,6});`))[1].replace(/^#(\w)(\w)(\w)$/,'#$1$1$2$2$3$3');
  const lum=hex=>{const c=hex.match(/\w\w/g).map(x=>parseInt(x,16)/255).map(v=>v<=0.03928?v/12.92:((v+0.055)/1.055)**2.4);return 0.2126*c[0]+0.7152*c[1]+0.0722*c[2];};
  const ratio=(a,b)=>{const [x,y]=[lum(a),lum(b)].sort((p,q)=>q-p);return (x+0.05)/(y+0.05);};
  for(const [ink,grounds] of [['brand',['bg','mint','surface','raised']],['inv',['brand']],['t',['bg','mint','surface','raised']],['d',['bg','mint','surface','raised']],['chip',['raised']],['cream-ink',['bg','cream','surface']],['rust',['bg','surface']]])
    for(const ground of grounds)assert.ok(ratio(value(ink),value(ground))>=4.5,`${ink} on ${ground}: ${ratio(value(ink),value(ground)).toFixed(2)}:1`);
});
test('index.html loads exactly the scripts in ui-files.mjs, in that order, without inline code or outside hosts',()=>{
  const index=read('index.html');
  // One deferred loader after the stylesheet; it starts the scripts in the listed order and keeps it (async=false).
  const loaded=[...index.matchAll(/<script src="([^"]+)"[^>]*><\/script>/g)].map(m=>m[0]);
  assert.deepEqual(loaded,['<script src="boot.js" defer></script>']);
  assert.ok(index.indexOf('<link rel="stylesheet" href="styles.css">')<index.indexOf('<script src="boot.js"'),'the loader comes after the stylesheet');
  const boot=read('boot.js'),listed=JSON.parse(boot.match(/const files = (\[[^\]]+\]);/)[1].replace(/'/g,'"'));
  assert.deepEqual(listed,SCRIPTS);
  assert.match(boot,/script\.async = false;/);assert.doesNotMatch(boot,/innerHTML|eval\(|new Function|https?:/);
  assert.ok(STATIC.includes('boot.js'));
  assert.ok(!/<script(?![^>]*\ssrc=)[^>]*>/.test(index),'no inline script (the policy only allows own files)');
  assert.ok(!/\son[a-z]+="/.test(index),'no inline event handlers');
  assert.ok(!/<link[^>]+href="https?:/.test(index.replace(/rel="canonical"[^>]*/g,'')),'no external stylesheet or font');
  for(const file of [...STATIC,...SCRIPTS,...LAZY_SCRIPTS])assert.ok(fs.existsSync(path.join(root,file)),file);
  for(const file of LAZY_SCRIPTS)assert.ok(!index.includes(file),file+' is loaded only when needed (its language, the Daycare tab), by app.js');
  for(const file of ASSETS)assert.ok(fs.existsSync(path.join(root,'assets',file)),file);
});
test('the Vercel allow-list names every published file and nothing private',()=>{
  const allowed=read('.vercelignore').split('\n').filter(line=>line.startsWith('!')).map(line=>line.slice(1));
  for(const file of [...STATIC,...GENERATED,BUILD_INFO,...MACHINE_READABLE,...SCRIPTS,...LAZY_SCRIPTS].filter(f=>f!=='.vercelignore'))assert.ok(allowed.includes(file),file+' is published but not allowed through');
  for(const file of ASSETS)assert.ok(allowed.includes('assets/'+file),file);
  assert.ok(!allowed.some(item=>/editorial|archive-ru|server|\.test\.|verify/.test(item)));
  assert.ok(!allowed.includes('assets/lucide.min.js'),'the admin panel icons stay off the public site');
  for(const file of LAZY_ASSETS)assert.ok(allowed.includes('assets/'+file));
});
test('the public build holds neither the Vercel header policy nor the admin panel\'s icon library, and nothing public points to them',()=>{
  const forbidden=/^(?:vercel\.json|lucide[\w.-]*|LUCIDE-LICENSE)$/;
  assert.ok(!STATIC.includes('vercel.json'));
  assert.deepEqual(ASSETS.filter(file=>forbidden.test(file)),[]);
  // vercel.json and the library stay in the repository: the first for the unused Vercel stage, the second for the panel on the owner's Mac.
  assert.ok(fs.existsSync(path.join(root,'vercel.json')));assert.ok(fs.existsSync(path.join(root,'assets/lucide.min.js')));
  const built=[];
  const walk=(folder,relative='')=>{for(const entry of fs.readdirSync(folder,{withFileTypes:true})){
    const name=path.posix.join(relative,entry.name);
    if(entry.isDirectory())walk(path.join(folder,entry.name),name);else built.push(name);
  }};
  walk(path.join(root,'.publish'));
  assert.deepEqual(built.filter(name=>forbidden.test(path.posix.basename(name))),[],'.publish holds a file that must stay off the public site');
  assert.ok(built.includes('assets/leaflet.js'),'the walk saw the build');
  // Not named by the page, the offline shell, the manifest, or any script that reaches a visitor.
  for(const name of built.filter(name=>/\.(?:html|js|css|webmanifest|xml|txt)$/.test(name)&&!name.startsWith('assets/leaflet')))
    assert.doesNotMatch(fs.readFileSync(path.join(root,'.publish',name),'utf8'),/lucide|vercel\.json/i,name);
  // The panel names its own path, and nothing but the service and the edge know it.
  assert.match(read('editorial/admin.html'),/<script src="\/admin-icons\.js" defer><\/script>/);
  assert.doesNotMatch(read('editorial/admin.html'),/assets\/lucide/);
});
test('the security policy keeps scripts and styles to the site itself',()=>{
  const headers=JSON.parse(read('vercel.json')).headers[0].headers;
  const csp=headers.find(h=>h.key==='Content-Security-Policy').value;
  assert.match(csp,/script-src 'self'(?:;|$)/);assert.match(csp,/style-src 'self'(?:;|$)/);assert.match(csp,/object-src 'none'/);
});
