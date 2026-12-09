# Phase 0 UI/UX review — 2026-12-08

Method: `tests/e2e/screens.spec.ts` (Playwright, installed Chrome, production build, test database) captures every
Phase 0 screen and runs automatic checks on each capture; selected captures were then reviewed by eye.
Test data comes from the E2E seed (people and organisation names only); no financial data exists in Phase 0.

## Coverage

| Variant | Widths (px) |
|---|---|
| English · light | 360, 390, 768, 1280, 1440 |
| Gujarati · light | 360, 1280 |
| English · dark | 360, 1280 |
| Gujarati · dark | 390, 1440 |

Screens: login, dashboard (home), organisation settings, users, user details, account security, audit log,
system status (each in all variants above), command palette (≥ 768 px), mobile navigation drawer (< 768 px).
Account setup (password + 2FA + recovery codes) and the 2FA sign-in step are captured by `phase0.spec.ts`
at 360 and 1280 px. **TOTP keys, QR codes and recovery codes are masked** in every committed screenshot.

Files: `docs/screenshots/phase-0/` (journey shots, PNG) and `docs/screenshots/phase-0/review/` (matrix, JPEG,
`<screen>-<locale>-<theme>-<width>.jpg`, 100 files). Automatic check results: `review/_checks.txt`.

## Automatic checks on every capture

- No horizontal overflow (document width ≤ viewport).
- Exactly one `<h1>`; `<html lang>` matches the locale.
- Every visible button/link has an accessible name.

## Issues found and fixed

| Issue | Where | Fix |
|---|---|---|
| Horizontal overflow 90–194 px | All settings pages at 768 px | Header actions no longer force width: breadcrumb trail shrinks (`min-w-0`, intermediate crumbs from `lg`), search button narrower below `lg`, `SidebarInset` `min-w-0` |
| Horizontal overflow 17–28 px | Users list (cards) at 360 px with long names | Card grid `minmax(0,1fr)`, name truncates, status badge does not shrink |
| Stray `›` before the page name | Mobile header breadcrumb | Separators only rendered where intermediate crumbs are visible |
| No `<h1>` | Login and account-setup pages | Card titles render `<h1>` |
| Nested `<main>` landmarks | App shell (`SidebarInset` + inner `<main>`) | Inner element is a `div#main` (skip-link target) |
| Secrets visible in screenshots | Setup 2FA (test account) | Masks for `code`, QR image and recovery-code list |

After the fixes: `_checks.txt` reports **no issues** for all 100 captures.

## Visual review notes (no action needed for Phase 0)

- Gujarati renders with Noto Sans Gujarati throughout; activity labels, roles, statuses, dates (dd-MM-yyyy) and empty states are translated. Names and e-mail addresses stay as entered.
- Dark mode: sufficient contrast for text, badges and the primary button (light blue on dark).
- 768 px: the full sidebar takes 256 px; content remains usable. Consider defaulting tablets to the icon sidebar (Phase 1 polish).
- Full-page captures taken immediately after a viewport resize sometimes repeat the header at the bottom — a screenshot artefact, not visible in the app.
- The security page shows "No recovery codes left" for the E2E admin, because the seed creates that user without codes — correct behaviour (prompts regeneration).
- Loading states: route-level skeletons (`ShellSkeleton`, `PageSkeleton`) are in place; they are too brief to capture on a local production build.
- Error states: not-found and error pages covered by E2E (cross-organisation record → "Page not found").

## Not covered

- Real devices (iOS Safari, Android Chrome) — only Chrome device emulation.
- Screen-reader walkthrough (VoiceOver/TalkBack) and automated axe-core audit — not run.
- Gujarati copy review by a native speaker — pending (owner).
