import {wordmark,icon} from './ui.mjs';
import {welcome} from './views.mjs';
import {paint} from './globe.mjs';

// Public entry only. Credentials and authenticated operations remain on Render.
const backend = 'https://vsp-sistem-bridge-stage.onrender.com';
document.body.className='welcome';
const app=document.querySelector('#app');
document.querySelector('#top').innerHTML=wordmark;
app.innerHTML=welcome();
app.querySelector('.cta').href=backend+'/cp-ui-16#acceso';
const canvas=app.querySelector('canvas');
if(canvas)paint(canvas);
const status=document.createElement('p');
status.className='muted';
status.textContent='Acceso seguro y operaciones en el servidor VSP.';
app.append(status);
