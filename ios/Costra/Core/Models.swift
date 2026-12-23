import Foundation

// MARK: - ログイン

struct MobileSession: Decodable {
    struct User: Decodable { let id: String; let email: String; let role: String }
    struct Store: Decodable, Identifiable, Hashable { let id: String; let name: String }
    let user: User
    let store: Store?
    let stores: [Store]
    var isOwner: Bool { user.role == "tenant_admin" }
}

struct TokenResponse: Decodable {
    let token: String
    let user: MobileSession.User
    let store: MobileSession.Store?
    let stores: [MobileSession.Store]
    var session: MobileSession { MobileSession(user: user, store: store, stores: stores) }
}

// MARK: - ホーム

struct DashboardData: Decodable {
    struct DailyRecord: Decodable, Identifiable {
        let date: String
        let salesTotal: Double
        let hasSales: Bool
        let needsReview: Bool
        var id: String { date }
    }
    let storeName: String?
    let dateLabel: String
    let todayHasSales: Bool
    let todaySlipCount: Int
    let monthlySales: Double
    let monthlyExpense: Double
    let monthlyPurchase: Double
    let reviewCount: Int
    let receiptDifferences: Int
    let dailyRecords: [DailyRecord]
}

// MARK: - 伝票

enum TaxBasis: String, Codable, CaseIterable, Identifiable {
    case exclusive, inclusive, mixed, unknown
    var id: String { rawValue }
    var label: String {
        switch self {
        case .exclusive: "税抜（外税）"
        case .inclusive: "税込（内税）"
        case .mixed: "混在"
        case .unknown: "未選択"
        }
    }
}

struct SlipOCRResult: Decodable {
    struct Item: Decodable {
        let name: String
        let sourceQuantity: String?
        let quantity: Double?
        let unit: String
        let totalPrice: Double
        let type: String
        let taxRate: Int?
        let priceIncludesTax: Bool?
        let needsReview: Bool
    }
    let photoPath: String?
    let vendor: String?
    let documentDate: String?
    let statedTotal: Double?
    let externalTax: Double?
    let taxBasis: TaxBasis
    let items: [Item]
}

struct SlipSaveRequest: Encodable {
    struct Receipt: Encodable {
        let statedTotal: Double
        let externalTax: Double
        let taxBasis: TaxBasis
        let documentDate: String
    }
    struct Item: Encodable {
        let name: String
        let quantity: Double
        let unit: String
        let totalPrice: Double
        let type: String
        let taxRate: Int
        let priceIncludesTax: Bool?
    }
    let vendor: String?
    let submissionId: String
    let allowDuplicate: Bool
    let receipt: Receipt
    let photoPath: String?
    let items: [Item]
}

struct SlipSaveResponse: Decodable {
    let success: Bool
    let deliverySlipId: String
    let alreadySaved: Bool?
}

struct DeliveryHistory: Decodable {
    struct Slip: Decodable, Identifiable {
        struct Item: Decodable, Identifiable {
            let id: String
            let name: String
            let quantity: Double
            let unit: String
            let totalPrice: Double
            let taxRate: Int?
            let priceIncludesTax: Bool?
        }
        let id: String
        let vendor: String?
        let documentDate: String
        let createdAt: String
        let total: Double
        let hasPhoto: Bool
        let items: [Item]
    }
    let slips: [Slip]
}

// MARK: - 売上締め

enum SalesMethod: String, Codable, CaseIterable, Identifiable {
    case cash, cashless, transfer, other
    var id: String { rawValue }
    var label: String {
        switch self {
        case .cash: "現金"
        case .cashless: "クレジット等"
        case .transfer: "オンライン"
        case .other: "その他"
        }
    }
}

struct SalesOCRResult: Decodable {
    struct Item: Decodable {
        let method: String
        let label: String
        let amount: Double
        let needsReview: Bool
    }
    let photoPath: String?
    let statedTotal: Double?
    let customerCount: Int?
    let items: [Item]
}

struct SalesCloseRequest: Encodable {
    struct Item: Encodable {
        let method: SalesMethod
        let label: String
        let amount: Double
        let needsReview: Bool
    }
    let businessDate: String
    let statedTotal: Double
    let customerCount: Int?
    let confirmed: Bool
    let items: [Item]
    let photoPath: String?

    enum CodingKeys: String, CodingKey { case businessDate, statedTotal, customerCount, confirmed, items, photoPath }
    func encode(to encoder: Encoder) throws {
        var container = encoder.container(keyedBy: CodingKeys.self)
        try container.encode(businessDate, forKey: .businessDate)
        try container.encode(statedTotal, forKey: .statedTotal)
        try container.encode(customerCount, forKey: .customerCount) // null を明示して送る
        try container.encode(confirmed, forKey: .confirmed)
        try container.encode(items, forKey: .items)
        try container.encodeIfPresent(photoPath, forKey: .photoPath)
    }
}

struct SalesCloseResponse: Decodable {
    let status: String
    let needsReview: Bool
    let difference: Double
}

struct SalesClosingHistory: Decodable {
    struct Closing: Decodable, Identifiable {
        let id: String
        let date: String
        let statedTotal: Double?
        let itemsTotal: Double
        let needsReview: Bool
    }
    let closings: [Closing]
}

// MARK: - 日報

struct DailyLedger: Decodable {
    struct Totals: Decodable {
        let salesByMethod: [String: Double]
        let salesTotal: Double
        let expenseByVendor: [String: Double]
        let expenseTotal: Double
        let net: Double
    }
    struct Row: Decodable, Identifiable {
        let date: String
        let day: Int
        let weekday: String
        let salesByMethod: [String: Double]
        let salesTotal: Double
        let expenseByVendor: [String: Double]
        let expenseTotal: Double
        let net: Double
        var id: String { date }
    }
    let year: Int
    let month: Int
    let vendorColumns: [String]
    let methodColumns: [String]
    let rows: [Row]
    let monthTotal: Totals
}

struct Empty: Decodable {}
