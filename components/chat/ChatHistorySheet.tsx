import React from 'react';
import { View, Text, StyleSheet, FlatList } from 'react-native';
import Ionicons from '@expo/vector-icons/Ionicons';
import { AnimatedPressable } from '@/components/ui/AnimatedPressable';
import { BottomSheet } from '@/components/ui/BottomSheet';
import { EmptyState } from '@/components/ui/EmptyState';
import type { ConversationSummary } from '@/services/aiChat';
import { Colors } from '@/constants/Colors';
import { Typography } from '@/constants/Typography';
import { Spacing } from '@/constants/Spacing';

import { chatTitle, chatTimestamp } from '@/utils/chatLabels';
import { useChatMarks } from '@/hooks/useChatMarks';
import { useAlert } from '@/context/AlertContext';

interface ChatHistorySheetProps {
  visible: boolean;
  conversations: ConversationSummary[];
  activeId?: string;
  loading: boolean;
  failed: boolean;
  hasMore: boolean;
  busy: boolean;
  onMore: () => void;
  onRetry: () => void;
  onClose: () => void;
  onDelete: (id: string) => void;
  onSelect: (id: string) => void;
}

export const ChatHistorySheet: React.FC<ChatHistorySheetProps> = ({
  visible,
  conversations,
  activeId, loading, failed, hasMore, busy, onMore, onRetry,
  onClose,
  onSelect, onDelete,
}) => {
  const [selected, setSelected] = React.useState<string>();
  const { marks, update, ready } = useChatMarks();
  const { toast } = useAlert();
  const close = () => { setSelected(undefined); onClose(); };
  return (
  <BottomSheet visible={visible} onClose={close}>
    <View style={styles.sheet}>
      <Text style={styles.title}>Past conversations</Text>

      {failed && (
        <AnimatedPressable onPress={onRetry} accessibilityRole="button" style={styles.row}>
          <Text style={styles.rowTitle}>Could not load conversations. Tap to retry.</Text>
        </AnimatedPressable>
      )}
      {loading ? <Text style={styles.rowMeta}>Loading conversations…</Text> : conversations.length === 0 ? (
        failed ? null :
        <View style={styles.empty}>
          <EmptyState
            title="No past conversations"
            subtitle="Chats you have with DuQana AI will be listed here."
          />
        </View>
      ) : (
        <FlatList
          data={conversations}
          keyExtractor={(item) => item._id}
          style={styles.list}
          ListFooterComponent={hasMore && !failed ? (
            <AnimatedPressable onPress={onMore} disabled={busy} accessibilityRole="button" style={styles.row}>
              <Text style={styles.rowTitle}>{busy ? 'Loading…' : 'Show older conversations'}</Text>
            </AnimatedPressable>
          ) : undefined}
          renderItem={({ item }) => {
            const isActive = item._id === activeId;
            const title = chatTitle(item.title, item.createdAt);
            const flags = marks[item._id];
            return (
              <View>
              <AnimatedPressable
                onLongPress={() => setSelected(item._id)}
                accessibilityHint="Hold for conversation actions"
                accessibilityActions={[{ name: 'longpress', label: 'Conversation actions' }]}
                onAccessibilityAction={() => setSelected(item._id)}
                onPress={() => {
                  onSelect(item._id);
                  close();
                }}
                style={[styles.row, isActive && styles.rowActive]}
                accessibilityRole="button"
                accessibilityState={{ selected: isActive }}
                accessibilityLabel={title}
              >
                <Ionicons
                  name={isActive ? 'chatbubble' : 'chatbubble-outline'}
                  size={18}
                  color={isActive ? Colors.primary : Colors.textSecondary}
                />
                <View style={styles.rowText}>
                  <Text style={[styles.rowTitle, isActive && styles.rowTitleActive]} numberOfLines={1}>
                    {title}
                  </Text>
                  <Text style={styles.rowMeta}>
                    {chatTimestamp(item.lastMessageAt)} · {item.messageCount} message
                    {item.messageCount === 1 ? '' : 's'}
                  </Text>
                </View>
                {flags?.favourite && <Ionicons accessibilityLabel="Favourite" name="star" size={16} color={Colors.accentDark} />}
                {flags?.important && <Ionicons accessibilityLabel="Important" name="flag" size={16} color={Colors.primaryDark} />}
                {isActive && <Text style={styles.currentTag}>Current</Text>}
              </AnimatedPressable>
              {selected === item._id && (
                <View style={styles.actions}>
                  {(['favourite', 'important'] as const).map(flag => (
                    <AnimatedPressable key={flag} accessibilityRole="button" style={styles.action}
                      disabled={!ready || update.isPending}
                      onPress={() => update.mutate({ id: item._id, flag }, {
                        onSuccess: () => setSelected(undefined),
                        onError: () => toast({ type: 'error', message: 'Could not save your change.' }),
                      })}>
                      <Text style={styles.currentTag}>{flags?.[flag] ? 'Unmark' : 'Mark'} {flag}</Text>
                    </AnimatedPressable>
                  ))}
                  <AnimatedPressable style={styles.action} accessibilityRole="button" onPress={() => { close(); onDelete(item._id); }}>
                    <Text style={{ color: Colors.danger }}>Delete</Text>
                  </AnimatedPressable>
                  <AnimatedPressable style={styles.action} accessibilityRole="button" onPress={() => setSelected(undefined)}>
                    <Text>Cancel</Text>
                  </AnimatedPressable>
                </View>
              )}
              </View>
            );
          }}
        />
      )}
    </View>
  </BottomSheet>
);

};

const styles = StyleSheet.create({
  actions: { flexDirection: 'row', flexWrap: 'wrap', gap: Spacing.sm },
  action: { minHeight: 44, justifyContent: 'center', paddingHorizontal: Spacing.xs },
  sheet: { paddingHorizontal: Spacing.lg, paddingTop: Spacing.md, paddingBottom: Spacing.sm },
  title: {
    fontSize: Typography.size.h3,
    fontFamily: Typography.fontFamilyBold,
    color: Colors.textPrimary,
    marginBottom: Spacing.md,
  },
  list: { maxHeight: 420 },
  empty: { paddingVertical: Spacing.xl },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: Spacing.md,
    paddingVertical: 14,
    paddingHorizontal: Spacing.sm,
    borderRadius: 12,
    minHeight: 56,
  },
  rowActive: { backgroundColor: Colors.primarySubtle },
  rowText: { flex: 1, gap: 3 },
  rowTitle: {
    fontSize: Typography.size.body,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.textPrimary,
  },
  rowTitleActive: { color: Colors.primaryDark },
  rowMeta: {
    fontSize: Typography.size.caption,
    fontFamily: Typography.fontFamily,
    color: Colors.textSecondary,
  },
  currentTag: {
    fontSize: Typography.size.caption,
    fontFamily: Typography.fontFamilySemiBold,
    color: Colors.primary,
  },
});
