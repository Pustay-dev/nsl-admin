// Studio's own drawings: generated portrait previews (stand-ins for customer portraits) and quiet line illustrations.
let uid = 0;
const INK = '#1D1630';

export const STYLE_LOOK = {
  akvarel: { bg: ['#E6F0FB', '#F6E9F3'], stroke: 0 },
  pop: { bg: ['#FFE16B', '#FF8FB1'], stroke: 2.4, dots: true },
  linie: { bg: ['#FBF8F1', '#FBF8F1'], stroke: 1.6, line: true },
  pastel: { bg: ['#EDE6FF', '#FCE8DF'], stroke: 0 },
  komiks: { bg: ['#BFE6FF', '#E3F4FF'], stroke: 3, burst: true },
  olej: { bg: ['#5B3B2E', '#C9925C'], stroke: 0, rich: true },
  foto: { bg: ['#D9D6DE', '#C7C3CD'], stroke: 0 },
};

const shade = (hex, k) => { // k<0 darker, k>0 lighter
  const n = parseInt(hex.slice(1), 16); let r = n >> 16, g = (n >> 8) & 255, b = n & 255;
  const f = v => Math.round(k < 0 ? v * (1 + k) : v + (255 - v) * k);
  return '#' + [f(r), f(g), f(b)].map(v => Math.max(0, Math.min(255, v)).toString(16).padStart(2, '0')).join('');
};

function person(p, L, x = 60, s = 1) {
  const st = L.stroke ? `stroke="${INK}" stroke-width="${L.stroke / s}" stroke-linejoin="round"` : '';
  const fill = c => (L.line ? '#FBF8F1' : L.rich ? shade(c, -0.12) : c);
  const hair = fill(p.hair), skin = fill(p.skin), cloth = fill(p.cloth);
  const back = p.hairStyle === 'long' ? `<path d="M36 70c0-22 10-34 24-34s24 12 24 34v34c-6 4-14 6-24 6s-18-2-24-6z" fill="${hair}" ${st}/>` : '';
  const top = {
    short: `<path d="M38 66c0-18 9-28 22-28s22 10 22 28c-4-8-12-12-22-12s-18 4-22 12z" fill="${hair}" ${st}/>`,
    long: `<path d="M37 68c0-19 9-30 23-30s23 11 23 30c-6-10-14-15-23-15s-17 5-23 15z" fill="${hair}" ${st}/>`,
    bun: `<circle cx="60" cy="38" r="9" fill="${hair}" ${st}/><path d="M38 66c0-17 9-27 22-27s22 10 22 27c-4-8-12-11-22-11s-18 3-22 11z" fill="${hair}" ${st}/>`,
    curly: [44, 52, 60, 68, 76].map((cx, i) => `<circle cx="${cx}" cy="${48 - (i % 2) * 4}" r="9" fill="${hair}" ${st}/>`).join('') + `<circle cx="39" cy="58" r="7" fill="${hair}" ${st}/><circle cx="81" cy="58" r="7" fill="${hair}" ${st}/>`,
    bald: `<path d="M40 60c2-12 10-20 20-20s18 8 20 20c-6-4-13-6-20-6s-14 2-20 6z" fill="${shade(p.skin, -0.06)}" opacity=".6"/>`,
  }[p.hairStyle] || '';
  const eyes = L.line || L.stroke ? INK : '#2A2236';
  return `<g transform="translate(${x - 60 * s} ${150 - 150 * s}) scale(${s})">
    ${back}
    <path d="M16 150c3-26 20-40 44-40s41 14 44 40z" fill="${cloth}" ${st}/>
    <path d="M52 96h16v16c-2 3-5 4-8 4s-6-1-8-4z" fill="${shade(skin, -0.08)}" ${st}/>
    <ellipse cx="60" cy="72" rx="21" ry="25" fill="${skin}" ${st}/>
    ${top}
    <ellipse cx="52" cy="73" rx="2.1" ry="2.6" fill="${eyes}"/><ellipse cx="68" cy="73" rx="2.1" ry="2.6" fill="${eyes}"/>
    ${L.line ? '' : `<circle cx="47" cy="82" r="4" fill="#F29A9A" opacity=".35"/><circle cx="73" cy="82" r="4" fill="#F29A9A" opacity=".35"/>`}
    <path d="M54 86c3.6 3 8.4 3 12 0" fill="none" stroke="${eyes}" stroke-width="1.8" stroke-linecap="round"/>
    ${p.glasses ? `<g fill="none" stroke="${INK}" stroke-width="1.6"><circle cx="52" cy="73" r="6"/><circle cx="68" cy="73" r="6"/><path d="M58 73h4"/></g>` : ''}
    ${p.beard ? `<path d="M40 78c2 14 10 22 20 22s18-8 20-22c-3 6-10 10-20 10s-17-4-20-10z" fill="${hair}" ${st}/>` : ''}
  </g>`;
}

function animal(p, L) {
  const st = L.stroke ? `stroke="${INK}" stroke-width="${L.stroke}" stroke-linejoin="round"` : '';
  const fill = c => (L.line ? '#FBF8F1' : L.rich ? shade(c, -0.12) : c);
  const fur = fill(p.fur), light = fill(shade(p.fur, 0.45));
  const eyes = INK;
  const ears = p.kind === 'cat'
    ? `<path d="M36 58l4-26 18 16zM84 58l-4-26-18 16z" fill="${fur}" ${st}/><path d="M40 50l2-12 9 8zM80 50l-2-12-9 8z" fill="#F4B6B6" opacity="${L.line ? 0 : 0.7}"/>`
    : `<ellipse cx="36" cy="66" rx="11" ry="22" transform="rotate(18 36 66)" fill="${fill(shade(p.fur, -0.25))}" ${st}/><ellipse cx="84" cy="66" rx="11" ry="22" transform="rotate(-18 84 66)" fill="${fill(shade(p.fur, -0.25))}" ${st}/>`;
  return `<path d="M22 150c4-24 18-38 38-38s34 14 38 38z" fill="${fur}" ${st}/>
    <path d="M46 150c2-14 7-22 14-22s12 8 14 22z" fill="${light}"/>
    ${p.kind === 'cat' ? ears : ''}
    <ellipse cx="60" cy="74" rx="25" ry="24" fill="${fur}" ${st}/>
    ${p.kind === 'dog' ? ears : ''}
    <ellipse cx="60" cy="86" rx="13" ry="10" fill="${light}" ${st}/>
    <ellipse cx="60" cy="81" rx="4.5" ry="3.4" fill="${INK}"/>
    <path d="M60 85v3M55 90c2.5 2 7.5 2 10 0" fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round"/>
    <ellipse cx="51" cy="70" rx="2.6" ry="3" fill="${eyes}"/><ellipse cx="69" cy="70" rx="2.6" ry="3" fill="${eyes}"/>
    ${p.kind === 'cat' ? `<path d="M40 84l-10-2M40 88l-10 2M80 84l10-2M80 88l10 2" stroke="${INK}" stroke-width="1" stroke-linecap="round" opacity=".6"/>` : ''}`;
}

// p: { kind: person|dog|cat|couple, skin, hair, hairStyle, cloth, fur, glasses, beard, partner }
export function portrait(p, style = 'pastel', { cls = '', label = '' } = {}) {
  const L = STYLE_LOOK[style] || STYLE_LOOK.pastel, id = 'p' + (++uid);
  const bg = `<defs><linearGradient id="${id}g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${L.bg[0]}"/><stop offset="1" stop-color="${L.bg[1]}"/></linearGradient>
    ${L.dots ? `<pattern id="${id}d" width="8" height="8" patternUnits="userSpaceOnUse"><circle cx="4" cy="4" r="1.6" fill="#fff" opacity=".55"/></pattern>` : ''}</defs>
    <rect width="120" height="150" fill="url(#${id}g)"/>
    ${L.dots ? `<rect width="120" height="150" fill="url(#${id}d)"/>` : ''}
    ${style === 'akvarel' ? '<circle cx="28" cy="34" r="30" fill="#CFE0F7" opacity=".7"/><circle cx="98" cy="118" r="34" fill="#F3D3E6" opacity=".7"/>' : ''}
    ${L.burst ? '<path d="M60 18l8 16 18-6-6 18 16 8-16 8 6 18-18-6-8 16-8-16-18 6 6-18-16-8 16-8-6-18 18 6z" fill="#fff" opacity=".7"/>' : ''}
    ${style === 'olej' ? '<circle cx="90" cy="30" r="40" fill="#E8B77A" opacity=".35"/>' : ''}
    ${style === 'foto' ? '<rect width="120" height="150" fill="url(#' + id + 'g)" opacity=".2"/>' : ''}`;
  const subject = p.kind === 'couple'
    ? person(p.partner, L, 40, 0.82) + person(p, L, 80, 0.86)
    : p.kind === 'dog' || p.kind === 'cat' ? animal(p, L) : person(p, L);
  return `<svg class="portrait ${style === 'foto' ? 'is-photo' : ''} ${cls}" viewBox="0 0 120 150" preserveAspectRatio="xMidYMid slice" role="img" aria-label="${label}">${bg}${subject}</svg>`;
}

// ---- line illustrations (lilac fills, ink 1.6 stroke) ----
const S = `fill="none" stroke="${INK}" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"`;

export const artPrinted = () => `<svg class="art" viewBox="0 0 200 150" aria-hidden="true">
  <ellipse cx="100" cy="134" rx="74" ry="8" fill="#EEE7FF"/>
  <path d="M60 30h80v34H60z" fill="#fff" ${S}/><path d="M70 40h40M70 48h28" ${S}/>
  <rect x="36" y="60" width="128" height="52" rx="12" fill="#DDD0FF" ${S}/>
  <path d="M58 96h84v34H58z" fill="#fff" ${S}/>
  <rect x="66" y="102" width="30" height="22" rx="3" fill="#EEE7FF"/><circle cx="81" cy="110" r="5" fill="#B9A6F5"/>
  <path d="M104 106h28M104 114h20" ${S}/><circle cx="148" cy="76" r="3" fill="${INK}"/>
  <path d="M162 26l4-10M172 34l9-5M174 46h10" stroke="#5A43DE" stroke-width="3" stroke-linecap="round"/>
</svg>`;

export const artInbox = () => `<svg class="art" viewBox="0 0 200 150" aria-hidden="true">
  <ellipse cx="100" cy="134" rx="70" ry="8" fill="#EEE7FF"/>
  <path d="M44 56l56-34 56 34v64H44z" fill="#DDD0FF" ${S}/>
  <path d="M60 46h80v52H60z" fill="#fff" ${S}/><path d="M84 70l10 10 22-22" stroke="#1C8A5E" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M44 56l56 40 56-40v64H44z" fill="#EEE7FF" ${S}/><path d="M44 120l44-32M156 120l-44-32" ${S}/>
</svg>`;

export const artDone = () => `<svg class="art" viewBox="0 0 200 150" aria-hidden="true">
  <ellipse cx="100" cy="134" rx="70" ry="8" fill="#EEE7FF"/>
  <path d="M58 22h70l18 18v86H58z" fill="#fff" ${S}/><path d="M128 22v18h18" ${S}/>
  <path d="M74 58h44M74 70h52M74 82h36" ${S} opacity=".5"/>
  <circle cx="122" cy="104" r="18" fill="#E2F4EB" ${S}/><path d="M113 104l6 6 12-12" stroke="#1C8A5E" stroke-width="3" fill="none" stroke-linecap="round" stroke-linejoin="round"/>
  <path d="M150 40l18-18 8 8-18 18-11 3z" fill="#DDD0FF" ${S}/>
</svg>`;

export const artSearch = () => `<svg class="art" viewBox="0 0 200 150" aria-hidden="true">
  <ellipse cx="100" cy="134" rx="66" ry="8" fill="#EEE7FF"/>
  <path d="M56 26h64v92H56z" fill="#fff" ${S}/><path d="M68 44h40M68 56h30M68 68h36" ${S} opacity=".45"/>
  <circle cx="120" cy="86" r="22" fill="#EEE7FF" fill-opacity=".8" ${S}/><path d="M136 102l18 18" stroke="${INK}" stroke-width="5" stroke-linecap="round"/>
</svg>`;

export const logo = () => `<svg class="logo-mark" viewBox="0 0 40 26" aria-hidden="true"><path d="M3 19.5c3.6-10.4 7.9-14.4 10.4-12s-3.3 10 .3 10c3.4 0 6.1-10.4 14-13.1" fill="none" stroke="#5A43DE" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"/><circle cx="34.5" cy="5" r="2.2" fill="#B9A6F5"/></svg>`;
