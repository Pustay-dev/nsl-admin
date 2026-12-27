// Společné odpovědi: účet, předvolby, měření.
const prefs = {};
export const rpc = {
  admin_whoami: () => ({ member: true, email: 'ukazka@example.cz', role: 'owner' }),
  admin_profile_get: () => ({ email: 'ukazka@example.cz', role: 'owner', name: 'Ukázka', avatar: null, prefs: {} }),
  admin_profile_save: () => null,
  admin_pref_get: ({ p_key }) => prefs[p_key] ?? null,
  admin_pref_set: ({ p_key, p_value }, { state }) => { (state.prefs ||= {})[p_key] = p_value; return null; },
  admin_usage_log: () => null, admin_usage_timing: () => null, admin_events_log: () => null, admin_feedback_add: () => 1,
  admin_push_key: () => null,
  admin_country_orders: () => ({}),
};
export const fn = {};
