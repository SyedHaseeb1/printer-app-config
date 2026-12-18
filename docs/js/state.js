// Shared helpers and the small amount of mutable app state.
export const $=s=>document.querySelector(s);
export const esc=s=>String(s).replace(/[&<>"]/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;'}[c]));
/* S holds what the single-file original kept in globals. */
export const S={loggedFor:'',rid:0,fill:null,D:null,tk:null,render:()=>{}};
export const hist=[];
