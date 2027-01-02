import SwiftUI

/// The page of the resource, and over it what the app itself has to say.
struct KioskView: View {
    let companion: Companion
    @State private var isAdminOpen = false
    @Environment(\.scenePhase) private var scenePhase

    var body: some View {
        VStack(spacing: 0) {
            banner
            ZStack {
                if let url = companion.page.url {
                    KioskWebView(page: companion.page, url: url).id(companion.page.visit)
                }
                if let notice {
                    NoticeView(notice: notice, retry: retry)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
        }
        .background(Color(.systemBackground))
        .overlay(alignment: .bottomTrailing) {
            Button { isAdminOpen = true } label: {
                Image(systemName: companion.isLocked ? "lock.fill" : "lock.open").frame(width: 32, height: 32)
            }
            .buttonStyle(.bordered)
            .buttonBorderShape(.circle)
            .padding()
            .accessibilityLabel("admin.open")
            .accessibilityValue(companion.isLocked ? "admin.lock.locked" : "admin.lock.open")
            .accessibilityIdentifier("admin-open")
        }
        .sheet(isPresented: $isAdminOpen) { AdminView(companion: companion) }
        // Behind the PIN: nobody who comes next may find it open.
        .onChange(of: companion.isLocked) { _, isLocked in if isLocked { isAdminOpen = false } }
        .onChange(of: scenePhase) { _, phase in if phase == .background { isAdminOpen = false } }
        .task(id: companion.page.hasFailed) {
            // Nobody may be there to press the button.
            guard companion.page.hasFailed else { return }
            try? await Task.sleep(for: .seconds(5))
            if !Task.isCancelled { companion.page.retry() }
        }
    }

    private var notice: Notice? {
        if companion.isForgotten { return .forgotten }
        // Without a connection a stop would fail, so the page waits for it as well.
        if !companion.isSignedIn { return companion.connection.hasFailed ? .offline : .connecting }
        if companion.page.hasFailed { return .pageFailed }
        return companion.page.isLoading ? .connecting : nil
    }

    private func retry() {
        if companion.isSignedIn { companion.page.retry() } else { companion.retryConnection() }
    }

    @ViewBuilder private var banner: some View {
        if companion.isOverridden {
            HStack {
                Label("override.active", systemImage: "key.fill")
                Spacer()
                Button("override.end") { companion.endOverride() }
                    .buttonStyle(.bordered)
                    .accessibilityIdentifier("override-end")
            }
            .bannerStyle(.orange)
        } else if companion.canLock == false {
            Label("cannotLock", systemImage: "lock.trianglebadge.exclamationmark")
                .frame(maxWidth: .infinity, alignment: .leading)
                .bannerStyle(.red)
        }
    }
}

private extension View {
    func bannerStyle(_ color: Color) -> some View {
        font(.callout).padding(.horizontal).padding(.vertical, 8).background(color.opacity(0.18))
    }
}
