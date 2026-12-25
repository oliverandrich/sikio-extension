// SPDX-License-Identifier: AGPL-3.0-or-later

import Foundation

/// Safari requires this class. The extension sends the app no messages, so it answers with nothing.
class SafariWebExtensionHandler: NSObject, NSExtensionRequestHandling {
    func beginRequest(with context: NSExtensionContext) {
        context.completeRequest(returningItems: nil)
    }
}
