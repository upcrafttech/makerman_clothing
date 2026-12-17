import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  buildCartMergeActions,
  mergeCartWithSavedLines,
  selectMissingWishlistProductIds,
} from "./guest-sync.ts";
import type { ApiCartItem, ApiWishlistItem } from "../types/api.ts";
import type { CartLine, Product } from "../types/index.ts";

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: "11111111-1111-1111-1111-111111111111",
    slug: "classic-kurta",
    name: "Classic Kurta",
    category: "kurtas",
    categoryLabel: "Kurtas",
    gender: "men",
    collections: [],
    price: 1299,
    shortDescription: "",
    description: "",
    material: "Cotton",
    fit: "Regular",
    care: [],
    details: [],
    colors: [{ name: "Ivory", hex: "#efe9df" }],
    sizes: ["M", "L"],
    rating: 4.5,
    reviewCount: 4,
    images: [],
    inStock: true,
    stockCount: 10,
    tags: [],
    createdAt: "2026-01-01T00:00:00Z",
    variants: [
      { id: "var-m", sizeLabel: "M", colorName: "Ivory", colorCode: "#efe9df", quantity: 5 },
      { id: "var-l", sizeLabel: "L", colorName: "Ivory", colorCode: "#efe9df", quantity: 5 },
    ],
    ...overrides,
  };
}

function makeApiCartItem(overrides: Partial<ApiCartItem> = {}): ApiCartItem {
  return {
    id: "ci-1",
    productId: "11111111-1111-1111-1111-111111111111",
    productName: "Classic Kurta",
    productImage: null,
    variantUuid: "var-m",
    sizeLabel: "M",
    colorName: "Ivory",
    variantUnavailable: false,
    quantity: 1,
    price: 1299,
    subtotal: 1299,
    ...overrides,
  };
}

describe("buildCartMergeActions", () => {
  it("adds all active guest lines when merging an anonymous cart on sign-in", () => {
    const product = makeProduct();
    const guestCart: CartLine[] = [
      { id: `${product.id}|var-m`, productId: product.id, variantId: "var-m", quantity: 2 },
      { id: `${product.id}|var-l`, productId: product.id, variantId: "var-l", quantity: 1, savedForLater: true },
    ];

    const actions = buildCartMergeActions({
      guestCart,
      apiCartItems: [makeApiCartItem({ id: "ci-1", variantUuid: "var-m", quantity: 1 })],
      isSameOwner: false,
      resolveProduct: (id) => (id === product.id ? product : undefined),
    });

    assert.deepEqual(actions, [
      {
        type: "add",
        productId: product.id,
        variantUuid: "var-m",
        quantity: 2,
        price: 1299,
      },
    ]);
  });

  it("does not duplicate existing server items when the same user re-authenticates after token expiry", () => {
    const product = makeProduct();
    const guestCart: CartLine[] = [
      { id: `${product.id}|var-m`, productId: product.id, variantId: "var-m", quantity: 1 },
      { id: `${product.id}|var-l`, productId: product.id, variantId: "var-l", quantity: 3 },
    ];

    const actions = buildCartMergeActions({
      guestCart,
      apiCartItems: [
        makeApiCartItem({ id: "ci-1", variantUuid: "var-m", quantity: 1 }),
        makeApiCartItem({ id: "ci-2", variantUuid: "var-l", quantity: 1 }),
      ],
      isSameOwner: true,
      resolveProduct: (id) => (id === product.id ? product : undefined),
    });

    assert.deepEqual(actions, [
      {
        type: "update",
        itemId: "ci-2",
        quantity: 3,
      },
    ]);
  });
});

describe("selectMissingWishlistProductIds", () => {
  it("skips products already present in the server wishlist and deduplicates guest slugs", () => {
    const kurta = makeProduct({ id: "11111111-1111-1111-1111-111111111111", slug: "classic-kurta" });
    const shirt = makeProduct({ id: "22222222-2222-2222-2222-222222222222", slug: "linen-shirt" });
    const apiWishlist: ApiWishlistItem[] = [
      {
        id: "wl-1",
        productId: kurta.id,
        productName: kurta.name,
        productImage: null,
        productPrice: kurta.price,
      },
    ];

    const missingIds = selectMissingWishlistProductIds(
      ["classic-kurta", "linen-shirt", shirt.id, "unknown-slug"],
      apiWishlist,
      (key) => {
        if (key === kurta.slug || key === kurta.id) return kurta;
        if (key === shirt.slug || key === shirt.id) return shirt;
        return undefined;
      },
    );

    assert.deepEqual(missingIds, [shirt.id]);
  });
});

describe("mergeCartWithSavedLines", () => {
  it("keeps local savedForLater lines alongside fresh server bag lines", () => {
    const serverLines: CartLine[] = [
      { id: "p1|v1", productId: "p1", variantId: "v1", quantity: 1 },
    ];
    const previousLines: CartLine[] = [
      { id: "p1|v1", productId: "p1", variantId: "v1", quantity: 2 },
      { id: "p2|v2", productId: "p2", variantId: "v2", quantity: 1, savedForLater: true },
    ];

    const merged = mergeCartWithSavedLines(serverLines, previousLines);
    assert.deepEqual(merged, [
      { id: "p1|v1", productId: "p1", variantId: "v1", quantity: 1 },
      { id: "p2|v2", productId: "p2", variantId: "v2", quantity: 1, savedForLater: true },
    ]);
  });
});
