import SwiftUI

/// 起動時と前面に戻ったときに最新版を調べ，新しい版があれば帯を出す。
@MainActor
public final class UpdateBannerModel: ObservableObject {
    @Published public private(set) var release: StoreRelease?
    /// × で閉じたら，次に起動するまで出さない（メモリ上だけで覚える）
    private var dismissedThisLaunch = false
    private let checker: UpdateChecker
    private let installedVersion: String
    private var lastCheck: Date?

    public init(checker: UpdateChecker = UpdateChecker(), installedVersion: String = Bundle.main.shortVersion) {
        self.checker = checker
        self.installedVersion = installedVersion
    }

    public var isVisible: Bool { release != nil && !dismissedThisLaunch }

    public func check(force: Bool = false) async {
        guard !dismissedThisLaunch else { return }
        // 前面に戻るたびに通信しすぎないよう，30分は再確認しない
        if !force, let lastCheck, Date().timeIntervalSince(lastCheck) < 30 * 60 { return }
        lastCheck = Date()
        release = await checker.availableUpdate(installed: installedVersion)
    }

    public func dismiss() {
        dismissedThisLaunch = true
        objectWillChange.send()
    }
}

/// 帯そのもの。文言は Claude アプリのお知らせに合わせている。
public struct UpdateBannerView: View {
    let release: StoreRelease
    let onDismiss: () -> Void
    @Environment(\.openURL) private var openURL

    public init(release: StoreRelease, onDismiss: @escaping () -> Void) {
        self.release = release
        self.onDismiss = onDismiss
    }

    public var body: some View {
        HStack(alignment: .top, spacing: 12) {
            Image(systemName: "arrow.down.app.fill")
                .font(.title2)
                .foregroundStyle(.tint)
                .accessibilityHidden(true)
            VStack(alignment: .leading, spacing: 4) {
                Text("新しいバージョンが公開されています")
                    .font(.subheadline.weight(.semibold))
                Text("アプリストアから最新版（\(release.version.description)）にアップデートできます")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                Button("アップデート") { openURL(release.storeURL) }
                    .buttonStyle(.borderedProminent)
                    .controlSize(.small)
                    .padding(.top, 4)
            }
            Spacer(minLength: 0)
            Button(action: onDismiss) {
                Image(systemName: "xmark")
                    .font(.footnote.weight(.semibold))
                    .foregroundStyle(.secondary)
                    .padding(6)
            }
            .accessibilityLabel("閉じる")
        }
        .padding(14)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14, style: .continuous))
        .shadow(color: .black.opacity(0.12), radius: 10, y: 4)
        .padding(.horizontal, 12)
    }
}

private struct UpdateBannerModifier: ViewModifier {
    @StateObject private var model: UpdateBannerModel
    @Environment(\.scenePhase) private var scenePhase

    init(model: @autoclosure @escaping () -> UpdateBannerModel) {
        _model = StateObject(wrappedValue: model())
    }

    func body(content: Content) -> some View {
        content
            .safeAreaInset(edge: .top, spacing: 0) {
                if model.isVisible, let release = model.release {
                    UpdateBannerView(release: release) {
                        withAnimation { model.dismiss() }
                    }
                    .transition(.move(edge: .top).combined(with: .opacity))
                    .padding(.top, 4)
                }
            }
            .animation(.default, value: model.isVisible)
            .task { await model.check(force: true) }
            .onChange(of: scenePhase) { _, phase in
                if phase == .active { Task { await model.check() } }
            }
    }
}

public extension View {
    /// 画面の一番外側に付ける。例: `ContentView().appUpdateBanner()`
    func appUpdateBanner(bundleID: String = Bundle.main.bundleIdentifier ?? "", country: String = "jp") -> some View {
        modifier(UpdateBannerModifier(model: UpdateBannerModel(checker: UpdateChecker(bundleID: bundleID, country: country))))
    }
}
