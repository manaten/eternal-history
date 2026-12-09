import { HistoryItem } from "../domain/types";

/**
 * `lastVisitTime` をローカル時刻の 1 時間単位に切り捨てた時刻 (epoch ms)。
 * ブックマーク実装の YYYY/MM/DD/HH フォルダと同じ粒度。
 */
export function toVisitHour(lastVisitTime: number): number {
  const date = new Date(lastVisitTime);
  date.setMinutes(0, 0, 0);
  return date.getTime();
}

/**
 * HistoryStore のエントリを一意に識別するキー (URL + 訪問した時間帯)。
 * 契約は `HistoryStore` の doc を参照。
 */
export function toEntryKey(
  item: Pick<HistoryItem, "url" | "lastVisitTime">,
): string {
  return `${toVisitHour(item.lastVisitTime)} ${item.url}`;
}

if (import.meta.vitest) {
  const { describe, it, expect } = import.meta.vitest;

  describe("toEntryKey", () => {
    it("treats visits within the same local hour as the same entry", () => {
      const url = "https://example.com";
      expect(
        toEntryKey({
          url,
          lastVisitTime: new Date(2024, 0, 15, 10, 0).getTime(),
        }),
      ).toBe(
        toEntryKey({
          url,
          lastVisitTime: new Date(2024, 0, 15, 10, 59).getTime(),
        }),
      );
    });

    it("distinguishes different hours and different URLs", () => {
      const at10 = new Date(2024, 0, 15, 10, 30).getTime();
      const at11 = new Date(2024, 0, 15, 11, 30).getTime();
      const a = "https://a.example";
      const b = "https://b.example";
      expect(toEntryKey({ url: a, lastVisitTime: at10 })).not.toBe(
        toEntryKey({ url: a, lastVisitTime: at11 }),
      );
      expect(toEntryKey({ url: a, lastVisitTime: at10 })).not.toBe(
        toEntryKey({ url: b, lastVisitTime: at10 }),
      );
    });
  });
}
