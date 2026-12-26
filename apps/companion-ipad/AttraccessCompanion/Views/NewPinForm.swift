import SwiftUI

/// Asks for a new PIN twice.
struct NewPinForm: View {
    let title: LocalizedStringKey
    let text: LocalizedStringKey
    let action: (String) throws -> Void

    @State private var pin = ""
    @State private var repeated = ""
    @State private var problem: LocalizedStringKey?

    var body: some View {
        Form {
            Section {
                SecureField("pin.new", text: $pin).accessibilityIdentifier("pin-new")
                SecureField("pin.repeat", text: $repeated).onSubmit(save).accessibilityIdentifier("pin-repeat")
            } header: {
                Text(title)
            } footer: {
                Text(text)
            }
            if let problem {
                Section { Label(problem, systemImage: "exclamationmark.triangle").foregroundStyle(.red) }
            }
            Button("pin.save", action: save).disabled(pin.isEmpty || repeated.isEmpty)
        }
        // It is no password of a website: iPadOS must neither suggest nor save one.
        .textContentType(.oneTimeCode)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
    }

    private func save() {
        guard pin.count >= PinHash.minimumLength else { return problem = "pin.tooShort" }
        guard pin == repeated else { return problem = "pin.mismatch" }
        do { try action(pin) } catch { problem = "problem.notSaved" }
    }
}
