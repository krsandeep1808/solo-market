// Shared visual pieces: product artwork (colour + icon per category), icons, small widgets.

const CATEGORIES: Record<string, { from: string; to: string; ink: string; icon: string }> = {
  mug:      { from: '#f6d9c4', to: '#eab89a', ink: '#8a4b2a', icon: 'M5 8h10v7a4 4 0 0 1-4 4H9a4 4 0 0 1-4-4V8Zm10 2h2a2 2 0 0 1 0 4h-2' },
  notebook: { from: '#d6e4f5', to: '#a9c3e6', ink: '#2f4f7a', icon: 'M6 4h11a1 1 0 0 1 1 1v14a1 1 0 0 1-1 1H6V4Zm3 0v16M12 8h3M12 11h3' },
  candle:   { from: '#fbe7b5', to: '#f2c86e', ink: '#8a5a00', icon: 'M9 10h6v10H9V10Zm3-6c1.5 1.6 1.5 3.4 0 4.5-1.5-1.1-1.5-2.9 0-4.5Z' },
  tote:     { from: '#e3dccd', to: '#c9bca2', ink: '#5e5137', icon: 'M5 9h14l-1 11H6L5 9Zm4 0V7a3 3 0 0 1 6 0v2' },
  lamp:     { from: '#fff0c2', to: '#f7d774', ink: '#7a5c00', icon: 'M8 4h8l3 7H5l3-7Zm4 7v7m-4 2h8' },
  scarf:    { from: '#f3d1db', to: '#e3a1b4', ink: '#86334c', icon: 'M7 4h10l-2 6 2 10h-4l-1-8-1 8H7l2-10-2-6Z' },
  plant:    { from: '#d3ecd5', to: '#9fd1a5', ink: '#2c6634', icon: 'M7 13h10l-1.5 7h-7L7 13Zm5 0V8m0 0c0-2.5 2-4 4.5-4C16.5 6.5 15 8 12 8Zm0 0C12 5.5 10 4 7.5 4 7.5 6.5 9 8 12 8Z' },
  poster:   { from: '#e1d8f3', to: '#bba8e6', ink: '#4b3584', icon: 'M5 4h14v16H5V4Zm2 12 3.5-4 2.5 3 2-2 2 3' },
  soap:     { from: '#d2eeef', to: '#9ad6da', ink: '#1f6266', icon: 'M5 11a3 3 0 0 1 3-3h8a3 3 0 0 1 3 3v5a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3v-5Zm4-6a1.5 1.5 0 1 1 0 .01M14 4.5a1 1 0 1 1 0 .01' },
  coaster:  { from: '#efdccf', to: '#d9b49b', ink: '#73452a', icon: 'M12 5a7 7 0 1 1 0 14 7 7 0 0 1 0-14Zm0 3a4 4 0 1 0 0 8 4 4 0 0 0 0-8Z' },
  other:    { from: '#e4e6e3', to: '#c3cbc4', ink: '#3d4b42', icon: 'M4 8l8-4 8 4v8l-8 4-8-4V8Zm0 0 8 4 8-4m-8 4v8' },
};
const KEYWORDS: [string, string][] = [
  ['mug', 'mug'], ['notebook', 'notebook'], ['candle', 'candle'], ['tote', 'tote'], ['lamp', 'lamp'],
  ['scarf', 'scarf'], ['plant', 'plant'], ['poster', 'poster'], ['soap', 'soap'], ['coaster', 'coaster'],
];
export function categoryOf(title: string) {
  const t = title.toLowerCase();
  return KEYWORDS.find(([k]) => t.includes(k))?.[1] ?? 'other';
}

export function ProductArt({ title, size = 'card' }: { title: string; size?: 'card' | 'big' | 'mini' }) {
  const c = CATEGORIES[categoryOf(title)];
  return (
    <div className={`art art-${size}`} style={{ background: `linear-gradient(140deg, ${c.from}, ${c.to})`, color: c.ink }} aria-hidden>
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.4} strokeLinecap="round" strokeLinejoin="round">
        <path d={c.icon} />
      </svg>
    </div>
  );
}

export const CATEGORY_CHIPS = [
  ['mug', 'Mugs'], ['candle', 'Candles'], ['lamp', 'Lamps'], ['notebook', 'Notebooks'], ['plant pot', 'Plant pots'],
  ['scarf', 'Scarves'], ['poster', 'Posters'], ['soap', 'Soaps'],
] as const;

const ICONS = {
  cart: 'M3 4h2l2.4 11.2a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6.2M10 20a1 1 0 1 1 0 .01M17 20a1 1 0 1 1 0 .01',
  search: 'M11 4a7 7 0 1 1 0 14 7 7 0 0 1 0-14Zm9 16-4-4',
  store: 'M4 9l1.5-5h13L20 9M4 9h16M4 9a2.7 2.7 0 0 0 5.3 0 2.7 2.7 0 0 0 5.4 0A2.7 2.7 0 0 0 20 9M5 11v9h14v-9M10 20v-5h4v5',
  shield: 'M12 3l8 3v6c0 4.5-3.4 8-8 9-4.6-1-8-4.5-8-9V6l8-3Zm-3 9 2 2 4-4',
  truck: 'M3 6h11v10H3V6Zm11 4h4l3 3v3h-7v-6ZM7 18a1.5 1.5 0 1 1 0 .01M17 18a1.5 1.5 0 1 1 0 .01',
  heart: 'M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10Z',
  check: 'M5 12.5l4.5 4.5L19 7.5',
  wallet: 'M4 7h15a1 1 0 0 1 1 1v10a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7Zm0 0 12-3v3m-1 6h2',
  chart: 'M4 20V10m6 10V4m6 16v-7m4 7H3',
  box: 'M4 8l8-4 8 4v8l-8 4-8-4V8Zm0 0 8 4 8-4m-8 4v8',
  coins: 'M12 6c4 0 7 1.3 7 3s-3 3-7 3-7-1.3-7-3 3-3 7-3Zm-7 3v6c0 1.7 3 3 7 3s7-1.3 7-3V9m-14 3c0 1.7 3 3 7 3s7-1.3 7-3',
  user: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0',
  minus: 'M6 12h12', plus: 'M12 6v12M6 12h12',
  arrow: 'M5 12h14m-5-5 5 5-5 5',
} as const;
export function Icon({ name, size = 18 }: { name: keyof typeof ICONS; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth={1.8}
         strokeLinecap="round" strokeLinejoin="round" aria-hidden className="icon">
      <path d={ICONS[name]} />
    </svg>
  );
}

export function initials(name: string) {
  return name.split(/\s+/).filter((w) => /\w/.test(w)).slice(0, 2).map((w) => w[0]).join('').toUpperCase();
}

/** Tell the header's cart badge to refresh. */
export const cartChanged = () => window.dispatchEvent(new Event('cart-changed'));

/** "1 product", "25 products". */
export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
