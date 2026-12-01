import AsyncStorage from '@react-native-async-storage/async-storage';

export type JournalEntry = {
  id: string;
  title: string;
  body: string;
  happened_on: string;
  visibility: 'shared' | 'private';
  author_id?: string;
  author_name?: string;
  created_at: string;
};

const KEY = 'iz:local-journal:v1';

export async function loadEntries(): Promise<JournalEntry[]> {
  try {
    const raw = await AsyncStorage.getItem(KEY);
    return raw ? (JSON.parse(raw) as JournalEntry[]) : [];
  } catch {
    return [];
  }
}

export async function saveEntry(entry: JournalEntry): Promise<JournalEntry[]> {
  const all = await loadEntries();
  const next = [entry, ...all];
  await AsyncStorage.setItem(KEY, JSON.stringify(next));
  return next;
}

export async function clearEntries(): Promise<void> {
  await AsyncStorage.removeItem(KEY);
}
