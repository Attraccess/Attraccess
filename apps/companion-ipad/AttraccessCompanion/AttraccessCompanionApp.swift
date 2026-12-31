import SwiftUI

@main
struct AttraccessCompanionApp: App {
    @State private var companion = Companion(
        secrets: Keychain(),
        preferences: Preferences(),
        mode: makeSingleAppMode(),
        connection: CompanionConnection { URLSessionCompanionSocket(url: $0) },
        camera: makePinCamera(),
        appVersion: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? ""
    )
    @Environment(\.scenePhase) private var scenePhase

    var body: some Scene {
        WindowGroup {
            RootView(companion: companion)
                .tint(Color.accentColor)
                .onChange(of: scenePhase, initial: true) { _, phase in
                    switch phase {
                    case .active: companion.opened()
                    case .background: companion.closed()
                    default: break
                    }
                }
                .onChange(of: companion.isLocked, initial: true) { _, isLocked in
                    // People have to be able to sign in on a locked iPad without somebody waking it first.
                    UIApplication.shared.isIdleTimerDisabled = isLocked
                }
        }
    }
}
