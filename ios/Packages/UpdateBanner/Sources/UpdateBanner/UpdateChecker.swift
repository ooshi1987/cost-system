import Foundation

/// App Store に公開中の最新版。
public struct StoreRelease: Equatable, Sendable {
    public let version: AppVersion
    /// App Store のアプリのページを開く URL（itms-apps://）
    public let storeURL: URL

    public static func == (lhs: StoreRelease, rhs: StoreRelease) -> Bool {
        lhs.version == rhs.version && lhs.storeURL == rhs.storeURL
    }
}

/// Apple の公開 API（iTunes Lookup）で最新版を調べる。通信に失敗したときは nil（帯を出さない）。
public struct UpdateChecker: Sendable {
    public let bundleID: String
    public let country: String
    private let fetch: @Sendable (URL) async throws -> Data

    public init(
        bundleID: String = Bundle.main.bundleIdentifier ?? "",
        country: String = "jp",
        fetch: @escaping @Sendable (URL) async throws -> Data = { url in
            var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 10)
            request.setValue("application/json", forHTTPHeaderField: "Accept")
            let (data, response) = try await URLSession.shared.data(for: request)
            guard (response as? HTTPURLResponse)?.statusCode == 200 else { throw URLError(.badServerResponse) }
            return data
        }
    ) {
        self.bundleID = bundleID
        self.country = country
        self.fetch = fetch
    }

    public var lookupURL: URL? {
        var components = URLComponents(string: "https://itunes.apple.com/lookup")
        components?.queryItems = [
            URLQueryItem(name: "bundleId", value: bundleID),
            URLQueryItem(name: "country", value: country),
            // Apple 側のキャッシュを避ける
            URLQueryItem(name: "t", value: String(Int(Date().timeIntervalSince1970 / 600))),
        ]
        return components?.url
    }

    public func latestRelease() async -> StoreRelease? {
        guard !bundleID.isEmpty, let url = lookupURL, let data = try? await fetch(url) else { return nil }
        return Self.parse(data)
    }

    /// 端末のバージョンより新しい公開版があれば返す。
    public func availableUpdate(installed: String) async -> StoreRelease? {
        guard let current = AppVersion(installed), let release = await latestRelease() else { return nil }
        return release.version > current ? release : nil
    }

    static func parse(_ data: Data) -> StoreRelease? {
        struct Response: Decodable {
            struct Result: Decodable {
                let version: String
                let trackId: Int
            }
            let resultCount: Int
            let results: [Result]
        }
        guard let response = try? JSONDecoder().decode(Response.self, from: data),
              let first = response.results.first,
              let version = AppVersion(first.version),
              let url = URL(string: "itms-apps://apps.apple.com/app/id\(first.trackId)") else { return nil }
        return StoreRelease(version: version, storeURL: url)
    }
}

public extension Bundle {
    /// CFBundleShortVersionString（例: "1.0.3"）
    var shortVersion: String {
        (object(forInfoDictionaryKey: "CFBundleShortVersionString") as? String) ?? "0"
    }
}
