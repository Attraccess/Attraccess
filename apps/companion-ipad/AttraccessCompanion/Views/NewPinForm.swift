import SwiftUI

/// Asks for a new PIN twice.
struct NewPinForm: View {
    let title: LocalizedStringKey
    let text: LocalizedStringKey
    let action: (String) throws -> Void

    @State private var pin = ""
    @State private var repeated = ""
    @State private var problem: String?
    @FocusState private var focus: Field?

    private enum Field { case pin, repeated }

    var body: some View {
        Form {
            Section {
                SecureField("pin.new", text: $pin)
                    .focused($focus, equals: .pin)
                    .submitLabel(.next)
                    .onSubmit { focus = .repeated }
                    .accessibilityIdentifier("pin-new")
                SecureField("pin.repeat", text: $repeated)
                    .focused($focus, equals: .repeated)
                    .onSubmit(save)
                    .accessibilityIdentifier("pin-repeat")
            } header: {
                Text(title)
            } footer: {
                Text(text)
            }
            if let problem {
                Section { ProblemLabel(key: problem) }
            }
            Button("pin.save", action: save).disabled(pin.isEmpty || repeated.isEmpty)
        }
        // It is no password of a website: iPadOS must neither suggest nor save one.
        .textContentType(.oneTimeCode)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .onAppear { focus = .pin }
    }

    private func save() {
        guard pin.count >= PinHash.minimumLength else { return problem = "pin.tooShort" }
        guard pin == repeated else { return problem = "pin.mismatch" }
        do { try action(pin) } catch { problem = "problem.notSaved" }
    }
}
