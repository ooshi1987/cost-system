import SwiftUI
import UpdateBanner

@main
struct CostraApp: App {
    @StateObject private var session = SessionStore()

    var body: some Scene {
        WindowGroup {
            RootView()
                .environmentObject(session)
                .appUpdateBanner()
                .tint(Color("AccentColor"))
        }
    }
}
