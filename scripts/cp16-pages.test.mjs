import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFile, readdir } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { join } from 'node:path';
const root=fileURLToPath(new URL('../',import.meta.url));
const dir=join(root,'.cp16-pages-preview','cp-ui-16');
test('CP16 public package uses only allowlisted files and secure Render access',async()=>{
  execFileSync(process.execPath,[join(root,'scripts/package-cp16-pages.mjs')],{cwd:root,stdio:'pipe'});
  const expected=['index.html','main.css','montserrat.woff2','OFL.txt','pages-entry.mjs','ui.mjs','views.mjs','globe.mjs','vectors.mjs','design.mjs'].sort();
  assert.deepEqual((await readdir(dir)).sort(),expected);
  const html=await readFile(join(dir,'index.html'),'utf8');
  assert.match(html,/src="\.\/pages-entry\.mjs"/);
  assert.doesNotMatch(html,/src=".*main\.mjs"|href="\/cp-ui-16\//);
  assert.match(html,/href="\.\/main\.css"/);
  const css=await readFile(join(dir,'main.css'),'utf8');
  assert.ok(css.includes("./montserrat.woff2"));
  const cta={href:''}, top={innerHTML:''}, status={}, app={innerHTML:'',querySelector:s=>s==='.cta'?cta:null,append:n=>assert.equal(n,status)};
  const previousDocument=globalThis.document,previousFetch=globalThis.fetch;
  globalThis.document={body:{},querySelector:s=>s==='#app'?app:s==='#top'?top:null,createElement:()=>status};
  globalThis.fetch=()=>{throw Error('Public entry must not call APIs');};
  try {
    await import(pathToFileURL(join(dir,'pages-entry.mjs')).href);
    assert.equal(document.body.className,'welcome');
    assert.match(top.innerHTML,/COMUNITY/);
    assert.match(app.innerHTML,/Regístrate o ingresa/);
    assert.equal(cta.href,'https://vsp-sistem-bridge-stage.onrender.com/cp-ui-16#acceso');
    assert.match(status.textContent,/servidor VSP/);
  } finally {
    if(previousDocument===undefined)delete globalThis.document;else globalThis.document=previousDocument;
    globalThis.fetch=previousFetch;
  }
});
