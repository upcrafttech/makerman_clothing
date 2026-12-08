# Plan: Wrong color count and wrong color-wise images (makerman.store)

Level: T2 (cross-layer: admin panel, backend, storefront). Status: **awaiting approval, no code changed.**
Sample product: `4baf12a0-9f5c-471e-81fb-e83e5716b7cf` (Boss polo; Beige, White, Jet Black, Dark Green).

## 1. Symptoms
1. Admin shows 4 colors, the storefront shows 5 (Beige, White, Black, Dark Green, Jet Black).
2. Selecting Jet Black (or "Black") shows 10 images, including green shirts, instead of 3 black + 1 general.
3. The extra "Black" swatch has no variants, so it shows "Out of Stock" with all sizes struck out.

## 2. Root causes (confirmed in code unless marked)

### RC1: Storefront invents colors from image tags (the 5th color)
`makerman_clothing/src/lib/adapters.ts:191-196` calls `registerColor()` for every image `colorName`. The color list should come only from variants, but images also add colors.
`registerColor` dedupes by exact hex or exact name. "Black" (#000000) vs "Jet Black" (other hex) never merge.
Evidence: admin header says **All (16)** but the tabs add up to 13 (1 + 3 + 3 + 3 + 3). Three images are tagged with a color that has no tab.
The storefront 10 images = Jet Black 3 + Dark Green 3 + stale "Black" 3 + General 1, so this is consistent.
**Unverified:** the stale rows (`product_images.color_name = 'Black'`). The DB tool had no `DATABASE_URL` this session. Step 0 below checks this.

### RC2: Admin never re-tags images when a color is renamed or removed
`ProductFormDialog.tsx:580-595` (`handleUpdateColor`) and `:597-616` (`handleRemoveColor`) only change `sizeGroups`. `images[].colorName/colorCode` keep the old value.
The image tabs are built from `distinctProductColors` (`:182-196`), so orphaned images are hidden. They are visible only under "All", and the user cannot see or fix them.

### RC3: Storefront image matching is far too fuzzy (all colors' pictures)
`makerman_clothing/src/lib/product-images.ts`:
- `COLOR_FAMILIES.black` contains `"dark"`. `isColorMatch` (`:121-133`) uses `normSource.includes(m)`, so "darkgreen" counts as black family. **Dark Green images match Jet Black**, and the reverse.
- `m.includes(normSource)` lets any short or substring name match many families.
- Rule 3 (`:112-118`) does substring matching on names (for example "black" inside "jetblack" matches, and also "green" inside "darkgreen").
- Fallbacks 2 and 3 (URL keyword match, positional index) can attach unrelated images.
Because explicit matches pass the fuzzy `isColorMatch`, even correctly tagged images cross-contaminate.

### RC4 (contributing): Backend stores free-text color with no canonical key
`ProductImage.colorName/colorCode` and `ProductVariant.colorName/colorCode` are independent strings (`ProductImage.java:34-38`). Nothing ties an image to a variant color. `ProductService.updateProduct` (`:319-327`) replaces all images with what the client sends, so the backend faithfully saves the stale tags.

## 3. Proposed fix

### Step 0: Verify against production data (read-only)
```sql
select color_name, color_code, count(*) from product_images
 where product_id = (select product_id from products where product_uuid='4baf12a0-9f5c-471e-81fb-e83e5716b7cf')
 group by 1,2;
select distinct color_name, color_code from product_variants where product_id = (same);
```
Expect: images tagged "Black" (x3) that match no variant. Needs `DATABASE_URL` for query-lens, or the user runs it.

### Step 1: Storefront (primary, fixes the live bug without a data change)
`makerman_clothing/src/lib/adapters.ts`
- Build `colors` from **variants only**. Use metafield and image colors only when the product has no variant colors.
- Drop image-only colors, so the 5th swatch disappears.

`makerman_clothing/src/lib/product-images.ts`
- Replace fuzzy `isColorMatch` for explicit image tags with **exact** match: normalized name equal, or hex equal.
- Remove `"dark"` and other modifier words from `COLOR_FAMILIES`. Do not use families for image selection at all (keep them, if at all, only for the legacy no-tags fallback).
- Remove positional fallback (rule 3) and URL keyword guessing when any image has an explicit color tag.
- If a color has no tagged images, return general images, or the full gallery if none are general. Never return another color's images.
- Add `product-images.test.ts` (none exists).

### Step 2: Admin panel (prevent recurrence)
`upcraft-admin-panel/src/pages/ProductFormDialog.tsx`
- `handleUpdateColor`: when name or hex changes, re-tag images that had the old name/hex to the new one (`form.setValue` on `images.*`).
- `handleRemoveColor`: move that color's images to General, or ask the user.
- Always show an "Unassigned/Other" tab for images whose color matches no current color, with a warning and a "reassign" action, so the "All (16) vs 13" gap is visible.
- On save, normalize: image tags not in the current color list become General (or block the save with a message).

### Step 3: Backend (defense in depth, small)
`upcraft-backed/.../ProductService.java` (`buildProductImages`)
- Optional: when the request has variants with colors, null out image `colorName/colorCode` that match no variant color (case-insensitive). No schema change, no API change.
- No migration needed.

### Step 4: Repair existing production data
Run the Step 0 query for every product. For stale tags, either re-save the product from the fixed admin, or run a reviewed one-off SQL update (needs your explicit approval; I will use `propose_write`, not run it directly).

## 4. Order and risk
1. Step 1 first, as a storefront-only hotfix (Netlify deploy, easy rollback). It fixes both symptoms for all products even before the data is cleaned.
2. Steps 2 and 3 next, then Step 4.
- Risk: products that relied on fuzzy matching (for example images tagged "Navy" for a "Navy Blue" color) will lose their images for that color. Mitigation: run Step 0 across all products first. If mismatches exist, normalize the data before deploying Step 1, or add a small explicit alias map.
- Contract: no API shape change, so `contract_check` should be clean (lens was unavailable this session; run it manually).

## 5. Acceptance criteria
- A product with 4 variant colors shows exactly 4 swatches.
- Selecting Jet Black shows only Jet Black images plus General (3 + 1 for the sample).
- Dark Green never shows black images, and the reverse.
- Renaming or removing a color in the admin leaves no orphaned image tags.
- Unit tests cover "Jet Black" vs "Dark Green", "Black" vs "Jet Black", a missing color, and general position FIRST/LAST.

## 6. Not verified
Production rows (DB unreachable), the lens `contract_check` (server failed to connect), and no code was run or built.
