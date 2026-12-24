# Works MCP 増設（管理者向け）

従来の授業予定・授業記録等の `/mcp`、文法Ⅱ編集専用の `/api/print/mcp`、文法Ⅰ例文集追加専用の `/api/print/grammar1-import/mcp` は従来の認可を維持する。これらの既存接続に新しい管理権限を付与しない。

## 新しい接続

| 対象 | 閲覧専用 | 閲覧・管理 |
| --- | --- | --- |
| テスト印刷 | `https://works.lrnr.jp/api/print/catalog/mcp` (`print:read`) | `https://works.lrnr.jp/api/print/manage/mcp` (`print:manage`) |
| 教材管理 PDF | `https://works.lrnr.jp/api/material-library/catalog/mcp` (`materials:read`) | `https://works.lrnr.jp/api/material-library/manage/mcp` (`materials:manage`) |
| 生徒情報 | `https://works.lrnr.jp/api/student-management/catalog/mcp` (`students:read`) | `https://works.lrnr.jp/api/student-management/manage/mcp` (`students:manage`) |

必要な対象・権限だけを新規接続する。管理用は同じ対象の閲覧を含む。閲覧専用は変更・プレビュー作成・変更履歴の参照を許可しない。対象ごとの認可メタデータは `/.well-known/oauth-protected-resource` + MCP パス。同じ Works の OAuth サーバーを使い、認可・交換・リフレッシュ時には正確な resource を指定する。既存トークンの再利用・権限昇格は不可。管理者本人が新しい権限を確認して明示的に同意すること。

## 利用順

1. **テスト印刷**：教材カタログを読み、正確な教材 ID・回・問題番号に対する現行 revision を取得する。登録済みの教材データを指定された範囲で差分準備し、差分確認後のみ反映する。全対象の比較と変更履歴を原子的に保存する。必要なら保持された過去版の復元差分を準備する。私有 JSON の文法Ⅲ・長文Ⅰは専用の非公開版管理を使い、元ファイルは上書きしない。
   - [print-management.md](print-management.md)
2. **教材管理 PDF**：正確なフォルダ・ファイル ID を選び、非公開 SHA-256 確認付きチャンクで送受信する。追加・置換の確定は明示された差分のみ。置換は元 ID と旧バイトを保持し、新版参照だけを変更する。公開共有・削除・任意 URL は提供しない。
   - [materials-management-mcp.md](materials-management-mcp.md)
3. **印刷連携**：テスト印刷では現在の設定・QR と限定された内容スナップショットを作成する。クラウド CLI による PDF、QR（SVG）、ページ数・レイアウトの検査結果を生成できる。教材 PDF の QR は教材範囲の接続でのみ作成し、既存印刷ステーションを使用する。物理プリンターへの送信は MCP から行わない。
   - [print-integration-mcp.md](print-integration-mcp.md)
4. **生徒情報**：プロフィールキーと可能な場合は登録生徒 ID を確認する。既存画面と同じ名前キー・割当を使用し、曖昧な同姓同名や未登録生徒は推測して編集しない。目標、志望校、授業方針、割当済み教材の章進捗を個別指定して差分確認・確定する。履歴のある項目のみ復元可能。新規行の自動削除は行わない。
   - [student-management-mcp.md](student-management-mcp.md)

準備・読取と確定操作を区別し、内容を読み戻してから完了とする。認証情報、非公開教材、PDF バイト、生徒の個人情報は承認された非公開の作業環境でのみ取り扱う。教材の構文・正答や生徒本人の識別を、機械的な検証だけで保証しない。
