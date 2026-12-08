import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { findMatchingApiCartItem, mapApiCartItemsToCartLines } from "./cart-sync.ts";
import type { ApiCartItem } from "../types/api.ts";
import type { Product } from "../types/index.ts";

function makeProduct(overrides: Partial<Product> = {}): Product {
  return {
    id: "prod-polo",
    slug: "boss-polo",
    name: "Boss Polo",
    category: "polos",
    categoryLabel: "Polos",
    gender: "men",
    collections: [],
    price: 1099,
    shortDescription: "",
    description: "",
    material: "Cotton",
    fit: "Regular",
    care: [],
    details: [],
    colors: [
      { name: "Beige", hex: "#d4b896" },
      { name: "Black", hex: "#111111" },
    ],
    sizes: ["M", "L"],
    rating: 4.5,
    reviewCount: 10,
    images: [],
    inStock: true,
    stockCount: 10,
    tags: [],
    createdAt: "2026-01-01T00:00:00Z",
    variants: [
      { id: "var-beige-m", sizeLabel: "M", colorName: "Beige", colorCode: "#d4b896", quantity: 5 },
      { id: "var-black-l", sizeLabel: "L", colorName: "Black", colorCode: "#111111", quantity: 5 },
    ],
    ...overrides,
  };
}

function makeApiItem(overrides: Partial<ApiCartItem> = {}): ApiCartItem {
  return {
    id: "cart-item-1",
    productId: "prod-polo",
    productName: "Boss Polo",
    productImage: null,
    variantUuid: "var-beige-m",
    sizeLabel: "M",
    colorName: "Beige",
    variantUnavailable: false,
    quantity: 1,
    price: 1099,
    subtotal: 1099,
    ...overrides,
  };
}

describe("mapApiCartItemsToCartLines", () => {
  it("preserves exact variantUuid for multiple variants of the same product", () => {
    const product = makeProduct();
    const { cartLines, itemIdByLineId } = mapApiCartItemsToCartLines(
      [
        makeApiItem({ id: "ci-1", variantUuid: "var-beige-m", sizeLabel: "M", colorName: "Beige", quantity: 1 }),
        makeApiItem({ id: "ci-2", variantUuid: "var-black-l", sizeLabel: "L", colorName: "Black", quantity: 2 }),
      ],
      () => product,
    );

    assert.equal(cartLines.length, 2);
    assert.deepEqual(cartLines[0], {
      id: "prod-polo|var-beige-m",
      productId: "prod-polo",
      variantId: "var-beige-m",
      quantity: 1,
      sizeLabel: "M",
      colorName: "Beige",
    });
    assert.deepEqual(cartLines[1], {
      id: "prod-polo|var-black-l",
      productId: "prod-polo",
      variantId: "var-black-l",
      quantity: 2,
      sizeLabel: "L",
      colorName: "Black",
    });
    assert.equal(itemIdByLineId.get("prod-polo|var-beige-m"), "ci-1");
    assert.equal(itemIdByLineId.get("prod-polo|var-black-l"), "ci-2");
  });

  it("keeps unavailable variant with empty variantId and variantUnavailable=true without guessing", () => {
    const product = makeProduct();
    const { cartLines } = mapApiCartItemsToCartLines(
      [
        makeApiItem({
          id: "ci-unavail",
          variantUuid: null,
          sizeLabel: "XL",
          colorName: "Navy",
          variantUnavailable: true,
          quantity: 1,
        }),
      ],
      () => product,
    );

    assert.equal(cartLines.length, 1);
    const unavailableLine = cartLines[0]!;
    assert.equal(unavailableLine.id, "prod-polo|");
    assert.equal(unavailableLine.variantId, "");
    assert.equal(unavailableLine.variantUnavailable, true);
    assert.equal(unavailableLine.sizeLabel, "XL");
    assert.equal(unavailableLine.colorName, "Navy");
  });

  it("falls back to first in-stock variant only for legacy rows with no variant info", () => {
    const product = makeProduct({
      variants: [
        { id: "var-oos", sizeLabel: "S", colorName: "Red", colorCode: "#f00", quantity: 0 },
        { id: "var-black-l", sizeLabel: "L", colorName: "Black", colorCode: "#111", quantity: 3 },
      ],
    });
    const { cartLines } = mapApiCartItemsToCartLines(
      [
        makeApiItem({
          id: "ci-legacy",
          variantUuid: null,
          sizeLabel: null,
          colorName: null,
          variantUnavailable: false,
          quantity: 1,
        }),
      ],
      () => product,
    );

    assert.equal(cartLines.length, 1);
    const legacyLine = cartLines[0]!;
    assert.equal(legacyLine.variantId, "var-black-l");
    assert.equal(legacyLine.variantUnavailable, undefined);
  });

  it("merges duplicate line ids and sums their quantities", () => {
    const product = makeProduct();
    const { cartLines, itemIdByLineId } = mapApiCartItemsToCartLines(
      [
        makeApiItem({ id: "ci-a", variantUuid: "var-black-l", quantity: 1 }),
        makeApiItem({ id: "ci-b", variantUuid: "var-black-l", quantity: 2 }),
      ],
      () => product,
    );

    assert.equal(cartLines.length, 1);
    const mergedLine = cartLines[0]!;
    assert.equal(mergedLine.id, "prod-polo|var-black-l");
    assert.equal(mergedLine.quantity, 3);
    assert.equal(itemIdByLineId.get("prod-polo|var-black-l"), "ci-a");
  });
});

describe("findMatchingApiCartItem", () => {
  it("matches by both productId and variantUuid instead of first product match", () => {
    const items: ApiCartItem[] = [
      makeApiItem({ id: "ci-1", productId: "prod-polo", variantUuid: "var-beige-m" }),
      makeApiItem({ id: "ci-2", productId: "prod-polo", variantUuid: "var-black-l" }),
    ];

    const matched = findMatchingApiCartItem(items, "prod-polo", "var-black-l");
    assert.equal(matched?.id, "ci-2");
  });

  it("matches legacy variantless item when variantId is empty", () => {
    const items: ApiCartItem[] = [
      makeApiItem({ id: "ci-1", productId: "prod-polo", variantUuid: "var-beige-m" }),
      makeApiItem({ id: "ci-legacy", productId: "prod-polo", variantUuid: null }),
    ];

    const matched = findMatchingApiCartItem(items, "prod-polo", "");
    assert.equal(matched?.id, "ci-legacy");
  });
});
