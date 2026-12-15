import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { buildWhatsAppOrderMessage, getWhatsAppProductOrderHref } from "./contact.ts";

describe("buildWhatsAppOrderMessage", () => {
  it("includes product details and prefilled customer template with country = India", () => {
    const message = buildWhatsAppOrderMessage({
      productName: "Supima Cotton Polo",
      productUrl: "https://makerman.in/product/123",
      size: "L",
      color: "Navy Blue",
      quantity: 2,
      unitPrice: 1499,
      storeName: "MAKERMAN",
    });

    assert.match(message, /Product Name: Supima Cotton Polo/);
    assert.match(message, /Product Link: https:\/\/makerman\.in\/product\/123/);
    assert.match(message, /Size: L/);
    assert.match(message, /Color: Navy Blue/);
    assert.match(message, /Quantity: 2/);
    assert.match(message, /Price: ₹2,998/);
    assert.match(message, /Name = /);
    assert.match(message, /contact number = /);
    assert.match(message, /address = /);
    assert.match(message, /Landmark = /);
    assert.match(message, /city = /);
    assert.match(message, /state = /);
    assert.match(message, /country = India/);
    assert.match(message, /Pincode = /);
  });

  it("falls back cleanly when size or color are omitted", () => {
    const message = buildWhatsAppOrderMessage({
      productName: "Leather Belt",
      productUrl: "https://makerman.in/product/456",
      size: null,
      color: "",
    });

    assert.match(message, /Size: Not specified/);
    assert.match(message, /Color: Default/);
    assert.match(message, /country = India/);
  });
});

describe("getWhatsAppProductOrderHref", () => {
  it("targets the client's normalized WhatsApp number with encoded order text", () => {
    const href = getWhatsAppProductOrderHref("9820441120", {
      productName: "Linen Shirt",
      productUrl: "https://makerman.in/product/789",
      size: "M",
      color: "White",
      storeName: "MAKERMAN",
    });

    assert.ok(href.startsWith("https://wa.me/919820441120?text="));
    const decodedText = decodeURIComponent(href.split("?text=")[1] ?? "");
    assert.match(decodedText, /Product Name: Linen Shirt/);
    assert.match(decodedText, /Product Link: https:\/\/makerman\.in\/product\/789/);
    assert.match(decodedText, /Size: M/);
    assert.match(decodedText, /Color: White/);
    assert.match(decodedText, /country = India/);
  });

  it("returns # when phone number is missing", () => {
    const href = getWhatsAppProductOrderHref("", {
      productName: "Linen Shirt",
      productUrl: "https://makerman.in/product/789",
    });

    assert.equal(href, "#");
  });
});
