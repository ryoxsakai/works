# テスト印刷の専用管理MCP

新規同意が必要な専用接続のみ。従来の `schedule:read`、
`print:write`（文法Ⅱ専用）、`print:grammar1-import`（文法例文集の追加専用）
の既存接続・許可範囲は変更しない。

- `print:read`: `list_print_catalog`、`search_print_items`、
  `get_print_item`。
- `print:manage`: 上記に加えて、差分プレビュー・確認済み適用、
  管理用履歴、復元プレビュー。

## 教材を確認

カタログは教材種別（省略なら6種）、登録済み親ID・シリーズキー・回を返す。
単語Ⅰ/文法Ⅰは検索・番号順のページ送りと、正確な項目の取得・revisionを提供。
`get_print_item` の target 例（ID・番号・キーは実際のカタログで確認する）:

- `{kind:"word1",book_id:1,no:10,sub_no:0}`（派生語は実際の sub_no）
- `{kind:"grammar1",unit_id:1,no:10}`
- `{kind:"word2",series_key:"target-head",test_no:1}`
- `{kind:"grammar2",series_key:"grammar-1000",test_no:1}`（回の印刷用データ）
- 上の文法Ⅱ target に `no` を追加すると、編集対象の正確な設問とrevision。
- `{kind:"grammar3",series_key:"rapid",test_no:1}`
- `{kind:"reading1",series_key:"english-interpretation-basic",test_no:1}`

単語Ⅱの print_payload、文法Ⅱの test/print_item は既存印刷用バリデータを通したもの。
文法Ⅲ・長文Ⅰはブラウザで選択される非公開R2版または同じ既存フォルダ内の
優先版を、既存レンダラーのバリデータで確認する。公開URL・任意R2キーは返さない。
回を省略すると確認できた単元/回の一覧を取得する。未取得の版の存在を断定しない。

## D1の安全な編集

1. 正確な target の `get_print_item` でrevisionを得る。
2. `preview_print_changes({edits:[{target,expected_revision,operation:"update",changes:{...}}],reason})`
   で選択したフィールドだけの差分を確認。15分有効・最大20対象・180KBの入力。
3. `apply_print_changes({preview_id,proposal_hash,confirm:true})`。
4. 変更後に取得し直し、印刷用データと履歴を照合。同一プレビューの再送は二重更新しない。

単語Ⅰ: kind(word/idiom)、headword、meaning、example、example_meaning。
文法Ⅰ: type、question、choices、answer（選択式は正答番号を文字列で指定）、explanation。
既存形式や選択肢数の変更は拒否する。既存教材の未登録項目は
明示的な `operation:"add"` と、未登録状態のrevisionでのみ追加できる。
単語Ⅱ: 正確な同一シリーズ・回の全 payload。新規回は登録可能な範囲の空きのみ。
完成テスト・直前語彙は新しいpayloadのSHA-256を記録する。
文法Ⅱ: 現在印刷できる既存設問の stem、options、answer_label、answer_text、
explanation、既存編集仕様で許可された translation。形式・回・設問数は維持する。

適用時は全対象の保存済み前状態と一致することをD1単一トランザクション内で検証。
競合・制約エラーなら変更・履歴とも全件中止する。履歴は管理接続のみ。
`get_print_change_history({change_id})` で実際の保存差分を取得し、
`prepare_print_restore({change_id,reason})` で変更全体の逆差分を準備し、
通常同様に apply する。後続の別編集が1件でもあれば復元を拒否する。
追加の取り消しは当該変更の完全一致する新規項目だけに限定し、一般削除は提供しない。

現段階では文法Ⅲ・長文Ⅰの非公開ファイル本体には書き込まない。
D1とR2にまたがる履歴・既存版の置換・競合制御を伴うため、D1の原子的編集と
同一の安全性を保証する仕組みなしに置換・削除しない。
