// Public values only. The publishable key is designed to ship to browsers;
// every admin capability is enforced server-side (allowlist + MFA/aal2 + role).
export const SUPABASE_URL = 'https://nfurbsycuufhfgfnaiej.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_RB9ObHXkF_4p4Kc8VMGhhw_wg-nvzyW';
export const FUNCTIONS = SUPABASE_URL + '/functions/v1';
export const SHOP_URL = 'https://nechsenakreslit.cz';
export const VERSION = '2.1.0';

// Staging = any non-production host (test domain, github.io staging repo, localhost). Production is admin.pustay.cz and the
// pustay-dev.github.io/nsl-admin/ mirror. Staging shows an amber banner; both use the same database.
export const STAGING = !(location.hostname === 'admin.pustay.cz' || (location.hostname === 'pustay-dev.github.io' && /^\/nsl-admin(\/|$)/.test(location.pathname)));

// Microsoft Clarity (heatmaps + recordings). Public project id, same one the theme loads (Theme settings → Analytika (CX)).
// ASSUMPTION: Clarity's setup e-mail of 3 Dec named another project (zeie600yw8); confirm which one collects data.
export const CLARITY_ID = 'zeieyznfek';
// The one-page funnel went live around Black Friday; earlier numbers are from the old flow and mislead. ASSUMPTION: 27 Nov 2026.
export const FUNNEL_SINCE = '2026-11-27';
