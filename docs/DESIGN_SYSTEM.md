# KIU-USCAS — UI Design System

**Update 2026-12-08: professional redesign.** The neo-brutalist style (thick black outlines, hard offset shadows, vivid artwork background, panels nested inside panels) read as busy and unprofessional, so the whole system was restyled as a calm university SaaS. Class names and component APIs did not change; only `packages/ui/src/tokens.css` and the admin shell were reworked. The artwork SVG backdrops were removed.

Colours are *proposed*, not official KIU brand colours; re-validate against approved KIU branding when supplied.

## Tokens (`packages/ui/src/tokens.css`)

| Token | Value | Use |
|---|---|---|
| `--primary` / `--primary-hover` / `--primary-soft` | #1D4ED8 / #1E40AF / #EEF3FF | primary buttons, links, active wallet tab, focus ring, soft fills |
| `--navy` / `--navy-2` | #0B1B3F / #13285A | admin sidebar and its hover |
| `--gold` / `--gold-soft` | #F5B800 / #FFF4CC | sparing accent: active sidebar marker, logo, avatar on the ID card, one-time code panel |
| `--canvas` / `--surface` / `--muted` | #F5F7FB / #FFFFFF / #F2F4F8 | page, cards, table headers and segmented-control track |
| `--text` / `--text-2` | #0F172A / #475467 | body and secondary text |
| `--line` / `--line-strong` | #E4E8EF / #CBD2DE | card hairlines / input borders |
| status | grant #067647 on #DCFAE6 · deny #B42318 on #FEE4E2 · warn #93370D on #FEF0C7 · info #1849A9 on #E8EFFC | always icon + words, never colour alone |

Legacy names (`--plum`, `--teal`, `--aqua`, `--yellow`, `--pink`, `--purple`) still exist and map onto this palette so older page code keeps working. Every text/background pair is checked for WCAG AA (4.5:1) by `apps/reader/src/lib/contrast.spec.ts`.

Shape and depth: 12 px cards with a 1 px hairline and a soft two-layer shadow; 8 px buttons and inputs; modals and the ID card use a larger, softer shadow. No hard offset shadows.

## Typography
Inter for everything (400/500/600/700), 15 px base, tight heading tracking. Page titles 1.3–1.65 rem, section titles 1.1 rem. Table headers are small uppercase labels in secondary text.

## Components
| Component | Spec |
|---|---|
| Card | white, 1 px `--line` border, 12 px radius, soft shadow; no nesting of framed panels inside framed panels |
| Button | primary blue with white text; secondary white with a grey border; danger red; disabled 45 % opacity; ≥ 44 × 44 px target |
| Input | 1 px grey border, blue border + soft blue ring on focus, red border when invalid |
| Status chip | soft tinted pill, icon + uppercase word |
| Table | compact rows, cells vertically centred, light header, row hover; below 640 px each row becomes a card whose first cell is the title |
| Pager | Previous · "Page x of y" · Next; below 480 px the summary sits on its own line and the buttons share the width |
| Admin shell | full-height navy sidebar with gold active marker; white sticky top bar with initials avatar, name and role; hamburger drawer below 1024 px; name and "Sign out" text collapse to icons below 640 px |
| Wallet | white bottom tab bar (top bar ≥ 1024 px) with a blue indicator on the active tab; blue gradient ID card |
| Reader | segmented controls (white thumb on grey track), large GRANT/DENY panel in status colours, navy virtual door |
| Motion | 140–200 ms colour/shadow transitions; `prefers-reduced-motion` disables them |

## Responsive contract

| Viewport | Behaviour |
|---|---|
| <640 | bottom nav (wallet), drawer (admin), single column, full-width QR, camera-first scanner, stacked panels |
| 640–1023 | two-column cards, collapsible sidebar, tables scroll or compact rows |
| 1024–1439 | persistent collapsible sidebar, 12-col grid, reader split view |
| ≥1440 | constrained max-width, 3–4 col overview, wider live panels, no stretched text |

Verify at 360, 390, 768, 1024, 1280, 1440. Safe-area insets, landscape, 200% zoom, keyboard navigation, semantic headings, screen-reader labels, WCAG AA contrast. Playwright visual + axe checks in Phase 9.

## Reader face-scan UI (BIO §22)
Segmented control **SCAN QR | VIRTUAL TAP | SCAN FACE**. Face screen: responsive live camera, elliptical guide, lighting/liveness hints, privacy notice, permission state, progress, retry, “use another method”. No scores or other students' identities on screen.

## 3D / illustration language
Isometric 2.5D SVG scenes with layered cards, ambient shadows and animated connector lines (see ARCHITECTURE §10). Optional React Three Fiber map with static fallback. Dark and light backgrounds.
