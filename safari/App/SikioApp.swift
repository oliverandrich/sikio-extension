// SPDX-License-Identifier: AGPL-3.0-or-later

import SwiftUI

@main
struct SikioApp: App {
    var body: some Scene {
        #if os(macOS)
        // The app quits when its only window closes.
        Window("Sikio", id: "main") {
            ContentView().frame(width: 420, height: 320)
        }
        .windowResizability(.contentSize)
        #else
        WindowGroup {
            ContentView()
        }
        #endif
    }
}
