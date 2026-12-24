import Foundation

struct APIError: LocalizedError, Equatable {
    let status: Int
    let message: String
    let code: String?
    var errorDescription: String? { message }
    var isUnauthorized: Bool { status == 401 }
}

/// エラー応答の本文（{ error, code }）。ジェネリック関数の中には型を入れ子にできないので外に置く
private struct APIErrorBody: Decodable { let error: String?; let code: String? }

/// Costra の Web API を呼ぶ。トークンは Authorization: Bearer で送る（Cookie は使わない）。
final class APIClient: @unchecked Sendable {
    var token: String?
    var onUnauthorized: (@MainActor () -> Void)?
    private let baseURL: URL
    private let session: URLSession

    init(baseURL: URL = AppConfig.apiBaseURL, token: String? = nil) {
        self.baseURL = baseURL
        self.token = token
        let configuration = URLSessionConfiguration.default
        configuration.httpCookieStorage = nil
        configuration.httpShouldSetCookies = false
        configuration.timeoutIntervalForRequest = 90 // AI読み取りは時間がかかる
        session = URLSession(configuration: configuration)
    }

    static let decoder = JSONDecoder()
    static let encoder = JSONEncoder()

    func get<T: Decodable>(_ path: String, query: [String: String] = [:]) async throws -> T {
        var components = URLComponents(url: baseURL.appending(path: path), resolvingAgainstBaseURL: false)!
        if !query.isEmpty { components.queryItems = query.map { URLQueryItem(name: $0.key, value: $0.value) } }
        var request = URLRequest(url: components.url!)
        request.httpMethod = "GET"
        return try await send(request)
    }

    func post<T: Decodable, Body: Encodable>(_ path: String, body: Body) async throws -> T {
        var request = URLRequest(url: baseURL.appending(path: path))
        request.httpMethod = "POST"
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try Self.encoder.encode(body)
        return try await send(request)
    }

    /// 画像を multipart/form-data の "image" として送る（伝票・レジ締めの読み取り）
    func upload<T: Decodable>(_ path: String, jpeg: Data) async throws -> T {
        let boundary = "costra-\(UUID().uuidString)"
        var request = URLRequest(url: baseURL.appending(path: path))
        request.httpMethod = "POST"
        request.setValue("multipart/form-data; boundary=\(boundary)", forHTTPHeaderField: "Content-Type")
        var body = Data()
        body.append(Data("--\(boundary)\r\n".utf8))
        body.append(Data("Content-Disposition: form-data; name=\"image\"; filename=\"photo.jpg\"\r\n".utf8))
        body.append(Data("Content-Type: image/jpeg\r\n\r\n".utf8))
        body.append(jpeg)
        body.append(Data("\r\n--\(boundary)--\r\n".utf8))
        request.httpBody = body
        return try await send(request)
    }

    private func send<T: Decodable>(_ original: URLRequest) async throws -> T {
        var request = original
        request.setValue("application/json", forHTTPHeaderField: "Accept")
        if let token { request.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization") }
        let (data, response) = try await session.data(for: request)
        let status = (response as? HTTPURLResponse)?.statusCode ?? 0
        guard (200..<300).contains(status) else {
            let body = try? Self.decoder.decode(APIErrorBody.self, from: data)
            let error = APIError(status: status, message: body?.error ?? "通信に失敗しました（\(status)）", code: body?.code)
            if error.isUnauthorized, let onUnauthorized { await onUnauthorized() }
            throw error
        }
        return try Self.decoder.decode(T.self, from: data)
    }
}
