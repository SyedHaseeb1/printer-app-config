// Entry point: header wiring, bridge status, and the hash router.
import {$,S,hist} from './state.js';
import {post,cfg,pill,doLogin} from './api.js';
import {B,onBridge,checkBridge} from './bridge.js';
import {navHtml} from './ui.js';
import {vBridge} from './views/bridge.js';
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

/* ---------- header (same behaviour as the original) ---------- */
$('#login').onclick=doLogin;
$('#logout').onclick=async()=>{await post('/api/logout',cfg());S.loggedFor='';pill('','Not connected')};
$('#host').onchange=()=>{S.loggedFor='';pill('','Not connected')};
$('#nav').onclick=e=>{const a=e.target.closest('a[data-h]');if(a){S.fill=hist[+a.dataset.h]}};

/* ---------- bridge pill ---------- */
const BP={ok:['ok','Bridge connected'],checking:['wait','Bridge: checking...'],unknown:['wait','Bridge: checking...'],down:['bad','Bridge not reachable'],cors:['bad','Bridge: site not allowed'],mixed:['bad','Bridge: blocked'],wrong:['bad','Not the bridge']};
onBridge(()=>{const p=$('#bridgePill'),[k,t]=BP[B.status]||BP.unknown;p.className='pill '+k;p.textContent=t});

/* ---------- router ---------- */
function render(){const h=(location.hash||'#overview').slice(1);const [id,qs]=h.split('?');const my=++S.rid;$('#host').oninput=null;navHtml();
 document.querySelectorAll('#nav a[data-id]').forEach(a=>a.classList.toggle('on',a.dataset.id===id));
 const V=$('#view');V.scrollTop=0;
 if(id==='bridge'||B.status!=='ok')return vBridge(V);
 if(id==='overview')return vOverview(V,my,qs);if(id==='live')return vLive(V,my);if(id==='config')return vConfig(V,my);
 if(id==='http')return vHttp(V);if(id==='tcp')return vTcp(V);if(id==='ticket')return vTicket(V);if(id.startsWith('op:'))return vOp(V,my,id.slice(3));
 V.innerHTML='<div class="wrap"><p>Page not found.</p></div>'}
S.render=render;
window.addEventListener('hashchange',render);

/* Coming back from the terminal: if the bridge was not up, look again. */
const recheck=async()=>{if(document.hidden||B.status==='ok'||B.status==='checking')return;const was=B.status;await checkBridge();if(B.status==='ok'||was!==B.status)render()};
window.addEventListener('focus',recheck);document.addEventListener('visibilitychange',recheck);

(async()=>{await checkBridge();render()})();
