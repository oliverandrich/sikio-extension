// SPDX-License-Identifier: AGPL-3.0-or-later

import SafariServices
import SwiftUI

private let extensionIdentifier = Bundle.main.bundleIdentifier! + ".extension"

/// Says whether Safari has the extension turned on, and opens the setting for it.
struct ContentView: View {
    @Environment(\.scenePhase) private var scenePhase
    /// Nil while unknown, such as before iOS 26.2, which does not tell an app.
    @State private var isEnabled: Bool?

    var body: some View {
        VStack(spacing: 20) {
            Image("Mark")
                .resizable()
                .scaledToFit()
                .frame(width: 96, height: 96)
                .accessibilityHidden(true)
            Text("Sikio in Safari").font(.title2.bold())
            status.multilineTextAlignment(.center)
            settingsButton
        }
        .padding(32)
        .frame(maxWidth: 480, maxHeight: .infinity)
        // The state may have changed in the settings while the app was in the background.
        .task(id: scenePhase) { await readState() }
        #if os(macOS)
        // The scene can stay active while another app is in front.
        .onReceive(
            NotificationCenter.default.publisher(for: NSApplication.didBecomeActiveNotification)
        ) { _ in
            Task { await readState() }
        }
        #endif
    }

    private var status: Text {
        switch isEnabled {
        case true?:
            Text("The extension is on. Open its options from Safari to connect it to your Sikio.")
        case false?, nil:
            #if os(macOS)
            Text("Turn on the extension in Safari’s settings, under Extensions.")
            #else
            // The button may open the start page of Settings, so the text names the whole way.
            Text("Turn on the extension in the Settings app, under Apps → Safari → Extensions.")
            #endif
        }
    }

    @ViewBuilder private var settingsButton: some View {
        #if os(macOS)
        Button("Open Safari’s Settings") {
            SFSafariApplication.showPreferencesForExtension(withIdentifier: extensionIdentifier)
        }
        .buttonStyle(.borderedProminent)
        #else
        if #available(iOS 26.2, *) {
            Button("Open Safari’s Settings") {
                SFSafariSettings.openExtensionsSettings(forIdentifiers: [extensionIdentifier])
            }
            .buttonStyle(.borderedProminent)
        }
        #endif
    }

    private func readState() async {
        #if os(macOS)
        let state = try? await SFSafariExtensionManager.stateOfSafariExtension(
            withIdentifier: extensionIdentifier)
        isEnabled = state?.isEnabled
        #else
        if #available(iOS 26.2, *) {
            let state = try? await SFSafariExtensionManager.stateOfExtension(
                withIdentifier: extensionIdentifier)
            isEnabled = state?.isEnabled
        }
        #endif
    }
}
