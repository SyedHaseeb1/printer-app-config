import {$,esc,hist} from './state.js';
import {ERR,EDLBL,HDR,NAV} from './data.js';
import {explain,statusText} from './explain.js';
import {curlOf,cookieHint,COOKIE_MSG} from './api.js';
export const head=(t,d,a)=>`<div class="head"><div><h1>${esc(t)}</h1>${d?`<p class="sub">${esc(d)}</p>`:''}</div><div>${a||''}</div></div>`;
export const edHtml=x=>x.ed?`<div class="ed"><span class="bdg ${x.ed.e}">${EDLBL[x.ed.e]}</span> ${esc(x.ed.h)}</div>`:'';
export const kvHtml=rows=>'<div class="kvs">'+rows.map(x=>`<div class="k">${esc(x.l)}${x.l!==x.k?`<small>${esc(x.k)}</small>`:''}</div><div class="v">${esc(x.v)}</div><div class="m">${esc(x.m)}${x.g?'<span class="guess" title="Educated guess from the web UI field names, not confirmed">guess</span>':''}${edHtml(x)}</div>`).join('')+'</div>';
export function resultHtml(x,op){
 if(x.fail)return `<div class="callout bad"><b>No usable reply.</b><br>${esc(x.fail)}</div>`;
 const {req,r,j}=x;const code=j?j.errcode:null;const good=r.status>=200&&r.status<300&&(code===null||code===1);
 let h=`<div class="statusline ${good?'ok':'bad'}">${good?'&#10003; The printer answered':'&#10007; '+(code!==null&&code!==1?'The printer said: '+esc(ERR[code]||'error '+code):esc(statusText(r.status)))}<small>${r.ms} ms &middot; ${r.size} bytes</small></div>`;
 if(cookieHint(x))h+=`<div class="callout warn"><b>Direct mode limit.</b> ${esc(COOKIE_MSG)} <button class="btn" data-mode="bridge">Use bridge mode</button></div>`;
 if(r.notes&&r.notes.length)h+=`<div class="callout info">${r.notes.map(esc).join('<br>')}</div>`;
 if(code===-1003&&!cookieHint(x))h+='<div class="callout warn">This call needs a login. Use a page from the sidebar (they log in automatically) or tick "send login token" in Custom request.</div>';
 const rows=(op&&j)?explain(op,j):[];
 if(rows.length)h+=`<h2>What the reply means</h2><div class="card">${kvHtml(rows)}</div>`;
 else if(good)h+=`<h2>What the reply means</h2><div class="card muted">${op?'No data in this reply.':'This is not an API call, so there is nothing to explain. See the raw reply below.'}</div>`;
 h+=`<h2>Reply headers</h2>${r.direct?'<div class="sub" style="margin:-4px 0 8px">Direct mode: the browser only shows the headers the printer lists in Access-Control-Expose-Headers (plus a few basic ones), so this list can be shorter than the real reply.</div>':''}<div class="card"><table class="t"><tr><th>Header</th><th>Value</th><th>Meaning</th></tr>${r.headers.map(a=>`<tr><td>${esc(a[0])}</td><td>${esc(a[0].toLowerCase()==='set-cookie'?a[1].replace(/=[^;]+/,'=...'):a[1])}</td><td>${esc(HDR[a[0].toLowerCase()]||'')}</td></tr>`).join('')}</table></div>`;
 h+=`<h2>Raw data</h2><details class="more"><summary>Raw reply</summary><div class="in"><pre>${esc(j?JSON.stringify(j,null,2):r.body.slice(0,50000))}</pre></div></details>`;
 h+=`<details class="more"><summary>Request that was sent</summary><div class="in"><pre>${esc(curlOf(req))}</pre></div></details>`;
 return h}
export function navHtml(){let h='';NAV.forEach(([g,it])=>{h+=`<h6>${g}</h6>`+it.map(([id,t])=>`<a href="#${id}" data-id="${id}">${esc(t)}</a>`).join('')});
 if(hist.length){h+='<h6>Recent custom sends</h6>'+hist.slice(-6).reverse().map((x,i)=>`<a class="rec" href="#${x.kind}" data-h="${hist.length-1-i}" title="${esc(x.label)}">${esc(x.label)}</a>`).join('')}
 $('#nav').innerHTML=h}
export const tileHtml=T=>'<div class="tiles">'+T.map(t=>`<div class="tile"><i class="dot ${t.s==='na'?'':t.s}"></i><div><b>${esc(t.t)}</b><small>${esc(t.l)}${t.n?' &middot; '+esc(t.n):''}</small></div></div>`).join('')+'</div>';
export const li=(l,v,n)=>`<div class="li"><span>${esc(l)}</span><b>${esc(v===undefined||v===''?'-':v)}${n?`<small>${esc(n)}</small>`:''}</b></div>`;

/* A page that cannot work in direct mode: says why, and offers the switch instead of failing silently. */
export const blockedHtml=(title,desc,why,extra)=>head(title,desc)+`<div class="callout warn"><b>Not available in direct mode.</b><br>${esc(why)}<div style="margin-top:10px"><button class="btn primary" data-mode="bridge">Use bridge mode</button> <a class="btn" href="#bridge">Connection page</a></div></div>`+(extra||'');
