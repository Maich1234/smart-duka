import api from './api';
import type { CreditAccount } from './customers';
import { CREDIT_METHOD_KEY } from '@/constants/paymentMethods';

export interface SaleItem {
  productId: string;
  productName: string;
  quantity: number;
  unitPrice: number;
  subtotal: number;
  discountAmount?: number;
  appliedPromotionLabel?: string;
  /** Employee commission earned on this line, snapshotted at sale time. */
  commissionAmount?: number;
  variantId?: string;
  variantName?: string;
  unitOfMeasure?: string;
  productType?: string;
}

export interface Sale {
  _id: string;
  invoiceNumber: string;
  items: SaleItem[];
  totalAmount: number;
  paymentMethod: string;
  /** Button label snapshotted at sale time — survives renaming or removing the method. */
  paymentMethodLabel?: string;
  staff: {
    _id: string;
    name: string;
    email: string;
  };
  createdAt: string;
  updatedAt: string;
  /** Only present on createSale responses — used to build the receipt QR code */
  receiptToken?: string;
  /** The customer this sale was made to, when one was attached. */
  customer?: string;
  /** Their name at the time of sale — snapshotted, so a rename never rewrites a receipt. */
  customerName?: string;
  /** Present only on a credit sale's createSale response: when it falls due and
   * where the customer now stands. Server-computed. */
  credit?: {
    transactionId: string;
    dueAt: string;
    account: CreditAccount;
  };
  // M-Pesa fields (populated for mpesa payment method)
  mpesaTransactionId?: string;
  mpesaReceiptNumber?: string;
  mpesaVerificationStatus?: 'verified' | 'unverified';
  /** 'voided'/'refunded' sales stay in history but are excluded from all revenue stats */
  status?: 'completed' | 'voided' | 'refund_pending' | 'refunded';
  voidedAt?: string;
  voidReason?: string;
  /** Refund lifecycle — set once a refund has been requested for this sale */
  refund?: {
    amount?: number;
    method?: 'cash' | 'mpesa';
    reason?: string;
    requestedAt?: string;
    completedAt?: string;
    /** Why the last M-Pesa reversal attempt failed (sale returns to 'completed') */
    failureReason?: string;
  };
}

export interface CommissionBreakdownEntry {
  productId: string;
  variantId?: string;
  productName: string;
  variantName?: string;
  commission: number;
  unitsSold: number;
}

export interface CommissionSummary {
  totalCommission: number;
  totalRevenue: number;
  salesCount: number;
  byProduct: CommissionBreakdownEntry[];
  /**
   * Whether this person is on commission at all. Lets the UI distinguish
   * "not set up to earn commission" from "earned nothing yet" — a bare zero
   * for the former reads as a broken feature rather than a setting.
   */
  eligible?: boolean;
}

export interface CommissionSummaryResponse {
  success: boolean;
  data: CommissionSummary;
  message?: string;
}

export interface CreateSaleData {
  items: {
    productId: string;
    quantity: number;
    /** Override for 'variable'/'service' (price-override-enabled) products */
    unitPrice?: number;
    /** Required for 'configurable' products */
    variantId?: string;
  }[];
  /** A key from the shop's own payment methods — 'cash', 'mpesa', 'airtel_money', … */
  paymentMethod: string;
  /** Normal M-Pesa flow: links the confirmed STK Push transaction */
  mpesaTransactionId?: string;
  /** Offline fallback: M-Pesa receipt code entered manually from customer's SMS */
  mpesaReceiptNumber?: string;
  /**
   * Who the sale is for. Required when paymentMethod is 'credit' and the shop
   * has credit switched on — a debt needs a debtor — and optional on any other
   * sale so a shop can attach a regular to a cash purchase.
   *
   * Note what is deliberately absent: no credit limit, balance, available
   * credit or due date. The server computes all four at commit; the client only
   * ever displays them.
   */
  customerId?: string;
}

export interface SalesStats {
  totalSales: number;
  cashTotal: number;
  mpesaTotal: number;
  cardTotal: number;
  cashCount: number;
  mpesaCount: number;
  cardCount: number;
  transactionCount: number;
  avgSale: number;
  percentageChange: number;
  /** Every method the shop actually took money on. The cash/mpesa/card totals
   * above predate shop-defined methods and only cover those three. */
  byMethod?: { method: string; label: string; total: number; count: number }[];
}

export interface SalesStatsResponse {
  success: boolean;
  data: SalesStats;
}

export interface SalesResponse {
  success: boolean;
  data: Sale[];
  pagination: {
    page: number;
    limit: number;
    total: number;
    pages: number;
  };
}

export interface SaleResponse {
  success: boolean;
  data: Sale;
  message?: string;
}

/**
 * Create a new sale (record customer purchase)
 * Staff requires 'record_sale' permission
 */
/**
 * Records a sale.
 *
 * `realtimeOnly` is set for a credit sale and only for a credit sale. The
 * offline outbox exists so a duka can keep selling through a dead network, and
 * that stays true for cash, M-Pesa and every other button. Credit is the one
 * case the device cannot decide: the customer's balance and limit live on the
 * server, two tills can be selling to the same person, and a queued credit sale
 * replayed hours later could put someone thousands past a limit that was
 * checked against a stale balance. Better to say "this one needs a connection"
 * than to promise a debt the shop may not be able to collect.
 */
export const createSale = async (data: CreateSaleData, idempotencyKey?: string): Promise<SaleResponse> => {
  const response = await api.post('/sales', data, {
    realtimeOnly: data.paymentMethod === CREDIT_METHOD_KEY,
    _idempotencyKey: idempotencyKey,
  });
  return response.data;
};

/**
 * Get all sales with filters
 * Owner sees all; staff sees only their own unless granted 'view_all_sales' permission
 * @param params - startDate, endDate, staffId, status, paymentMethod, page, limit
 */
export const getSales = async (params?: {
  startDate?: string;
  endDate?: string;
  staffId?: string;
  status?: 'completed' | 'voided' | 'refund_pending' | 'refunded';
  paymentMethod?: string;
  /** Server-side search across invoice number and cashier name */
  search?: string;
  page?: number;
  limit?: number;
}): Promise<SalesResponse> => {
  const response = await api.get('/sales', { params });
  return response.data;
};

/**
 * Void a mis-recorded sale: restores the stock it deducted and removes it
 * from all revenue stats (it stays in history with a voided badge).
 * Owner, or staff with the 'void_sale' permission.
 */
export const voidSale = async (id: string, reason?: string): Promise<SaleResponse> => {
  const response = await api.post(`/sales/${id}/void`, reason ? { reason } : {});
  return response.data;
};

/**
 * Refund a sale: returns the customer's money and restores stock.
 * M-Pesa sales are reversed through Safaricom (async — the sale sits in
 * 'refund_pending' until the reversal completes); pass method 'cash' to hand
 * the money back over the counter instead. Owner, or staff with
 * 'refund_own_sales' (own sales) / 'refund_all_sales' (any sale).
 */
export const refundSale = async (
  id: string,
  opts?: { reason?: string; method?: 'cash' }
): Promise<SaleResponse> => {
  const response = await api.post(`/sales/${id}/refund`, {
    ...(opts?.reason ? { reason: opts.reason } : {}),
    ...(opts?.method ? { method: opts.method } : {}),
  });
  return response.data;
};

/**
 * Get aggregated sales stats, optionally scoped to a date range.
 * When no dates are passed the backend returns the current-month totals.
 */
export const getSalesStats = async (params?: {
  startDate?: string;
  endDate?: string;
}): Promise<SalesStatsResponse> => {
  const response = await api.get('/sales/stats', { params });
  return response.data;
};

/**
 * Get current staff member's own sales history
 */
export const getMySales = async (params?: {
  page?: number;
  limit?: number;
}): Promise<SalesResponse> => {
  const response = await api.get('/sales/me', { params });
  return response.data;
};

/**
 * Get the current user's own commission summary for an optional date range.
 * For staff, resolves to a 403 if the shop owner hasn't enabled commission
 * visibility (`Shop.showStaffCommission`) — callers should show an empty
 * state rather than a generic error toast for that case.
 */
export const getMyCommission = async (params?: {
  startDate?: string;
  endDate?: string;
}): Promise<CommissionSummaryResponse> => {
  const response = await api.get('/sales/commissions/me', { params });
  return response.data;
};