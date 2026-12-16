import {icons,brands} from './vectors.mjs';
export const networks=['facebook','instagram','tiktok','youtube','telegram'];
export const labels={facebook:'Facebook',instagram:'Instagram',tiktok:'TikTok',youtube:'YouTube',telegram:'Telegram',whatsapp:'WhatsApp Business'};
const colors=['#1877f2','#c32a73','#10151c','#f20b22','#198cca'];
export const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function icon(name,px=23){
 return '<svg class="line" width="'+px+'" height="'+px+'" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(icons[name]||icons.Globe)+'</svg>';
}
export function logo(key,px=24){
 if(!networks.includes(key))return '';
 return '<svg width="'+px+'" height="'+px+'" aria-label="'+labels[key]+'" role="img" viewBox="0 0 24 24" fill="'+colors[networks.indexOf(key)]+'"><path d="'+brands[key]+'"/></svg>';
}
export function btn(action,label,iconName='',selected=false,disabled=false){
 return '<button type="button" data-action="'+esc(action)+'" class="'+(selected?'selected':'')+'"'+(disabled?' disabled':'')+'>'+(iconName?icon(iconName):'')+'<span>'+esc(label)+'</span></button>';
}
export const wordmark='<div class="wordmark"><strong>COMUNITY <b>VSP</b><sup>®</sup></strong><small>La herramienta de los Community Managers</small></div>';
