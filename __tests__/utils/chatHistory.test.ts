import { useInfiniteQuery } from '@tanstack/react-query';
import { useConversationHistory, useConversationMessages } from '@/hooks/useAiChat';

jest.mock('@tanstack/react-query', () => ({ useInfiniteQuery: jest.fn() }));
jest.mock('@/services/aiChat', () => ({}));

test('history keeps the newest conversation active while revealing older pages', () => {
  useConversationHistory(true);
  const options = (useInfiniteQuery as jest.Mock).mock.calls[0][0];
  const first = { data: [{ _id: 'new' }], pagination: { page: 1, pages: 2, total: 2 } };
  const last = { data: [{ _id: 'old' }], pagination: { page: 2, pages: 2, total: 2 } };
  expect(options.getNextPageParam(first)).toBe(2);
  expect(options.getNextPageParam(last)).toBeUndefined();
  expect(options.select({ pages: [first, last] })).toEqual({
    latest: first.data[0], conversations: [...first.data, ...last.data], totalConversations: 2,
  });
});

test('earlier messages appear before recent ones without duplicating a boundary message', () => {
  useConversationMessages('thread');
  const options = (useInfiniteQuery as jest.Mock).mock.calls[0][0];
  const page = (...ids: string[]) => ({ data: { messages: ids.map(_id => ({ _id })) } });
  const result = options.select({ pages: [page('b', 'c'), page('a', 'b')] });
  expect(result.data.messages).toEqual(page('a', 'b', 'c').data.messages);
});
