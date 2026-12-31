#if !targetEnvironment(simulator)
@preconcurrency import AVFoundation
import ImageIO
import UniformTypeIdentifiers

/// The real cameras. Both at once where iPadOS can do that, otherwise the one in front first. No picture is ever shown
/// or kept outside the app, and nothing is recorded but the two photos.
@MainActor
final class SystemPinCamera: PinCamera {
    private var shoot: PhotoShoot?

    var access: CameraAccess {
        if CameraPosition.allCases.allSatisfy({ PhotoShoot.device(at: $0) == nil }) { return .none }
        return switch AVCaptureDevice.authorizationStatus(for: .video) {
        case .authorized: .allowed
        case .notDetermined: .undecided
        default: .denied
        }
    }

    func requestAccess() async {
        _ = await AVCaptureDevice.requestAccess(for: .video)
    }

    func start(_ done: @escaping @MainActor (CameraPosition, Result<Data, PhotoProblem>) -> Void) {
        stop {}
        let shoot = PhotoShoot { position, result in
            Task { @MainActor in done(position, result) }
        }
        self.shoot = shoot
        shoot.start()
    }

    func stop(_ done: @escaping @MainActor () -> Void) {
        guard let shoot else { return done() }
        self.shoot = nil
        shoot.stop { Task { @MainActor in done() } }
    }
}

/// One use of the cameras. Everything happens on one queue: starting a camera blocks for a moment.
private final class PhotoShoot: NSObject, AVCapturePhotoCaptureDelegate, @unchecked Sendable {
    typealias Done = @Sendable (CameraPosition, Result<Data, PhotoProblem>) -> Void

    /// One after the other also between two uses, so that the first has let go of the cameras.
    private static let queue = DispatchQueue(label: "com.attraccess.companion.camera", qos: .userInitiated)
    /// A camera that was just turned on makes dark pictures.
    private static let longestAdjustment: TimeInterval = 1

    private struct Shot {
        let position: CameraPosition
        let device: AVCaptureDevice
        let output = AVCapturePhotoOutput()
    }

    private let done: Done
    private var session: AVCaptureSession?
    private var observers: [any NSObjectProtocol] = []
    /// Being taken right now.
    private var shots: [Shot] = []
    /// Still to come, where only one camera can be on.
    private var waiting: [(CameraPosition, AVCaptureDevice)] = []
    private var isStopped = false

    init(done: @escaping Done) {
        self.done = done
    }

    static func device(at position: CameraPosition) -> AVCaptureDevice? {
        AVCaptureDevice.DiscoverySession(
            deviceTypes: [.builtInWideAngleCamera, .builtInUltraWideCamera, .builtInTrueDepthCamera],
            mediaType: .video, position: position == .front ? .front : .back
        ).devices.first
    }

    func start() {
        Self.queue.async { [self] in
            guard !isStopped else { return }
            var found: [(CameraPosition, AVCaptureDevice)] = []
            for position in CameraPosition.allCases {
                if let device = Self.device(at: position) { found.append((position, device)) }
                else { done(position, .failure(.noCamera)) }
            }
            if found.count > 1, AVCaptureMultiCamSession.isMultiCamSupported, takeTogether(found) { return }
            waiting = found
            takeNext()
        }
    }

    func stop(_ stopped: @escaping @Sendable () -> Void) {
        Self.queue.async { [self] in
            isStopped = true
            waiting = []
            shots = []
            end()
            stopped()
        }
    }

    // MARK: On the queue

    private func takeTogether(_ cameras: [(CameraPosition, AVCaptureDevice)]) -> Bool {
        let session = AVCaptureMultiCamSession()
        session.beginConfiguration()
        var shots: [Shot] = []
        for (position, device) in cameras {
            let shot = Shot(position: position, device: device)
            guard let format = device.formats.last(where: { format in
                let size = CMVideoFormatDescriptionGetDimensions(format.formatDescription)
                return format.isMultiCamSupported && size.width <= 1920
            }), (try? device.lockForConfiguration()) != nil else { return false }
            device.activeFormat = format
            device.unlockForConfiguration()
            guard let input = try? AVCaptureDeviceInput(device: device), session.canAddInput(input),
                  session.canAddOutput(shot.output)
            else { return false }
            session.addInputWithNoConnections(input)
            session.addOutputWithNoConnections(shot.output)
            let ports = input.ports(for: .video, sourceDeviceType: device.deviceType, sourceDevicePosition: device.position)
            let connection = AVCaptureConnection(inputPorts: ports, output: shot.output)
            guard session.canAddConnection(connection) else { return false }
            session.addConnection(connection)
            shots.append(shot)
        }
        session.commitConfiguration()
        guard session.hardwareCost <= 1, session.systemPressureCost <= 1 else { return false }
        run(session, shots)
        return true
    }

    private func takeNext() {
        guard !isStopped, !waiting.isEmpty else { return }
        let (position, device) = waiting.removeFirst()
        let shot = Shot(position: position, device: device)
        let session = AVCaptureSession()
        session.beginConfiguration()
        session.sessionPreset = .photo
        guard let input = try? AVCaptureDeviceInput(device: device), session.canAddInput(input),
              session.canAddOutput(shot.output)
        else {
            done(position, .failure(.inUse))
            return takeNext()
        }
        session.addInput(input)
        session.addOutput(shot.output)
        session.commitConfiguration()
        run(session, [shot])
    }

    private func run(_ session: AVCaptureSession, _ shots: [Shot]) {
        self.session = session
        self.shots = shots
        for name in [AVCaptureSession.wasInterruptedNotification, AVCaptureSession.runtimeErrorNotification] {
            observers.append(NotificationCenter.default.addObserver(forName: name, object: session, queue: nil) { [weak self] news in
                guard let self else { return }
                let problem = Self.problem(of: news)
                Self.queue.async { self.fail(problem, in: session) }
            })
        }
        session.startRunning()
        guard session.isRunning else { return fail(.inUse, in: session) }
        waitForLight(until: .now() + Self.longestAdjustment, in: session)
    }

    private static func problem(of news: Notification) -> PhotoProblem {
        let reason = (news.userInfo?[AVCaptureSessionInterruptionReasonKey] as? Int)
            .flatMap(AVCaptureSession.InterruptionReason.init(rawValue:))
        return switch reason {
        case .videoDeviceNotAvailableInBackground: .appClosed
        case .videoDeviceInUseByAnotherClient, .videoDeviceNotAvailableWithMultipleForegroundApps: .inUse
        default: .failed
        }
    }

    private func waitForLight(until deadline: DispatchTime, in session: AVCaptureSession) {
        Self.queue.asyncAfter(deadline: .now() + 0.2) { [self] in
            guard self.session === session else { return }
            if shots.contains(where: { $0.device.isAdjustingExposure }), DispatchTime.now() < deadline {
                return waitForLight(until: deadline, in: session)
            }
            for shot in shots { take(shot) }
        }
    }

    private func take(_ shot: Shot) {
        guard let connection = shot.output.connection(with: .video), connection.isActive else {
            return finish(shot.position, .failure(.failed))
        }
        let angle = AVCaptureDevice.RotationCoordinator(device: shot.device, previewLayer: nil)
            .videoRotationAngleForHorizonLevelCapture
        if connection.isVideoRotationAngleSupported(angle) { connection.videoRotationAngle = angle }
        let settings = AVCapturePhotoSettings(format: [AVVideoCodecKey: AVVideoCodecType.jpeg])
        settings.flashMode = .off
        if #available(iOS 18, *), shot.output.isShutterSoundSuppressionSupported {
            // Where the law wants the sound, iPadOS does not offer this.
            settings.isShutterSoundSuppressionEnabled = true
        }
        shot.output.capturePhoto(with: settings, delegate: self)
    }

    func photoOutput(_ output: AVCapturePhotoOutput, didFinishProcessingPhoto photo: AVCapturePhoto, error: (any Error)?) {
        let picture = error == nil ? photo.fileDataRepresentation().flatMap(smallPicture) : nil
        Self.queue.async { [self] in
            guard let shot = shots.first(where: { $0.output === output }) else { return }
            finish(shot.position, picture.map { .success($0) } ?? .failure(.failed))
        }
    }

    private func finish(_ position: CameraPosition, _ result: Result<Data, PhotoProblem>) {
        guard shots.contains(where: { $0.position == position }) else { return }
        shots.removeAll { $0.position == position }
        done(position, result)
        guard shots.isEmpty else { return }
        end()
        takeNext()
    }

    private func fail(_ problem: PhotoProblem, in session: AVCaptureSession) {
        guard self.session === session else { return }
        for shot in shots { finish(shot.position, .failure(problem)) }
    }

    private func end() {
        observers.forEach(NotificationCenter.default.removeObserver)
        observers = []
        session?.stopRunning()
        session = nil
    }
}

/// At most 1280 pixels, turned the right way up, and without what the camera notes about place, time and device.
private func smallPicture(_ photo: Data) -> Data? {
    let options: [CFString: Any] = [
        kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceCreateThumbnailWithTransform: true,
        kCGImageSourceThumbnailMaxPixelSize: 1280,
    ]
    let result = NSMutableData()
    guard let source = CGImageSourceCreateWithData(photo as CFData, nil),
          let image = CGImageSourceCreateThumbnailAtIndex(source, 0, options as CFDictionary),
          let target = CGImageDestinationCreateWithData(result, UTType.jpeg.identifier as CFString, 1, nil)
    else { return nil }
    CGImageDestinationAddImage(target, image, [kCGImageDestinationLossyCompressionQuality: 0.8] as CFDictionary)
    return CGImageDestinationFinalize(target) ? result as Data : nil
}
#endif
