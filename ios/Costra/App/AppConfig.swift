import Foundation

enum AppConfig {
    /// 接続先。Debug は Info.plist の CostraAPIBaseURL（既定 http://localhost:3000），Release は本番。
    static var apiBaseURL: URL {
        if let value = Bundle.main.object(forInfoDictionaryKey: "CostraAPIBaseURL") as? String,
           let url = URL(string: value), !value.isEmpty {
            return url
        }
        return URL(string: "https://cost-system.app")!
    }

    /// プライバシーポリシー（App Store 審査に必要。ページは未作成）
    static let privacyPolicyURL = URL(string: "https://cost-system.app/privacy")!
    /// 料金・店舗・メニューの管理は Web で行う
    static var webURL: URL { apiBaseURL }
}
