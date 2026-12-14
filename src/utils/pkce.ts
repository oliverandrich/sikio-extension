// SPDX-License-Identifier: AGPL-3.0-or-later

// PKCE with S256 (RFC 7636). The verifier stays in the extension; Sikio sees its challenge.

/** Returns `bytes` random bytes as unpadded base64url. 32 bytes give a 43-character verifier. */
export function verifier(bytes = 32): string {
  return base64url(crypto.getRandomValues(new Uint8Array(bytes)));
}

/** Returns the unpadded base64url SHA-256 digest of `verifier`. */
export async function challenge(verifier: string): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(verifier));
  return base64url(new Uint8Array(digest));
}

function base64url(bytes: Uint8Array): string {
  return bytes.toBase64({ alphabet: "base64url", omitPadding: true });
}
