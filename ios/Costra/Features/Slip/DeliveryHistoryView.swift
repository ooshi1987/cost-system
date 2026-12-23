import SwiftUI

struct DeliveryHistoryView: View {
    @EnvironmentObject private var session: SessionStore
    @State private var month = Date()
    @State private var slips: [DeliveryHistory.Slip] = []
    @State private var isLoading = false
    @State private var errorMessage: String?

    private var monthKey: String { String(Format.dateKey(month).prefix(7)) }

    var body: some View {
        NavigationStack {
            List {
                Section {
                    MonthStepper(month: $month)
                    LabeledContent("仕入合計", value: Format.yen(slips.reduce(0) { $0 + $1.total }))
                }
                if let errorMessage {
                    Section { Label(errorMessage, systemImage: "exclamationmark.triangle").foregroundStyle(.orange) }
                }
                Section {
                    if slips.isEmpty && !isLoading {
                        Text("この月の伝票はありません").foregroundStyle(.secondary)
                    }
                    ForEach(slips) { slip in
                        NavigationLink {
                            SlipDetailView(slip: slip)
                        } label: {
                            HStack {
                                VStack(alignment: .leading) {
                                    Text(slip.vendor ?? "取引先なし")
                                    Text(Format.shortDay(slip.documentDate)).font(.caption).foregroundStyle(.secondary)
                                }
                                Spacer()
                                Text(Format.yen(slip.total)).monospacedDigit()
                            }
                        }
                    }
                }
            }
            .overlay { if isLoading && slips.isEmpty { ProgressView() } }
            .navigationTitle("仕入履歴")
            .refreshable { await load() }
            .task(id: monthKey) { await load() }
        }
    }

    private func load() async {
        isLoading = true
        defer { isLoading = false }
        do {
            let history: DeliveryHistory = try await session.api.get("api/mobile/delivery-history", query: ["month": monthKey])
            slips = history.slips
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}

private struct SlipDetailView: View {
    let slip: DeliveryHistory.Slip

    var body: some View {
        List {
            Section {
                LabeledContent("取引先", value: slip.vendor ?? "—")
                LabeledContent("伝票の日付", value: Format.shortDay(slip.documentDate))
                LabeledContent("合計（税込）", value: Format.yen(slip.total))
            }
            Section("明細") {
                ForEach(slip.items) { item in
                    VStack(alignment: .leading, spacing: 2) {
                        HStack {
                            Text(item.name)
                            Spacer()
                            Text(Format.yen(item.totalPrice)).monospacedDigit()
                        }
                        Text("\(Format.number(item.quantity))\(item.unit)・\(item.taxRate ?? 8)%\(item.priceIncludesTax == true ? "・税込" : item.priceIncludesTax == false ? "・税抜" : "")")
                            .font(.caption).foregroundStyle(.secondary)
                    }
                }
            }
        }
        .navigationTitle(slip.vendor ?? "伝票")
        .navigationBarTitleDisplayMode(.inline)
    }
}

/// 月の切り替え（‹ 2026年1月 ›）
struct MonthStepper: View {
    @Binding var month: Date

    var body: some View {
        HStack {
            Button { shift(-1) } label: { Image(systemName: "chevron.left") }
                .buttonStyle(.borderless)
                .accessibilityLabel("前の月")
            Spacer()
            Text(label).font(.headline)
            Spacer()
            Button { shift(1) } label: { Image(systemName: "chevron.right") }
                .buttonStyle(.borderless)
                .disabled(isCurrentMonth)
                .accessibilityLabel("次の月")
        }
    }

    private var calendar: Calendar {
        var calendar = Calendar(identifier: .gregorian)
        calendar.timeZone = TimeZone(identifier: "Asia/Tokyo")!
        return calendar
    }

    private var label: String {
        let parts = calendar.dateComponents([.year, .month], from: month)
        return "\(parts.year ?? 0)年\(parts.month ?? 0)月"
    }

    private var isCurrentMonth: Bool { calendar.isDate(month, equalTo: Date(), toGranularity: .month) }

    private func shift(_ value: Int) {
        if let next = calendar.date(byAdding: .month, value: value, to: month) { month = next }
    }
}
