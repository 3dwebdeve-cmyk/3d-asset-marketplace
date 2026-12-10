/**
 * Reference codes for errors a visitor sees, such as E-7K3QA9. The visitor can send the code to
 * support, and the admin Errors page finds the error by it. The backend makes the same codes for
 * requests it fails (backend/monitoring/reference.py); keep the two formats the same.
 */

// No 0/O or 1/I: the visitor reads the code out or types it.
const ALPHABET = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'
export const REFERENCE_PATTERN = /^E-[2-9A-HJ-NP-Z]{6}$/

export function newErrorReference(): string {
  const bytes = new Uint8Array(6)
  crypto.getRandomValues(bytes)
  // 256 is a multiple of 32, so every letter is equally likely.
  return `E-${Array.from(bytes, (byte) => ALPHABET[byte % ALPHABET.length]).join('')}`
}
