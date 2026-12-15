// Styly editor: variants of one style as 2:3 cards, "Na webu / Skrýt" for the style and each variant, and a new
// card image (pick one of the bot's test portraits or upload a file; cropped to 2:3 WebP in the browser).
// Writes go through the same guarded RPCs as the current admin (admin_style_save / admin_variant_save, role editor).
// Prompts are not edited here: a prompt change goes through a test first (style bot / Style Director).
import { ui, set, toast, confirm } from '../ui.js';
import { esc, num } from '../format.js';
import { icon } from '../icons.js';
import { data } from '../data/index.js';
import { use, reload } from '../remote.js';

const busy = new Set();
const RAW = { live: 'na webu', review: 'k posouzení', draft: 'rozpracovaná', hidden: 'skrytá', retired: 'vyřazená' };
const TONE = { live: 'ok', review: 'warn', draft: 'warn', hidden: 'neutral', retired: 'neutral' };
const img = (src, alt = '') => (src && /^https:\/\//.test(src) ? `<img src="${esc(src)}" alt="${esc(alt)}" loading="lazy" decoding="async">` : '');
export const canEdit = () => !!data.variantSave;

// the bot's finished test portraits of one variant (newest first), usable as its card image
function testShots(variantId) {
  if (!data.styleBotList) return [];
  const r = use('style-bot', data.styleBotList), out = [];
  for (const p of r.data || []) for (const t of p.tests || []) if (t.variant_id === variantId && t.status === 'done')
    for (const s of t.slots || []) if (s.ok && s.path && !out.includes(s.path)) out.push(s.path);
  return out.slice(0, 9);
}
function shot(path, v) {
  const r = use('sbimg:' + path, () => data.signed(path, 'prompt-tests'));
  return r.data ? `<button type="button" class="var-shot" data-act="se-use" data-arg="${esc(v.id)}" data-path="${esc(path)}" title="Použít jako náhled">${img(r.data, 'Testovací portrét')}</button>` : '<span class="var-shot is-empty"></span>';
}

export function styleToggle(x) {
  if (!canEdit() || x.status === 'retired') return '';
  const on = x.status === 'live';
  return `<button type="button" class="btn ${on ? '' : 'btn-primary'}" data-act="se-style" data-arg="${esc(x.id)}" data-v="${on ? 'hidden' : 'live'}" ${busy.has(x.id) ? 'disabled' : ''}>${icon(on ? 'eye' : 'check', 18)}${on ? 'Skrýt z webu' : 'Zveřejnit na webu'}</button>`;
}

export function variantsBlock(x, aud) {
  const pick = ui.f.stylePick;
  const cards = x.variants.filter(v => v.status !== 'retired').map(v => {
    const on = v.status === 'live', b = busy.has(v.id), shots = pick === v.id ? testShots(v.id) : [];
    return `<article class="var-card${on ? '' : ' is-off'}" data-el="varianta-${esc(v.id)}">
      <div class="var-art">${img(v.image, 'Náhled varianty ' + v.name) || `<span class="muted small">bez náhledu</span>`}<span class="badge ${TONE[v.status] || 'neutral'}">${esc(RAW[v.status] || v.status)}</span></div>
      <div class="var-body"><b class="trunc">${esc(v.name)}</b><span class="muted tiny">${esc(aud[v.audience] || v.audience)} · ${num(v.generated_7d)} portrétů / 7 dní · ${num(v.orders)} obj.</span>
        ${canEdit() ? `<div class="var-acts">
          <button type="button" class="btn btn-sm ${on ? '' : 'btn-primary'}" data-act="se-var" data-arg="${esc(v.id)}" data-v="${on ? 'hidden' : 'live'}" ${b ? 'disabled' : ''}>${on ? 'Skrýt' : 'Na web'}</button>
          <button type="button" class="btn btn-sm btn-quiet" data-act="se-pick" data-arg="${esc(v.id)}" aria-expanded="${pick === v.id}" ${b ? 'disabled' : ''}>Změnit náhled</button></div>` : ''}
        <details class="var-prompt"><summary class="tiny">Prompt varianty${v.uses_family_base ? ' (+ prompt stylu)' : ' (samostatný)'}</summary><p class="tiny">${esc(v.prompt || '—')}</p></details>
      </div>
      ${pick === v.id ? `<div class="var-picker">
        <p class="small">Nový náhled ${b ? '<span class="muted">(ukládám…)</span>' : ''}: vyberte testovací portrét nebo nahrajte obrázek. Ořízne se na 2:3.</p>
        ${shots.length ? `<div class="var-shots">${shots.map(s => shot(s, v)).join('')}</div>` : '<p class="muted tiny">Pro tuhle variantu zatím nejsou testovací portréty.</p>'}
        <label class="btn btn-sm">${icon('plus', 16)}Nahrát obrázek<input class="sr" type="file" accept="image/jpeg,image/png,image/webp" data-change="se-file" data-arg="${esc(v.id)}" ${b ? 'disabled' : ''}></label>
      </div>` : ''}
    </article>`;
  }).join('');
  return `<div><p class="section-title">Varianty podle publika</p><div class="var-grid">${cards}</div>
    <p class="muted tiny">Zákazník vidí jen varianty „na webu“ u stylu, který je na webu. Změna se na webu projeví do pár minut, téma se nepublikuje.</p></div>`;
}

const findStyle = id => use('styles', data.styles).data?.styles.find(s => s.id === id);
const findVar = id => { for (const s of use('styles', data.styles).data?.styles || []) { const v = s.variants.find(v => v.id === id); if (v) return [s, v]; } return []; };

// any image → 2:3 WebP (1000×1500, centre crop slightly above the middle where faces usually are)
async function to23(blob) {
  const bmp = await createImageBitmap(blob), W = 1000, H = 1500;
  const scale = Math.max(W / bmp.width, H / bmp.height), w = bmp.width * scale, h = bmp.height * scale;
  const c = document.createElement('canvas'); c.width = W; c.height = H;
  c.getContext('2d').drawImage(bmp, (W - w) / 2, Math.min(0, Math.max(H - h, (H - h) * 0.35)), w, h);
  return new Promise((res, rej) => c.toBlob(b => (b ? res(b) : rej(new Error('Obrázek se nepodařilo převést.'))), 'image/webp', 0.86));
}

async function setImage(variantId, blob) {
  const [s, v] = findVar(variantId); if (!v) return;
  busy.add(variantId); set({});
  try {
    const url = await data.styleImageUpload(await to23(blob), variantId);
    await data.variantSave({ id: v.id, image: url, expected_updated_at: v.updated_at });
    ui.f.stylePick = null; toast('Náhled uložen. Na webu do pár minut.'); reload('styles');
  } catch (err) { toast(err.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 8000 }); }
  finally { busy.delete(variantId); set({}); }
}

export const editActs = {
  'se-pick': el => { ui.f.stylePick = ui.f.stylePick === el.dataset.arg ? null : el.dataset.arg; set({}); },
  'se-use': async el => {
    try { const url = await data.signed(el.dataset.path, 'prompt-tests'); const r = await fetch(url); if (!r.ok) throw new Error('Obrázek se nepodařilo stáhnout.'); await setImage(el.dataset.arg, await r.blob()); }
    catch (err) { toast(err.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert' }); }
  },
  'se-file': async el => { const f = el.files?.[0]; el.value = ''; if (!f) return; if (f.size > 15_000_000) return toast('Soubor je větší než 15 MB.', { tone: 'warn', ico: 'alert' }); await setImage(el.dataset.arg, f); },
  'se-var': async el => {
    const [s, v] = findVar(el.dataset.arg), live = el.dataset.v === 'live'; if (!v) return;
    if (live && !v.image) return toast('Varianta nemá náhled. Nejdřív nastavte náhled.', { tone: 'warn', ico: 'alert', ms: 7000 });
    const lastLive = !live && s.status === 'live' && s.variants.filter(x => x.status === 'live').length === 1;
    const ok = await confirm(live
      ? { title: `Dát „${v.name}“ na web?`, ok: 'Na web', body: `<p>Zákazníci ji uvidí do pár minut${s.status === 'live' ? '' : ', až bude na webu i styl ' + esc(s.name)}.</p>${v.status !== 'hidden' ? '<p class="muted small">Varianta zatím neprošla kontrolou. Doporučuji ji nejdřív otestovat.</p>' : ''}` }
      : { title: `Skrýt „${v.name}“ z webu?`, ok: 'Skrýt', tone: 'danger', body: `<p>Zákazníci ji přestanou vidět. Jde kdykoli vrátit.</p>${lastLive ? `<p class="muted small">Je to poslední varianta na webu: styl ${esc(s.name)} tím z webu zmizí.</p>` : ''}` });
    if (!ok) return;
    busy.add(v.id); set({});
    try { await data.variantSave({ id: v.id, status: live ? 'live' : 'hidden', expected_updated_at: v.updated_at }); toast(live ? 'Varianta je na webu.' : 'Varianta skryta.'); reload('styles'); }
    catch (err) { toast(err.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 8000 }); }
    finally { busy.delete(v.id); set({}); }
  },
  'se-style': async el => {
    const s = findStyle(el.dataset.arg), live = el.dataset.v === 'live'; if (!s) return;
    const lv = s.variants.filter(v => v.status === 'live');
    if (live && !lv.some(v => v.image)) return toast('Styl nemá žádnou variantu na webu s náhledem. Nejdřív dejte na web aspoň jednu variantu.', { tone: 'warn', ico: 'alert', ms: 8000 });
    const ok = await confirm(live
      ? { title: `Zveřejnit styl ${s.name}?`, ok: 'Zveřejnit', body: `<p>Na webu se objeví s ${lv.length === 1 ? '1 variantou' : lv.length + ' variantami'} do pár minut.</p>` }
      : { title: `Skrýt styl ${s.name} z webu?`, ok: 'Skrýt', tone: 'danger', body: '<p>Zákazníci ho přestanou vidět. Data, varianty i náhledy zůstanou, jde kdykoli vrátit.</p>' });
    if (!ok) return;
    busy.add(s.id); set({});
    try { await data.styleSave({ id: s.id, status: live ? 'live' : 'hidden', expected_updated_at: s.updated_at }); toast(live ? 'Styl je na webu.' : 'Styl skryt.'); reload('styles'); }
    catch (err) { toast(err.message || 'Nepovedlo se.', { tone: 'warn', ico: 'alert', ms: 8000 }); }
    finally { busy.delete(s.id); set({}); }
  },
};
