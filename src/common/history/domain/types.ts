export type HistoryItem = {
  id: string;
  url: string;
  title: string;
  visitCount: number;
  lastVisitTime: number;
  domain: string;
  favicon?: string;
};

export type ParsedSearchQuery = {
  term: string;
  type: "text" | "site" | "exclude";
};

export interface GroupingOptions {
  groupByUrl?: boolean;
  groupByTitle?: boolean;
}

export interface SearchOptions extends GroupingOptions {
  /** 結果の最大件数。lastVisitTime 降順で先頭から N 件を返す (未指定時は無制限) */
  limit?: number;
}

/**
 * 履歴アイテムの永続化を抽象化するポート。
 *
 * 「履歴をどう保存するか」から独立した契約で、実装は
 * `common/history/store/` 配下に置く (Chrome bookmarks / IndexedDB / in-memory)。
 * すべての実装は `store/contract.ts` の契約テストを満たすこと。
 *
 * 共通の約束事:
 * - 初期化は各実装が内部で遅延して行う。呼び出し側が初期化を意識する必要はない。
 * - エントリは「URL」と「`lastVisitTime` をローカル時刻の 1 時間単位に切り捨てた値」の
 *   組で一意になる (`store/entry-key.ts`)。同じ URL でも訪問した時間帯が違えば別エントリ。
 * - `id` は実装ごとの識別子で、実装をまたいで同じ値になるとは限らない。
 * - 保存先以外 (Chrome 標準履歴など) への副作用は持たない。必要なら呼び出し側で行う。
 */
export interface HistoryStore {
  /**
   * 履歴アイテムを保存する。同じキーの既存エントリがあれば、後から渡した内容で置き換える。
   */
  insert(items: HistoryItem[]): Promise<void>;

  /**
   * 指定した URL のエントリを、訪問した時間帯にかかわらずすべて削除する。
   * 該当がなければ何もしない。
   */
  deleteByUrl(url: string): Promise<void>;

  /**
   * 直近 `days` 日分 (今日を含むローカル暦日。`days = 3` なら今日・昨日・一昨日) の
   * エントリを `lastVisitTime` 降順で返す。
   */
  getRecent(days: number): Promise<HistoryItem[]>;

  /**
   * 全エントリを返す (順序は不定)。WordIndex の (再) 構築や移行に使う。
   * 件数オーダー 10 万を想定しており、決して軽い処理ではない。
   */
  getAll(): Promise<HistoryItem[]>;

  /**
   * 一次検索: タイトルか URL に `term` を含む (大文字小文字を区別しない) エントリを
   * **漏れなく**返す。それ以外のエントリが混ざってもよい (実装の索引の都合を許容する)。
   * 厳密なフィルタリング・グルーピング・並び替えは呼び出し側 (`searchHistories`) の責務。
   */
  searchCandidates(term: string): Promise<HistoryItem[]>;
}
