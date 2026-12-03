# たいたい

iPhone向けの端末内保存PWA。現在の実装は架空データ専用の実機検証版です。

## Codex Cloudでの再現

Node.js 22.13以上（検証は24系）、Chromium、Popplerの `pdfinfo`、`pdftotext`、`pdffonts`、`pdfimages`、`pdftoppm` を用意します。Nodeの依存は公開npmレジストリからロックファイルで取得します。実行時のネットワーク依存はありません。

```sh
npm ci --ignore-scripts --omit=optional
npm run check
npm test
```

システムChromium以外を使う場合は `CHROMIUM_PATH` を指定するか、`npx playwright install chromium` でPlaywright付属版を用意します。CloudではローカルサーバーのバインドとChromium起動を許可してください。テストはローカルホストと一時領域を使用します。通常の閲覧は `python -m http.server 4173 --bind 127.0.0.1 --directory public` で開始できます。

基準版からの更新とデータ保持を検証する場合は、基準コミットの配信資材を別ディレクトリに展開します。

```sh
baseline_dir=$(mktemp -d)
git archive 03929fdc6b173137b10dd7e71c9dbfb36fc7b1aa | tar -x -C "$baseline_dir"
TAITAI_BASELINE_DIR="$baseline_dir" npm test
```

## 開発原本と配信物

- `public/` が配信対象。開発原本、設計書、テスト、npm依存、試験出力は配信しません。
- `prepare.mjs`、`sw-template.js` はService Worker生成元です。配信資材を更新したら `npm run build`、検証には `npm run check` を使います。チェックは公開許可リスト、同梱資材のハッシュ、生成済みWorkerの一致を検査します。
- `vendor-lock.json` は配信依存の版、由来、ハッシュです。npm由来の同梱品を更新するときはロック済みパッケージの該当ファイルをコピーします。Noto Sans JPは公式の可変TrueTypeをFontToolsでウェイト400に固定した既存資材を保持します。ライセンスは `public/vendor/` にあります。
- `make-assets.py` はPillowを使う見本資材の生成元です。見本画像は生成済みで、通常のチェックや配信にPillowは不要です。テストと試作品には架空の素材だけを使用します。

## 配信移行手順

**現在のPages公開元は `main` の `/`。この状態では本変更をマージしないでください。** ルートを配信したままマージすると、開発ファイルが配信対象になり、アプリもルートから移動します。

レビュー後、保守担当が次の順で実行します。

1. 現行PagesのコミットとHTTPSを確認し、GitHub Pagesの公開元を Settings → Pages → Build and deployment → Source → **GitHub Actions** に変更する。切り替え後の公開状態を確認する。切替時の公開状態は本PRでは未検証。
2. PRをレビューしてマージする。
3. Actionsの **Publish Pages** を `main` で手動実行する。ワークフローは `public/` だけを成果物として送信し、`main` 以外では配信ジョブを開始しない。
4. `https://growth-note-lab.github.io/` で本体、マニフェスト、Service Worker、印刷・オフラインを確認する。公開URLに `/README.md`、`/package.json`、`/tests/browser.cjs`、`/docs/data-design.md` を付けて、開発ファイルが配信されないことを確認する。問題があれば公開元変更前の設定と基準版の資材への復旧を検討し、開発ファイルを含むmainルートへそのまま戻さない。

CSPとWorkerの資材検査は意図しない通信や不完全な更新を抑えます。配信元の管理権限が失われた場合に完全な保護を提供するものではありません。アプリの専用オリジンを維持し、GitHubの管理権限と外部依存をレビューします。

## 次工程

正式版の保存構造、印刷履歴、長期保存、暗号化バックアップの設計は [docs/data-design.md](docs/data-design.md) を参照してください。
