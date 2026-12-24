# 生徒情報 MCP（新規の分離された権限）

既存の Works MCP やブラウザの授業管理と独立。既存の OAuth 接続・トークンに権限は追加しない。

- `students:read`：生徒プロフィールキーの検索と、指定されたプロフィールの現行値の取得のみ。
- `students:manage`：上記に加え、差分準備、確定、変更履歴の閲覧、選択した変更の復元。履歴は過去の個人情報を含むため、閲覧専用接続には表示しない。
- 両方とも、所持者本人の新規 OAuth 同意と、接続固有の有効な認可が必要。準備済み差分は15分間有効で、他の接続に渡せない。

## 読み取り

1. `list_managed_student_profiles`：登録済み生徒のカレンダータグ（なければ名前）または既存の目標、志望校、授業方針、使用教材に存在するプロフィールキーを検索。文字列は部分一致だが、結果は正確なキーのみ。次ページは `next_cursor`。
2. `get_managed_student_profile`：上記から完全一致の `profile_key` を指定。登録生徒IDが分かる場合は `student_id` も指定する。現在の記録、各行のID、更新用の `revision` を返す。

現在の Tutor 画面は名前キーで目標等を共有している。プロフィールキーを独立した一人の生徒と断定しない。登録生徒が1件なら、そのIDを編集時に明示する。複数の登録生徒が該当したり、別のカレンダータグへの名前エイリアスになっていたりする場合は編集不可。カレンダー上にしか存在せずプロフィールも登録されていない新規生徒は検索・作成対象外。

## 編集（削除なし）

`preview_managed_student_updates` に `profile_key`、登録生徒が1件なら `student_id`、直前の `revision`、名前キーの共有を確認する `shared_name_acknowledged:true`、そして1〜12件の `changes` を渡す。

- `lesson_approach`：`text`（null は空欄）。授業方針 `student_prefs.memo` のみ。授業ごとのメモではない。
- `goal`：既存 `goal_id` と `text` または `completed`。
- `add_goal`：`category`（short/mid/long）と `text`。同一カテゴリの同文は重複登録不可。
- `school_rank`：既存 `school_id` と `rank`（1〜3またはnull）。順位入替は旧順位の解除・変更も同じ差分に明示する。
- `add_school`：`school_type`（private/national）、`school_name`。私立は現行画面の医学部一覧から選択。新規志望校の順位は空欄。
- `chapter_completed`：割当済み `link_id`、`material_id`、`chapter_id`、`completed`。教材の重複割当や別の生徒の章は編集不可。

差分を確認して、`apply_managed_student_updates` に同じプロフィールキー、`preview_id`、`proposal_hash`、`confirm:true` を渡す。登録ID・現行値の一括照合と履歴書き込みを一つのDBトランザクションで実施。別の変更があれば全部中止。同じ差分の再送は二重更新しない。結果を確認後は現在値を再取得する。

## 履歴・復元

`list_managed_student_history` は管理権限で指定プロフィールの変更履歴を読む（新方式の変更のみ）。`preview_managed_student_restore` は直前のプロフィールリビジョンと `change_id` を指定。任意の1始まり `change_indexes` で復元する差分を選べる。履歴の変更後と現在の対象が一致する場合のみ、明示した差分を再確認して同じ apply ツールで実行する。生徒情報や教材の新規追加行は自動削除しない。異なる変更項目は明示的に選択して復元できる。元々未入力・未チェックだった行は、行の削除をせず空欄・未チェックへ戻す（行の存在と更新日時は元に戻さない）。

実装は現行ブラウザと同じ D1 テーブルを対象とする。授業予定、生徒の氏名・識別情報、授業メモ、教材割当・削除、印刷は対象外。配布物・他の生徒の情報にはアクセスしない。ユーザーから指定された範囲に限って実行する。
