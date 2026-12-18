// Direct (the page calls the printer itself) or Bridge (the page calls printer_postman.py).
// Direct is the default for a fresh install. The choice is remembered in localStorage.
const KEY='printerPostman.mode';
let memory=null; // used only if localStorage is unavailable
export function getMode(){
 if(memory)return memory;
 try{return localStorage.getItem(KEY)==='bridge'?'bridge':'direct'}catch(e){return 'direct'}
}
export function setMode(m){
 m=m==='bridge'?'bridge':'direct';
 try{localStorage.setItem(KEY,m)}catch(e){memory=m}
 return m;
}
export const isDirect=()=>getMode()==='direct';
