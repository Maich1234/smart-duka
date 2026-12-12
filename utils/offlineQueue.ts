import NetInfo from '@react-native-community/netinfo';
import axios from 'axios';
import { API_BASE_URL } from '@/constants/config';
import { useAuthStore } from '@/store/authStore';
import { refreshAuthToken } from './tokenRefresh';
import { getDb, isOfflineDbAvailable } from './offlineDb';
import { randomUUID } from './uuid';
import { resolveLocalSale, markLocalSaleFailed, retryLocalSalesBatch, discardLocalSalesBatch, saveLocalSale, notifyLocalSalesChange } from './localSales';
import type { Sale } from '@/services/sales';
import { applyOfflineStockDelta, restoreOfflineStockDelta, writeOfflineStockDelta, type OfflineStockDelta } from './productCache';

// --- Exponential backoff (max 32 s) ---
const MAX_BACKOFF_MS = 32_000;
const backoffMs = (attempts: number) =>
  Math.min(Math.pow(2, attempts) * 1_000, MAX_BACKOFF_MS);

/**
 * Per-request ceiling while draining the queue.
 *
 * Without this the queue could wedge permanently: a half-open socket — the
 * normal shape of a captive portal or a "connected but no internet" cell —
 * leaves the request hanging with no timeout, so `isProcessing` stays true and
 * every later flush returns immediately. One bad request silently ended
 * syncing for the rest of the app session. Longer than the interactive 12 s in
 * api.ts because nobody is watching a spinner here.
 */
const SYNC_REQUEST_TIMEOUT_MS = 20_000;

/** Failed rows older than this are dropped so the table can't grow forever. */
const FAILED_ROW_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * HTTP statuses that are retryable despite being 4xx.
 *
 * 425 matters most: the backend's idempotency middleware returns it while a
 * first attempt with the same key is still in flight (see
 * middlewares/idempotency.js), meaning "ask again shortly", not "give up".
 * Treating it as permanent destroyed exactly the sales the idempotency layer
 * existed to protect. 429 is rate limiting and 408 is a server-side timeout —
 * both resolve on their own.
 */
const TRANSIENT_STATUSES = new Set([408, 425, 429]);

// --- Internal listeners for reactive UI updates ---
type CountListener = (pending: number, failed: number) => void;
type SyncListener = (syncing: boolean) => void;

const countListeners = new Set<CountListener>();
const syncListeners = new Set<SyncListener>();

function notifyCount() {
  refreshCounts();
  countListeners.forEach(l => l(pendingSnapshot, failedSnapshot));
}

function notifySync(syncing: boolean) {
  syncListeners.forEach(l => l(syncing));
}

/**
 * Identifies the account a queued row belongs to.
 *
 * The queue is device-wide but rows are personal: a sale carries no seller in
 * its body, the server attributes it to whoever's token replays it. Without
 * this, staff A queueing sales offline and handing the till to staff B meant
 * B's token flushed A's sales — booked to B, in B's takings, and in B's
 * commission. Scoping is what keeps the outbox honest about who sold what.
 */
const currentUserId = (): string | null => useAuthStore.getState().user?._id ?? null;

/** Shop the signed-in user belongs to — needed to reverse a sale's stock delta. */
const currentShopId = (): string | null => useAuthStore.getState().user?.shop?._id ?? null;

/** Extracts the per-line stock movement from a queued `/sales` write's body. */
const stockDeltasFromSaleBody = (body: string | null): OfflineStockDelta[] => {
  if (!body) return [];
  try {
    const parsed = JSON.parse(body) as { items?: { productId: string; variantId?: string; quantity: number }[] };
    return (parsed.items ?? []).map((i) => ({ productId: i.productId, variantId: i.variantId, quantity: i.quantity }));
  } catch {
    return [];
  }
};

// --- Public API ---

export type QueueOperation = {
  method: string;
  url: string;
  body?: Record<string, unknown> | null;
};

/**
 * Subscribe to queue count changes. Receives pending and permanently-failed
 * counts. Returns an unsubscribe function.
 */
export const onQueueCountChange = (listener: CountListener): (() => void) => {
  countListeners.add(listener);
  return () => { countListeners.delete(listener); };
};

/** Subscribe to queue sync-in-progress state changes. */
export const onSyncStateChange = (listener: SyncListener): (() => void) => {
  syncListeners.add(listener);
  return () => { syncListeners.delete(listener); };
};

/** Counts rows in a status for a given user (legacy NULL rows included). */
const countByStatus = (status: 'pending' | 'failed', userId: string | null): number => {
  if (!isOfflineDbAvailable()) return 0;
  try {
    const row = getDb().getFirstSync<{ count: number }>(
      `SELECT COUNT(*) as count FROM offline_queue
       WHERE status = ? AND (user_id = ? AND idempotency_key NOT LIKE 'migrate:%')`,
      [status, userId],
    );
    return row?.count ?? 0;
  } catch {
    return 0;
  }
};

// Cached counts.
//
// These back `useSyncExternalStore`, which calls its snapshot getter on every
// render — hitting SQLite there would run two synchronous queries per render
// of every dashboard using useAttention. `countsUserId` starts undefined to
// distinguish "never read" from "read while signed out", and a change of
// signed-in user invalidates the cache, since the counts are user-scoped.
let pendingSnapshot = 0;
let failedSnapshot = 0;
let countsUserId: string | null | undefined;

const refreshCounts = () => {
  const userId = currentUserId();
  pendingSnapshot = countByStatus('pending', userId);
  failedSnapshot = countByStatus('failed', userId);
  countsUserId = userId;
};

/** Recomputes only when never read or when the account changed — no DB otherwise. */
const ensureCounts = () => {
  if (countsUserId === undefined || countsUserId !== currentUserId()) refreshCounts();
};

/** Number of operations waiting to sync for the signed-in user. */
export const getPendingCount = (): number => {
  ensureCounts();
  return pendingSnapshot;
};

/**
 * Number of operations that failed permanently and need the user to decide.
 * These are invisible to the sync loop — without a surface reading this, a
 * rejected sale simply vanished with no feedback and no way to recover it.
 */
export const getFailedCount = (): number => {
  ensureCounts();
  return failedSnapshot;
};

export type FailedOperation = {
  id: string;
  method: string;
  url: string;
  attempts: number;
  createdAt: number;
  /** HTTP status the server rejected it with, when there was a response. */
  status: number | null;
  /** The server's own wording for the rejection, when it sent one. */
  error: string | null;
  /** Plain-language name for the thing that failed, e.g. "Sale". */
  label: string;
};

/**
 * Human name for a queued operation, derived from its method and path.
 *
 * The failure sheet shows this instead of the raw `POST /sales` a cashier has
 * no way to interpret. Ordered most-specific-first because several patterns
 * share a prefix (`/sales/:id/void` must not read as "Sale").
 */
const describeOperation = (method: string, url: string): string => {
  const path = url.split('?')[0];
  const rules: [RegExp, string][] = [
    [/^\/sales\/[^/]+\/void$/, 'Voided sale'],
    [/^\/sales\/[^/]+\/refund$/, 'Refund'],
    [/^\/sales$/, 'Sale'],
    [/^\/shifts\/start$/, 'Shift start'],
    [/^\/shifts\/[^/]+\/end$/, 'Shift close'],
    [/^\/expenses/, 'Expense'],
    [/^\/products\/[^/]+\/stock$/, 'Stock update'],
    [/^\/products/, method === 'POST' ? 'New product' : 'Product update'],
    [/^\/purchases\/[^/]+\/approve$/, 'Purchase approval'],
    [/^\/purchases/, method === 'POST' ? 'Purchase order' : 'Purchase update'],
    [/^\/suppliers/, method === 'POST' ? 'New supplier' : 'Supplier update'],
    [/^\/staff/, 'Staff change'],
  ];
  for (const [pattern, label] of rules) {
    if (pattern.test(path)) return label;
  }
  return 'Change';
};

type FailedRow = {
  id: string; method: string; url: string; attempts: number;
  created_at: number; last_status: number | null; last_error: string | null;
};

/** Lists permanently-failed operations so the UI can describe what was lost. */
export const listFailedOperations = (): FailedOperation[] => {
  if (!isOfflineDbAvailable()) return [];
  try {
    const userId = currentUserId();
    return getDb().getAllSync<FailedRow>(
      `SELECT id, method, url, attempts, created_at, last_status, last_error
       FROM offline_queue
       WHERE status = 'failed' AND (user_id = ? AND idempotency_key NOT LIKE 'migrate:%')
       ORDER BY created_at DESC`,
      [userId],
    ).map((r) => ({
      id: r.id,
      method: r.method,
      url: r.url,
      attempts: r.attempts,
      createdAt: r.created_at,
      status: r.last_status,
      error: r.last_error,
      label: describeOperation(r.method, r.url),
    }));
  } catch {
    return [];
  }
};

/**
 * True when a mutation matching `urlFragment` is still waiting to sync.
 *
 * Lets a screen tell "the server hasn't been told yet" apart from "the server
 * was told and said no" — the difference between an offline shift that is
 * still on its way up and one whose start was rejected and must be cleared.
 */
export const hasQueuedOperation = (urlFragment: string): boolean => {
  if (!isOfflineDbAvailable()) return false;
  try {
    const row = getDb().getFirstSync<{ count: number }>(
      `SELECT COUNT(*) as count FROM offline_queue
       WHERE status = 'pending' AND (user_id = ? AND idempotency_key NOT LIKE 'migrate:%')
         AND url LIKE ?`,
      [currentUserId(), `%${urlFragment}%`],
    );
    return (row?.count ?? 0) > 0;
  } catch {
    return false;
  }
};

/**
 * Add a mutation to the outbox. Returns false when offline storage is
 * unavailable and the operation could NOT be saved.
 *
 * The return value matters: callers must not tell the user "saved offline"
 * when nothing was saved. This used to throw instead, and the raw SQLite error
 * propagated as the request rejection — so the till showed "Offline storage
 * unavailable" and dropped the sale.
 *
 * idempotencyKey: stable per-request key; the UNIQUE constraint prevents
 * double-insertion if the same logical operation is enqueued twice.
 *
 * localSaleId: for a `/sales` creation, the id of its matching row in
 * `local_sales` (see utils/localSales.ts) — lets processQueue resolve or
 * fail that specific optimistic record once the server answers. Omitted for
 * every other kind of write.
 */
export const enqueueOperation = (
  op: QueueOperation,
  idempotencyKey: string,
  localSaleId?: string,
  receipt?: { shopId: string; sale: Sale },
): boolean => {
  if (!isOfflineDbAvailable()) return false;
  const userId = currentUserId();
  if (!userId) return false;
  if (receipt && (!receipt.shopId || receipt.sale._id !== localSaleId ||
      useAuthStore.getState().user?.shop?._id !== receipt.shopId)) return false;
  try {
    const db = getDb();
    const insert = () => db.runSync(
      `INSERT OR IGNORE INTO offline_queue
         (id, user_id, idempotency_key, method, url, body, local_sale_id, next_attempt_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        randomUUID(),
        userId,
        idempotencyKey,
        op.method.toUpperCase(),
        op.url,
        op.body != null ? JSON.stringify(op.body) : null,
        localSaleId ?? null,
        Date.now(),
        Date.now(),
      ]
    );
    if (receipt && userId) {
      db.withTransactionSync(() => {
        if (insert().changes === 0) {
          const existing = db.getFirstSync<{ id: string }>(
            `SELECT s.id FROM local_sales s JOIN offline_queue q ON q.local_sale_id = s.id
             WHERE q.idempotency_key = ? AND s.shop_id = ? AND s.user_id = ?`,
            [idempotencyKey, receipt.shopId, userId],
          );
          if (!existing) throw new Error('Could not enqueue local sale');
          return;
        }
        if (!saveLocalSale(receipt.shopId, userId, receipt.sale, false)) {
          throw new Error('Could not save local sale receipt');
        }
        writeOfflineStockDelta(db, receipt.shopId, receipt.sale.items);
      });
      notifyLocalSalesChange();
    } else {
      insert();
    }
    notifyCount();
    return true;
  } catch (err) {
    console.warn('[offlineQueue] enqueue failed:', (err as Error).message);
    return false;
  }
};

/**
 * Moves failed rows back into the pending queue for another attempt — all of
 * them, or just the ids given.
 *
 * Each row gets a BRAND NEW idempotency key, and that is the whole point.
 * A row only reaches 'failed' after the server answered with a definitive
 * 4xx, and the server stores that outcome against the key for 72 h
 * (middlewares/idempotency.js) so any later request carrying it replays the
 * same rejection verbatim. Re-sending the original key therefore could not
 * succeed under any circumstances: the request never reached the handler, it
 * was answered from the idempotency record. Users pressed Retry, watched it
 * fail instantly, and pressed it again forever.
 *
 * Minting a new key is safe precisely because the failure was a 4xx: the
 * server rejected the payload, so nothing was committed and there is no
 * duplicate to guard against. Transient failures never land here — they stay
 * 'pending' on the slow cadence, still holding their original key, which is
 * where dedupe actually matters.
 *
 * Attempt counters reset so the retry gets a full backoff budget rather than
 * immediately falling back to the slow cadence.
 */
export const retryAllFailed = (ids?: string[]): number => {
  if (!isOfflineDbAvailable()) return 0;
  try {
    const db = getDb();
    const userId = currentUserId();
    const scope = ids?.length
      ? { clause: ` AND id IN (${ids.map(() => '?').join(',')})`, params: ids }
      : { clause: '', params: [] as string[] };

    const rows = db.getAllSync<{ id: string; local_sale_id: string | null; body: string | null }>(
      `SELECT id, local_sale_id, body FROM offline_queue
       WHERE status = 'failed' AND (user_id = ? AND idempotency_key NOT LIKE 'migrate:%')${scope.clause}`,
      [userId, ...scope.params],
    );

    // One transaction for every row's status flip — was previously N
    // separate auto-committing writes for a bulk "Retry All".
    db.withTransactionSync(() => {
      for (const row of rows) {
        db.runSync(
          `UPDATE offline_queue
             SET status = 'pending', attempts = 0, next_attempt_at = ?,
                 idempotency_key = ?, last_status = NULL, last_error = NULL
           WHERE id = ?`,
          [Date.now(), randomUUID(), row.id],
        );
      }
    });

    // A retried sale is provisionally "selling" again — back to pending_sync,
    // and its stock leaves the mirror again (recordFailure put it back when
    // this row first failed; see the symmetric comment there). Batched: one
    // local_sales write + notification, and one stock-delta pass over every
    // row's items, instead of one of each per row.
    const localSaleIds = rows.map((r) => r.local_sale_id).filter((id): id is string => !!id);
    if (localSaleIds.length) retryLocalSalesBatch(localSaleIds);
    const shopId = currentShopId();
    if (shopId) {
      const allDeltas = rows.filter((r) => r.local_sale_id).flatMap((r) => stockDeltasFromSaleBody(r.body));
      if (allDeltas.length) applyOfflineStockDelta(shopId, allDeltas);
    }

    notifyCount();
    void processQueue();
    return rows.length;
  } catch {
    return 0;
  }
};

/**
 * Permanently discards failed rows — all of them, or just the ids given.
 * Only ever called from an explicit action.
 *
 * Deletes by id rather than by status when ids are supplied: a row the user
 * just asked to retry is 'pending' again, and a status-only delete would
 * silently skip it, report "discarded 0", and let the row fail its way back
 * onto the screen. The user reads that as the app ignoring them.
 */
export const discardAllFailed = (ids?: string[]): number => {
  if (!isOfflineDbAvailable()) return 0;
  try {
    const db = getDb();
    const userId = currentUserId();
    const scope = ids?.length
      ? { clause: ` AND id IN (${ids.map(() => '?').join(',')})`, params: ids }
      : { clause: " AND status = 'failed'", params: [] as string[] };

    // Discarding a sale's queued write means the sale itself never happened —
    // its local_sales row (and the "Sync Failed" card it drives) goes too.
    // recordFailure already restored the stock this sale provisionally took
    // when the row first failed, so there is nothing left to undo here.
    const linked = db.getAllSync<{ local_sale_id: string }>(
      `SELECT local_sale_id FROM offline_queue
       WHERE (user_id = ? AND idempotency_key NOT LIKE 'migrate:%') AND local_sale_id IS NOT NULL${scope.clause}`,
      [userId, ...scope.params],
    );

    const result = db.runSync(
      `DELETE FROM offline_queue WHERE (user_id = ? AND idempotency_key NOT LIKE 'migrate:%')${scope.clause}`,
      [userId, ...scope.params],
    );

    discardLocalSalesBatch(linked.map((row) => row.local_sale_id));

    notifyCount();
    return result.changes;
  } catch {
    return 0;
  }
};

type QueueRow = {
  id: string;
  idempotency_key: string;
  method: string;
  url: string;
  body: string | null;
  attempts: number;
  max_attempts: number;
  local_sale_id: string | null;
};

let isProcessing = false;

/**
 * Set when something new is enqueued (or a retry requested) while a drain is
 * already running. That row can't be in the current pass's `rows` — its
 * SELECT already ran — so without this it would sit until whatever next
 * touches the queue: the 30s periodic timer, the next reconnect, or a manual
 * retry. For a sale made online moments after another sync started, that's a
 * multi-second wait for something that should sync as fast as the first one
 * did. Checked once in the current run's `finally`, so at most one extra
 * pass runs back-to-back rather than one per row that arrived mid-drain.
 */
let rerunRequested = false;

const sendRow = (row: QueueRow, token: string) => {
  const body = row.body ? JSON.parse(row.body) : undefined;
  return axios({
    method: row.method,
    url: `${API_BASE_URL}${row.url}`,
    data: body,
    timeout: SYNC_REQUEST_TIMEOUT_MS,
    headers: {
      'Content-Type': 'application/json',
      // Forward the original idempotency key so the server can deduplicate
      // in case this request was partially received on the first attempt.
      'X-Idempotency-Key': row.idempotency_key,
      Authorization: `Bearer ${token}`,
    },
  });
};

/**
 * True when a rejection means the work is already done rather than refused.
 *
 * Replaying an outbox is not the same as making a request: the desired end
 * state can already hold by the time the row is sent, and the server has no
 * way to distinguish that from a genuine conflict. Starting a shift that is
 * already open, or closing one that is already closed, is exactly the
 * situation the queue exists to produce — surfacing it as a red "rejected by
 * the server" badge tells the user something is broken when the outcome they
 * asked for is precisely what they got.
 *
 * Kept deliberately narrow: only cases where the *client's intent* is
 * satisfied by the current server state. A sold-out product or a rejected
 * payload is a real failure and must still be shown.
 */
const isAlreadySatisfied = (row: QueueRow, err: any): boolean => {
  const status: number | undefined = err?.response?.status;
  const code: string | undefined = err?.response?.data?.code;
  const path = row.url.split('?')[0];

  // Duplicate shift start — the shift the user opened offline is open.
  if (status === 409 && code === 'SHIFT_ALREADY_ACTIVE' && /^\/shifts\/start$/.test(path)) {
    return true;
  }
  // Closing a shift that is no longer open: already closed by an earlier
  // replay of this same intent, or force-closed by the owner meanwhile.
  if (status === 404 && code === 'NO_ACTIVE_SHIFT' && /^\/shifts\/[^/]+\/end$/.test(path)) {
    return true;
  }
  return false;
};

/** Applies backoff / permanent-failure bookkeeping for a failed attempt. */
const recordFailure = (row: QueueRow, err: any) => {
  const db = getDb();
  const httpStatus: number | undefined = err?.response?.status;
  if (err?.response?.data?.code === 'SUBSCRIPTION_LOCKED') {
    db.runSync('UPDATE offline_queue SET next_attempt_at = ?, last_status = ?, last_error = ? WHERE id = ?',
      [Date.now() + 5 * 60_000, httpStatus ?? null, 'Waiting for the shop subscription to be renewed.', row.id]);
    return;
  }
  // A 4xx means the server rejected the payload itself and will reject it
  // again — except for the handful that explicitly mean "later". 5xx and
  // network errors are always transient.
  const isPermanent =
    httpStatus != null &&
    httpStatus >= 400 &&
    httpStatus < 500 &&
    !TRANSIENT_STATUSES.has(httpStatus);
  const newAttempts = row.attempts + 1;
  const serverMessage: string | null =
    typeof err?.response?.data?.message === 'string' ? err.response.data.message : null;

  if (isPermanent) {
    db.runSync(
      `UPDATE offline_queue
         SET status = 'failed', attempts = ?, last_status = ?, last_error = ?
       WHERE id = ?`,
      [newAttempts, httpStatus ?? null, serverMessage, row.id]
    );
    if (row.local_sale_id) {
      markLocalSaleFailed(row.local_sale_id, serverMessage);
      // The sale never landed server-side — give back the stock it
      // provisionally took so the till stops under-reporting it. Mirrored by
      // applyOfflineStockDelta in retryAllFailed if the user retries.
      const shopId = currentShopId();
      if (shopId) restoreOfflineStockDelta(shopId, stockDeltasFromSaleBody(row.body));
    }
  } else if (newAttempts >= row.max_attempts) {
    // Exhausted fast-backoff budget but not a permanent error.
    // Switch to a slow 5-minute cadence so the item keeps retrying
    // indefinitely (e.g. server is down for hours) without hammering.
    const SLOW_RETRY_MS = 5 * 60 * 1000;
    db.runSync(
      `UPDATE offline_queue SET attempts = ?, next_attempt_at = ? WHERE id = ?`,
      [newAttempts, Date.now() + SLOW_RETRY_MS, row.id]
    );
  } else {
    db.runSync(
      `UPDATE offline_queue SET attempts = ?, next_attempt_at = ? WHERE id = ?`,
      [newAttempts, Date.now() + backoffMs(newAttempts), row.id]
    );
  }
};

// Untagged legacy writes remain on the device for assisted recovery.
export function hasQuarantinedQueueRows(): boolean {
  if (!isOfflineDbAvailable()) return false;
  try {
    return !!getDb().getFirstSync(
      "SELECT id FROM offline_queue WHERE user_id IS NULL OR idempotency_key LIKE 'migrate:%' LIMIT 1",
    );
  } catch {
    return false;
  }
}

/** Drops failed rows old enough that the user is never going to act on them. */
const purgeStaleFailures = (db: ReturnType<typeof getDb>) => {
  db.runSync(
    `DELETE FROM offline_queue WHERE status = 'failed' AND user_id IS NOT NULL AND idempotency_key NOT LIKE 'migrate:%' AND created_at < ?`,
    [Date.now() - FAILED_ROW_TTL_MS],
  );
};

/**
 * Process every pending queue item in order, for the signed-in user only.
 * - Skips silently if already running, offline, or signed out.
 * - On 401: refreshes the access token and retries the item once. If the
 *   refresh is rejected the session is over: flag sessionExpired (the UI
 *   logs the user out) and pause; items stay pending for the next login.
 * - On 408/425/429, 5xx, or network failure: retries with exponential
 *   backoff, then a slow 5-minute cadence forever.
 * - On any other 4xx: marks the item permanently failed, where the failed-row
 *   surface can offer the user a retry or a discard.
 */
export const processQueue = async (): Promise<void> => {
  if (isProcessing) {
    // A pass is already draining the queue — ask it to run once more right
    // after it finishes instead of silently dropping this trigger.
    rerunRequested = true;
    return;
  }
  if (!isOfflineDbAvailable()) return;

  // Nothing can be attributed correctly without a signed-in user, and the
  // token below would be missing anyway.
  const userId = currentUserId();
  if (!userId) return;

  // Claim the lock now, synchronously, before the first `await` below.
  // Callers fire processQueue() from several independent triggers (NetInfo
  // reconnect, AppState resume, the 30s periodic timer, manual retry) that
  // can land in the same tick — e.g. app resume and network reconnect firing
  // together. The old code awaited NetInfo.fetch() BEFORE setting
  // isProcessing, so two calls made back-to-back both passed the guard above
  // while isProcessing was still false, and both went on to process the same
  // rows concurrently. Setting the flag here, with no await in between,
  // closes that window.
  isProcessing = true;
  notifySync(true);

  try {
    const { isConnected, isInternetReachable } = await NetInfo.fetch();
    if (isConnected === false || isInternetReachable === false) return;

    const db = getDb();
    purgeStaleFailures(db);

    const rows = db.getAllSync<QueueRow>(
      `SELECT id, idempotency_key, method, url, body, attempts, max_attempts, local_sale_id
       FROM offline_queue
       WHERE status = 'pending' AND user_id = ? AND idempotency_key NOT LIKE 'migrate:%' AND next_attempt_at <= ?
       ORDER BY created_at ASC`,
      [userId, Date.now()]
    );

    // The check above already confirmed connectivity with nothing but
    // synchronous SQLite calls since — re-checking again before the very
    // first row is a redundant native round trip. Every row after that still
    // gets its own fresh check, same as before, so a drop mid-drain is still
    // caught between items.
    let justCheckedConnectivity = true;

    for (const row of rows) {
      if (!justCheckedConnectivity) {
        const check = await NetInfo.fetch();
        if (check.isConnected === false || check.isInternetReachable === false) break;
      }
      justCheckedConnectivity = false;

      // Re-read auth per item — if the user logs out or switches accounts
      // mid-sync we stop rather than replaying this user's rows under
      // someone else's token.
      const { token, user } = useAuthStore.getState();
      if (!token || user?._id !== userId) break;

      try {
        const response = await sendRow(row, token);
        if (row.local_sale_id) {
          try {
            resolveLocalSale(row.local_sale_id, response.data?.data);
          } catch (resolveErr) {
            // Server accepted the sale (2xx) but returned an unreadable receipt.
            // Mark as a permanent failure so it lands in the failed surface
            // instead of retrying forever (a malformed receipt has no HTTP
            // status, so recordFailure would otherwise treat it as transient).
            recordFailure(row, {
              response: { status: 400, data: { message: 'Server receipt was unavailable' } },
            });
            continue;
          }
        }
        db.runSync(`DELETE FROM offline_queue WHERE id = ?`, [row.id]);
      } catch (err: any) {
        if (err?.response?.status !== 401) {
          if (isAlreadySatisfied(row, err)) {
            db.runSync(`DELETE FROM offline_queue WHERE id = ?`, [row.id]);
          } else {
            recordFailure(row, err);
          }
          continue;
        }

        // Access token expired mid-sync: refresh and retry this item once.
        // (Without this branch a 401 would fall into the permanent-4xx
        // bucket and wrongly mark queued sales as failed.)
        let freshToken: string | null = null;
        try {
          freshToken = await refreshAuthToken();
        } catch {
          break; // refresh endpoint unreachable — try again next run
        }
        if (!freshToken) {
          // Server rejected the refresh — refreshAuthToken() already set
          // sessionExpiredReason. Let the UI log the user out; the queue
          // resumes after their next sign-in.
          break;
        }
        if (useAuthStore.getState().user?._id !== userId) break;
        try {
          const response = await sendRow(row, freshToken);
          if (row.local_sale_id) resolveLocalSale(row.local_sale_id, response.data?.data);
          db.runSync(`DELETE FROM offline_queue WHERE id = ?`, [row.id]);
        } catch (retryErr: any) {
          if (retryErr?.response?.status === 401) break; // still unauthorized — pause
          if (isAlreadySatisfied(row, retryErr)) {
            db.runSync(`DELETE FROM offline_queue WHERE id = ?`, [row.id]);
          } else {
            recordFailure(row, retryErr);
          }
        }
      }
    }
  } catch (err) {
    console.warn('[offlineQueue] processing aborted:', (err as Error).message);
  } finally {
    isProcessing = false;
    notifySync(false);
    notifyCount();
    if (rerunRequested) {
      rerunRequested = false;
      void processQueue();
    }
  }
};
