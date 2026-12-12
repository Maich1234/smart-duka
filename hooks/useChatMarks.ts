import AsyncStorage from '@react-native-async-storage/async-storage';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { draftAccountKey } from '@/store/accountDraftStorage';
import { useAuthStore } from '@/store/authStore';

type Flag = 'favourite' | 'important';
type Marks = Record<string, Partial<Record<Flag, boolean>>>;

export function useChatMarks() {
  const account = useAuthStore(state => draftAccountKey(state.user));
  const key = ['localChatMarks', account];
  const storageKey = 'chat-marks:' + account;
  const client = useQueryClient();
  const read = async (): Promise<Marks> => {
    try {
      return JSON.parse(await AsyncStorage.getItem(storageKey) ?? '{}');
    } catch {
      // Corrupted stored marks — start fresh rather than failing the query.
      return {};
    }
  };
  const query = useQuery({ queryKey: key, queryFn: read, enabled: !!account });
  const update = useMutation({
    scope: { id: storageKey },
    mutationFn: async ({ id, flag }: { id: string; flag: Flag }) => {
      if (!account) throw new Error('Account unavailable');
      const marks = await read();
      const item = { ...marks[id] };
      if (item[flag]) delete item[flag];
      else item[flag] = true;
      if (Object.keys(item).length) marks[id] = item;
      else delete marks[id];
      await AsyncStorage.setItem(storageKey, JSON.stringify(marks));
      client.setQueryData(key, marks);
    },
  });
  return { marks: query.data ?? {}, update, ready: !!account && query.isSuccess };
}
