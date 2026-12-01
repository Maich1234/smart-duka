import React, { useEffect, useRef, useState } from 'react';
import { View, StyleSheet } from 'react-native';
import { WebView, type WebViewMessageEvent, type WebViewNavigation } from 'react-native-webview';
import { router } from 'expo-router';
import { ScreenHeader } from '@/components/ui/ScreenHeader';
import { ErrorState } from '@/components/ui/ErrorState';
import { LoadingState } from '@/components/ui/LoadingState';
import { getWebviewToken } from '@/services/auth';
import { PUBLIC_WEB_URL } from '@/constants/config';
import { Colors } from '@/constants/Colors';

/**
 * Empty native shell (header + back button) hosting the real Setup Guide
 * content from smart-duka-web, loaded via WebView rather than built as more
 * native screens — the guide's explanations and layout live in one place
 * (web) instead of being duplicated across platforms.
 *
 * Auth handoff: mints a short-lived, single-purpose token (GET
 * /setup/status is the only endpoint that accepts it) rather than passing
 * the real session token into the page — see backend utils/webviewToken.js.
 */
const GUIDE_ORIGIN = PUBLIC_WEB_URL === 'https://duqana.co.ke'
  ? 'https://www.duqana.co.ke'
  : PUBLIC_WEB_URL;

const GUIDE_ROUTES = new Set([
  '/(owner)/inventory/new',
  '/(owner)/sales',
  '/(owner)/payments',
  '/(owner)/staff',
]);

function isGuideOrigin(url: string) {
  return /^https:\/\/[^/?#]+/i.exec(url)?.[0] === GUIDE_ORIGIN;
}

export default function SetupGuideScreen() {
  const webViewRef = useRef<WebView<Record<never, never>>>(null);
  const [canGoBack, setCanGoBack] = useState(false);
  const [uri, setUri] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const retry = () => {
    setCanGoBack(false);
    setUri(null);
    setFailed(false);
    setAttempt((current) => current + 1);
  };

  useEffect(() => {
    let cancelled = false;
    getWebviewToken()
      .then(({ token }) => {
        if (!cancelled) setUri(`${GUIDE_ORIGIN}/embed/setup-guide#token=${encodeURIComponent(token)}`);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });
    return () => {
      cancelled = true;
    };
  }, [attempt]);

  const handleBack = () => {
    if (!failed && canGoBack) webViewRef.current?.goBack();
    else router.back();
  };

  const handleMessage = (event: WebViewMessageEvent) => {
    if (event.nativeEvent.url.split(/[?#]/)[0] !== `${GUIDE_ORIGIN}/embed/setup-guide`) return;
    try {
      const message = JSON.parse(event.nativeEvent.data);
      if (message?.type === 'navigate' && GUIDE_ROUTES.has(message.route)) {
        router.replace(message.route as Parameters<typeof router.replace>[0]);
      }
    } catch {
      // Ignore malformed messages rather than crash the screen.
    }
  };

  return (
    <View style={styles.flex}>
      <ScreenHeader title="Setup Guide" onBack={handleBack} />
      {failed ? (
        <ErrorState title="Could not load the setup guide" subtitle="Check your connection and try again." onRetry={retry} />
      ) : uri ? (
        <WebView<Record<never, never>>
          ref={webViewRef}
          source={{ uri }}
          style={styles.flex}
          originWhitelist={['*']}
          setSupportMultipleWindows={false}
          onShouldStartLoadWithRequest={(request) => isGuideOrigin(request.url)}
          onNavigationStateChange={(nav: WebViewNavigation) => setCanGoBack(nav.canGoBack)}
          onMessage={handleMessage}
          onError={() => setFailed(true)}
          onHttpError={({ nativeEvent }) => {
            if (nativeEvent.url.split(/[?#]/)[0] === `${GUIDE_ORIGIN}/embed/setup-guide`) setFailed(true);
          }}
          startInLoadingState
          renderLoading={() => <LoadingState fullscreen />}
        />
      ) : (
        <LoadingState fullscreen />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.surface },
});
