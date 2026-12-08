import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';

/**
 * WCAG 2.x contrast guard computed straight from tokens.css. axe cannot judge text over gradients or CSS variables it
 * cannot resolve, so this protects the combinations it is blind to (ID card gradient, status chips, navigation).
 */
const css = readFileSync(fileURLToPath(new URL('../../../../packages/ui/src/tokens.css', import.meta.url)), 'utf8');

const vars = new Map<string, string>();
for (const m of css.matchAll(/--([\w-]+):\s*(#[0-9A-Fa-f]{6})\b/g)) vars.set(m[1]!, m[2]!);
const v = (name: string) => { const x = vars.get(name); if (!x) throw new Error(`token --${name} not found`); return x; };

const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = (hex: string) => { const n = parseInt(hex.slice(1), 16); return 0.2126 * lin((n >> 16) & 255) + 0.7152 * lin((n >> 8) & 255) + 0.0722 * lin(n & 255); };
const ratio = (a: string, b: string) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi! + 0.05) / (lo! + 0.05); };

describe('design-token contrast (WCAG AA, normal text 4.5:1)', () => {
  const pairs: [string, string, string][] = [
    ['text on canvas', v('text'), v('canvas')],
    ['text on surface', v('text'), v('surface')],
    ['text on muted fills', v('text'), v('muted')],
    ['secondary text on white', v('text-2'), '#FFFFFF'],
    ['secondary text on canvas', v('text-2'), v('canvas')],
    ['secondary text on muted fills (table headers, segmented control)', v('text-2'), v('muted')],
    ['GRANT chip', v('grant'), v('grant-bg')],
    ['DENY chip', v('deny'), v('deny-bg')],
    ['WARN chip', v('warn'), v('warn-bg')],
    ['INFO chip', v('info'), v('info-bg')],
    ['white on primary button', '#FFFFFF', v('primary')],
    ['white on primary button (hover)', '#FFFFFF', v('primary-hover')],
    ['white on danger button', '#FFFFFF', v('deny')],
    ['white on ink button', '#FFFFFF', v('ink')],
    ['links and active nav on white', v('primary'), '#FFFFFF'],
    ['primary on soft tile and avatar', v('primary'), v('aqua')],
    ['ink on gold accents (badges, logo, avatar)', v('ink'), v('gold')],
    ['ink on one-time code panel', v('ink'), v('gold-soft')],
    ['white on navy sidebar', '#FFFFFF', v('navy')],
    ['sidebar link text on navy', '#D3DCEE', v('navy')],
    ['sidebar link text on hover', '#D3DCEE', v('navy-2')],
    ['sidebar subtitle on navy', '#9FB0D0', v('navy')],
    ['GRANT text on result panel', v('grant'), v('grant-bg')],
    ['DENY text on result panel', v('deny'), v('deny-bg')],
  ];
  it.each(pairs)('%s', (_n, fg, bg) => expect(ratio(fg, bg)).toBeGreaterThanOrEqual(4.5));

  it('white text holds AA across the WHOLE student-ID-card gradient and on the dark accent card', () => {
    const g = /\.kiu-idcard\s*\{[^}]*linear-gradient\([^,]+,\s*(#[0-9A-Fa-f]{6}),\s*(#[0-9A-Fa-f]{6})\)/.exec(css);
    expect(g).not.toBeNull();
    for (const stop of [g![1]!, g![2]!]) expect(ratio('#FFFFFF', stop)).toBeGreaterThanOrEqual(4.5);
    const accent = /\.kiu-card\.accent-purple\s*\{\s*background:\s*(#[0-9A-Fa-f]{6})/.exec(css);
    expect(accent).not.toBeNull();
    expect(ratio('#FFFFFF', accent![1]!)).toBeGreaterThanOrEqual(4.5);
  });

  it('the note text on the card is readable across the gradient', () => {
    const g = /\.kiu-idcard\s*\{[^}]*linear-gradient\([^,]+,\s*(#[0-9A-Fa-f]{6}),\s*(#[0-9A-Fa-f]{6})\)/.exec(css)!;
    for (const stop of [g[1]!, g[2]!]) expect(ratio('#DBE6FF', stop)).toBeGreaterThanOrEqual(4.5);
  });
});
