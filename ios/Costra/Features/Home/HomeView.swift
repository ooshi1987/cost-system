import SwiftUI

struct HomeView: View {
    @EnvironmentObject private var session: SessionStore
    @State private var data: DashboardData?
    @State private var errorMessage: String?
    @State private var showSettings = false

    var body: some View {
        NavigationStack {
            List {
                if let errorMessage {
                    Section { Label(errorMessage, systemImage: "exclamationmark.triangle").foregroundStyle(.orange) }
                }
                if let data {
                    Section(data.dateLabel) {
                        LabeledContent("今日の売上", value: data.todayHasSales ? "登録済み" : "未登録")
                        LabeledContent("今日の伝票", value: "\(data.todaySlipCount)枚")
                    }
                    Section("今月") {
                        LabeledContent("売上", value: Format.yen(data.monthlySales))
                        LabeledContent("仕入", value: Format.yen(data.monthlyPurchase))
                        LabeledContent("経費（仕入以外）", value: Format.yen(data.monthlyExpense))
                        if data.reviewCount > 0 {
                            LabeledContent("確認が必要", value: "\(data.reviewCount)件").foregroundStyle(.orange)
                        }
                        if data.receiptDifferences > 0 {
                            LabeledContent("合計が合わない伝票", value: "\(data.receiptDifferences)枚").foregroundStyle(.orange)
                        }
                    }
                    Section("直近7日の売上") {
                        ForEach(data.dailyRecords) { record in
                            HStack {
                                Text(Format.shortDay(record.date))
                                Spacer()
                                if record.needsReview { Image(systemName: "exclamationmark.circle").foregroundStyle(.orange) }
                                Text(record.hasSales ? Format.yen(record.salesTotal) : "—")
                                    .foregroundStyle(record.hasSales ? .primary : .secondary)
                                    .monospacedDigit()
                            }
                        }
                    }
                } else if errorMessage == nil {
                    ProgressView().frame(maxWidth: .infinity)
                }
            }
            .navigationTitle(session.current?.store?.name ?? "ホーム")
            .toolbar {
                ToolbarItem(placement: .topBarTrailing) {
                    Button { showSettings = true } label: { Image(systemName: "gearshape") }
                        .accessibilityLabel("設定")
                }
            }
            .sheet(isPresented: $showSettings) { SettingsView() }
            .refreshable { await load() }
            .task { await load() }
        }
    }

    private func load() async {
        do {
            data = try await session.api.get("api/mobile/dashboard")
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
