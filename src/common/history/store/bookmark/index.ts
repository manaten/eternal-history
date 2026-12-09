import pMap from "p-map";

import { getLastVisitTimeFromPath } from "./folder-path";
import {
  deserializeBookmarkToHistoryItem,
  serializeHistoryItemToBookmark,
} from "./serializer";
import {
  createBookmark,
  findBookmarkByUrlInFolder,
  getAllBookmarksInFolder,
  getOrCreateFolder,
  isUnderFolder,
  removeBookmark,
  resetBookmarkCacheForTesting,
  searchBookmarks,
  searchBookmarksByUrl,
  updateBookmarkTitle,
} from "../../../chrome/bookmark";
import { dateToFolderNames, getDateArray } from "../../../util/date";
import { HistoryItem, HistoryStore } from "../../domain/types";

export const ROOT_FOLDER_NAME = "Eternal History";

// ルートフォルダ ID の解決 (無ければ作成) を、並走する呼出で 1 回にまとめるためのメモ化。
// 失敗した場合は次回の呼出で再試行できるよう破棄する。
// eslint-disable-next-line functional/no-let
let rootFolderIdPromise: Promise<string> | null = null;

// Test helper function to reset storage state
export function resetStorageForTesting() {
  rootFolderIdPromise = null;
  resetBookmarkCacheForTesting();
}

/** 遅延初期化: "Eternal History" ルートフォルダの ID を返す (無ければ作る)。 */
function ensureRootFolderId(): Promise<string> {
  if (!rootFolderIdPromise) {
    rootFolderIdPromise = getOrCreateFolder(undefined, ROOT_FOLDER_NAME);
    rootFolderIdPromise.catch(() => {
      rootFolderIdPromise = null;
    });
  }
  return rootFolderIdPromise;
}

async function convertBookmarkToHistoryItem(
  bookmark: chrome.bookmarks.BookmarkTreeNode,
): Promise<HistoryItem> {
  const item = deserializeBookmarkToHistoryItem(bookmark);

  if (item.lastVisitTime) {
    return item;
  }

  // メタデータから精密なタイムスタンプが取れない場合は
  // フォルダ階層からの復元にフォールバック
  return {
    ...item,
    lastVisitTime: await getLastVisitTimeFromPath(bookmark, ROOT_FOLDER_NAME),
  };
}

/**
 * 1 件の履歴を YYYY/MM/DD/HH 階層に保存する。
 * 同じ時間フォルダ内に同一 URL のブックマークがあれば、タイトル (メタデータ含む) が
 * 異なるときのみ update する。
 */
async function insertOne(
  rootFolderId: string,
  history: HistoryItem,
): Promise<void> {
  const { year, month, day, hour } = dateToFolderNames(
    new Date(history.lastVisitTime),
  );

  const yearFolderId = await getOrCreateFolder(rootFolderId, year);
  const monthFolderId = await getOrCreateFolder(yearFolderId, month);
  const dayFolderId = await getOrCreateFolder(monthFolderId, day);
  const hourFolderId = await getOrCreateFolder(dayFolderId, hour);

  const existingBookmark = await findBookmarkByUrlInFolder(
    hourFolderId,
    history.url,
  );

  const { title, url } = serializeHistoryItemToBookmark(history);

  if (existingBookmark) {
    if (existingBookmark.title !== title && title) {
      await updateBookmarkTitle(existingBookmark.id, title);
      console.log("Updated bookmark title:", history.url, "->", title);
    }
  } else {
    await createBookmark(hourFolderId, title, url);
  }
}

/** {@link HistoryStore.insert} の実装 */
async function insert(items: HistoryItem[]): Promise<void> {
  if (items.length === 0) return;
  const rootFolderId = await ensureRootFolderId();

  for (const item of items) {
    console.log("Adding item:", item);
    await insertOne(rootFolderId, item);
  }
  console.log("Inserted histories:", items.length);
}

/**
 * {@link HistoryStore.searchCandidates} の実装。
 * `chrome.bookmarks.search` の native indexing でタイトル/URL 部分一致の候補を集め、
 * ルートフォルダ (Eternal History) 配下のものだけに絞り込む。
 */
async function searchCandidates(term: string): Promise<HistoryItem[]> {
  const rootFolderId = await ensureRootFolderId();
  const bookmarks = await searchBookmarks(term);
  return (
    await pMap(bookmarks, async (bookmark) => {
      if (bookmark.url && (await isUnderFolder(bookmark, rootFolderId))) {
        return await convertBookmarkToHistoryItem(bookmark);
      }
      return null;
    })
  ).filter((item) => item !== null);
}

/**
 * {@link HistoryStore.deleteByUrl} の実装。
 * Eternal History ルート配下にある、URL が完全一致するブックマークをすべて削除する。
 * ルート外にあるユーザー自前のブックマークには触らない。
 */
async function deleteByUrl(url: string): Promise<void> {
  const rootFolderId = await ensureRootFolderId();
  const bookmarks = await searchBookmarksByUrl(url);

  for (const bookmark of bookmarks) {
    if (bookmark.url === url && (await isUnderFolder(bookmark, rootFolderId))) {
      await removeBookmark(bookmark.id);
      console.log("Deleted bookmark item:", bookmark.id);
    }
  }
}

/**
 * {@link HistoryStore.getRecent} の実装。
 * 今日から `days` 日前までの日フォルダを舐めてブックマークを収集し、
 * `lastVisitTime` 降順で返す。フォルダが存在しない日は黙ってスキップする。
 */
async function getRecent(days: number): Promise<HistoryItem[]> {
  const rootFolderId = await ensureRootFolderId();

  const dayBookmarksArrays = await pMap(
    getDateArray(new Date(), -days),
    async (targetDate) => {
      const { year, month, day } = dateToFolderNames(targetDate);

      try {
        const yearFolderId = await getOrCreateFolder(rootFolderId, year);
        const monthFolderId = await getOrCreateFolder(yearFolderId, month);
        const dayFolderId = await getOrCreateFolder(monthFolderId, day);

        const bookmarks = await getAllBookmarksInFolder(dayFolderId);
        return await pMap(bookmarks, convertBookmarkToHistoryItem);
      } catch (error) {
        console.log(`No bookmarks found for ${year}/${month}/${day}`, error);
        return [];
      }
    },
  );

  const historyBookmarks = dayBookmarksArrays.flat();
  return [...historyBookmarks].sort(
    (a, b) => b.lastVisitTime - a.lastVisitTime,
  );
}

/**
 * Eternal History ルート配下の全履歴を返す。
 * WordIndex の再構築や、デバッグ用の全件走査で使う。件数オーダー 10 万を想定しており、決して軽い処理ではない。
 */
async function getAll(): Promise<HistoryItem[]> {
  const rootFolderId = await ensureRootFolderId();
  const bookmarks = await getAllBookmarksInFolder(rootFolderId);
  return await pMap(bookmarks, convertBookmarkToHistoryItem);
}

/**
 * HistoryStore の Chrome bookmarks ベース実装。
 *
 * 履歴は "Eternal History" ルート配下の YYYY/MM/DD/HH 階層にブックマークとして
 * 永続化されます。メタデータはブックマークタイトル内に JSON で埋め込まれます。
 *
 * 検索の一次フィルタは chrome.bookmarks.search に委譲しています。
 * 初期化 (ルートフォルダの解決・作成) は各メソッドの初回呼出時に遅延して行います。
 */
export const bookmarkHistoryStore: HistoryStore = {
  insert,
  deleteByUrl,
  getRecent,
  getAll,
  searchCandidates,
};
