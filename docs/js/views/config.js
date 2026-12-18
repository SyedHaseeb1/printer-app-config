import {$,esc,S} from '../state.js';
import {CFG} from '../data.js';
import {ensure,callOp,resOf} from '../api.js';
import {head} from '../ui.js';
/* ---------- what can be changed ---------- */
function cfgList(R,filter){let h='';CFG.forEach(g=>{const items=g.items.filter(i=>filter==='all'||(filter==='yes'&&i.e==='yes')||(filter==='no'&&i.e!=='yes'));if(!items.length)return;
 h+=`<h2>${esc(g.g)}</h2><div class="card">`+items.map(i=>{let now='';if(R){try{const v=i.cur(R);now=(v===undefined||v===null||String(v).includes('undefined'))?'':String(v)}catch(e){now=''}}
  const eb=i.e==='yes'?'<span class="bdg yes">You can change it</span>':(i.e==='no'?'<span class="bdg no">Read-only</span>':'<span class="bdg nf">No setting found</span>');
  const rb=i.r?`<span class="bdg ${i.r}">${({low:'Low risk',med:'Medium risk',high:'High risk'})[i.r]}</span>`:'';
  return `<div class="cfg"><div><div class="n">${esc(i.n)}</div><div class="now">${R?(now?'Now: '+esc(now):''):'Now: reading...'}</div></div><div class="badges">${eb}${rb}</div><div class="eff"><b>${i.e==='yes'?'If you change it: ':'Why: '}</b>${esc(i.eff)}</div><div class="how">How: ${esc(i.how)}</div></div>`}).join('')+'</div>'});
 return h||'<div class="card muted">Nothing in this filter.</div>'}
export async function vConfig(V,my){let filter='all',R=null;
 V.innerHTML='<div class="wrap">'+head('What can be changed','Which printer settings you can edit, which are fixed, and what a change would affect.')+
 '<div class="callout info"><b>This app only reads.</b> Changing anything means sending a save call yourself from Custom request, and the app asks you to confirm first. The printer\'s own web page always saves a whole block of settings at once. Sending just one field is untested and might reset the others. Whether a change needs a restart is not known: it was not tested. Whether your app\'s own ESC/POS commands can override any of these for a single print job was not tested either.</div>'+
 '<div class="chips" id="chips"></div><div id="list"></div></div>';
 const draw=()=>{$('#chips').innerHTML=[['all','Everything'],['yes','You can change'],['no','Fixed or not available']].map(([k,t])=>`<button class="chip ${filter===k?'on':''}" data-f="${k}">${t}</button>`).join('');$('#list').innerHTML=cfgList(R,filter)};
 $('#chips').onclick=e=>{const b=e.target.closest('[data-f]');if(b){filter=b.dataset.f;draw()}};draw();
 const en=await ensure();if(my!==S.rid)return;if(!en.ok){R={ps:{printer:{},default_charset:{}},cu:{top_logo:{},bottom_logo:{}},eth:{},wf:{},di:{},pw:{},bt:{},sc:{},lg:{},hw:{}};draw();return}
 const g=async(op)=>resOf(await callOp(op,1));
 const nR={ps:await g('0x1008'),cu:await g('0x1016'),eth:await g('0x1002'),wf:await g('0x1004'),di:await g('0x1006'),pw:await g('0x100c'),bt:await g('0x101c'),sc:await g('0x1023'),lg:await g('0x101e'),hw:await g('0x1027')};
 if(my!==S.rid)return;nR.ps.printer=nR.ps.printer||{};nR.ps.default_charset=nR.ps.default_charset||{};nR.cu.top_logo=nR.cu.top_logo||{};nR.cu.bottom_logo=nR.cu.bottom_logo||{};R=nR;draw()}
