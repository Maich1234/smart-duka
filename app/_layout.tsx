import React, { useEffect, useCallback, useRef, useState } from 'react';
import { Stack, router, useSegments } from 'expo-router';
import { AppState } from 'react-native';
import { GestureHandlerRootView } from 'react-native-gesture-handler';
import { KeyboardProvider } from 'react-native-keyboard-controller';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { useFonts } from 'expo-font';
import * as SplashScreen from 'expo-splash-screen';
import Constants from 'expo-constants';
import { PostHogProvider } from 'posthog-react-native';
// Subpath imports so Metro bundles only these three weights, not all 18 Inter fonts.
import { Inter_400Regular } from '@expo-google-fonts/inter/400Regular';
import { Inter_600SemiBold } from '@expo-google-fonts/inter/600SemiBold';
import { Inter_700Bold } from '@expo-google-fonts/inter/700Bold';
import { QueryClient, useQueryClient } from '@tanstack/react-query';
import { PersistQueryClientProvider } from '@tanstack/react-query-persist-client';
import { createAsyncStoragePersister } from '@tanstack/query-async-storage-persister';
import AsyncStorage from '@react-native-async-storage/async-storage';
import NetInfo from '@react-native-community/netinfo';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { AlertProvider, useAlert } from '@/context/AlertContext';
import { ProductAnalytics } from '@/components/ProductAnalytics';
import { OfflineIndicator } from '@/components/ui/OfflineIndicator';
import { useAuthStore, type AuthState } from '@/store/authStore';
import { getProfile } from '@/services/auth';
import { onForegroundMessage, onNotificationOpened, onTokenRefresh } from '@/services/notifications';
import { initOfflineDb, isOfflineDbAvailable } from '@/utils/offlineDb';
import { PRODUCT_CACHE_STALE_MS, syncProductCache } from '@/utils/productCache';
import { setupOfflineListener } from '@/utils/offlineManager';
import { processQueue } from '@/utils/offlineQueue';
import { onLocalSaleSynced } from '@/utils/localSales';
import { getDeviceId } from '@/utils/deviceId';
import { getProducts } from '@/services/products';
import { getShopConfig } from '@/services/shop';
import { getPaymentStatus } from '@/services/paymentConfig';
import { ErrorBoundary } from '@/components/ui/ErrorBoundary';
import { posthog, posthogLog } from '@/services/posthog';

// Initialise SQLite queue DB synchronously before any React render
initOfflineDb();
// Wire up NetInfo → React Query online state + queue flush on reconnect
setupOfflineListener();

void SplashScreen.preventAutoHideAsync().catch(() => {});
SplashScreen.setOptions({ duration: 300, fade: true });

export const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      // 6 hours in-memory GC — enough for an 8-hour shift without memory bloat.
      gcTime: 1000 * 60 * 60 * 6,
      // POS data (stock levels, sales) changes with every transaction.
      // 1 minute gives a reasonable background-refetch cadence without
      // hammering the API on every re-render.
      staleTime: 1000 * 60 * 1,
      retry: 1,
    },
  },
});

// A sale can sync from triggers PosScreen never sees — a NetInfo reconnect,
// the periodic backoff retry, or an AppState foreground, all in
// offlineManager.ts — not just from PosScreen's own mount-time subscription.
// Without this, syncing while e.g. the owner dashboard is the only mounted
// screen leaves mySales/products/myCommission stale until something else
// happens to re-observe them. Registered once, here at module scope
// (matches setupOfflineListener's own never-unsubscribed listeners below) —
// this file is the one place that already owns both `queryClient` and the
// app's lifetime.
onLocalSaleSynced(() => {
  queryClient.invalidateQueries({ queryKey: ['mySales'] });
  queryClient.invalidateQueries({ queryKey: ['products'] });
  queryClient.invalidateQueries({ queryKey: ['myCommission'] });
});

// Only what a cashier needs to keep *transacting* through a connection drop.
// Everything else (sales history, reports, analytics, staff, purchases,
// expenses, notifications, AI threads) is server-side history that refetches
// on reconnect — persisting it meant JSON.stringify-ing an ever-growing cache
// on the JS thread every few seconds, which is what made the app degrade the
// longer a shift ran.
const PERSISTED_QUERY_KEYS = new Set([
  'products',
  'productCategories',
  'shopConfig',
  'paymentStatus',
  'subscription',
]);

const asyncStoragePersister = createAsyncStoragePersister({
  storage: AsyncStorage,
  key: 'dukana.cache',
  // 10s, not 3s: this serialises on the JS thread, competing with the till for
  // frames. The dehydrate filter above keeps the payload small enough that a
  // longer window risks very little.
  throttleTime: 10_000,
  // Hard cap: ~4 MB of JSON. Keeps the serialised cache manageable on
  // low-storage Android devices (2 GB RAM, 16 GB ROM tier).
  // If the cap is hit, React Query drops the least-recently-used queries first.
  serialize: (data) => {
    const json = JSON.stringify(data);
    // ~4 MB safety valve — if serialised cache exceeds this, clear persisted
    // cache so the app never fills up small-storage devices.
    if (json.length > 4 * 1024 * 1024) {
      AsyncStorage.removeItem('dukana.cache').catch(() => {});
      return '{}';
    }
    return json;
  },
  deserialize: (str) => {
    try { return JSON.parse(str); } catch { return {}; }
  },
});

// Proactively caches data that staff need to work offline.
// Runs once on mount (if online) and again whenever connectivity is restored.
// React Query's AsyncStorage persister keeps these payloads across app restarts,
// so users who opened the app while online can work through a connection drop.
function CriticalDataPrefetch() {
  const queryClient = useQueryClient();
  const user = useAuthStore((s: AuthState) => s.user);

  const prefetch = useCallback(async () => {
    if (!user) return;
    // Products: first page. Must fetch exactly what the sales/inventory
    // screens fetch — it shares their cache entry, so a different limit here
    // makes the visible list flip sizes every time a prefetch lands. Those
    // screens page by scrolling now, so this warms the infinite entry; a
    // prefetchQuery would write the wrong shape into the same key.
    queryClient.prefetchInfiniteQuery({
      queryKey: ['products', 'paged', ''],
      queryFn: ({ pageParam }) => getProducts({ search: '', page: pageParam, limit: 10 }),
      initialPageParam: 1,
      getNextPageParam: () => undefined,
      staleTime: 1000 * 60 * 2,
    });
    const shopId = user.shop?._id;
    if (shopId && isOfflineDbAvailable()) {
      void queryClient.prefetchQuery({
        queryKey: ['productCacheSync', shopId],
        queryFn: async () => {
          const count = await syncProductCache(shopId);
          await queryClient.invalidateQueries({ queryKey: ['productCache', shopId] });
          return count;
        },
        staleTime: PRODUCT_CACHE_STALE_MS,
      });
    }
    // Shop config: receipt header, logo, motto, thank-you note.
    queryClient.prefetchQuery({
      queryKey: ['shopConfig'],
      queryFn: getShopConfig,
      staleTime: 1000 * 60 * 10,
    });
    // Payment config: whether M-Pesa is active (affects checkout UI).
    queryClient.prefetchQuery({
      queryKey: ['paymentStatus'],
      queryFn: getPaymentStatus,
      staleTime: 1000 * 60 * 10,
    });
  }, [queryClient, user]);

  useEffect(() => {
    // Prefetch on mount if already online.
    NetInfo.fetch().then(state => {
      if (state.isConnected && state.isInternetReachable !== false) prefetch();
    });

    // Re-prefetch whenever connectivity is restored (covers the case where the
    // app was launched offline and the user later connects).
    const unsubscribe = NetInfo.addEventListener(state => {
      if (state.isConnected && state.isInternetReachable !== false) prefetch();
    });
    return unsubscribe;
  }, [prefetch]);

  return null;
}

// A superseded device (another login elsewhere) or a genuinely dead refresh
// token gets a bounded chance to flush its offline queue before logging out,
// so any sales made just before the cutover still sync instead of being lost.
const QUEUE_FLUSH_TIMEOUT_MS = 8000;
const withTimeout = (p: Promise<unknown>, ms: number) =>
  Promise.race([p, new Promise((resolve) => setTimeout(resolve, ms))]);

// Watches the sessionExpiredReason flag set by the 401 interceptor (or a
// force-logout push). Shows a toast tailored to why the user is being
// logged out, then calls logout() after a short delay so they can read it.
function SessionExpiredHandler() {
  const { toast } = useAlert();
  const { logout: storeLogout } = useAuth();
  const sessionExpiredReason = useAuthStore((s: AuthState) => s.sessionExpiredReason);
  const clearSessionExpired = useAuthStore((s: AuthState) => s.clearSessionExpired);

  useEffect(() => {
    if (!sessionExpiredReason) return;


    const revokedElsewhere = sessionExpiredReason === 'revoked_elsewhere';
    toast({
      type: 'warning',
      message: revokedElsewhere
        ? 'Your account was signed in on another device. Pending changes stay on this device until they can sync. Sign in again to continue.'
        : 'Your session has expired. Please sign in again.',
      duration: revokedElsewhere ? 5000 : 3000,
    });

    let cancelled = false;
    (async () => {
      if (revokedElsewhere) {
        // Best-effort final sync — bounded so a dead connection can't hang
        // the logout indefinitely.
        await withTimeout(processQueue(), QUEUE_FLUSH_TIMEOUT_MS).catch(() => {});
      }
      // Give the toast a moment to render before navigating away.
      await new Promise((resolve) => setTimeout(resolve, 1200));
      if (!cancelled) {
        clearSessionExpired();
        storeLogout();
      }
    })();

    return () => {
      cancelled = true;
    };
    // All three deps are stable — toast and AuthContext's logout are
    // useCallback'd, clearSessionExpired is a zustand action — so declaring
    // them keeps this firing only on an actual session-expiry transition.
  }, [sessionExpiredReason, clearSessionExpired, storeLogout, toast]);

  return null;
}

// Refreshes potentially-stale data when the app returns from a long stay in
// the background. Deliberately does NOT touch navigation — wherever the user
// was (mid-sale in the POS, a drilled-down report, an open form) they must
// land back exactly there; only the underlying data gets a refetch.
//  - Signed-out users are skipped — there's no session data to go stale.
//  - Short background stints (quick app switches, Android's Google Password
//    Manager sheet and system permission dialogs briefly backgrounding the
//    app) don't count; only a genuinely long absence invalidates the cache.
// An actually-invalid session is still caught the normal way: the refetches
// below hit the API, a 401 flows through the axios interceptor, and
// SessionExpiredHandler takes it from there — this file never has to
// second-guess session validity itself.
const RESUME_REFRESH_AFTER_MS = 5 * 60 * 1000;

function AppResumeHandler() {
  const backgroundedAtRef = useRef<number | null>(null);
  const queryClient = useQueryClient();

  useEffect(() => {
    const sub = AppState.addEventListener('change', (nextState) => {
      if (nextState === 'background') {
        backgroundedAtRef.current ??= Date.now();
        return;
      }
      // iOS can resume via background → inactive → active, so a recorded
      // background timestamp (not the previous state) is what marks a resume.
      if (nextState !== 'active') return;
      const backgroundedAt = backgroundedAtRef.current;
      backgroundedAtRef.current = null;
      if (backgroundedAt === null || Date.now() - backgroundedAt < RESUME_REFRESH_AFTER_MS) return;
      if (!useAuthStore.getState().user) return;
      // Default refetchType 'active' only refetches currently-mounted
      // queries — screens not on-screen just get marked stale, refetching
      // lazily next time they mount, rather than firing needless requests.
      queryClient.invalidateQueries();
    });
    return () => sub.remove();
  }, [queryClient]);

  return null;
}

function PostHogRoot({ children }: { children: React.ReactNode }) {
  if (!posthog) return <>{children}</>;
  return <PostHogProvider client={posthog}>{children}</PostHogProvider>;
}

function NotificationListener() {
  const { alert } = useAlert();
  const queryClient = useQueryClient();
  const isLoading = useAuthStore((state) => state.isLoading);

  const user = useAuthStore((state) => state.user);
  const [group] = useSegments();
  const [pendingRecipient, setPendingRecipient] = useState<string>();

  const queueInbox = useCallback((data?: Record<string, string>) => {
    if (data?.recipientId && data.type !== 'force_logout') {
      setPendingRecipient(data.recipientId);
    }
  }, []);

  useEffect(() => onNotificationOpened(queueInbox), [queueInbox]);

  useEffect(() => {
    if (!pendingRecipient || isLoading || !user) return;
    const roleGroup = user.role === 'staff' ? '(staff)' : '(owner)';
    if (group !== roleGroup) return;

    // Splash has handed off to the authenticated navigator. A push before
    // that point can be replaced by the startup redirect to the dashboard.
    setPendingRecipient(undefined);
    if (pendingRecipient !== user._id) return;
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
    router.navigate(user.role === 'staff' ? '/(staff)/notifications' : '/(owner)/notifications');
  }, [group, isLoading, pendingRecipient, queryClient, user]);

  useEffect(() => {
    if (isLoading) return;
    const isRecipient = (data?: Record<string, string>) => {
      const user = useAuthStore.getState().user;
      return !!user && data?.recipientId === user._id;
    };
    const unsubscribeForeground = onForegroundMessage(({ data }) => {
      if (!isRecipient(data)) return;
      if (data?.type === 'force_logout') {
        const generation = useAuthStore.getState().sessionGeneration;
        void getDeviceId().then((ownId) => {
          if (data.deviceId === ownId && isRecipient(data) && useAuthStore.getState().sessionGeneration === generation) {
            void getProfile().catch(() => {});
          }
        }).catch(() => {});
        return;
      }
      void queryClient.invalidateQueries({ queryKey: ['notifications'] });
      alert({
        type: 'info',
        title: 'New notification',
        buttons: [
          { label: 'Dismiss', variant: 'ghost' },
          { label: 'Open inbox', onPress: () => queueInbox(data) },
        ],
      });
    });
    return unsubscribeForeground;
  }, [alert, isLoading, queryClient, queueInbox]);

  return null;
}

export default function RootLayout() {
  const [fontsLoaded, fontError] = useFonts({
    Inter_400Regular,
    Inter_600SemiBold,
    Inter_700Bold,
    ComfortaaBold: require('@/assets/fonts/Comfortaa-Bold.ttf'),
  });

  useEffect(() => {
    if (fontsLoaded || fontError) {
      const frame = requestAnimationFrame(() => { void SplashScreen.hideAsync().catch(() => {}); });
      return () => cancelAnimationFrame(frame);
    }
  }, [fontsLoaded, fontError]);

  useEffect(() => {
    const unsubscribe = onTokenRefresh();
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (fontsLoaded || fontError) {
      posthogLog.info('application interface ready', {
        font_load_status: fontError ? 'fallback' : 'loaded',
      });
    }
  }, [fontsLoaded, fontError]);

  if (!fontsLoaded && !fontError) return null;

  return (
    <PersistQueryClientProvider
      client={queryClient}
      persistOptions={{
        persister: asyncStoragePersister,
        // Persist for 8 hours — one business shift. Expired cache is
        // dropped on startup so stale data never surfaces after overnight.
        maxAge: 1000 * 60 * 60 * 8,
        // Discards the whole persisted cache when the app updates. Without a
        // buster, a release that changes a response shape rehydrates the old
        // shape into the new screens and renders undefined fields.
        buster: Constants.expoConfig?.version ?? 'dev',
        dehydrateOptions: {
          shouldDehydrateQuery: (query) =>
            query.state.status === 'success' &&
            PERSISTED_QUERY_KEYS.has(query.queryKey[0] as string),
        },
      }}
    >
      <PostHogRoot>
        <GestureHandlerRootView style={{ flex: 1 }}>
          <KeyboardProvider>
            <SafeAreaProvider>
              <AlertProvider>
                <AuthProvider>
                  <ErrorBoundary>
                    <Stack screenOptions={{ headerShown: false }}>
                      <Stack.Screen name="index" options={{ animation: 'none', contentStyle: { backgroundColor: '#004B39' } }} />
                      <Stack.Screen name="splash" options={{ animation: 'none' }} />
                      <Stack.Screen name="(onboarding)" options={{ animation: 'fade' }} />
                      <Stack.Screen name="(auth)" />
                      <Stack.Screen name="(owner)" />
                      <Stack.Screen name="(staff)" />
                      <Stack.Screen name="(public)" />
                    </Stack>
                    <ProductAnalytics />
                    <OfflineIndicator />
                    <CriticalDataPrefetch />
                    <AppResumeHandler />
                    <NotificationListener />
                    <SessionExpiredHandler />
                  </ErrorBoundary>
                </AuthProvider>
              </AlertProvider>
            </SafeAreaProvider>
          </KeyboardProvider>
        </GestureHandlerRootView>
      </PostHogRoot>
    </PersistQueryClientProvider>
  );
}
