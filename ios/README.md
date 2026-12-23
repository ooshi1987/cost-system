# Costra iPhone アプリ（SwiftUI）

Web 版（このリポジトリの Next.js）と同じ API・同じデータを使うネイティブアプリ。初版は現場向けの5画面。

| タブ | 中身 | 使う API |
|---|---|---|
| ホーム | 今日の状況，今月の売上・仕入・経費，直近7日 | `GET /api/mobile/dashboard` |
| 伝票 | 書類スキャンで撮影 → AI読み取り → 確認・保存，手入力 | `POST /api/delivery-slips/ocr`, `POST /api/delivery-slips` |
| 仕入履歴 | 月ごとの伝票と明細 | `GET /api/mobile/delivery-history` |
| 売上締め | レジ締めを撮影 → 読み取り → 照合して登録 | `POST /api/sales/ocr`, `POST /api/sales/close`, `GET /api/sales/close` |
| 日報 | 月ごとの売上・経費・差引 | `GET /api/mobile/daily-ledger` |

ログインは `POST /api/mobile/login`（トークンを Keychain に保存し `Authorization: Bearer` で送る），店舗切替とログイン中の情報は `/api/mobile/session`。
メニュー・レシピ・食材マスタ，料金プラン，店舗・スタッフ管理は Web 版で行う（アプリ内に購入導線は置かない）。

## 構成

- `Costra/` アプリ本体
- `Packages/UpdateBanner/` 「新しいバージョンが公開されています」の帯。iTunes Lookup で最新版を調べ，× で閉じると次の起動まで出さない。他のアプリでも `.appUpdateBanner()` を付けるだけで使える
- `project.yml` XcodeGen の設定（`xcodegen generate` で `Costra.xcodeproj` を作る）

## 開発

1. Mac で Web 版の開発サーバーを起動（`npm run dev`，開発用DBにつなぐ。本番DBには書かない）
2. `cd ios && xcodegen generate && open Costra.xcodeproj`
3. Signing でチームを選び，シミュレーターで実行（Debug は `http://localhost:3000` につなぐ）
4. 実機では `project.yml` の Debug の `COSTRA_API_BASE_URL` を Mac のIPに変える

パッケージのテスト: `cd ios/Packages/UpdateBanner && swift test`（iOS 向けなので Xcode から実行）

## 審査前に要るもの

- アイコン（1024×1024）を `Costra/Resources/Assets.xcassets/AppIcon.appiconset` に入れる
- プライバシーポリシーのページ（`AppConfig.privacyPolicyURL`，Web 側にまだない）
- 審査用のデモアカウント（本番にデモ店舗を作る）
- Bundle ID（仮に `app.costra.ios`）と App Store Connect のアプリ登録
