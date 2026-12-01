import axios, { type AxiosRequestConfig } from 'axios';
import { API_BASE_URL } from '@/constants/config';
import { useAuthStore } from '@/store/authStore';
import { enqueueOperation } from '@/utils/offlineQueue';
import { deadlineIsOpen, readShopDeadline, requiresCurrentSubscription } from '@/utils/subscriptionDeadline';
import { refreshAuthToken } from '@/utils/tokenRefresh';
import { randomUUID } from '@/utils/uuid';
import NetInfo from '@react-native-community/netinfo';

// Lets a single call opt out of the offline outbox: `api.post(url, data,
// { realtimeOnly: true })`. Declared as a module augmentation rather than cast
// at each call site so a typo is a compile error, not a silently queued
// financial write.
declare module 'axios' {
  export interface AxiosRequestConfig {
    /** Never queue this request offline — fail visibly instead. */
    realtimeOnly?: boolean;
    requestAccountScope?: string;
    _idempotencyKey?: string;
  }
}

// axios also exports a bare `create`, which makes import/no-named-as-default-member
// flag this — but `axios.create` on the default export is the documented way to
// build a configured instance, and the bare export is not equivalent.
// eslint-disable-next-line import/no-named-as-default-member
const api = axios.create({
  baseURL: API_BASE_URL,
  // 12 s — short enough that users don't wait forever on a dead connection,
  // long enough for slow 3G responses.
  timeout: 12000,
  headers: { 'Content-Type': 'application/json' },
});

// Endpoints that require live connectivity — never queue these offline.
// M-Pesa STK push must reach Safaricom in real time; queuing it later
// would push a payment prompt to the customer hours after they left the shop.
// Refunds move money out of the till — they must never fire silently later.
// Subscription actions (trial, pay, cancel) are billing events — replaying
// them from a queue hours later could charge the owner unexpectedly.
// A chat message answered hours later, out of context, would be actively
// wrong rather than just delayed.
const REALTIME_ONLY = ['/mpesa/initiate', '/mpesa/verify-receipt', '/refund', '/subscriptions/', '/staff/seat-payment', '/ai/chat', '/shop/ai-consent'];

// Auth requests carry credentials and only make sense interactively — never
// write them (and the password inside) to the offline outbox. Fail fast with
// a connection error instead of "saved offline".
// OTP request/verify are session-bound and time-sensitive: silently replaying
// a "send me a code" call minutes later (after a slow-email timeout) sends a
// second code that invalidates the first mid-read, and replaying a "verify
// this code" call later is meaningless once the code has moved on. Both must
// fail fast and visibly instead of queuing.
const NEVER_QUEUE = ['/auth/', '/otp/request', '/otp/verify'];

// Per-request opt-out, for endpoints that are only realtime in some of their
// uses. POST /sales is the case this exists for: a cash sale is the offline
// path's whole reason for being, while a credit sale on the same endpoint
// cannot be authorised without the server (the balance and the limit live
// there), so it carries `realtimeOnly: true` on its own config instead of the
// URL going on the list above and taking every cash sale down with it.
const isRealtimeOnly = (url: string, config?: { realtimeOnly?: boolean }) =>
  config?.realtimeOnly === true || REALTIME_ONLY.some(p => url.includes(p));

const isNeverQueued = (url: string, config?: { realtimeOnly?: boolean }) =>
  isRealtimeOnly(url, config) || NEVER_QUEUE.some(p => url.includes(p));

// True for errors that mean the request never reached (or never returned from)
// the server — safe to queue and retry.
const isNetworkFailure = (error: any): boolean =>
  !error.response && (
    error.code === 'ECONNABORTED' ||   // axios timeout
    error.code === 'ERR_NETWORK' ||
    error.message === 'Network Error' ||
    error.message?.includes('timeout')
  );

// Lightweight connectivity check — only used for write requests.
// Defaults to true (online) if NetInfo is unavailable or slow.
const checkOffline = async (): Promise<boolean> => {
  try {
    const state = await Promise.race([
      NetInfo.fetch(),
      new Promise<null>(resolve => setTimeout(() => resolve(null), 1500)),
    ]);
    if (!state) return false; // timed out → assume online
    return state.isConnected === false || state.isInternetReachable === false;
  } catch {
    return false; // any error → assume online
  }
};

// Enqueue helper — shared between request pre-flight and response error path.
//
// Only claims "saved offline" when the write actually reached SQLite. When
// offline storage is unavailable (web without COOP/COEP, a browser with no
// OPFS, a corrupt database file) the operation is genuinely lost, and telling
// the cashier it was saved is worse than telling them it failed — they walk
// away from a sale that will never exist.
const queueAndReject = (
  method: string,
  url: string,
  body: any,
  idempotencyKey: string,
) => {
  if (requiresCurrentSubscription(url)) {
    const user = useAuthStore.getState().user;
    const deadline = readShopDeadline(user?.shop?._id);
    if (!deadlineIsOpen(deadline)) {
      return Promise.reject({
        subscriptionLocked: true,
        message: deadline === undefined
          ? 'Reconnect to verify the subscription before saving this transaction.'
          : 'The shop subscription has ended. New transactions are paused.',
      });
    }
  }
  const queued = enqueueOperation(
    { method, url, body: body ?? null },
    idempotencyKey,
  );
  if (!queued) {
    return Promise.reject({
      offlineUnavailable: true,
      message: 'No connection, and this device can\'t save changes offline. Please reconnect and try again.',
    });
  }
  return Promise.reject({
    offlineQueued: true,
    message: 'Saved offline. Will sync when connected.',
  });
};

const currentRequestScope = () => {
  const { user, sessionGeneration } = useAuthStore.getState();
  return JSON.stringify([user?._id, user?.shop?._id, sessionGeneration]);
};

const requestAccountChanged = (config?: AxiosRequestConfig): boolean =>
  config?.requestAccountScope !== undefined && config.requestAccountScope !== currentRequestScope();

const accountChangedError = () => Object.assign(new Error('The active account changed. Try again in the current account.'), {
  code: 'ACCOUNT_CHANGED',
});

// ── Request interceptor ────────────────────────────────────────────────────────
// Adds auth token.
// For non-GET requests: generates a stable idempotency key (UUID, not Date.now),
// pre-flights connectivity, and queues the operation if offline.
api.interceptors.request.use(async (config) => {
  config.requestAccountScope ??= currentRequestScope();
  if (requestAccountChanged(config)) throw accountChangedError();
  const token = useAuthStore.getState().token;
  if (token) {
    config.headers.Authorization = `Bearer ${token}`;
  }

  if (config.method && config.method.toLowerCase() !== 'get') {
    // Generate ONE stable key per request attempt. Stored on the config so the
    // response interceptor can use it if the request fails mid-flight, and
    // reused when the same config is replayed after a token refresh.
    const idempotencyKey = config._idempotencyKey ?? randomUUID();
    config._idempotencyKey = idempotencyKey;
    // Forward to server so it can deduplicate on its end.
    config.headers['X-Idempotency-Key'] = idempotencyKey;

    const offline = await checkOffline();
    if (requestAccountChanged(config)) throw accountChangedError();
    if (offline) {
      if (isRealtimeOnly(config.url ?? '', config as { realtimeOnly?: boolean })) {
        throw new Error('OFFLINE_REALTIME');
      }
      // NEVER_QUEUE (auth) is exempt from the pre-flight block: NetInfo can
      // report a false "offline" (stale native module, emulator quirks), and
      // rejecting here would brick login while the network is actually fine.
      // Attempt the request anyway — a real outage rejects below and is
      // mapped to a connection error in the response interceptor.
      if (!isNeverQueued(config.url ?? '', config as { realtimeOnly?: boolean })) {
        return queueAndReject(
          config.method,
          config.url ?? '',
          config.data,
          idempotencyKey,
        ) as any;
      }
    }
  }

  return config;
});

// ── Response interceptor ───────────────────────────────────────────────────────
// Handles:
//   • OFFLINE_QUEUED / OFFLINE_REALTIME sentinel errors from request interceptor
//   • Network failures that occur AFTER the request was dispatched (e.g. WiFi
//     with no internet reaches here — the pre-flight said "online" but the
//     request timed out or got ECONNABORTED). We queue those retroactively so
//     the user never has to wait 12 s then lose their data.
//   • 401 → auto-logout
api.interceptors.response.use(
  (response) => {
    if (requestAccountChanged(response.config)) throw accountChangedError();
    return response;
  },
  async (error) => {
    if (requestAccountChanged(error.config)) throw accountChangedError();
    if (error.message === 'OFFLINE_QUEUED') {
      return Promise.reject({
        offlineQueued: true,
        message: 'Saved offline. Will sync when connected.',
      });
    }
    if (error.message === 'OFFLINE_REALTIME') {
      // Shared across every REALTIME_ONLY endpoint (M-Pesa, refunds,
      // subscriptions, seat payments, AI chat) — keep this wording generic,
      // never name one of them specifically.
      return Promise.reject({
        offlineRealtime: true,
        message: 'This requires an internet connection. Please connect and try again.',
      });
    }
    // Network failure mid-flight: request was dispatched but never completed.
    // Queue it so the mutation isn't lost — this is the "forever loading" fix.
    const config = error.config;
    if (isNetworkFailure(error) && config?.method && config.method.toLowerCase() !== 'get') {
      if (!isNeverQueued(config?.url ?? '', config)) {
        // Re-use the key generated in the request interceptor so the idempotency
        // table deduplicates this if it was already queued by a fast pre-flight.
        const key =
          config._idempotencyKey ??
          `net-fail:${config.method}:${config.url}:${randomUUID()}`;
        return queueAndReject(config.method, config.url ?? '', config.data, key);
      }
      if (isRealtimeOnly(config?.url ?? '', config)) {
        // The server may have committed before the response was lost.
        return Promise.reject({
          offlineRealtime: true,
          outcomeUnknown: true,
          message: 'This requires an internet connection. Please connect and try again.',
        });
      }
      // Auth request that genuinely couldn't reach the server — never
      // queued, so surface a connection error the UI can show verbatim.
      return Promise.reject({
        message: 'No internet connection. Please check your network and try again.',
      });
    }

    if (error.response?.status === 401) {
      const cfg = error.config;
      // Access token expired mid-session: refresh once (single-flight) and
      // replay the original request so the user never notices.
      if (cfg?.headers?.Authorization && !cfg._retriedAfterRefresh && useAuthStore.getState().refreshToken) {
        try {
          const newToken = await refreshAuthToken();
          if (requestAccountChanged(cfg)) return Promise.reject(accountChangedError());
          if (newToken) {
            cfg._retriedAfterRefresh = true;
            cfg.headers = { ...(cfg.headers ?? {}), Authorization: `Bearer ${newToken}` };
            return api(cfg);
          }
          // newToken is null — refreshAuthToken() already set
          // sessionExpiredReason (expired vs revoked_elsewhere) before
          // returning. SessionExpiredHandler in _layout.tsx picks it up.
        } catch {
          // Refresh unreachable (network) — session may still be valid, so
          // fail this request without logging the user out.
          return Promise.reject(error);
        }
      } else if (cfg?.headers?.Authorization) {
        // No refresh token, or already retried once: nothing has set a
        // reason yet, so this is the generic case. Only surface "session
        // expired" when this request actually carried a session token — a
        // 401 with no Authorization header (login, register, forgot-password)
        // is a credentials/auth failure, not an expired session, and the
        // caller already shows its own error message for those.
        useAuthStore.getState().setSessionExpired('expired');
      }
    }
    return Promise.reject(error);
  }
);

export default api;
