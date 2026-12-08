import type { CartLine, Product } from "@/types";
import type { ApiCartItem } from "@/types/api";

export type ProductResolver = (productId: string) => Product | undefined;

export interface MappedBackendCart {
  cartLines: CartLine[];
  itemIdByLineId: Map<string, string>;
}

/**
 * Converts backend cart items into frontend CartLines, preserving the backend-resolved variant UUID,
 * flagging unavailable variants without guessing, keeping legacy variantless fallback behavior, and
 * merging duplicate line IDs so React list keys stay unique.
 */
export function mapApiCartItemsToCartLines(
  apiCartItems: ApiCartItem[],
  resolveProduct: ProductResolver,
): MappedBackendCart {
  const mergedLineMap = new Map<string, CartLine>();
  const itemIdByLineId = new Map<string, string>();

  for (const apiCartItem of apiCartItems) {
    const product = resolveProduct(apiCartItem.productId);
    const productId = product?.id ?? apiCartItem.productId;
    const isVariantUnavailable = Boolean(apiCartItem.variantUnavailable);

    let variantId = apiCartItem.variantUuid ?? "";
    if (!variantId && !isVariantUnavailable && !apiCartItem.sizeLabel) {
      const firstInStockVariant =
        product?.variants?.find((variant) => variant.quantity > 0) ?? product?.variants?.[0];
      variantId = firstInStockVariant?.id ?? "";
    }

    const lineId = `${productId}|${variantId}`;
    const existingLine = mergedLineMap.get(lineId);

    if (existingLine) {
      existingLine.quantity += apiCartItem.quantity;
      if (isVariantUnavailable) {
        existingLine.variantUnavailable = true;
      }
    } else {
      mergedLineMap.set(lineId, {
        id: lineId,
        productId,
        variantId,
        quantity: apiCartItem.quantity,
        ...(isVariantUnavailable ? { variantUnavailable: true } : {}),
        ...(apiCartItem.sizeLabel ? { sizeLabel: apiCartItem.sizeLabel } : {}),
        ...(apiCartItem.colorName ? { colorName: apiCartItem.colorName } : {}),
      });
      itemIdByLineId.set(lineId, apiCartItem.id);
    }
  }

  return {
    cartLines: Array.from(mergedLineMap.values()),
    itemIdByLineId,
  };
}

/**
 * Finds the backend cart item corresponding to a specific productId and variantId pair so
 * subsequent PUT/DELETE calls target the matching variant row rather than the first product row.
 */
export function findMatchingApiCartItem(
  apiCartItems: ApiCartItem[],
  productId: string,
  variantId: string,
): ApiCartItem | undefined {
  const normalizedVariantId = variantId || "";
  return apiCartItems.find(
    (apiCartItem) =>
      apiCartItem.productId === productId &&
      (apiCartItem.variantUuid ?? "") === normalizedVariantId,
  );
}
