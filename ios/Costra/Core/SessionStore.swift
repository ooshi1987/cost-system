import SwiftUI

/// ログイン状態と API をまとめて持つ。
@MainActor
final class SessionStore: ObservableObject {
    enum State { case loading, signedOut, signedIn(MobileSession) }

    @Published private(set) var state: State = .loading
    let api = APIClient()

    var current: MobileSession? {
        if case .signedIn(let session) = state { return session }
        return nil
    }

    init() {
        api.onUnauthorized = { [weak self] in self?.signOut() }
        Task { await restore() }
    }

    func restore() async {
        guard let token = Keychain.load() else { state = .signedOut; return }
        api.token = token
        do {
            let session: MobileSession = try await api.get("api/mobile/session")
            state = .signedIn(session)
        } catch let error as APIError where error.isUnauthorized {
            signOut()
        } catch {
            // 通信できないときはログイン画面に戻さず，再試行できるようにする
            state = .signedOut
        }
    }

    func signIn(email: String, password: String) async throws {
        struct Body: Encodable { let email: String; let password: String }
        let response: TokenResponse = try await api.post("api/mobile/login", body: Body(email: email, password: password))
        Keychain.save(response.token)
        api.token = response.token
        state = .signedIn(response.session)
    }

    func switchStore(to storeID: String) async throws {
        struct Body: Encodable { let storeId: String }
        let response: TokenResponse = try await api.post("api/mobile/session", body: Body(storeId: storeID))
        Keychain.save(response.token)
        api.token = response.token
        state = .signedIn(response.session)
    }

    func signOut() {
        Keychain.delete()
        api.token = nil
        state = .signedOut
    }
}
