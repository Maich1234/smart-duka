import { getDb, isOfflineDbAvailable } from './offlineDb';
import type { Shop } from '@/services/shop';

type ReceiptBranding = Pick<Shop, 'name' | 'phone' | 'currency' | 'receiptThankYouNote' | 'logoUrl' | 'motto'>;
const MAX_LOGO_BYTES = 256 * 1024;
const downloads = new Set<string>();
const listeners = new Set<(shopId: string) => void>();

export function onReceiptLogoCached(listener: (shopId: string) => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export function getReceiptBranding(shopId: string): ReceiptBranding | undefined {
  if (!shopId || !isOfflineDbAvailable()) return;
  try {
    const row = getDb().getFirstSync<{ payload: string }>(
      'SELECT payload FROM receipt_branding WHERE shop_id = ?', [shopId],
    );
    return row ? JSON.parse(row.payload) as ReceiptBranding : undefined;
  } catch {
    return undefined;
  }
}

export function getCachedReceiptLogo(shopId: string | undefined, source?: string): string | undefined {
  if (!shopId || !isOfflineDbAvailable()) return;
  try {
    const row = getDb().getFirstSync<{ logo_source: string; logo_data: string | null }>(
      'SELECT logo_source, logo_data FROM receipt_branding WHERE shop_id = ?', [shopId],
    );
    return row && (!source || row.logo_source === source.trim()) ? row.logo_data ?? undefined : undefined;
  } catch {
    return undefined;
  }
}

/** Seed offline printing from the successful upload, without re-downloading the image. */
export function cacheUploadedReceiptLogo(shopId: string, source: string, base64?: string): void {
  const branding = getReceiptBranding(shopId);
  if (!branding || !base64) return;
  try {
    const result = getDb().runSync(
      'UPDATE receipt_branding SET payload = ?, logo_source = ?, logo_data = ? WHERE shop_id = ?',
      [JSON.stringify({ ...branding, logoUrl: source }), source, `data:image/png;base64,${base64}`, shopId],
    );
    if (result.changes) listeners.forEach(listener => listener(shopId));
  } catch {
    // The next online shop-config refresh will fetch the logo again.
  }
}

function inlineImage(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(reader.error);
    reader.onabort = () => reject(new Error('Image read cancelled'));
    reader.onload = () => typeof reader.result === 'string' ? resolve(reader.result) : reject(new Error('Unreadable image'));
    reader.readAsDataURL(blob);
  });
}

export function cacheReceiptBranding(shop: Shop): void {
  if (!shop?._id || !isOfflineDbAvailable()) return;
  const { name, phone, currency, receiptThankYouNote, logoUrl, motto } = shop;
  const source = logoUrl?.trim() ?? '';
  try {
    getDb().runSync(
      `INSERT INTO receipt_branding (shop_id, payload, logo_source)
       VALUES (?, ?, ?)
       ON CONFLICT(shop_id) DO UPDATE SET
         payload = excluded.payload,
         logo_data = CASE WHEN logo_source = excluded.logo_source THEN logo_data ELSE NULL END,
         logo_source = excluded.logo_source`,
      [shop._id, JSON.stringify({ name, phone, currency, receiptThankYouNote, logoUrl, motto }), source],
    );
  } catch {
    return;
  }
  const downloadKey = JSON.stringify([shop._id, source]);
  if (!source.startsWith('https://') || getCachedReceiptLogo(shop._id, source) || downloads.has(downloadKey)) return;

  downloads.add(downloadKey);
  const abort = new AbortController();
  const timeout = setTimeout(() => abort.abort(), 8000);
  void (async () => {
    try {
      const downloadUrl = /^https:\/\/res\.cloudinary\.com\/[^/]+\/image\/upload\//.test(source)
        ? source.replace('/image/upload/', '/image/upload/c_limit,w_240,h_240,f_png/')
        : source;
      let response = await fetch(downloadUrl, { signal: abort.signal });
      if (!response.ok && downloadUrl !== source) response = await fetch(source, { signal: abort.signal });
      if (!response.ok || Number(response.headers.get('content-length')) > MAX_LOGO_BYTES) return;
      const blob = await response.blob();
      const type = (blob.type || response.headers.get('content-type') || '').split(';')[0];
      if (!blob.size || blob.size > MAX_LOGO_BYTES || !/^image\/(jpeg|png|webp)$/i.test(type)) return;
      const encoded = await inlineImage(blob);
      const image = encoded.replace(/^data:[^,]*;base64,/, `data:${type};base64,`);
      const result = getDb().runSync('UPDATE receipt_branding SET logo_data = ? WHERE shop_id = ? AND logo_source = ?',
        [image, shop._id, source]);
      if (result.changes) listeners.forEach(listener => listener(shop._id));
    } catch {
      // Text branding and receipts remain available if the image cannot be downloaded.
    } finally {
      clearTimeout(timeout);
      downloads.delete(downloadKey);
    }
  })();
}
