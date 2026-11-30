import { html, useRef, useState } from '../ui.js';
import { sb } from '../api.js';
import { FUNCTIONS, SUPABASE_KEY } from '../config.js';
import { toast, useStore } from '../store.js';

export function CustomerEmailExport() {
  const role = useStore(s => s.role);
  const [busy, setBusy] = useState(false);
  const inFlight = useRef(false);
  if (role !== 'owner' && role !== 'editor') return null;

  const download = async () => {
    if (inFlight.current) return;
    inFlight.current = true;
    setBusy(true);
    try {
      const {data:{session}} = await sb().auth.getSession();
      if (!session) throw new Error('ACCESS_DENIED');
      const response = await fetch(FUNCTIONS + '/customer-email-export', {
        method:'POST', headers:{apikey:SUPABASE_KEY, authorization:'Bearer ' + session.access_token}, cache:'no-store',
      });
      if (response.status === 401 || response.status === 403) throw new Error('ACCESS_DENIED');
      if (!response.ok || !response.headers.get('Content-Type')?.includes('spreadsheetml')) throw new Error('EXPORT_UNAVAILABLE');
      const file = await response.blob();
      const date = new Intl.DateTimeFormat('sv-SE',{timeZone:'Europe/Prague'}).format(new Date());
      const url = URL.createObjectURL(file);
      const link = document.createElement('a');
      link.href = url;
      link.download = `Nech-se-nakreslit-emaily-${date}.xlsx`;
      document.body.append(link);
      link.click();
      link.remove();
      setTimeout(() => URL.revokeObjectURL(url), 10000);
      if (response.headers.get('X-Export-Sources') === 'local') {
        toast('Stažena galerie a objednávky. Shopify se nepodařilo načíst.', 'warn', 8500);
      } else {
        toast('Export e-mailů stažen.');
      }
    } catch (error) {
      toast(error.message === 'ACCESS_DENIED' ? 'Přihlas se s ověřením MFA jako majitel nebo editor.' : 'Export se nepodařil. Zkus to znovu.', 'err');
    } finally {
      inFlight.current = false;
      setBusy(false);
    }
  };
  return html`<button class="btn sm" type="button" disabled=${busy} onClick=${download}
    title="Stáhnout všechny e-mailové kontakty a jejich stav souhlasu do Excelu">
    ${busy ? 'Připravuji export…' : 'Export e-mailů'}</button>`;
}
