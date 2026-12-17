# Works テスト印刷QR

専用入口は `/print/qr/`。既存の本人認証を必須とし、通常のテスト印刷とは設定を分ける。MacのExam専用 `EXAM1` と互換ではない。

例：`WTEST1:V2:TARGET-HEAD:01:A4P:S:0:N:BW:-`

| フィールド | 内容 |
| --- | --- |
| WTEST1 / WTEST2 | 従来の問題あり / 解答のみ（旧印刷ステーションでは未対応） |
| MODE | V1 / V2 / G1 / G2 / G3 / R1（単語Ⅰ・Ⅱ、文法Ⅰ・Ⅱ・Ⅲ、長文Ⅰ） |
| BOOK | Worksの教材ID（英数字・ハイフン）。固定教材のキーは大文字化 |
| UNIT | V1は `U5` または `R401-500`、G1は単元ID。他は2桁の単元／回 |
| PAPER | A4P（A4縦）・B5P（B5縦）・A3L（A3横）・A4L（A4横・A3横の縮小）。各モードの対応用紙のみ |
| SIDES | S（片面）、DL（両面・縦）、DS（両面・横）。別紙ごとのとじ方向は下記を参照 |
| ANSWER | 0（問題のみ）・1（解答あり、別紙）・2（解答のみ、WTEST2専用） |
| ANSWERPAPER | 解答紙のA4P／B5P／A3L／A4L。解答なしはN |
| COLOR | BW（白黒の固定値） |
| OPTIONS | V1/G1は `問数-S/R-S/M/X-SEED`（掲載順／ランダム、スペル／意味／対象外、抽出用シード。掲載順でも同じ抜粋を再現するために保持）。R1はタイトル表示T／非表示H。他は `-` |

- 1QRは一単元／一連続範囲、1部。問題・解答は別の印刷ジョブにし、複数ページでも発行し、各ジョブのページ数と用紙枚数をQRのそばに表示。小さすぎる字への自動縮小やページの切り捨ては禁止。
- 内容を出すには `/print/?qr=1#job=<URLエンコード済みQR>` を開く。問題だけは `&part=Q`、解答だけは `&part=A` をフラグメントの末尾に加える。用紙ごとの出力は必ず分ける。プレビューでは形や対象の照合・改ページを検証し、問題・解答のページ数を `body[data-works-qr-ready="true"]` のデータ属性に出す。認証・解決・紙面照合に失敗する場合は送信不可。QRに秘密・生徒名・本文は含めない。読み取った文字列をURLやコマンドとしてそのまま実行しない。未知／対象外のモードや日程は推測せず拒否。
- QRは印刷条件で、古い版を固定保存するものではない。ランダム出題は同じ問題プールと同じシードなら同じ抽出になる。
- ブラウザー画面は自動印刷を行わない。Mac側は別途、白黒・片面両面・1部の既定と2ジョブ分離を強制した上で、紙なし検証後に実機で確認する。
- QRライブラリは [qrcode-generator 2.0.4](https://www.npmjs.com/package/qrcode-generator/v/2.0.4) の未改変版。Copyright (c) 2009 Kazuhiko Arase (MIT)。

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the “Software”), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED “AS IS”, WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.

## iPhoneの専用画面

QRを作成する画面は `/print/qr/`。旧 `/print/?qr=1`（ジョブのない入口）からも転送しますが、通常のテスト印刷に導線は置きません。画面は既存のWorksスタイルを使い、ホーム画面アイコンは既存のWorksロゴから青緑へ色だけを変更しています。`/print/?qr=1#job=…&part=Q/A` は従来通り印刷機器が利用する認証済みプレビューです。

専用画面から同一オリジンの印刷フレームを使い、既存の教材一覧・ページ割りを検証した後にQRを出します。設定は種別と教材IDをキーに端末のlocalStorageへ保存します。問題のみ／解答つき／解答のみはQR上、紙・両面・出題順などはQR下です。用紙が変えられない教材には用紙の選択は出しません。用紙などを切り替えても同じQR画面内では抽出シードが維持されます。


### Targetの100問、両面時の綴じ方向

単語ⅠのTargetシリーズは50問・A4縦またはB5縦／100問・A3横または縮小A4横。どちらも問題・解答を各1枚、片面で出力します。100問のQRは `V1`、`A3L` または `A4L`、`S`、解答付きなら解答にも同じ用紙です。同じ単元の登録語数が選択数に満たない場合は登録分が上限です。ほかの単語Ⅰは従来どおりA4縦・50問までです。

両面の選択肢は1つ。QRに問題側のとじ方向を入れますが、**Mac側では解答に問題側のとじ方向を流用しないでください**。各用紙でA4縦・B5縦は長辺（DL）、横向き（A3横・A4横）は短辺（DS）、片面はSを使用します。既存コードのDL/DSは両面として読み、各パートの実際の向きはプレビューの `data-works-qr-problem-sides`・`data-works-qr-answer-sides` に従います。解答は別ジョブ・別紙です。

### 解答のみ
`WTEST2:G2:GRAMMAR-FINAL-STANDARD:01:A4P:S:2:A4P:BW:-`。`ANSWER=2` のみを受理し、両用紙欄を解答の用紙に揃える。旧 `WTEST1` のコードは変更せず、旧受信機で問題が誤印刷されないよう新しい接頭辞を使う。
解答のみでは `part=A` のみ有効。省略時もA、`part=Q` は拒否。ページ数の検証は解答のみ。プレビューから問題紙を外し、`data-works-qr-problem-pages` は 0 とする。Mac受信機は解答ジョブを1件だけ送る。WebではQRの「解答プレビューを開く」からブラウザーの印刷も可能。


### A4横の縮小印刷
`A4L` はA3横で組版してから約70.7%に等倍縮小し、A4横（297×210mm）のPDFにします。A3横を選べる文法Ⅰ・Ⅱ、長文Ⅰ、単語ⅠのTarget 100問に対応します。問題と解答は既存どおり別ジョブ・別紙です。Mac側は同じA4用紙を使い、PDFが横向きの841.89×595.28ptであることを検証します。両面は短辺とじです。

### 文法ポイント集（単語Ⅰ）
認証後の単語帳一覧に登録済みの講を個別に選びます。A4縦、初期は最大50問で、収録数が少ない講はその講の件数まで。英語から意味を一つ答える方式で、問題と解答は別紙です。章選択のQRは既存の `V1`・教材ID・`U<講番号>`・出題方向 `M` を使います。素材は認証付きのデータベースで管理し、静的ファイルやQRには含めません。

### QR出力の印刷余白
全用紙で、用紙サイズに合わせた後に96%で中央に配置します。組版とページ数を維持し、断裁されやすいヘッダーの周囲に余白を取ります。通常のテスト印刷には適用しません。

### B5縦の印刷
`B5P` はA4縦の組版・改ページを維持し、約86.5%に等倍縮小してJIS B5縦（182×257mm）で出力します。A4縦対応の全モードで利用できます。両面時は長辺とじです。単語Ⅰの問題と解答は同じ用紙サイズ、他モードは別々に選べます。
