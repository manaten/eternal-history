import { HistoryItem, HistoryStore } from "../../domain/types";
import { toEntryKey } from "../entry-key";

/**
 * HistoryStore の in-memory 実装。
 *
 * 永続化はしない。用途はテストとストーリーでの差し替え、および
 * 契約 (`../contract.ts`) の参照実装 (他の実装が迷ったときの正解) 。
 */
export function createInMemoryHistoryStore(
  initialItems: readonly HistoryItem[] = [],
): HistoryStore {
  const entries = new Map<string, HistoryItem>();

  const put = (items: readonly HistoryItem[]): void => {
    for (const item of items) {
      // eslint-disable-next-line functional/immutable-data -- ストアの状態そのもの
      entries.set(toEntryKey(item), item);
    }
  };
  put(initialItems);

  const startOfLocalDay = (daysAgo: number): number => {
    const date = new Date();
    date.setHours(0, 0, 0, 0);
    date.setDate(date.getDate() - daysAgo);
    return date.getTime();
  };

  return {
    async insert(items) {
      put(items);
    },

    async deleteByUrl(url) {
      for (const [key, item] of entries) {
        // eslint-disable-next-line functional/immutable-data -- ストアの状態そのもの
        if (item.url === url) entries.delete(key);
      }
    },

    async getRecent(days) {
      if (days <= 0) return [];
      const from = startOfLocalDay(days - 1);
      const to = startOfLocalDay(-1);
      return [...entries.values()]
        .filter((it) => from <= it.lastVisitTime && it.lastVisitTime < to)
        .sort((a, b) => b.lastVisitTime - a.lastVisitTime);
    },

    async getAll() {
      return [...entries.values()];
    },

    async searchCandidates(term) {
      const needle = term.toLowerCase();
      return [...entries.values()].filter(
        (it) =>
          it.title.toLowerCase().includes(needle) ||
          it.url.toLowerCase().includes(needle),
      );
    },
  };
}
