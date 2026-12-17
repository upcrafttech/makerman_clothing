# Handoff: Guest Cart & Wishlist Persistence Strategy
Date: 2026-12-16   Project: makerman_clothing   Branch: main   PR: none

## Goal
Design and implement multi-day (3+ days) cart and wishlist persistence so visitors returning days later without signing up still see their saved items.

## Done
- Shipped WhatsApp order CTA, product-card/PDP description cleanup, mobile PDP breadcrumb hiding, compact store filters, and DM Sans typography; committed by user in `68e9c18` (files: src/lib/contact.ts, src/lib/contact.test.ts, src/routes/product.$id.tsx, src/components/product/product-card.tsx, src/components/product/quick-view-modal.tsx, src/routes/store.tsx, src/routes/__root.tsx, src/styles.css).
- Investigated current cart/wishlist persistence in src/lib/shop-store.tsx, src/lib/auth-store.ts, src/routes/checkout.tsx, and src/hooks/use-api.ts.

## Not done
- Guest cart & wishlist persistence in src/lib/shop-store.tsx (not yet implemented; waiting to start in next session).
- Long-term backend guest token/table support in upcraft-backed (deferred to Stage 2 if needed).

## Decisions (and why)
- Stage 1 (recommended now) — Guest localStorage + Auto-Merge on Sign-In: Zero backend changes, localStorage (`makerman.v1`) does not expire after 3 days unlike JWT (`makerman.auth`), pairs with guest Order on WhatsApp, and merges into `/cart/items` and `/wishlist/items` upon login (when `POST /orders` needs auth token). Rejected Stage 2 upfront (`HttpOnly` guest cookie + backend tables) to avoid backend schema/API delay before needed.
- Stage 2 (future option) — Backend guest session ID: Only add later if Safari 7-day client-storage eviction, cross-device guest sync, or admin-panel abandoned-cart reminders are required.

## Files changed
- docs/handoffs/2026-12-16-0015-guest-cart-wishlist-persistence.md - Created handoff for guest cart/wishlist persistence (working tree otherwise clean at commit `68e9c18`).

## Verification
- `git status`, `git branch --show-current`, `git diff --stat` -> clean working tree on `main` at commit `68e9c18`.
- `node --test "src/lib/*.test.ts"` -> 59/59 passed prior to `68e9c18` (not re-run in this handoff turn).

## Open problems
- Currently `addToCart` and `toggleWishlist` in src/lib/shop-store.tsx redirect unauthenticated users to `/account`, and hydration clears `cart` and `wishlist` whenever `authStore.getToken()` is missing or JWT expired.
- Safari ITP can clear JS-writable `localStorage` after ~7 days of no visits; acceptable for Stage 1 (3-day target).

## Next step
Implement Stage 1 (Guest `localStorage` persistence + auto-merge on sign-in) in src/lib/shop-store.tsx: allow unauthenticated `addToCart`/`toggleWishlist`, keep guest `cart`/`wishlist` across hydration, and merge into `/cart/items` and `/wishlist/items` upon authentication.

## Context message for the next session
```
Continue work in makerman_clothing on branch main.
Use the context-loader skill, then read docs/handoffs/2026-12-16-0015-guest-cart-wishlist-persistence.md and confirm your understanding in 5 lines or fewer.
Goal: Persist guest cart and wishlist items for 3+ days without sign-up and merge them on sign-in.
State: Previous PDP/WhatsApp/store/DM Sans updates are committed in 68e9c18 with clean git status; guest persistence in src/lib/shop-store.tsx is not started yet.
Key decisions: Ship Stage 1 (guest localStorage makerman.v1 + auto-merge on sign-in) first with no backend changes; defer Stage 2 (backend guestId cookie/DB) unless cross-device or abandoned-cart recovery is needed.
Do not redo: Do not require sign-in for addToCart/toggleWishlist or wipe guest cart/wishlist when authStore.getToken() is null.
Next step: Update src/lib/shop-store.tsx to persist guest cart and wishlist in localStorage, revalidate against live products, and auto-merge to backend on sign-in.
Rules: follow the project AGENTS.md and workspace .agents/rules; git writes need my approval unless this is a scheduled run.
```
