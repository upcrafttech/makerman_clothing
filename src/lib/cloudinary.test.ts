import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { getSharePreviewImageUrl } from "./cloudinary.ts";

describe("getSharePreviewImageUrl", () => {
  it("replaces an existing f_auto transformation with a pinned JPEG one", () => {
    assert.equal(
      getSharePreviewImageUrl(
        "https://res.cloudinary.com/demo/image/upload/f_auto,q_auto,c_limit,w_900/v123/shirts/polo",
      ),
      "https://res.cloudinary.com/demo/image/upload/f_jpg,q_auto,c_limit,w_1200/v123/shirts/polo.jpg",
    );
  });

  it("adds the transformation and swaps the extension for an untransformed Cloudinary URL", () => {
    assert.equal(
      getSharePreviewImageUrl("https://res.cloudinary.com/demo/image/upload/v123/shirts/polo.webp"),
      "https://res.cloudinary.com/demo/image/upload/f_jpg,q_auto,c_limit,w_1200/v123/shirts/polo.jpg",
    );
  });

  it("leaves non-Cloudinary and empty URLs unchanged", () => {
    assert.equal(getSharePreviewImageUrl("/images/p-shirt-1.jpg"), "/images/p-shirt-1.jpg");
    assert.equal(getSharePreviewImageUrl("https://images.unsplash.com/a.jpg"), "https://images.unsplash.com/a.jpg");
    assert.equal(getSharePreviewImageUrl(undefined), "");
  });
});
