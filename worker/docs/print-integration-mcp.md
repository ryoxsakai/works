# Works 印刷連携（MCP / Cloud PDF）

既存のQR印刷システムとは別に、紙に出さず、クラウド端末でPDFとQRを作れる読み取り専用の入口を追加する。MCPから印刷キュー・実機には送らない。

## テスト印刷

新しく同意された `print:read` または `print:manage` 専用接続で `prepare_works_test_print` を呼ぶ。既存の `schedule:read`、`print:write`、文法Ⅰの追加専用接続にはこの権限を追加しない。

- 既存QRを持っている場合: `{"raw":"WTEST1:V1:10:U1:A4P:S:1:A4P:BW:40-S-M-1"}`（例の教材ID・範囲は架空、実際の教材一覧から正確なものを指定）。
- 条件から作る場合: `{"config":{"mode":"word1","book":"10","unit":"U1","paper":"A4P","sides":"S","withAnswer":true,"answerPaper":"A4P","count":40,"order":"seq","direction":"meaning","seed":1}}`。
- `V1/V2/G1/G2/G3/R1` の全6モード、WTEST1問題付き・WTEST2解答のみ、既存のQR形式・同一シード・用紙・両面条件を利用する。問題用紙と解答用紙の実際のとじ方向を別々に持つ。
- 返却するJSONには、正確な選択に必要な印刷データ、ハッシュ、各パートのQRプレビューURLを含む。未選択教材や一般の教材管理ファイルの検索、認証トークン、R2オブジェクトキーは含まない。長文Ⅰや文法Ⅲは既存レンダラー側の教材全体バリデータが必要なため、選択教材の有効なパケット全部が含まれることがある。単語・文法の抽選は既存の範囲データから既存シードで実行する。
- PDFデータはスナップショットを固定するが、QRは旧来の仕様どおり現在の教材を参照する。教材編集があれば再プレビューする。
- MCP単体ではページ数は未検証（`pages:null`）。PDFそのものではない。

## クラウドPDF / QR出力

認証済みのMCP結果を**非公開のファイル**に保存し、利用時のWorksソースをチェックアウトしたクラウド端末上で実行する。Node 24、Playwright、Chromium、Poppler（pdfinfo・pdftotext・pdftoppm）が必要。

```sh
cd worker && npm ci && cd ..
# Playwrightの既定Chromiumでない場合はCHROMIUM_PATH=/path/to/chromiumを指定。
node scripts/render-works-print.mjs PRIVATE_SNAPSHOT.json NEW_PRIVATE_OUTPUT_DIRECTORY
```

任意の既存Chromiumパッケージ（例: クラウド端末の `@sparticuz/chromium`）を `WORKS_CHROMIUM_MODULE=/path/to/package/build/index.js` で指定できる。また `PLAYWRIGHT_MODULE` で既存Playwrightを選択できる。外部の有料レンダリングサービスやMac接続は不要。

実行中は任意URL・外部通信・実際のブラウザ/OAuthセッション・Web上の元データには接続しない。リポジトリの通常の `/print/?qr=1#job=…&part=Q/A` をそのまま、限定されたMCPスナップショットだけでレンダリングする。

出力（新規ディレクトリ、権限0700・ファイル0600）:
- 指定されたパートのみ `problem.pdf`、`answer.pdf`（別ジョブ）。
- `print-qr.svg`: 既存のQRライブラリと同じQR、印刷ステーションで使用。
- `validation.json`: 実ページ数、用紙寸法、推定用紙枚数、本文のDOM位置、PDFのページ数・文字位置（抽出可能時）・ラスタ化後の有効な描画範囲。QRモードでは本文・罫線・ベクター図形を維持し、紙面の赤い解答色だけを同等のグレーに置き換えます。画像だけに白黒フィルタを適用するため、画像のみのページでは文字抽出できない旨を明示します。判定不一致時は出力を確定しない。

フォントは外部へ通信せず端末にあるものを利用する。既存本番ブラウザまたはMacに導入したフォントとの一致、詳細なタイポグラフィ・各設問内の意味の確認は自動検査では保証されない。 `needs_visual_review:true` を残す。

## 教材管理PDFのQR

新しく同意された `materials:read` または `materials:manage` 専用接続で `prepare_works_material_print` を呼ぶ。テスト印刷の権限では呼べない。教材管理の正確なファイルIDを指定する:

```json
{"file_id":"<材料PDFのUUID>","settings":{"layout":"B","paper":"B4","up":2,"sides":"D"}}
```

`B` は冊子印刷（A3/B4、2面・両面）。`N` は通常（A4/B5/A3/B4、1面/2面、片面S/両面D）。既存ステーションの正規PDF検査を共有し、対象外・孤立フォルダ・内部アーカイブ・外部URL・PDFでないファイルは拒否する。PDF実体は教材管理専用の取得手順を使い、MCPのQR設定確認では全ページ数・面付けを推測しない。

結果JSONを非公開で保存して次のコマンドを使えば既存のQRライブラリによる `material-print-qr.svg` を生成できる。PDFは既に教材管理内に存在し、このコマンドで変更・印刷・再アップロードしない。

```sh
node scripts/render-works-print.mjs --material PRIVATE_MATERIAL_RESULT.json NEW_PRIVATE_OUTPUT_DIRECTORY
```

## 非公開データの扱い

MCP応答・スナップショット・PDF・教材QRは公開リポジトリや共有ストレージにアップロードしない。QRは印刷機器の設定情報（教材識別子）であり、実データを取得するには既存の本人認証が必要。学生氏名・通学情報・授業記録はこの機能の対象外。テストは別の合成DB・合成R2で行い、本番データに書き込みや印刷ジョブを送らない。
