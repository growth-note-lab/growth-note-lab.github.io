# iPhoneのJPEGバックアップ復元

公開コミット 71abb8c1c2e0f0f5e4c338a341cff9d5ef536ec1 の端末内変換は Canvas の JPEG 出力を保存していた。作成時は MIME・容量・寸法を確認し、バックアップへそのまま渡していた。これに対し復元は認証・復号後に APP1 や COM などを拒否した。保存時と復元時の基準差が原因。

合成画像2件・2枚について Canvas 出力直後に架空の APP1 を挿入し、公開コミットそのものの実装で保存、TTVOL001生成、復元拒否と現用の版・件数保持を再現した。検証専用の暗号化ファイルは tests/fixtures/legacy-canvas-app1.taitai。生成に使った平文とパスフレーズは架空の固定値。iPhone実ファイルのセグメントは取得・確認していない。Appleプラットフォーム向けWebKitのCanvasコードは画像のバイト列生成を ImageIO へ委譲しており、Canvas出力のAPPセグメント集合をアプリが前提にできない。

新規写真の保存、既存写真のバックアップ書出し、試験帳票のPDF埋め込み、認証後の復元でJPEGを正規化する。JPEGの先頭からEOIまで構造を検査し、APP／COMを除去する。JFIFとAdobeの符号化識別に必要なものは定型の最小バイト列から再生成する。EXIF・GPS、XMP、コメント、ICCなどの元APPデータはコピーしない。圧縮画像データ、量子化・符号テーブル、画素寸法は保持し、再圧縮しない。CanvasのデフォルトsRGBで生成したアプリ写真が対象。端末表示、印刷色、HEICからの向きはiPhoneで再確認する。

従来形式も暗号認証後に同じ処理を適用する。正規化した画像が寸法検査とデコード検査を通り、全データ・関連が検証済みの場合だけ現用領域を切り替える。元のバックアップファイルと旧データ領域は保持する。画像構造が不正、認証が失敗、またはデコード不能なバックアップは復元を中止し、現用を維持する。暗号形式と読取互換性は既存のまま。

- https://github.com/WebKit/WebKit/blob/main/Source/WebCore/html/HTMLCanvasElement.cpp
- https://github.com/WebKit/WebKit/blob/main/Source/WebCore/platform/graphics/cg/ImageUtilitiesCG.cpp
- https://html.spec.whatwg.org/multipage/canvas.html#serialising-bitmaps-to-a-file
- https://www.itu.int/rec/T-REC-T.81
