import {
  createFileRoute,
  isRedirect,
  Link,
  notFound,
  redirect,
  useNavigate,
} from "@tanstack/react-router";
import {
  Check,
  ChevronLeft,
  ChevronRight,
  Heart,
  Maximize2,
  MessageCircle,
  Minus,
  Package,
  Plus,
  ShoppingBag,
} from "lucide-react";
import { useCallback, useEffect, useState, useMemo } from "react";
import { toast } from "sonner";

import { ProductCard } from "@/components/product/product-card";
import { ProductImageLightbox } from "@/components/product/product-image-lightbox";
import { ProductShareMenu } from "@/components/product/product-share-menu";
import { Rating } from "@/components/ui-kit/primitives";
import { Button } from "@/components/ui/button";
import { formatINR } from "@/lib/format";
import { useShop } from "@/lib/shop-store";
import { getWhatsAppProductOrderHref } from "@/lib/contact";
import { useHorizontalSwipe } from "@/hooks/use-horizontal-swipe";
import { cn } from "@/lib/utils";
import { productService } from "@/services";
import {
  adaptProduct,
  registerProducts,
  getRegisteredProduct,
} from "@/lib/adapters";
import { getImagesForColor } from "@/lib/product-images";
import { getVariantStock, isSizeAvailable, getFirstAvailableSize } from "@/lib/product-stock";
import { apiFetch } from "@/lib/api-client";
import { buildProductShareHead } from "@/lib/seo";
import { resolveSiteOrigin } from "@/lib/site-origin";
import type { ApiProduct, ApiPagedProducts } from "@/types/api";

export const Route = createFileRoute("/product/$id")({
  loader: async ({ params }) => {
    const rawParam = params.id?.trim() || "";

    // 1. Try registry by UUID or slug
    let product = getRegisteredProduct(rawParam);

    // 2. Fetch by UUID directly from backend if rawParam looks like a UUID
    const isUuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(rawParam);
    if (!product && isUuid) {
      try {
        const raw = await apiFetch<ApiProduct>(`/products/${rawParam}`);
        if (raw && raw.id) {
          product = adaptProduct(raw);
          registerProducts([product]);
        }
      } catch {
        /* fallback to active product list search */
      }
    }

    // 3. Fallback: Search all active products by slug, ID, or normalized product name (e.g. /product/kurtas or /product/test)
    if (!product) {
      try {
        const json = await apiFetch<ApiPagedProducts>("/products?page=0&size=100&status=ACTIVE");
        const adapted = (json.content ?? []).map(adaptProduct);
        registerProducts(adapted);

        const normalizedParam = rawParam.toLowerCase();
        const matched = adapted.find(
          (p) =>
            p.id.toLowerCase() === normalizedParam ||
            p.slug.toLowerCase() === normalizedParam ||
            p.name.toLowerCase() === normalizedParam ||
            p.name.toLowerCase().replace(/\s+/g, "-") === normalizedParam,
        );

        if (matched) {
          // If accessing via slug/name, redirect to canonical ID URL
          if (matched.id !== rawParam) {
            throw redirect({ to: "/product/$id", params: { id: matched.id } });
          }
          product = matched;
        }
      } catch (err) {
        if (isRedirect(err)) throw err;
      }
    }

    if (!product) {
      throw notFound();
    }
    const siteOrigin = await resolveSiteOrigin();
    return { product, siteOrigin };
  },
  notFoundComponent: ProductNotFoundView,
  head: ({ loaderData }) => {
    const p = loaderData?.product;
    if (!p) {
      return {
        meta: [
          { title: "Product Details — MAKERMAN" },
          { name: "description", content: "Makerman garment details, materials and fit." },
          { property: "og:title", content: "Makerman Garment" },
        ],
      };
    }
    return buildProductShareHead(p, loaderData.siteOrigin);
  },
  component: ProductDetailPage,
});

export function ProductDetailPage() {
  const { product, siteOrigin } = Route.useLoaderData();
  /** Canonical public link to this product, the same URL the preview tags describe. */
  const shareUrl = `${siteOrigin}/product/${product.id}`;
  const { addToCart, toggleWishlist, isWishlisted, markViewed, storeInfo, setCartOpen } = useShop();
  const navigate = useNavigate();

  const [selectedColor, setSelectedColor] = useState(product.colors[0]?.name ?? "");
  const [selectedSize, setSelectedSize] = useState(
    () => getFirstAvailableSize(product, product.colors[0]?.name ?? "") || "",
  );
  const [quantity, setQuantity] = useState(1);
  const [activeImageIndex, setActiveImageIndex] = useState(0);
  const [isLightboxOpen, setIsLightboxOpen] = useState(false);
  const [lightboxIndex, setLightboxIndex] = useState(0);

  const displayImages = useMemo(() => {
    return getImagesForColor(product, selectedColor);
  }, [product, selectedColor]);

  const handlePrevImage = useCallback(() => {
    if (displayImages.length <= 1) return;
    setActiveImageIndex((prev) => (prev > 0 ? prev - 1 : displayImages.length - 1));
  }, [displayImages.length]);

  const handleNextImage = useCallback(() => {
    if (displayImages.length <= 1) return;
    setActiveImageIndex((prev) => (prev < displayImages.length - 1 ? prev + 1 : 0));
  }, [displayImages.length]);

  const { swipeHandlers, consumeDidSwipe } = useHorizontalSwipe({
    enabled: displayImages.length > 1,
    onSwipeLeft: handleNextImage,
    onSwipeRight: handlePrevImage,
  });

  /** Resolve the currently selected variant by size+color match. */
  const selectedVariant = useMemo(
    () =>
      product.variants?.find(
        (v) => v.sizeLabel === selectedSize && v.colorName === selectedColor,
      ) ?? null,
    [product, selectedSize, selectedColor],
  );

  // When selectedColor changes, reset active image index and ensure selected size is available
  useEffect(() => {
    setActiveImageIndex(0);
    if (!isSizeAvailable(product, selectedSize, selectedColor)) {
      const firstAvailable = getFirstAvailableSize(product, selectedColor);
      setSelectedSize(firstAvailable ?? "");
    }
  }, [product, selectedColor, selectedSize]);

  const currentSizeStock = getVariantStock(product, selectedSize, selectedColor);
  const isCurrentSizeAvailable = Boolean(selectedSize) && currentSizeStock > 0;
  const isProductOutOfStock =
    !product.inStock ||
    (product.sizes.length > 0 &&
      product.sizes.every((s) => !isSizeAvailable(product, s, selectedColor)));

  useEffect(() => {
    markViewed(product.slug);
    window.scrollTo(0, 0);
  }, [product.slug, markViewed]);

  const wished = isWishlisted(product.slug);
  const relatedProducts = productService.related(product, 4);

  /** Adds the currently selected size+color variant to cart using variant UUID. */
  const handleAddToCart = () => {
    if (isProductOutOfStock) {
      toast.error("This product is currently out of stock");
      return;
    }
    if (!selectedSize) {
      toast.error("Please select a size first");
      return;
    }
    const availableStock = getVariantStock(product, selectedSize, selectedColor);
    if (availableStock <= 0) {
      toast.error(`Size ${selectedSize} is currently out of stock`);
      return;
    }
    if (quantity > availableStock) {
      toast.error(`Only ${availableStock} item(s) available in stock`);
      return;
    }
    addToCart(product.id, selectedVariant?.id ?? "", quantity);
  };

  /** Adds the selected variant to cart and navigates directly to checkout. */
  const handleBuyNow = () => {
    if (isProductOutOfStock) {
      toast.error("This product is currently out of stock");
      return;
    }
    const sizeToUse = selectedSize || getFirstAvailableSize(product, selectedColor) || "";
    if (!sizeToUse) {
      if (selectedSize) {
        toast.error(`Size ${selectedSize} is currently out of stock`);
      } else {
        toast.error("This product is currently out of stock");
      }
      return;
    }
    const availableStock = getVariantStock(product, sizeToUse, selectedColor);
    if (availableStock <= 0) {
      toast.error(`Size ${sizeToUse} is currently out of stock`);
      return;
    }
    if (quantity > availableStock) {
      toast.error(`Only ${availableStock} item(s) available in stock`);
      return;
    }
    if (!selectedSize) {
      setSelectedSize(sizeToUse);
    }
    const variantToUse =
      product.variants?.find((v) => v.sizeLabel === sizeToUse && v.colorName === selectedColor) ??
      selectedVariant;
    addToCart(product.id, variantToUse?.id ?? "", quantity);
    setCartOpen(false);
    navigate({ to: "/checkout" });
  };

  /** Validates variant availability and opens WhatsApp with prefilled product and customer order template. */
  const handleOrderOnWhatsApp = () => {
    if (isProductOutOfStock) {
      toast.error("This product is currently out of stock");
      return;
    }
    const resolvedSize =
      product.sizes.length > 0
        ? selectedSize || getFirstAvailableSize(product, selectedColor) || ""
        : "";
    if (product.sizes.length > 0 && !resolvedSize) {
      toast.error("Please select a size first");
      return;
    }
    const availableStock = getVariantStock(product, resolvedSize, selectedColor);
    if (product.sizes.length > 0 && availableStock <= 0) {
      toast.error(`Size ${resolvedSize} is currently out of stock`);
      return;
    }
    if (availableStock > 0 && quantity > availableStock) {
      toast.error(`Only ${availableStock} item(s) available in stock`);
      return;
    }
    if (product.sizes.length > 0 && !selectedSize) {
      setSelectedSize(resolvedSize);
    }
    const whatsAppHref = getWhatsAppProductOrderHref(storeInfo.whatsapp || storeInfo.phone, {
      productName: product.name,
      productUrl: shareUrl,
      size: resolvedSize || null,
      color: selectedColor || null,
      quantity,
      unitPrice: product.price,
      storeName: storeInfo.name,
    });
    if (!whatsAppHref || whatsAppHref === "#") {
      toast.error("WhatsApp ordering is currently unavailable");
      return;
    }
    window.open(whatsAppHref, "_blank", "noopener,noreferrer");
  };

  return (
    <div className="min-h-screen bg-background pb-24 lg:pb-12">
      <div className="container-page py-3 sm:py-5">
        {/* Main PDP Grid */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 lg:gap-10 items-start">
          {/* Left Column: Image Gallery */}
          <div className="lg:col-span-6 space-y-3">
            {/* Main Stage Image */}
            <div
              {...swipeHandlers}
              onClick={() => {
                if (consumeDidSwipe()) return;
                setLightboxIndex(activeImageIndex);
                setIsLightboxOpen(true);
              }}
              role="button"
              tabIndex={0}
              onKeyDown={(e) => {
                if (e.key === "ArrowLeft") {
                  e.preventDefault();
                  handlePrevImage();
                } else if (e.key === "ArrowRight") {
                  e.preventDefault();
                  handleNextImage();
                } else if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  setLightboxIndex(activeImageIndex);
                  setIsLightboxOpen(true);
                }
              }}
              aria-label={`Open full screen view of ${product.name}`}
              className="group relative aspect-[3/4] sm:aspect-[4/5] lg:aspect-auto lg:h-[clamp(420px,calc(100vh-14rem),680px)] w-full overflow-hidden bg-secondary rounded-sm cursor-zoom-in select-none touch-pan-y"
            >
              <img
                src={displayImages[activeImageIndex] ?? displayImages[0]}
                alt={`${product.name} - View ${activeImageIndex + 1}`}
                className="h-full w-full object-contain transition-transform duration-500 group-hover:scale-[1.02]"
                loading="eager"
                draggable={false}
              />

              {displayImages.length > 1 && (
                <>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      handlePrevImage();
                    }}
                    aria-label="Previous image"
                    className="absolute left-3 top-1/2 -translate-y-1/2 z-10 grid h-9 w-9 place-items-center rounded-full bg-background/85 backdrop-blur-xs text-foreground shadow-xs transition-all hover:bg-background active:scale-95 cursor-pointer"
                  >
                    <ChevronLeft className="h-4 w-4" />
                  </button>
                  <button
                    type="button"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation();
                      handleNextImage();
                    }}
                    aria-label="Next image"
                    className="absolute right-3 top-1/2 -translate-y-1/2 z-10 grid h-9 w-9 place-items-center rounded-full bg-background/85 backdrop-blur-xs text-foreground shadow-xs transition-all hover:bg-background active:scale-95 cursor-pointer"
                  >
                    <ChevronRight className="h-4 w-4" />
                  </button>
                </>
              )}

              {/* Hover Overlay Prompt */}
              <div className="absolute inset-0 bg-black/15 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center pointer-events-none">
                <span className="bg-background/95 backdrop-blur-xs text-foreground text-xs font-semibold px-4 py-2 rounded-full shadow-lg flex items-center gap-2 transform translate-y-2 group-hover:translate-y-0 transition-transform">
                  <Maximize2 className="h-3.5 w-3.5 text-amber-600" />
                  Click for Fullscreen View
                </span>
              </div>

              {product.badge && (
                <span className="absolute top-4 left-4 bg-ink text-ink-foreground px-3 py-1 text-[0.6875rem] uppercase tracking-widest font-semibold rounded-xs shadow-xs z-10 pointer-events-none">
                  {product.badge}
                </span>
              )}

              <div className="absolute top-4 right-4 flex items-center gap-2 z-10">
                <button
                  type="button"
                  onClick={(e) => {
                    e.stopPropagation();
                    setLightboxIndex(activeImageIndex);
                    setIsLightboxOpen(true);
                  }}
                  aria-label="View full screen"
                  title="View full screen"
                  className="grid h-10 w-10 place-items-center bg-background/85 backdrop-blur-xs text-foreground/80 hover:text-foreground rounded-full transition-colors shadow-xs cursor-pointer"
                >
                  <Maximize2 className="h-4 w-4" />
                </button>
                <ProductShareMenu
                  productName={product.name}
                  productPrice={product.price}
                  shareUrl={shareUrl}
                  appearance="overlay-icon"
                />
              </div>

              {/* Image Counter */}
              <div className="absolute bottom-4 right-4 bg-background/85 backdrop-blur-xs px-3 py-1 text-[0.6875rem] font-medium text-foreground rounded-xs pointer-events-none z-10">
                {activeImageIndex + 1} / {displayImages.length}
              </div>
            </div>

            {/* Thumbnail Strip (Generous touch targets) */}
            {displayImages.length > 1 && (
              <div className="flex gap-2.5 overflow-x-auto no-scrollbar">
                {displayImages.map((img, idx) => (
                  <button
                    key={`${img}-${idx}`}
                    type="button"
                    onClick={() => {
                      if (activeImageIndex === idx) {
                        setLightboxIndex(idx);
                        setIsLightboxOpen(true);
                      } else {
                        setActiveImageIndex(idx);
                      }
                    }}
                    onDoubleClick={() => {
                      setLightboxIndex(idx);
                      setIsLightboxOpen(true);
                    }}
                    aria-label={`View image ${idx + 1}`}
                    title={
                      activeImageIndex === idx
                        ? "Click again to open full screen"
                        : `View image ${idx + 1}`
                    }
                    className={cn(
                      "group relative h-20 w-16 sm:h-24 sm:w-20 shrink-0 overflow-hidden bg-secondary border rounded-xs transition-all cursor-pointer",
                      activeImageIndex === idx
                        ? "border-foreground ring-2 ring-foreground"
                        : "border-border opacity-70 hover:opacity-100",
                    )}
                  >
                    <img src={img} alt="" className="h-full w-full object-cover" />
                    {activeImageIndex === idx && (
                      <span className="absolute bottom-1 right-1 grid h-5 w-5 place-items-center bg-background/90 rounded-full shadow-xs text-foreground pointer-events-none">
                        <Maximize2 className="h-3 w-3" />
                      </span>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Right Column: Product Information & Purchase Controls */}
          <div className="lg:col-span-6 lg:sticky lg:top-24 space-y-3.5">
            <div>
              <div className="flex items-center justify-between gap-3">
                <p className="eyebrow text-amber-600 font-semibold tracking-widest">
                  {product.categoryLabel}
                </p>
                <ProductShareMenu
                  productName={product.name}
                  productPrice={product.price}
                  shareUrl={shareUrl}
                  appearance="labeled"
                />
              </div>
              <h1 className="font-display text-3xl sm:text-4xl mt-1 font-normal tracking-tight text-foreground leading-tight">
                {product.name}
              </h1>

              {/* Price and Rating */}
              <div className="flex flex-wrap items-center justify-between gap-3 mt-2">
                <div className="flex items-baseline gap-2">
                  <span className="font-display text-2xl sm:text-3xl font-medium text-foreground">
                    {formatINR(product.price)}
                  </span>
                  {product.compareAtPrice && (
                    <span className="text-sm text-muted-foreground line-through">
                      {formatINR(product.compareAtPrice)}
                    </span>
                  )}
                </div>
                <Rating
                  value={product.rating}
                  {...(product.reviewCount > 0 ? { count: product.reviewCount } : {})}
                  size="md"
                />
              </div>
            </div>

            {/* Color Selector (hidden when only a single color is available) */}
            {product.colors.length > 1 && (
              <div className="border-t border-border/80 pt-3.5">
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="font-semibold uppercase tracking-wider text-foreground">
                    Color
                  </span>
                  <span className="text-muted-foreground">{selectedColor}</span>
                </div>
                <div className="flex gap-2.5">
                  {product.colors.map((c) => (
                    <button
                      key={c.name}
                      type="button"
                      onClick={() => {
                        setSelectedColor(c.name);
                        const firstAvailable = getFirstAvailableSize(product, c.name);
                        setSelectedSize(firstAvailable ?? "");
                      }}
                      aria-label={`Select color ${c.name}`}
                      className={cn(
                        "h-9 w-9 rounded-full border grid place-items-center transition-all p-0.5",
                        selectedColor === c.name
                          ? "ring-2 ring-foreground ring-offset-2 scale-105 border-transparent"
                          : "border-border hover:scale-105",
                      )}
                      style={{ backgroundColor: c.hex }}
                    >
                      {selectedColor === c.name && (
                        <Check
                          className={cn(
                            "h-4 w-4",
                            c.hex.toLowerCase() === "#ffffff" || c.hex.toLowerCase() === "#efe9df"
                              ? "text-black"
                              : "text-white",
                          )}
                        />
                      )}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {/* Size Selector with min 44px touch targets */}
            <div className="border-t border-border/80 pt-3.5">
              <div className="flex items-center justify-between text-xs mb-2">
                <span className="font-semibold uppercase tracking-wider text-foreground">
                  Select Size
                </span>
                {selectedSize && isCurrentSizeAvailable && (
                  <span className="text-xs font-medium text-muted-foreground">
                    {currentSizeStock} in stock
                  </span>
                )}
              </div>
              <div className="flex flex-wrap gap-2">
                {product.sizes.map((s) => {
                  const sizeStock = getVariantStock(product, s, selectedColor);
                  const available = sizeStock > 0;
                  return (
                    <button
                      key={s}
                      type="button"
                      onClick={() => setSelectedSize(s)}
                      title={!available ? `${s} — Out of stock` : `${s} (${sizeStock} in stock)`}
                      className={cn(
                        "min-w-[50px] px-3.5 h-11 border text-xs font-semibold uppercase tracking-wider rounded-sm transition-all flex items-center justify-center relative overflow-hidden cursor-pointer",
                        selectedSize === s
                          ? available
                            ? "border-foreground bg-foreground text-background shadow-xs"
                            : "border-foreground bg-secondary/80 text-foreground font-bold ring-1 ring-foreground"
                          : available
                            ? "border-border/90 bg-surface text-foreground hover:border-foreground/60 hover:bg-secondary/40"
                            : "border-border bg-[#EAE6DF] text-foreground/60 hover:border-foreground/40",
                      )}
                    >
                      <span
                        className={cn(
                          "text-center leading-tight",
                          !available && "line-through decoration-foreground/40",
                        )}
                      >
                        {s}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Quantity Selector & Stock Status */}
            <div className="flex items-center justify-between border-t border-border/80 pt-3.5">
              <div className="flex items-center gap-2">
                <span
                  className={cn(
                    "h-2 w-2 rounded-full",
                    isProductOutOfStock || (Boolean(selectedSize) && !isCurrentSizeAvailable)
                      ? "bg-rose-500"
                      : "bg-emerald-600 animate-pulse",
                  )}
                />
                <span
                  className={cn(
                    "text-xs font-semibold",
                    isProductOutOfStock || (Boolean(selectedSize) && !isCurrentSizeAvailable)
                      ? "text-rose-600"
                      : "text-foreground",
                  )}
                >
                  {isProductOutOfStock || (Boolean(selectedSize) && !isCurrentSizeAvailable)
                    ? "Out of Stock"
                    : "In Stock · Ready for Pan-India Dispatch"}
                </span>
              </div>

              <div className="flex items-center border border-border rounded-sm bg-surface">
                <button
                  type="button"
                  disabled={!isCurrentSizeAvailable || isProductOutOfStock}
                  onClick={() => setQuantity((q) => Math.max(q - 1, 1))}
                  className="h-10 w-10 grid place-items-center hover:bg-secondary text-foreground transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  aria-label="Decrease quantity"
                >
                  <Minus className="h-3.5 w-3.5" />
                </button>
                <span className="h-10 w-10 grid place-items-center text-xs font-semibold text-foreground">
                  {quantity}
                </span>
                <button
                  type="button"
                  disabled={
                    !isCurrentSizeAvailable ||
                    isProductOutOfStock ||
                    (currentSizeStock > 0 && quantity >= currentSizeStock)
                  }
                  onClick={() =>
                    setQuantity((q) =>
                      currentSizeStock > 0 ? Math.min(q + 1, currentSizeStock) : q + 1,
                    )
                  }
                  className="h-10 w-10 grid place-items-center hover:bg-secondary text-foreground transition-colors disabled:opacity-40 disabled:cursor-not-allowed"
                  aria-label="Increase quantity"
                >
                  <Plus className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>

            {/* Desktop Action Buttons: ADD TO CART, BUY NOW, FAVORITE */}
            <div className="space-y-2.5 pt-1">
              <div className="flex gap-3">
                <Button
                  type="button"
                  onClick={handleAddToCart}
                  className="flex-1 h-13 text-xs font-semibold uppercase tracking-[0.14em] rounded-sm transition-all bg-ink text-ink-foreground hover:bg-ink/90 cursor-pointer shadow-xs"
                >
                  Add To Cart — {formatINR(product.price * quantity)}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => toggleWishlist(product.slug)}
                  className="h-13 w-13 p-0 grid place-items-center shrink-0 border-border rounded-sm hover:bg-secondary cursor-pointer"
                  aria-label={wished ? "Remove from favorites" : "Add to favorites"}
                >
                  <Heart
                    className={cn(
                      "h-5 w-5 transition-colors",
                      wished ? "fill-amber-500 text-amber-500" : "text-foreground/80",
                    )}
                    strokeWidth={1.4}
                  />
                </Button>
              </div>

              <Button
                type="button"
                variant="outline"
                onClick={handleBuyNow}
                className="w-full h-12 text-xs font-semibold uppercase tracking-[0.14em] rounded-sm transition-all border-foreground/60 hover:bg-foreground hover:text-background cursor-pointer"
              >
                Buy Now
              </Button>

              <Button
                type="button"
                variant="outline"
                onClick={handleOrderOnWhatsApp}
                className="w-full h-12 text-xs font-semibold uppercase tracking-[0.14em] rounded-sm transition-all border-emerald-700/75 bg-emerald-50/60 text-emerald-900 hover:bg-emerald-700 hover:text-white hover:border-emerald-700 cursor-pointer"
              >
                <MessageCircle className="h-4 w-4" />
                Order on WhatsApp
              </Button>
            </div>
          </div>
        </div>

        {/* Related Products */}
        {relatedProducts.length > 0 && (
          <section className="mt-8 sm:mt-10 pt-6 sm:pt-8 border-t border-border">
            <div className="flex items-end justify-between mb-5">
              <div>
                <p className="eyebrow text-amber-600 font-semibold tracking-widest">
                  Wardrobe Complements
                </p>
                <h2 className="font-display text-2xl sm:text-3xl text-foreground mt-1 font-normal">
                  Complete The Wardrobe
                </h2>
              </div>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-4 sm:gap-6">
              {relatedProducts.map((p) => (
                <ProductCard key={p.slug} product={p} />
              ))}
            </div>
          </section>
        )}
      </div>

      {/* Mobile Sticky Bottom CTA Bar (Ensures Add to Bag is always reachable) */}
      <div className="fixed bottom-0 inset-x-0 bg-background/95 backdrop-blur-md border-t border-border p-3 z-30 lg:hidden shadow-lift flex items-center gap-3">
        <div className="min-w-0">
          <p className="text-[0.6875rem] text-muted-foreground truncate uppercase tracking-wider">
            {selectedSize ? `Size ${selectedSize}` : "Select Size"} · {selectedColor}
          </p>
          <p className="font-display text-base font-semibold text-foreground">
            {formatINR(product.price)}
          </p>
        </div>

        <Button
          type="button"
          onClick={handleAddToCart}
          className="flex-1 h-12 text-xs font-semibold uppercase tracking-wider rounded-sm bg-ink text-ink-foreground hover:bg-ink/90 cursor-pointer"
        >
          <ShoppingBag className="h-4 w-4 mr-1.5" />
          Add to Cart
        </Button>

        <Button
          type="button"
          variant="outline"
          onClick={handleOrderOnWhatsApp}
          className="h-12 w-12 p-0 grid place-items-center shrink-0 border-emerald-700/75 bg-emerald-50/60 text-emerald-800 hover:bg-emerald-700 hover:text-white rounded-sm cursor-pointer"
          aria-label="Order on WhatsApp"
          title="Order on WhatsApp"
        >
          <MessageCircle className="h-5 w-5" />
        </Button>

        <Button
          type="button"
          variant="outline"
          onClick={() => toggleWishlist(product.slug)}
          className="h-12 w-12 p-0 grid place-items-center shrink-0 border-border rounded-sm"
          aria-label={wished ? "Remove from favorites" : "Add to favorites"}
        >
          <Heart
            className={cn("h-5 w-5", wished ? "fill-amber-500 text-amber-500" : "text-foreground")}
            strokeWidth={1.4}
          />
        </Button>
      </div>

      {/* Fullscreen Product Image Lightbox */}
      <ProductImageLightbox
        isOpen={isLightboxOpen}
        onClose={() => setIsLightboxOpen(false)}
        images={displayImages}
        initialIndex={lightboxIndex}
        productName={product.name}
      />
    </div>
  );
}

function ProductNotFoundView() {
  return (
    <div className="min-h-[70vh] flex flex-col items-center justify-center px-4 py-16 text-center">
      <div className="w-16 h-16 rounded-full bg-secondary/80 flex items-center justify-center mb-6">
        <Package className="w-8 h-8 text-muted-foreground" strokeWidth={1.5} />
      </div>
      <p className="eyebrow text-amber-600 font-semibold tracking-widest mb-2">Catalogue Notice</p>
      <h1 className="font-display text-3xl sm:text-4xl font-normal text-foreground mb-3">
        Garment Not Found
      </h1>
      <p className="text-sm text-muted-foreground max-w-md mb-8 leading-relaxed">
        The piece you are looking for is no longer available or the link may have been updated.
        Explore our full seasonal collection.
      </p>
      <div className="flex flex-col sm:flex-row gap-3">
        <Link
          to="/shop"
          className="inline-flex items-center justify-center px-8 h-12 bg-ink text-ink-foreground text-xs font-semibold uppercase tracking-[0.14em] rounded-sm hover:bg-ink/90 transition-all"
        >
          Explore Collection
        </Link>
        <Link
          to="/"
          className="inline-flex items-center justify-center px-8 h-12 border border-border bg-surface text-foreground text-xs font-semibold uppercase tracking-[0.14em] rounded-sm hover:bg-secondary transition-all"
        >
          Return Home
        </Link>
      </div>
    </div>
  );
}
