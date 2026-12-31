import SwiftUI

/// The steps from a new app to a registered iPad.
struct SetupView: View {
    let companion: Companion
    let step: Companion.Setup
    @State private var address = ""

    var body: some View {
        NavigationStack {
            Group {
                switch step {
                case .pin:
                    NewPinForm(title: "setup.pin.title", text: "setup.pin.text", action: companion.choosePin)
                case let .server(problem):
                    serverForm(problem)
                case .registering:
                    progress("setup.registering")
                case .photos:
                    PhotoQuestionView(answer: companion.choose)
                case .cameraRefused:
                    NoPhotosView(problem: "camera.refused", advice: "camera.allow", proceed: companion.checkLock)
                case .noCamera:
                    NoPhotosView(problem: "camera.none", proceed: companion.checkLock)
                case .checkingLock:
                    progress("setup.checkingLock")
                case .lockRefused, .lockStillRefused:
                    LockProblemView(
                        problem: step == .lockStillRefused ? "lockProblem.still" : "lockProblem.text",
                        retry: companion.checkLock, proceed: companion.continueWithoutLock
                    )
                }
            }
            .navigationTitle("setup.title")
        }
    }

    private func serverForm(_ problem: ServerProblem?) -> some View {
        Form {
            Section {
                TextField("setup.server.address", text: $address, prompt: Text(verbatim: "attraccess.example.com"))
                    .keyboardType(.URL)
                    .textContentType(.URL)
                    .textInputAutocapitalization(.never)
                    .autocorrectionDisabled()
                    .onSubmit(connect)
                    .accessibilityIdentifier("server-address")
            } header: {
                Text("setup.server.title")
            } footer: {
                Text("setup.server.text")
            }
            if let problem {
                Section { ProblemLabel(key: problem.key) }
            }
            Button("setup.server.connect", action: connect)
                .disabled(address.trimmingCharacters(in: .whitespaces).isEmpty)
        }
    }

    private func progress(_ text: LocalizedStringKey) -> some View {
        ProgressView(text).controlSize(.large).frame(maxWidth: .infinity, maxHeight: .infinity)
    }

    private func connect() {
        Task { await companion.register(at: address) }
    }
}

private extension ServerProblem {
    var key: String {
        switch self {
        case .invalidAddress: "problem.invalidAddress"
        case .unreachable: "problem.unreachable"
        case .notAttraccess: "problem.notAttraccess"
        case .tooOld: "problem.tooOld"
        case .noAnswer: "problem.noAnswer"
        case .notSaved: "problem.notSaved"
        }
    }
}
