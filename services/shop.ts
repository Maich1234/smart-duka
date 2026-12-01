import api from './api';
import { prepareShopLogo } from '@/utils/prepareShopLogo';
import { cacheReceiptBranding, cacheUploadedReceiptLogo } from '@/utils/receiptBranding';
import { useAuthStore } from '@/store/authStore';
import type { ShopPaymentMethod } from '@/constants/paymentMethods';
import type { CreditSettings } from './credit';

export interface Shop {
  _id: string;
  name: string;
  address: string;
  phone: string;
  email: string;
  taxRate: number;
  country: string;
  currency: string;
  isActive: boolean;
  receiptThankYouNote?: string;
  logoUrl?: string;
  motto?: string;
  /** Owner feature flag: staff must clock in before selling. */
  shiftManagementEnabled?: boolean;
  /** Owner feature flag: staff can preview commission while selling and view their own earnings. */
  showStaffCommission?: boolean;
  /** Owner feature flag: the whole Purchasing module is hidden from navigation until this is on. */
  purchasingEnabled?: boolean;
  /** Shop-wide default for spreading additional purchase costs (transport,
   * packaging, ...) across a purchase's products when updating their average
   * cost. Snapshotted per-purchase, so changing this later never rewrites
   * history. 'none' = costs are tracked for reporting but never blended in. */
  purchaseCostAllocationMethod?: 'quantity' | 'value' | 'none';
  /** Owner feature flag: Gemini-powered features (Daily Insight, Business
   * Consultant chat) are available. Independent of subscription tier — a
   * subscriber can still opt out of AI processing for their shop. */
  aiEnabled?: boolean;
  aiConsentVersion?: number;
  /** Owner kill switch for the till's camera barcode scanner. Defaults to on
   * (see PosScreen) — absent on shops that predate the setting. */
  barcodeScanningEnabled?: boolean;
  /** The till's payment buttons, owner-managed and ordered. Absent on shops
   * that predate the setting — read it through resolveSaleMethods(), which
   * falls back to Cash + M-PESA. */
  paymentMethods?: ShopPaymentMethod[];
  /** Customer credit ("deni"). Absent on shops that predate the module — the
   * backend resolves defaults, so an absent value means the response itself is
   * stale, not that credit is unconfigured. Read it as off either way. */
  creditSettings?: CreditSettings;
  /** ISO timestamp — earliest possible date for any sale, used as a
   * lower bound on sales date-range pickers. */
  createdAt?: string;
}

export interface ShopConfigResponse {
  success: boolean;
  data: Shop;
}

export interface UpdateShopConfigData {
  name?: string;
  address?: string;
  phone?: string;
  email?: string;
  taxRate?: number;
  country?: string;
  currency?: string;
  receiptThankYouNote?: string;
  logoUrl?: string;
  motto?: string;
  shiftManagementEnabled?: boolean;
  showStaffCommission?: boolean;
  purchasingEnabled?: boolean;
  purchaseCostAllocationMethod?: 'quantity' | 'value' | 'none';
  barcodeScanningEnabled?: boolean;
  /** Sent as the complete ordered list — array position becomes button order. */
  paymentMethods?: ShopPaymentMethod[];
  /** Merged server-side, so one switch can be written without resending the rest. */
  creditSettings?: Partial<CreditSettings>;
}

export const getShopConfig = async (): Promise<ShopConfigResponse> => {
  const res = await api.get<ShopConfigResponse>('/shop');
  cacheReceiptBranding(res.data.data);
  return res.data;
};

export const updateShopConfig = async (data: UpdateShopConfigData): Promise<ShopConfigResponse> => {
  const res = await api.put<ShopConfigResponse>('/shop', data);
  cacheReceiptBranding(res.data.data);
  return res.data;
};

export async function updateAiConsent(enabled: boolean): Promise<ShopConfigResponse> {
  const res = await api.put<ShopConfigResponse>('/shop/ai-consent', {
    aiEnabled: enabled,
    ...(enabled ? { aiConsentVersion: 1 } : {}),
  }, { realtimeOnly: true });
  return res.data;
}

export const uploadShopLogo = async (
  asset: { uri: string; width: number; height: number; fileSize?: number },
): Promise<{ logoUrl: string }> => {
  const shopId = useAuthStore.getState().user?.shop?._id;
  const image = await prepareShopLogo(asset);
  try {
    if (!shopId || useAuthStore.getState().user?.shop?._id !== shopId) {
      throw new Error('The active shop changed. Choose the logo again.');
    }
    const form = new FormData();
    if (image.blob) form.append('logo', image.blob, 'logo.png');
    else form.append('logo', { uri: image.uri, name: 'logo.png', type: 'image/png' } as unknown as Blob);
    const res = await api.post<{ data: { logoUrl: string } }>('/shop/logo', form, {
      realtimeOnly: true,
      ...(image.blob ? {} : { headers: { 'Content-Type': 'multipart/form-data' } }),
    });
    const updated = res.data.data;
    if (shopId && useAuthStore.getState().user?.shop?._id === shopId) {
      cacheUploadedReceiptLogo(shopId, updated.logoUrl, image.base64);
    }
    return updated;
  } finally {
    image.cleanup();
  }
};

export interface ReferralData {
  code: string;
  shareUrl: string;
  enabled: boolean;
  perReferralPercent: number;
  discountPercentBanked: number;
  referrals: { shopName: string; status: 'pending' | 'converted'; joinedAt: string }[];
}

export const getShopReferrals = async (): Promise<ReferralData> => {
  const res = await api.get('/shop/referrals');
  return res.data.data;
};

// A staff member's own referral code and cash-bonus ledger — separate from
// ReferralData above, which is the shop's own (owner-facing) code and
// subscription-credit balance. This one pays real money, settled manually
// by a platform admin.
export interface MyReferralData {
  code: string;
  shareUrl: string;
  enabled: boolean;
  cashAmount: number;
  payouts: { shopName: string; amount: number; status: 'pending' | 'paid' | 'cancelled'; joinedAt: string }[];
  totalPending: number;
  totalPaid: number;
}

export const getMyReferralData = async (): Promise<MyReferralData> => {
  const res = await api.get('/shop/referrals/me');
  return res.data.data;
};
