// Zkrácený snímek živého katalogu stylů z 6. 12. 2026 (15 z 60 stylů, bez promptů). Tvar odpovídá RPC admin_styles.
// Jen pro mock režim: čísla jsou skutečná k datu snímku, ale neaktualizují se.
const SB = 'https://nfurbsycuufhfgfnaiej.supabase.co/storage/v1/object/public/';
const CDN = 'https://cdn.shopify.com/s/files/1/1019/7477/0008/files/';
const WEB = 'https://nechsenakreslit.cz/cdn/shop/t/64/assets/';

// variant: [id, name, status, audience, image, generated_7d, generated_total, orders, subject_type = 'human_pet', max_subjects = 3]
const v = ([id, name, status, audience, image, generated_7d, generated_total, orders, subject_type = 'human_pet', max_subjects = 3]) =>
  ({ id, name, status, audience, image, generated_7d, generated_total, orders, subject_type, max_subjects, max_photos: 3, uses_family_base: true });
// style: [id, name, status, collection, cover, created, { r7: [generated, orders], examples, ref, factory, tagline }, variants]
const s = ([id, name, status, collection, cover_url, created_at, x, variants]) => {
  const vs = variants.map(v);
  return { id, name, status, collection, cover_url, tagline: x.tagline || null, notes: null, sort: 0, created_at: created_at + 'T12:00:00+00:00', updated_at: '2026-11-25T11:40:00+00:00',
    examples_ready: x.examples || 0, has_reference: !!x.ref, factory: x.factory ? { status: x.factory } : null,
    generated_total: vs.reduce((a, b) => a + b.generated_total, 0), r7: { generated: x.r7[0], orders: x.r7[1] }, variants: vs };
};

export const COLLECTIONS = [['royal', 'Královské'], ['cartoon', 'Kreslené'], ['action', 'Filmové'], ['fantasy', 'Fantasy a pohádky'], ['adventure', 'Dobrodružné'], ['art', 'Umělecké'], ['occupations', 'Povolání']]
  .map(([id, label], i) => ({ id, label, sort: i, enabled: true }));
export const AUDIENCES = [['men', 'Pro muže', true], ['women', 'Pro ženy', true], ['couples', 'Pro pár', true], ['children', 'Pro děti', true], ['seniors', 'Pro starší', false], ['pets', 'Mazlíčci', true], ['family', 'Pro rodinu', true]]
  .map(([id, label, enabled]) => ({ id, label, enabled }));

export const STYLES = [
  ['royal', 'Jeho Veličenstvo', 'live', 'royal', CDN + 'nsl-royal-preview-balanced-v2.webp?v=1792589956', '2026-11-10', { r7: [3241, 115], examples: 6 }, [
    ['royal', 'Jeho Veličenstvo', 'live', 'men', CDN + 'nsl-royal-preview-balanced-v2.webp?v=1792589956', 327, 439, 18],
    ['queen', 'Královna', 'live', 'women', CDN + 'nsl-queen-example-v1.jpg?v=1792577888', 1798, 2195, 65],
    ['princess', 'Princezna', 'live', 'children', CDN + 'nsl-princess-example-v1.png?v=1792569996', 76, 109, 1],
    ['kralovsky-par', 'Královský pár', 'live', 'couples', WEB + 'nsl-v4-couple-720.webp?v=40598144561579703021794403770', 779, 1043, 44, 'human'],
    ['spolecna-koruna', 'Společná koruna', 'live', 'family', SB + 'style-examples/royal/033968d9-0819-4fa3-ba6d-849f50ff638e/display.jpg', 222, 267, 7],
    ['jeho-kralovska-chlupatost', 'Jeho královská chlupatost', 'live', 'pets', WEB + 'nsl-v4-pet-720.webp?v=19837485473565729821794403770', 39, 55, 0, 'pet'],
    ['royal-classic', 'Královský', 'hidden', 'men', CDN + 'nsl-landing-royal-preview.webp?v=1793179745', 0, 21, 0],
    ['kralovsky-pribeh', 'Královský příběh', 'hidden', 'couples', WEB + 'nsl-v4-catalog-example-royal-720.webp?v=165224937315332508741794403770', 0, 3, 0, 'human'],
  ]],
  ['herni-gangster', 'Gangster', 'live', 'cartoon', SB + 'style-previews/herni-gangster/c0a34ec6-e674-4cb4-a3b0-3fbabcd963f0.webp', '2026-11-09', { r7: [1522, 51], examples: 6, ref: true, factory: 'ready' }, [
    ['herni-gangster-men', 'Gangster', 'live', 'men', SB + 'style-assets/herni-gangster/herni-gangster-men/mwgcqmxm-1k034.webp', 204, 310, 9],
    ['herni-gangster-women', 'Gangster', 'live', 'women', SB + 'style-previews/herni-gangster/84141bb7-db7c-4ca6-b542-b7abda6acca3.webp', 1057, 1343, 33],
    ['herni-gangster-couples', 'Gangster', 'live', 'couples', SB + 'style-previews/herni-gangster/53712f31-63b4-49ca-bbf7-3f27097a0ac2.webp', 261, 335, 11],
  ]],
  ['filmova-hvezda', 'Filmová hvězda', 'live', 'occupations', CDN + 'nsl-silver-screen-preview-v1.webp?v=1792618801', '2026-11-10', { r7: [1135, 46], examples: 6, factory: 'published' }, [
    ['silver-screen', 'Filmové hvězdy', 'live', 'couples', CDN + 'nsl-silver-screen-preview-v1.webp?v=1792618801', 809, 1094, 35],
    ['filmova-hvezda-women', 'Filmová hvězda', 'live', 'women', SB + 'style-previews/filmova-hvezda/ae59a402-268f-47b8-931a-550599a37ae8.webp', 326, 445, 15],
  ]],
  ['olympian-goddess', 'Bohyně Olympu', 'live', 'adventure', CDN + 'nsl-olympian-goddess-preview-v1.webp?v=1792618772', '2026-11-12', { r7: [933, 13] }, [
    ['olympian-goddess', 'Bohyně Olympu', 'live', 'women', CDN + 'nsl-olympian-goddess-preview-v1.webp?v=1792618772', 877, 1146, 19],
    ['olympian-god', 'Bůh Olympu', 'live', 'men', SB + 'style-assets/portrait-drafts-2026-11-25/olympian-god-8a0ae665249a6a71.webp', 56, 71, 0, 'human', 1],
  ]],
  ['viking', 'Krev Vikingů', 'live', 'adventure', CDN + 'nsl-viking-example-v1.png?v=1792569971', '2026-11-10', { r7: [695, 19] }, [
    ['viking-classic', 'Viking', 'live', 'men', CDN + 'nsl-landing-viking-preview.webp?v=1793179757', 186, 260, 5],
    ['viking', 'Viking', 'live', 'women', CDN + 'nsl-viking-example-v1.png?v=1792569971', 331, 457, 10],
    ['rodina-ze-severu', 'Rodina ze severu', 'live', 'family', WEB + 'nsl-v4-family-720.webp?v=175118297151157206571794403770', 153, 212, 4],
    ['vikingska-partacka', 'Vikingská parťačka', 'live', 'pets', WEB + 'nsl-v4-catalog-viking-720.webp?v=162370092210630911081794403770', 25, 29, 1],
  ]],
  ['renesancni-atelier', 'Renesanční ateliér', 'live', 'royal', CDN + 'nsl-landing-renaissance-preview.webp?v=1793179778', '2026-11-10', { r7: [685, 15] }, [
    ['renaissance', 'Renesanční', 'live', 'women', CDN + 'nsl-landing-renaissance-preview.webp?v=1793179778', 659, 885, 18],
    ['spolu-v-renesanci', 'Spolu v renesanci', 'live', 'pets', WEB + 'nsl-sales-style-renaissance-720.webp?v=5393791994307656771794403770', 26, 35, 1],
  ]],
  ['parta-k-popukani', 'Parta k popukání', 'live', 'cartoon', SB + 'style-assets/portrait-drafts-2026-11-24/parta-k-popukani-9650c0aa953aba1e.webp', '2026-11-24', { r7: [594, 14], tagline: 'Poznáte se na první pohled. Jen úsměvy budou o pořádný kus větší.' }, [
    ['parta-k-popukani-couples', 'Ve dvou k popukání', 'live', 'couples', SB + 'style-assets/portrait-drafts-2026-11-25/parta-k-popukani-couples-86ef481d27a1340e.webp', 101, 124, 0, 'human_pet', 2],
    ['parta-k-popukani-family', 'Parta k popukání', 'live', 'family', SB + 'style-assets/portrait-drafts-2026-11-24/parta-k-popukani-9650c0aa953aba1e.webp', 60, 91, 2, 'human_pet', 5],
    ['parta-k-popukani-men', 'Karikatura pro něj', 'live', 'men', SB + 'style-assets/portrait-drafts-2026-11-25/parta-k-popukani-men-ed598921a7017f07.webp', 63, 89, 4, 'human_pet', 1],
    ['parta-k-popukani-pets', 'Mazlíček k popukání', 'live', 'pets', SB + 'style-assets/portrait-drafts-2026-11-25/parta-k-popukani-pets-29c8cacee05ac380.webp', 8, 8, 0],
    ['parta-k-popukani-women', 'Karikatura pro ni', 'live', 'women', SB + 'style-assets/portrait-drafts-2026-11-25/parta-k-popukani-women-b713985a9f6f50df.webp', 362, 451, 12, 'human_pet', 1],
    ['parta-k-popukani-children', 'Malí šprýmaři', 'draft', 'children', SB + 'style-assets/portrait-drafts-2026-11-24/parta-k-popukani-9650c0aa953aba1e.webp', 0, 0, 0],
  ]],
  ['pekelna-kancelar', 'Pekelná kancelář', 'live', 'action', SB + 'style-assets/ceske-motivy/generated-v1/pekelna-kancelar.jpg', '2026-11-21', { r7: [512, 11] }, [
    ['pekelna-kancelar-couples', 'Pekelná kancelář', 'live', 'couples', SB + 'style-assets/portrait-drafts-2026-11-25/pekelna-kancelar-couples-05d14d34fbe932a2.webp', 66, 105, 4, 'human', 6],
    ['pekelna-kancelar-men', 'S čerty...', 'live', 'men', SB + 'style-assets/ceske-motivy/generated-v1/pekelna-kancelar.jpg', 86, 109, 3, 'human', 6],
    ['pekelna-kancelar-women', 'Pekelná kancelář', 'live', 'women', SB + 'style-assets/portrait-drafts-2026-11-25/pekelna-kancelar-women-6bba23a2507b5d10.webp', 327, 386, 6, 'human', 6],
    ['pekelna-kancelar-children', 'Pekelná kancelář', 'live', 'children', SB + 'style-assets/portrait-drafts-2026-11-25/pekelna-kancelar-children-be823f120fd10b94.webp', 33, 35, 1, 'human'],
    ['pekelna-kancelar-family', 'Pekelná kancelář', 'draft', 'family', SB + 'style-assets/portrait-drafts-2026-11-25/pekelna-kancelar-family-e575673d105f5523.webp', 0, 0, 0, 'human_pet', 6],
  ]],
  ['panstvi-cerne-veze', 'Panství černé věže', 'live', 'fantasy', SB + 'style-previews/panstvi-cerne-veze/2ed21417-f094-4008-b417-dd18bf8a9e77.webp', '2026-11-10', { r7: [394, 11], examples: 6, ref: true, factory: 'needs_review' }, [
    ['panstvi-cerne-veze-men', 'Panství černé věže', 'live', 'men', SB + 'style-previews/panstvi-cerne-veze/2ed21417-f094-4008-b417-dd18bf8a9e77.webp', 79, 110, 0],
    ['panstvi-cerne-veze-women', 'Panství černé věže', 'live', 'women', SB + 'style-previews/panstvi-cerne-veze/1f0d2490-6643-40ab-b73f-159a9f129784.webp', 117, 165, 5],
    ['panstvi-cerne-veze-couples', 'Panství černé věže', 'live', 'couples', SB + 'style-previews/panstvi-cerne-veze/35ce59fb-9069-4bc9-b271-a2c4c173749f.webp', 161, 249, 9],
    ['panstvi-cerne-veze-children', 'Panství černé věže', 'live', 'children', SB + 'style-previews/panstvi-cerne-veze/9e50e2b2-e285-484e-9582-65e4f82ed697.webp', 8, 16, 0],
    ['panstvi-cerne-veze-pets', 'Panství černé věže', 'live', 'pets', SB + 'style-previews/panstvi-cerne-veze/67700b1f-4e47-4be5-a8a3-26b265039161.webp', 9, 15, 0],
    ['panstvi-cerne-veze-family', 'Panství černé věže', 'live', 'family', SB + 'style-previews/panstvi-cerne-veze/8d9e3e27-58eb-4b6f-9c84-073ea1f6af4f.webp', 20, 30, 1],
  ]],
  ['forest-mage', 'Lesní čarodějka', 'live', 'fantasy', CDN + 'nsl-forest-mage-preview-v1.webp?v=1792618762', '2026-11-12', { r7: [387, 8] }, [
    ['forest-mage', 'Lesní čarodějka', 'live', 'women', CDN + 'nsl-forest-mage-preview-v1.webp?v=1792618762', 387, 509, 8],
  ]],
  ['golem', 'Golem', 'live', 'fantasy', SB + 'style-assets/ceske-motivy/generated-v1/golem.jpg', '2026-11-21', { r7: [11, 0], ref: true }, [
    ['golem-men', 'Pražský Golem', 'live', 'men', SB + 'style-assets/ceske-motivy/generated-v1/golem.jpg', 11, 14, 0, 'human', 6],
    ['golem-women', 'Golem', 'draft', 'women', SB + 'style-assets/ceske-motivy/generated-v1/golem.jpg', 0, 0, 0, 'human', 6],
  ]],
  ['zimni-pohadka', 'Zimní pohádka', 'live', 'action', SB + 'style-assets/portrait-drafts-2026-11-24/zimni-pohadka-4a03385878e8ebff.webp', '2026-11-21', { r7: [0, 0], tagline: 'Tři oříšky, zasněžený les a zimní portrét jako z české filmové pohádky.' }, [
    ['zimni-pohadka-children', 'Zimní pohádka', 'draft', 'children', SB + 'style-assets/portrait-drafts-2026-11-24/zimni-pohadka-4a03385878e8ebff.webp', 0, 0, 0, 'human', 6],
    ['zimni-pohadka-couples', '3 oříšky před plesem', 'review', 'couples', SB + 'style-assets/portrait-drafts-2026-11-24/zimni-pohadka-4a03385878e8ebff.webp', 0, 9, 0, 'human', 6],
    ['zimni-pohadka-family', '3 oříšky před plesem', 'review', 'women', SB + 'style-assets/portrait-drafts-2026-11-24/zimni-pohadka-4a03385878e8ebff.webp', 0, 31, 0, 'human', 6],
  ]],
  ['rostak-na-provazku', 'Rošťák na provázku', 'draft', 'cartoon', SB + 'style-assets/ceske-motivy/generated-v1/rostak-na-provazku.jpg', '2026-11-21', { r7: [0, 0], ref: true }, [
    ['rostak-na-provazku-children', 'Rošťák na provázku', 'draft', 'children', SB + 'style-assets/ceske-motivy/generated-v1/rostak-na-provazku.jpg', 0, 0, 0, 'human', 6],
  ]],
  ['rodinny-animak', 'Rodinný animák', 'draft', 'cartoon', SB + 'style-previews/rodinny-animak/68691516-ea00-414d-a97f-1e96ffa3de0b.webp', '2026-11-10', { r7: [0, 0], examples: 6, ref: true, factory: 'published' }, [
    ['rodinny-animak-children', 'Rodinný animák', 'review', 'children', SB + 'style-previews/rodinny-animak/68691516-ea00-414d-a97f-1e96ffa3de0b.webp', 0, 5, 0],
    ['rodinny-animak-family', 'Rodinný animák', 'review', 'family', SB + 'style-previews/rodinny-animak/073a7f70-9db9-452f-a8eb-ad8a88c3bde1.webp', 0, 9, 0],
  ]],
  ['veterani-na-cestach', 'Veteráni na cestách', 'draft', 'fantasy', SB + 'style-assets/portrait-drafts-2026-11-24/veterani-na-cestach-a6d02a0920b8b2b0.webp', '2026-11-21', { r7: [0, 0], tagline: 'Obnošené kabáty, kouzelné drobnosti a dobrá nálada na cestě za dalším dobrodružstvím.' }, [
    ['veterani-na-cestach-family', 'Veteráni na cestách', 'draft', 'family', SB + 'style-assets/portrait-drafts-2026-11-24/veterani-na-cestach-a6d02a0920b8b2b0.webp', 0, 0, 0, 'human', 6],
  ]],
].map(s);
