import { openDatabaseSync, type SQLiteDatabase } from 'expo-sqlite';
import { Platform } from 'react-native';

let _db: SQLiteDatabase | null = null;
let _available = true;

export const getDb = (): SQLiteDatabase => {
  if (!_available) throw new Error('Offline storage unavailable');
  if (!_db) {
    if (Platform.OS === 'web' && typeof window === 'undefined') {
      throw new Error('SQLite cannot run during SSR');
    }
    _db = openDatabaseSync('smart-duka-offline.db');
  }
  return _db;
};

/**
 * False when SQLite could not be opened on this platform (e.g. web served
 * without the COOP/COEP headers SharedArrayBuffer needs, or a browser
 * without OPFS). The queue degrades: mutations fail immediately instead of
 * queueing, and the app runs online-only rather than crashing at startup.
 */
export const isOfflineDbAvailable = (): boolean => _available;

/**
 * Adds columns to tables that already exist on devices from an earlier build.
 *
 * `CREATE TABLE IF NOT EXISTS` above is a no-op once the table exists, so any
 * column added later has to be applied here too or existing installs keep the
 * old shape. SQLite has no `ADD COLUMN IF NOT EXISTS`, hence the PRAGMA check.
 */
const migrate = (db: SQLiteDatabase): void => {
  const hasColumn = (table: string, column: string) =>
    db.getAllSync<{ name: string }>(`PRAGMA table_info(${table})`)
      .some((c) => c.name === column);

  // Added when the queue became per-account: rows written before this stay
  // NULL until their owner can be verified. They are excluded from sync.
  if (!hasColumn('offline_queue', 'user_id')) {
    db.execSync(`ALTER TABLE offline_queue ADD COLUMN user_id TEXT`);
  }

  // The server's own rejection reason, kept so a failed row can explain
  // itself. Without these the failure surface could only say "N changes
  // failed" — the cashier had no way to tell a sold-out product from a
  // duplicate shift, and no basis for choosing retry over discard.
  if (!hasColumn('offline_queue', 'last_status')) {
    db.execSync(`ALTER TABLE offline_queue ADD COLUMN last_status INTEGER`);
  }
  if (!hasColumn('offline_queue', 'last_error')) {
    db.execSync(`ALTER TABLE offline_queue ADD COLUMN last_error TEXT`);
  }

  // Dedicated, indexed column for exact barcode lookups at the till — the
  // rest of a product's fields live only in `payload` (see the table's own
  // comment above), but a scan needs a direct lookup rather than a LIKE scan
  // over `search_blob`, so this one field gets pulled out on its own.
  if (!hasColumn('product_cache', 'barcode')) {
    db.execSync(`ALTER TABLE product_cache ADD COLUMN barcode TEXT`);
  }
  db.execSync(`CREATE INDEX IF NOT EXISTS idx_product_cache_barcode ON product_cache(shop_id, barcode)`);

  // Links a queued write back to the local-first sale it belongs to, so
  // processQueue can resolve/fail that specific row in `local_sales` once the
  // server answers (see utils/localSales.ts). NULL for every other kind of
  // queued write.
  if (!hasColumn('offline_queue', 'local_sale_id')) {
    db.execSync(`ALTER TABLE offline_queue ADD COLUMN local_sale_id TEXT`);
  }
};

export const initOfflineDb = (): void => {
  if (Platform.OS === 'web' && typeof window === 'undefined') {
    _available = false;
    return;
  }
  try {
    const db = getDb();
    // product_cache is a local mirror of the shop's catalogue so the till can
    // find a product by typing instead of asking the server. The POS used to
    // search server-side, ten results per page: a network round trip per
    // keystroke burst on Kenyan mobile data, twenty pages to browse a 200-SKU
    // shop, and offline a term the cashier had never searched before returned
    // nothing at all — the offline promise failed at the counter, which is
    // where it has to hold. `search_blob` is a lowercased name + category +
    // description + SKU (product-level and per-variant) for one LIKE scan;
    // `payload` is the full Product JSON so the cart, variant picker, and
    // promotions behave identically online and off.
    db.execSync(`
      CREATE TABLE IF NOT EXISTS offline_queue (
        id TEXT PRIMARY KEY,
        user_id TEXT,
        idempotency_key TEXT UNIQUE NOT NULL,
        method TEXT NOT NULL,
        url TEXT NOT NULL,
        body TEXT,
        attempts INTEGER NOT NULL DEFAULT 0,
        max_attempts INTEGER NOT NULL DEFAULT 5,
        next_attempt_at INTEGER NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending',
        created_at INTEGER NOT NULL,
        last_status INTEGER,
        last_error TEXT
      );
      CREATE INDEX IF NOT EXISTS idx_queue_ready
        ON offline_queue(status, user_id, next_attempt_at);

      CREATE TABLE IF NOT EXISTS shop_subscription_deadline (
        shop_id TEXT PRIMARY KEY,
        expires_at TEXT
      );

      CREATE TABLE IF NOT EXISTS receipt_branding (
        shop_id TEXT PRIMARY KEY,
        payload TEXT NOT NULL,
        logo_source TEXT NOT NULL,
        logo_data TEXT
      );

      CREATE TABLE IF NOT EXISTS ai_insight_cache (
        shop_id TEXT NOT NULL,
        date TEXT NOT NULL,
        summary TEXT NOT NULL,
        priority TEXT NOT NULL,
        actions TEXT NOT NULL,
        health INTEGER NOT NULL,
        snapshot TEXT NOT NULL,
        cached_at INTEGER NOT NULL,
        PRIMARY KEY (shop_id, date)
      );
      CREATE INDEX IF NOT EXISTS idx_insight_shop_date
        ON ai_insight_cache(shop_id, date);

      CREATE TABLE IF NOT EXISTS product_cache (
        id TEXT PRIMARY KEY,
        shop_id TEXT NOT NULL,
        name TEXT NOT NULL,
        search_blob TEXT NOT NULL,
        category TEXT,
        payload TEXT NOT NULL,
        synced_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_product_cache_shop
        ON product_cache(shop_id, name);
      CREATE INDEX IF NOT EXISTS idx_product_cache_search
        ON product_cache(shop_id, search_blob);

      -- A sale exactly as the till recorded it, written the instant "Sell" is
      -- tapped — before, and independent of, whatever the network is doing.
      -- id is the client-generated sale id, reused as the offline_queue row's
      -- idempotency key, so this row and its queued write are two views of
      -- the same intent. See utils/localSales.ts.
      CREATE TABLE IF NOT EXISTS local_sales (
        id TEXT PRIMARY KEY,
        shop_id TEXT NOT NULL,
        user_id TEXT,
        payload TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pending_sync',
        last_error TEXT,
        created_at INTEGER NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_local_sales_shop
        ON local_sales(shop_id, created_at);
    `);
    migrate(db);
  } catch (err) {
    _available = false;
    _db = null;
    console.warn('[offlineDb] SQLite unavailable — offline queue disabled:', err);
  }
};
