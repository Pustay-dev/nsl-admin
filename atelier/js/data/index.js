// One interface, three implementations. Screens never import an implementation directly.
//   session(), signIn(email, password), verifyTotp(code), signOut()
//   styles()            -> { collections, audiences, styles }           (shape of RPC admin_styles)
//   styleRecent(days)   -> { [styleId]: { generated, orders } }         (shape of RPC admin_style_recent)
//   overview()          -> production + support summary (see artifact.js SQL.overview)
//   orders()            -> [{ id, cislo, vytvoreno, polozek, stavy[], hold, duvod, s_gls, predano, uprava, zeme, platby[] }]
//   order(id)           -> { objednavka, polozky[], historie[], hold_shopify, shopify_sync[], zpravy[] }
//   inbox()             -> [{ id, kdy, predmet, uryvek, stav, objednavka, od, koncept }]
//   message(id)         -> { predmet, kdy, stav, objednavka, od, text_zakaznika, koncepty[], vlakno[] }
//   ask(messages, opts) -> { text }   Claude with the tools given in opts.tools; null when not available
import { DATA } from '../config.js';
export const mode = DATA;
export const data = await (DATA === 'api' ? import('./api.js') : DATA === 'artifact' ? import('./artifact.js') : import('./mock.js'));
