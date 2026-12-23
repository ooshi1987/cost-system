import SwiftUI

struct RootView: View {
    @EnvironmentObject private var session: SessionStore

    var body: some View {
        switch session.state {
        case .loading:
            ProgressView("読み込み中")
        case .signedOut:
            LoginView()
        case .signedIn(let current):
            MainTabView(current: current)
                .id(current.store?.id) // 店舗を切り替えたら画面を読み直す
        }
    }
}

struct MainTabView: View {
    let current: MobileSession

    var body: some View {
        TabView {
            HomeView()
                .tabItem { Label("ホーム", systemImage: "house") }
            SlipCaptureView()
                .tabItem { Label("伝票", systemImage: "doc.text.viewfinder") }
            DeliveryHistoryView()
                .tabItem { Label("仕入履歴", systemImage: "list.bullet.rectangle") }
            SalesCloseView()
                .tabItem { Label("売上締め", systemImage: "yensign.circle") }
            DailyLedgerView()
                .tabItem { Label("日報", systemImage: "calendar") }
        }
    }
}

/// 写真を外部の AI で読み取ることの説明と同意（App Store 審査 5.1.2）。初めて読み取る前に出す。
struct AIConsentView: View {
    static let storageKey = "aiConsentAccepted"
    let onAccept: () -> Void
    let onCancel: () -> Void

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(alignment: .leading, spacing: 16) {
                    Image(systemName: "sparkles.rectangle.stack")
                        .font(.system(size: 44))
                        .foregroundStyle(.tint)
                    Text("写真の読み取りについて")
                        .font(.title2.bold())
                    Text("Costra は，撮影した納品伝票やレジ締めの写真を Anthropic 社の AI（Claude）に送って，品名・数量・金額を読み取ります。")
                    Text("送るのは写真と読み取りに必要な指示だけです。読み取った内容は保存前に必ず画面で確認でき，写真はお店の記録として Costra に保存されます。")
                    Text("同意しない場合も，ホーム・仕入履歴・日報と手入力は使えます。")
                        .foregroundStyle(.secondary)
                    Link("プライバシーポリシー", destination: AppConfig.privacyPolicyURL)
                }
                .padding(24)
            }
            .safeAreaInset(edge: .bottom) {
                VStack(spacing: 8) {
                    Button(action: onAccept) {
                        Text("同意して読み取る").frame(maxWidth: .infinity)
                    }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.large)
                    Button("今はしない", action: onCancel)
                }
                .padding()
            }
        }
    }
}
