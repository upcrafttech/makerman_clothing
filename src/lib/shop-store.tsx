import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { toast } from "sonner";

import { defaultAddresses, seedOrders, BRAND } from "@/data/content";
import { productService } from "@/services";
import { authStore } from "@/lib/auth-store";
import { apiFetch, BUSINESS_ID } from "@/lib/api-client";
import { adaptProduct, getRegisteredProduct, registerProducts, adaptCustomerAddress } from "@/lib/adapters";
import { findMatchingApiCartItem, mapApiCartItemsToCartLines } from "@/lib/cart-sync";
import {
  buildCartMergeActions,
  mergeCartWithSavedLines,
  selectMissingWishlistProductIds,
} from "@/lib/guest-sync";
import { getVariantStock, getVariantById, getStockByVariantId } from "@/lib/product-stock";
import { useProducts } from "@/hooks/use-api";
import type { Address, CartLine, Order, Product } from "@/types";
import type {
  ApiCart,
  ApiPagedProducts,
  ApiProduct,
  ApiWishlist,
  ApiCustomerAddress,
  ApiStoreProfile,
} from "@/types/api";

export interface StoreInfo {
  name: string;
  email: string;
  phone: string;
  whatsapp: string;
  address: string;
  city: string;
  state: string;
  country: string;
  pincode: string;
  fullAddress: string;
  gstin?: string | null;
  description?: string | null;
  logoUrl?: string | null;
  currency?: string | null;
}

export const defaultStoreInfo: StoreInfo = {
  name: BRAND.name,
  email: BRAND.email,
  phone: BRAND.phone,
  whatsapp: BRAND.whatsapp,
  address: "Unit 4, Kamala Mills Compound, Lower Parel",
  city: "Mumbai",
  state: "Maharashtra",
  country: "India",
  pincode: "400013",
  fullAddress: BRAND.address,
  gstin: null,
  description: BRAND.tagline,
  logoUrl: null,
  currency: "INR",
};

const KEY = "makerman.v1";

type Session = { email: string; firstName: string; lastName: string } | null;

type PersistShape = {
  cart: CartLine[];
  wishlist: string[];
  recentlyViewed: string[];
  compare: string[];
  addresses: Address[];
  orders: Order[];
  session: Session;
  cartOwnerId?: string | null;
};

const initial: PersistShape = {
  cart: [],
  wishlist: [],
  recentlyViewed: [],
  compare: [],
  addresses: [],
  orders: [],
  session: null,
  cartOwnerId: null,
};

type ShopContextValue = {
  hydrated: boolean;
  cart: CartLine[];
  /** Bag lines (not saved for later) whose product is known, i.e. the lines the bag and checkout can show. */
  activeCartLines: CartLine[];
  cartCount: number;
  subtotal: number;
  wishlist: string[];
  favorites: string[];
  favoritesCount: number;
  recentlyViewed: Product[];
  compare: string[];
  addresses: Address[];
  orders: Order[];
  session: Session;
  addToCart: (productId: string, variantId: string, quantity?: number) => void;
  updateQuantity: (lineId: string, quantity: number) => void;
  removeLine: (lineId: string) => void;
  toggleSaveForLater: (lineId: string) => void;
  clearCart: () => Promise<void> | void;
  toggleWishlist: (slug: string) => void;
  isWishlisted: (slug: string) => boolean;
  moveWishlistToCart: (slug: string) => void;
  toggleFavorite: (slug: string) => void;
  isFavorite: (slug: string) => boolean;
  moveFavoriteToCart: (slug: string) => void;
  toggleCompare: (slug: string) => void;
  markViewed: (slug: string) => void;
  saveAddress: (address: Address) => void;
  deleteAddress: (id: string) => void;
  setDefaultAddress: (id: string) => void;
  placeOrder: (order: Order) => void;
  signIn: (email: string, firstName?: string) => void;
  signOut: () => void;
  cartOpen: boolean;
  setCartOpen: (open: boolean) => void;
  searchOpen: boolean;
  setSearchOpen: (open: boolean) => void;
  quickView: string | null;
  setQuickView: (slug: string | null) => void;
  storeInfo: StoreInfo;
};

const ShopContext = createContext<ShopContextValue | null>(null);

export function ShopProvider({ children }: { children: ReactNode }) {
  const [state, setState] = useState<PersistShape>(initial);
  const stateRef = useRef<PersistShape>(initial);
  const [hydrated, setHydrated] = useState(false);
  const [cartOpen, setCartOpen] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [quickView, setQuickView] = useState<string | null>(null);
  // Shares the catalog query (same key, no extra request) used by the bag and checkout, so the bag count
  // re-computes when the catalog loads.
  const { data: productCatalog } = useProducts();

  const [storeInfo, setStoreInfo] = useState<StoreInfo>(() => {
    try {
      if (typeof window !== "undefined") {
        const cached = window.localStorage.getItem("upcraft_store_info");
        if (cached) return JSON.parse(cached);
      }
    } catch {}
    return defaultStoreInfo;
  });

  // Fetch store profile from backend once on mount (with /businesses fallback)
  useEffect(() => {
    let isMounted = true;
    const fetchStore = async () => {
      try {
        let data: ApiStoreProfile | null = null;
        try {
          data = await apiFetch<ApiStoreProfile>("/businesses/store-profile");
        } catch {
          // Fallback to /businesses list if store-profile endpoint returns 403 or 404
          const businesses = await apiFetch<any[]>("/businesses");
          if (Array.isArray(businesses)) {
            data =
              businesses.find((b) => b.id === BUSINESS_ID) ||
              businesses.find((b) => b.name?.toLowerCase().includes("makerman")) ||
              businesses[0] ||
              null;
          }
        }

        if (!data || !isMounted) return;
        const phone = data.phone || defaultStoreInfo.phone;
        const parts = [
          data.address,
          data.city,
          data.state ? `${data.state}${data.pincode ? ` — ${data.pincode}` : ""}` : data.pincode,
          data.country,
        ].filter(Boolean);

        const updated: StoreInfo = {
          name: data.name || defaultStoreInfo.name,
          email: data.email || defaultStoreInfo.email,
          phone: phone,
          whatsapp: phone,
          address: data.address || defaultStoreInfo.address,
          city: data.city || defaultStoreInfo.city,
          state: data.state || defaultStoreInfo.state,
          country: data.country || defaultStoreInfo.country,
          pincode: data.pincode || defaultStoreInfo.pincode,
          fullAddress: parts.length > 0 ? parts.join(", ") : defaultStoreInfo.fullAddress,
          gstin: data.gstin || null,
          description: (data.description || defaultStoreInfo.description) ?? null,
          logoUrl: data.logoUrl || null,
          currency: ((data as any).baseCurrency || defaultStoreInfo.currency) ?? null,
        };
        setStoreInfo(updated);
        try {
          if (typeof window !== "undefined") {
            window.localStorage.setItem("upcraft_store_info", JSON.stringify(updated));
          }
        } catch {}
      } catch (err) {
        console.warn("Failed to fetch store profile:", err);
      }
    };

    fetchStore();
    return () => {
      isMounted = false;
    };
  }, []);

  // Maps to link frontend identifiers to backend item UUIDs without re-rendering
  const apiCartMap = useRef<Map<string, string>>(new Map()); // lineId -> backend cartItem.id
  const apiWishlistMap = useRef<Map<string, string>>(new Map()); // slug / productId -> backend wishlistItem.id

  const patch = useCallback((fn: (prev: PersistShape) => PersistShape) => {
    setState((prev) => {
      const next = fn(prev);
      stateRef.current = next;
      return next;
    });
  }, []);

  /** Resolves a product by UUID or slug from the in-memory registry or fallback catalog. */
  const resolveKnownProduct = useCallback(
    (productIdOrSlug: string): Product | undefined =>
      productCatalog?.content.find(
        (catalogProduct) =>
          catalogProduct.id === productIdOrSlug || catalogProduct.slug === productIdOrSlug,
      ) ??
      getRegisteredProduct(productIdOrSlug) ??
      productService.bySlug(productIdOrSlug),
    [productCatalog],
  );

  const syncFromBackend = useCallback(
    async (options?: { mergeGuest?: boolean }) => {
      const token = authStore.getToken();
      if (!token) return;

      const authUser = authStore.get();
      const guestSnapshot = stateRef.current;
      const shouldMergeGuest = Boolean(options?.mergeGuest);
      const isSameOwner = Boolean(
        authUser?.userId &&
          guestSnapshot.cartOwnerId &&
          guestSnapshot.cartOwnerId === authUser.userId,
      );

      // 1. Sync (and optionally merge) Cart from Backend
      try {
        let apiCart = await apiFetch<ApiCart>("/cart", { token });

        if (shouldMergeGuest && guestSnapshot.cart.length > 0) {
          // Ensure guest product metadata is loaded if user signed in before catalog finished fetching
          const missingProductIds = guestSnapshot.cart
            .filter((line) => !line.savedForLater && !resolveKnownProduct(line.productId))
            .map((line) => line.productId);
          if (missingProductIds.length > 0) {
            const fetched = await Promise.allSettled(
              Array.from(new Set(missingProductIds)).map((id) =>
                apiFetch<ApiProduct>(`/products/${id}`),
              ),
            );
            const adaptedList = fetched
              .filter(
                (result): result is PromiseFulfilledResult<ApiProduct> =>
                  result.status === "fulfilled" && Boolean(result.value?.id),
              )
              .map((result) => adaptProduct(result.value));
            if (adaptedList.length > 0) {
              registerProducts(adaptedList);
            }
          }

          const mergeActions = buildCartMergeActions({
            guestCart: guestSnapshot.cart,
            apiCartItems: apiCart?.items ?? [],
            isSameOwner,
            resolveProduct: (id) => getRegisteredProduct(id) ?? resolveKnownProduct(id),
          });

          if (mergeActions.length > 0) {
            await Promise.allSettled(
              mergeActions.map((action) =>
                action.type === "update"
                  ? apiFetch<ApiCart>(`/cart/items/${action.itemId}`, {
                      method: "PUT",
                      token,
                      body: JSON.stringify({ quantity: action.quantity }),
                    })
                  : apiFetch<ApiCart>("/cart/items", {
                      method: "POST",
                      token,
                      body: JSON.stringify({
                        productId: action.productId,
                        variantUuid: action.variantUuid,
                        quantity: action.quantity,
                        price: action.price,
                      }),
                    }),
              ),
            );
            apiCart = await apiFetch<ApiCart>("/cart", { token });
          }
        }

        if (apiCart && Array.isArray(apiCart.items)) {
          const { cartLines, itemIdByLineId } = mapApiCartItemsToCartLines(
            apiCart.items,
            (productId) => getRegisteredProduct(productId) ?? resolveKnownProduct(productId),
          );
          apiCartMap.current = itemIdByLineId;

          patch((prev) => ({
            ...prev,
            cart: mergeCartWithSavedLines(cartLines, prev.cart),
            cartOwnerId: authUser?.userId ?? prev.cartOwnerId ?? null,
          }));
        }
      } catch (e: any) {
        const isAuthErr =
          e?.message?.includes("403") ||
          e?.message?.includes("401") ||
          e?.message?.toLowerCase().includes("forbidden") ||
          e?.message?.toLowerCase().includes("unauthorized");
        if (isAuthErr) {
          authStore.clear();
          patch((prev) => ({ ...prev, session: null }));
          return;
        }
        console.warn("Backend cart fetch failed:", e);
      }

      // 2. Sync (and optionally merge) Wishlist from Backend
      try {
        let apiWl = await apiFetch<ApiWishlist>("/wishlist", { token });

        if (shouldMergeGuest && guestSnapshot.wishlist.length > 0) {
          const hasUnresolvedSlug = guestSnapshot.wishlist.some(
            (slugOrId) => !(getRegisteredProduct(slugOrId) ?? resolveKnownProduct(slugOrId)),
          );
          if (hasUnresolvedSlug) {
            try {
              const catalogRes = await apiFetch<ApiPagedProducts>(
                "/products?page=0&size=100&status=ACTIVE",
              );
              const adapted = (catalogRes.content ?? []).map(adaptProduct);
              registerProducts(adapted);
            } catch {
              /* ignore catalog fallback error during merge */
            }
          }

          const missingWishlistIds = selectMissingWishlistProductIds(
            guestSnapshot.wishlist,
            apiWl?.items ?? [],
            (slugOrId) => getRegisteredProduct(slugOrId) ?? resolveKnownProduct(slugOrId),
          );

          if (missingWishlistIds.length > 0) {
            await Promise.allSettled(
              missingWishlistIds.map((productId) =>
                apiFetch<ApiWishlist>("/wishlist/items", {
                  method: "POST",
                  token,
                  body: JSON.stringify({ productId }),
                }),
              ),
            );
            apiWl = await apiFetch<ApiWishlist>("/wishlist", { token });
          }
        }

        if (apiWl && Array.isArray(apiWl.items)) {
          apiWishlistMap.current.clear();
          const slugs: string[] = [];
          for (const item of apiWl.items) {
            const product = getRegisteredProduct(item.productId) ?? resolveKnownProduct(item.productId);
            const slug = product?.slug ?? item.productId;
            slugs.push(slug);
            apiWishlistMap.current.set(slug, item.id);
            apiWishlistMap.current.set(item.productId, item.id);
          }

          patch((prev) => ({
            ...prev,
            wishlist: slugs,
          }));
        }
      } catch (e: any) {
        const isAuthErr =
          e?.message?.includes("403") ||
          e?.message?.includes("401") ||
          e?.message?.toLowerCase().includes("forbidden") ||
          e?.message?.toLowerCase().includes("unauthorized");
        if (isAuthErr) {
          authStore.clear();
          patch((prev) => ({ ...prev, session: null }));
          return;
        }
        console.warn("Backend wishlist fetch failed:", e);
      }

      // 3. Sync Customer Addresses from Backend
      try {
        const apiAddrs = await apiFetch<{
          success: boolean;
          message?: string;
          data: ApiCustomerAddress[];
        }>("/customer/addresses/all", { token });
        if (apiAddrs?.data && Array.isArray(apiAddrs.data)) {
          patch((prev) => ({
            ...prev,
            addresses: apiAddrs.data.map(adaptCustomerAddress),
          }));
        }
      } catch (e: any) {
        const isAuthErr =
          e?.message?.includes("403") ||
          e?.message?.includes("401") ||
          e?.message?.toLowerCase().includes("forbidden") ||
          e?.message?.toLowerCase().includes("unauthorized");
        if (isAuthErr) {
          authStore.clear();
          patch((prev) => ({ ...prev, session: null }));
          return;
        }
        console.warn("Backend addresses fetch failed:", e);
      }
    },
    [patch, resolveKnownProduct],
  );

  useEffect(() => {
    try {
      const raw = window.localStorage.getItem(KEY);
      const parsed = raw ? (JSON.parse(raw) as PersistShape) : initial;
      if (Array.isArray(parsed.addresses)) {
        parsed.addresses = parsed.addresses.filter(
          (a) => a.id !== "addr-1" && a.id !== "addr-2" && a.fullName !== "Aarav Deshpande",
        );
      }
      if (Array.isArray(parsed.orders)) {
        parsed.orders = parsed.orders.filter(
          (o) => o && o.id && !o.id.startsWith("AVL2026"),
        );
      }
      // Discard old slug-based cart lines (they have productSlug instead of productId)
      if (Array.isArray(parsed.cart)) {
        parsed.cart = parsed.cart.filter(
          (line) => line.productId && !line.productSlug,
        );
      }
      const authUser = authStore.get();
      if (authUser && authStore.getToken()) {
        const parts = (authUser.name || "").split(" ");
        parsed.session = {
          email: authUser.email,
          firstName: parts[0] || "Valued",
          lastName: parts.slice(1).join(" ") || "Client",
        };
      } else {
        // Keep guest cart and wishlist intact across reloads and token expirations
        parsed.session = null;
      }
      const nextState = { ...initial, ...parsed };
      stateRef.current = nextState;
      setState(nextState);
    } catch {
      /* ignore corrupt storage */
    }
    setHydrated(true);
  }, []);

  useEffect(() => {
    if (!hydrated) return;
    try {
      window.localStorage.setItem(KEY, JSON.stringify(state));
    } catch {
      /* storage full or unavailable */
    }
  }, [state, hydrated]);

  // Sync with backend on initial hydration if authenticated (never re-post server-owned items)
  useEffect(() => {
    if (hydrated && authStore.getToken()) {
      void syncFromBackend({ mergeGuest: false });
    }
  }, [hydrated, syncFromBackend]);

  const addToCart = useCallback<ShopContextValue["addToCart"]>(
    (productId, variantId, quantity = 1) => {
      const product = getRegisteredProduct(productId) ?? productService.bySlug(productId);
      if (!product) return;

      const availableStock = getStockByVariantId(product, variantId);
      if (availableStock <= 0) {
        return;
      }

      const lineId = `${product.id}|${variantId}`;
      const variant = getVariantById(product, variantId);
      const displaySize = variant?.sizeLabel ?? "";
      const displayColor = variant?.colorName ?? "";

      // 1. Optimistic Local State Update (works for both guests and signed-in users)
      patch((prev) => {
        const existing = prev.cart.find((l) => l.id === lineId && !l.savedForLater);
        const cart = existing
          ? prev.cart.map((l) =>
              l.id === lineId && !l.savedForLater ? { ...l, quantity: l.quantity + quantity } : l,
            )
          : [
              ...prev.cart,
              {
                id: lineId,
                productId: product.id,
                variantId,
                quantity,
                ...(displaySize ? { sizeLabel: displaySize } : {}),
                ...(displayColor ? { colorName: displayColor } : {}),
              },
            ];
        return { ...prev, cart };
      });

      toast.success("Added to bag", {
        description: `${product.name}${displaySize ? ` · ${displaySize}` : ""}${displayColor ? ` · ${displayColor}` : ""}`,
      });
      setCartOpen(true);

      // 2. Async Backend Sync when authenticated
      const token = authStore.getToken();
      if (token) {
        apiFetch<ApiCart>("/cart/items", {
          method: "POST",
          token,
          body: JSON.stringify({
            productId: product.id,
            variantUuid: variantId || null,
            quantity,
            price: product.price,
          }),
        })
          .then((res) => {
            if (res?.items) {
              const added = findMatchingApiCartItem(res.items, product.id, variantId);
              if (added) {
                apiCartMap.current.set(lineId, added.id);
              }
            }
          })
          .catch((e) => {
            console.warn("Async cart add API warning:", e);
          });
      }
    },
    [patch],
  );

  const updateQuantity = useCallback<ShopContextValue["updateQuantity"]>(
    (lineId, quantity) => {
      // 1. Optimistic local update
      patch((prev) => ({
        ...prev,
        cart:
          quantity <= 0
            ? prev.cart.filter((l) => l.id !== lineId)
            : prev.cart.map((l) => (l.id === lineId ? { ...l, quantity } : l)),
      }));

      // 2. Async Backend Sync if Authenticated
      const token = authStore.getToken();
      const backendId = apiCartMap.current.get(lineId);
      if (token && backendId) {
        if (quantity <= 0) {
          apiFetch<void>(`/cart/items/${backendId}`, {
            method: "DELETE",
            token,
          })
            .then(() => {
              apiCartMap.current.delete(lineId);
            })
            .catch((e) => {
              console.warn("Async cart remove API warning:", e);
            });
        } else {
          apiFetch<ApiCart>(`/cart/items/${backendId}`, {
            method: "PUT",
            token,
            body: JSON.stringify({ quantity }),
          }).catch((e) => {
            console.warn("Async cart update API warning:", e);
          });
        }
      }
    },
    [patch],
  );

  const removeLine = useCallback<ShopContextValue["removeLine"]>(
    (lineId) => {
      // 1. Optimistic local update
      patch((prev) => ({ ...prev, cart: prev.cart.filter((l) => l.id !== lineId) }));
      toast("Item removed from bag");

      // 2. Async Backend Sync if Authenticated
      const token = authStore.getToken();
      const backendId = apiCartMap.current.get(lineId);
      if (token && backendId) {
        apiFetch<void>(`/cart/items/${backendId}`, {
          method: "DELETE",
          token,
        })
          .then(() => {
            apiCartMap.current.delete(lineId);
          })
          .catch((e) => {
            console.warn("Async cart delete API warning:", e);
          });
      }
    },
    [patch],
  );

  const toggleSaveForLater = useCallback<ShopContextValue["toggleSaveForLater"]>(
    (lineId) =>
      patch((prev) => ({
        ...prev,
        cart: prev.cart.map((l) => (l.id === lineId ? { ...l, savedForLater: !l.savedForLater } : l)),
      })),
    [patch],
  );

  const clearCart = useCallback(async () => {
    // 1. Optimistic local clear
    patch((prev) => ({ ...prev, cart: [] }));
    apiCartMap.current.clear();

    // 2. Async backend clear if Authenticated
    const token = authStore.getToken();
    if (!token) return;
    try {
      const cartRes = await apiFetch<ApiCart>("/cart", { token });
      if (cartRes?.items?.length) {
        await Promise.allSettled(
          cartRes.items.map((item) =>
            apiFetch<void>(`/cart/items/${item.id}`, { method: "DELETE", token }),
          ),
        );
      }
    } catch (e) {
      console.warn("Backend clear cart warning:", e);
    }
  }, [patch]);

  const toggleWishlist = useCallback<ShopContextValue["toggleWishlist"]>(
    (slug) => {
      const product = getRegisteredProduct(slug) ?? productService.bySlug(slug);
      const has = stateRef.current.wishlist.includes(slug);
      const nextWishlist = has
        ? stateRef.current.wishlist.filter((s) => s !== slug)
        : [slug, ...stateRef.current.wishlist];

      stateRef.current = { ...stateRef.current, wishlist: nextWishlist };
      patch((prev) => ({
        ...prev,
        wishlist: prev.wishlist.includes(slug)
          ? prev.wishlist.filter((s) => s !== slug)
          : [slug, ...prev.wishlist],
      }));
      toast(has ? "Removed from favorites" : "Added to favorites");

      const token = authStore.getToken();
      if (!token) return;

      if (has) {
        const backendId =
          apiWishlistMap.current.get(slug) ||
          (product ? apiWishlistMap.current.get(product.id) : undefined);
        if (backendId) {
          apiFetch<void>(`/wishlist/items/${backendId}`, {
            method: "DELETE",
            token,
          })
            .then(() => {
              apiWishlistMap.current.delete(slug);
              if (product) apiWishlistMap.current.delete(product.id);
            })
            .catch((e) => console.warn("Wishlist remove API warning:", e));
        }
      } else if (product) {
        apiFetch<ApiWishlist>("/wishlist/items", {
          method: "POST",
          token,
          body: JSON.stringify({ productId: product.id }),
        })
          .then((res) => {
            if (res?.items) {
              const added = res.items.find((i) => i.productId === product.id);
              if (added) {
                apiWishlistMap.current.set(slug, added.id);
                apiWishlistMap.current.set(product.id, added.id);
              }
            }
          })
          .catch((e) => console.warn("Wishlist add API warning:", e));
      }
    },
    [patch],
  );

  const moveWishlistToCart = useCallback<ShopContextValue["moveWishlistToCart"]>(
    (slug) => {
      const product = getRegisteredProduct(slug) ?? productService.bySlug(slug);
      if (!product) return;
      const firstAvailableVariant =
        product.variants?.find((v) => v.quantity > 0) ?? product.variants?.[0];
      addToCart(product.id, firstAvailableVariant?.id ?? "", 1);
      toggleWishlist(slug);
    },
    [addToCart, toggleWishlist],
  );

  const toggleCompare = useCallback<ShopContextValue["toggleCompare"]>(
    (slug) =>
      patch((prev) => {
        const has = prev.compare.includes(slug);
        if (!has && prev.compare.length >= 4) {
          toast("You can compare up to 4 pieces");
          return prev;
        }
        return {
          ...prev,
          compare: has ? prev.compare.filter((s) => s !== slug) : [...prev.compare, slug],
        };
      }),
    [patch],
  );

  const markViewed = useCallback<ShopContextValue["markViewed"]>(
    (slug) =>
      patch((prev) => ({
        ...prev,
        recentlyViewed: [slug, ...prev.recentlyViewed.filter((s) => s !== slug)].slice(0, 8),
      })),
    [patch],
  );

  const saveAddress = useCallback<ShopContextValue["saveAddress"]>(
    (address) => {
      // 1. Optimistic Local Update
      patch((prev) => {
        const exists = prev.addresses.some((a) => a.id === address.id);
        let addresses = exists
          ? prev.addresses.map((a) => (a.id === address.id ? address : a))
          : [...prev.addresses, address];
        if (address.isDefault) {
          addresses = addresses.map((a) => ({ ...a, isDefault: a.id === address.id }));
        }
        return { ...prev, addresses };
      });

      // 2. Async Backend Sync if Authenticated
      const token = authStore.getToken();
      if (token) {
        const cleanPhone = (address.phone ?? "").replace(/\D/g, "").slice(-10);
        const cleanPincode = (address.pincode ?? "").replace(/\D/g, "").slice(0, 6);
        const reqBody = {
          recipientName: address.fullName,
          phone: cleanPhone,
          addressLine1: address.line1,
          addressLine2: address.line2 || null,
          city: address.city,
          state: address.state,
          country: "India",
          pincode: cleanPincode,
          addressType: "HOME",
          isDefault: address.isDefault,
        };

        const isBackendUuid = address.id && !address.id.startsWith("addr-");
        if (isBackendUuid) {
          apiFetch<{ success: boolean; data: ApiCustomerAddress }>(`/customer/addresses/${address.id}`, {
            method: "PUT",
            token,
            body: JSON.stringify(reqBody),
          }).catch((e) => console.warn("Customer address update API warning:", e));
        } else {
          apiFetch<{ success: boolean; data: ApiCustomerAddress }>("/customer/addresses", {
            method: "POST",
            token,
            body: JSON.stringify(reqBody),
          })
            .then((res) => {
              if (res?.data?.id) {
                patch((prev) => ({
                  ...prev,
                  addresses: prev.addresses.map((a) =>
                    a.id === address.id ? adaptCustomerAddress(res.data) : a,
                  ),
                }));
              }
            })
            .catch((e) => console.warn("Customer address create API warning:", e));
        }
      }
    },
    [patch],
  );

  const deleteAddress = useCallback<ShopContextValue["deleteAddress"]>(
    (id) => {
      patch((prev) => ({ ...prev, addresses: prev.addresses.filter((a) => a.id !== id) }));
      const token = authStore.getToken();
      if (token && id && !id.startsWith("addr-")) {
        apiFetch<void>(`/customer/addresses/${id}`, {
          method: "DELETE",
          token,
        }).catch((e) => console.warn("Customer address delete API warning:", e));
      }
    },
    [patch],
  );

  const setDefaultAddress = useCallback<ShopContextValue["setDefaultAddress"]>(
    (id) => {
      patch((prev) => ({
        ...prev,
        addresses: prev.addresses.map((a) => ({ ...a, isDefault: a.id === id })),
      }));
      const token = authStore.getToken();
      if (token && id && !id.startsWith("addr-")) {
        apiFetch<void>(`/customer/addresses/${id}/default`, {
          method: "PATCH",
          token,
        }).catch((e) => console.warn("Customer address setDefault API warning:", e));
      }
    },
    [patch],
  );

  const placeOrder = useCallback<ShopContextValue["placeOrder"]>(
    (order) => patch((prev) => ({ ...prev, orders: [order, ...prev.orders], cart: [] })),
    [patch],
  );

  const signIn = useCallback<ShopContextValue["signIn"]>(
    (email, firstName) => {
      const authUser = authStore.get();
      const name = authUser?.name || firstName || "Valued Client";
      const parts = name.split(" ");
      patch((prev) => ({
        ...prev,
        session: { email, firstName: parts[0] || name, lastName: parts.slice(1).join(" ") || "" },
      }));
      void syncFromBackend({ mergeGuest: true });
    },
    [patch, syncFromBackend],
  );

  const signOut = useCallback(() => {
    authStore.clear();
    apiCartMap.current.clear();
    apiWishlistMap.current.clear();
    patch((prev) => ({
      ...prev,
      session: null,
      cart: [],
      wishlist: [],
      addresses: [],
      cartOwnerId: null,
    }));
  }, [patch]);

  const value = useMemo<ShopContextValue>(() => {
    // Count, price and list only the lines the bag can show. A line whose product is not in the catalog
    // (removed or deactivated product, or catalog not loaded yet) is not shown, so it must not be counted either.
    const findCartLineProduct = (productIdOrSlug: string): Product | undefined =>
      productCatalog?.content.find(
        (catalogProduct) => catalogProduct.id === productIdOrSlug || catalogProduct.slug === productIdOrSlug,
      ) ??
      getRegisteredProduct(productIdOrSlug) ??
      productService.bySlug(productIdOrSlug);
    const activeCartLines = state.cart.filter(
      (cartLine) => !cartLine.savedForLater && Boolean(findCartLineProduct(cartLine.productId)),
    );
    const subtotal = activeCartLines.reduce((sum, line) => {
      const product = findCartLineProduct(line.productId);
      return sum + (product ? product.price * line.quantity : 0);
    }, 0);

    return {
      hydrated,
      cart: state.cart,
      activeCartLines,
      cartCount: activeCartLines.reduce((itemCount, cartLine) => itemCount + cartLine.quantity, 0),
      subtotal,
      wishlist: state.wishlist,
      favorites: state.wishlist,
      favoritesCount: state.wishlist.length,
      recentlyViewed: state.recentlyViewed
        .map((s) => getRegisteredProduct(s) ?? productService.bySlug(s))
        .filter((p): p is Product => Boolean(p)),
      compare: state.compare,
      addresses: state.addresses,
      orders: state.orders,
      session: state.session,
      addToCart,
      updateQuantity,
      removeLine,
      toggleSaveForLater,
      clearCart,
      toggleWishlist,
      isWishlisted: (slug: string) => state.wishlist.includes(slug),
      moveWishlistToCart,
      toggleFavorite: toggleWishlist,
      isFavorite: (slug: string) => state.wishlist.includes(slug),
      moveFavoriteToCart: moveWishlistToCart,
      toggleCompare,
      markViewed,
      saveAddress,
      deleteAddress,
      setDefaultAddress,
      placeOrder,
      signIn,
      signOut,
      cartOpen,
      setCartOpen,
      searchOpen,
      setSearchOpen,
      quickView,
      setQuickView,
      storeInfo,
    };
  }, [
    state,
    productCatalog,
    hydrated,
    cartOpen,
    searchOpen,
    quickView,
    storeInfo,
    addToCart,
    updateQuantity,
    removeLine,
    toggleSaveForLater,
    clearCart,
    toggleWishlist,
    moveWishlistToCart,
    toggleCompare,
    markViewed,
    saveAddress,
    deleteAddress,
    setDefaultAddress,
    placeOrder,
    signIn,
    signOut,
  ]);

  return <ShopContext.Provider value={value}>{children}</ShopContext.Provider>;
}

export function useShop(): ShopContextValue {
  const ctx = useContext(ShopContext);
  if (!ctx) throw new Error("useShop must be used inside ShopProvider");
  return ctx;
}

export function useStoreInfo(): StoreInfo {
  const ctx = useContext(ShopContext);
  if (ctx?.storeInfo) return ctx.storeInfo;
  return defaultStoreInfo;
}
