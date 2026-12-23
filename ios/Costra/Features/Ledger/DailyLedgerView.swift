import SwiftUI

struct DailyLedgerView: View {
    @EnvironmentObject private var session: SessionStore
    @State private var month = Date()
    @State private var ledger: DailyLedger?
    @State private var errorMessage: String?

    private var yearMonth: (Int, Int) {
        let key = Format.dateKey(month)
        return (Int(key.prefix(4)) ?? 2026, Int(key.dropFirst(5).prefix(2)) ?? 1)
    }

    var body: some View {
        NavigationStack {
            List {
                Section { MonthStepper(month: $month) }
                if let errorMessage {
                    Section { Label(errorMessage, systemImage: "exclamationmark.triangle").foregroundStyle(.orange) }
                }
                if let ledger {
                    Section("月合計") {
                        LabeledContent("売上", value: Format.yen(ledger.monthTotal.salesTotal))
                        LabeledContent("経費", value: Format.yen(ledger.monthTotal.expenseTotal))
                        LabeledContent("差引", value: Format.yen(ledger.monthTotal.net)).bold()
                    }
                    Section("日別") {
                        ForEach(ledger.rows.filter { $0.salesTotal != 0 || $0.expenseTotal != 0 }) { row in
                            DisclosureGroup {
                                ForEach(ledger.methodColumns, id: \.self) { method in
                                    if let value = row.salesByMethod[method], value != 0 {
                                        LabeledContent(methodLabel(method), value: Format.yen(value))
                                    }
                                }
                                ForEach(ledger.vendorColumns, id: \.self) { vendor in
                                    if let value = row.expenseByVendor[vendor], value != 0 {
                                        LabeledContent(vendor, value: Format.yen(value)).foregroundStyle(.secondary)
                                    }
                                }
                            } label: {
                                HStack {
                                    Text("\(row.day)日(\(row.weekday))")
                                    Spacer()
                                    VStack(alignment: .trailing) {
                                        Text(Format.yen(row.salesTotal)).monospacedDigit()
                                        Text("経費 \(Format.yen(row.expenseTotal))").font(.caption).foregroundStyle(.secondary).monospacedDigit()
                                    }
                                }
                            }
                        }
                    }
                } else if errorMessage == nil {
                    ProgressView().frame(maxWidth: .infinity)
                }
            }
            .navigationTitle("日報")
            .refreshable { await load() }
            .task(id: Format.dateKey(month).prefix(7)) { await load() }
        }
    }

    private func methodLabel(_ method: String) -> String {
        SalesMethod(rawValue: method)?.label ?? method
    }

    private func load() async {
        let (year, monthValue) = yearMonth
        do {
            ledger = try await session.api.get("api/mobile/daily-ledger", query: ["year": String(year), "month": String(monthValue)])
            errorMessage = nil
        } catch {
            errorMessage = error.localizedDescription
        }
    }
}
