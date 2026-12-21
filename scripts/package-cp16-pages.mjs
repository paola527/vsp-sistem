// CP16 public entry preview. Never publishes or transfers authentication.
import { mkdir, mkdtemp, readFile, writeFile, copyFile, readdir, rm, rename } from 'node:fs/promises';
import { resolve, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('../', import.meta.url));
const source = resolve(root, 'comunity/cp16');
const parent = resolve(root, '.cp16-pages-preview');
const destination = join(parent, 'cp-ui-16');
const files = ['main.css','montserrat.woff2','OFL.txt','pages-entry.mjs','ui.mjs','views.mjs','globe.mjs','vectors.mjs','design.mjs'];
await mkdir(parent, { recursive: true });
const staging = await mkdtemp(join(parent, '.build-'));
try {
  const original = await readFile(join(source,'index.html'),'utf8');
  if (!original.includes('src="/cp-ui-16/main.mjs"')) throw Error('CP16 entry changed: review packaging');
  const html = original.replace('src="/cp-ui-16/main.mjs"','src="./pages-entry.mjs"')
    .replace(/<link rel="stylesheet" href="\/cp-ui-16\/(?:estudio|pautar|design|campaign)\.css">\s*/g,'')
    .replaceAll('/cp-ui-16/','./');
  if (!html.includes('src="./pages-entry.mjs"') || html.includes('src="./main.mjs"')) throw Error('Unsafe entry');
  await writeFile(join(staging,'index.html'),html);
  for (const name of files) {
    if (name.endsWith('.css')) await writeFile(join(staging,name),(await readFile(join(source,name),'utf8')).replaceAll('/cp-ui-16/','./'));
    else await copyFile(join(source,name),join(staging,name));
  }
  const expected = ['index.html',...files].sort();
  if (JSON.stringify((await readdir(staging)).sort())!==JSON.stringify(expected)) throw Error('Unexpected artifact files');
  for (const name of files.filter(n=>n.endsWith('.mjs'))) {
    const js=await readFile(join(staging,name),'utf8');
    for (const match of js.matchAll(/(?:from\s*|import\s*)['"]\.\/([^'"]+)['"]/g)) {
      if (!files.includes(match[1])) throw Error('Missing module: '+match[1]);
    }
  }
  await rm(destination,{recursive:true,force:true});
  await rename(staging,destination);
  console.log('CP16 public entry preview built. Authenticated UI remains on Render; NOT a full migration or deployment.');
} finally { await rm(staging,{recursive:true,force:true}); }
