import SwiftUI

/// Behind the PIN: opening the iPad, and the settings of the app.
struct AdminView: View {
    let companion: Companion
    @Environment(\.dismiss) private var dismiss
    @State private var isOpen = false
    @State private var isForgetting = false
    @State private var hasFailed = false

    var body: some View {
        NavigationStack {
            Group {
                if isOpen { settings } else { PinEntryForm(companion: companion) { isOpen = true } }
            }
            .navigationTitle("admin.title")
            .navigationBarTitleDisplayMode(.inline)
            .toolbar {
                ToolbarItem(placement: .cancellationAction) { Button("close") { dismiss() } }
            }
        }
    }

    private var settings: some View {
        Form {
            Section {
                if companion.isOverridden {
                    Button("override.end") {
                        companion.endOverride()
                        dismiss()
                    }
                } else {
                    Button("override.start") {
                        companion.override()
                        dismiss()
                    }
                    .accessibilityIdentifier("override-start")
                }
            } footer: {
                Text("override.text")
            }
            Section("admin.about") {
                LabeledContent("admin.name", value: companion.welcome?.name ?? "–")
                LabeledContent("admin.server", value: companion.registration?.server.absoluteString ?? "–")
                LabeledContent("admin.deviceID", value: companion.registration.map { String($0.deviceID) } ?? "–")
                LabeledContent("admin.version", value: version)
                LabeledContent("admin.lock") {
                    Text(companion.canLock == false ? "admin.lock.refused"
                        : companion.isLocked ? "admin.lock.locked" : "admin.lock.open")
                }
            }
            Section {
                NavigationLink("admin.changePin") {
                    NewPinForm(title: "admin.changePin", text: "setup.pin.text") { pin in
                        try companion.choosePin(pin)
                        dismiss()
                    }
                }
                if companion.canLock == false {
                    NavigationLink("admin.checkLock") {
                        LockProblemView(
                            retry: {
                                companion.checkLock()
                                dismiss()
                            },
                            proceed: { dismiss() }
                        )
                    }
                }
                Button("admin.forget", role: .destructive) { isForgetting = true }
                if hasFailed { Text("problem.notSaved").foregroundStyle(.red) }
            }
        }
        .alert("admin.forget.title", isPresented: $isForgetting) {
            Button("cancel", role: .cancel) {}
            Button("admin.forget", role: .destructive) {
                do { try companion.forgetRegistration() } catch { hasFailed = true }
            }
        } message: {
            Text("admin.forget.text")
        }
    }

    private var version: String {
        Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "–"
    }
}
