import SwiftUI

/// Asks for the PIN, and makes whoever guesses wait.
struct PinEntryForm: View {
    let companion: Companion
    let accepted: () -> Void

    @State private var pin = ""
    @State private var isWrong = false
    @FocusState private var isFocused: Bool

    var body: some View {
        // The remaining pause counts down.
        TimelineView(.periodic(from: .now, by: 0.5)) { _ in
            let pause = companion.pinGate.pause
            Form {
                Section {
                    SecureField("pin.enter", text: $pin)
                        .textContentType(.oneTimeCode)
                        .focused($isFocused)
                        .onSubmit(check)
                        .accessibilityIdentifier("pin-enter")
                } footer: {
                    VStack(alignment: .leading, spacing: 8) {
                        if let pause {
                            Text(isWrong ? "pin.wrongWait \(seconds(pause))" : "pin.wait \(seconds(pause))")
                                .foregroundStyle(.red)
                        } else if isWrong {
                            Text("pin.wrong").foregroundStyle(.red)
                        }
                        if companion.audit.showsNotice { Text("pin.photos").accessibilityIdentifier("pin-photos") }
                    }
                }
                Button("pin.confirm", action: check).disabled(pin.isEmpty || pause != nil)
            }
        }
        .onAppear { isFocused = true }
    }

    private func check() {
        guard companion.pinGate.pause == nil else { return }
        if companion.accepts(pin: pin) { return accepted() }
        isWrong = true
        AccessibilityNotification.Announcement(String(localized: "pin.wrong")).post()
        pin = ""
        isFocused = true
    }

    private func seconds(_ pause: Duration) -> Int {
        Int(pause.components.seconds) + 1
    }
}
