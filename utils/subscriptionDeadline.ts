import { getDb, isOfflineDbAvailable } from './offlineDb';

export function deadlineIsOpen(expiresAt?: string | null): boolean {
  return !!expiresAt && Date.parse(expiresAt) > Date.now();
}

export function saveShopDeadline(shopId: string, expiresAt: string | null): void {
  if (!shopId || !isOfflineDbAvailable()) return;
  try {
    getDb().runSync(
      'INSERT OR REPLACE INTO shop_subscription_deadline (shop_id, expires_at) VALUES (?, ?)',
      [shopId, expiresAt],
    );
  } catch {
    // A device without a saved deadline cannot queue new transactions offline.
  }
}

export function readShopDeadline(shopId?: string): string | null | undefined {
  if (!shopId || !isOfflineDbAvailable()) return;
  try {
    return getDb().getFirstSync<{ expires_at: string | null }>(
      'SELECT expires_at FROM shop_subscription_deadline WHERE shop_id = ?', [shopId],
    )?.expires_at;
  } catch {
    return undefined;
  }
}

export function requiresCurrentSubscription(url: string): boolean {
  const path = url.split('?')[0];
  return /^\/(sales|products|purchases|suppliers|customers|expenses|assets|quotations)(?:\/|$)/.test(path) ||
    path === '/shifts/start' || path === '/mpesa/initiate' ||
    /^\/credit\/(?:customers|payments|adjustments)(?:\/|$)/.test(path);
}
