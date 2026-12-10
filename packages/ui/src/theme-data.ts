/**
 * Single source of truth for the eye-comfort colour modes and the per-role colour identities. theme.tsx turns this
 * into `[data-color-mode]` / `[data-role]` CSS custom properties at runtime, and apps/reader/src/lib/contrast.spec.ts
 * checks every text/background pair it produces against WCAG AA, for every mode × role combination.
 *
 * Role colours: `primary`/`secondary` are the role's signature pair, used for accents (bars, indicators, glows).
 * Text never sits on those directly unless they pass AA; the hero banner uses `heroFrom`→`heroTo` (the same hue,
 * deepened or lightened where needed) with `onHero` text, and links/active states use `inkLight`/`inkDark`.
 */

export type ColorModeId = 'cream' | 'light' | 'sage' | 'twilight' | 'obsidian';

export interface ColorMode {
  id: ColorModeId; label: string; hint: string; dark: boolean;
  canvas: string; surface: string; muted: string; text: string; text2: string; line: string; lineStrong: string;
}

export const COLOR_MODES: ColorMode[] = [
  { id: 'cream', label: 'Warm cream', hint: 'Default · gentlest on the eyes', dark: false, canvas: '#F7F3EB', surface: '#FFFDF9', muted: '#EFE9DC', text: '#1C1B18', text2: '#5C584F', line: '#E2DACB', lineStrong: '#CFC4B0' },
  { id: 'light', label: 'Daylight paper', hint: 'Crisp, pure light', dark: false, canvas: '#F4F6F9', surface: '#FFFFFF', muted: '#EDF0F5', text: '#111827', text2: '#4B5563', line: '#E2E8F0', lineStrong: '#CBD5E1' },
  { id: 'sage', label: 'Soft sage', hint: 'Low-glare botanical', dark: false, canvas: '#EEF4F0', surface: '#F9FCFA', muted: '#E2ECE6', text: '#14241B', text2: '#435649', line: '#D5E3DA', lineStrong: '#B7CCBF' },
  { id: 'twilight', label: 'Twilight slate', hint: 'Dimmed, for evenings', dark: true, canvas: '#161922', surface: '#1E222E', muted: '#272C3A', text: '#F1F3F9', text2: '#B6BED0', line: '#2D3343', lineStrong: '#40485C' },
  { id: 'obsidian', label: 'Midnight obsidian', hint: 'OLED dark', dark: true, canvas: '#0B0C0E', surface: '#14161A', muted: '#1D2026', text: '#F8FAFC', text2: '#AAB2C0', line: '#242830', lineStrong: '#363B46' },
];

/** Status colours (always shown with an icon + words). Light modes share one set, dark modes another. */
export const STATUS = {
  light: {
    grant: '#067647', grantBg: '#DCFAE6', grantInk: '#053321', grantLine: '#75E0A7',
    deny: '#B42318', denyBg: '#FEE4E2', denyInk: '#55160C', denyLine: '#FDA29B',
    warn: '#93370D', warnBg: '#FEF0C7', warnInk: '#4E1D09', warnLine: '#FEC84B',
    info: '#1849A9', infoBg: '#E8EFFC', infoInk: '#102A56', infoLine: '#A4BCFD',
    danger: '#B42318', btn: '#121316', btnHover: '#2A2C31', onBtn: '#FFFFFF', code: '#FFF4CC', onCode: '#1C1B18', codeLine: '#E0A800',
  },
  dark: {
    grant: '#4ADE80', grantBg: '#11301F', grantInk: '#C9F7DA', grantLine: '#1F6B3E',
    deny: '#FCA5A5', denyBg: '#3B1518', denyInk: '#FFDADA', denyLine: '#7F1D1D',
    warn: '#FCD34D', warnBg: '#38290A', warnInk: '#FDECB0', warnLine: '#7C5A0F',
    info: '#93C5FD', infoBg: '#16213F', infoInk: '#D6E6FF', infoLine: '#2B4A8F',
    danger: '#DC2626', btn: '#F1F3F9', btnHover: '#FFFFFF', onBtn: '#121316', code: '#2E260C', onCode: '#FDE68A', codeLine: '#7C5A0F',
  },
} as const;

export interface RoleTheme {
  slug: string; code: string; name: string; scope: string; palette: string;
  primary: string; secondary: string; accent: string;
  heroFrom: string; heroTo: string; onHero: string;
  inkLight: string; inkDark: string; tint: [number, number, number];
}

/** `code` is the role code from @kiu/shared (BRAND is the system identity used before anyone signs in). */
export const ROLE_THEMES: RoleTheme[] = [
  { slug: 'brand', code: 'BRAND', name: 'KIU Smart Card System', scope: 'System identity', palette: 'Navy & seal gold',
    primary: '#0B1B3F', secondary: '#1E3A8A', accent: '#F5B800', heroFrom: '#09131C', heroTo: '#1E3A8A', onHero: '#FFFFFF', inkLight: '#1E3A8A', inkDark: '#FCD34D', tint: [30, 58, 138] },
  { slug: 'super-admin', code: 'SUPER_ADMIN', name: 'Super Administrator', scope: 'Full system control', palette: 'Obsidian charcoal & iridescent violet / gold',
    primary: '#18181B', secondary: '#312E81', accent: '#F59E0B', heroFrom: '#18181B', heroTo: '#312E81', onHero: '#FFFFFF', inkLight: '#3730A3', inkDark: '#FBBF24', tint: [99, 91, 255] },
  { slug: 'ict-admin', code: 'ICT_ADMIN', name: 'ICT Administrator', scope: 'Infrastructure, readers, integrations and accounts', palette: 'Cyber cobalt & electric blue',
    primary: '#1D4ED8', secondary: '#3B82F6', accent: '#3B82F6', heroFrom: '#1E3A8A', heroTo: '#1D4ED8', onHero: '#FFFFFF', inkLight: '#1D4ED8', inkDark: '#93C5FD', tint: [59, 130, 246] },
  { slug: 'card-officer', code: 'CARD_OFFICER', name: 'Card Issuance Officer', scope: 'Issues, blocks and replaces virtual cards', palette: 'Royal violet & indigo',
    primary: '#6D28D9', secondary: '#8B5CF6', accent: '#8B5CF6', heroFrom: '#4C1D95', heroTo: '#6D28D9', onHero: '#FFFFFF', inkLight: '#6D28D9', inkDark: '#C4B5FD', tint: [139, 92, 246] },
  { slug: 'biometric-officer', code: 'BIOMETRIC_OFFICER', name: 'Biometric Enrollment Officer', scope: 'Face-verification enrolment', palette: 'Electric cyan & teal',
    primary: '#0891B2', secondary: '#06B6D4', accent: '#06B6D4', heroFrom: '#0891B2', heroTo: '#06B6D4', onHero: '#121316', inkLight: '#155E75', inkDark: '#22D3EE', tint: [6, 182, 212] },
  { slug: 'finance-officer', code: 'FINANCE_OFFICER', name: 'Finance Officer', scope: 'Fee clearance', palette: 'Deep emerald & mint gold',
    primary: '#047857', secondary: '#10B981', accent: '#10B981', heroFrom: '#064E3B', heroTo: '#047857', onHero: '#FFFFFF', inkLight: '#065F46', inkDark: '#6EE7B7', tint: [16, 185, 129] },
  { slug: 'registry-officer', code: 'REGISTRY_OFFICER', name: 'Academic Registry Officer', scope: 'Students, enrolments and exam schedules', palette: 'Cerulean sky & slate blue',
    primary: '#0284C7', secondary: '#38BDF8', accent: '#38BDF8', heroFrom: '#0284C7', heroTo: '#38BDF8', onHero: '#121316', inkLight: '#075985', inkDark: '#7DD3FC', tint: [56, 189, 248] },
  { slug: 'librarian', code: 'LIBRARIAN', name: 'Librarian', scope: 'Library entry, borrowing and returns', palette: 'Plum & warm burgundy',
    primary: '#86198F', secondary: '#C026D3', accent: '#C026D3', heroFrom: '#701A75', heroTo: '#A21CAF', onHero: '#FFFFFF', inkLight: '#86198F', inkDark: '#F0ABFC', tint: [192, 38, 211] },
  { slug: 'security-officer', code: 'SECURITY_OFFICER', name: 'Security Officer', scope: 'Campus gates and alerts', palette: 'Crimson rose & coral alert',
    primary: '#BE123C', secondary: '#F43F5E', accent: '#F43F5E', heroFrom: '#881337', heroTo: '#BE123C', onHero: '#FFFFFF', inkLight: '#9F1239', inkDark: '#FDA4AF', tint: [244, 63, 94] },
  { slug: 'invigilator', code: 'INVIGILATOR', name: 'Exam Invigilator', scope: 'Examination hall entry and attendance', palette: 'Solar amber & ochre',
    primary: '#B45309', secondary: '#F59E0B', accent: '#F59E0B', heroFrom: '#D97706', heroTo: '#F59E0B', onHero: '#121316', inkLight: '#92400E', inkDark: '#FCD34D', tint: [245, 158, 11] },
  { slug: 'hostel-warden', code: 'HOSTEL_WARDEN', name: 'Hostel Warden', scope: 'Hostel residents and entry log', palette: 'Warm terracotta & coral',
    primary: '#C2410C', secondary: '#F97316', accent: '#F97316', heroFrom: '#9A3412', heroTo: '#C2410C', onHero: '#FFFFFF', inkLight: '#9A3412', inkDark: '#FDBA74', tint: [249, 115, 22] },
  { slug: 'cafeteria-operator', code: 'CAFETERIA_OPERATOR', name: 'Cafeteria Operator', scope: 'Meal service verification', palette: 'Vibrant lime & citrus green',
    primary: '#65A30D', secondary: '#84CC16', accent: '#84CC16', heroFrom: '#65A30D', heroTo: '#84CC16', onHero: '#121316', inkLight: '#3F6212', inkDark: '#A3E635', tint: [132, 204, 22] },
  { slug: 'management', code: 'MANAGEMENT', name: 'University Management', scope: 'Read-only analytics', palette: 'Executive navy & champagne gold',
    primary: '#1E3A8A', secondary: '#2563EB', accent: '#D97706', heroFrom: '#1E3A8A', heroTo: '#2563EB', onHero: '#FFFFFF', inkLight: '#1E3A8A', inkDark: '#93C5FD', tint: [37, 99, 235] },
  { slug: 'student', code: 'STUDENT', name: 'Student', scope: 'Own records only', palette: 'Fresh aqua & indigo pop',
    primary: '#4F46E5', secondary: '#06B6D4', accent: '#06B6D4', heroFrom: '#4338CA', heroTo: '#0E7490', onHero: '#FFFFFF', inkLight: '#4338CA', inkDark: '#A5B4FC', tint: [79, 70, 229] },
];

/** Staff role pickers on the sign-in page list these, in this order. */
export const STAFF_ROLE_SLUGS = ['super-admin', 'ict-admin', 'registry-officer', 'finance-officer', 'card-officer', 'biometric-officer', 'librarian', 'security-officer', 'invigilator', 'hostel-warden', 'cafeteria-operator', 'management'] as const;

/** `/?role=` accepts the role slug or these longer names. */
export const ROLE_ALIASES: Record<string, string> = {
  'super-administrator': 'super-admin', 'ict-administrator': 'ict-admin', 'card-issuance-officer': 'card-officer', 'biometric-enrollment-officer': 'biometric-officer',
  'academic-registry-officer': 'registry-officer', 'registry': 'registry-officer', 'finance': 'finance-officer', 'exam-invigilator': 'invigilator', 'security': 'security-officer',
  'warden': 'hostel-warden', 'cafeteria': 'cafeteria-operator', 'university-management': 'management', 'library': 'librarian',
};

/** When a person holds several roles, the most senior one sets the colours. */
const PRIORITY = ['SUPER_ADMIN', 'ICT_ADMIN', 'MANAGEMENT', 'REGISTRY_OFFICER', 'FINANCE_OFFICER', 'CARD_OFFICER', 'BIOMETRIC_OFFICER', 'SECURITY_OFFICER', 'INVIGILATOR', 'LIBRARIAN', 'HOSTEL_WARDEN', 'CAFETERIA_OPERATOR', 'STUDENT'];
export function roleSlugFor(roleCodes: readonly string[]): string {
  const code = PRIORITY.find((c) => roleCodes.includes(c));
  return ROLE_THEMES.find((r) => r.code === code)?.slug ?? 'brand';
}
export const roleTheme = (slug: string) => ROLE_THEMES.find((r) => r.slug === slug) ?? ROLE_THEMES[0]!;
export const normaliseRoleSlug = (raw: string | null | undefined) => {
  const s = (raw ?? '').trim().toLowerCase().replace(/[\s_]+/g, '-');
  const slug = ROLE_ALIASES[s] ?? s;
  return ROLE_THEMES.some((r) => r.slug === slug) ? slug : null;
};

/** Reader devices take the colours of the people who run that kind of door. */
export const SERVICE_ROLE: Record<string, string> = {
  GATE: 'security-officer', LIBRARY_ENTRY: 'librarian', LIBRARY_BORROW: 'librarian', EXAM: 'invigilator', LECTURE: 'registry-officer',
  HOSTEL: 'hostel-warden', CAFETERIA: 'cafeteria-operator',
};
