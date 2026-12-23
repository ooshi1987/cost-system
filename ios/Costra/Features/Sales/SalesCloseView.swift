import SwiftUI
import PhotosUI

struct SalesDraft {
    struct Item: Identifiable {
        var id = UUID()
        var method: SalesMethod
        var label: String
        var amount: String
        var needsReview: Bool
    }
    var photoPath: String?
    var businessDate = Date()
    var statedTotal = ""
    var customerCount = ""
    var items: [Item] = [Item(method: .cash, label: "現金", amount: "", needsReview: false)]
    var confirmed = false

    init() {}

    init(result: SalesOCRResult) {
        photoPath = result.photoPath
        statedTotal = result.statedTotal.map(Format.plain) ?? ""
        customerCount = result.customerCount.map(String.init) ?? ""
        items = result.items.map { item in
            Item(method: SalesMethod(rawValue: item.method) ?? .other, label: item.label, amount: Format.plain(item.amount), needsReview: item.needsReview)
        }
        if items.isEmpty { items = [Item(method: .cash, label: "現金", amount: "", needsReview: false)] }
    }

    var itemsTotal: Double { items.reduce(0) { $0 + (Format.parseNumber($1.amount) ?? 0) } }

    var problem: String? {
        guard let stated = Format.parseNumber(statedTotal), stated >= 0 else { return "レジ締めの売上合計を入れてください" }
        _ = stated
        if !customerCount.isEmpty, Int(customerCount) == nil { return "客数は整数で入れてください" }
        if items.isEmpty { return "決済内訳を1件以上入れてください" }
        for item in items {
            if item.label.trimmingCharacters(in: .whitespaces).isEmpty { return "決済内訳の名前を入れてください" }
            guard let amount = Format.parseNumber(item.amount), amount >= 0 else { return "「\(item.label)」の金額を入れてください" }
        }
        if !confirmed { return "原本と照合したらチェックを入れてください" }
        return nil
    }

    func request() -> SalesCloseRequest? {
        guard problem == nil, let stated = Format.parseNumber(statedTotal) else { return nil }
        return SalesCloseRequest(
            businessDate: Format.dateKey(businessDate),
            statedTotal: stated,
            customerCount: customerCount.isEmpty ? nil : Int(customerCount),
            confirmed: true,
            items: items.map { .init(method: $0.method, label: $0.label.trimmingCharacters(in: .whitespaces), amount: Format.parseNumber($0.amount) ?? 0, needsReview: $0.needsReview) },
            photoPath: photoPath
        )
    }
}

/// 売上締めタブ: レジ締めの紙を撮影 → 読み取り → 確認 → 登録
struct SalesCloseView: View {
    @EnvironmentObject private var session: SessionStore
    @AppStorage(AIConsentView.storageKey) private var aiConsentAccepted = false
    @State private var draft = SalesDraft()
    @State private var history: [SalesClosingHistory.Closing] = []
    @State private var showScanner = false
    @State private var showPhotoPicker = false
    @State private var photoItem: PhotosPickerItem?
    @State private var showConsent = false
    @State private var pendingAction: (() -> Void)?
    @State private var isBusy = false
    @State private var errorMessage: String?
    @State private var savedMessage: String?

    var body: some View {
        NavigationStack {
            Form {
                Section {
                    Button { requireConsent { showScanner = true } } label: {
                        Label("レジ締めを撮影して読み取る", systemImage: "camera.viewfinder").font(.headline)
                    }
                    .disabled(!DocumentScanner.isAvailable || isBusy)
                    Button { requireConsent { showPhotoPicker = true } } label: {
                        Label("写真から読み取る", systemImage: "photo.on.rectangle")
                    }
                    .disabled(isBusy)
                }

                Section("営業日") {
                    DatePicker("営業日", selection: $draft.businessDate, in: ...Date(), displayedComponents: .date)
                        .environment(\.locale, Locale(identifier: "ja_JP"))
                    LabeledContent("売上合計") {
                        TextField("0", text: $draft.statedTotal).keyboardType(.decimalPad).multilineTextAlignment(.trailing)
                    }
                    LabeledContent("客数") {
                        TextField("任意", text: $draft.customerCount).keyboardType(.numberPad).multilineTextAlignment(.trailing)
                    }
                }

                Section {
                    ForEach($draft.items) { $item in
                        VStack(alignment: .leading) {
                            HStack {
                                TextField("名前（例: 現金）", text: $item.label)
                                if item.needsReview { Image(systemName: "exclamationmark.circle.fill").foregroundStyle(.orange) }
                            }
                            HStack {
                                Picker("方法", selection: $item.method) {
                                    ForEach(SalesMethod.allCases) { Text($0.label).tag($0) }
                                }
                                .pickerStyle(.menu)
                                Spacer()
                                TextField("金額", text: $item.amount).keyboardType(.decimalPad).multilineTextAlignment(.trailing).frame(maxWidth: 120)
                                Text("円").foregroundStyle(.secondary)
                            }
                        }
                    }
                    .onDelete { draft.items.remove(atOffsets: $0) }
                    Button { draft.items.append(.init(method: .cashless, label: "", amount: "", needsReview: false)) } label: {
                        Label("内訳を追加", systemImage: "plus")
                    }
                } header: {
                    Text("決済内訳")
                } footer: {
                    let difference = (Format.parseNumber(draft.statedTotal) ?? 0) - draft.itemsTotal
                    Text("内訳合計 \(Format.yen(draft.itemsTotal))" + (difference == 0 ? "" : "（売上合計との差 \(Format.yen(difference))・要確認として登録されます）"))
                }

                Section {
                    Toggle("レジ締めの原本と照合しました", isOn: $draft.confirmed)
                    if let problem = draft.problem, !(problem.hasPrefix("レジ締めの売上合計") && draft.statedTotal.isEmpty) {
                        Text(problem).font(.footnote).foregroundStyle(.orange)
                    }
                    if let errorMessage { Text(errorMessage).foregroundStyle(.red) }
                    if let savedMessage { Label(savedMessage, systemImage: "checkmark.circle").foregroundStyle(.green) }
                    Button(action: save) {
                        HStack { Spacer(); if isBusy { ProgressView() } else { Text("売上を登録する").bold() }; Spacer() }
                    }
                    .disabled(isBusy || draft.problem != nil)
                }

                Section("今月の売上締め") {
                    if history.isEmpty { Text("まだありません").foregroundStyle(.secondary) }
                    ForEach(history) { closing in
                        HStack {
                            Text(Format.shortDay(closing.date))
                            Spacer()
                            if closing.needsReview { Image(systemName: "exclamationmark.circle").foregroundStyle(.orange) }
                            Text(Format.yen(closing.statedTotal ?? closing.itemsTotal)).monospacedDigit()
                        }
                    }
                }
            }
            .navigationTitle("売上締め")
            .scrollDismissesKeyboard(.interactively)
            .task { await loadHistory() }
            .refreshable { await loadHistory() }
            .fullScreenCover(isPresented: $showScanner) {
                DocumentScanner(onScan: { image in showScanner = false; read(image) }, onCancel: { showScanner = false })
                    .ignoresSafeArea()
            }
            .photosPicker(isPresented: $showPhotoPicker, selection: $photoItem, matching: .images)
            .onChange(of: photoItem) { _, item in
                guard let item else { return }
                photoItem = nil
                Task {
                    if let data = try? await item.loadTransferable(type: Data.self), let image = UIImage(data: data) { read(image) }
                    else { errorMessage = "写真を読み込めませんでした" }
                }
            }
            .sheet(isPresented: $showConsent) {
                AIConsentView(onAccept: {
                    aiConsentAccepted = true
                    showConsent = false
                    let action = pendingAction
                    pendingAction = nil
                    DispatchQueue.main.asyncAfter(deadline: .now() + 0.4) { action?() }
                }, onCancel: { pendingAction = nil; showConsent = false })
            }
        }
    }

    private func requireConsent(_ action: @escaping () -> Void) {
        if aiConsentAccepted { action() } else { pendingAction = action; showConsent = true }
    }

    private func read(_ image: UIImage) {
        guard let jpeg = ImageEncoder.jpeg(image) else { errorMessage = "写真を変換できませんでした"; return }
        isBusy = true
        errorMessage = nil
        savedMessage = nil
        Task {
            defer { isBusy = false }
            do {
                let result: SalesOCRResult = try await session.api.upload("api/sales/ocr", jpeg: jpeg)
                let date = draft.businessDate
                draft = SalesDraft(result: result)
                draft.businessDate = date
            } catch {
                errorMessage = error.localizedDescription
            }
        }
    }

    private func save() {
        guard let request = draft.request() else { return }
        isBusy = true
        errorMessage = nil
        Task {
            defer { isBusy = false }
            do {
                let response: SalesCloseResponse = try await session.api.post("api/sales/close", body: request)
                savedMessage = response.status == "already-saved" ? "この売上はすでに登録されていました" : (response.needsReview ? "登録しました（要確認）" : "売上を登録しました")
                draft = SalesDraft()
                await loadHistory()
            } catch {
                errorMessage = error.localizedDescription
            }
        }
    }

    private func loadHistory() async {
        do {
            let response: SalesClosingHistory = try await session.api.get("api/sales/close", query: ["month": String(Format.dateKey().prefix(7))])
            history = response.closings
        } catch {
            // 履歴が読めなくても登録はできる
        }
    }
}
