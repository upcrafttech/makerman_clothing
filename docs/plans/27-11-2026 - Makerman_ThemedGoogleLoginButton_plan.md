# Makerman Clothing - Theme-Matched Google Login Button Plan

## Task Level: T1 (bounded, storefront UI only, no backend or API change)
## Status: In Progress (Option B implemented; browser QA pending)

## 1. Confirmed Understanding
- Request: On the login page, show a Google login button that matches the storefront theme.
- The login page is the "not signed in" card in `src/routes/account.tsx` (L489-L800). Sign In and Register are tabs of the same card.
- In scope: `src/components/common/google-auth-button.tsx`, the two `<GoogleAuthButton>` call sites in `account.tsx`.
- Out of scope: backend (`/auth/google*` endpoints), the Google profile-completion step, admin panel Google settings, other login methods.
- Related earlier plan: `30-10-2026 - Makerman_Google_Auth_plan.md` (built the working Google flow).

## 2. Current State (CONFIRMED by reading the code)
| # | Finding | Location |
|---|---|---|
| F1 | A Google button already exists. It is rendered by Google Identity Services (GIS) `renderButton` into a container. | `google-auth-button.tsx` L63-L104 |
| F2 | GIS draws the button inside a Google-owned iframe. Its look is limited to Google's options: `theme` (outline / filled_blue / filled_black), `shape`, `size`, `text`, width 200-400px. Our fonts, colours, radius and height cannot be applied. | `google-auth-button.tsx` L77-L85 |
| F3 | The button uses `theme: "outline"`, `shape: "rectangular"`. It is a white box with Google's font, next to our dark `bg-ink` Sign In button, uppercase tracked text and 2px radius. This is the mismatch. | `google-auth-button.tsx` L77-L85, `account.tsx` L598-L604 |
| F4 | The button is hidden completely when `/auth/google/config` returns `enabled: false`, no `clientId`, or fails. | `google-auth-button.tsx` L106-L109 |
| F5 | The button sits at the very bottom of the form, below the "Create Account" link. The divider text reads "or continue with". | `account.tsx` L617-L621, `google-auth-button.tsx` L113-L120 |
| F6 | Theme tokens exist for light and dark: `--background`, `--foreground`, `--border`, `--ink`, `--ink-foreground`, `--muted-foreground`, `--radius: 2px`. Inputs use `h-11 border-border rounded-sm text-xs`. | `src/styles.css` L55-L108 |
| F7 | The click result is an ID token ("credential"). Both backend endpoints (`POST /auth/google`, `POST /auth/google/register`) expect this ID token. | `use-api.ts` L248-L266 |

## 3. Assumptions & Open Questions
| Item | Class | Detail |
|---|---|---|
| You do not see the button today | OPEN QUESTION | If so, F4 is the cause (admin has Google disabled, or `/auth/google/config` fails), not the design. The theme work will not make it appear. Check the admin Google setting first. |
| "Matches theme" means same look as our Sign In button family (h-11/h-12, 2px radius, tracked uppercase text, light/dark aware) | ASSUMPTION | Confirm with a design reference if you have one. |
| Google brand rules: custom button must keep the official multi-colour "G" logo, clear spacing, and wording "Sign in with Google" / "Continue with Google" / "Sign up with Google" | CONFIRMED (Google branding guidelines, verify the current page before release) | We may change fonts, colours, radius. We must not recolour or distort the G logo. |

## 4. Options (decision needed)
| Option | What it is | Effort | Risk | Decision |
|---|---|---|---|---|
| A | Keep GIS `renderButton`, only tune its options (`theme: filled_black`, `shape`, `size`, width). | Smallest | Cannot match font, height, radius or dark mode. Google's iframe fonts stay. Only an approximation. | Rejected: does not meet "matches theme". |
| B | **Themed visual button + invisible GIS button on top.** Our own `<div>` is drawn with theme tokens. The real GIS button is rendered at the same size, set to `opacity: 0`, and sits over it. The click lands on the Google iframe, so the same ID token flow is kept. | Small (1 file + 2 call sites) | Medium-low. Depends on the overlay lining up (see section 5). No backend change. | **Recommended** |
| C | Own button that calls `google.accounts.id.prompt()` (One Tap). | Small | One Tap is suppressed by browser privacy rules, FedCM and the user dismissing it (cool-down). The button can silently do nothing. | Rejected: unreliable. |
| D | Own button using `google.accounts.oauth2` (popup) or an OAuth redirect/code flow. | Medium-large | Returns an access token or auth code, not an ID token. Needs new backend endpoint and new validation logic. Changes an authentication contract. | Rejected for this task. Choose only if you want a fully custom button with no overlay, and accept a backend change. |

Recommendation: B. It is the only option that gives a fully themed look, keeps the existing backend contract (F7) and the existing reliable GIS click path. Evidence that would change my mind: the overlay cannot be aligned across the target browsers (then D), or Google branding review rejects the overlay.

## 5. Design (Option B)
Files changed: `google-auth-button.tsx` (main), `account.tsx` (position and props only). No new dependency.

1. **Structure** inside `GoogleAuthButton` (keep the config/script/initialize logic as is):
   ```
   <div class="relative h-11 w-full">                  <- group, focus-within ring
     <div aria-hidden class="themed visual button">    <- G logo + text, theme tokens
     <div ref=buttonContainerRef class="absolute inset-0 opacity-0 overflow-hidden">  <- real GIS button
   </div>
   ```
2. **Visual button** classes (tokens only, no hard-coded hex except the G logo SVG):
   `h-11 w-full flex items-center justify-center gap-3 border border-border bg-background text-foreground rounded-sm text-xs font-semibold uppercase tracking-[0.14em]`, `hover` state on the parent group (`group-hover:border-foreground`), `focus-within:ring` using `--ring`. Works in light and dark because it uses `--background`, `--foreground`, `--border`.
3. **Google "G" logo**: inline SVG component in the same file (official 4-colour G, never recoloured). Label from mode: login = "Continue with Google", signup = "Sign up with Google" (matches the GIS `text` option used for the hidden button, so the wording is consistent).
4. **Overlay alignment**:
   - GIS button width stays 200-400px (existing clamp, L72-L73). The card is `max-w-md` with `p-8`, so the inner width is about 384px, which fits.
   - GIS `size: "large"` is 40px high, our visual is 44px (`h-11`). Fix with `transform: scaleY(1.1)` and `transform-origin: top` on the hidden container, or set the visual to `h-10`. Decide during build after a visual check. Existing `ResizeObserver` re-render (L93-L98) is kept.
5. **Loading state**: replace the text "Loading Google Sign-In..." with a theme-coloured skeleton of the same `h-11` size, so the layout does not jump.
6. **Processing state**: keep the existing "Authenticating..." overlay and `disabled` handling, restyled with the same tokens.
7. **Placement in `account.tsx`**: move the divider + Google button directly under the main Sign In / Register button, before the "Don't have an account?" line, so the two actions sit together. Divider text: "or" (shorter, matches the page's quiet tone). This is a layout change in 2 places (L617-L621, L703-L707).
8. **Hide rules unchanged** (F4): disabled or missing config still renders nothing.
9. **Accessibility**: visual layer is `aria-hidden`; the GIS iframe keeps its own accessible name and keyboard focus. The group shows a focus ring through `focus-within`. Hidden layer must stay focusable (do not use `display:none` or `visibility:hidden`, the click would stop working).

## 6. Acceptance Criteria
| ID | Given / When / Then | Verified by | Result |
|---|---|---|---|
| AC-1 | Google enabled in admin; on Sign In tab, the Google button has the same height, radius, border, font style as the form's inputs/buttons. | Visual, desktop | Not run |
| AC-2 | Same on the Register tab with the text "Sign up with Google". | Visual | Not run |
| AC-3 | Clicking the visible button opens the Google account chooser and returns an ID token to `handleGoogleAuthLogin` / `handleGoogleAuthSignup` (existing flows unchanged). | Manual | Not run |
| AC-4 | Dark mode (`.dark`): button text, border and background follow the tokens and are readable. | Visual | Not run |
| AC-5 | Mobile widths (320, 375, 414px): no horizontal scroll, the click area still covers the whole visual button. | Visual + manual click on edges | Not run |
| AC-6 | Window resize and rotate: the overlay re-aligns. | Manual | Not run |
| AC-7 | Keyboard: Tab reaches the button, focus ring shows, Enter opens Google. | Manual | Not run |
| AC-8 | Admin disables Google: no divider and no button shown (as today). | Manual | Not run |
| AC-9 | Existing flows: existing user login, new-user to profile-completion, and register tab flow behave as before. | Manual | Not run |
| AC-10 | `npx --no-install tsc --noEmit` and `npm run lint` pass. No test script exists in `package.json`, so no unit tests run. | Commands | Not run |

## 7. Pre-Mortem & Risks
| Risk | Impact | Mitigation |
|---|---|---|
| Overlay misaligned (iframe smaller than the visual) | Part of the visible button does nothing when clicked | Size the hidden container to the exact visual box; test edges at each width (AC-5). |
| Google changes the iframe internals | Overlay still works, because only the container is styled, not the iframe content | Do not style Google's inner elements. Existing `!max-w-full` iframe rules stay. |
| Brand-guideline non-compliance | Google could flag the OAuth consent/branding review | Official G logo, official wording, no recolouring. Re-check the guideline page before release. |
| Hidden layer blocks clicks on other items | Wrong element receives the click | Hidden layer is clipped to the button box with `overflow-hidden`. |
| The user does not see the button because of config (F4) | Redesign has no visible effect | Check the admin setting and `/auth/google/config` first (open question in section 3). |
| Clickjacking-style concern of an invisible layer | Looks risky, but both layers are our own page and the iframe is Google's own button for the same action the user sees | Nothing sensitive is hidden; the label always states "Google". |

## 8. Build Steps
1. [ ] Confirm the open question: does `/auth/google/config` return `enabled: true` for this business? (Proceeded with Option B per user request.)
2. [x] Add the inline Google "G" SVG and the themed visual layer in `google-auth-button.tsx`.
3. [x] Make the GIS container the hidden overlay; align size (`h-10` GIS container with `origin-top scale-y-110` inside `h-11` clipped overlay).
4. [x] Replace the loading placeholder with a same-size skeleton; restyle the processing overlay.
5. [x] Update both call sites in `account.tsx` (position under main button, divider text).
6. [ ] Run `npx --no-install tsc --noEmit`, `npm run lint`, `npx --no-install prettier --check` on the changed files; then `prettier --write` only on those files.
7. [ ] Manual checks AC-1 to AC-9 in the browser (`npm run dev`), light and dark, desktop and mobile.

## 9. Not Verified Yet
- Nothing was run or viewed in a browser while writing this plan. Findings come from reading the code only.
- Whether Google sign-in is currently enabled for this business.
- Final overlay alignment values and the current Google branding guideline wording.

## 10. Decision Needed
Approve Option B (recommended), or choose A / D. Also answer the open question about whether the button is visible today.
