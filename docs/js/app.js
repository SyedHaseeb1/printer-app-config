// Entry point: header wiring, mode (direct or bridge), and the hash router.
import {$,S,hist} from './state.js';
import {post,cfg,pill,doLogin} from './api.js';
import {B,onBridge,checkBridge} from './bridge.js';
import {getMode,setMode,isDirect} from './mode.js';
import {forgetTokens,isFileOrigin} from './direct.js';
import {mountSession,setSessionTarget} from './session.js';
import {navHtml} from './ui.js';
import {vConnection,vFirstRun} from './views/bridge.js';
import {vOverview} from './views/overview.js';
import {vLive} from './views/live.js';
import {vConfig} from './views/config.js';
import {vHttp} from './views/http.js';
import {vTcp} from './views/tcp.js';
import {vTicket} from './views/ticket.js';
import {vOp} from './views/op.js';

/* ---------- remember the connection fields (never the password) ---------- */
const SAVED=['host','hport','tport','user'];
try{for(const id of SAVED){const v=localStorage.getItem('printerPostman.'+id);if(v!==null)$('#'+id).value=v}}catch(e){}
for(const id of SAVED)$('#'+id).addEventListener('change',()=>{try{localStorage.setItem('printerPostman.'+id,$('#'+id).value.trim())}catch(e){}});

/* ---------- session window (launcher browser): keep the target in step with the address fields ---------- */
const syncSession=()=>setSessionTarget($('#host').value.trim(),+$('#hport').value||80);
for(const id of ['host','hport'])$('#'+id).addEventListener('input',syncSession);
syncSession();
if(location.protocol==='blob:'&&isDirect())mountSession(); // the launcher opens the app as a blob: page (via a data: bootstrap)

/* ---------- header (same behaviour as the original) ---------- */
$('#login').onclick=doLogin;
$('#logout').onclick=async()=>{await post('/api/logout',cfg());S.loggedFor='';pill('','Not connected')};
$('#host').onchange=()=>{S.loggedFor='';pill('','Not connected');if(isDirect()&&$('#frTest'))S.render()};
$('#nav').onclick=e=>{const a=e.target.closest('a[data-h]');if(a){S.fill=hist[+a.dataset.h]}};

/* ---------- mode pill (bridge status only in bridge mode) ---------- */
const BP={ok:['ok','Bridge connected'],checking:['wait','Bridge: checking...'],unknown:['wait','Bridge: checking...'],down:['bad','Bridge not reachable'],cors:['bad','Bridge: site not allowed'],mixed:['bad','Bridge: blocked'],wrong:['bad','Not the bridge']};
const modePill=()=>{const p=$('#bridgePill');if(isDirect()){p.className='pill';p.textContent='Direct mode';p.title='This page calls the printer itself. Click for the Connection page and the printer test.';return}
 const [k,t]=BP[B.status]||BP.unknown;p.className='pill '+k;p.textContent=t;p.title='Connection to the Python bridge on this computer'};
onBridge(modePill);modePill();

/* ---------- router ---------- */
function render(){const h=(location.hash||'#overview').slice(1);const [id,qs]=h.split('?');const my=++S.rid;$('#host').oninput=null;navHtml();
 document.querySelectorAll('#nav a[data-id]').forEach(a=>a.classList.toggle('on',a.dataset.id===id));
 const V=$('#view');V.scrollTop=0;
 if(id==='bridge')return vConnection(V,qs);
 if(isDirect()){if(!$('#host').value.trim())return vFirstRun(V)}
 else if(B.status!=='ok')return vConnection(V,qs);
 if(id==='overview')return vOverview(V,my,qs);if(id==='live')return vLive(V,my);if(id==='config')return vConfig(V,my);
 if(id==='http')return vHttp(V);if(id==='tcp')return vTcp(V);if(id==='ticket')return vTicket(V);if(id.startsWith('op:'))return vOp(V,my,id.slice(3));
 V.innerHTML='<div class="wrap"><p>Page not found.</p></div>'}
S.render=render;
window.addEventListener('hashchange',render);

/* Mode switch buttons (Connection page, disabled-view hints): data-mode="direct|bridge". */
document.addEventListener('click',async e=>{const b=e.target.closest('[data-mode]');if(!b)return;
 if(setMode(b.dataset.mode)===getMode()){S.loggedFor='';forgetTokens();pill('','Not connected');modePill();if(!isDirect())await checkBridge();
  if(location.hash.startsWith('#bridge'))S.render();else location.hash='#bridge'}});

/* Coming back from the terminal: if the bridge was not up, look again. (Never in direct mode: no bridge is contacted.) */
const recheck=async()=>{if(isDirect()||document.hidden||B.status==='ok'||B.status==='checking')return;const was=B.status;await checkBridge();if(B.status==='ok'||was!==B.status)render()};
window.addEventListener('focus',recheck);document.addEventListener('visibilitychange',recheck);

(async()=>{if(!isDirect())await checkBridge();render()})();
