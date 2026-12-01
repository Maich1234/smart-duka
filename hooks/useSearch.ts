import { useState, useEffect, useCallback, useRef } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';

import { useAuthStore } from '@/store/authStore';
import { draftAccountKey } from '@/store/accountDraftStorage';

const KEY_PREFIX = 'smart_duka_recent_';
const SENSITIVE_SEARCHES = new Set(['payments', 'customers_directory', 'credit_customers', 'sales', 'staff']);
const MAX_RECENT = 6;
const DEBOUNCE_MS = 350;

/**
 * useSearch — contextual, non-navigating search with debouncing and
 * persistent recent searches per named context key (e.g. 'inventory').
 *
 * Returns:
 *  value       — raw input (bind to TextInput)
 *  query       — debounced value (pass to API / filter memo)
 *  onChange    — setter for value
 *  onSubmit    — call on Enter / returnKeyType=search
 *  selectRecent— tap a recent term to fill + immediate query update
 *  recentSearches — ordered list, most-recent first
 *  clearRecent — remove all recent searches for this key
 *  clear       — clear value + query instantly
 *  isSearching — true when value is non-empty
 */
export function useSearch(key: string) {
  const account = useAuthStore((state) => draftAccountKey(state.user));
  const legacyKey = `${KEY_PREFIX}${key}`;
  const storageKey = account && !SENSITIVE_SEARCHES.has(key) ? `${legacyKey}:v2:${account}` : null;
  const [value, setValue] = useState('');
  const [query, setQuery] = useState('');
  const [history, setHistory] = useState<{ key: string; terms: string[] } | null>(null);
  const recentSearches = storageKey && history?.key === storageKey ? history.terms : [];
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    void AsyncStorage.removeItem(legacyKey).catch(() => {});
    if (!storageKey) return;
    let active = true;
    AsyncStorage.getItem(storageKey)
      .then((raw) => {
        if (!active || !raw) return;
        const terms: unknown = JSON.parse(raw);
        if (Array.isArray(terms) && terms.every((term) => typeof term === 'string')) {
          setHistory((current) => current?.key === storageKey ? current : { key: storageKey, terms });
        }
      })
      .catch(() => {});
    return () => { active = false; };
  }, [storageKey, legacyKey]);

  useEffect(() => {
    if (timerRef.current) clearTimeout(timerRef.current);
    // An empty box is handled by the derivation below, not here — clearing it
    // must feel instant, and setting state synchronously in an effect to do
    // that is the cascading render set-state-in-effect flags.
    if (value === '') return;
    timerRef.current = setTimeout(() => setQuery(value), DEBOUNCE_MS);
    return () => { if (timerRef.current) clearTimeout(timerRef.current); };
  }, [value]);

  // Emptying the input clears the query immediately, masking whatever the
  // debounce last committed. onSubmit/selectRecent/clear still set `query`
  // directly, which this passes straight through.
  const effectiveQuery = value === '' ? '' : query;

  const addToRecent = useCallback(
    (term: string) => {
      const t = term.trim();
      if (!storageKey || !t) return;
      const updated = [t, ...recentSearches.filter((term) => term.toLowerCase() !== t.toLowerCase())].slice(0, MAX_RECENT);
      setHistory({ key: storageKey, terms: updated });
      void AsyncStorage.setItem(storageKey, JSON.stringify(updated)).catch(() => {});
    },
    [storageKey, recentSearches],
  );

  const onChange = useCallback((text: string) => {
    if (!text) setQuery('');
    setValue(text);
  }, []);

  const onSubmit = useCallback(() => {
    if (value.trim()) {
      setQuery(value.trim());
      addToRecent(value.trim());
    }
  }, [value, addToRecent]);

  const selectRecent = useCallback(
    (term: string) => {
      setValue(term);
      setQuery(term);
      addToRecent(term);
    },
    [addToRecent],
  );

  const clearRecent = useCallback(async () => {
    if (!storageKey) return;
    setHistory({ key: storageKey, terms: [] });
    await AsyncStorage.removeItem(storageKey).catch(() => {});
  }, [storageKey]);

  const clear = useCallback(() => {
    setValue('');
    setQuery('');
  }, []);

  return {
    value,
    query: effectiveQuery,
    onChange,
    onSubmit,
    selectRecent,
    recentSearches,
    clearRecent,
    clear,
    isSearching: value.length > 0,
  };
}

/**
 * localFilter — fast, typo-tolerant, multi-field client-side filter.
 *
 * Scoring (descending priority):
 *   1. Exact word boundary match
 *   2. Starts-with match on any field
 *   3. Contains match on any field
 *   4. All query words present across fields (partial)
 *
 * Returns the input list sorted so best matches come first.
 */
export function localFilter<T>(
  items: T[],
  query: string,
  fields: (item: T) => (string | undefined | null)[],
): T[] {
  const q = query.trim().toLowerCase();
  if (!q) return items;

  const words = q.split(/\s+/);

  const score = (item: T): number => {
    const texts = fields(item)
      .filter(Boolean)
      .map((f) => (f as string).toLowerCase());
    const joined = texts.join(' ');

    if (joined.includes(q)) {
      const wordBoundary = new RegExp(`\\b${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`);
      return wordBoundary.test(joined) ? 4 : 3;
    }
    if (words.every((w) => joined.includes(w))) return 2;
    if (words.some((w) => joined.includes(w))) return 1;

    // Single typo tolerance for words >= 4 chars
    if (words.some((w) => w.length >= 4 && levenshtein(joined, w) <= 1)) return 0.5;

    return 0;
  };

  return items
    .map((item) => ({ item, score: score(item) }))
    .filter(({ score: s }) => s > 0)
    .sort((a, b) => b.score - a.score)
    .map(({ item }) => item);
}

function levenshtein(text: string, word: string): number {
  for (let i = 0; i <= text.length - word.length; i++) {
    const slice = text.slice(i, i + word.length);
    let diff = 0;
    for (let j = 0; j < word.length; j++) {
      if (slice[j] !== word[j]) diff++;
      if (diff > 1) break;
    }
    if (diff <= 1) return diff;
  }
  return 2;
}
