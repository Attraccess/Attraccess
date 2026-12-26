import UIKit

/// What iPadOS offers an app to lock the iPad to itself.
@MainActor
protocol SingleAppMode: AnyObject {
    /// The iPad is locked to one app, by whomever.
    var isActive: Bool { get }
    /// Called whenever that changes.
    var onChange: () -> Void { get set }
    /// `done` gets whether iPadOS did it. It may take long, or never come.
    func request(_ enabled: Bool, done: @escaping @MainActor (Bool) -> Void)
}

/// Autonomous Single App Mode: works only on a supervised iPad with a profile that names this app.
@MainActor
final class AutonomousSingleAppMode: SingleAppMode {
    var onChange: () -> Void = {}

    init() {
        NotificationCenter.default.addObserver(
            forName: UIAccessibility.guidedAccessStatusDidChangeNotification, object: nil, queue: .main
        ) { [weak self] _ in
            MainActor.assumeIsolated { self?.onChange() }
        }
    }

    var isActive: Bool { UIAccessibility.isGuidedAccessEnabled }

    func request(_ enabled: Bool, done: @escaping @MainActor (Bool) -> Void) {
        UIAccessibility.requestGuidedAccessSession(enabled: enabled) { success in
            Task { @MainActor in done(success) }
        }
    }
}

#if targetEnvironment(simulator)
/// The simulator has no such lock. This one only pretends, so that everything around it can be tried:
/// `-SimulatedLock refuse` refuses like an iPad that is not set up, `-SimulatedLock silent` never answers.
@MainActor
final class SimulatedSingleAppMode: SingleAppMode {
    var onChange: () -> Void = {}
    private(set) var isActive = false

    private var answer: String { UserDefaults.standard.string(forKey: "SimulatedLock") ?? "allow" }

    func request(_ enabled: Bool, done: @escaping @MainActor (Bool) -> Void) {
        guard answer != "silent" else { return }
        let isAllowed = answer != "refuse"
        Task { @MainActor in
            try? await Task.sleep(for: .milliseconds(300))
            if isAllowed { isActive = enabled }
            done(isAllowed)
            if isAllowed { onChange() }
        }
    }
}
#endif

@MainActor
func makeSingleAppMode() -> SingleAppMode {
    #if targetEnvironment(simulator)
    SimulatedSingleAppMode()
    #else
    AutonomousSingleAppMode()
    #endif
}
