'use strict';
const { execFile } = require('node:child_process');
const path = require('node:path');
const validator = path.resolve(__dirname, '../vendor/dramas-reales/validate_offline.py');
let active = 0;
function validateScript(script) {
  if (!script || typeof script !== 'object' || Array.isArray(script)) return Promise.reject(Object.assign(new Error('Guion inválido'), {status:400}));
  const input = JSON.stringify(script);
  if (Buffer.byteLength(input) > 512 * 1024) return Promise.reject(Object.assign(new Error('Guion demasiado grande'), {status:413}));
  if (active >= 4) return Promise.reject(Object.assign(new Error('Validador ocupado'), {status:429}));
  active++;
  return new Promise((resolve, reject) => {
    const child = execFile('python3', [validator], {timeout:5000, maxBuffer:65536, env:{PATH:process.env.PATH || '/usr/bin:/bin', PYTHONUTF8:'1'}}, (err, stdout) => {
      active--;
      if (err) return reject(Object.assign(new Error(err.code === 2 ? 'Guion inválido' : 'Validador no disponible'), {status:err.code === 2 ? 422 : 503}));
      try {
        const result = JSON.parse(stdout);
        if (result.providerCalls !== 0 || !Number.isSafeInteger(result.scenes) || !Number.isSafeInteger(result.seconds) || !Number.isSafeInteger(result.frames)) throw new Error('Invalid result');
        resolve(result);
      } catch { reject(Object.assign(new Error('Respuesta inválida del validador'), {status:503})); }
    });
    child.stdin.on('error', () => {});
    child.stdin.end(input);
  });
}
module.exports = {validateScript};
