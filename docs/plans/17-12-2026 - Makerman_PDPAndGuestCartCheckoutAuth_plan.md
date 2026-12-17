# Makerman Clothing - Single Product Page Cleanup, Guest Cart/Wishlist & Checkout Login Gate Plan

## Task Level: T2
## Status: Done

## 1. Confirmed Understanding
- **Business goal and user outcome**:
  1. Simplify the single product page (`/product/$id`) so shoppers see only the essential buying view: full-frame product images (`object-contain` fitting within desktop viewport), name, price, color selector, size selector, quantity selector, wishlist heart, Add to Cart, Buy Now, and Order on WhatsApp buttons — plus Related Products below — without Breadcrumbs, `Product Details` description block, Assurance Box, Materials/Shipping/Fit accordions, Editorial Highlights box, or Verified Reviews.
  2. Allow shoppers to add items to Cart (`addToCart`, `moveWishlistToCart`) and Wishlist (`toggleWishlist`) immediately without forcing login, persisting guest cart and wishlist in `localStorage` (`makerman.v1`) across reloads and multi-day visits, and auto-merging them into backend `/cart/items` and `/wishlist/items` upon sign-in.
  3. Require customer authentication on `/checkout` via an inline Sign In / Register / Google / OTP card (with Order Summary visible) before showing delivery address & payment and before allowing `POST /orders`.
- **In scope**:
  - `src/routes/product.$id.tsx` layout cleanup.
  - `src/lib/shop-store.tsx` + pure merge/hydration helper in `src/lib/guest-sync.ts` for guest persistence and login auto-merge.
  - Shared `src/components/auth/customer-auth-card.tsx` extracted from `src/routes/account.tsx` and reused in `src/routes/checkout.tsx`.
  - Unit tests in `src/lib/guest-sync.test.ts`.
- **Out of scope (Non-goals)**:
  - Backend schema/API changes in `upcraft-backed` (Stage 2 server-side guest token/abandoned cart remains deferred).
  - Removing `ProductCard` / `QuickViewModal` functionality.

## 2. Assumptions & Constraints
| Item | Classification (CONFIRMED / ASSUMPTION) | Detail |
|---|---|---|
| PDP sections to remove | CONFIRMED | Remove `Product Details` section, Assurance Box, Accordions (Materials/Shipping/Fit), and Editorial Highlights; keep Wishlist heart, Reviews, and Related Products. |
| Checkout login UX | CONFIRMED | Inline Sign In / Register / Google / OTP gate at start of `/checkout` with Order Summary visible; after sign-in, merge guest cart/wishlist and stay on `/checkout` for address & payment. |
| Backend auth on `/cart` & `/wishlist` | CONFIRMED | `CartController` and `WishlistController` require `bearerAuth`; `POST /orders/quote` is `permitAll()` so Order Summary quote still works before login. |
| Guest persistence storage | ASSUMPTION | `localStorage` key `makerman.v1` is sufficient for multi-day retention on standard browsers (Safari 7-day ITP eviction accepted for Stage 1). |

## 3. Pre-Mortem & Material Risks (T2)
- **Weakest link**: Race condition or duplication when merging guest cart/wishlist into backend right as `signIn` triggers `syncFromBackend()`.
- **Top 3 failure modes**:
  1. `syncFromBackend()` overwrites `state.cart`/`state.wishlist` before guest items are pushed to `/cart/items` and `/wishlist/items`.
  2. Wishlist merge fails with `BusinessRuleException` ("Product already in wishlist") if the user already had that item wishlisted on their account.
  3. Token expiry on reload wipes `localStorage` `cart` and `wishlist` if hydration treats `!token` as "clear cart/wishlist".
- **Mitigation / prevention**:
  - Preserve `parsed.cart` and `parsed.wishlist` during hydration even when unauthenticated.
  - Run guest merge (`mergeGuestItemsToBackend`) inside `syncFromBackend` using a ref snapshot of guest items *before* replacing state with server cart/wishlist, skipping duplicate wishlist items already present on the server and preserving local `savedForLater` lines.
  - Guard `handlePlaceOrder` on `/checkout` with `authStore.getToken()` in addition to the UI gate.

## 4. Architecture Decision Record (ADR) Reference
- N/A (Stage 1 client-side `localStorage` + auto-merge strategy already recorded in `docs/handoffs/2026-12-16-0015-guest-cart-wishlist-persistence.md`).

## 5. Acceptance Criteria
| ID | Criterion (Given / When / Then) | Basis | Verified by | Result |
|---|---|---|---|---|
| AC-1 | Given a single product page `/product/$id`, when rendered, then `Product Details`, Assurance Box, Materials/Shipping/Fit accordions, and Editorial Highlights are not shown, while pictures, name, price, color, size, quantity, Add to Cart, Buy Now, Order on WhatsApp, Wishlist heart, Reviews, and Related Products remain visible. | CONFIRMED | `vite build` + code inspection | Passed |
| AC-2 | Given an unauthenticated visitor, when clicking Add to Cart, Move to Bag, or Wishlist heart, then the item is saved directly to cart/wishlist (`makerman.v1`) without redirecting to `/account`, and survives page reload. | CONFIRMED | `guest-sync.test.ts` + code inspection | Passed |
| AC-3 | Given an unauthenticated visitor with guest cart and wishlist items, when signing in on `/checkout` (or `/account`), then guest items merge into backend `/cart` and `/wishlist` without losing items or failing on wishlist duplicates. | CONFIRMED | `guest-sync.test.ts` | Passed |
| AC-4 | Given an unauthenticated visitor on `/checkout`, when viewing `/checkout`, then an inline Sign In / Register card is shown alongside Order Summary, and signing in immediately reveals delivery address & payment steps on `/checkout`. | CONFIRMED | `vite build` + code inspection | Passed |

## 6. Affected Code
| # | File | Component / Symbol | Change | Purpose |
|---|---|---|---|---|
| 1 | `src/routes/product.$id.tsx` | `ProductDetailPage` | Modified | Remove Editorial Highlights, Product Details section, Assurance Box, and Accordions |
| 2 | `src/lib/guest-sync.ts` | `buildCartMergeRequests`, `selectMissingWishlistProductIds`, `mergeCartWithSavedLines` | New | Pure testable helpers for guest hydration & backend merge |
| 3 | `src/lib/guest-sync.test.ts` | Unit tests | New | Verify guest merge, duplicate wishlist skipping, and saved-for-later preservation |
| 4 | `src/lib/shop-store.tsx` | `ShopProvider` | Modified | Allow guest cart/wishlist, preserve across hydration, merge on sign-in |
| 5 | `src/components/auth/customer-auth-card.tsx` | `CustomerAuthCard` | New | Shared login/register/Google/OTP/reset-password form |
| 6 | `src/routes/account.tsx` | `AccountPage` | Modified | Reuse `CustomerAuthCard` when unauthenticated |
| 7 | `src/routes/checkout.tsx` | `CheckoutPage` | Modified | Gate checkout behind `CustomerAuthCard` when unauthenticated + defensive guard in `handlePlaceOrder` |

## 7. Implementation Checklist
- [x] Baseline tests run (`59/59` passed via `node --test "src/lib/*.test.ts"`)
- [x] Step 1: Clean up `src/routes/product.$id.tsx`
- [x] Step 2: Add `src/lib/guest-sync.ts` + tests and update `src/lib/shop-store.tsx`
- [x] Step 3: Extract `CustomerAuthCard` and integrate into `account.tsx` and `checkout.tsx`
- [x] Step 4: Run `verify`, `tsc`, `eslint`, `vite build`, and unit tests
