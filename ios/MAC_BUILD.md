# Mac でのビルド手順（Claude Code 向け）

Ryohei の了承（12/24「Macでビルド」）の範囲: シミュレーター用ビルドとエラー修正まで。
本番DB・main・App Store Connect・実機への配布・審査提出には触れない。

1. `~/cost system` で `git status`。変更があれば `git worktree add ../cost-system-ios claude/appstore-native-plan` で別フォルダにする（作業中の変更は触らない）。なければ `git fetch && git checkout claude/appstore-native-plan && git pull`
2. `which xcodegen`。無ければ **入れる前に Ryohei に聞く**（`brew install xcodegen`）。断られたら Xcode で新規 iOS App（SwiftUI，iOS 17，Bundle ID app.costra.ios）を `ios/` に作り，`ios/Costra` のファイルとローカルパッケージ `ios/Packages/UpdateBanner` を追加する
3. `cd ios && xcodegen generate`
4. `xcodebuild -project Costra.xcodeproj -scheme Costra -destination 'platform=iOS Simulator,name=iPhone 16' -configuration Debug build`（シミュレーター名は `xcrun simctl list devices available` で確認）
5. エラーを直して同じブランチに commit・push。直した点を短く報告
6. 余裕があれば: Web の開発サーバーを**ローカルの開発用DB**で起動（`.env` の本番 DATABASE_URL は使わない）し，シミュレーターでログイン → ホーム → 仕入履歴 → 日報を確認。伝票・売上締めの「読み取り」は有料AIなので押さない（手入力での保存のみ可）
