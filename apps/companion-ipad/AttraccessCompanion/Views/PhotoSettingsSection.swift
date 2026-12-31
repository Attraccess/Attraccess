import SwiftUI

/// In the settings: whether this iPad takes photos after a wrong PIN, and what keeps it from doing so.
struct PhotoSettingsSection: View {
    let audit: PinAudit

    var body: some View {
        Section {
            LabeledContent("photos.title") { Text(state) }
            if audit.takesPhotos {
                switch audit.access {
                case .undecided: Text("camera.undecided")
                case .denied:
                    ProblemLabel(key: "camera.refused")
                    Text("camera.allow")
                case .none: ProblemLabel(key: "camera.none")
                case .allowed: EmptyView()
                }
            }
        } footer: {
            Text("photos.text")
        }
    }

    private var state: LocalizedStringKey {
        guard let settings = audit.settings else { return "photos.unknown" }
        if !settings.allowed { return "photos.forbidden" }
        if !settings.recorded { return "photos.notRecorded" }
        return switch settings.chosen {
        case true?: "photos.on"
        case false?: "photos.off"
        case nil: "photos.notChosen"
        }
    }
}
