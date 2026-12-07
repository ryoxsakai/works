# テスト印刷（/print/）のデータ投入ガイド

テスト印刷が読むテーブルと、本番データを入れるときの書式です。
データはD1 `tutor-db` に入っています。画面からの編集機能はないため、SQLファイルを作成し、`wrangler d1 execute` で投入してください。

## 0. 初回セットアップ（テーブル作成）

```bash
cd worker
npm run db:migrate:print   # テーブル作成(何度実行しても安全)
npx wrangler d1 execute tutor-db --local --file=./seed/print_dummy.sql # ローカル開発用・任意
```

ダミーデータは「ダミー英単語帳」と「ダミー英文法問題集」という名前で入ります。
再実行しても既存の行は上書き・削除しません。投入前に同名の教材・単元が重複していないことを確認し、実行後は対象の単語50件・文法50題だけを検証します。サンプルは本番に再投入しません。

文法Ⅱの「英文法・語法 1000」で問題種別を使う場合は、固定文法の既存マイグレーションに続き、Worker の配信前に `worker/migrations/0007_fixed_grammar_question_types.sql` を適用します。種別を保存する独立テーブルは再適用可能です。種別 A〜E は原本の表示に基づき、記載のない問題は登録しません。本文、正答、解説は変更しません。

## 1. 単語

### word_books（単語帳）

| 列 | 型 | 必須 | 内容 |
|---|---|---|---|
| id | INTEGER | 自動 | |
| name | TEXT | ○ | 単語帳名。印刷時に左上のタイトルとして表示されます |
| sort_order | INTEGER | | 選択肢に並べる順番（小さい順） |

### word_entries（項目）

| 列 | 型 | 必須 | 内容 |
|---|---|---|---|
| book_id | INTEGER | ○ | word_books.id |
| no | INTEGER | ○ | 単語帳のNo（範囲指定に使う） |
| sub_no | INTEGER | ○ | 見出し語は `0`。派生語は `1, 2, …`（No.120の派生語1なら `no=120, sub_no=1`） |
| kind | TEXT | ○ | `'word'`（単語）または `'idiom'`（熟語） |
| headword | TEXT | ○ | 見出し語（英語）。熟語は `look forward to ~ing` のように書く |
| meaning | TEXT | ○ | 意味（印刷にそのまま出るので、テストに出したい形で書く） |
| example | TEXT | | 例文 |
| example_meaning | TEXT | | 例文の意味 |

- 同じ単語帳の中で `(no, sub_no)` が重複するとエラーになります（UNIQUE制約）。
- 1つの単語の派生語の数に上限はありません。派生語にも例文を入れられます。

### 原本どおりのUnitを持つ教材

100問区切りではない教材は、`migrations/word-book-sections.sql` をWorkerの公開前に適用し、`word_book_sections` に教材ID・Unit番号・先頭No・末尾Noを登録します。範囲は重複させず、全見出し番号をちょうど一度ずつ含めます。Unitがない教材の従来のSectionは変更しません。教材データは本番の非公開DBにのみ投入し、原本や転記データはコミットしません。

## 2. 文法

### grammar_books（問題集） / grammar_units（単元）

| テーブル | 列 | 内容 |
|---|---|---|
| grammar_books | name, sort_order | 問題集名、並び順 |
| grammar_units | book_id, name, sort_order | 所属する問題集、単元名（例：「時制」）、並び順 |

### grammar_questions（問題）

| 列 | 型 | 必須 | 内容 |
|---|---|---|---|
| unit_id | INTEGER | ○ | grammar_units.id |
| no | INTEGER | ○ | 問題番号（同じ単元の中で重複不可。「出題順」はこの順番） |
| type | TEXT | ○ | `'choice'` 4択 / `'order'` 整序 / `'error'` 正誤 / `'fill'` 空所補充・記述 |
| question | TEXT | ○ | 問題文（下の記法を参照） |
| choices | TEXT | choice・orderでは○ | JSON配列の文字列。4択は選択肢、整序は語群（印刷したい順で並べる） |
| answer | TEXT | ○ | choiceは正解の選択肢番号（1始まり。例：`'3'`）。それ以外は解答の文字列 |
| explanation | TEXT | | 解説（解答用紙に表示） |

#### 問題文の記法

- 改行は、そのまま改行として印刷されます（和訳の行と英文の行を分けるときなど）。
- 空所は全角で `（　　）`、または半角カッコと全角スペースで `(　　)` と書きます。
- 下線は `[u]下線部[/u]` と書きます。`type='error'` のときは、下線部に ①②③④ が自動で振られます。

#### 例

```sql
INSERT INTO grammar_questions (unit_id, no, type, question, choices, answer, explanation) VALUES
  (1, 1, 'choice', 'I (　　) to the library every Sunday.', '["go","went","am going","have gone"]', '1', '習慣は現在形。'),
  (1, 2, 'order',  '私は3年間ずっと英語を勉強している。
I (　　)(　　)(　　)(　　) three years.', '["have","English","for","studied"]', 'I have studied English for three years.', NULL),
  (1, 3, 'error',  'He [u]has visited[/u] Kyoto [u]last[/u] year.', NULL, '① has visited → visited', NULL);
```

## 3. 投入時の注意

- SQLの文字列中の `'` は `''` と2つ重ねてください（例：`don''t`）。
- `book_id` や `unit_id` は、`(SELECT id FROM word_books WHERE name = '…')` のようにサブクエリで指定すると、IDに依存しません（`print_dummy.sql` を参照）。
- 投入するには：`npx wrangler d1 execute tutor-db --remote --file=./seed/<ファイル名>.sql`


## 4. 既存データの表示名の更新とダミーの整理（本番・一度のみ）

対象の教材名と件数を確認してから、`worker` で実行してください。表示名だけを変え、既存の教材ID・設問番号・保存済みの設定を維持します。名前が重複している教材や、番号が欠けている教材は更新しません。

```bash
npx wrangler d1 execute tutor-db --remote --file=./migrations/0004_print_target_names.sql
node ./seed/build-print-dummy-cleanup.mjs > /tmp/works-print-dummy-cleanup.sql
npx wrangler d1 execute tutor-db --remote --file=/tmp/works-print-dummy-cleanup.sql
```

ダミー削除SQLは1ファイルとして実行します。対象は `print_dummy.sql` とすべての登録内容が一致する専用の単語帳・問題集だけです。同名でも中身や件数が異なる教材は残ります。残った場合は削除条件を緩めず、差分を調べてください。実行後に、3冊の新しい表示名、既存教材の件数、ダミー2冊が除かれたことを確認してください。

「英文法・語法1000」の訳を読み込む Worker の配信前に `migrations/fixed-grammar-question-translations.sql` を適用します。教材データは非公開DBにのみ投入します。
