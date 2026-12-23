import Foundation

/// 確認画面で編集する伝票（Web の納品伝票画面と同じ決まりで保存前に確かめる）
struct SlipDraft: Identifiable, Hashable {
    struct Item: Identifiable, Hashable {
        var id = UUID()
        var name: String
        var quantity: String
        var unit: String
        var totalPrice: String
        var type: String = "food"
        var taxRate: Int = 8
        var priceIncludesTax: Bool?
        var needsReview = false
        var sourceQuantity: String?
    }

    let id = UUID()
    /// 二重保存を防ぐ番号（通信が切れて再送しても同じ伝票として扱われる）
    let submissionId = UUID().uuidString.lowercased()
    var photoPath: String?
    var vendor: String
    var documentDate: Date
    var statedTotal: String
    var externalTax: String
    var taxBasis: TaxBasis
    var items: [Item]
    var allowDuplicate = false

    // 編集しても画面遷移が切れないよう，同じ伝票かどうかは id だけで判断する
    static func == (lhs: SlipDraft, rhs: SlipDraft) -> Bool { lhs.id == rhs.id }
    func hash(into hasher: inout Hasher) { hasher.combine(id) }

    static func empty() -> SlipDraft {
        SlipDraft(photoPath: nil, vendor: "", documentDate: Date(), statedTotal: "", externalTax: "0", taxBasis: .unknown,
                  items: [Item(name: "", quantity: "", unit: "", totalPrice: "")])
    }

    init(photoPath: String?, vendor: String, documentDate: Date, statedTotal: String, externalTax: String, taxBasis: TaxBasis, items: [Item]) {
        self.photoPath = photoPath
        self.vendor = vendor
        self.documentDate = documentDate
        self.statedTotal = statedTotal
        self.externalTax = externalTax
        self.taxBasis = taxBasis
        self.items = items
    }

    init(result: SlipOCRResult) {
        self.init(
            photoPath: result.photoPath,
            vendor: result.vendor ?? "",
            documentDate: result.documentDate.flatMap(Format.date(fromKey:)) ?? Date(),
            statedTotal: result.statedTotal.map(Format.plain) ?? "",
            externalTax: result.taxBasis == .inclusive ? "0" : (result.externalTax.map(Format.plain) ?? ""),
            taxBasis: result.taxBasis,
            items: result.items.map { item in
                Item(name: item.name,
                     quantity: item.quantity.map(Format.plain) ?? "",
                     unit: item.unit,
                     totalPrice: Format.plain(item.totalPrice),
                     type: item.type,
                     taxRate: item.taxRate ?? 8,
                     priceIncludesTax: item.priceIncludesTax,
                     needsReview: item.needsReview,
                     sourceQuantity: item.sourceQuantity)
            }
        )
    }

    var itemsTotal: Double { items.reduce(0) { $0 + (Format.parseNumber($1.totalPrice) ?? 0) } }

    /// 税込合計 −（明細合計＋外税）。0 なら保存できる。
    var difference: Double? {
        guard let stated = Format.parseNumber(statedTotal), let tax = Format.parseNumber(externalTax) else { return nil }
        return ((stated - itemsTotal - tax) * 100).rounded() / 100
    }

    /// 保存できない理由（なければ nil）
    var problem: String? {
        if items.isEmpty { return "明細を1行以上入れてください" }
        for item in items {
            guard !item.name.trimmingCharacters(in: .whitespaces).isEmpty else { return "品名が空の行があります" }
            guard let quantity = Format.parseNumber(item.quantity), quantity > 0 else { return "「\(item.name)」の数量を入れてください" }
            guard let price = Format.parseNumber(item.totalPrice), price >= 0 else { return "「\(item.name)」の金額を入れてください" }
        }
        let names = items.map { $0.name.trimmingCharacters(in: .whitespaces) }
        if Set(names).count != names.count { return "同じ品名が複数あります。数量と金額をまとめてください" }
        if taxBasis == .unknown { return "伝票の税区分（税抜・税込・混在）を選んでください" }
        guard let stated = Format.parseNumber(statedTotal), stated >= 0 else { return "税込合計を入れてください" }
        guard let tax = Format.parseNumber(externalTax), tax >= 0 else { return "外税を入れてください（なければ0）" }
        if taxBasis == .inclusive && tax != 0 { return "税込（内税）の伝票は外税を0にしてください" }
        if taxBasis == .mixed && items.contains(where: { $0.priceIncludesTax == nil }) { return "混在の伝票は，明細ごとに税込か税抜かを選んでください" }
        let difference = ((stated - itemsTotal - tax) * 100).rounded() / 100
        if difference != 0 { return "明細合計＋外税が税込合計と\(Format.yen(abs(difference)))ずれています" }
        return nil
    }

    func request() -> SlipSaveRequest? {
        guard problem == nil, let stated = Format.parseNumber(statedTotal), let tax = Format.parseNumber(externalTax) else { return nil }
        let trimmedVendor = vendor.trimmingCharacters(in: .whitespaces)
        return SlipSaveRequest(
            vendor: trimmedVendor.isEmpty ? nil : trimmedVendor,
            submissionId: submissionId,
            allowDuplicate: allowDuplicate,
            receipt: .init(statedTotal: stated, externalTax: tax, taxBasis: taxBasis, documentDate: Format.dateKey(documentDate)),
            photoPath: photoPath,
            items: items.map { item in
                let unit = item.unit.trimmingCharacters(in: .whitespaces)
                return .init(name: item.name.trimmingCharacters(in: .whitespaces),
                             quantity: Format.parseNumber(item.quantity) ?? 0,
                             unit: unit.isEmpty ? "個" : unit,
                             totalPrice: Format.parseNumber(item.totalPrice) ?? 0,
                             type: item.type,
                             taxRate: item.taxRate,
                             priceIncludesTax: taxBasis == .mixed ? item.priceIncludesTax : nil)
            }
        )
    }
}

extension Format {
    /// 1000.0 → "1000"，12.5 → "12.5"（入力欄用，区切りなし）
    static func plain(_ value: Double) -> String {
        value.rounded() == value ? String(Int(value)) : String(value)
    }
}
