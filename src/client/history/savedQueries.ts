const SAVED_QUERIES_KEY = "eternal-history-saved-queries";

export interface SavedQuery {
  id: string;
  query: string;
  createdAt: number;
}

/** 読み取り失敗は throw する (read-modify-write で既存リストを消さないため)。 */
async function readSavedQueries(): Promise<SavedQuery[]> {
  const result = await chrome.storage.local.get<{
    [SAVED_QUERIES_KEY]: SavedQuery[];
  }>(SAVED_QUERIES_KEY);
  return result[SAVED_QUERIES_KEY] || [];
}

/** 表示用。読み取り失敗は空リストとして扱う。 */
export async function getSavedQueries(): Promise<SavedQuery[]> {
  try {
    return await readSavedQueries();
  } catch (error) {
    console.error("Failed to get saved queries:", error);
    return [];
  }
}

async function savedQueriesToStorage(queries: SavedQuery[]): Promise<void> {
  await chrome.storage.local.set({ [SAVED_QUERIES_KEY]: queries });
}

export async function addSavedQuery(query: string): Promise<void> {
  try {
    const existingQueries = await readSavedQueries();

    // Check if query already exists
    if (existingQueries.some((q) => q.query === query)) {
      return;
    }

    const newQuery: SavedQuery = {
      id: crypto.randomUUID(),
      query,
      createdAt: Date.now(),
    };

    const updatedQueries = [...existingQueries, newQuery];
    await savedQueriesToStorage(updatedQueries);
  } catch (error) {
    console.error("Failed to add saved query:", error);
    throw error;
  }
}

export async function removeSavedQuery(id: string): Promise<void> {
  try {
    const existingQueries = await readSavedQueries();
    const updatedQueries = existingQueries.filter((q) => q.id !== id);
    await savedQueriesToStorage(updatedQueries);
  } catch (error) {
    console.error("Failed to remove saved query:", error);
    throw error;
  }
}
