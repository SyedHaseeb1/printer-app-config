import {ERR,DPI_H,DPI_V,LBL,EDIT,LOGOT,ALIGN,cidr,onoff,logCount} from './data.js';
export function explain(op,j){
 const rows=[];const R=(k,v,m,g)=>rows.push({k,l:LBL[k]||k,v:(v===undefined||v===null||v==='')?'(empty)':String(v),m:m||'',g:!!g,ed:EDIT[k]||null});
 const d=j.data&&j.data[0];if(!d)return rows;const r=d.result||{};
 if(op!=='0x2000'&&d.errcode!==undefined&&d.errcode!==1){R('result','Not available','This printer answered this call with code '+d.errcode+' and no data. Most likely this feature does not exist on this model or firmware (inferred).');rows[rows.length-1].ed={e:'unk',h:'Not available on this printer, so there is nothing to set (inferred).'};return rows}
 if(op==='0x100b'){R('model',r.model,'The printer model name.');R('sn',r.sn,'Serial number, unique to this unit.');}
 else if(op==='0x100c'){R('type',r.type===1?'80 mm':(r.type===0?'58 mm':r.type),'Paper width this printer is built for.',1);
  R('support',(r.support&&r.support.length)?r.support.join(', '):'None','Extra paper-width options the printer offers.');}
 else if(op==='0x1006'){
  R('model',r.model,'Printer model.');R('sn',r.sn,'Serial number.');R('hw_ver',r.hw_ver,'Hardware (board) revision.');
  R('boot_ver',r.boot_ver,'Bootloader version.');R('fw_ver',r.fw_ver,'Main firmware version.');
  R('app0_ver',r.app0_ver,'Application firmware. The raw-port command GS I 0x41 reports firmware/app together, e.g. 4.3.0/4.9.0.');
  R('app1_ver',r.app1_ver,'Second application slot.',1);R('miniapp_ver',r.miniapp_ver,'Mini-app (extension) version.',1);
  R('font_ver',r.font_ver,'Built-in font pack. It cannot be changed from the web UI.');
  R('tts_ver',r.tts_ver,'Voice-prompt engine version.');R('voice_pack_version',r.voice_pack_version,'Voice and sound pack version.');
  R('print_mode',r.print_mode,'Printing mode. Meaning not confirmed.');
  R('scan_library_version',r.scan_library_version,r.scan_library_version==='---'?'No barcode-scan library on this unit.':'Scanner library version.');
  R('bt_mac',r.bt_mac,'Bluetooth address.');R('bt_name',r.bt_name,'Name shown when pairing over Bluetooth.');}
 else if(op==='0x1002'||op==='0x1004'){
  const wifi=op==='0x1004';const dh=r.dhcp||{},st=r.static||{};
  R('mac',r.mac,wifi?'Wi-Fi adapter address.':'Wired Ethernet adapter address.');
  if(wifi)R('ssid',r.ssid||'Not set',r.ssid?'Wi-Fi network it joins.':'No Wi-Fi network configured, so Wi-Fi is not in use.');
  const p=cidr(dh.netmask);
  R('dhcp.ipaddr',dh.ipaddr||'None',dh.ipaddr?'Address the router gave this printer right now.':'This connection has no address, so it is not in use.');
  R('dhcp.netmask',dh.netmask?dh.netmask+(p!==null?'  (/'+p+')':''):'None',p!==null&&dh.netmask?'The local network has '+(Math.pow(2,32-p)-2)+' usable addresses.':'');
  const manual=st.ipaddr||st.netmask||st.gateway||st.dns;
  R('static.*',manual?[st.ipaddr,st.netmask,st.gateway,st.dns].join(' / '):'None',manual?'Fixed address entered by hand: ip / mask / gateway / dns.':'No fixed address, so the printer uses DHCP and its address could change.');}
 else if(op==='0x1008'){
  const p=r.printer||{},c=r.default_charset||{},a=r.audio||{};
  const hd=DPI_H[p.print_horizontal_accuracy],vd=DPI_V[p.print_vertical_accuracy];
  R('density',p.density,'How hot the print head runs (web UI range 70-130). '+(p.density<100?'Below the middle value of 100: lighter, crisper, longer head life.':p.density>100?'Above the middle value of 100: darker and bolder, but can blur small text and barcodes.':'The middle of the range: the normal setting.'));
  R('quality',p.quality,'Quality slider (web UI range 0-100). Exact effect not confirmed.',1);
  R('fine_print',onoff(p.fine_print),'Probably sharper small text.',1);
  R('paper_adaptive',({0:'Keep width',1:'Adaptive',2:'Force 58 mm'})[p.paper_adaptive]||p.paper_adaptive,({0:'Prints for the full paper width.',1:'Adapts printing for narrower paper.',2:'Forces printing at 58 mm width.'})[p.paper_adaptive]||'Unknown mode.');
  if(p.print_horizontal_accuracy===undefined){R('print_horizontal_accuracy','Not reported','This printer does not report its resolution, so its dpi is unknown and it probably has no setting for it (inferred).');rows[rows.length-1].ed={e:'unk',h:'Not reported by this printer. Probably not available on this firmware (inferred).'};R('print_vertical_accuracy','Not reported','Same: not reported, so feed distances cannot be compared or matched by setting.');rows[rows.length-1].ed={e:'unk',h:'Not reported by this printer. Probably not available on this firmware (inferred).'}}else{
  R('print_horizontal_accuracy',hd?hd+' dpi'+(p.print_horizontal_accuracy?' (simulated)':''):p.print_horizontal_accuracy,hd?'Dots per inch across the paper. 1 dot = '+(25.4/hd).toFixed(3)+' mm. Simulated modes give wider side margins.':'Unknown value.');
  R('print_vertical_accuracy',vd?vd+' dpi'+(p.print_vertical_accuracy?' (simulated)':''):p.print_vertical_accuracy,vd?'Dots per inch along the paper. A 10 mm feed is about '+Math.round(10/25.4*vd)+' units. Other values make the same feed command move a different distance.':'Unknown value.',p.print_vertical_accuracy?1:0)}
  R('default_charset','UTF-8 '+onoff(c['utf-8'])+', CJK '+onoff(c.cjk)+', codepage '+c.codepage,'How the printer reads text it receives. UTF-8 on = expects UTF-8 text. CJK = Chinese double-byte mode. Codepage = older single-byte table.');
  R('PaperNotTakenActions',p.PaperNotTakenActions===2?'On':(p.PaperNotTakenActions===0?'Off':p.PaperNotTakenActions),'Reminder beep when a printed receipt is not taken. The web UI saves 2 for its "enable beep" switch on and 0 for off.',1);
  if(a.local_interval!==undefined){
   R('audio.local_*',a.local_count?'every '+a.local_interval+', '+a.local_count+' times':'Silent','Beep for local events. Interval '+a.local_interval+', repeat count '+a.local_count+'.',1);
   R('audio.cloud_*',a.cloud_count?'every '+a.cloud_interval+', '+a.cloud_count+' times':'Silent','Beep for cloud orders. Interval '+a.cloud_interval+', repeat count '+a.cloud_count+'.',1);
   R('audio_list',(a.audio_list||[]).length+' files','Sound files stored on the printer. Selected: '+(a.local_current_audio||'none')+'.');}}
 else if(op==='0x1016'){
  R('cover_cutting',onoff(r.cover_cutting),'Feed/cut paper when the cover is closed.',1);
  R('electrify_cutting',onoff(r.electrify_cutting),'Feed/cut paper at power-on.',1);
  R('save_paper_pattern',onoff(r.save_paper_pattern),'Paper-saving mode (less blank feed).',1);
  R('cutting_auto_logo',onoff(r.cutting_auto_logo),'Print a stored logo automatically at each cut.',1);
  [['top_logo','Logo at the top of every receipt.'],['bottom_logo','Logo at the bottom of every receipt.']].forEach(([k,t])=>{const l=r[k]||{};R(k,(LOGOT[l.type]||'unknown')+(l.type?', '+(ALIGN[l.align]||'?'):''),l.type?t:t+' None stored or enabled.');});}
 else if(op==='0x2000'){const t=r.account&&r.account.token;R('account.token',t?t.slice(0,4)+'...':'None',t?'Login worked. Later calls send this token as header XSRF-TOKEN and cookie TOKEN.':'Login failed.');}
 else if(op==='0x101c'){const di=r.devInfo||{},rec=r.records||[];
  R('bt.name',di.name||'(not reported)','The Bluetooth name on the binding page.');
  R('bt.bind',di.bind?'Bound':'Not bound','Whether a device is bound (paired) for Bluetooth printing.',1);
  R('bt.mode',di.mode,'Binding mode value. Meaning not confirmed.');
  R('bt.counts',(di.conNum||0)+' connected, '+(di.recNum||0)+' remembered','Devices connected now and devices in the pairing record.',1);
  R('bt.records',rec.length+' records','Phones or tablets that have paired. The Bluetooth page also shows first-pairing and last-connection times.');}
 else if(op==='0x1023'){const n=Object.keys(r).length;
  if(!n)R('scan.all','Not reported','This printer returned no scanner settings.');
  else{R('scan.kb',onoff(r.scan_kb_en),'Sends scanned codes as keyboard typing.',1);R('scan.beep',onoff(r.scan_voice_decode_en),'Beep when a code is read successfully.',1);
   R('scan.warn',onoff(r.scan_voice_warn_en),'Warning sound.',1);R('scan.led',onoff(r.scan_led_flash),'Scanner LED flash.',1);
   R('scan.all',n+' values','The full scanner set-up (decoder, exposure, gain, code-type options). This model may have no scanner fitted: the versions page shows no scanner library.');}}
 else if(op==='0x101e'){R('log.entries',logCount(r)+' entries','Recent print jobs the printer remembers (time, method, task id, raw data). 0 means the log is empty or not switched on.');}
 else R('result','See raw reply','No built-in explanation for opcode '+op+'.');
 return rows;}
export function statusText(s){if(s>=200&&s<300)return 'Request succeeded.';if(s>=300&&s<400)return 'Redirected elsewhere.';if(s===401||s===403)return 'Not allowed: login or permission needed.';if(s===404)return 'That path does not exist on the printer.';if(s===405)return 'The printer does not accept this method here.';if(s>=500)return 'The printer had an internal error.';return 'Problem with the request.'}
