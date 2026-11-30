import { html, useEffect, useLoad, useState } from '../ui.js';
import { rpc, sb } from '../api.js';
import { toast, useStore } from '../store.js';

const bucket = 'customer-reference-media';
const blank = () => ({id: crypto.randomUUID(), revision: 0, display_name: '', quote: '', permission_at: '', photo_path: '', position: 100});

async function previewImage(file) {
  const image = await createImageBitmap(file);
  try {
    const scale = Math.min(1, 1000 / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    canvas.getContext('2d').drawImage(image, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', 0.85));
    if (!blob || blob.type !== 'image/webp' || blob.size > 2_000_000) throw new Error('REFERENCE_MEDIA_INVALID');
    return blob;
  } finally {
    image.close();
  }
}

function ReferencePreview({entry, media}) {
  const [url, setUrl] = useState(null);
  useEffect(() => {
    let active = true, allocated;
    setUrl(null);
    const load = media ? Promise.resolve({data:media}) : entry.photo_path
      ? sb().storage.from(bucket).download(entry.photo_path) : Promise.resolve({});
    load.then(({data}) => {
      if (!active || !data) return;
      allocated = URL.createObjectURL(data);
      setUrl(allocated);
    }).catch(() => {});
    return () => { active = false; if (allocated) URL.revokeObjectURL(allocated); };
  }, [entry.photo_path, media]);
  return html`<figure class="card" style="margin:8px 0">
    ${url && html`<img src=${url} alt="" style="max-width:100%;max-height:240px;object-fit:contain"/>`}
    <blockquote>${entry.quote}</blockquote><figcaption>${entry.display_name}</figcaption>
  </figure>`;
}

export function CustomerReferences() {
  const role = useStore(s => s.role);
  const canEdit = role === 'owner' || role === 'editor';
  const {data, error, reload} = useLoad(() => rpc('admin_customer_references'));
  const [entry, setEntry] = useState(null), [preview, setPreview] = useState(null), [media, setMedia] = useState(null);
  const [busy, setBusy] = useState(false);
  const update = (key, value) => setEntry(row => ({...row,[key]:value}));
  const start = row => { setMedia(null); setEntry(row); setPreview(null); };
  const upload = async (file) => {
    if (!file) return;
    setBusy(true);
    try { setMedia(await previewImage(file)); }
    catch { toast('Fotku se nepodařilo připravit.', 'err'); }
    finally { setBusy(false); }
  };
  const save = async (row, action, values) => {
    if (busy) return;
    setBusy(true);
    try {
      if (action === 'edit' && media) {
        const key = row.id + '/' + crypto.randomUUID() + '.webp';
        const result = await sb().storage.from(bucket).upload(key, media, {contentType:'image/webp'});
        if (result.error) throw result.error;
        values = {...values,photo_path:key};
      }
      await rpc('admin_customer_reference_save', {p_id:row.id,p_revision:row.revision,p_action:action,p_values:values});
      if (action === 'edit') start(null);
      reload(true);
      toast('Uloženo');
    } catch (err) {
      toast(err.code === 'EDIT_CONFLICT' ? 'Záznam se mezitím změnil. Obnov seznam.' : 'Změnu se nepodařilo uložit.', 'err');
    } finally { setBusy(false); }
  };
  return html`<section class="card"><h3>Zákaznické reference</h3>
    ${error && html`<p class="amber">Reference se nepodařilo načíst.</p>`}
    ${!error && !data && html`<p role="status">Načítám reference…</p>`}
    ${data && !data.length && html`<p>Zatím nejsou přidané žádné nové reference.</p>`}
    ${canEdit && html`<button class="btn sm" disabled=${busy} onClick=${() => start(blank())}>Přidat referenci</button>`}
    ${entry && html`<form class="col" style="gap:8px" onSubmit=${e => { e.preventDefault(); save(entry,'edit',entry); }}>
      <label class="f">Veřejné jméno nebo přezdívka<input class="in" required maxlength="80" value=${entry.display_name} onInput=${e => update('display_name',e.target.value)}/></label>
      <label class="f">Text recenze<textarea class="in" required maxlength="1200" value=${entry.quote} onInput=${e => update('quote',e.target.value)}></textarea></label>
      <label class="f">Datum souhlasu se zveřejněním<input class="in" type="date" value=${entry.permission_at || ''} onInput=${e => update('permission_at',e.target.value)}/></label>
      <label class="f">Fotografie určená ke zveřejnění<input type="file" accept="image/png,image/jpeg,image/webp" onChange=${e => upload(e.target.files[0])}/></label>
      ${(entry.photo_path || media) && html`<button class="btn sm" type="button" onClick=${() => {setMedia(null);update('photo_path','');}}>Odebrat fotku</button>`}
      <${ReferencePreview} entry=${entry} media=${media}/>
      <p class="small dim">Po uložení změn se reference skryje do dalšího schválení. Do veřejného textu nepatří kontaktní údaje.</p>
      <div class="row"><button class="btn primary" disabled=${busy}>Uložit</button><button class="btn ghost" type="button" onClick=${() => start(null)}>Zavřít</button></div>
    </form>`}
    ${(data || []).map(row => html`<div class="req" key=${row.id} style="flex-wrap:wrap;gap:6px">
      <span class="grow"><b>${row.display_name}</b><span class="tiny dim" style="display:block">${row.visible ? 'Zobrazeno' : 'Skryto'} · ${row.approved ? 'Schváleno' : 'Čeká na schválení'} · ${row.permission_at ? 'Souhlas ' + row.permission_at : 'Bez souhlasu'}</span></span>
      <button class="btn sm" onClick=${() => setPreview(preview === row.id ? null : row.id)}>Náhled</button>
      ${canEdit && html`
        <form class="row" onSubmit=${e => {e.preventDefault(); save(row,'position',{position:Number(new FormData(e.currentTarget).get('position'))});}}>
          <label class="small">Pořadí <input class="in" name="position" type="number" min="0" max="100000" required defaultValue=${row.position} style="width:75px"/></label>
          <button class="btn sm" disabled=${busy}>Uložit pořadí</button>
        </form>
        <button class="btn sm" disabled=${busy} onClick=${() => start(row)}>Upravit</button>
        ${!row.approved && html`<button class="btn sm" disabled=${busy} onClick=${() => save(row,'approve',{})}>Schválit</button>`}
        <button class="btn sm" disabled=${busy || (!row.visible && (!row.approved || !row.permission_at))}
          onClick=${() => save(row,row.visible?'hide':'show',{})}>${row.visible ? 'Skrýt' : 'Zobrazit'}</button>`}
      ${preview === row.id && html`<div style="width:100%"><${ReferencePreview} entry=${row}/></div>`}
    </div>`)}
  </section>`;
}
