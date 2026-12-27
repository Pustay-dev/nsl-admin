// Účet: žádosti o přístup (vidí jen vlastník).
export const rpc = {
  admin_access_requests: (_, { state }) => (state.pristupy ||= [{ user_id: '20000000-0000-4000-8000-000000000001', email: 'nova.kolegyne.s.dlouhou.adresou@velmidlouhadomena-ukazka.example.cz', note: 'Podpora o víkendech, píše Tomáš Ukázka', at: new Date().toISOString() }]),
  admin_access_resolve: ({ p_user, p_user_id }, { state }) => { state.pristupy = (state.pristupy || []).filter(r => r.user_id !== (p_user ?? p_user_id)); return null; },
};
export const fn = {};
