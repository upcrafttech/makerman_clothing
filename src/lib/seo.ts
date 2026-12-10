import { getSharePreviewImageUrl } from "@/lib/cloudinary";
import { formatINR } from "@/lib/format";
import { getCartLineImage } from "@/lib/product-images";
import type { Product } from "@/types";

/** Brand name shown as the site name in link previews. */
export const SITE_NAME = "MAKERMAN";

/** Image used for link previews of pages that have no image of their own (home, shop, ...). */
export const DEFAULT_SHARE_IMAGE_PATH = "/images/hero.jpg";

/** Longest product description kept in a link preview; WhatsApp cuts longer text anyway. */
const SHARE_DESCRIPTION_MAX_LENGTH = 140;

type MetaTag = Record<string, string>;
type LinkTag = Record<string, string>;

/**
 * Turns a relative path (e.g. "/images/hero.jpg") into an absolute URL on the given site origin.
 * Absolute URLs are returned unchanged. Link-preview crawlers require absolute image URLs.
 */
export function toAbsoluteUrl(urlOrPath: string, siteOrigin: string): string {
  if (!urlOrPath) {
    return "";
  }
  if (/^https?:\/\//i.test(urlOrPath)) {
    return urlOrPath;
  }
  const origin = siteOrigin.replace(/\/+$/, "");
  return `${origin}${urlOrPath.startsWith("/") ? urlOrPath : `/${urlOrPath}`}`;
}

/**
 * Builds the meta tags that give every page a default link-preview image and the site name.
 * Pages with their own image (products) override these because the router keeps the last tag per key.
 */
export function buildDefaultShareMeta(siteOrigin: string): MetaTag[] {
  const imageUrl = toAbsoluteUrl(DEFAULT_SHARE_IMAGE_PATH, siteOrigin);
  return [
    { property: "og:site_name", content: SITE_NAME },
    { property: "og:image", content: imageUrl },
    { name: "twitter:image", content: imageUrl },
  ];
}

/** Builds a one-line preview description such as "₹1,299 · Soft cotton polo with ...". */
function buildProductShareDescription(product: Product): string {
  const plainText = (product.description || product.shortDescription || "")
    .replace(/\s+/g, " ")
    .trim();
  const clipped =
    plainText.length > SHARE_DESCRIPTION_MAX_LENGTH
      ? `${plainText.slice(0, SHARE_DESCRIPTION_MAX_LENGTH - 1).trimEnd()}…`
      : plainText;
  const priceText = formatINR(product.price);
  return clipped ? `${priceText} · ${clipped}` : `${priceText} · Premium clothing by ${SITE_NAME}`;
}

/**
 * Builds the title, description, Open Graph, Twitter and canonical tags for a product page so that a
 * shared link (WhatsApp, Facebook, X, ...) shows the product's first photo and opens that product.
 * The image is the first photo of the default colour, never a size chart or care label.
 */
export function buildProductShareHead(
  product: Product,
  siteOrigin: string,
): { meta: MetaTag[]; links: LinkTag[] } {
  const productUrl = toAbsoluteUrl(`/product/${product.id}`, siteOrigin);
  const firstPhoto = getCartLineImage(product, product.colors[0]?.name);
  const imageUrl = toAbsoluteUrl(getSharePreviewImageUrl(firstPhoto), siteOrigin);
  const title = `${product.name} — ${SITE_NAME}`;
  const description = buildProductShareDescription(product);

  return {
    meta: [
      { title: `${product.name} — ${SITE_NAME} | Feeling Happiness` },
      { name: "description", content: description },
      { property: "og:type", content: "product" },
      { property: "og:site_name", content: SITE_NAME },
      { property: "og:title", content: title },
      { property: "og:description", content: description },
      { property: "og:url", content: productUrl },
      { property: "og:image", content: imageUrl },
      { property: "og:image:alt", content: product.name },
      { property: "product:price:amount", content: String(product.price) },
      { property: "product:price:currency", content: "INR" },
      { name: "twitter:title", content: title },
      { name: "twitter:description", content: description },
      { name: "twitter:image", content: imageUrl },
    ],
    links: [{ rel: "canonical", href: productUrl }],
  };
}
