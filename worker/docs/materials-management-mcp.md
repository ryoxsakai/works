# 教材管理 PDF MCP（private）

既存の教材ライブラリの D1/R2 をそのまま利用する。新規のストレージ、公開共有、印刷ジョブ、課金設定変更は行わない。テスト印刷の内部データフォルダは、この教材管理の対象外。

## 権限

- `materials:read`: 既存の認証済みオーナーのための、PDF フォルダ・ファイル一覧、PDF の読み出しのみ。
- `materials:manage`: 上記に加え、明示された変更の差分作成、非公開のバイト転送、結果確認と反映、同じ接続に属する変更記録の取得。
- 既存の OAuth グラントに追加しない。新規の独立スコープへの明示的な同意と、`WORKS_MATERIAL_MANAGEMENT_ENABLED=true` が必要。
- 削除、移動、既存ファイル名の変更、任意の R2 キー／URL、共有リンク発行は提供しない。MCP 呼出しの結果に PDF バイトを含めるのは依頼された転送のみ。取得したバイトは非公開の作業領域で処理する。

## ツール

1. `list_material_pdf_folders({folder_id:null|UUID,query?,cursor?,limit?})`、`list_material_pdfs`（同じ引数）で正確な ID を選ぶ。null はルートを表し、名前の推測では選ばない。100 件まで、ID 順カーソル。
2. `get_material_pdf({file_id})` で現在の revision、SHA-256、byte length、chunk size/count を取得する。32 MiB を超える PDF の読み出しはブラウザで行う。
3. `read_material_pdf_chunk({file_id,revision,index})` を 0 番から順に実行し、データを非公開の作業領域で結合する。各チャンク SHA-256 と完成ファイル SHA-256 を確認する。変更された revision は拒否される。
4. `prepare_material_pdf_change` で差分を作成する。操作別の厳密な入力は以下のとおり。
   - `{operation:"create_folder",folder_id:null|UUID,name}`（親フォルダ）
   - `{operation:"add_pdf",folder_id:null|UUID,name,byte_length,sha256}`
   - `{operation:"replace_pdf",file_id,revision,byte_length,sha256}`（ID、名前、フォルダ、素材コード、並び順は維持。revision は現在の get_material_pdf の値）
5. PDF の場合、分割したバイトを `upload_material_pdf_chunk({preview_id,index,base64,sha256})` でステージする。SHA-256 は小文字 64 桁、240,000 bytes/チャンク、8 MiB/upload、15 分の確認期限。アップロード先は利用中の OAuth ファミリーと preview ID に固定される。別の内容で同一チャンクを上書きできない。
6. 差分と対象を照合し、明示的に依頼された時だけ `apply_material_pdf_change({preview_id,diff_hash,confirm:true})` を呼び出す。必要なチャンクを組み立てて全バイトの SHA-256、PDF ヘッダー／終端マーカーを確認する。これは PDF の内容・構文・印刷レイアウトの完全な検証ではない。
7. `get_material_pdf_change({change_id})` で保存済み差分と結果を確認し、一覧または get_material_pdf で再取得する。preview ID と receipt ID は同じ。再実行は保存済み receipt を返し、二重更新をしない。

## 競合と保存

- ネイティブ教材管理の `materialSnapshot` と同じ全メタデータグラフを D1 トランザクション内で比較し、差分作成後に変更が入った場合は中止する。ネイティブの最大 2,000 件/種の制限に従う。新しいフォルダ・ファイルは同一親の同名を拒否する。
- 元ファイルの R2 キーは `materials/<file_uuid>`。差し替えでは `materials/<file_uuid>/versions/<preview_uuid>` に新しいバイトを条件付きで保存・読み戻し検証してから、D1 の参照だけを変更する。旧バイトは保持される。新キーは同一 file UUID に属する UUID 版だけが有効で、任意キーを許可しない。既存の認証済みブラウザ PDF ダウンロードと教材 QR は同じファイル ID で最新版を取得する。
- 確認期限が切れた一時チャンクは同じ接続の次回差分作成時に少数ずつ削除する（確定した旧版／教材本体は削除しない）。保存結果不明や競合時に未参照の新しい版が残る場合がある。実際の教材ファイルを誤削除しないため自動削除・復元は行わない。
- 上限を超える PDF や完全な構造／レイアウト確認は通常の教材管理画面または非公開のファイル作業を使用する。
