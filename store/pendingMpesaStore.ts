import { create } from 'zustand';
import { persist, createJSONStorage } from 'zustand/middleware';
import { accountDraftStorage } from './accountDraftStorage';
import type { CreateSaleData } from '@/services/sales';

/**
 * An STK push that was sent but hadn't reached a terminal state (success/
 * failed/cancelled/timeout) the last time this device saw it — held locally
 * so the till can pick up where it left off after a background/relaunch
 * instead of losing all trace of a payment the customer may have completed.
 *
 * `saleItems` is a snapshot taken at the moment the STK push went out, not a
 * live reference to the cart — recovery after a real app kill needs its own
 * copy of what was being sold, since the cart itself may have been cleared,
 * changed, or (being a separate persisted store) simply not loaded yet.
 */
export interface PendingMpesaPayment {
  /** Empty until the server returns an ID for the saved request key. */
  transactionId: string;
  requestKey?: string;
  shopId: string;
  phoneNumber: string;
  amount: number;
  saleItems: CreateSaleData['items'];
  createdAt: string;
}

interface PendingMpesaState {
  payment: PendingMpesaPayment | null;
  set: (payment: PendingMpesaPayment) => Promise<void>;
  clear: (transactionId?: string) => void;
}

export const usePendingMpesaStore = create<PendingMpesaState>()(
  persist(
    (set) => ({
      payment: null,
      set: async (payment) => {
        // Zustand persist forwards the account storage write promise.
        await set({ payment });
      },
      clear: (transactionId) => set((state) =>
        !transactionId || state.payment?.transactionId === transactionId ? { payment: null } : state,
      ),
    }),
    {
      name: 'pending-mpesa-storage',
      storage: createJSONStorage(() => accountDraftStorage),
      skipHydration: true,
    },
  ),
);
