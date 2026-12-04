'use client';

import React, { createContext, useContext, useEffect, useState, useMemo, useCallback } from 'react';
import { Product, CartItem } from '@/types';
import { Deal } from '@/types/admin';
import { getProducts } from '@/lib/db/products';
import { getStoreSettings } from '@/lib/db/settings';
import { isDealCurrentlyActive } from '@/lib/db/deals';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import { getProductEffectivePrice, getModelEffectivePrice } from '@/lib/wholesale';
import { isProductAvailableForOnlineOrder, isProductCatalogActive } from '@/lib/catalog/availability';
import { fetchOrderQuote, toQuoteItems, OrderQuote } from '@/lib/billing/checkoutClient';
import { computeShippingFee } from '@/lib/billing/money';

export interface AppliedPromoInfo {
  code: string;
  discountType: 'percentage' | 'fixed';
  discountValue: number;
  discountAmount: number;
  description?: string;
}

interface CartContextType {
  cart: CartItem[];
  buyNowItem: CartItem | null;
  addToCart: (
    product: Product,
    quantity?: number,
    selectedSize?: string,
    selectedColor?: string,
    selectedModel?: string,
    selectedPrice?: number,
    selectedImage?: string,
    options?: { openDrawer?: boolean; showToast?: boolean }
  ) => void;
  buyNow: (
    product: Product,
    quantity?: number,
    selectedSize?: string,
    selectedColor?: string,
    selectedModel?: string,
    selectedPrice?: number,
    selectedImage?: string
  ) => void;
  buyNowDeal: (
    deal: Deal,
    quantity?: number
  ) => { success: boolean; error?: string };
  clearBuyNowItem: () => void;
  addDealToCart: (
    deal: Deal,
    quantity?: number,
    options?: { openDrawer?: boolean; showToast?: boolean }
  ) => { success: boolean; error?: string };
  hasHydrated: boolean;
  removeFromCart: (itemId: string) => void;
  updateQuantity: (itemId: string, newQuantity: number) => void;
  clearCart: () => void;
  totalItems: number;
  subtotal: number;
  shipping: number;
  discount: number;
  /** Tax from store settings (server quote). */
  tax: number;
  total: number;
  isWholesale: boolean;
  isSuperWholesale: boolean;
  isCartOpen: boolean;
  setIsCartOpen: (open: boolean) => void;
  promoCode: string;
  appliedPromo: AppliedPromoInfo | null;
  applyPromoCode: (
    code: string,
    customerInfo?: { email?: string; phone?: string; id?: string }
  ) => Promise<{ success: boolean; message: string; discount?: number }>;
  removePromoCode: () => void;
  appliedDiscountPercentage: number;
  lastAddedProduct: Product | null;
  showAddedToast: boolean;
  dismissToast: () => void;
  allowZeroStockOnlineOrders: boolean;
  cartNotices: string[];
  dismissCartNotices: () => void;
}

const CartContext = createContext<CartContextType | undefined>(undefined);

const DEFAULT_FREE_SHIPPING_THRESHOLD = 5000;
const DEFAULT_STANDARD_SHIPPING_FEE = 200;

export function CartProvider({ children }: { children: React.ReactNode }) {
  const { customer, isWholesale, isSuperWholesale } = useCustomerAuth();
  const [cart, setCart] = useState<CartItem[]>([]);
  const [buyNowItem, setBuyNowItem] = useState<CartItem | null>(() => {
    if (typeof window !== 'undefined') {
      try {
        const saved = sessionStorage.getItem('al_hamd_buy_now');
        if (saved) {
          const parsed = JSON.parse(saved);
          if (parsed && (parsed.product || parsed.itemType === 'DEAL')) return parsed;
        }
      } catch { }
    }
    return null;
  });
  const [isCartOpen, setIsCartOpen] = useState(false);
  const [promoCode, setPromoCode] = useState('');
  const [appliedPromo, setAppliedPromo] = useState<AppliedPromoInfo | null>(null);
  const [appliedDiscountPercentage, setAppliedDiscountPercentage] = useState(0);
  const [lastAddedProduct, setLastAddedProduct] = useState<Product | null>(null);
  const [showAddedToast, setShowAddedToast] = useState(false);
  const [cartNotices, setCartNotices] = useState<string[]>([]);

  const dismissCartNotices = useCallback(() => setCartNotices([]), []);
  const [allowZeroStockOnlineOrders, setAllowZeroStockOnlineOrders] = useState(true);
  const [hasHydrated, setHasHydrated] = useState(false);
  const [freeShippingThreshold, setFreeShippingThreshold] = useState(DEFAULT_FREE_SHIPPING_THRESHOLD);
  const [shippingFee, setShippingFee] = useState(DEFAULT_STANDARD_SHIPPING_FEE);

  // Load store settings and sync
  const loadSettings = () => {
    try {
      const s = getStoreSettings();
      if (s) {
        setAllowZeroStockOnlineOrders(s.allowZeroStockOnlineOrders !== false);
        setFreeShippingThreshold(s.freeShippingThreshold || DEFAULT_FREE_SHIPPING_THRESHOLD);
        setShippingFee(s.standardShippingFee ?? DEFAULT_STANDARD_SHIPPING_FEE);
      }
    } catch {
      // Fallback to defaults
    }
  };

  useEffect(() => {
    loadSettings();
    const handleUpdate = (e: Event) => {
      const key = (e as CustomEvent)?.detail?.key;
      if (key && key !== 'store_settings' && key !== 'products') return;
      loadSettings();
      // Validate existing cart items against live catalog only when found in liveProds
      try {
        const liveProds = getProducts();
        const allowZero = getStoreSettings()?.allowZeroStockOnlineOrders !== false;
        const removedReasons: string[] = [];
        setCart((prev) => {
          if (!prev || prev.length === 0) return prev;
          let changed = false;
          const filtered = prev.filter((item) => {
            if (item.itemType === 'DEAL') return true;
            const live = liveProds.find((p) => p.id === item.product?.id);
            if (!live) return true; // Keep item if full catalog hasn't been fetched locally
            const isValid = isProductAvailableForOnlineOrder(live, {
              allowZeroStock: allowZero,
              selectedModel: item.selectedModel,
            });
            if (!isValid) {
              changed = true;
              const reason = !isProductCatalogActive(live)
                ? 'product is no longer available'
                : 'out of stock';
              removedReasons.push(`"${item.product?.name || live.name}" was removed (${reason}).`);
            }
            return isValid;
          });
          return changed ? filtered : prev;
        });
        if (removedReasons.length > 0) {
          setCartNotices((prev) => Array.from(new Set([...prev, ...removedReasons])));
        }
      } catch { }
    };
    window.addEventListener('alhamd:data-updated', handleUpdate);
    return () => window.removeEventListener('alhamd:data-updated', handleUpdate);
  }, []);

  // Hydrate from localStorage once mounted
  useEffect(() => {
    try {
      const savedCart = localStorage.getItem('al_hamd_cart');
      if (savedCart) {
        const parsed: CartItem[] = JSON.parse(savedCart);
        if (Array.isArray(parsed)) {
          const liveProds = getProducts();
          const allowZero = getStoreSettings()?.allowZeroStockOnlineOrders !== false;
          const removedReasons: string[] = [];
          const valid = parsed.filter((item) => {
            if (!item) return false;
            if (item.itemType === 'DEAL') return true;
            if (!item.product) return false;
            const live = liveProds.find((p) => p.id === item.product?.id);
            if (!live) return true; // Never silently drop items simply because product wasn't in initial cache
            const ok = isProductAvailableForOnlineOrder(live, {
              allowZeroStock: allowZero,
              selectedModel: item.selectedModel,
            });
            if (!ok) {
              const reason = !isProductCatalogActive(live)
                ? 'product is no longer available'
                : 'out of stock';
              removedReasons.push(`"${item.product.name || live.name}" was removed (${reason}).`);
            }
            return ok;
          });
          setCart(valid);
          if (removedReasons.length > 0) {
            setCartNotices(removedReasons);
          }
        }
      }
      const savedPromo = localStorage.getItem('al_hamd_promo');
      if (savedPromo) {
        const parsedPromo: AppliedPromoInfo = JSON.parse(savedPromo);
        setAppliedPromo(parsedPromo);
        setPromoCode(parsedPromo.code);
        if (parsedPromo.discountType === 'percentage') {
          setAppliedDiscountPercentage(parsedPromo.discountValue / 100);
        }
      }
    } catch (e) {
      console.error('Failed to load cart from storage', e);
    }
    setHasHydrated(true);
  }, []);

  // Save to localStorage whenever cart changes after initial hydration
  useEffect(() => {
    if (hasHydrated) {
      try {
        localStorage.setItem('al_hamd_cart', JSON.stringify(cart));
      } catch (e) {
        console.error('Failed to save cart to storage', e);
      }
    }
  }, [cart, hasHydrated]);

  // Save promo to localStorage
  useEffect(() => {
    if (hasHydrated) {
      try {
        if (appliedPromo) {
          localStorage.setItem('al_hamd_promo', JSON.stringify(appliedPromo));
        } else {
          localStorage.removeItem('al_hamd_promo');
        }
      } catch (e) {
        console.error('Failed to save promo to storage', e);
      }
    }
  }, [appliedPromo, hasHydrated]);

  const addToCart = useCallback((
    product: Product,
    quantity = 1,
    selectedSize?: string,
    selectedColor?: string,
    selectedModel?: string,
    selectedPrice?: number,
    selectedImage?: string,
    options?: { openDrawer?: boolean; showToast?: boolean }
  ) => {
    // Prevent adding out-of-stock items to cart
    if (!product) return;

    // Reject items with price <= 0 (Price on request)
    const tier = isSuperWholesale ? 'SUPER_WHOLESALE' : isWholesale ? 'WHOLESALE' : 'RETAIL';
    const effectiveUnitPrice = selectedPrice !== undefined ? selectedPrice : getProductEffectivePrice(product, tier);
    if (!Number.isFinite(effectiveUnitPrice) || effectiveUnitPrice <= 0) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('alhamd:toast', {
            detail: {
              type: 'error',
              message: `"${product.name}" is Price on request. Please contact us via WhatsApp to inquire about pricing.`,
            },
          })
        );
      }
      return;
    }

    const size = selectedSize || (product.variants?.sizes ? product.variants.sizes[0] : undefined);
    const color =
      selectedColor ||
      (product.enableColorSelection && product.colors?.length
        ? product.colors.find((c) => c.isActive !== false)?.name
        : product.variants?.colors
          ? product.variants.colors[0].name
          : undefined);
    const model = selectedModel;

    const itemKey = `${product.id}-${size || 'default'}-${color || 'default'}-${model || 'default'}`;

    let updatedCart: CartItem[] = [];
    setCart((prev) => {
      const existingIndex = prev.findIndex((item) => item.id === itemKey);
      if (existingIndex > -1) {
        const next = [...prev];
        const currentQty = next[existingIndex].quantity;
        const newQty = currentQty + quantity;
        next[existingIndex] = {
          ...next[existingIndex],
          quantity: newQty,
          selectedPrice: selectedPrice !== undefined ? selectedPrice : next[existingIndex].selectedPrice,
          selectedImage: selectedImage || next[existingIndex].selectedImage,
        };
        updatedCart = next;
        return next;
      } else {
        const next = [
          ...prev,
          {
            id: itemKey,
            productId: product.id,
            product,
            quantity: Math.max(1, quantity),
            selectedSize: size,
            selectedColor: color,
            selectedModel: model,
            selectedPrice,
            selectedImage,
          },
        ];
        updatedCart = next;
        return next;
      }
    });

    // Synchronously write to localStorage to guarantee instant persistence before immediate router transitions
    try {
      if (typeof window !== 'undefined' && updatedCart.length > 0) {
        localStorage.setItem('al_hamd_cart', JSON.stringify(updatedCart));
      }
    } catch (e) {
      console.warn('Failed synchronous cart save to localStorage', e);
    }

    const shouldOpenDrawer = options?.openDrawer ?? true;
    const shouldShowToast = options?.showToast ?? true;

    setLastAddedProduct(product);
    if (shouldShowToast) {
      setShowAddedToast(true);
    }
    if (shouldOpenDrawer) {
      setIsCartOpen(true);
    } else {
      setIsCartOpen(false);
    }
  }, []);

  const clearBuyNowItem = useCallback(() => {
    setBuyNowItem(null);
    try {
      if (typeof window !== 'undefined') {
        sessionStorage.removeItem('al_hamd_buy_now');
      }
    } catch { }
  }, []);

  const buyNow = useCallback((
    product: Product,
    quantity = 1,
    selectedSize?: string,
    selectedColor?: string,
    selectedModel?: string,
    selectedPrice?: number,
    selectedImage?: string
  ) => {
    if (!product) return;

    // Reject items with price <= 0 (Price on request)
    const tier = isSuperWholesale ? 'SUPER_WHOLESALE' : isWholesale ? 'WHOLESALE' : 'RETAIL';
    const effectiveUnitPrice = selectedPrice !== undefined ? selectedPrice : getProductEffectivePrice(product, tier);
    if (!Number.isFinite(effectiveUnitPrice) || effectiveUnitPrice <= 0) {
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('alhamd:toast', {
            detail: {
              type: 'error',
              message: `"${product.name}" is Price on request. Please contact us via WhatsApp to inquire about pricing.`,
            },
          })
        );
      }
      return;
    }

    const size = selectedSize || (product.variants?.sizes ? product.variants.sizes[0] : undefined);
    const color =
      selectedColor ||
      (product.enableColorSelection && product.colors?.length
        ? product.colors.find((c) => c.isActive !== false)?.name
        : product.variants?.colors
          ? product.variants.colors[0].name
          : undefined);
    const model = selectedModel;

    const itemKey = `buynow-${product.id}-${size || 'default'}-${color || 'default'}-${model || 'default'}`;

    const item: CartItem = {
      id: itemKey,
      productId: product.id,
      product,
      quantity: Math.max(1, quantity),
      selectedSize: size,
      selectedColor: color,
      selectedModel: model,
      selectedPrice,
      selectedImage,
    };

    setBuyNowItem(item);
    try {
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('al_hamd_buy_now', JSON.stringify(item));
      }
    } catch (e) {
      console.warn('Failed to save buy now item to sessionStorage', e);
    }
  }, []);

  const buyNowDeal = useCallback((
    deal: Deal,
    quantity = 1
  ): { success: boolean; error?: string } => {
    if (!deal) return { success: false, error: 'Deal not found.' };

    if (!isDealCurrentlyActive(deal)) {
      return { success: false, error: 'This deal is currently not active.' };
    }

    if (!Array.isArray(deal.products) || deal.products.length === 0) {
      return { success: false, error: 'This deal contains no products.' };
    }

    const syntheticProduct: Product = {
      id: `deal-${deal.id}`,
      name: deal.name,
      slug: `deal-${deal.slug || deal.id}`,
      sku: `DEAL-${deal.id.slice(0, 8)}`,
      description: deal.description || deal.name,
      brand: 'Al-Hamd',
      price: Number(deal.dealPrice || 0),
      compareAtPrice: deal.originalPrice ? Number(deal.originalPrice) : undefined,
      stock: 999,
      shopStock: 999,
      images: deal.image ? [deal.image] : [],
      category: 'Deals',
      categorySlug: 'deals',
      status: 'active',
      rating: 5,
      reviewCount: 1,
    };

    const itemKey = `buynow-deal-${deal.id}`;
    const requestedQty = Math.max(1, quantity);

    const dealItem: CartItem = {
      id: itemKey,
      productId: `deal-${deal.id}`,
      product: syntheticProduct,
      quantity: requestedQty,
      selectedPrice: Number(deal.dealPrice || 0),
      selectedImage: deal.image,
      itemType: 'DEAL',
      dealId: deal.id,
      dealName: deal.name,
      dealPrice: Number(deal.dealPrice || 0),
      dealOriginalPrice: deal.originalPrice ? Number(deal.originalPrice) : undefined,
      dealProducts: deal.products.map((p) => ({
        productId: p.productId,
        modelId: p.modelId,
        productName: p.productName,
        modelName: p.modelName,
        quantity: 1,
        shopStock: p.shopStock || 0,
        price: p.price || 0,
        image: p.image,
        sku: p.sku,
      })),
    };

    setBuyNowItem(dealItem);
    try {
      if (typeof window !== 'undefined') {
        sessionStorage.setItem('al_hamd_buy_now', JSON.stringify(dealItem));
      }
    } catch (e) {
      console.warn('Failed to save buy now deal to sessionStorage', e);
    }

    return { success: true };
  }, []);

  const addDealToCart = useCallback((
    deal: Deal,
    quantity = 1,
    options?: { openDrawer?: boolean; showToast?: boolean }
  ): { success: boolean; error?: string } => {
    if (!deal) return { success: false, error: 'Deal not found.' };

    if (!isDealCurrentlyActive(deal)) {
      return { success: false, error: 'This deal is currently not active.' };
    }

    if (!Array.isArray(deal.products) || deal.products.length === 0) {
      return { success: false, error: 'This deal contains no products.' };
    }

    // Read live shop stock for bundle reference
    const liveProds = getProducts();
    let minShopStock = 9999;

    for (const item of deal.products) {
      const liveProduct = liveProds.find((p) => p.id === item.productId);
      let availableShop = item.shopStock ?? 0;

      if (liveProduct) {
        if (item.modelId && liveProduct.models && Array.isArray(liveProduct.models)) {
          const modelObj = liveProduct.models.find(
            (m) => m.id === item.modelId || m.name.toLowerCase() === item.modelName?.toLowerCase()
          );
          if (modelObj && modelObj.shopStock !== undefined) {
            availableShop = modelObj.shopStock;
          }
        } else if (liveProduct.shopStock !== undefined) {
          availableShop = liveProduct.shopStock;
        }
      }

      minShopStock = Math.min(minShopStock, availableShop);
    }

    const itemKey = `deal-${deal.id}`;
    const syntheticProduct: Product = {
      id: `deal-${deal.id}`,
      name: deal.name,
      slug: `deal-${deal.slug || deal.id}`,
      sku: `DEAL-${deal.id.slice(0, 8)}`,
      description: deal.description || deal.name,
      brand: 'Al-Hamd',
      price: Number(deal.dealPrice || 0),
      compareAtPrice: deal.originalPrice ? Number(deal.originalPrice) : undefined,
      stock: Math.max(0, minShopStock),
      shopStock: Math.max(0, minShopStock),
      images: deal.image ? [deal.image] : [],
      category: 'Deals',
      categorySlug: 'deals',
      status: 'active',
      rating: 5,
      reviewCount: 1,
    };

    const requestedQty = Math.max(1, quantity);

    setCart((prev) => {
      const existingIndex = prev.findIndex((item) => item.id === itemKey);
      if (existingIndex > -1) {
        const updated = [...prev];
        const newQty = updated[existingIndex].quantity + requestedQty;
        updated[existingIndex] = {
          ...updated[existingIndex],
          quantity: newQty,
          selectedPrice: Number(deal.dealPrice || 0),
          dealPrice: Number(deal.dealPrice || 0),
        };
        return updated;
      } else {
        const newCartItem: CartItem = {
          id: itemKey,
          productId: `deal-${deal.id}`,
          product: syntheticProduct,
          quantity: requestedQty,
          selectedPrice: Number(deal.dealPrice || 0),
          selectedImage: deal.image,
          itemType: 'DEAL',
          dealId: deal.id,
          dealName: deal.name,
          dealPrice: Number(deal.dealPrice || 0),
          dealOriginalPrice: deal.originalPrice ? Number(deal.originalPrice) : undefined,
          dealProducts: deal.products.map((p) => ({
            productId: p.productId,
            modelId: p.modelId,
            productName: p.productName,
            modelName: p.modelName,
            quantity: 1,
            shopStock: p.shopStock || 0,
            price: p.price || 0,
            image: p.image,
            sku: p.sku,
          })),
        };
        return [...prev, newCartItem];
      }
    });

    try {
      if (typeof window !== 'undefined') {
        const existingRaw = localStorage.getItem('al_hamd_cart');
        const prevItems: CartItem[] = existingRaw ? JSON.parse(existingRaw) : [];
        const existingIdx = prevItems.findIndex((item) => item.id === itemKey);
        let syncCart: CartItem[];
        if (existingIdx > -1) {
          syncCart = [...prevItems];
          syncCart[existingIdx] = {
            ...syncCart[existingIdx],
            quantity: syncCart[existingIdx].quantity + requestedQty,
            selectedPrice: Number(deal.dealPrice || 0),
            dealPrice: Number(deal.dealPrice || 0),
          };
        } else {
          syncCart = [
            ...prevItems,
            {
              id: itemKey,
              productId: `deal-${deal.id}`,
              product: syntheticProduct,
              quantity: requestedQty,
              selectedPrice: Number(deal.dealPrice || 0),
              selectedImage: deal.image,
              itemType: 'DEAL',
              dealId: deal.id,
              dealName: deal.name,
              dealPrice: Number(deal.dealPrice || 0),
              dealOriginalPrice: deal.originalPrice ? Number(deal.originalPrice) : undefined,
              dealProducts: deal.products.map((p) => ({
                productId: p.productId,
                modelId: p.modelId,
                productName: p.productName,
                modelName: p.modelName,
                quantity: 1,
                shopStock: p.shopStock || 0,
                price: p.price || 0,
                image: p.image,
                sku: p.sku,
              })),
            },
          ];
        }
        localStorage.setItem('al_hamd_cart', JSON.stringify(syncCart));
      }
    } catch { }

    const shouldOpenDrawer = options?.openDrawer ?? true;
    const shouldShowToast = options?.showToast ?? true;

    setLastAddedProduct(syntheticProduct);
    if (shouldShowToast) {
      setShowAddedToast(true);
    }
    if (shouldOpenDrawer) {
      setIsCartOpen(true);
    } else {
      setIsCartOpen(false);
    }

    return { success: true };
  }, []);

  const removeFromCart = (itemId: string) => {
    setCart((prev) => prev.filter((item) => item.id !== itemId));
  };

  const updateQuantity = (itemId: string, newQuantity: number) => {
    if (newQuantity <= 0) {
      removeFromCart(itemId);
      return;
    }
    setCart((prev) =>
      prev.map((item) => {
        if (item.id === itemId) {
          return { ...item, quantity: Math.max(1, newQuantity) };
        }
        return item;
      })
    );
  };

  const clearCart = () => {
    setCart([]);
    setAppliedPromo(null);
    setPromoCode('');
    setAppliedDiscountPercentage(0);
  };

  const totalItems = useMemo(
    () => cart.reduce((acc, item) => acc + item.quantity, 0),
    [cart]
  );

  const subtotal = useMemo(
    () =>
      cart.reduce((acc, item) => {
        if (item.itemType === 'DEAL') {
          const dealUnitPrice = item.dealPrice ?? item.selectedPrice ?? item.product?.price ?? 0;
          return acc + dealUnitPrice * item.quantity;
        }
        let itemPrice: number;
        if (item.selectedModel && item.product.models && Array.isArray(item.product.models)) {
          const modelObj = item.product.models.find(
            (m) => m.name.toLowerCase() === item.selectedModel!.toLowerCase() || m.id === item.selectedModel
          );
          if (modelObj) {
            itemPrice = getModelEffectivePrice(item.product, modelObj, customer?.customerType);
          } else {
            itemPrice = item.selectedPrice ?? getProductEffectivePrice(item.product, customer?.customerType);
          }
        } else {
          itemPrice = item.selectedPrice ?? getProductEffectivePrice(item.product, customer?.customerType);
        }
        return acc + itemPrice * item.quantity;
      }, 0),
    [cart, customer?.customerType]
  );

  const applyPromoCode = async (
    code: string,
    customerInfo?: { email?: string; phone?: string; id?: string }
  ): Promise<{ success: boolean; message: string; discount?: number }> => {
    const clean = code.trim().toUpperCase();
    if (!clean) {
      return { success: false, message: 'Please enter a promo code.' };
    }

    const activePromoItems = buyNowItem ? [buyNowItem] : cart;
    if (activePromoItems.length === 0) {
      return { success: false, message: 'Your shopping bag is empty.' };
    }

    const activeSubtotal = activePromoItems.reduce((acc, item) => {
      if (!item || !item.product) return acc;
      if (item.itemType === 'DEAL') {
        const dealUnitPrice = Number(item.dealPrice ?? item.selectedPrice ?? item.product?.price ?? 0);
        return acc + dealUnitPrice * item.quantity;
      }
      let itemPrice = item.product.price;
      if (item.selectedModel && item.product.models && Array.isArray(item.product.models)) {
        const modelObj = item.product.models.find(
          (m) =>
            m.name.toLowerCase() === item.selectedModel?.toLowerCase() ||
            m.id === item.selectedModel
        );
        if (modelObj) {
          itemPrice = getModelEffectivePrice(item.product, modelObj, customer?.customerType);
        } else {
          itemPrice = item.selectedPrice ?? getProductEffectivePrice(item.product, customer?.customerType);
        }
      } else {
        itemPrice = item.selectedPrice ?? getProductEffectivePrice(item.product, customer?.customerType);
      }
      return acc + itemPrice * item.quantity;
    }, 0);

    try {
      const response = await fetch('/api/promotions/validate', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          code: clean,
          subtotal: activeSubtotal,
          items: activePromoItems.map((i) => ({
            productId: i.product.id,
            quantity: i.quantity,
            price: getProductEffectivePrice(i.product, customer?.customerType),
            categorySlug: i.product.categorySlug,
          })),
          channel: 'ONLINE',
          customer: customerInfo,
        }),
      });

      const data = await response.json();

      if (!response.ok || !data.valid) {
        return {
          success: false,
          message: data.error || 'Invalid promo code.',
        };
      }

      const info: AppliedPromoInfo = {
        code: data.code,
        discountType: data.discountType,
        discountValue: data.discountValue,
        discountAmount: data.discountAmount,
        description: data.description,
      };

      setAppliedPromo(info);
      setPromoCode(data.code);
      if (data.discountType === 'percentage') {
        setAppliedDiscountPercentage(data.discountValue / 100);
      } else {
        setAppliedDiscountPercentage(subtotal > 0 ? data.discountAmount / subtotal : 0);
      }

      return {
        success: true,
        message: `Promo code "${data.code}" applied! Discount: Rs. ${data.discountAmount.toLocaleString('en-PK')}`,
        discount: data.discountAmount,
      };
    } catch (e: any) {
      return {
        success: false,
        message: e?.message || 'Failed to validate promo code.',
      };
    }
  };

  const removePromoCode = () => {
    setAppliedPromo(null);
    setPromoCode('');
    setAppliedDiscountPercentage(0);
  };

  // Local ESTIMATES — shown only until the server quote (same code as billing) arrives.
  const discount = useMemo(() => {
    if (!appliedPromo) return 0;
    if (appliedPromo.discountType === 'percentage') {
      // Recompute from the CURRENT subtotal (a stored amount goes stale when the cart changes)
      return Math.min(subtotal, Math.round(subtotal * (appliedPromo.discountValue / 100)));
    }
    return Math.min(subtotal, appliedPromo.discountAmount);
  }, [subtotal, appliedPromo]);

  const shipping = useMemo(
    () =>
      computeShippingFee({
        subtotal,
        settings: { freeShippingThreshold, standardShippingFee: shippingFee },
        hasItems: cart.length > 0,
      }),
    [subtotal, cart.length, freeShippingThreshold, shippingFee]
  );

  const total = useMemo(
    () => Math.max(0, Math.round(subtotal - discount + shipping)),
    [subtotal, discount, shipping]
  );

  // Server quote: exact billed numbers for the current cart + promo + customer tier
  const [quote, setQuote] = useState<OrderQuote | null>(null);
  const quoteItemsKey = JSON.stringify(toQuoteItems(cart));
  useEffect(() => {
    if (!hasHydrated) return;
    const items = JSON.parse(quoteItemsKey);
    if (items.length === 0) {
      setQuote(null);
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      const { quote: q } = await fetchOrderQuote({ items, promoCode: appliedPromo?.code || null }, ctrl.signal);
      if (ctrl.signal.aborted) return;
      setQuote(q);
      if (q?.promoError && appliedPromo) {
        // A stale / no-longer-valid code in the browser is never applied
        setAppliedPromo(null);
        setPromoCode('');
        setAppliedDiscountPercentage(0);
        setCartNotices([`Promo code "${appliedPromo.code}" was removed: ${q.promoError}`]);
      }
    }, 300);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [hasHydrated, quoteItemsKey, appliedPromo, customer?.id, customer?.customerType]);

  const billedSubtotal = quote ? quote.subtotal : subtotal;
  const billedDiscount = quote ? quote.discount : discount;
  const billedShipping = quote ? quote.shipping : shipping;
  const billedTax = quote ? quote.tax : 0;
  const billedTotal = quote ? quote.total : total;

  const dismissToast = () => {
    setShowAddedToast(false);
  };

  const contextValue = useMemo<CartContextType>(
    () => ({
      cart,
      buyNowItem,
      addToCart,
      buyNow,
      buyNowDeal,
      clearBuyNowItem,
      addDealToCart,
      hasHydrated,
      removeFromCart,
      updateQuantity,
      clearCart,
      totalItems,
      subtotal: billedSubtotal,
      shipping: billedShipping,
      discount: billedDiscount,
      tax: billedTax,
      total: billedTotal,
      isWholesale,
      isSuperWholesale,
      isCartOpen,
      setIsCartOpen,
      promoCode,
      appliedPromo,
      applyPromoCode,
      removePromoCode,
      appliedDiscountPercentage,
      lastAddedProduct,
      showAddedToast,
      dismissToast,
      allowZeroStockOnlineOrders,
      cartNotices,
      dismissCartNotices,
    }),
    [
      cart,
      buyNowItem,
      addToCart,
      buyNow,
      buyNowDeal,
      clearBuyNowItem,
      addDealToCart,
      hasHydrated,
      removeFromCart,
      updateQuantity,
      clearCart,
      totalItems,
      billedSubtotal,
      billedShipping,
      billedDiscount,
      billedTax,
      billedTotal,
      isWholesale,
      isSuperWholesale,
      isCartOpen,
      setIsCartOpen,
      promoCode,
      appliedPromo,
      applyPromoCode,
      removePromoCode,
      appliedDiscountPercentage,
      lastAddedProduct,
      showAddedToast,
      dismissToast,
      allowZeroStockOnlineOrders,
      cartNotices,
      dismissCartNotices,
    ]
  );

  return (
    <CartContext.Provider value={contextValue}>
      {children}
    </CartContext.Provider>
  );
}

export function useCart() {
  const context = useContext(CartContext);
  if (!context) {
    throw new Error('useCart must be used within a CartProvider');
  }
  return context;
}
