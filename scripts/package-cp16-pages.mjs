// CP16 static packaging only. Not a deployment or authentication migration.
import { mkdir, readFile, writeFile, copyFile } from 'node:fs/promises';
import { resolve, join } from 'node:path';
const source = resolve('comunity/cp16');
const destination = resolve('.cp16-pages-preview/cp-ui-16');
const files = ['index.html','main.css','estudio.css','pautar.css','montserrat.woff2','OFL.txt','connections.mjs','design.mjs','design.css','flyer.mjs','session.mjs','ui.mjs','views.mjs','main.mjs','globe.mjs','vectors.mjs','estudio.mjs','pautar.mjs','campaign.mjs','campaign.css','prices.mjs'];
// Explicit allowlist: never package the repository root, server, environment or credentials.
await mkdir(destination, { recursive: true });
for (const name of files) {
  const from = join(source, name), to = join(destination, name);
  if (name.endsWith('.html') || name.endsWith('.css')) {
    const original = await readFile(from, 'utf8');
    const portable = original.replaceAll('/cp-ui-16/', './');
    await writeFile(to, portable);
  } else {
    await copyFile(from, to);
  }
}
console.log('CP16 static preview packaged. API/authentication migration is NOT complete; do not publish this preview.');
