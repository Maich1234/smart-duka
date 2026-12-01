import React, { useEffect, useState } from 'react';
import { AppState, Linking, ScrollView, StyleSheet, Switch, View } from 'react-native';
import Animated, { FadeInUp } from 'react-native-reanimated';
import { useTabBarHeight } from '@/hooks/useTabBarHeight';
import { useAlert } from '@/context/AlertContext';
import {
  getNotificationsPreference,
  setNotificationsPreference,
  registerDeviceForNotifications,
  unregisterDeviceFromNotifications,
  type PushRegistrationStatus,
} from '@/services/notifications';
import { SettingsCard, SettingsRow, SettingsRowDivider, SettingsSectionLabel } from '@/components/settings/SettingsRow';
import { Colors } from '@/constants/Colors';
import { Spacing } from '@/constants/Spacing';

/** Push notification preference — distinct from /(owner)/notifications, which is the inbox itself. */
export default function NotificationSettingsScreen() {
  const tabBarHeight = useTabBarHeight();
  const { toast } = useAlert();
  const [enabled, setEnabled] = useState(true);
  const [loading, setLoading] = useState(true);
  const [toggling, setToggling] = useState(false);
  const [status, setStatus] = useState<PushRegistrationStatus>('pending');

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const preference = await getNotificationsPreference();
        if (!active) return;
        setEnabled(preference);
        if (preference) {
          const registration = await registerDeviceForNotifications(false);
          if (active) setStatus(registration);
        }
      } catch {
        if (active) toast({ type: 'error', message: 'Could not read notification settings.' });
      } finally {
        if (active) setLoading(false);
      }
    })();
    const subscription = AppState.addEventListener('change', (state) => {
      if (state !== 'active') return;
      void getNotificationsPreference().then(async (preference) => {
        if (!preference || !active) return;
        const registration = await registerDeviceForNotifications(false);
        if (active) setStatus(registration);
      }).catch(() => {});
    });
    return () => { active = false; subscription.remove(); };
  }, [toast]);

  const connect = async () => {
    setToggling(true);
    setStatus(await registerDeviceForNotifications(false));
    setToggling(false);
  };

  const handleToggle = async (value: boolean) => {
    setToggling(true);
    try {
      await setNotificationsPreference(value);
      setEnabled(value);
      if (value) setStatus(await registerDeviceForNotifications());
      else await unregisterDeviceFromNotifications();
    } catch (error: any) {
      toast({ type: 'error', message: error?.message || 'Could not update the setting' });
    } finally {
      setToggling(false);
    }
  };

  const subtitle = loading || toggling ? 'Checking this device…' : !enabled ? 'Off'
    : status === 'active' ? 'Active on this device'
    : status === 'permission_required' ? 'Allow notifications in device settings'
    : 'Could not register this device';

  return (
    <View style={styles.flex}>
      <ScrollView contentContainerStyle={{ paddingBottom: tabBarHeight + Spacing.xl, paddingTop: Spacing.lg }}>
        <SettingsSectionLabel label="Control what this device gets notified about." />
        <Animated.View entering={FadeInUp.duration(320)}>
          <SettingsCard>
            <SettingsRow
              icon="notifications-outline"
              iconColor="#B45309"
              iconBg="#FEF3C7"
              title="Push Notifications"
              subtitle={subtitle}
              right={
                <Switch
                  accessibilityLabel="Push notifications"
                  accessibilityHint={subtitle}
                  value={enabled}
                  onValueChange={handleToggle}
                  disabled={loading || toggling}
                  trackColor={{ false: Colors.border, true: Colors.primaryLight }}
                  thumbColor={enabled ? Colors.primary : Colors.textTertiary}
                />
              }
            />
            {enabled && !loading && !toggling && status !== 'active' && (
              <>
                <SettingsRowDivider />
                <SettingsRow
                  icon={status === 'permission_required' ? 'settings-outline' : 'refresh-outline'}
                  title={status === 'permission_required' ? 'Open device settings' : 'Retry registration'}
                  onPress={status === 'permission_required'
                    ? () => { void Linking.openSettings().catch(() => toast({ type: 'error', message: 'Could not open device settings.' })); }
                    : () => { void connect(); }}
                />
              </>
            )}
          </SettingsCard>
        </Animated.View>
      </ScrollView>
    </View>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1, backgroundColor: Colors.background },
});
