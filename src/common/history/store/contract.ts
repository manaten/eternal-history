import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { HistoryItem, HistoryStore } from "../domain/types";

/**
 * HistoryStore の契約テスト。すべての実装 (bookmark / IndexedDB / in-memory) の
 * spec から呼び出し、同じ振る舞いをすることを保証する。
 *
 * 契約の文章は `HistoryStore` (domain/types.ts) の doc を参照。
 * ここに無い振る舞い (id の形式、フォルダ構造など) は実装ごとの spec で検証する。
 */
export function describeHistoryStoreContract(
  implementationName: string,
  options: {
    /** テストごとに呼ばれる。空の新しいストアを返すこと */
    createStore: () => HistoryStore | Promise<HistoryStore>;
  },
): void {
  describe(`HistoryStore contract: ${implementationName}`, () => {
    // 「今日」を固定する。Date だけを差し替え、タイマーは実物のまま
    // (IndexedDB の実装などがタイマーに依存していても動くように)。
    const NOW = new Date(2024, 0, 15, 12, 0, 0);
    const at = (dayOffset: number, hour: number, minute = 0) =>
      new Date(2024, 0, 15 + dayOffset, hour, minute, 0).getTime();

    const makeItem = (
      overrides: Partial<HistoryItem> & Pick<HistoryItem, "url">,
    ): HistoryItem => ({
      id: "",
      title: "Example",
      visitCount: 1,
      lastVisitTime: at(0, 10),
      domain: new URL(overrides.url).hostname,
      ...overrides,
    });

    /** 実装固有の値 (id, favicon) を除いた比較用の形 */
    const essence = ({
      url,
      title,
      visitCount,
      lastVisitTime,
      domain,
    }: HistoryItem) => ({ url, title, visitCount, lastVisitTime, domain });

    const sortForCompare = (items: HistoryItem[]) =>
      items
        .map(essence)
        .sort(
          (a, b) =>
            a.lastVisitTime - b.lastVisitTime || a.url.localeCompare(b.url),
        );

    // eslint-disable-next-line functional/no-let -- beforeEach で毎回作り直す
    let store: HistoryStore;

    beforeEach(async () => {
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(NOW);
      store = await options.createStore();
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    describe("empty store", () => {
      it("returns nothing from every read without explicit initialization", async () => {
        expect(await store.getAll()).toEqual([]);
        expect(await store.getRecent(3)).toEqual([]);
        expect(await store.searchCandidates("example")).toEqual([]);
      });

      it("accepts an empty insert and deleting an unknown URL", async () => {
        await store.insert([]);
        await store.deleteByUrl("https://unknown.example/");
        expect(await store.getAll()).toEqual([]);
      });
    });

    describe("insert / getAll", () => {
      it("round-trips the item content", async () => {
        const item = makeItem({
          url: "https://example.com/path?q=1",
          title: "Example Page",
          visitCount: 7,
          lastVisitTime: at(0, 10, 23),
        });
        await store.insert([item]);

        expect((await store.getAll()).map(essence)).toEqual([essence(item)]);
      });

      it("replaces an entry with the same URL in the same hour", async () => {
        const url = "https://example.com/";
        await store.insert([
          makeItem({ url, title: "Before", lastVisitTime: at(0, 10, 5) }),
        ]);
        await store.insert([
          makeItem({
            url,
            title: "After",
            visitCount: 2,
            lastVisitTime: at(0, 10, 40),
          }),
        ]);

        expect((await store.getAll()).map(essence)).toEqual([
          essence(
            makeItem({
              url,
              title: "After",
              visitCount: 2,
              lastVisitTime: at(0, 10, 40),
            }),
          ),
        ]);
      });

      it("keeps separate entries for the same URL in different hours, and for different URLs", async () => {
        const items = [
          makeItem({ url: "https://a.example/", lastVisitTime: at(0, 9) }),
          makeItem({ url: "https://a.example/", lastVisitTime: at(0, 10) }),
          makeItem({ url: "https://b.example/", lastVisitTime: at(0, 10) }),
          makeItem({ url: "https://a.example/", lastVisitTime: at(-40, 10) }),
        ];
        await store.insert(items);

        expect(sortForCompare(await store.getAll())).toEqual(
          sortForCompare(items),
        );
      });
    });

    describe("deleteByUrl", () => {
      it("removes every entry of the URL across hours and keeps the others", async () => {
        const keep = makeItem({ url: "https://keep.example/" });
        await store.insert([
          makeItem({ url: "https://gone.example/", lastVisitTime: at(0, 9) }),
          makeItem({ url: "https://gone.example/", lastVisitTime: at(-3, 9) }),
          keep,
        ]);

        await store.deleteByUrl("https://gone.example/");

        expect((await store.getAll()).map(essence)).toEqual([essence(keep)]);
        expect(await store.searchCandidates("gone")).toEqual([]);
      });

      it("matches the URL exactly", async () => {
        const longer = makeItem({ url: "https://example.com/page/sub" });
        await store.insert([
          makeItem({ url: "https://example.com/page" }),
          longer,
        ]);

        await store.deleteByUrl("https://example.com/page");

        expect((await store.getAll()).map(essence)).toEqual([essence(longer)]);
      });
    });

    describe("getRecent", () => {
      it("returns entries of the last N local calendar days (today included), newest first", async () => {
        const today = makeItem({
          url: "https://today.example/",
          lastVisitTime: at(0, 1),
        });
        const yesterday = makeItem({
          url: "https://yesterday.example/",
          lastVisitTime: at(-1, 23, 59),
        });
        const twoDaysAgo = makeItem({
          url: "https://two-days-ago.example/",
          lastVisitTime: at(-2, 0),
        });
        const threeDaysAgo = makeItem({
          url: "https://three-days-ago.example/",
          lastVisitTime: at(-3, 23),
        });
        await store.insert([twoDaysAgo, threeDaysAgo, today, yesterday]);

        expect((await store.getRecent(3)).map(essence)).toEqual(
          [today, yesterday, twoDaysAgo].map(essence),
        );
        expect((await store.getRecent(1)).map(essence)).toEqual([
          essence(today),
        ]);
      });

      it("orders entries within the same day by lastVisitTime", async () => {
        const items = [
          makeItem({ url: "https://a.example/", lastVisitTime: at(0, 9, 30) }),
          makeItem({ url: "https://b.example/", lastVisitTime: at(0, 11, 0) }),
          makeItem({ url: "https://c.example/", lastVisitTime: at(0, 9, 45) }),
        ];
        await store.insert(items);

        expect((await store.getRecent(1)).map((it) => it.url)).toEqual([
          "https://b.example/",
          "https://c.example/",
          "https://a.example/",
        ]);
      });
    });

    describe("searchCandidates", () => {
      it("returns every entry whose title or URL contains the term, case-insensitively", async () => {
        const byTitle = makeItem({
          url: "https://one.example/",
          title: "Learn TypeScript",
        });
        const byUrl = makeItem({
          url: "https://typescriptlang.org/docs",
          title: "Docs",
        });
        const older = makeItem({
          url: "https://two.example/",
          title: "typescript handbook",
          lastVisitTime: at(-100, 8),
        });
        const unrelated = makeItem({
          url: "https://three.example/",
          title: "Rust",
        });
        await store.insert([byTitle, byUrl, older, unrelated]);

        const candidates = (await store.searchCandidates("typescript")).map(
          essence,
        );

        // 余分な候補は許容するが、該当するものは漏れなく含むこと
        expect(candidates).toEqual(
          expect.arrayContaining([byTitle, byUrl, older].map(essence)),
        );
      });
    });
  });
}
