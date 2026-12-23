import SwiftUI
import PhotosUI

/// 伝票タブ: 撮影 → AI読み取り → 確認・保存
struct SlipCaptureView: View {
    @EnvironmentObject private var session: SessionStore
    @AppStorage(AIConsentView.storageKey) private var aiConsentAccepted = false
    @State private var showScanner = false
    @State private var showConsent = false
    @State private var pendingAction: (() -> Void)?
    @State private var photoItem: PhotosPickerItem?
    @State private var showPhotoPicker = false
    @State private var isReading = false
    @State private var errorMessage: String?
    @State private var draft: SlipDraft?
    @State private var savedMessage: String?

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Button {
                        requireConsent { showScanner = true }
                    } label: {
                        Label("伝票を撮影して読み取る", systemImage: "camera.viewfinder")
                            .font(.headline)
                    }
                    .disabled(!DocumentScanner.isAvailable || isReading)
                    Button {
                        requireConsent { showPhotoPicker = true }
                    } label: {
                        Label("写真から読み取る", systemImage: "photo.on.rectangle")
                    }
                    .disabled(isReading)
                    Button {
                        draft = SlipDraft.empty()
                    } label: {
                        Label("手入力する", systemImage: "square.and.pencil")
                    }
                    .disabled(isReading)
                } footer: {
                    Text("読み取った内容は保存前に確認・修正できます。伝票は1枚ずつ撮影してください。")
                }
                if isReading {
                    Section { HStack { ProgressView(); Text("AIで読み取っています…") } }
                }
                if let errorMessage {
                    Section { Label(errorMessage, systemImage: "exclamationmark.triangle").foregroundStyle(.orange) }
                }
                if let savedMessage {
                    Section { Label(savedMessage, systemImage: "checkmark.circle").foregroundStyle(.green) }
                }
            }
            .navigationTitle("伝票")
            .fullScreenCover(isPresented: $showScanner) {
                DocumentScanner(onScan: { image in
                    showScanner = false
                    read(image)
                }, onCancel: { showScanner = false })
                .ignoresSafeArea()
            }
            .photosPicker(isPresented: $showPhotoPicker, selection: $photoItem, matching: .images)
            .onChange(of: photoItem) { _, item in
                guard let item else { return }
                photoItem = nil
                Task {
                    if let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) {
                        read(image)
                    } else {
                        errorMessage = "写真を読み込めませんでした"
                    }
                }
            }
            .sheet(isPresented: $showConsent) {
                AIConsentView(onAccept: {
                    aiConsentAccepted = true
                    showConsent = false
                    let action = pendingAction
                    pendingAction = nil
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { action?() }
                }, onCancel: {
                    pendingAction = nil
                    showConsent = false
                })
            }
            .navigationDestination(item: $draft) { _ in
                SlipReviewView(draft: Binding(get: { draft ?? .empty() }, set: { draft = $0 })) { message in
                    draft = nil
                    savedMessage = message
                }
            }
        }
    }

    private func requireConsent(_ action: @escaping () -> Void) {
        if aiConsentAccepted { action() } else { pendingAction = action; showConsent = true }
    }

    private func read(_ image: UIImage) {
        guard let jpeg = ImageEncoder.jpeg(image) else { errorMessage = "写真を変換できませんでした"; return }
        isReading = true
        errorMessage = nil
        savedMessage = nil
        Task {
            defer { isReading = false }
            do {
                let result: SlipOCRResult = try await session.api.upload("api/delivery-slips/ocr", jpeg: jpeg)
                draft = SlipDraft(result: result)
            } catch {
                errorMessage = error.localizedDescription
            }
        }
    }
}
