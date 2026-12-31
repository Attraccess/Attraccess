import UIKit

/// Whether the app may use the cameras, as the server knows it.
enum CameraAccess: String {
    case allowed, denied, undecided
    /// The iPad has no camera at all.
    case none
}

enum CameraPosition: String, Codable, CaseIterable {
    case front, back
}

/// Why there is no photo of a wrong PIN, as the audit log shows it.
enum PhotoProblem: String, Codable, Error {
    case noPermission = "no_permission"
    case noCamera = "no_camera"
    case inUse = "in_use"
    case appClosed = "app_closed"
    case limitReached = "limit_reached"
    case stillCapturing = "still_capturing"
    case tooSlow = "too_slow"
    case failed
}

/// The cameras of the iPad. They are off except between `start` and `stop`.
@MainActor
protocol PinCamera: AnyObject {
    var access: CameraAccess { get }
    /// Shows the question of iPadOS when nobody answered it yet. Never call this while the iPad is locked.
    func requestAccess() async
    /// Takes one photo with each camera. `done` comes at most once for each, as soon as its photo is there.
    func start(_ done: @escaping @MainActor (CameraPosition, Result<Data, PhotoProblem>) -> Void)
    /// Turns the cameras off, also when a photo is still missing. `done`: somebody else can use them now.
    func stop(_ done: @escaping @MainActor () -> Void)
}

#if targetEnvironment(simulator)
/// The simulator has no camera. This one makes up its pictures, so that everything around it can be tried:
/// `-SimulatedCamera deny` refuses the permission, `none` has no camera, `front` only the one in front, `inUse` is used by
/// somebody else, `slow` never answers.
@MainActor
final class SimulatedPinCamera: PinCamera {
    private var run = 0

    private var behaviour: String { UserDefaults.standard.string(forKey: "SimulatedCamera") ?? "allow" }
    private var hasAsked: Bool {
        get { UserDefaults.standard.bool(forKey: "SimulatedCameraAsked") }
        set { UserDefaults.standard.set(newValue, forKey: "SimulatedCameraAsked") }
    }

    var access: CameraAccess {
        if behaviour == "none" { return .none }
        return hasAsked ? behaviour == "deny" ? .denied : .allowed : .undecided
    }

    func requestAccess() async {
        hasAsked = true
    }

    func start(_ done: @escaping @MainActor (CameraPosition, Result<Data, PhotoProblem>) -> Void) {
        run += 1
        let current = run
        guard behaviour != "slow" else { return }
        for (index, position) in CameraPosition.allCases.enumerated() {
            Task {
                try? await Task.sleep(for: .milliseconds(400 * (index + 1)))
                guard current == run else { return }
                switch behaviour {
                case "inUse": done(position, .failure(.inUse))
                case "front" where position == .back: done(position, .failure(.noCamera))
                default: done(position, .success(picture(of: position)))
                }
            }
        }
    }

    func stop(_ done: @escaping @MainActor () -> Void) {
        run += 1
        done()
    }

    private func picture(of position: CameraPosition) -> Data {
        let size = CGSize(width: 1280, height: 960)
        let format = UIGraphicsImageRendererFormat()
        format.scale = 1
        return UIGraphicsImageRenderer(size: size, format: format).jpegData(withCompressionQuality: 0.8) { context in
            (position == .front ? UIColor.systemTeal : .systemIndigo).setFill()
            context.fill(CGRect(origin: .zero, size: size))
            UIColor.white.withAlphaComponent(0.35).setFill()
            context.cgContext.fillEllipse(in: CGRect(x: 440, y: 180, width: 400, height: 400))
            context.cgContext.fillEllipse(in: CGRect(x: 290, y: 620, width: 700, height: 700))
            let text = "Made-up picture, \(position.rawValue) camera\n\(Date.now.formatted(date: .numeric, time: .standard))"
            text.draw(at: CGPoint(x: 40, y: 40), withAttributes: [
                .font: UIFont.systemFont(ofSize: 44, weight: .semibold), .foregroundColor: UIColor.white,
            ])
        }
    }
}
#endif

@MainActor
func makePinCamera() -> PinCamera {
    #if targetEnvironment(simulator)
    SimulatedPinCamera()
    #else
    SystemPinCamera()
    #endif
}
