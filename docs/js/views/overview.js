import {$,esc,S} from '../state.js';
import {DPI_H,DPI_V,cidr,onoff} from '../data.js';
import {resOf} from '../api.js';
import {head,li,tileHtml} from '../ui.js';
import {collectAll,findings,savePdf} from './report.js';
import {isDirect} from '../mode.js';
import {authInfo} from '../direct.js';
export async function vOverview(V,my,qs){
 V.innerHTML='<div class="wrap">'+head('Overview','Checks the printer and can save everything, with plain-English explanations, as a PDF report. Read-only: nothing is printed or changed.','<button class="btn" id="go">Check only</button> <button class="btn primary" id="gopdf">'+(isDirect()?'Run everything and open printable report':'Run everything and save PDF')+'</button>')+'<div id="ov"><div class="card empty"><p class="big">Ready when you are</p>'+(isDirect()?'Direct mode: press <b>Run everything</b> to read the model and device type (no login needed) and every setting the printer lets a web page read after login, and build a printable report. Sections that need login say why they are empty. Live status and the port check are skipped, they need raw TCP.':'Press <b>Run everything and save PDF</b> to read every setting and status, check the open ports, and write the PDF report.')+'<br>Press <b>Check only</b> to just see the results here.</div></div></div>';
 $('#go').onclick=()=>run(false);$('#gopdf').onclick=()=>run(true);
 async function run(pdf){const ov=$('#ov');const steps=[];
  const step=m=>{steps.push(m);ov.innerHTML='<div class="card"><h3>Working...</h3>'+steps.map((s,i)=>`<div class="li"><span>${i<steps.length-1?'&#10003;':'...'}</span><b style="font-weight:500">${esc(s)}</b></div>`).join('')+'</div>'};
  step('Starting');const D=await collectAll(step);if(my!==S.rid)return;
  const R=D.R,id=resOf(D.x['0x100b']),pw=resOf(D.x['0x100c']),di=R.di,eth=R.eth,wf=R.wf,ps=R.ps,cu=R.cu,p=ps.printer||{};
  const F=findings(D).filter(f=>f.s==='bad'||f.s==='warn'||f.s==='ok');const probs=F.filter(f=>f.s!=='ok');
  let h='<div id="pdfbox"></div>';
  h+=probs.length?`<div class="callout warn"><b>${probs.length} thing${probs.length>1?'s':''} worth a look</b><ul>${probs.map(f=>`<li>${esc(f.t)}${f.d?' &mdash; '+esc(f.d):''}</li>`).join('')}</ul></div>`:'<div class="callout ok"><b>No problems found.</b></div>';
  h+=tileHtml(D.tiles)+'<h2></h2><div class="cards">';
  h+=`<div class="card"><h3>Printer</h3>${li('Model',id.model||di.model)}${isDirect()?'':li('Serial number',id.sn||di.sn)}${li('Firmware',di.fw_ver,di.app0_ver?'application '+di.app0_ver:'')}${li('Hardware',di.hw_ver)}${li(isDirect()?'Device type (paper width)':'Paper width',pw.type===1?'80 mm':(pw.type===0?'58 mm':'-'))}${li('Bluetooth',di.bt_name,di.bt_mac)}</div>`;
  const A=isDirect()?authInfo(D.host):null;
  const blocked=isDirect()&&D.en&&(!D.en.ok||(A&&A.state==='none'));
  if(blocked){
   const why=D.en.error?'The login request could not be sent or its reply could not be read ('+D.en.error+')':!D.en.ok?'The printer answered and refused the login. Check the user and password in Connection settings.':'The login worked, but the printer refuses the login token from a web page: its own web UI uses the Cookie header, which a page cannot set.';
   h+=`<div class="card"><h3>Needs login (not available here)</h3><p class="sub">${esc(why)}</p>${['Device versions','Network (wired)','Wi-Fi','Print setup (density, resolution, encoding)','Cutter and logos','Bluetooth','Scanner','Print log'].map(n=>li(n,'Needs login')).join('')}<div style="margin-top:8px"><button class="btn" data-mode="bridge">Use bridge mode</button></div></div>`}
  else{
  const dh=eth.dhcp||{},pf=cidr(dh.netmask);
  h+=`<div class="card"><h3>Network</h3>${li('Wired address',dh.ipaddr,dh.netmask?(pf!==null?'mask '+dh.netmask+' (/'+pf+')':dh.netmask):'')}${li('Address type',eth.static&&eth.static.ipaddr?'Fixed':'From the router (DHCP)')}${li('Wired MAC',eth.mac)}${li('Wi-Fi',wf.ssid?wf.ssid:'Not set up',wf.mac)}</div>`;
  const hd=DPI_H[p.print_horizontal_accuracy],vd=DPI_V[p.print_vertical_accuracy],cs=ps.default_charset||{};
  h+=`<div class="card"><h3>Print setup</h3>${li('Density',p.density,'range 70-130, middle 100')}${li('Resolution',hd&&vd?hd+' x '+vd+' dpi':'Not reported by this printer',hd===203&&vd===203?'standard':'')}${li('A 10 mm feed is',vd?Math.round(10/25.4*vd)+' units':'-','at '+(vd||'?')+' dpi vertical')}${li('Paper width mode',({0:'Keep width',1:'Adaptive',2:'Force 58 mm'})[p.paper_adaptive])}${li('Text encoding',cs['utf-8']?'UTF-8':(cs.cjk?'CJK':'Codepage '+cs.codepage))}</div>`;
  h+=`<div class="card"><h3>Cutter and logos</h3>${cu.cover_cutting===undefined?li('Cutter settings','Not available on this printer'):li('Cut when cover closes',onoff(cu.cover_cutting))+li('Cut at power-on',onoff(cu.electrify_cutting))+li('Paper-saving mode',onoff(cu.save_paper_pattern))+li('Auto logo on cut',onoff(cu.cutting_auto_logo))+li('Logos',(cu.top_logo&&cu.top_logo.type)||(cu.bottom_logo&&cu.bottom_logo.type)?'Stored':'None')}</div>`;
  }
  const pts=(D.ports&&D.ports.ports)||[];
  h+=`<div class="card"><h3>Open ports</h3>${pts.length?pts.map(q=>li(q.name+' ('+q.port+')',q.open?'Open':'Closed',q.open&&q.note?q.note:'')).join(''):li('Port check',D.ports&&D.ports.error?D.ports.error:'-')}</div></div>`;
  h+='<p class="sub" style="margin-top:16px">See <a href="#config" style="color:var(--acc)">What can be changed</a> for which of these you can edit and what each change affects.</p>';
  ov.innerHTML=h;S.D=D;const box=$('#pdfbox');
  if(pdf)await savePdf(D,box);else{box.innerHTML='<div class="callout info" style="display:flex;justify-content:space-between;align-items:center;gap:12px"><span>Want these results, with explanations, as a PDF?</span><button class="btn primary" id="svpdf">'+(isDirect()?'Open printable report':'Save PDF report')+'</button></div>';$('#svpdf').onclick=()=>savePdf(D,box)}}
 if(qs==='run')run(false);if(qs==='pdf')run(true)}
