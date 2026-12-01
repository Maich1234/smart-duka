import { draftAccountKey, setDraftAccount } from './accountDraftStorage';
import type { User } from './authStore';
import { useCartStore } from './staffCartStore';
import { usePendingQuotationMpesaStore } from './pendingQuotationMpesaStore';
import { usePendingMpesaStore } from './pendingMpesaStore';

export async function loadAccountDrafts(user: User | null) {
  setDraftAccount(null);
  useCartStore.getState().clearCart();
  useCartStore.getState().resetSaleFields();
  usePendingMpesaStore.getState().clear();
  usePendingQuotationMpesaStore.getState().clear();

  const account = draftAccountKey(user);
  if (!account) return;
  setDraftAccount(account);
  await Promise.allSettled([useCartStore.persist.rehydrate(), usePendingMpesaStore.persist.rehydrate(), usePendingQuotationMpesaStore.persist.rehydrate()]);
}
