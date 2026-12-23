import SwiftUI

/// 読み取り結果の確認・修正と保存
struct SlipReviewView: View {
    @EnvironmentObject private var session: SessionStore
    @Binding var draft: SlipDraft
    let onSaved: (String) -> Void
    @State private var isSaving = false
    @State private var errorMessage: String?
    @State private var duplicateWarning = false

    var body: some View {
        Form {
            Section("伝票") {
                TextField("取引先", text: $draft.vendor)
                DatePicker("伝票の日付", selection: $draft.documentDate, in: ...Date(), displayedComponents: .date)
                    .environment(\.locale, Locale(identifier: "ja_JP"))
                Picker("税区分", selection: $draft.taxBasis) {
                    ForEach(TaxBasis.allCases) { Text($0.label).tag($0) }
                }
                amountField("税込合計（支払額）", text: $draft.statedTotal)
                amountField("外税", text: $draft.externalTax)
                    .disabled(draft.taxBasis == .inclusive)
            }

            Section {
                ForEach($draft.items) { $item in
                    ItemEditor(item: $item, showsIncludesTax: draft.taxBasis == .mixed)
                }
                .onDelete { draft.items.remove(atOffsets: $0) }
                Button {
                    draft.items.append(.init(name: "", quantity: "", unit: "", totalPrice: ""))
                } label: { Label("明細を追加", systemImage: "plus") }
            } header: {
                Text("明細（\(draft.items.count)行）")
            } footer: {
                Text("金額は伝票の印字どおりに入れます。左にスワイプで行を削除できます。")
            }

            Section("合計の確認") {
                LabeledContent("明細合計", value: Format.yen(draft.itemsTotal))
                if let difference = draft.difference {
                    LabeledContent("税込合計との差", value: Format.yen(difference))
                        .foregroundStyle(difference == 0 ? .green : .orange)
                }
            }

            if let problem = draft.problem {
                Section { Label(problem, systemImage: "exclamationmark.circle").foregroundStyle(.orange) }
            }
            if let errorMessage {
                Section { Text(errorMessage).foregroundStyle(.red) }
            }
            if duplicateWarning {
                Section {
                    Toggle("別の伝票として保存する", isOn: $draft.allowDuplicate)
                } footer: {
                    Text("同じ内容の伝票がすでにあります。仕入履歴で確かめてから保存してください。")
                }
            }

            Section {
                Button(action: save) {
                    HStack { Spacer(); if isSaving { ProgressView() } else { Text("保存する").bold() }; Spacer() }
                }
                .disabled(isSaving || draft.problem != nil || (duplicateWarning && !draft.allowDuplicate))
            }
        }
        .navigationTitle("伝票の確認")
        .navigationBarTitleDisplayMode(.inline)
        .scrollDismissesKeyboard(.interactively)
    }

    private func amountField(_ title: String, text: Binding<String>) -> some View {
        LabeledContent(title) {
            TextField("0", text: text)
                .keyboardType(.decimalPad)
                .multilineTextAlignment(.trailing)
                .monospacedDigit()
        }
    }

    private func save() {
        guard let request = draft.request() else { return }
        isSaving = true
        errorMessage = nil
        Task {
            defer { isSaving = false }
            do {
                let response: SlipSaveResponse = try await session.api.post("api/delivery-slips", body: request)
                onSaved(response.alreadySaved == true ? "この伝票はすでに保存されていました" : "伝票を保存しました")
            } catch let error as APIError where error.code == "POSSIBLE_DUPLICATE" {
                duplicateWarning = true
                draft.allowDuplicate = false
                errorMessage = error.message
            } catch {
                errorMessage = error.localizedDescription
            }
        }
    }
}

private struct ItemEditor: View {
    @Binding var item: SlipDraft.Item
    let showsIncludesTax: Bool

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            HStack {
                TextField("品名", text: $item.name).font(.body.weight(.medium))
                if item.needsReview {
                    Image(systemName: "exclamationmark.circle.fill").foregroundStyle(.orange)
                        .accessibilityLabel("要確認")
                }
            }
            if let source = item.sourceQuantity, !source.isEmpty {
                Text("伝票の印字: \(source)").font(.caption).foregroundStyle(.secondary)
            }
            HStack {
                TextField("数量", text: $item.quantity).keyboardType(.decimalPad).frame(maxWidth: 70)
                TextField("単位", text: $item.unit).frame(maxWidth: 60)
                Spacer()
                TextField("金額", text: $item.totalPrice).keyboardType(.decimalPad).multilineTextAlignment(.trailing).frame(maxWidth: 110)
                Text("円").foregroundStyle(.secondary)
            }
            .monospacedDigit()
            HStack {
                Picker("税率", selection: $item.taxRate) {
                    Text("8%").tag(8)
                    Text("10%").tag(10)
                }
                .pickerStyle(.segmented)
                .frame(maxWidth: 120)
                if showsIncludesTax {
                    Picker("税込/税抜", selection: $item.priceIncludesTax) {
                        Text("未選択").tag(Bool?.none)
                        Text("税込").tag(Bool?.some(true))
                        Text("税抜").tag(Bool?.some(false))
                    }
                    .pickerStyle(.menu)
                }
            }
        }
        .padding(.vertical, 4)
    }
}
