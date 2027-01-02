import SwiftUI

/// Behind the PIN: opening the iPad, and the settings of the app.
struct AdminView: View {
    let companion: Companion
    @Environment(\.dismiss) private var dismiss
    @State private var isOpen = false
    @State private var isForgetting = false
    @State private var hasFailed = false
    @State private var isBusy = false
    /// Would be lost.
    @State private var unsent = (events: 0, photos: 0)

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
            PhotoSettingsSection(audit: companion.audit)
            Section {
                NavigationLink("admin.changePin") {
                    NewPinForm(title: "admin.changePin", text: "setup.pin.text") { pin in
                        try companion.choosePin(pin)
                        dismiss()
                    }
                }
                NavigationLink("admin.checkLock") { LockCheckView(companion: companion) }
                Button(role: .destructive, action: prepareToForget) {
                    if isBusy { ProgressView() } else { Text("admin.forget") }
                }
                .disabled(isBusy)
                .accessibilityIdentifier("admin-forget")
                if hasFailed { Text("problem.notSaved").foregroundStyle(.red) }
            }
        }
        .alert("admin.forget.title", isPresented: $isForgetting) {
            Button("cancel", role: .cancel) {}
            Button("admin.forget", role: .destructive, action: forget)
        } message: {
            if unsent.events + unsent.photos > 0 {
                Text("admin.forget.unsent \(unsent.events) \(unsent.photos)")
            } else {
                Text("admin.forget.text")
            }
        }
    }

    /// Sends what is left first, so that the question can say what would be lost.
    private func prepareToForget() {
        isBusy = true
        Task {
            await companion.audit.flush(for: Companion.lastWords)
            unsent = (companion.audit.eventsToLose, companion.audit.unsentPhotos)
            isBusy = false
            isForgetting = true
        }
    }

    private func forget() {
        isBusy = true
        Task {
            do { try await companion.forgetRegistration() } catch { hasFailed = true }
            isBusy = false
        }
    }

    private var version: String {
        Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "–"
    }
}
