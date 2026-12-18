import {$,S} from '../state.js';
import {OPS} from '../data.js';
import {callOp} from '../api.js';
import {head,resultHtml} from '../ui.js';
export async function vOp(V,my,op){const m=OPS[op];if(!m){V.innerHTML='<div class="wrap"><p>Unknown call.</p></div>';return}
 V.innerHTML='<div class="wrap">'+head(m.t,m.d,'<button class="btn" id="again">Ask again</button>')+'<div id="out"><div class="card muted">Asking the printer...</div></div></div>';
 $('#again').onclick=()=>S.render();const x=await callOp(op,m.login);if(my!==S.rid)return;$('#out').innerHTML=resultHtml(x,op)}
