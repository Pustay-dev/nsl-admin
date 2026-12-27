// Barva celé plochy podle druhu práce a režim „jen jeden úkol“ (vzhled Jedna po druhé, css/jedna.css).
// Barvy jsou jen v CSS, tady se vybírá jejich jméno. Proužek prohlížeče na telefonu má stejnou barvu.
const POLE = {
  prace: 'start', firma: 'firma', objednavky: 'obj', zakaznici: 'obj', inbox: 'zprava', chat: 'zprava', varka: 'portret', zed: 'portret', navrhy: 'portret', styly: 'portret',
  tisk: 'tisk', gls: 'zasilka', tuzka: 'zasilka', dnes: 'start', finance: 'firma', kalendar: 'firma', 'zpetna-vazba': 'adresa', videa: 'adresa', mini: 'adresa',
  provoz: 'obj', kukatko: 'obj', zalohy: 'obj',
};
const h = document.documentElement;
export function nastav(id, pole, ukol) {
  const p = pole || POLE[id] || 'start';
  if (h.dataset.pole !== p) { h.dataset.pole = p; document.querySelector('meta[name="theme-color"]')?.setAttribute('content', getComputedStyle(h).getPropertyValue('--pole').trim()); }
  if (ukol) h.dataset.rezim = 'ukol'; else delete h.dataset.rezim;
}
