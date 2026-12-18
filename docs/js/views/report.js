import {$,esc} from '../state.js';
import {OPS,ERR,CFG,EDLBL,TCP} from '../data.js';
import {explain} from '../explain.js';
import {cfg,post,callOp,ensure,tq,resOf,cookieHint} from '../api.js';
import {isDirect} from '../mode.js';
import {WHY_TCP,WHY_PORTS,authInfo,AUTH_NONE_MSG} from '../direct.js';
import {bridgeBase} from '../bridge.js';
import {tiles} from './live.js';
import {decodeTcp} from './tcp.js';
export const buildR=D=>{const g=op=>resOf(D.x[op]);const R={ps:g('0x1008'),cu:g('0x1016'),eth:g('0x1002'),wf:g('0x1004'),di:g('0x1006'),pw:g('0x100c'),bt:g('0x101c'),sc:g('0x1023'),lg:g('0x101e'),hw:g('0x1027')};
 R.ps.printer=R.ps.printer||{};R.ps.default_charset=R.ps.default_charset||{};R.cu.top_logo=R.cu.top_logo||{};R.cu.bottom_logo=R.cu.bottom_logo||{};return R};
export async function collectAll(step){
 const D={when:new Date(),host:cfg().host,x:{},tcp:[]};
 step('Reading model and device type');D.x['0x100b']=await callOp('0x100b',0);D.x['0x100c']=await callOp('0x100c',0);
 step('Logging in to the web interface');D.en=await ensure();
 if(D.en.ok){for(const [op,t] of [['0x1006','device versions'],['0x1002','Ethernet settings'],['0x1004','Wi-Fi settings'],['0x1008','print settings'],['0x1016','cutter and logo settings'],['0x101c','Bluetooth'],['0x1023','scanner settings'],['0x101e','print log'],['0x1027','Hyper Wi-Fi']]){step('Reading '+t);D.x[op]=await callOp(op,1)}}
 if(isDirect()){step('Skipping live status and port check (they need raw TCP, not possible in direct mode)');D.rawErr=WHY_TCP;D.live={direct:true};D.tiles=tiles(D.live);D.ports={error:WHY_PORTS,direct:true};D.R=buildR(D);return D}
 step('Reading live status and identity from the raw print port');
 for(const [hex,name] of TCP){const r=await tq(hex,500);if(r&&r.error){D.rawErr=r.error;break}D.tcp.push({name,hex,reply:r.hex||'',ascii:r.ascii||'',bytes:r.bytes||[],meaning:decodeTcp(hex,r.bytes||[],r.ascii||'')})}
 const by=h=>{const e=D.tcp.find(t=>t.hex===h);return e&&e.bytes.length?e.bytes[0]:null};
 D.live=D.rawErr?{err:D.rawErr}:{s1:by('10 04 01'),s2:by('10 04 02'),s3:by('10 04 03'),s4:by('10 04 04')};D.tiles=tiles(D.live);
 step('Checking which network ports are open');D.ports=await post('/api/ports',{host:D.host});
 D.R=buildR(D);return D}
export function findings(D){const F=[];const add=(s,t,d)=>F.push({s,t,d:d||''});const p=D.R.ps.printer||{};
 const idx=D.x['0x100b'];if(!idx||idx.fail)add('bad','The printer web interface could not be reached',(idx&&idx.fail)||'');
 if(D.en&&!D.en.ok){
  if(D.en.error)add('bad','The login request could not be sent or its reply could not be read',D.en.error+' This is a connection or browser problem, not a wrong password.');
  else add('warn','The printer answered and refused the login','It replied'+(D.en.errcode!==undefined&&D.en.errcode!==null?' (errcode '+D.en.errcode+')':'')+' but gave no token, so most settings could not be read. Check the web user and password.')}
 else if(D.en&&isDirect()&&authInfo(D.host)&&authInfo(D.host).state==='none')add('warn','Login worked, but reads that need login are refused (not authenticated)',AUTH_NONE_MSG);
 D.tiles.forEach(t=>{if(t.s==='bad')add('bad',t.l+': '+t.t,t.n);if(t.s==='warn')add('warn',t.l+': '+t.t,t.n)});
 if(D.en&&D.en.ok&&!$('#pass').value)add('warn','The web admin password is empty','Anyone on the network can log in and change every setting, including the network address.');
 if(p.print_horizontal_accuracy||p.print_vertical_accuracy)add('warn','Resolution is not the standard 203 dpi','Feed distances and margins differ from a standard printer.');
 ((D.ports&&D.ports.ports)||[]).forEach(pt=>{if(!pt.open)return;
  if(pt.port===23)add(pt.shell?'bad':'warn','Telnet is open'+(pt.shell?' and gives a shell with no login':''),pt.note);
  else if(pt.port===9100)add('info','Raw print port 9100 is open to the whole network','Anyone on the network can send print jobs to this printer.');
  else if(pt.port!==80)add('info',pt.name+' (port '+pt.port+') is open',pt.note)});
 const ac=idx&&idx.r&&idx.r.headers&&idx.r.headers.find(h=>h[0].toLowerCase()==='access-control-allow-origin');
 if(ac)add('info','The web API allows any web page to call it','The printer sends Access-Control-Allow-Origin: *.');
 const uns=['0x1016','0x101c','0x1023','0x101e'].filter(op=>{const x=D.x[op];const d=x&&x.j&&x.j.data&&x.j.data[0];return d&&d.errcode!==undefined&&d.errcode!==1});
 if(uns.length)add('info','Not available on this printer: '+uns.map(o=>OPS[o].t).join(', '),'It answered with code 3 and no data, so this model or firmware most likely does not have these pages.');
 if(p.print_horizontal_accuracy===undefined&&D.en&&D.en.ok)add('info','This printer does not report its resolution (dpi)','Its feed distances and margins cannot be compared with printers that report 203 dpi, and there is probably no setting to match them.');
 if(Object.values(D.x).some(cookieHint))add('warn','The printer refused the login token (probably needs the Cookie header)','Direct mode cannot send the Cookie header, so calls that need login failed. Use bridge mode for a full report.');
 if(D.live&&D.live.direct)add('info','Live status and open-port checks were skipped','They need raw TCP, which a browser cannot do. Use bridge mode for those.');
 if(!F.some(f=>f.s==='bad'||f.s==='warn'))F.unshift({s:'ok',t:'No problems found',d:''});return F}
/* ---- PDF report document ---- */
const REPORT_CSS=`@page{size:A4;margin:15mm 14mm}*{box-sizing:border-box}body{font:10.5pt/1.45 -apple-system,"Segoe UI",Helvetica,Arial,sans-serif;color:#1b1f24;margin:0}h1{font-size:22pt;margin:0 0 3pt}h2{font-size:13pt;margin:20pt 0 6pt;padding-bottom:3pt;border-bottom:2px solid #2563eb;break-after:avoid}h3{font-size:11pt;margin:12pt 0 4pt;break-after:avoid}.sub{color:#667085;margin:0 0 8pt}table{width:100%;border-collapse:collapse;margin:4pt 0 8pt;font-size:9.3pt}th,td{text-align:left;vertical-align:top;padding:4pt 6pt;border-bottom:1px solid #e4e7ec}th{background:#f1f3f6;font-weight:600;font-size:8.3pt;color:#475467}tr{break-inside:avoid}.k{font-weight:600;width:19%}.v{font-weight:600;width:15%}.mut{color:#667085}.badge{display:inline-block;padding:1pt 7pt;border-radius:9pt;font-size:8.3pt;font-weight:600;white-space:nowrap}.ok{background:#e8f6ec;color:#15803d}.bad{background:#fdecec;color:#c62828}.warn{background:#fdf3e1;color:#b45309}.info{background:#eef1f5;color:#475467}pre{font:7.8pt/1.4 ui-monospace,Menlo,Consolas,monospace;background:#f6f7f9;padding:6pt;border-radius:4pt;white-space:pre-wrap;word-break:break-all;margin:3pt 0 8pt}thead{display:table-header-group}.pb{break-before:page}.foot{margin-top:18pt;color:#667085;font-size:8.5pt}`;
export function reportHtml(D){const e=esc,R=D.R;
 const rKV=rows=>'<table><tr><th>Setting</th><th>Value</th><th>What it means</th><th>Can it be set?</th></tr>'+rows.map(x=>`<tr><td class="k">${e(x.l)}</td><td class="v">${e(x.v)}</td><td>${e(x.m)}${x.g?' <span class="mut">(best guess)</span>':''}</td><td>${x.ed?`<span class="badge ${({yes:'ok',no:'info',nf:'info',unk:'warn'})[x.ed.e]}">${EDLBL[x.ed.e]}</span><div class="mut">${e(x.ed.h)}</div>`:''}</td></tr>`).join('')+'</table>';
 const hideSn=o=>isDirect()?JSON.parse(JSON.stringify(o,(k,v)=>k==='sn'?'(not recorded)':v)):o;
 const opRows=op=>{const x=D.x[op];if(!x)return '<p class="mut">Not read, because login was not possible.</p>';if(x.authNone)return '<p class="mut">Needs login. The printer refuses the login token from a web page (see the Summary), so this section is empty. Bridge mode can read it.</p>';if(x.fail)return `<p class="mut">Not available: ${e(x.fail)}</p>`;if(x.j&&x.j.errcode!==1)return `<p class="mut">The printer replied: ${e(ERR[x.j.errcode]||x.j.errcode)}.</p>`;return rKV(explain(op,hideSn(x.j)))};
 const id=resOf(D.x['0x100b']);const di=R.di;const F=findings(D);
 let b=`<h1>Printer report</h1><p class="sub">${e(id.model||di.model||'Printer')} &middot; ${isDirect()?'serial number not recorded':'serial '+e(id.sn||di.sn||'?')} &middot; ${e(D.host)}<br>Created ${e(D.when.toLocaleString())} with Printer Postman. Every check was read-only: nothing was printed or changed.</p>`;
 b+='<h2>1. Summary</h2><table><tr><th style="width:11%">Level</th><th style="width:38%">Finding</th><th>Details</th></tr>'+F.map(f=>`<tr><td><span class="badge ${f.s}">${({ok:'OK',info:'Note',warn:'Warning',bad:'Problem'})[f.s]}</span></td><td class="k" style="width:auto">${e(f.t)}</td><td>${e(f.d)}</td></tr>`).join('')+'</table>';
 b+='<h2>2. Printer identity and versions</h2>'+(D.x['0x1006']?opRows('0x1006'):opRows('0x100b'))+'<h3>Paper width</h3>'+opRows('0x100c');
 b+='<h2>3. Live status</h2><p class="sub">What the printer reported over its raw print port at the time of the check.</p><table><tr><th>Item</th><th>Status</th><th>Detail</th></tr>'+D.tiles.map(t=>`<tr><td class="k">${e(t.l)}</td><td><span class="badge ${t.s==='na'?'info':t.s}">${e(t.t)}</span></td><td>${e(t.n)}</td></tr>`).join('')+'</table><p class="mut">Cash drawer: this printer\'s two drawer readings disagree, so the drawer state is not reliable.</p>';
 b+='<h2>4. Network</h2><h3>Ethernet</h3>'+opRows('0x1002')+'<h3>Wi-Fi</h3>'+opRows('0x1004');
 b+='<h2>5. Print settings</h2>'+opRows('0x1008');
 b+='<h2>6. Cutter and logos</h2>'+opRows('0x1016');
 b+='<h2>7. Bluetooth, scanner and print log</h2><h3>Bluetooth</h3>'+opRows('0x101c')+'<h3>Scanner</h3>'+opRows('0x1023')+'<h3>Print log</h3>'+opRows('0x101e');
 b+='<h2>8. Open network ports and security</h2>';
 const pts=(D.ports&&D.ports.ports)||[];b+=D.ports&&D.ports.error?`<p class="mut">Port check failed: ${e(D.ports.error)}</p>`:'<table><tr><th>Port</th><th>Service</th><th>State</th><th>Note</th></tr>'+pts.map(p=>`<tr><td class="k">${p.port}</td><td>${e(p.name)}</td><td><span class="badge ${p.open?(p.port===23?'bad':'info'):'ok'}">${p.open?'Open':'Closed'}</span></td><td>${e(p.note||'')}</td></tr>`).join('')+'</table>';
 b+='<h2 class="pb">9. What can be changed, and what a change affects</h2><p class="sub">Taken from the printer\'s own web page code. Nothing was changed to test this. Whether a change needs a restart is not known, and the web page saves a whole block of settings at once, so changing a single field on its own is untested. Whether your app\'s own ESC/POS commands can override any of these for a single print job was not tested either.</p>';
 CFG.forEach(g=>{b+=`<h3>${e(g.g)}</h3><table><tr><th style="width:24%">Setting</th><th style="width:18%">Now</th><th style="width:14%">Can change?</th><th>If you change it</th></tr>`+g.items.map(i=>{let now='';try{const v=i.cur(R);now=(v===undefined||v===null||String(v).includes('undefined'))?'':String(v)}catch(x){}
  const ed=i.e==='yes'?'Yes':(i.e==='no'?'No (read-only)':'No setting found');
  return `<tr><td class="k" style="width:auto">${e(i.n)}</td><td>${e(now)}</td><td>${ed}${i.r?`<br><span class="badge ${i.r==='low'?'ok':(i.r==='med'?'warn':'bad')}">${({low:'low risk',med:'medium risk',high:'high risk'})[i.r]}</span>`:''}</td><td>${e(i.eff)}<div class="mut">How: ${e(i.how)}</div></td></tr>`}).join('')+'</table>'});
 b+='<h2 class="pb">Appendix A. Raw print port replies</h2><table><tr><th>Query</th><th>Bytes sent</th><th>Reply</th><th>Meaning</th></tr>'+(D.tcp.length?D.tcp.map(t=>`<tr><td class="k" style="width:auto">${e(t.name)}</td><td>${e(t.hex)}</td><td>${e(t.reply||'(none)')}</td><td>${e(t.meaning)}</td></tr>`).join(''):`<tr><td colspan="4">${e(D.rawErr||'No replies.')}</td></tr>`)+'</table>';
 b+='<h2>Appendix B. Raw web API replies</h2>';
 ['0x100b','0x100c','0x1006','0x1002','0x1004','0x1008','0x1016','0x101c','0x1023','0x101e','0x1027'].forEach(op=>{const x=D.x[op];if(!x)return;b+=`<h3>Opcode ${op}${OPS[op]?' - '+e(OPS[op].t):''}</h3><pre>${e(x.j?JSON.stringify(hideSn(x.j),null,1):(x.fail||(x.r&&x.r.body)||''))}</pre>`});
 b+='<p class="foot">Items marked "best guess" were inferred from the names of fields in the printer\'s web page and are not confirmed. Generated by Printer Postman.</p>';
 b=b.replace(/<table><tr>(<th[^]*?<\/tr>)/g,'<table><thead><tr>$1</thead><tbody>').replace(/<\/table>/g,'</tbody></table>');
 return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>Printer report ${e(D.host)}</title><style>${REPORT_CSS}</style></head><body>${b}</body></html>`}
const openPrintable=html=>{const w=window.open('','_blank');if(!w){alert('The browser blocked the pop-up. Allow pop-ups for this page and try again.');return}w.document.write(html);w.document.close();setTimeout(()=>w.print(),400)};
export async function savePdf(D,box){const html=reportHtml(D);
 if(isDirect()){box.innerHTML='<div class="callout info"><b>Direct mode builds the report in your browser.</b><br>A web page cannot save a PDF file on your computer by itself. Open the printable report and choose Print, then Save as PDF as the destination.<div style="margin-top:8px"><button class="btn primary" id="prt">Open printable report</button></div></div>';$('#prt').onclick=()=>openPrintable(html);return}
 box.innerHTML='<div class="card muted">Creating the PDF...</div>';const r=await post('/api/pdf',{html,host:D.host});
 if(r.path){box.innerHTML=`<div class="callout ok"><b>PDF report saved.</b><br>${esc(r.path)} (${Math.round(r.size/1024)} KB)<div style="margin-top:8px"><a class="btn primary" href="${esc(bridgeBase()+r.url)}" target="_blank" rel="noopener">Open PDF</a></div></div>`;return}
 box.innerHTML=`<div class="callout warn"><b>Could not create the PDF automatically.</b><br>${esc(r.message||r.error||'Unknown error')}<div style="margin-top:8px"><button class="btn primary" id="prt">Open printable report</button> <span class="mut">then choose Print, Save as PDF</span></div></div>`;
 $('#prt').onclick=()=>openPrintable(html)}
