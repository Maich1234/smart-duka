import { chatTimestamp, chatTitle } from '@/utils/chatLabels';
import { useChatMarks } from '@/hooks/useChatMarks';
import { useMutation } from '@tanstack/react-query';
import AsyncStorage from '@react-native-async-storage/async-storage';

jest.mock('@/store/authStore', () => ({ useAuthStore: () => 'owner-shop' }));
jest.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ setQueryData: jest.fn() }),
  useQuery: () => ({ isSuccess: true }),
  useMutation: jest.fn(),
}));

test('uses readable short titles and omits invalid dates', () => {
  expect(chatTitle(' **My weekly sales** ', '')).toBe('My weekly sales');
  expect(chatTitle('one two three four five six seven eight', '')).toBe('one two three four five six seven…');
  expect(chatTimestamp('missing')).toBe('');
  expect(chatTitle(null, '2026-12-08T10:00:00Z')).toContain('2026');
});

test('favourite and important persist independently for each history entry', async () => {
  useChatMarks();
  const toggle = (useMutation as jest.Mock).mock.calls[0][0].mutationFn;
  await toggle({ id: 'a', flag: 'favourite' });
  await toggle({ id: 'a', flag: 'important' });
  await toggle({ id: 'b', flag: 'favourite' });
  await toggle({ id: 'a', flag: 'favourite' });
  expect(JSON.parse((await AsyncStorage.getItem('chat-marks:owner-shop'))!)).toEqual({
    a: { important: true }, b: { favourite: true },
  });
});
