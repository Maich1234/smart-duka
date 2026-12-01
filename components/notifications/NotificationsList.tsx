import React, { useCallback, useState } from 'react';
import { View, Text, StyleSheet, RefreshControl } from 'react-native';
import { FlashList } from '@shopify/flash-list';
import Ionicons from '@expo/vector-icons/Ionicons';
import { useInfiniteQuery, useQueryClient, useMutation, useMutationState } from '@tanstack/react-query';
import { useTabBarHeight } from '@/hooks/useTabBarHeight';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { EmptyState } from '@/components/ui/EmptyState';
import { ListSkeleton } from '@/components/ui/ListSkeleton';
import { NotificationDetailSheet } from './NotificationDetailSheet';
import { iconForType, subscriptionNotice } from './notificationMeta';
import {
  getNotifications,
  markNotificationRead,
  markAllNotificationsRead,
  type AppNotification,
} from '@/services/notificationInbox';
import { haptics } from '@/utils/haptics';
import { useAlert } from '@/context/AlertContext';
import { formatRelativeTime } from '@/utils/formatters';
import { Colors } from '@/constants/Colors';
import { Typography } from '@/constants/Typography';
import { Spacing } from '@/constants/Spacing';

interface NotificationRowProps {
  item: AppNotification;
  onPress: (item: AppNotification) => void;
}

// Extracted and memoized so re-rendering the list (a mark-all-read mutation,
// a page loading in) doesn't re-run every row's icon lookup and layout — the
// inline renderItem this replaced also handed FlashList a fresh onPress
// closure per item per render, defeating memoization before it could help.
const NotificationRowComponent: React.FC<NotificationRowProps> = ({ item, onPress }) => {
  const status = subscriptionNotice(item.type);
  const title = status?.title ?? item.title;
  const handlePress = useCallback(() => onPress(item), [item, onPress]);

  return (
    <AnimatedPressable
      style={[styles.row, !item.read && styles.rowUnread]}
      onPress={handlePress}
      accessibilityRole="button"
      accessibilityLabel={item.read ? title : `Unread, ${title}`}
    >
      <View style={[styles.iconWrap, !item.read && styles.iconWrapUnread]}>
        <Ionicons
          name={iconForType(item.type)}
          size={18}
          color={item.read ? Colors.textTertiary : Colors.primary}
        />
      </View>
      <View style={styles.body}>
        <View style={styles.titleRow}>
          <Text style={[styles.title, !item.read && styles.titleUnread]} numberOfLines={1}>
            {title}
          </Text>
          {!item.read && <View style={styles.dot} />}
        </View>
        <Text style={styles.text} numberOfLines={2}>{status?.body ?? item.body}</Text>
        <Text style={styles.time}>{formatRelativeTime(item.createdAt)}</Text>
      </View>
    </AnimatedPressable>
  );
};

const NotificationRow = React.memo(NotificationRowComponent);

/** Shared inbox UI rendered by both the owner and staff Notifications screens. */
export const NotificationsList: React.FC = () => {
  const tabBarHeight = useTabBarHeight();
  const queryClient = useQueryClient();
  const { toast } = useAlert();
  // Kept separate from `detailVisible` so the sheet still has content to
  // render while it slides out (same pattern as SaleDetailsModal).
  const [selected, setSelected] = useState<AppNotification | null>(null);
  const [detailVisible, setDetailVisible] = useState(false);

  const { data, isLoading, isError, isRefetching, refetch, fetchNextPage, hasNextPage } = useInfiniteQuery({
    queryKey: ['notifications'],
    queryFn: ({ pageParam = 1 }) => getNotifications({ page: pageParam as number, limit: 20 }),
    getNextPageParam: (last) => (last.pagination.page < last.pagination.pages ? last.pagination.page + 1 : undefined),
    initialPageParam: 1,
  });

  const pendingReadIds = useMutationState({
    filters: { mutationKey: ['notifications', 'markRead'], status: 'pending' },
    select: (mutation) => mutation.state.variables,
  });
  const pendingMarkAll = useMutationState({
    filters: { mutationKey: ['notifications', 'markAllRead'], status: 'pending' },
  });
  const items = data?.pages.flatMap((page) =>
    page.data.map((item) =>
      !item.read && (pendingMarkAll.length > 0 || pendingReadIds.includes(item._id))
        ? { ...item, read: true }
        : item,
    ),
  ) ?? [];
  const unreadCount = items.filter((item) => !item.read).length;

  const confirmRead = async (matches: (item: AppNotification) => boolean) => {
    await queryClient.cancelQueries({ queryKey: ['notifications'], exact: true });
    const readAt = new Date().toISOString();
    queryClient.setQueryData(['notifications'], (old: typeof data) =>
      old && {
        ...old,
        pages: old.pages.map((page) => ({
          ...page,
          data: page.data.map((item) => !item.read && matches(item) ? { ...item, read: true, readAt } : item),
        })),
      },
    );
  };
  const reconcile = () => {
    void queryClient.invalidateQueries({ queryKey: ['notifications'] });
  };

  const markReadMutation = useMutation({
    mutationKey: ['notifications', 'markRead'],
    mutationFn: markNotificationRead,
    onSuccess: (_result, id) => confirmRead((item) => item._id === id),
    onError: () => toast({ type: 'error', message: 'Could not mark notification as read' }),
    onSettled: reconcile,
  });

  const markAllReadMutation = useMutation({
    mutationKey: ['notifications', 'markAllRead'],
    mutationFn: markAllNotificationsRead,
    onMutate: () => new Set(data?.pages.flatMap((page) => page.data.map((item) => item._id))),
    onSuccess: (_result, _vars, knownIds) => confirmRead((item) => knownIds?.has(item._id) ?? false),
    onError: () => toast({ type: 'error', message: 'Could not mark all notifications as read' }),
    onSettled: reconcile,
  });

  // Opening the full text is the primary action; marking it read is a
  // side-effect of having read it. Doing only the latter (the old behaviour)
  // made a tap look like it destroyed the thing the user wanted to read,
  // since list rows clamp the title to one line and the body to two.
  // Stable identity so NotificationRow's own memoization isn't defeated by a
  // fresh function every render — TanStack Query's `mutate` is itself stable
  // across renders, so depending on the whole mutation object (which isn't)
  // would recreate this every render for no reason.
  const onPressItem = useCallback(
    (item: AppNotification) => {
      haptics.light();
      setSelected(item);
      setDetailVisible(true);
      if (!item.read) markReadMutation.mutate(item._id);
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [markReadMutation.mutate]
  );

  if (isLoading) return <ListSkeleton rows={7} label="Loading notifications" />;

  return (
    <View style={styles.container}>
      {(unreadCount > 0 || markAllReadMutation.isPending) && (
        <AnimatedPressable
          style={[styles.markAllRow, markAllReadMutation.isPending && styles.markAllRowDisabled]}
          disabled={markAllReadMutation.isPending}
          onPress={() => {
            haptics.medium();
            markAllReadMutation.mutate();
          }}
          accessibilityRole="button"
          accessibilityLabel={markAllReadMutation.isPending ? 'Marking notifications as read' : `Mark all as read. ${unreadCount} unread`}
          accessibilityState={{ disabled: markAllReadMutation.isPending, busy: markAllReadMutation.isPending }}
        >
          <Text style={styles.markAllText}>
            {markAllReadMutation.isPending ? 'Marking...' : 'Mark all as read'}
          </Text>
          {!markAllReadMutation.isPending && <Text style={styles.unreadCountText}>{unreadCount} unread</Text>}
        </AnimatedPressable>
      )}
      <FlashList
        data={items}
        keyExtractor={(item) => item._id}
        showsVerticalScrollIndicator={false}
        onEndReached={() => hasNextPage && fetchNextPage()}
        onEndReachedThreshold={0.4}
        contentContainerStyle={{ paddingBottom: tabBarHeight + Spacing.xl, paddingHorizontal: Spacing.md, paddingTop: Spacing.sm }}
        refreshControl={<RefreshControl refreshing={isRefetching} onRefresh={() => { void refetch(); }} tintColor={Colors.primary} />}
        ListEmptyComponent={isError
          ? <EmptyState title="Could not load notifications" actionLabel="Try again" onAction={() => { void refetch(); }} />
          : <EmptyState title="No notifications yet" subtitle="Alerts and updates will show up here." />}
        renderItem={({ item }) => <NotificationRow item={item} onPress={onPressItem} />}
      />
      <NotificationDetailSheet
        visible={detailVisible}
        onClose={() => setDetailVisible(false)}
        notification={selected}
      />
    </View>
  );
};

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: Colors.background },
  markAllRow: {
    flexDirection: 'row',
    flexWrap: 'wrap',
    gap: Spacing.xs,
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.md,
    paddingVertical: Spacing.sm,
    backgroundColor: Colors.surface,
    borderBottomWidth: 1,
    borderBottomColor: Colors.divider,
  },
  markAllRowDisabled: {
    opacity: 0.5,
  },
  markAllText: {
    color: Colors.primary,
    fontSize: Typography.size.small,
    fontFamily: Typography.fontFamilySemiBold,
  },
  unreadCountText: {
    color: Colors.textTertiary,
    fontSize: Typography.size.caption,
    fontFamily: Typography.fontFamily,
  },
  row: {
    flexDirection: 'row',
    gap: Spacing.sm,
    backgroundColor: Colors.surface,
    borderRadius: 14,
    borderWidth: 1,
    borderColor: Colors.border,
    padding: Spacing.sm,
    marginBottom: Spacing.sm,
  },
  rowUnread: {
    borderColor: Colors.primaryLight,
    backgroundColor: Colors.primarySubtle,
  },
  iconWrap: {
    width: 36,
    height: 36,
    borderRadius: 11,
    backgroundColor: Colors.background,
    alignItems: 'center',
    justifyContent: 'center',
  },
  iconWrapUnread: {
    backgroundColor: Colors.surface,
  },
  body: { flex: 1 },
  titleRow: { flexDirection: 'row', alignItems: 'center', gap: 6 },
  title: {
    flex: 1,
    color: Colors.textSecondary,
    fontSize: Typography.size.small,
    fontFamily: Typography.fontFamilySemiBold,
  },
  titleUnread: { color: Colors.textPrimary },
  dot: {
    width: 7,
    height: 7,
    borderRadius: 4,
    backgroundColor: Colors.primary,
  },
  text: {
    color: Colors.textSecondary,
    fontSize: Typography.size.caption,
    lineHeight: Typography.lineHeight.caption,
    fontFamily: Typography.fontFamily,
    marginTop: 2,
  },
  time: {
    color: Colors.textTertiary,
    fontSize: 11,
    fontFamily: Typography.fontFamily,
    marginTop: 4,
  },
});
