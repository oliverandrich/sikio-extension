// SPDX-License-Identifier: AGPL-3.0-or-later

/**
 * The fields `ApiError` and `ConnectError` share. An error that crossed a message between
 * extension contexts keeps these fields but not its class.
 */
export interface CodedError {
  code: string;
  retryAfter?: number | null;
}

/** Returns whether `error` carries an error code, whatever its class. */
export function hasCode(error: unknown): error is CodedError {
  return (
    typeof error === "object" &&
    error !== null &&
    typeof (error as { code?: unknown }).code === "string"
  );
}
