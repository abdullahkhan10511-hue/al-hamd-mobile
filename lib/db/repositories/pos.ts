import 'server-only';
import { Order, OrderItem } from '@/types/admin';
import { Product } from '@/types';
import { getProductByIdFromDb } from '@/lib/db/repositories/products';
import { createOrderInDb } from '@/lib/db/repositories/orders';
import { isDbConfigured, query } from '../mysql';
import { getPakistanDayRangeUtc } from '@/lib/time/pakistanTime';
import { RowDataPacket } from 'mysql2/promise';

export interface PosCartItem {
  productId: string;
  quantity: number;
  selectedVariant?: string;
  selectedModel?: string;
  selectedColor?: string;
  itemDiscount?: number;
}

export interface CreatePosSaleParams {
  items: PosCartItem[];
  catalogSnapshot?: Product[];
  customer?: {
    id?: string;
    firstName: string;
    lastName?: string;
    email?: string;
    phone?: string;
  };
  discountType?: 'percentage' | 'fixed';
  discountValue?: number;
  discountReason?: string;
  promoCode?: string;
  paymentMethod: 'Cash' | 'Card' | 'Easypaisa' | 'JazzCash' | string;
  amountPaid: number;
  paymentReference?: string;
  cashierId?: string;
  cashierName: string;
  cashierEmail: string;
  notes?: string;
}

export interface PosSaleResult {
  success: boolean;
  order?: Order;
  error?: string;
}

export async function createPosSaleInDb(params: CreatePosSaleParams): Promise<PosSaleResult> {
  if (!params.items || params.items.length === 0) {
    return { success: false, error: 'Cannot complete sale: Cart is empty.' };
  }

  const validatedItems: OrderItem[] = [];
  let calculatedSubtotal = 0;

  for (const cartItem of params.items) {
    if (!cartItem.quantity || cartItem.quantity <= 0) {
      return { success: false, error: 'Invalid quantity: All items must have at least 1 unit.' };
    }

    const product = await getProductByIdFromDb(cartItem.productId);
    if (!product || product.status === 'inactive' || product.status === 'archived') {
      return {
        success: false,
        error: `Product with ID "${cartItem.productId}" was not found or is no longer available.`,
      };
    }

    const round2 = (n: number) => Math.round(n * 100) / 100;
    const prodSalePrice = Number((product as any).salePrice || 0);
    let unitPrice =
      prodSalePrice > 0 && prodSalePrice < product.price
        ? prodSalePrice
        : product.price;
    let selectedModelSku = product.sku || `SKU-${product.id}`;
    // RULE: POS sales check SHOP STOCK (not warehouse stock)
    let itemAvailableStock = product.shopStock ?? 0;

    if (cartItem.selectedModel && Array.isArray(product.models)) {
      const modelObj = product.models.find(
        (m) =>
          m.name.toLowerCase() === cartItem.selectedModel?.toLowerCase() ||
          m.id === cartItem.selectedModel
      );
      if (modelObj) {
        if (modelObj.price > 0) {
          unitPrice = modelObj.price;
        }
        if (modelObj.sku) selectedModelSku = modelObj.sku;
        // For models, use model-level shop_stock if available, fallback to 0
        itemAvailableStock = (modelObj as any).shopStock ?? 0;
      }
    }
    unitPrice = round2(unitPrice);


    if (unitPrice <= 0) {
      return {
        success: false,
        error: `Item "${product.name}" has no valid price configured (Price on request) and cannot be sold.`,
      };
    }

    if (itemAvailableStock < cartItem.quantity) {
      return {
        success: false,
        error: `Insufficient stock for "${product.name}${cartItem.selectedModel ? ` (${cartItem.selectedModel})` : ''}". Available: ${itemAvailableStock}, requested: ${cartItem.quantity}.`,
      };
    }

    const rawLineTotal = unitPrice * cartItem.quantity;
    const itemDiscount = Math.min(rawLineTotal, Math.max(0, cartItem.itemDiscount || 0));
    const lineTotal = Math.max(0, rawLineTotal - itemDiscount);

    calculatedSubtotal += lineTotal;

    const firstImage = product.images?.[0] || 'https://images.unsplash.com/photo-1583863788434-e58a36330cf0?q=80&w=300&auto=format&fit=crop';

    validatedItems.push({
      productId: product.id,
      productName: product.name,
      slug: product.slug,
      sku: selectedModelSku,
      price: unitPrice,
      originalPrice: unitPrice,
      quantity: cartItem.quantity,
      selectedModel: cartItem.selectedModel,
      selectedColor: cartItem.selectedColor,
      image: firstImage,
      total: lineTotal,
    });
  }

  const round2 = (n: number) => Math.round(n * 100) / 100;
  calculatedSubtotal = round2(calculatedSubtotal);

  // Calculate order-level discount (manual POS discount or promoCode)
  let overallDiscount = 0;
  let promoDetails: Order['promoDetails'] | undefined;
  let promoDiscountAmount = 0;

  if (params.discountValue && params.discountValue > 0) {
    if (params.discountType === 'percentage') {
      const pct = Math.min(100, Math.max(0, params.discountValue));
      overallDiscount = round2((calculatedSubtotal * pct) / 100);
    } else {
      overallDiscount = round2(Math.min(calculatedSubtotal, Math.max(0, params.discountValue)));
    }
  } else if (params.promoCode) {
    const { getPromoCodeByCodeFromDb } = await import('@/lib/db/repositories/promotions');
    const promo = await getPromoCodeByCodeFromDb(params.promoCode);
    if (!promo || !promo.isActive || !promo.posAllowed) {
      return { success: false, error: `Promo code "${params.promoCode}" is invalid or not allowed on POS.` };
    }
    const now = Date.now();
    if (promo.startDate && new Date(promo.startDate).getTime() > now) {
      return { success: false, error: `Promo code "${promo.code}" is not active yet.` };
    }
    if (promo.expiryDate && new Date(promo.expiryDate).getTime() < now) {
      return { success: false, error: `Promo code "${promo.code}" has expired.` };
    }
    if (promo.minimumOrderAmount && calculatedSubtotal < promo.minimumOrderAmount) {
      return { success: false, error: `Minimum order of Rs. ${promo.minimumOrderAmount} required for promo "${promo.code}".` };
    }
    if (promo.usageLimit !== null && promo.usageLimit !== undefined && promo.usedCount >= promo.usageLimit) {
      return { success: false, error: `Promo code "${promo.code}" has reached its usage limit.` };
    }
    if (promo.discountType === 'percentage') {
      promoDiscountAmount = round2((calculatedSubtotal * Number(promo.discountValue)) / 100);
    } else {
      promoDiscountAmount = round2(Number(promo.discountValue) || 0);
    }
    if (promo.maximumDiscount && promoDiscountAmount > Number(promo.maximumDiscount)) {
      promoDiscountAmount = round2(Number(promo.maximumDiscount));
    }
    promoDiscountAmount = Math.min(calculatedSubtotal, Math.max(0, promoDiscountAmount));
    overallDiscount = promoDiscountAmount;
    promoDetails = {
      code: promo.code,
      discountType: promo.discountType,
      discountValue: promo.discountValue,
      discountAmount: promoDiscountAmount,
    };
  }

  overallDiscount = round2(Math.min(calculatedSubtotal, Math.max(0, overallDiscount)));
  const grandTotal = round2(Math.max(0, calculatedSubtotal - overallDiscount));
  const amountPaid = round2(params.amountPaid || grandTotal);
  const changeGiven = round2(Math.max(0, amountPaid - grandTotal));

  try {
    const order = await createOrderInDb({
      orderType: 'walk_in',
      customerType: 'RETAIL',
      orderSource: 'POS',
      customer: {
        id: params.customer?.id,
        firstName: params.customer?.firstName || 'Walk-in Customer',
        lastName: params.customer?.lastName || '',
        email: params.customer?.email,
        phone: params.customer?.phone || '+92 300 0000000',
      },
      shippingAddress: {
        street: 'Store Counter Checkout',
        city: 'Mandi Bahauddin',
        postalCode: '50400',
        country: 'Pakistan',
      },
      items: validatedItems,
      subtotal: calculatedSubtotal,
      discount: overallDiscount,
      shipping: 0,
      tax: 0,
      total: grandTotal,
      currency: 'PKR',
      deliveryMethod: 'counter' as any,
      paymentMethod: params.paymentMethod || 'Cash',
      paymentStatus: 'Paid',
      paymentReference: params.paymentReference,
      status: 'Delivered',
      cashierId: params.cashierId,
      cashierName: params.cashierName,
      cashierEmail: params.cashierEmail,
      amountPaid,
      changeGiven,
      posDiscountType: params.discountType,
      posDiscountValue: params.discountValue,
      posDiscountReason: params.discountReason,
      promoCode: promoDetails?.code,
      promoDiscountType: promoDetails?.discountType,
      promoDiscountValue: promoDetails?.discountValue,
      promoDiscountAmount: promoDetails ? promoDiscountAmount : undefined,
      promoDetails,
      notes: params.notes,
    });

    return { success: true, order };
  } catch (err: any) {
    return { success: false, error: err?.message || 'Failed to process POS sale.' };
  }
}

export async function getPosDailySummaryFromDb(cashierEmail?: string): Promise<{
  totalSales: number;
  totalOrders: number;
  cashTotal: number;
  cardTotal: number;
  walletTotal: number;
  voidedCount: number;
  averageBasket: number;
}> {
  if (!isDbConfigured()) {
    return {
      totalSales: 0,
      totalOrders: 0,
      cashTotal: 0,
      cardTotal: 0,
      walletTotal: 0,
      voidedCount: 0,
      averageBasket: 0,
    };
  }

  // "Today" = current Pakistan calendar day, converted to a UTC window (created_at is stored in UTC)
  const { startUtc, endUtc } = getPakistanDayRangeUtc(new Date());
  let sql = "SELECT * FROM orders WHERE order_source = 'POS' AND created_at >= ? AND created_at < ?";
  const params: any[] = [startUtc, endUtc];

  if (cashierEmail) {
    sql += ' AND cashier_email = ?';
    params.push(cashierEmail);
  }

  const rows = await query<RowDataPacket[]>(sql, params);

  let totalSales = 0;
  let totalOrders = 0;
  let cashTotal = 0;
  let cardTotal = 0;
  let walletTotal = 0;
  let voidedCount = 0;

  for (const o of rows) {
    if (o.status === 'Cancelled' || o.voided_at) {
      voidedCount++;
      continue;
    }

    const t = Number(o.total) || 0;
    totalSales += t;
    totalOrders++;

    const pm = (o.payment_method || '').toLowerCase();
    if (pm.includes('cash')) {
      cashTotal += t;
    } else if (pm.includes('card')) {
      cardTotal += t;
    } else {
      walletTotal += t;
    }
  }

  const averageBasket = totalOrders > 0 ? Math.round(totalSales / totalOrders) : 0;

  return {
    totalSales,
    totalOrders,
    cashTotal,
    cardTotal,
    walletTotal,
    voidedCount,
    averageBasket,
  };
}
