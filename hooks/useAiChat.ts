import { useMutation, useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { getConversations, getConversation, sendChatMessage, archiveConversation } from '@/services/aiChat';

const CONVERSATIONS_KEY = ['aiChat', 'conversations'] as const;
const conversationKey = (id: string) => ['aiChat', 'conversation', id] as const;

type Page = { pagination: { page: number; pages: number } };

function nextPage(last: Page) {
  return last.pagination.page < last.pagination.pages ? last.pagination.page + 1 : undefined;
}

export const useConversationHistory = (enabled: boolean) =>
  useInfiniteQuery({
    queryKey: [...CONVERSATIONS_KEY, 'pages'],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => getConversations({ page: pageParam, limit: 50 }),
    getNextPageParam: nextPage,
    enabled,
    select: ({ pages }) => ({
      conversations: Array.from(new Map(pages.flatMap(page => page.data).map(row => [row._id, row])).values()),
      latest: pages[0].data[0] ?? null,
      totalConversations: pages[0].pagination.total,
    }),
  });

export const useConversationMessages = (conversationId: string | undefined) =>
  useInfiniteQuery({
    queryKey: [...conversationKey(conversationId ?? 'none'), 'pages'],
    initialPageParam: 1,
    queryFn: ({ pageParam }) => getConversation(conversationId!, { page: pageParam }),
    getNextPageParam: nextPage,
    enabled: !!conversationId,
    select: ({ pages }) => ({
      ...pages[0],
      data: {
        ...pages[0].data,
        messages: Array.from(new Map(pages.slice().reverse().flatMap(page => page.data.messages).map(row => [row._id, row])).values()),
      },
    }),
  });
/**
 * Sends one message. The server returns only the model's turn (not an echo
 * of the user's own message) — the composer is responsible for showing an
 * optimistic local user bubble until this resolves and the thread refetches.
 */
export const useSendChatMessage = (conversationId: string | undefined) => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (message: string) => sendChatMessage({ conversationId, message }),
    onSuccess: (response) => {
      const newConversationId = response.data.conversationId;
      queryClient.invalidateQueries({ queryKey: conversationKey(newConversationId) });
      queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
    },
  });
};

/** Soft-deletes (archives) a conversation and drops it from the list/detail caches. */
export const useArchiveConversation = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (id: string) => archiveConversation(id),
    onSuccess: (_data, id) => {
      queryClient.invalidateQueries({ queryKey: CONVERSATIONS_KEY });
      queryClient.removeQueries({ queryKey: conversationKey(id) });
    },
  });
};
