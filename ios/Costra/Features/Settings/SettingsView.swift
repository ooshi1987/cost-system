import SwiftUI

struct SettingsView: View {
    @EnvironmentObject private var session: SessionStore
    @Environment(\.dismiss) private var dismiss
    @State private var switching = false
    @State private var errorMessage: String?
    @State private var confirmSignOut = false

    var body: some View {
        NavigationStack {
            Form {
                if let current = session.current {
                    Section("アカウント") {
                        LabeledContent("メール", value: current.user.email)
                        LabeledContent("役割", value: current.isOwner ? "オーナー" : "スタッフ")
                    }
                    if current.stores.count > 1 {
                        Section("店舗") {
                            ForEach(current.stores) { store in
                                Button {
                                    switchStore(store.id)
                                } label: {
                                    HStack {
                                        Text(store.name).foregroundStyle(.primary)
                                        Spacer()
                                        if store.id == current.store?.id { Image(systemName: "checkmark") }
                                    }
                                }
                                .disabled(switching)
                            }
                        }
                    }
                }
                if let errorMessage {
                    Section { Text(errorMessage).foregroundStyle(.red) }
                }
                Section {
                    Link("Web 版を開く（メニュー・レシピ・料金の管理）", destination: AppConfig.webURL)
                    Link("プライバシーポリシー", destination: AppConfig.privacyPolicyURL)
                    LabeledContent("バージョン", value: Bundle.main.object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String ?? "")
                }
                Section {
                    Button("ログアウト", role: .destructive) { confirmSignOut = true }
                }
            }
            .navigationTitle("設定")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar { ToolbarItem(placement: .confirmationAction) { Button("閉じる") { dismiss() } } }
            .confirmationDialog("ログアウトしますか？", isPresented: $confirmSignOut, titleVisibility: .visible) {
                Button("ログアウト", role: .destructive) { session.signOut() }
            }
        }
    }

    private func switchStore(_ id: String) {
        switching = true
        Task {
            defer { switching = false }
            do {
                try await session.switchStore(to: id)
                dismiss()
            } catch {
                errorMessage = error.localizedDescription
            }
        }
    }
}
