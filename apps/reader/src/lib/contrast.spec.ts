import { describe, expect, it } from 'vitest';
import { COLOR_MODES, ROLE_THEMES, STATUS } from '../../../../packages/ui/src/theme-data';

/**
 * WCAG 2.x contrast guard for the whole theme matrix (5 eye-comfort modes × 14 role identities). axe cannot judge
 * text over gradients or CSS variables it cannot resolve, so every text/background pair the theme can produce is
 * computed here from the same data theme.tsx turns into CSS.
 */
const lin = (c: number) => { const s = c / 255; return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const rgb = (hex: string) => { const n = parseInt(hex.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255] as const; };
const lum = (hex: string) => { const [r, g, b] = rgb(hex); return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b); };
const ratio = (a: string, b: string) => { const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x); return (hi! + 0.05) / (lo! + 0.05); };
/** `tint` laid over `base` at `alpha` (how the active nav pill, role badge and hero tint are painted). */
const over = (tint: readonly number[], alpha: number, base: string) => {
  const b = rgb(base);
  return `#${b.map((c, i) => Math.round(tint[i]! * alpha + c * (1 - alpha)).toString(16).padStart(2, '0')).join('')}`;
};
/** The strongest tint the CSS uses (active navigation pill). */
const TINT_MAX = 0.16;

describe('eye-comfort colour modes', () => {
  it('the warm cream mode is the default and comes first', () => expect(COLOR_MODES[0]!.id).toBe('cream'));

  for (const m of COLOR_MODES) {
    const s = m.dark ? STATUS.dark : STATUS.light;
    const pairs: [string, string, string, number][] = [
      ['body text on canvas', m.text, m.canvas, 7], ['body text on cards', m.text, m.surface, 7], ['body text on subtle fills', m.text, m.muted, 7],
      ['muted text on canvas', m.text2, m.canvas, 4.5], ['muted text on cards', m.text2, m.surface, 4.5], ['muted text on subtle fills (table headers)', m.text2, m.muted, 4.5],
      ['GRANT chip', s.grant, s.grantBg, 4.5], ['DENY chip', s.deny, s.denyBg, 4.5], ['WARN chip', s.warn, s.warnBg, 4.5], ['INFO chip', s.info, s.infoBg, 4.5],
      ['GRANT banner', s.grantInk, s.grantBg, 4.5], ['DENY banner', s.denyInk, s.denyBg, 4.5], ['WARN banner', s.warnInk, s.warnBg, 4.5], ['INFO banner', s.infoInk, s.infoBg, 4.5],
      ['DENY text on cards', s.deny, m.surface, 4.5],
      ['primary button', s.onBtn, s.btn, 4.5], ['primary button (hover)', s.onBtn, s.btnHover, 4.5], ['danger button', '#FFFFFF', s.danger, 4.5],
      ['one-time code panel', s.onCode, s.code, 4.5],
    ];
    it.each(pairs)(`${m.id}: %s`, (_n, fg, bg, min) => expect(ratio(fg, bg)).toBeGreaterThanOrEqual(min));
  }
});

describe('role colour identities', () => {
  it('covers all 13 system roles plus the pre-sign-in brand identity', () => {
    expect(ROLE_THEMES.map((r) => r.code).sort()).toEqual(['BIOMETRIC_OFFICER', 'BRAND', 'CAFETERIA_OPERATOR', 'CARD_OFFICER', 'FINANCE_OFFICER', 'HOSTEL_WARDEN', 'ICT_ADMIN', 'INVIGILATOR', 'LIBRARIAN', 'MANAGEMENT', 'REGISTRY_OFFICER', 'SECURITY_OFFICER', 'STUDENT', 'SUPER_ADMIN']);
  });

  for (const r of ROLE_THEMES) {
    it(`${r.slug}: hero text holds AA across the whole banner gradient`, () => {
      for (const stop of [r.heroFrom, r.heroTo]) expect(ratio(r.onHero, stop)).toBeGreaterThanOrEqual(4.5);
    });
    for (const m of COLOR_MODES) {
      const ink = m.dark ? r.inkDark : r.inkLight;
      it(`${r.slug} × ${m.id}: links, active navigation and role badges stay readable`, () => {
        for (const bg of [m.canvas, m.surface, m.muted, over(r.tint, TINT_MAX, m.surface), over(r.tint, TINT_MAX, m.canvas)]) {
          expect(ratio(ink, bg)).toBeGreaterThanOrEqual(4.5);
        }
      });
    }
  }
});
