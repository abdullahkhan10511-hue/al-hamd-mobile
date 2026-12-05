'use client';

import React, { useState, useEffect, useMemo, useRef, Suspense } from 'react';
import { useSearchParams } from 'next/navigation';
import Link from 'next/link';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ShieldCheck,
  Truck,
  CheckCircle2,
  Lock,
  ArrowLeft,
  Banknote,
  Building2,
  Smartphone,
  MapPin,
  CreditCard,
  AlertTriangle,
  Copy,
  Check,
  Package,
  Tag,
  Edit,
  ArrowRight,
  Info,
} from 'lucide-react';
import { useCart } from '@/context/CartContext';
import { useCustomerAuth } from '@/context/CustomerAuthContext';
import { formatPrice, getValidImageSrc } from '@/lib/utils';
import { getProductEffectivePrice, getModelEffectivePrice } from '@/lib/wholesale';
import { submitOrder, fetchOrderQuote, toQuoteItems, newIdempotencyKey, OrderQuote } from '@/lib/billing/checkoutClient';
import { validatePaymentEvidence, PAYMENT_EVIDENCE_HINT } from '@/lib/orders/paymentEvidence';
import { Order, PaymentMethodConfig, PaymentSecuritySettings, PaymentStatus } from '@/types/admin';
import { CartItem } from '@/types';
import {
  getEnabledPaymentMethods,
  getPaymentSecuritySettings,
  seedPaymentSecuritySettings,
  seedPaymentMethods,
  syncPaymentMethodsFromApi,
} from '@/lib/db/paymentMethods';
import {
  OrderSuccessPageSettings,
  DEFAULT_ORDER_SUCCESS_SETTINGS,
  replaceOrderSuccessPlaceholders,
} from '@/lib/db/siteUiSettings';
import { subscribeToKey } from '@/lib/db/storage';

const PAKISTAN_PROVINCES = [
  'Punjab',
  'Sindh',
  'Khyber Pakhtunkhwa',
  'Balochistan',
  'Islamabad Capital Territory',
  'Gilgit-Baltistan',
  'Azad Jammu & Kashmir',
];

const POPULAR_CITIES = [
  'Mandi Bahauddin',
  'Lahore',
  'Karachi',
  'Islamabad',
  'Rawalpindi',
  'Faisalabad',
  'Multan',
  'Peshawar',
  'Quetta',
  'Sialkot',
  'Gujranwala',
  'Hyderabad',
  'Bahawalpur',
  'Sargodha',
  'Abbottabad',
];

export default function CheckoutPage() {
  return (
    <>
      <h1 className="sr-only">AL-HAMD SHOP — Secure Checkout</h1>
      <Suspense
      fallback={
        <div className="bg-neutral-50 min-h-screen py-24 flex items-center justify-center">
          <div className="flex flex-col items-center gap-3">
            <div className="w-8 h-8 rounded-full border-2 border-neutral-900 border-t-transparent animate-spin" />
            <span className="text-xs text-neutral-500 font-semibold uppercase tracking-wider">
              Loading Checkout...
            </span>
          </div>
        </div>
      }
    >
      <CheckoutContent />
    </Suspense>
    </>
  );
}

function CheckoutContent() {
  const searchParams = useSearchParams();
  const isBuyNowParam = searchParams.get('buyNow') === '1' || searchParams.get('buyNow') === 'true';

  const {
    cart,
    buyNowItem,
    clearBuyNowItem,
    subtotal: cartSubtotal,
    shipping: cartShipping,
    clearCart,
    appliedPromo,
    applyPromoCode,
    removePromoCode,
    hasHydrated,
  } = useCart();
  const { customer, updateProfile } = useCustomerAuth();
  const isSuperWholesale = customer?.customerType === 'SUPER_WHOLESALE';
  const isWholesale = customer?.customerType === 'WHOLESALE';
  const isWholesaleTier = isWholesale || isSuperWholesale;
  const customerTier = isSuperWholesale ? 'SUPER_WHOLESALE' : isWholesale ? 'WHOLESALE' : 'RETAIL';

  const [sessionBuyNowItem, setSessionBuyNowItem] = useState<CartItem | null>(() => {
    if (typeof window !== 'undefined') {
      try {
        const raw = sessionStorage.getItem('al_hamd_buy_now');
        if (raw) {
          const parsed = JSON.parse(raw);
          if (parsed && (parsed.product || parsed.itemType === 'DEAL')) return parsed;
        }
      } catch {}
    }
    return null;
  });

  const activeBuyNowItem = buyNowItem || sessionBuyNowItem;
  const isBuyNowMode = Boolean(isBuyNowParam && activeBuyNowItem);

  const checkoutItems = useMemo<CartItem[]>(() => {
    if (isBuyNowMode && activeBuyNowItem) {
      return [activeBuyNowItem];
    }
    return cart;
  }, [isBuyNowMode, activeBuyNowItem, cart]);

  const subtotal = useMemo(() => {
    if (!isBuyNowMode) return cartSubtotal;
    return checkoutItems.reduce((acc, ci) => {
      if (ci.itemType === 'DEAL') {
        const dealUnitPrice = Number(ci.dealPrice ?? ci.selectedPrice ?? ci.product?.price ?? 0);
        return acc + dealUnitPrice * ci.quantity;
      }
      const modelObj =
        ci.selectedModel && ci.product?.models
          ? ci.product.models.find(
              (m) =>
                m.name.toLowerCase() === ci.selectedModel?.toLowerCase() ||
                m.id === ci.selectedModel
            )
          : null;
      const effectivePrice = modelObj
        ? getModelEffectivePrice(ci.product, modelObj, customerTier)
        : (ci.selectedPrice ?? getProductEffectivePrice(ci.product, customerTier));
      return acc + effectivePrice * ci.quantity;
    }, 0);
  }, [isBuyNowMode, cartSubtotal, checkoutItems, customerTier]);

  const discount = useMemo(() => {
    if (!appliedPromo) return 0;
    if (appliedPromo.discountType === 'percentage') {
      const calculated = Math.round(subtotal * (appliedPromo.discountValue / 100));
      return Math.min(subtotal, appliedPromo.discountAmount || calculated);
    }
    return Math.min(subtotal, appliedPromo.discountAmount);
  }, [subtotal, appliedPromo]);

  // Promo Code State
  const [promoInput, setPromoInput] = useState('');
  const [isCheckingPromo, setIsCheckingPromo] = useState(false);
  const [promoFeedback, setPromoFeedback] = useState<{ text: string; isError: boolean } | null>(null);

  // Customer contact
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [firstName, setFirstName] = useState('');
  const [lastName, setLastName] = useState('');
  const [orderSuccessSettings, setOrderSuccessSettings] = useState<OrderSuccessPageSettings>(
    DEFAULT_ORDER_SUCCESS_SETTINGS
  );

  useEffect(() => {
    fetch('/api/ui-settings')
      .then((r) => r.json())
      .then((d) => {
        if (d.orderSuccess) setOrderSuccessSettings(d.orderSuccess);
      })
      .catch(() => {});
  }, []);

  // Pakistan address fields
  const [province, setProvince] = useState('Punjab');
  const [city, setCity] = useState('Lahore');
  const [area, setArea] = useState('');
  const [streetAddress, setStreetAddress] = useState('');
  const [postalCode, setPostalCode] = useState('54000');

  // Auto-populate customer details if logged in
  useEffect(() => {
    if (customer) {
      if (customer.email) setEmail(customer.email);
      if (customer.customerType === 'WHOLESALE' || customer.customerType === 'SUPER_WHOLESALE') {
        if (customer.shopName) {
          setFirstName(customer.shopName);
          setLastName('');
        }
        if (customer.phone) setPhone(customer.phone);
        if (customer.address) setStreetAddress(customer.address);
        if (customer.city) setCity(customer.city);
        if (customer.province) setProvince(customer.province);
        if (customer.postalCode) setPostalCode(customer.postalCode);
      } else {
        if (customer.firstName) setFirstName(customer.firstName);
        if (customer.lastName) setLastName(customer.lastName);
        if (customer.phone) setPhone(customer.phone);
        if (customer.address) setStreetAddress(customer.address);
        if (customer.city) setCity(customer.city);
        if (customer.province) setProvince(customer.province);
        if (customer.postalCode) setPostalCode(customer.postalCode);
      }
    }
  }, [customer]);


  // Wholesale details memory & editing state
  const [isEditingWholesaleDetails, setIsEditingWholesaleDetails] = useState(false);
  const hasSavedWholesaleInfo = Boolean(
    isWholesaleTier && customer?.shopName && (customer?.phone || phone) && (customer?.address || streetAddress)
  );

  // Logistics
  const [deliveryMethod, setDeliveryMethod] = useState<'standard' | 'express'>('standard');

  // Dynamic Payment Methods from Database
  const [paymentMethods, setPaymentMethods] = useState<PaymentMethodConfig[]>([]);
  const [selectedMethodId, setSelectedMethodId] = useState<string>('');
  const [paymentReference, setPaymentReference] = useState('');
  const [methodsLoaded, setMethodsLoaded] = useState(false);
  // Payment screenshot (private upload → proof id sent with the order)
  const [paymentProofId, setPaymentProofId] = useState<string | null>(null);
  const [proofFileName, setProofFileName] = useState('');
  const [proofUploading, setProofUploading] = useState(false);
  const [proofError, setProofError] = useState('');

  const handleProofFile = async (file: File | null | undefined) => {
    setProofError('');
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setProofError('Only JPG, PNG or WEBP screenshots are allowed.');
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setProofError('The screenshot is too large (max 5 MB).');
      return;
    }
    setProofUploading(true);
    try {
      const form = new FormData();
      form.append('file', file);
      const res = await fetch('/api/orders/payment-proof', { method: 'POST', body: form, credentials: 'include' });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.success || !data.proofId) {
        setProofError(data?.error || 'Upload failed. Please try again or enter the Transaction ID.');
        return;
      }
      setPaymentProofId(data.proofId);
      setProofFileName(file.name);
    } catch {
      setProofError('Upload failed. Please check your connection or enter the Transaction ID.');
    } finally {
      setProofUploading(false);
    }
  };
  const [securitySettings, setSecuritySettings] = useState<PaymentSecuritySettings>(seedPaymentSecuritySettings);
  const [copiedText, setCopiedText] = useState<string | null>(null);

  // Status & Confirmation
  const [isProcessing, setIsProcessing] = useState(false);
  const [orderError, setOrderError] = useState('');
  const [createdOrder, setCreatedOrder] = useState<Order | null>(null);

  // Load payment methods dynamically from endpoint
  useEffect(() => {
    let isMounted = true;
    const fetchMethods = async () => {
      try {
        const res = await fetch(`/api/payment-methods?t=${Date.now()}`, {
          cache: 'no-store',
          credentials: 'include',
        });
        if (res.ok) {
          const data = await res.json();
          if (data.success && Array.isArray(data.methods) && isMounted) {
            const list: PaymentMethodConfig[] = data.methods;
            setPaymentMethods(list);
            if (list.length > 0) {
              setSelectedMethodId((prev) => {
                const match = list.find((m) => m.id === prev);
                return match ? prev : list[0].id;
              });
            } else {
              setSelectedMethodId('');
            }
          }
        }
      } catch (err) {
        console.warn('Could not fetch payment methods from API:', err);
      } finally {
        if (isMounted) setMethodsLoaded(true);
      }
    };

    fetchMethods();

    return () => {
      isMounted = false;
    };
  }, []);

  // In PKR: standard is free over 5000 or 200, express is 450
  const expressFee = 450;
  const standardFee = useMemo(() => {
    if (!isBuyNowMode) return cartShipping;
    if (checkoutItems.length === 0) return 0;
    return subtotal - discount >= 5000 ? 0 : 200;
  }, [isBuyNowMode, cartShipping, checkoutItems.length, subtotal, discount]);

  const shippingCost = deliveryMethod === 'express' ? expressFee : standardFee;
  const grandTotal = Math.max(0, Math.round(subtotal - discount + shippingCost));

  // Server quote = the exact numbers POST /api/orders will bill (same pricing code).
  // The local values above are only a placeholder until the quote arrives.
  const [quote, setQuote] = useState<OrderQuote | null>(null);
  const idempotencyKeyRef = useRef<string>(newIdempotencyKey());
  const quoteItemsKey = JSON.stringify(toQuoteItems(checkoutItems));
  useEffect(() => {
    const items = JSON.parse(quoteItemsKey);
    if (items.length === 0) {
      setQuote(null);
      return;
    }
    const ctrl = new AbortController();
    const timer = setTimeout(async () => {
      const { quote: q } = await fetchOrderQuote(
        { items, promoCode: appliedPromo?.code || null, shippingMethod: deliveryMethod },
        ctrl.signal
      );
      if (!ctrl.signal.aborted) setQuote(q);
    }, 250);
    return () => {
      ctrl.abort();
      clearTimeout(timer);
    };
  }, [quoteItemsKey, appliedPromo?.code, deliveryMethod, customer?.id]);

  const billedSubtotal = quote ? quote.subtotal : subtotal;
  const billedDiscount = quote ? quote.discount : discount;
  const billedShipping = quote ? quote.shipping : shippingCost;
  const billedTax = quote ? quote.tax : 0;
  const billedTotal = quote ? quote.total : grandTotal;

  // Selected payment method config
  const selectedMethod = paymentMethods.find((m) => m.id === selectedMethodId) || paymentMethods[0];

  // Normalize Pakistani phone number to +92 format or 03XXXXXXXXX
  const normalizePhone = (raw: string): string => {
    const cleaned = raw.replace(/[\s\-\(\)]/g, '');
    if (cleaned.startsWith('03')) {
      return '+92' + cleaned.substring(1);
    }
    if (cleaned.startsWith('923')) {
      return '+' + cleaned;
    }
    return cleaned;
  };

  const handleCopy = (text: string, label: string) => {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      navigator.clipboard.writeText(text);
      setCopiedText(label);
      setTimeout(() => setCopiedText(null), 2000);
    }
  };

  const renderMethodIcon = (id: string) => {
    if (id === 'cod') {
      return <Banknote className="w-5 h-5 text-neutral-900" />;
    }
    if (id === 'card') {
      return <CreditCard className="w-5 h-5 text-neutral-900" />;
    }
    if (id === 'easypaisa') {
      return (
        <div className="w-6 h-6 rounded-md bg-emerald-600 text-white flex items-center justify-center font-bold text-[10px] tracking-tight shrink-0">
          EP
        </div>
      );
    }
    if (id === 'jazzcash') {
      return (
        <div className="w-6 h-6 rounded-md bg-rose-600 text-white flex items-center justify-center font-bold text-[10px] tracking-tight shrink-0">
          JC
        </div>
      );
    }
    return <Smartphone className="w-5 h-5 text-neutral-900" />;
  };

  const hasRevalidatedCheckoutPromo = useRef(false);
  useEffect(() => {
    if (!hasHydrated || hasRevalidatedCheckoutPromo.current) return;
    if (!appliedPromo?.code) return;
    const activeCount = buyNowItem || sessionBuyNowItem ? 1 : cart.length;
    if (activeCount === 0) return;
    hasRevalidatedCheckoutPromo.current = true;
    const codeToCheck = appliedPromo.code;
    applyPromoCode(codeToCheck, {
      email: email.trim() || undefined,
      phone: phone.trim() || undefined,
      id: customer?.id,
    }).then((result) => {
      if (!result.success) {
        removePromoCode();
        setPromoFeedback({
          text: `Promo code "${codeToCheck}" was removed: ${result.message || 'Invalid or expired.'}`,
          isError: true,
        });
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasHydrated, appliedPromo?.code, cart.length, buyNowItem, sessionBuyNowItem]);

  const handleCheckoutApplyPromo = async () => {
    if (!promoInput.trim()) return;
    setIsCheckingPromo(true);
    setPromoFeedback(null);
    const result = await applyPromoCode(promoInput, {
      email: email.trim(),
      phone: phone.trim(),
      id: customer?.id,
    });
    setIsCheckingPromo(false);
    if (result.success) {
      setPromoFeedback({ text: result.message, isError: false });
      setPromoInput('');
    } else {
      setPromoFeedback({ text: result.message, isError: true });
    }
  };

  const handleSubmitOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isProcessing) return;

    setOrderError('');

    if (isWholesaleTier) {
      if (!phone.trim() || !streetAddress.trim()) {
        setOrderError('Please provide your shop contact phone number and delivery address.');
        return;
      }
    } else {
      if (!firstName.trim() || !lastName.trim() || !streetAddress.trim() || !city.trim() || !phone.trim()) {
        setOrderError('Please fill in all required delivery and contact fields.');
        return;
      }
      const cleanPhoneDigits = phone.replace(/[\s\-\(\)]/g, '');
      if (!/^(\+92|0)?3[0-9]{9}$/.test(cleanPhoneDigits)) {
        setOrderError('Please enter a valid Pakistani mobile number (e.g. 0300 1234567 or +92 300 1234567).');
        return;
      }
    }

    if (checkoutItems.length === 0) {
      setOrderError('Your checkout items list is empty.');
      return;
    }

    if (!selectedMethod) {
      setOrderError('Please select a payment method.');
      return;
    }

    // Security check: Card gateway unconfigured
    if (selectedMethod.id === 'card' && !selectedMethod.isConfigured) {
      setOrderError(
        selectedMethod.warningMessage ||
        'Online Credit/Debit card gateway is currently undergoing official banking PCI-DSS certification in Pakistan. Please select Cash on Delivery, Easypaisa, or JazzCash for immediate order dispatch.'
      );
      return;
    }

    // Online payment: at least one of a screenshot or a Transaction ID (same rule as the server)
    if (selectedMethod.type !== 'cod') {
      if (proofUploading) {
        setOrderError('Please wait for the screenshot upload to finish.');
        return;
      }
      const evidence = validatePaymentEvidence({ isCod: false, paymentReference, paymentProofId });
      if (!evidence.ok) {
        setOrderError(evidence.error);
        return;
      }
    }
    if (selectedMethod.type !== 'cod' && paymentReference.trim()) {
      const ref = paymentReference.trim();
      if (selectedMethod.minReferenceLength && ref.length < selectedMethod.minReferenceLength) {
        setOrderError(
          selectedMethod.referenceValidationMessage ||
          `${selectedMethod.name} Transaction ID must be at least ${selectedMethod.minReferenceLength} digits.`
        );
        return;
      }
      if (selectedMethod.maxReferenceLength && ref.length > selectedMethod.maxReferenceLength) {
        setOrderError(
          selectedMethod.referenceValidationMessage ||
          `${selectedMethod.name} Transaction ID must not exceed ${selectedMethod.maxReferenceLength} digits.`
        );
        return;
      }
    }

    setIsProcessing(true);

    try {
      const formattedPhone = normalizePhone(phone);
      const fullAddress = `${streetAddress}${area ? `, ${area}` : ''}, ${province}`;
      const customerTier = isSuperWholesale ? 'SUPER_WHOLESALE' : isWholesale ? 'WHOLESALE' : 'RETAIL';

      // Map checkout items into OrderItem format using authorized effective pricing
      const orderItems = checkoutItems.map((ci) => {
        if (ci.itemType === 'DEAL') {
          const dealUnitPrice = Number(ci.dealPrice ?? ci.selectedPrice ?? ci.product?.price ?? 0);
          const lineTotal = dealUnitPrice * ci.quantity;
          const validImage = ci.selectedImage || getValidImageSrc(ci.product?.images);
          return {
            productId: ci.productId || `deal-${ci.dealId}`,
            productName: ci.dealName || ci.product?.name || 'Bundle Deal',
            slug: ci.product?.slug || `deal-${ci.dealId}`,
            sku: `DEAL-${(ci.dealId || ci.productId).replace(/^deal-/, '').slice(0, 8)}`,
            price: dealUnitPrice,
            originalPrice: ci.dealOriginalPrice ? Number(ci.dealOriginalPrice) : dealUnitPrice,
            quantity: ci.quantity,
            selectedSize: undefined,
            selectedColor: undefined,
            selectedModel: undefined,
            image: validImage || 'https://via.placeholder.com/200',
            total: lineTotal,
            itemType: 'DEAL' as const,
            dealId: ci.dealId || ci.productId.replace(/^deal-/, ''),
            dealName: ci.dealName || ci.product?.name,
            dealPrice: dealUnitPrice,
            dealProducts: ci.dealProducts || [],
          };
        }

        const modelObj =
          ci.selectedModel && ci.product?.models
            ? ci.product.models.find(
                (m) =>
                  m.name.toLowerCase() === ci.selectedModel?.toLowerCase() ||
                  m.id === ci.selectedModel
              )
            : null;

        const effectivePrice = modelObj
          ? getModelEffectivePrice(ci.product, modelObj, customerTier)
          : (ci.selectedPrice ?? getProductEffectivePrice(ci.product, customerTier));

        const lineTotal = effectivePrice * ci.quantity;
        const validImage =
          ci.selectedImage ||
          (modelObj?.images && modelObj.images.length > 0 ? getValidImageSrc(modelObj.images) : undefined) ||
          getValidImageSrc(ci.product?.images);

        return {
          productId: ci.product.id,
          productName: ci.product.name,
          slug: ci.product.slug,
          sku: modelObj?.sku || (ci.product as any).sku || `SKU-${ci.product.id}`,
          price: effectivePrice,
          originalPrice: effectivePrice,
          quantity: ci.quantity,
          selectedSize: ci.selectedSize,
          selectedColor: ci.selectedColor,
          selectedModel: ci.selectedModel,
          image: validImage || 'https://via.placeholder.com/200',
          total: lineTotal,
          itemType: 'PRODUCT' as const,
        };
      });

      // Determine initial PaymentStatus according to requirements
      let initialPaymentStatus: PaymentStatus = 'Pending';
      if (selectedMethod.type === 'wallet') {
        initialPaymentStatus = 'Awaiting Verification';
      } else if (selectedMethod.id === 'cod') {
        initialPaymentStatus = 'Pending';
      }

      // Persist real order in database with PKR currency & unique ORD-2026 ID
      // Prices, discount, shipping, tax and total are recomputed by the server; only the server result is shown.
      const newOrder = await submitOrder({
        shippingMethod: deliveryMethod,
        orderType: isSuperWholesale ? 'super_wholesale' : isWholesale ? 'wholesale' : 'online',
        customerType: isSuperWholesale ? 'SUPER_WHOLESALE' : isWholesale ? 'WHOLESALE' : 'RETAIL',
        shopName: isWholesaleTier ? customer?.shopName : undefined,
        wholesaleAccountId: isWholesaleTier ? customer?.id : undefined,
        customer: {
          id: customer?.id,
          firstName: isWholesaleTier ? (customer?.shopName || 'Shop') : firstName.trim(),
          lastName: isWholesaleTier ? '' : lastName.trim(),
          email: isWholesaleTier
            ? (email.trim() || customer?.email || undefined)
            : (email.trim() || customer?.email || 'customer@alhamd-mobile.com'),
          phone: formattedPhone,
        },
        shippingAddress: {
          street: fullAddress,
          city: city.trim() || 'Islamabad',
          postalCode: postalCode.trim() || '54000',
          country: 'Pakistan',
        },
        items: orderItems,
        subtotal: Math.round(subtotal),
        discount: Math.round(discount),
        shipping: Math.round(shippingCost),
        tax: 0,
        total: grandTotal,
        currency: 'PKR',
        deliveryMethod,
        paymentMethod: selectedMethod?.name || 'Cash on Delivery',
        paymentMethodId: selectedMethod?.id || 'cod',
        paymentStatus: initialPaymentStatus,
        paymentReference: selectedMethod.type !== 'cod' ? paymentReference.trim() || undefined : undefined,
        paymentProofId: selectedMethod.type !== 'cod' ? paymentProofId || undefined : undefined,
        status: 'Confirmed',
        notes: paymentReference ? `Payment Ref: ${paymentReference.trim()}` : undefined,
        orderSource: 'ONLINE',
        promoCode: appliedPromo ? appliedPromo.code : undefined,
        promoDiscountAmount: appliedPromo ? Math.round(discount) : undefined,
        promoDiscountType: appliedPromo ? appliedPromo.discountType : undefined,
        promoDiscountValue: appliedPromo ? appliedPromo.discountValue : undefined,
        promoDetails: appliedPromo ? appliedPromo : undefined,
      }, idempotencyKeyRef.current);

      // Save / update wholesale customer profile for future instant checkout
      if (isWholesaleTier && customer) {
        try {
          await updateProfile({
            phone: formattedPhone,
            address: streetAddress.trim(),
            city: city.trim(),
            province,
            postalCode,
          });
        } catch (profileErr) {
          console.warn('Could not auto-save wholesale customer profile:', profileErr);
        }
      }

      setCreatedOrder(newOrder);
      if (isBuyNowMode) {
        clearBuyNowItem();
        try {
          sessionStorage.removeItem('al_hamd_buy_now');
        } catch {}
      } else {
        clearCart();
      }
    } catch (err: any) {
      console.error('Order confirmation error:', err);
      setOrderError(
        err instanceof Error && err.message
          ? err.message
          : 'Unable to confirm your order. Please try again.'
      );
    } finally {
      setIsProcessing(false);
    }
  };

  if (createdOrder) {
    const customerPhone = createdOrder.customer?.phone || phone || '';
    const customerFullName =
      (createdOrder.customer as any)?.name ||
      [createdOrder.customer?.firstName, createdOrder.customer?.lastName].filter(Boolean).join(' ') ||
      [firstName, lastName].filter(Boolean).join(' ') ||
      'Valued Customer';
    const orderTotalFormatted = formatPrice(createdOrder.total);

    const placeholderData = {
      customerName: customerFullName,
      orderNumber: String(createdOrder.id),
      invoiceNumber: createdOrder.invoiceNumber || '',
      total: orderTotalFormatted,
      phone: customerPhone,
      paymentMethod: createdOrder.paymentMethod || '',
    };

    const renderedBadge = replaceOrderSuccessPlaceholders(
      orderSuccessSettings.badgeText,
      placeholderData
    );
    const renderedHeading = replaceOrderSuccessPlaceholders(
      orderSuccessSettings.heading,
      placeholderData
    );
    const renderedMessage = replaceOrderSuccessPlaceholders(
      orderSuccessSettings.message,
      placeholderData
    );
    const renderedFootnote = replaceOrderSuccessPlaceholders(
      orderSuccessSettings.footnoteText,
      placeholderData
    );

    const labelOrderNumber = replaceOrderSuccessPlaceholders(
      orderSuccessSettings.labelOrderNumber,
      placeholderData
    );
    const labelInvoiceNumber = replaceOrderSuccessPlaceholders(
      orderSuccessSettings.labelInvoiceNumber,
      placeholderData
    );
    const labelOrderStatus = replaceOrderSuccessPlaceholders(
      orderSuccessSettings.labelOrderStatus,
      placeholderData
    );
    const labelPaymentMethod = replaceOrderSuccessPlaceholders(
      orderSuccessSettings.labelPaymentMethod,
      placeholderData
    );
    const labelPaymentReference = replaceOrderSuccessPlaceholders(
      orderSuccessSettings.labelPaymentReference,
      placeholderData
    );
    const labelTotalAmount = replaceOrderSuccessPlaceholders(
      orderSuccessSettings.labelTotalAmount,
      placeholderData
    );

    const primaryButtonLabel = replaceOrderSuccessPlaceholders(
      orderSuccessSettings.primaryButtonLabel,
      placeholderData
    );
    const secondaryButtonLabel = replaceOrderSuccessPlaceholders(
      orderSuccessSettings.secondaryButtonLabel,
      placeholderData
    );

    return (
      <div className="min-h-screen bg-neutral-50 py-12 sm:py-20 flex items-center justify-center">
        <div className="max-w-xl w-full mx-auto px-4 sm:px-6">
          <motion.div
            initial={{ scale: 0.92, opacity: 0, y: 16 }}
            animate={{ scale: 1, opacity: 1, y: 0 }}
            transition={{ duration: 0.4, ease: [0.16, 1, 0.3, 1] }}
            className="bg-white rounded-3xl p-6 sm:p-10 shadow-xl border border-neutral-200/80 text-center"
          >
            {/* Subtle animated success badge */}
            <div className="relative w-20 h-20 mx-auto mb-6 flex items-center justify-center">
              <div className="absolute inset-0 rounded-full bg-emerald-100/70 animate-ping opacity-25" />
              <div className="relative w-20 h-20 rounded-full bg-emerald-50 border-2 border-emerald-500/20 text-emerald-600 flex items-center justify-center shadow-inner">
                <CheckCircle2 className="w-10 h-10 stroke-[2.2]" />
              </div>
            </div>

            {/* Impressive Thank You Message & Status */}
            {renderedBadge ? (
              <div className="inline-flex items-center gap-1.5 px-3.5 py-1 rounded-full bg-emerald-50 border border-emerald-200 text-emerald-700 text-[11px] font-bold tracking-wider uppercase mb-3">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse" />
                {renderedBadge}
              </div>
            ) : null}

            {renderedHeading ? (
              <h1 className="text-2xl sm:text-3xl font-extrabold text-neutral-950 tracking-tight leading-snug">
                {renderedHeading}
              </h1>
            ) : null}

            {renderedMessage ? (
              <p className="text-sm sm:text-base text-neutral-600 mt-4 leading-relaxed font-normal px-1 sm:px-3 whitespace-pre-line">
                {renderedMessage}
              </p>
            ) : null}

            {/* Clear Order Reference Card */}
            <div className="mt-8 mb-8 p-5 sm:p-6 rounded-2xl bg-neutral-50/90 border border-neutral-200/80 text-left space-y-3">
              <div className="flex justify-between items-center pb-3 border-b border-neutral-200/70">
                <span className="text-neutral-500 text-xs font-medium">{labelOrderNumber || 'Order Number'}:</span>
                <span className="font-mono font-extrabold text-base sm:text-lg text-neutral-950 tracking-tight">
                  #{createdOrder.id}
                </span>
              </div>

              {createdOrder.invoiceNumber && (
                <div className="flex justify-between items-center text-xs">
                  <span className="text-neutral-500">{labelInvoiceNumber || 'Invoice Number'}:</span>
                  <span className="font-mono font-semibold text-neutral-800">{createdOrder.invoiceNumber}</span>
                </div>
              )}

              <div className="flex justify-between items-center text-xs">
                <span className="text-neutral-500">{labelOrderStatus || 'Order Status'}:</span>
                <span className="px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-emerald-100 text-emerald-800 border border-emerald-300">
                  Confirmed
                </span>
              </div>

              <div className="flex justify-between items-center text-xs">
                <span className="text-neutral-500">{labelPaymentMethod || 'Payment Method'}:</span>
                <span className="font-semibold text-neutral-900">{createdOrder.paymentMethod}</span>
              </div>

              {createdOrder.paymentReference && (
                <div className="flex justify-between items-center text-xs pt-1 border-t border-neutral-200/60">
                  <span className="text-neutral-500">{labelPaymentReference || 'Payment Reference (TID)'}:</span>
                  <span className="font-mono font-bold text-neutral-950">{createdOrder.paymentReference}</span>
                </div>
              )}

              <div className="flex justify-between items-center pt-3 border-t border-neutral-200/70">
                <span className="text-neutral-600 text-xs font-semibold">{labelTotalAmount || 'Total Amount'}:</span>
                <span className="font-mono font-extrabold text-lg text-emerald-600">
                  {orderTotalFormatted}
                </span>
              </div>
            </div>

            {/* Customer notification notice */}
            {orderSuccessSettings.showFootnote && customerPhone && renderedFootnote ? (
              <p className="text-xs text-neutral-500 mb-6">
                {renderedFootnote}
              </p>
            ) : null}

            {/* Order Actions: Continue Shopping + Optional Secondary Button */}
            <div className="max-w-sm mx-auto space-y-3">
              <Link
                href={orderSuccessSettings.primaryButtonLink || '/shop'}
                className="w-full py-3.5 px-6 rounded-full bg-neutral-950 hover:bg-neutral-800 active:scale-[0.99] text-white font-bold text-xs sm:text-sm tracking-wider uppercase transition-all shadow-md flex items-center justify-center gap-2 cursor-pointer"
              >
                <span>{primaryButtonLabel || 'CONTINUE SHOPPING'}</span>
                <ArrowRight className="w-4 h-4" />
              </Link>

              {orderSuccessSettings.secondaryButtonEnabled && orderSuccessSettings.secondaryButtonLink ? (
                <Link
                  href={orderSuccessSettings.secondaryButtonLink}
                  className="w-full py-3 px-6 rounded-full bg-neutral-100 hover:bg-neutral-200 active:scale-[0.99] text-neutral-900 font-bold text-xs sm:text-sm tracking-wider uppercase transition-all border border-neutral-200 flex items-center justify-center gap-2 cursor-pointer"
                >
                  <span>{secondaryButtonLabel || 'VIEW DETAILS'}</span>
                </Link>
              ) : null}
            </div>
          </motion.div>
        </div>
      </div>
    );
  }

  if (!hasHydrated) {
    return (
      <div className="bg-neutral-50 min-h-screen py-24 flex items-center justify-center">
        <div className="flex flex-col items-center gap-3">
          <div className="w-8 h-8 rounded-full border-2 border-neutral-900 border-t-transparent animate-spin" />
          <span className="text-xs text-neutral-500 font-semibold uppercase tracking-wider">
            Loading Checkout...
          </span>
        </div>
      </div>
    );
  }

  if (hasHydrated && checkoutItems.length === 0 && !createdOrder) {
    return (
      <div className="bg-neutral-50 min-h-screen py-20 flex items-center justify-center">
        <div className="max-w-md mx-auto text-center p-8 sm:p-10 bg-white rounded-3xl border border-neutral-200/80 shadow-sm">
          <div className="w-16 h-16 rounded-2xl bg-neutral-100 flex items-center justify-center mx-auto mb-4 text-neutral-400">
            <Package className="w-8 h-8 stroke-1" />
          </div>
          <h2 className="text-xl font-extrabold text-neutral-950 mb-2">Your Shopping Bag is Empty</h2>
          <p className="text-xs text-neutral-500 mb-6">
            There are no items in your cart. Add products to your bag or click Buy It Now to proceed with checkout.
          </p>
          <Link
            href="/shop"
            className="inline-flex items-center justify-center px-6 py-3 rounded-full bg-neutral-950 text-white text-xs font-semibold uppercase tracking-wider hover:bg-neutral-800 transition-colors shadow-sm"
          >
            Explore Catalog
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="bg-neutral-50 min-h-screen py-10 sm:py-16">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="mb-6">
          <h1 className="text-2xl sm:text-3xl font-extrabold text-neutral-950 tracking-tight">Secure Checkout</h1>
          <p className="text-xs text-neutral-500 mt-1">Direct dispatch nationwide across Pakistan</p>
        </div>
        <div className="mb-8 flex items-center justify-between">
          <Link
            href="/cart"
            className="inline-flex items-center gap-2 text-xs font-semibold text-neutral-600 hover:text-neutral-950 transition-colors"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Return to Shopping Bag</span>
          </Link>
          <div className="flex items-center gap-2 text-xs font-semibold text-neutral-600">
            <Lock className="w-4 h-4 text-emerald-600" />
            <span>Encrypted Secure Checkout • Pakistan Nationwide</span>
          </div>
        </div>

        <form onSubmit={handleSubmitOrder} className="grid grid-cols-1 lg:grid-cols-12 gap-10 items-start">
          {/* Left Form: Customer & Delivery Details */}
          <div className="lg:col-span-7 space-y-6">
            {isWholesaleTier ? (
              hasSavedWholesaleInfo && !isEditingWholesaleDetails ? (
                /* SAVED WHOLESALE DETAILS CARD (REPEAT ORDERS) */
                <div className="bg-white rounded-3xl p-6 sm:p-8 border border-neutral-200/80 shadow-xs space-y-4">
                  <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-2xl bg-neutral-950 text-white flex items-center justify-center shadow-xs">
                        <Building2 className="w-4 h-4" />
                      </div>
                      <div>
                        <h2 className="text-base sm:text-lg font-bold text-neutral-950">
                          {isSuperWholesale ? 'Super Wholesale Account Details' : 'Wholesale Account Details'}
                        </h2>
                        <span className="text-[10px] font-bold text-emerald-800 bg-emerald-50 border border-emerald-200 px-2 py-0.5 rounded-full uppercase tracking-wider">
                          Saved Information
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      id="checkout-edit-wholesale-details-btn"
                      onClick={() => setIsEditingWholesaleDetails(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-neutral-200 text-neutral-800 text-xs font-bold hover:bg-neutral-50 transition-colors cursor-pointer"
                    >
                      <Edit className="w-3.5 h-3.5" />
                      <span>Edit Details</span>
                    </button>
                  </div>

                  <div className="p-4 rounded-2xl bg-neutral-50 border border-neutral-200/80 space-y-2 text-xs">
                    <div className="flex items-center justify-between pb-2 border-b border-neutral-200/60">
                      <span className="text-neutral-500 font-semibold">Shop:</span>
                      <span className="font-bold text-neutral-950 text-sm">{customer?.shopName || firstName}</span>
                    </div>
                    <div className="flex items-center justify-between pb-2 border-b border-neutral-200/60">
                      <span className="text-neutral-500 font-semibold">Phone:</span>
                      <span className="font-mono font-bold text-neutral-900">{customer?.phone || phone}</span>
                    </div>
                    <div className="flex items-start justify-between">
                      <span className="text-neutral-500 font-semibold shrink-0 mr-4">Address:</span>
                      <span className="font-medium text-neutral-900 text-right">
                        {streetAddress}{area ? `, ${area}` : ''}, {city}, {province}
                      </span>
                    </div>
                  </div>

                  <p className="text-[11px] text-neutral-400">
                    Your wholesale order will be dispatched to this destination. Click &quot;Edit Details&quot; to update your phone number or shipping destination.
                  </p>
                </div>
              ) : (
                /* FIRST WHOLESALE ORDER or EDITING SAVED DETAILS */
                <div className="bg-white rounded-3xl p-6 sm:p-8 border border-neutral-200/80 shadow-xs space-y-4">
                  <div className="flex items-center justify-between border-b border-neutral-100 pb-3">
                    <div className="flex items-center gap-2.5">
                      <div className="w-9 h-9 rounded-2xl bg-neutral-950 text-white flex items-center justify-center shadow-xs">
                        <Building2 className="w-4 h-4" />
                      </div>
                      <div>
                        <h2 className="text-base sm:text-lg font-bold text-neutral-950">
                          {isSuperWholesale
                            ? (isEditingWholesaleDetails ? 'Edit Super Wholesale Details' : 'Super Wholesale Customer Information')
                            : (isEditingWholesaleDetails ? 'Edit Wholesale Details' : 'Wholesale Customer Information')}
                        </h2>
                        <span className="text-[10px] font-bold text-neutral-700 bg-neutral-100 px-2 py-0.5 rounded-full uppercase tracking-wider">
                          {isSuperWholesale ? 'Super Wholesale Partner' : 'Wholesale Partner'}
                        </span>
                      </div>
                    </div>
                    {isEditingWholesaleDetails && hasSavedWholesaleInfo && (
                      <button
                        type="button"
                        onClick={() => setIsEditingWholesaleDetails(false)}
                        className="text-xs font-bold text-neutral-600 hover:text-neutral-950 transition-colors cursor-pointer underline"
                      >
                        Keep Existing Details
                      </button>
                    )}
                  </div>

                  <div className="space-y-4 text-xs">
                    {/* Shop Name (Locked to Account Identity) */}
                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                        Shop Name <span className="text-rose-500 font-bold">*</span>
                      </label>
                      <input
                        type="text"
                        disabled
                        readOnly
                        value={customer?.shopName || firstName}
                        className="w-full px-4 py-3 bg-neutral-100 border border-neutral-200 rounded-xl text-xs sm:text-sm text-neutral-900 font-bold cursor-not-allowed select-none"
                      />
                      <p className="text-[10px] text-neutral-400 mt-1">
                        Locked to your authenticated wholesale account identity.
                      </p>
                    </div>

                    {/* Phone Number */}
                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                        Phone Number (WhatsApp / Calling) <span className="text-rose-500 font-bold">*</span>
                      </label>
                      <div className="relative">
                        <span className="absolute left-3.5 top-3 text-xs font-bold text-neutral-500">
                          PK (+92)
                        </span>
                        <input
                          type="tel"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="0300 1234567"
                          className="w-full pl-20 pr-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs sm:text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-950 font-mono"
                        />
                      </div>
                    </div>

                    {/* Delivery Address */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-1">
                      <div>
                        <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                          Province / Region *
                        </label>
                        <select
                          value={province}
                          onChange={(e) => setProvince(e.target.value)}
                          className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs sm:text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-950 cursor-pointer"
                        >
                          {PAKISTAN_PROVINCES.map((p) => (
                            <option key={p} value={p}>
                              {p}
                            </option>
                          ))}
                        </select>
                      </div>

                      <div>
                        <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                          City *
                        </label>
                        <input
                          type="text"
                          required
                          value={city}
                          onChange={(e) => setCity(e.target.value)}
                          placeholder="e.g. Lahore, Islamabad"
                          className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs sm:text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-950"
                        />
                      </div>

                      <div className="sm:col-span-2">
                        <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                          Shop Street / Market Address *
                        </label>
                        <textarea
                          required
                          rows={2}
                          value={streetAddress}
                          onChange={(e) => setStreetAddress(e.target.value)}
                          placeholder="Shop No., Market / Plaza name, Area, City"
                          className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs sm:text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-950"
                        />
                      </div>
                    </div>

                    <div className="p-3 bg-neutral-50 rounded-xl border border-neutral-200/70 text-[11px] text-neutral-500">
                      Your phone and address will be saved to your {isSuperWholesale ? 'super wholesale' : 'wholesale'} account automatically for faster repeat orders.
                    </div>
                  </div>
                </div>
              )
            ) : (
              /* 1. Contact Information & 2. Delivery Address for Retail Customers */
              <>
                <div className="bg-white rounded-3xl p-6 sm:p-8 border border-neutral-200/80 shadow-xs space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base sm:text-lg font-bold text-neutral-950">
                      1. Contact Information
                    </h2>
                    <span className="text-[11px] font-semibold text-neutral-400 uppercase tracking-wider">
                      Pakistan (+92)
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                        First Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={firstName}
                        onChange={(e) => setFirstName(e.target.value)}
                        placeholder="Hamza"
                        className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs sm:text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-950"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                        Last Name *
                      </label>
                      <input
                        type="text"
                        required
                        value={lastName}
                        onChange={(e) => setLastName(e.target.value)}
                        placeholder="Khan"
                        className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs sm:text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-950"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                        Phone Number (WhatsApp / Calling) *
                      </label>
                      <div className="relative">
                        <span className="absolute left-3.5 top-3 text-xs font-bold text-neutral-500">
                          PK (+92)
                        </span>
                        <input
                          type="tel"
                          required
                          value={phone}
                          onChange={(e) => setPhone(e.target.value)}
                          placeholder="0300 1234567"
                          className="w-full pl-20 pr-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs sm:text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-950"
                        />
                      </div>
                      <p className="text-[11px] text-neutral-400 mt-1">
                        Courier riders will contact this phone number before delivery.
                      </p>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                        Email Address (optional)
                      </label>
                      <input
                        type="email"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        placeholder="customer@example.com"
                        className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs sm:text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-950"
                      />
                    </div>
                  </div>
                </div>

                <div className="bg-white rounded-3xl p-6 sm:p-8 border border-neutral-200/80 shadow-xs space-y-4">
                  <div className="flex items-center justify-between">
                    <h2 className="text-base sm:text-lg font-bold text-neutral-950">
                      2. Delivery Address
                    </h2>
                    <div className="flex items-center gap-1 text-[11px] font-semibold text-emerald-600">
                      <MapPin className="w-3.5 h-3.5" />
                      <span>Nationwide Pakistan Courier</span>
                    </div>
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                        Province / Region *
                      </label>
                      <select
                        value={province}
                        onChange={(e) => setProvince(e.target.value)}
                        className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs sm:text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-950 cursor-pointer"
                      >
                        {PAKISTAN_PROVINCES.map((p) => (
                          <option key={p} value={p}>
                            {p}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                        City *
                      </label>
                      <input
                        type="text"
                        required
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="e.g. Lahore, Karachi, Islamabad"
                        list="city-suggestions"
                        className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs sm:text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-950"
                      />
                      <datalist id="city-suggestions">
                        {POPULAR_CITIES.map((c) => (
                          <option key={c} value={c} />
                        ))}
                      </datalist>
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                        Area / Locality / Sector *
                      </label>
                      <input
                        type="text"
                        required
                        value={area}
                        onChange={(e) => setArea(e.target.value)}
                        placeholder="e.g. DHA Phase 5, Gulberg III, Clifton Block 2, F-8/2"
                        className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs sm:text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-950"
                      />
                    </div>

                    <div className="sm:col-span-2">
                      <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                        Complete House / Street Address *
                      </label>
                      <textarea
                        required
                        rows={2}
                        value={streetAddress}
                        onChange={(e) => setStreetAddress(e.target.value)}
                        placeholder="House / Flat No., Street No., Building name, Nearest landmark"
                        className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs sm:text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-950"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                        Postal Code
                      </label>
                      <input
                        type="text"
                        value={postalCode}
                        onChange={(e) => setPostalCode(e.target.value)}
                        placeholder="e.g. 54000"
                        className="w-full px-4 py-3 bg-neutral-50 border border-neutral-200 rounded-xl text-xs sm:text-sm text-neutral-900 focus:outline-none focus:ring-2 focus:ring-neutral-950"
                      />
                    </div>

                    <div>
                      <label className="block text-xs font-semibold text-neutral-700 mb-1.5">
                        Country
                      </label>
                      <input
                        type="text"
                        disabled
                        value="Pakistan (Nationwide)"
                        className="w-full px-4 py-3 bg-neutral-100 border border-neutral-200 rounded-xl text-xs sm:text-sm text-neutral-500 font-semibold cursor-not-allowed"
                      />
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* 3. Delivery Method */}
            <div className="bg-white rounded-3xl p-6 sm:p-8 border border-neutral-200/80 shadow-xs space-y-4">
              <h2 className="text-base sm:text-lg font-bold text-neutral-950">
                3. Shipping & Delivery
              </h2>
              <div className="space-y-3">
                <label
                  onClick={() => setDeliveryMethod('standard')}
                  className={`flex items-center justify-between p-4 rounded-2xl border-2 cursor-pointer transition-all ${
                    deliveryMethod === 'standard'
                      ? 'border-neutral-950 bg-neutral-50/50'
                      : 'border-neutral-200 hover:border-neutral-300'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                        deliveryMethod === 'standard'
                          ? 'border-neutral-950'
                          : 'border-neutral-300'
                      }`}
                    >
                      {deliveryMethod === 'standard' && (
                        <div className="w-2 h-2 rounded-full bg-neutral-950" />
                      )}
                    </div>
                    <div>
                      <p className="text-xs sm:text-sm font-bold text-neutral-900">
                        Standard Courier Delivery
                      </p>
                      <p className="text-xs text-neutral-500 mt-0.5">
                        TCS / Leopard / Call Courier (3 to 5 business days)
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-mono font-bold text-neutral-900">
                    {standardFee === 0 ? (
                      <span className="text-emerald-700">FREE</span>
                    ) : (
                      formatPrice(standardFee)
                    )}
                  </span>
                </label>

                <label
                  onClick={() => setDeliveryMethod('express')}
                  className={`flex items-center justify-between p-4 rounded-2xl border-2 cursor-pointer transition-all ${
                    deliveryMethod === 'express'
                      ? 'border-neutral-950 bg-neutral-50/50'
                      : 'border-neutral-200 hover:border-neutral-300'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <div
                      className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                        deliveryMethod === 'express'
                          ? 'border-neutral-950'
                          : 'border-neutral-300'
                      }`}
                    >
                      {deliveryMethod === 'express' && (
                        <div className="w-2 h-2 rounded-full bg-neutral-950" />
                      )}
                    </div>
                    <div>
                      <p className="text-xs sm:text-sm font-bold text-neutral-900">
                        Express Delivery
                      </p>
                    </div>
                  </div>
                  <span className="text-xs font-mono font-bold text-neutral-900">
                    {formatPrice(expressFee)}
                  </span>
                </label>
              </div>
            </div>

            {/* 4. Pakistan Payment Methods (Dynamic & Admin Managed) */}
            <div className="bg-white rounded-3xl p-6 sm:p-8 border border-neutral-200/80 shadow-xs space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-base sm:text-lg font-bold text-neutral-950">
                  {securitySettings.sectionHeading || '4. Choose Payment Method'}
                </h2>
                <span className="text-[11px] font-semibold text-emerald-600 flex items-center gap-1">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  {securitySettings.securitySubheading || '100% Secure Checkout'}
                </span>
              </div>

              {securitySettings.generalInstructions && (
                <div className="text-xs text-neutral-600 bg-neutral-50 p-3 rounded-xl border border-neutral-200/60 leading-relaxed whitespace-pre-line">
                  {securitySettings.generalInstructions}
                </div>
              )}

              {paymentMethods.length === 0 ? (
                methodsLoaded ? (
                  <div role="alert" data-testid="no-payment-methods" className="p-4 rounded-xl bg-amber-50 border border-amber-200 text-amber-900 text-xs text-center leading-relaxed">
                    No payment method is available for your account right now, so the order cannot be placed online.
                    Please contact the shop on WhatsApp or phone to order.
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-neutral-50 text-neutral-500 text-xs text-center">
                    Loading available payment methods...
                  </div>
                )
              ) : (
                <div className="space-y-3">
                  {paymentMethods.length === 1 ? (
                    // Fixed single method option without choice list, identical styling
                    <div className="p-4 rounded-2xl border-2 border-neutral-950 bg-neutral-50/70 shadow-xs flex items-start gap-3.5 relative">
                      <div className="mt-0.5">
                        <div className="w-4 h-4 rounded-full border-2 border-neutral-950 flex items-center justify-center">
                          <div className="w-2 h-2 rounded-full bg-neutral-950" />
                        </div>
                      </div>

                      <div className="flex-1 min-w-0">
                        <div className="flex items-center justify-between gap-1.5 mb-1">
                          <div className="flex items-center gap-2 min-w-0">
                            {renderMethodIcon(paymentMethods[0].id)}
                            <span className="text-xs font-bold text-neutral-950 truncate">{paymentMethods[0].name}</span>
                          </div>
                          {paymentMethods[0].badgeText && (
                            <span className="text-[9px] font-bold tracking-wider px-1.5 py-0.5 rounded bg-neutral-200/80 text-neutral-700 shrink-0 uppercase font-mono">
                              {paymentMethods[0].badgeText}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-neutral-500 leading-snug line-clamp-2">
                          {paymentMethods[0].description}
                        </p>
                      </div>
                    </div>
                  ) : (
                    /* Selectable Radio Cards Grid */
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {paymentMethods.map((m) => {
                        const isSelected = selectedMethodId === m.id;
                        return (
                          <button
                            key={m.id}
                            type="button"
                            onClick={() => {
                              setSelectedMethodId(m.id);
                              setPaymentReference('');
                            }}
                            className={`p-4 text-left rounded-2xl border-2 transition-all cursor-pointer flex items-start gap-3.5 relative ${
                              isSelected
                                ? 'border-neutral-950 bg-neutral-50/70 shadow-xs'
                                : 'border-neutral-200 hover:border-neutral-300 bg-white'
                            }`}
                          >
                            <div className="mt-0.5">
                              <div
                                className={`w-4 h-4 rounded-full border-2 flex items-center justify-center ${
                                  isSelected ? 'border-neutral-950' : 'border-neutral-300'
                                }`}
                              >
                                {isSelected && <div className="w-2 h-2 rounded-full bg-neutral-950" />}
                              </div>
                            </div>

                            <div className="flex-1 min-w-0">
                              <div className="flex items-center justify-between gap-1.5 mb-1">
                                <div className="flex items-center gap-2 min-w-0">
                                  {renderMethodIcon(m.id)}
                                  <span className="text-xs font-bold text-neutral-950 truncate">{m.name}</span>
                                </div>
                                {m.badgeText && (
                                  <span className="text-[9px] font-bold tracking-wider px-1.5 py-0.5 rounded bg-neutral-200/80 text-neutral-700 shrink-0 uppercase font-mono">
                                    {m.badgeText}
                                  </span>
                                )}
                              </div>
                              <p className="text-[11px] text-neutral-500 leading-snug line-clamp-2">
                                {m.description}
                              </p>
                            </div>
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Expandable Payment Information Panel */}
                  <AnimatePresence mode="wait">
                    {selectedMethod && (
                      <motion.div
                        key={selectedMethod.id}
                        initial={{ opacity: 0, y: -6 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -6 }}
                        transition={{ duration: 0.2 }}
                        className="mt-4 p-5 rounded-2xl bg-neutral-50 border border-neutral-200 space-y-4"
                      >
                        <div className="flex items-center justify-between border-b border-neutral-200/70 pb-3">
                          <span className="text-xs font-bold uppercase tracking-wider text-neutral-900">
                            {selectedMethod.detailsHeading || `Payment Details: ${selectedMethod.name}`}
                          </span>
                          <span className="text-[10px] font-semibold text-neutral-500 uppercase tracking-widest font-mono">
                            {selectedMethod.type === 'cod'
                              ? 'Cash Handover'
                              : selectedMethod.type === 'card'
                              ? 'Bank Gateway'
                              : 'Mobile Wallet'}
                          </span>
                        </div>

                        {/* Admin Configured Description & Instructions */}
                        <div className="text-xs text-neutral-700 leading-relaxed whitespace-pre-line bg-white p-4 rounded-xl border border-neutral-200/80">
                          {selectedMethod.description && (
                            <p className="font-semibold text-neutral-900 mb-1">{selectedMethod.description}</p>
                          )}
                          <p className="text-neutral-600">{selectedMethod.instructions}</p>
                        </div>

                        {/* Configured Warning or Unconfigured Card Gateway Notice */}
                        {(selectedMethod.warningMessage || (selectedMethod.id === 'card' && !selectedMethod.isConfigured)) && (
                          <div className="p-4 rounded-xl bg-amber-50 border border-amber-200 flex items-start gap-2.5 text-xs text-amber-900">
                            <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                            <div>
                              <p className="font-bold">
                                {selectedMethod.warningHeading || 'Notice'}
                              </p>
                              <p className="text-amber-800 text-[11px] mt-0.5 leading-relaxed whitespace-pre-line">
                                {selectedMethod.warningMessage ||
                                  'Direct credit/debit card processing is currently undergoing banking PCI-DSS integration with State Bank of Pakistan compliant gateways. To place your order immediately, please select Cash on Delivery, Easypaisa, or JazzCash.'}
                              </p>
                            </div>
                          </div>
                        )}

                        {/* Informational Message if configured */}
                        {selectedMethod.infoMessage && (
                          <div className="p-3.5 rounded-xl bg-blue-50/80 border border-blue-200 flex items-start gap-2.5 text-xs text-blue-900">
                            <Info className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                            <p className="text-[11px] leading-relaxed whitespace-pre-line">
                              {selectedMethod.infoMessage}
                            </p>
                          </div>
                        )}

                        {/* Official Payment Account Label */}
                        {(selectedMethod.merchantName || selectedMethod.merchantIdentifier) && (
                          <div className="p-4 rounded-xl bg-emerald-50/70 border border-emerald-200/90 space-y-3">
                            <div className="flex items-center justify-between">
                              <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-emerald-800">
                                <ShieldCheck className="w-3.5 h-3.5 text-emerald-700" />
                                {selectedMethod.accountSectionHeading || 'Official Payment Account'}
                              </span>
                              <span className="text-[10px] text-emerald-700 font-semibold bg-emerald-100/80 px-2 py-0.5 rounded-full">
                                Verified Store Account
                              </span>
                            </div>

                            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 text-xs font-mono">
                              {selectedMethod.merchantName && (
                                <div className="bg-white p-3 rounded-lg border border-emerald-200/60">
                                  <span className="text-[10px] font-sans uppercase font-bold text-neutral-500 block mb-0.5">
                                    {selectedMethod.accountNameLabel || 'Account / Business Name'}
                                  </span>
                                  <span className="font-bold text-neutral-900 text-xs">
                                    {selectedMethod.merchantName}
                                  </span>
                                </div>
                              )}

                              {selectedMethod.merchantIdentifier && (
                                <div className="bg-white p-3 rounded-lg border border-emerald-200/60 flex items-center justify-between">
                                  <div>
                                    <span className="text-[10px] font-sans uppercase font-bold text-neutral-500 block mb-0.5">
                                      {selectedMethod.accountNumberLabel || 'Official Payment Number / ID'}
                                    </span>
                                    <span className="font-bold text-neutral-900 text-xs">
                                      {selectedMethod.merchantIdentifier}
                                    </span>
                                  </div>
                                  <button
                                    type="button"
                                    onClick={() => handleCopy(selectedMethod.merchantIdentifier!, 'acc')}
                                    className="p-1.5 hover:bg-neutral-100 rounded-md text-neutral-500 hover:text-neutral-900 transition-colors cursor-pointer"
                                    title="Copy Account Number"
                                  >
                                    {copiedText === 'acc' ? (
                                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                                    ) : (
                                      <Copy className="w-3.5 h-3.5" />
                                    )}
                                  </button>
                                </div>
                              )}
                            </div>

                            {selectedMethod.accountHelpText && (
                              <p className="text-[11px] text-emerald-900/80 font-sans whitespace-pre-line">
                                {selectedMethod.accountHelpText}
                              </p>
                            )}
                          </div>
                        )}

                        {/* Online payment proof: screenshot and/or Transaction ID (at least one) */}
                        {selectedMethod.type !== 'cod' && (
                          <div className="space-y-3" data-testid="payment-evidence">
                            <p className="text-xs font-semibold text-neutral-800">{PAYMENT_EVIDENCE_HINT} *</p>
                            <div className="space-y-1.5">
                              <label className="block text-xs font-semibold text-neutral-800" htmlFor="payment-proof-file">
                                Payment screenshot
                              </label>
                              <input
                                id="payment-proof-file"
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                disabled={proofUploading}
                                onChange={(e) => handleProofFile(e.target.files?.[0])}
                                className="block w-full text-xs text-neutral-700 file:mr-3 file:px-3 file:py-2 file:rounded-lg file:border-0 file:bg-neutral-900 file:text-white file:text-xs file:font-semibold"
                              />
                              <p className="text-[11px] text-neutral-500">JPG, PNG or WEBP, max 5 MB.</p>
                              {proofUploading && <p className="text-[11px] text-neutral-600">Uploading…</p>}
                              {paymentProofId && !proofUploading && (
                                <p className="text-[11px] text-emerald-700 font-medium">
                                  Screenshot uploaded{proofFileName ? `: ${proofFileName}` : ''}
                                  <button
                                    type="button"
                                    onClick={() => { setPaymentProofId(null); setProofFileName(''); }}
                                    className="ml-2 underline text-neutral-600"
                                  >
                                    Remove
                                  </button>
                                </p>
                              )}
                              {proofError && <p className="text-[11px] text-red-600 font-medium">{proofError}</p>}
                            </div>
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between">
                                <label className="block text-xs font-semibold text-neutral-800" htmlFor="payment-tid">
                                  {selectedMethod.referenceLabel || 'Transaction ID (TID)'}
                                </label>
                                <span className="text-[10px] font-mono text-neutral-500">
                                  {selectedMethod.referenceFormat || 'From your payment SMS'}
                                </span>
                              </div>
                              <input
                                id="payment-tid"
                                type="text"
                                value={paymentReference}
                                onChange={(e) => setPaymentReference(e.target.value)}
                                placeholder={selectedMethod.referencePlaceholder || 'e.g. 109823019'}
                                className="w-full px-4 py-3 bg-white border border-neutral-300 rounded-xl text-xs sm:text-sm font-mono text-neutral-900 placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-950 focus:border-neutral-950"
                              />
                              {selectedMethod.referenceHelpText && (
                                <p className="text-[11px] text-neutral-500 whitespace-pre-line">{selectedMethod.referenceHelpText}</p>
                              )}
                            </div>
                          </div>
                        )}

                        {/* Anti-Scam / Anti-Fraud Notice */}
                        {securitySettings.securityNotice && (
                          <div className="p-3.5 rounded-xl bg-neutral-100 border border-neutral-200/80 flex items-start gap-2.5 text-[11px] text-neutral-600 leading-relaxed">
                            <Lock className="w-3.5 h-3.5 text-neutral-700 shrink-0 mt-0.5" />
                            <p className="whitespace-pre-line">{securitySettings.securityNotice}</p>
                          </div>
                        )}

                        {/* Custom Informational Blocks */}
                        {Array.isArray(securitySettings.customInfoBlocks) &&
                          securitySettings.customInfoBlocks.filter((b) => b.enabled).length > 0 && (
                            <div className="space-y-2 pt-1 border-t border-neutral-200/70">
                              {securitySettings.customInfoBlocks
                                .filter((b) => b.enabled)
                                .sort((a, b) => (a.displayOrder || 0) - (b.displayOrder || 0))
                                .map((block) => {
                                  const isWarn = block.type === 'warning';
                                  const isSec = block.type === 'security';
                                  return (
                                    <div
                                      key={block.id}
                                      className={`p-3 rounded-xl border flex items-start gap-2.5 text-xs ${
                                        isWarn
                                          ? 'bg-amber-50/70 border-amber-200 text-amber-950'
                                          : isSec
                                          ? 'bg-blue-50/70 border-blue-200 text-blue-950'
                                          : 'bg-emerald-50/60 border-emerald-200/80 text-emerald-950'
                                      }`}
                                    >
                                      {isWarn ? (
                                        <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                                      ) : isSec ? (
                                        <ShieldCheck className="w-4 h-4 text-blue-600 shrink-0 mt-0.5" />
                                      ) : (
                                        <Info className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
                                      )}
                                      <div>
                                        <p className="font-bold text-xs">{block.title}</p>
                                        <p className="text-[11px] mt-0.5 leading-relaxed opacity-90 whitespace-pre-line">
                                          {block.content}
                                        </p>
                                      </div>
                                    </div>
                                  );
                                })}
                            </div>
                          )}
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              )}
            </div>
          </div>

          {/* Right Summary Card */}
          <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-6">
            <div className="bg-white rounded-3xl p-6 sm:p-8 border border-neutral-200/80 shadow-xs space-y-6">
              <div className="flex items-center justify-between pb-4 border-b border-neutral-100">
                <h3 className="text-base font-bold text-neutral-950">Order Summary</h3>
                <span className="text-xs font-semibold text-neutral-500 font-mono">
                  {checkoutItems.length} item{checkoutItems.length !== 1 ? 's' : ''}
                </span>
              </div>

              {/* Cart items preview */}
              <div className="max-h-72 overflow-y-auto space-y-3.5 pr-1 divide-y divide-neutral-100">
                {checkoutItems.map((ci) => {
                  const isDeal = ci.itemType === 'DEAL';
                  let effectivePrice: number;

                  if (isDeal) {
                    effectivePrice = Number(ci.dealPrice ?? ci.selectedPrice ?? ci.product?.price ?? 0);
                  } else {
                    const modelObj =
                      ci.selectedModel && ci.product?.models
                        ? ci.product.models.find(
                            (m) =>
                              m.name.toLowerCase() === ci.selectedModel?.toLowerCase() ||
                              m.id === ci.selectedModel
                          )
                        : null;
                    effectivePrice = modelObj
                      ? getModelEffectivePrice(ci.product, modelObj, customerTier)
                      : (ci.selectedPrice ?? getProductEffectivePrice(ci.product, customerTier));
                  }

                  const lineTotal = effectivePrice * ci.quantity;
                  const validImage = ci.selectedImage || getValidImageSrc(ci.product?.images);
                  const itemName = isDeal ? (ci.dealName || ci.product?.name) : ci.product?.name;

                  return (
                    <div key={ci.id} className="pt-3.5 first:pt-0 flex items-center justify-between gap-3">
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="relative w-12 h-14 rounded-xl overflow-hidden bg-neutral-100 shrink-0 border border-neutral-200/60 flex items-center justify-center">
                          {validImage ? (
                            <img
                              src={validImage}
                              alt={itemName || 'Product'}
                              className="w-full h-full object-cover"
                            />
                          ) : (
                            <Package className="w-5 h-5 stroke-1 text-neutral-400" />
                          )}
                        </div>
                        <div className="min-w-0">
                          {isDeal && (
                            <span className="inline-block px-1.5 py-0.2 rounded text-[9px] font-bold bg-amber-400 text-neutral-950 uppercase tracking-wider mb-0.5">
                              Bundle Deal
                            </span>
                          )}
                          <p className="text-xs font-bold text-neutral-900 truncate">
                            {itemName}
                          </p>
                          <p className="text-[10px] text-neutral-400">
                            Qty: {ci.quantity}
                            {ci.selectedModel ? ` • ${ci.selectedModel}` : ''}
                            {ci.selectedColor ? ` • ${ci.selectedColor}` : ''}
                            {ci.selectedSize ? ` • ${ci.selectedSize}` : ''}
                          </p>
                        </div>
                      </div>
                      <div className="text-right shrink-0">
                        <span className="text-xs font-mono font-bold text-neutral-950">
                          {formatPrice(lineTotal)}
                        </span>
                        <p className="text-[10px] text-neutral-400 font-mono">
                          {formatPrice(effectivePrice)} ea
                        </p>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* PROMO CODE SECTION */}
              <div className="pt-4 border-t border-neutral-100 space-y-2">
                <span className="text-[11px] font-bold text-neutral-500 uppercase tracking-wider block">
                  PROMO CODE
                </span>
                {!appliedPromo ? (
                  <div className="space-y-1.5">
                    <div className="flex gap-2">
                      <div className="relative flex-1">
                        <Tag className="w-3.5 h-3.5 text-neutral-400 absolute left-3 top-1/2 -translate-y-1/2" />
                        <input
                          type="text"
                          value={promoInput}
                          onChange={(e) => {
                            setPromoInput(e.target.value.toUpperCase());
                            setPromoFeedback(null);
                          }}
                          placeholder="Enter promo code"
                          className="w-full pl-9 pr-3 py-2 text-xs uppercase font-mono font-semibold rounded-xl bg-neutral-50 border border-neutral-200 text-neutral-900 placeholder:normal-case placeholder:font-sans placeholder:text-neutral-400 focus:outline-none focus:ring-2 focus:ring-neutral-950"
                        />
                      </div>
                      <button
                        type="button"
                        onClick={handleCheckoutApplyPromo}
                        disabled={isCheckingPromo || !promoInput.trim()}
                        className="px-4 py-2 bg-neutral-950 text-white rounded-xl text-xs font-bold hover:bg-neutral-800 disabled:opacity-50 transition-colors cursor-pointer shrink-0"
                      >
                        {isCheckingPromo ? 'Validating...' : 'APPLY'}
                      </button>
                    </div>
                    {promoFeedback && (
                      <p
                        className={`text-[11px] pl-1 font-medium ${
                          promoFeedback.isError ? 'text-rose-600' : 'text-emerald-600'
                        }`}
                      >
                        {promoFeedback.text}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="p-3 bg-emerald-50 rounded-2xl border border-emerald-200 flex items-center justify-between text-xs">
                    <div>
                      <div className="flex items-center gap-1.5">
                        <span className="font-extrabold uppercase font-mono text-emerald-950">
                          Promo Applied: {appliedPromo.code}
                        </span>
                        <span className="text-[10px] font-bold text-emerald-700 bg-emerald-100 px-1.5 py-0.5 rounded">
                          {appliedPromo.discountType === 'percentage'
                            ? `${appliedPromo.discountValue}% OFF`
                            : 'Fixed'}
                        </span>
                      </div>
                      <div className="text-[11px] font-bold text-emerald-800 mt-0.5">
                        Discount: -Rs. {billedDiscount.toLocaleString('en-PK')}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        removePromoCode();
                        setPromoFeedback({ text: 'Promo code removed.', isError: false });
                      }}
                      className="px-2.5 py-1 text-[11px] font-bold text-rose-600 hover:bg-rose-50 border border-rose-200 rounded-lg transition-colors cursor-pointer"
                    >
                      REMOVE CODE
                    </button>
                  </div>
                )}
              </div>

              {/* Totals */}
              <div className="space-y-2.5 text-xs text-neutral-600 pt-4 border-t border-neutral-100">
                <div className="flex justify-between">
                  <span>Subtotal</span>
                  <span className="font-mono text-neutral-950 font-semibold">{formatPrice(billedSubtotal)}</span>
                </div>
                {billedDiscount > 0 && (
                  <div className="flex justify-between text-emerald-600 font-semibold">
                    <span>Discount {appliedPromo ? `(${appliedPromo.code})` : ''}</span>
                    <span className="font-mono">-{formatPrice(billedDiscount)}</span>
                  </div>
                )}
                <div className="flex justify-between">
                  <span>Delivery ({deliveryMethod === 'express' ? 'Express' : 'Standard'})</span>
                  <span className="font-mono text-neutral-950 font-semibold">
                    {billedShipping === 0 ? <span className="text-emerald-700 uppercase text-[11px]">Free</span> : formatPrice(billedShipping)}
                  </span>
                </div>
                {billedTax > 0 && (
                  <div className="flex justify-between">
                    <span>Tax</span>
                    <span className="font-mono text-neutral-950 font-semibold">{formatPrice(billedTax)}</span>
                  </div>
                )}
                {quote?.promoError && appliedPromo && (
                  <p className="text-[11px] font-semibold text-rose-600">
                    {quote.promoError} The discount will not be applied.
                  </p>
                )}
                <div className="pt-3 border-t border-neutral-200 flex justify-between text-base font-extrabold text-neutral-950">
                  <span>Total (PKR)</span>
                  <span className="font-mono text-lg">{formatPrice(billedTotal)}</span>
                </div>
              </div>

              {/* Error Message if any */}
              {orderError && (
                <div className="p-3.5 bg-rose-50 rounded-2xl border border-rose-200 text-rose-700 text-xs font-semibold flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 text-rose-600 shrink-0" />
                  <span>{orderError}</span>
                </div>
              )}

              <button
                type="submit"
                id="checkout-confirm-place-order-btn"
                disabled={isProcessing || proofUploading || checkoutItems.length === 0 || (methodsLoaded && paymentMethods.length === 0)}
                className="w-full py-4 px-6 rounded-full bg-neutral-950 text-white font-bold text-xs tracking-wider uppercase hover:bg-neutral-800 transition-all flex items-center justify-center gap-2 shadow-sm cursor-pointer disabled:opacity-50"
              >
                {isProcessing
                  ? 'Confirming...'
                  : isWholesale
                  ? `Confirm & Place Order • ${formatPrice(billedTotal)}`
                  : `Confirm Order • ${formatPrice(billedTotal)}`}
              </button>

              <div className="p-3.5 bg-neutral-50 rounded-2xl border border-neutral-100 flex items-center gap-2.5 text-[11px] text-neutral-500">
                <Truck className="w-4 h-4 text-neutral-700 shrink-0" />
                <span>Orders placed across Pakistan are dispatched same-day or next working morning.</span>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
