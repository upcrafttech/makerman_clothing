import { findMatchingApiCartItem } from "./cart-sync.ts";
import type { CartLine, Product } from "../types/index.ts";
import type { ApiCartItem, ApiWishlistItem } from "../types/api.ts";

export type ProductLookup = (productIdOrSlug: string) => Product | undefined;

export type CartMergeAction =
  | {
      type: "add";
      productId: string;
      variantUuid: string | null;
      quantity: number;
      price: number;
    }
  | {
      type: "update";
      itemId: string;
      quantity: number;
    };

/**
 * Computes backend cart mutations needed to merge a browser's local cart into the authenticated user's
 * server cart without duplicating items if the browser cart already belonged to the same signed-in user.
 */
export function buildCartMergeActions(params: {
  guestCart: CartLine[];
  apiCartItems: ApiCartItem[];
  isSameOwner: boolean;
  resolveProduct: ProductLookup;
}): CartMergeAction[] {
  const { guestCart, apiCartItems, isSameOwner, resolveProduct } = params;
  const actions: CartMergeAction[] = [];

  for (const line of guestCart) {
    if (line.savedForLater || line.quantity <= 0 || line.variantUnavailable) {
      continue;
    }

    const product = resolveProduct(line.productId);
    const resolvedProductId = product?.id ?? line.productId;
    if (!resolvedProductId) continue;

    if (isSameOwner) {
      const existingApiItem = findMatchingApiCartItem(
        apiCartItems,
        resolvedProductId,
        line.variantId,
      );
      if (existingApiItem) {
        if (line.quantity !== existingApiItem.quantity) {
          actions.push({
            type: "update",
            itemId: existingApiItem.id,
            quantity: line.quantity,
          });
        }
        continue;
      }
    }

    actions.push({
      type: "add",
      productId: resolvedProductId,
      variantUuid: line.variantId || null,
      quantity: line.quantity,
      price: product?.price ?? 0,
    });
  }

  return actions;
}

/**
 * Resolves guest wishlist slugs/IDs to unique backend product UUIDs that are not yet present in the
 * customer's server wishlist, avoiding duplicate-item errors on merge.
 */
export function selectMissingWishlistProductIds(
  guestWishlist: string[],
  apiWishlistItems: ApiWishlistItem[],
  resolveProduct: ProductLookup,
): string[] {
  const existingProductIds = new Set(apiWishlistItems.map((item) => item.productId));
  const toAdd: string[] = [];

  for (const slugOrId of guestWishlist) {
    const product = resolveProduct(slugOrId);
    const productId = product?.id ?? (isUuidLike(slugOrId) ? slugOrId : null);
    if (!productId || existingProductIds.has(productId)) {
      continue;
    }
    existingProductIds.add(productId);
    toAdd.push(productId);
  }

  return toAdd;
}

/**
 * Preserves local "Save for later" cart lines when refreshing active bag lines from the backend.
 */
export function mergeCartWithSavedLines(
  serverCartLines: CartLine[],
  previousCartLines: CartLine[],
): CartLine[] {
  const serverIds = new Set(serverCartLines.map((line) => line.id));
  const savedLines = previousCartLines.filter(
    (line) => Boolean(line.savedForLater) && !serverIds.has(line.id),
  );
  return [...serverCartLines, ...savedLines];
}

/** Checks whether a string looks like a canonical UUID. */
function isUuidLike(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}
