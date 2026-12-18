import {$,esc,S} from '../state.js';
import {tq} from '../api.js';
import {head,tileHtml,blockedHtml} from '../ui.js';
import {isDirect} from '../mode.js';
import {WHY_TCP} from '../direct.js';
const byte=r=>(r&&r.bytes&&r.bytes.length)?r.bytes[0]:null;
async function liveRead(){const o={};for(const [k,h] of [['s1','10 04 01'],['s2','10 04 02'],['s3','10 04 03'],['s4','10 04 04']]){const r=await tq(h);if(r&&r.error){o.err=r.error;return o}o[k]=byte(r)}return o}
export function tiles(o){if(o.direct)return [{l:'Raw print port',s:'na',t:'Needs bridge mode',n:WHY_TCP}];
 if(o.err)return [{l:'Raw print port',s:'bad',t:'Unreachable',n:o.err}];
 const T=[];const add=(l,s,t,n)=>T.push({l,s,t,n:n||''});
 const none=(l)=>add(l,'na','No reply','The printer did not answer. It may be busy printing.');
 if(o.s1===null)none('Connection');else add('Connection',(o.s1&8)?'bad':'ok',(o.s1&8)?'Offline':'Online');
 if(o.s2===null)none('Cover');else add('Cover',(o.s2&4)?'bad':'ok',(o.s2&4)?'Open':'Closed',(o.s2&0x20)?'Printing stopped: paper end.':'');
 if(o.s3===null)none('Errors');else add('Errors',(o.s3&0x68)?'bad':'ok',(o.s3&0x68)?'Error':'None',[(o.s3&8)&&'cutter/mechanical error',(o.s3&0x20)&&'unrecoverable error',(o.s3&0x40)&&'recoverable error'].filter(Boolean).join(', '));
 if(o.s4===null)none('Paper');else add('Paper',(o.s4&0x60)?'bad':((o.s4&0x0c)?'warn':'ok'),(o.s4&0x60)?'Out of paper':((o.s4&0x0c)?'Running low':'OK'));
 return T}
export async function vLive(V,my){
 if(isDirect()){V.innerHTML='<div class="wrap">'+blockedHtml('Live status','What the printer reports right now over its raw print port.',WHY_TCP+' Online or offline, cover, errors, paper and the identity read from the raw port all come from that socket. The web API pages (Model and serial, Versions, Print log) still work.')+'</div>';return}
 V.innerHTML='<div class="wrap">'+head('Live status','What the printer reports right now over its raw print port. Read-only.','<button class="btn" id="again">Refresh</button>')+'<div id="out"><div class="card muted">Asking the printer...</div></div></div>';
 $('#again').onclick=()=>S.render();const o=await liveRead();if(my!==S.rid)return;
 let h=tileHtml(tiles(o));
 h+='<h2>Identity (from the raw port)</h2><div class="card" id="ident"><span class="muted">Reading...</span></div>';
 h+='<h2>About the cash drawer</h2><div class="callout info">This printer\'s two drawer readings disagree (one says connected-high, the other low) and stay the same on every read. The drawer state is not reliable here. Opening it needs a real open command, which this app does not send.</div>';
 $('#out').innerHTML=h;
 const ids=[['Maker','1d 49 42'],['Model','1d 49 43'],['Serial','1d 49 44'],['Firmware / app','1d 49 41'],['Text encoding','1d 49 45']];let rows='';
 for(const [l,hx] of ids){const r=await tq(hx);if(my!==S.rid)return;const v=r&&r.ascii?r.ascii.replace(/^_/,'').replace(/\.$/,''):'(no reply)';rows+=`<div class="li"><span>${l}</span><b>${esc(v)}</b></div>`}
 const el=$('#ident');if(el)el.innerHTML=rows}
