# Eternal History 全体レビューとリファクタリング提案

- 対象: リポジトリ全体 (`main` = #106 時点 + レビュー指摘修正コミット `daa52a5`)
- 目的: プロジェクトを健全・リーダブルにし (特に**重複コードの排除**と**ドメインが明確な構造化**)、次の改善に入れる状態を作る
- 方法: 6 観点 (重複 / ドメイン構造 / common・worker のバグ / client のバグ / テスト・ツール / 可読性) で並行レビューし、主要な指摘はコードと再現テストで確認した

凡例: **確度** 高 = コードか再現で確認済み、中 = 仕組みは確認済みだが発生条件が環境やタイミングに依存。**工数** S = 半日以内、M = 1〜2 日、L = それ以上。

---

## 0. このブランチで修正済みのもの (`daa52a5`)

| 内容                                                                                          | 状態                             |
| --------------------------------------------------------------------------------------------- | -------------------------------- |
| Storybook の `publicDir` がリポジトリの 2 階層上を指し、その中身が配信・同梱されていた        | 修正済み                         |
| Tailwind の生成 CSS が拡張機能と Storybook で食い違っていた                                   | 修正済み (両者の CSS が完全一致) |
| ESLint の client/worker 境界ルールが `"../worker"` のようなディレクトリ import を見逃していた | 修正済み                         |
| Storybook のテスト 10 件が svgr 不足で常に失敗していた                                        | 修正済み (76/76 成功)            |
| 削除直後のサジェスト再構築が、削除前のスナップショットを返していた                            | 修正済み + テスト追加            |
| 古い検索結果が新しい検索結果を上書きしていた                                                  | 修正済み                         |
| Options の Reset でテーマが反映されなかった                                                   | 修正済み                         |
| 別の端末で変えたテーマが、この端末に永遠に反映されなかった                                    | 修正済み                         |
| 保存済みクエリの読み取りに失敗すると、一覧が全消去されることがあった                          | 修正済み + テスト追加            |
| ドキュメントの誤り (`npm run dev` など)                                                       | 修正済み                         |

---

## 1. 優先度 A: 先に直すべき実バグ

リファクタと混ぜると原因の切り分けが難しくなるので、**構造変更の前に個別の小さな PR で直す**ことを推奨します。

| #   | 場所                                                           | 問題                                                                                                                                                                                                                                                                                                             | 確度                | 工数        |
| --- | -------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ----------- |
| A1  | `src/worker/index.ts:34-43`                                    | `onHistoryVisited` の登録が、全履歴 (最大 999999 件) を直列で取り込み終わった**後**になっている。MV3 ではリスナーをトップレベルで同期登録しないと、SW を起こしたイベントを取りこぼす。取り込み中に 1 件でも失敗すると、その SW の寿命中は訪問がまったく記録されない。SW が起きるたびに全件を取り込み直してもいる | 高                  | M           |
| A2  | `src/common/history/store/index.ts:183-205`                    | `getRecent` (New Tab の初期表示) が `getOrCreateFolder` を使っているため、**閲覧するだけで空の日付フォルダが作られる**。同じ名前のフォルダが複数あっても最初の 1 つしか読まない                                                                                                                                  | 高                  | S           |
| A3  | `src/common/chrome/bookmark.ts:48-66`, `store/index.ts:83-102` | フォルダ作成と同一 URL 判定が「確認してから作る」形で排他制御がない。並行して insert するとフォルダとブックマークが重複する (mock で再現: 年/月/日/時フォルダが各 3 個、同一 URL が 2 件)                                                                                                                        | 高                  | M           |
| A4  | `src/client/history/components/SearchBox/index.tsx:40-43`      | サジェストを確定すると、除外語 `-xxx` や `site:` の接頭辞が消える (`replaceLastToken("react -re", "redux")` が `"react redux "` を返す)。**検索の意味が逆転する**                                                                                                                                                | 高                  | S           |
| A5  | `SearchBox/index.tsx:67-69, 110, 125`, `state.ts:67-71`        | (a) 検索後や読み込み時に、閉じたはずのサジェストが自動で再表示される。(b) Escape で閉じた後に ↓→Enter と押すと、見えていない候補で置き換わり、検索が実行されない。(c) 入力を続けても古い選択が残る。(d) IME 変換中に無関係な候補が出る                                                                           | 高 (ブラウザで再現) | S〜M        |
| A6  | `src/common/util/array.ts:20-32`                               | `uniqBy` が O(n²) で、2 万件だと 17.5 秒かかる。グループ化設定を ON にした状態で広いクエリ (`com` など。タイトルに埋めた JSON にも一致するため候補が全件近くなる) を検索すると、New Tab が固まる                                                                                                                 | 高                  | S           |
| A7  | `src/common/history/domain/filterByTerms.ts`, `highlight.ts`   | 全角/半角・アクセントを正規化していない (`ｇｏｏｇｌｅ` で "Google" が 0 件)。`site:` の判定が、絞り込みではホスト名、ハイライトでは URL 全体と食い違っている                                                                                                                                                    | 高                  | S           |
| A8  | `src/common/chrome/chrome-history.ts:43-47`                    | `getLatestHistoryByUrl` が全文検索 (`search({text: url})`) で完全一致を確認していないため、10 秒後のタイトル再取得で**別の URL の履歴**を insert しうる                                                                                                                                                          | 中                  | S           |
| A9  | `src/common/history/store/index.ts:43-50`                      | `initialize` が一度失敗すると、失敗した Promise を持ち続け、その context の寿命中は全操作が失敗し続ける                                                                                                                                                                                                          | 中                  | S           |
| A10 | `store/index.ts:96`                                            | 「空タイトルで上書きしない」ための条件が、メタデータ付加後の文字列を見ているため常に真になる。タイトル未確定の訪問で既存のタイトルが消える                                                                                                                                                                       | 中                  | S           |
| A11 | `HistoryDropdown/index.tsx:42`                                 | リッチテキストコピーが `title ?? url` (空文字のときにフォールバックしない) で、HTML エスケープもしていない                                                                                                                                                                                                       | 高                  | S           |
| A12 | `src/client/i18n/index.ts:19`                                  | `replaceAll` の置換文字列中の `$&` や `$$` が特殊パターンとして解釈される (タイトル `Make $$$ fast` → `Make $$ fast`)                                                                                                                                                                                            | 高                  | S           |
| A13 | `src/worker/index.ts:37-40`                                    | 取り込み中に削除した履歴が、取り込みスナップショットから復活する (A1 の差分取り込みで同時に解消)                                                                                                                                                                                                                 | 中                  | (A1 に含む) |
| A14 | `src/client/App.tsx:67-71`                                     | ちょうど 1000 件ヒットしたときにも「打ち切り」と表示される                                                                                                                                                                                                                                                       | 高                  | S           |
| A15 | `HistoryItem/index.tsx:44-46`                                  | favicon が無いとき Google s2 にフォールバックするため、**閲覧ドメインを外部に送っている** (履歴を扱う拡張機能としてはプライバシー上の問題)                                                                                                                                                                       | 高                  | S           |

上記ほど重要ではないもの: Options の保存・読み込み失敗が利用者に伝わらない、テーマラジオにアクセシブルネームがない、再検索後にコンテキストメニューが残る、`lastVisitTime` が 0 のときメタデータが壊れる。

---

## 2. 優先度 B: 重複の排除

| #   | 重複しているもの                                                                              | 場所                                                                                                       | 集約先の提案                                                                                                                                                                          | 工数 |
| --- | --------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---- |
| B1  | **クエリの字句解析** (区切り・`-`・`site:`)                                                   | `parseSearchQuery.ts` / `SearchBox/index.tsx`                                                              | `tokenizeQuery` / `splitOperator` を検索ドメインから export し、SearchBox はそれを使う (A4 を根本解決)                                                                                | S    |
| B2  | **タームの照合ルール** (大文字小文字・正規化・`site:`)                                        | `filterByTerms.ts` / `highlight.ts`                                                                        | 照合位置を返す純粋関数 `findTermRanges(text, term)` を 1 つ置き、フィルタは「範囲があるか」、ハイライトは「範囲で分割」に使う (A7 を根本解決)                                         | M    |
| B3  | **HistoryItem の生成** (domain の導出、`visitCount` の既定値 0 と 1、favicon)                 | `serializer.ts` / `chrome-history.ts` / `HistoryItem` コンポーネント                                       | `createHistoryItem()` を 1 つにする。favicon は型から外し、UI 側の `faviconUrl(url)` にする (A15 も解消)                                                                              | M    |
| B4  | **フォルダパス YYYY/MM/DD/HH の変換・逆変換・探索**                                           | `util/date.ts` / `store/folder-path.ts` / `store/index.ts` (insert と getRecent)                           | `store/folder-path.ts` に `toFolderPath` / `fromFolderPath` / `resolveFolder(root, parts, {create})` をまとめる (A2 を解消、`util/date.ts` を廃止)                                    | M    |
| B5  | **単語分割** (`Intl.Segmenter` の設定)                                                        | `common/word-index/index.ts` / `DebugTools/analysis.ts`                                                    | `segmentWords()` を export して共用する。ルールのバージョンをキャッシュ版数に連動させる                                                                                               | S    |
| B6  | **新しい順のソートと日付グルーピング**                                                        | 4 か所の `b.lastVisitTime - a.lastVisitTime`、`Histories` の `"ja-JP"` 固定文字列キー                      | `byRecencyDesc` を 1 つにする。日付グループは数値キーの純粋関数 (`groupByDay.ts`) にし、表示は i18n のロケールで行う                                                                  | S    |
| B7  | **テーマ一覧** (5 か所)                                                                       | `types.ts` / `ThemeSelector` / `.storybook/preview.tsx` / `DEFAULT_SETTINGS` / `index.css`                 | `THEME_COLORS = [...] as const` から型・UI・検証 (`isThemeColor`) を導出する。CSS の既定テーマは emerald の変数を参照する (`--color-theme-hover` が emerald ブロックの値とずれている) | S〜M |
| B8  | **RPC の定型処理**                                                                            | `client/word-index/index.ts` / `worker/word-index/handler.ts` / サジェスト件数 10 (4 か所)                 | `messages.ts` に Request→Response の型マップと `DEFAULT_SUGGEST_LIMIT` を置く。client は `call<K>()`、worker は `createRpcListener(handlers)` にする。レスポンスは判別共用体にする    | S〜M |
| B9  | **chrome モック** (2 系統、実 API と食い違い)                                                 | `common/chrome/__mocks__` / `App.stories.tsx` (グローバル汚染)                                             | in-memory の `createFakeChrome()` を 1 つ作り、vitest もストーリーも同じものを使う。`getChildren` / `remove` は実 API と同じく reject させる                                          | M    |
| B10 | **テストデータ** (`makeItem` が 3 重、HistoryItem リテラルが約 70 個、`FIXED_DATE` が 5 か所) | domain の in-source テスト / store spec / 各ストーリー                                                     | `makeHistoryItem(overrides)` と、ストーリー用 fixtures に集約する                                                                                                                     | M    |
| B11 | **検索の重複テスト** (store spec の約 780 行)                                                 | `store/index.spec.ts:271-1048`                                                                             | 純粋ロジックはドメイン側のテストに一本化し、store spec は store 固有の観点に絞る                                                                                                      | S    |
| B12 | **ストレージキー** (命名がバラバラで、テストやストーリーにハードコード)                       | settings / savedQueries / App / cache                                                                      | 各モジュールから export する (またはレジストリにまとめる)。**既存のキー名は変えない** (ユーザーデータ互換のため)                                                                      | S    |
| B13 | **UI の小さな繰り返し**                                                                       | カード枠 (3 か所)、閉じるボタン (2 か所)、`getSavedQueries→set` (3 回)、保存完了表示の `setTimeout` (2 回) | `ui/Card` と `ui/CloseButton` を作る。add/remove は更新後の一覧を返すようにする                                                                                                       | S    |

---

## 3. 優先度 B: ドメインの構造化

### 3.1 主な問題

1. **`worker/index.ts` が composition root と履歴同期ロジックを兼ねていて、テストがない** (A1 の原因)。→ `worker/history-sync/service.ts` (`importSince` / `handleVisit` / タイトル再取得) に切り出し、`word-index/service.ts` と同じ依存注入ファクトリの形にそろえる。
2. **`App.tsx` が肥大化している** (検索、sessionStorage、削除と再構築、保存クエリの CRUD)。そのため `App.stories` が `globalThis.chrome` をスタブしており、これは pure-components 規約が禁止しているアンチパターン。→ `useHistorySearch` / `useSavedQueries` / `searchSession` に分け、App は依存の組み立てだけにする。
3. **store がモジュールのシングルトン**で、`initialize()` を呼ばないと動かない (4 か所から呼ばれている)。未初期化時の挙動も throw と空配列で揺れている。→ `createBookmarkHistoryStore(deps)` にし、遅延 `ensureRoot()` にする。Chrome 履歴本体の削除はユースケース側で明示的に行う。
4. **`common/util/` が汎用の置き場になっている** (利用者はどれも 1 か所)。→ 利用している場所へ移して廃止する (B4、A6)。
5. **検索ドメインの置き場所**。`searchHistories` / `parseSearchQuery` を使っているのは client だけで、CLAUDE.md の「common への昇格は 2 つ目のコンテキストが使うときだけ」に反する。→ **オーナーに決めてほしい点 (下記 Q1)**。
6. **settings**: 既定値・永続化・テーマキャッシュが `index.ts` に同居している。→ `model.ts` (THEME_COLORS / Settings / DEFAULT_SETTINGS / mergeWithDefaults) と `storage.ts` に分ける。ストレージの値は `as` でキャストせず検証する。
7. **DebugTools** が word-index の解析ロジックを抱えたまま `settings/` 配下にある。→ `client/word-index/` に移し、解析を純粋関数 `analyzeVocabulary()` にする。OptionsPage は `debugSlot` を受け取るだけにする。
8. **命名の揺れ**:
   - `searchQuery` が、入力中の下書きと実行済みのクエリの 2 つの意味で使われている。→ `draftQuery` / `committedQuery` に分ける。
   - `Root` → `HistoryPage`、`Histories` → `HistoryList` に改名する。
   - `groupHistories` は実際には重複排除なので `dedupeHistories` に改名する。
   - ファイル名は kebab-case に統一する。
9. **chrome.storage にラッパがない** (bookmarks と history はある)。また pure-components は grep 運用だけになっている。→ `common/chrome/storage.ts` を作り、ESLint で `src/client/ui/**` と `*/components/**` での `chrome` / `localStorage` / `fetch` を禁止する。
10. **旧構成を指すコメントが 9 か所残っている** (`infra/`、`background.ts` など)。特に `noise.ts` の「CACHE_VERSION を上げろ」が存在しないファイルを指していて、運用ミスを招く。

### 3.2 目標ディレクトリ構成 (案)

```
src/
├─ common/                          # 2 つのコンテキストが実際に import するものだけ
│  ├─ messages.ts                   # RpcSchema / RpcResult / DEFAULT_SUGGEST_LIMIT
│  ├─ chrome/                       # ドメインに依存しない薄いラッパ
│  │  ├─ bookmarks.ts               # + 作成しない探索 findFolder
│  │  ├─ history.ts                 # 生の型を返す (HistoryItem への詰め替えはしない)
│  │  ├─ storage.ts                 # defineStorageItem + キー一覧
│  │  └─ __mocks__/fake-chrome.ts   # vitest とストーリーで共用
│  ├─ history/
│  │  ├─ history-item.ts            # HistoryItem 型 + createHistoryItem()
│  │  ├─ testing/make-history-item.ts
│  │  └─ store/
│  │     ├─ types.ts                # HistoryStore ポート
│  │     ├─ index.ts                # createBookmarkHistoryStore(deps)
│  │     ├─ folder-path.ts          # YYYY/MM/DD/HH の変換・逆変換・探索
│  │     └─ serializer.ts           # 💾 メタデータの codec
│  └─ word-index/                   # worker (構築) と client (DebugTools) が使う
├─ worker/
│  ├─ index.ts                      # トップレベルでの同期リスナー登録と組み立てだけ
│  ├─ rpc-router.ts
│  ├─ history-sync/{service,service.spec}.ts
│  └─ word-index/{service,cache,handlers}.ts
└─ client/
   ├─ App.tsx / OptionsApp.tsx      # 依存の組み立てだけ
   ├─ rpc.ts
   ├─ history/
   │  ├─ search/                    # Q1 で案 A を選んだ場合 (query / match / dedupe / search / highlight)
   │  ├─ use-history-search.ts / use-saved-queries.ts / search-session.ts
   │  ├─ group-by-day.ts / clipboard.ts / saved-queries.ts
   │  └─ components/{HistoryPage, Header, SearchBox, SearchSuggestions,
   │                 SavedQueries, HistoryList, HistoryListItem, HistoryDropdown, HelpModal}
   ├─ settings/{model,storage,theme}.ts + components/
   ├─ word-index/{rpc,analyze-vocabulary}.ts + components/DebugTools/
   ├─ i18n/
   └─ ui/                           # Button, Dropdown, Card, CloseButton, ...
```

---

## 4. 優先度 C: テスト・ツール (リファクタの安全網)

**構造変更の前に入れておく**と、リファクタで壊したときに検出できます。

| #   | 問題                                                                                                                                                                         | 提案                                                                                                | 工数 |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- | ---- |
| C1  | lint-staged の `tsc -p tsconfig.json` が **0 ファイルしか型チェックしていない** (solution 形式の tsconfig のため)                                                            | `tsc -b --noEmit` にする。prettier と eslint を直列にする                                           | S    |
| C2  | CI が build を検証していない                                                                                                                                                 | `npm run build` と、background.js に DOM 参照が混入していないかのスモークチェックを追加する         | S    |
| C3  | CI で Storybook のテストを実行していない (今回 76/76 成功するようになった)                                                                                                   | Playwright を導入したうえで `--project=storybook` を CI に追加する                                  | S    |
| C4  | store spec がモジュール状態をリセットしておらず、一部のテストが空振りしている (初期化テストが何も検証していない)                                                             | トップレベルの `beforeEach` で `resetStorageForTesting()` を呼ぶ。fake timers は `afterEach` で戻す | S    |
| C5  | 型情報付き lint を読み込んでいるのに、型情報を使うルールが 1 つもない (no-floating-promises を足すと 15 件検出)                                                              | `no-floating-promises` と `no-misused-promises` を有効にして、既存の違反を直す                      | M    |
| C6  | 重要ロジックが未テスト (RPC の handler と client が 0%、settings が 0%、store `getAll` が 0%、全体で statements 43%)                                                         | handler → RPC client → settings → getAll の順に spec を足す。coverage のしきい値も設定する          | M    |
| C7  | release.yml が build の**前に** version bump と tag を push している (build が失敗すると tag だけが残る)                                                                     | build と zip を先に実行し、push と Release は最後にする。`concurrency` と main 限定も追加する       | S    |
| C8  | `lint:js` の glob がクォートされておらず、macOS の sh では `src/**` が lint されない。prettier はどこでも検査されていない                                                    | `eslint .` にし、`lint:prettier` を追加する                                                         | S    |
| C9  | 未使用の依存 (`@types/sql.js`、`@eslint/compat`、`@eslint/eslintrc`、`chromatic`、`react-docgen-typescript`)、存在しない shim の参照、storybook の ESLint 設定の二重読み込み | 削除・整理する                                                                                      | S    |
| C10 | chromatic.yml が全ブランチの push で動く、アクションが `@latest`、dependabot に github-actions がない                                                                        | トリガーを絞り、アクションをバージョン固定し、dependabot に追加する                                 | S    |
| C11 | in-source テスト (`import.meta.vitest`) と `.spec.ts` が混在している。`includeSource` が `.tsx` を含んでいない                                                               | `.spec.ts` に統一し、`includeSource` と define を削除する                                           | S    |

---

## 5. 推奨する進め方

各フェーズを 1 PR にします (大きいものは分割)。毎回、型チェック・lint・ユニットテスト・Storybook テスト・ビルドが通ることを確認します。

1. **フェーズ 1: 安全網** (C1〜C4、C8、C11、旧コメントの修正)。挙動は変えない。工数は小さい。
2. **フェーズ 2: 実バグの修正** (A1〜A15)。それぞれ回帰テストを付ける。A1 と A13 は履歴同期の挙動が変わるので単独の PR にする。
3. **フェーズ 3: 重複の集約** (B1〜B8、B12)。A4、A7、A2 はここで根本的に解決する。
4. **フェーズ 4: 構造化** (3.1 の 1〜9、B9〜B11、B13、C5、C6)。store・App・worker の分割と、型付き RPC。
5. **フェーズ 5: 改名とストーリー ID の変更をまとめて 1 回で** (命名の統一とファイル移動)。Chromatic のベースラインを取り直すのも 1 回で済ませる。

---

## 6. オーナーに決めてほしいこと

- **Q1. 検索ドメインの置き場所**
  - 案 A (推奨): `client/history/search/` に移す。ルールどおりで、store spec の検索テストも移す。
  - 案 B: common に残し、CLAUDE.md に「純粋なドメインは単一コンテキストでも common に置いてよい」という例外を明記する。
- **Q2. 履歴取り込みのタイミングの変更 (A1)**: SW が起きるたびの全件取り込みをやめ、`onInstalled` / `onStartup` と前回時刻以降の差分取り込みにしてよいか。既存ユーザーの初回の挙動が変わります。
- **Q3. favicon の Google フォールバックの削除 (A15)**: 外部送信をやめる代わりに、一部で favicon が出なくなる可能性があります。
- **Q4. HistoryDropdown の副作用** (`window.open` / `navigator.clipboard`): pure-components 規約ではグレーゾーンです。props で注入する形にするか。
- **Q5. `.claude/settings.local.json` がコミットされている**: `git push:*` などの許可が clone した全員に適用されます。`.gitignore` に入れて、共有分は `settings.json` に移すか。
- **Q6. 改名を伴うフェーズ 5** (ストーリー ID が変わり、Chromatic のベースラインがリセットされる): 実施してよいか。また、どのタイミングで行うか。
