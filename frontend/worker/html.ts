const HTML_ESCAPES: Readonly<Record<string, string>> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
}

/** Text or an attribute value made safe to place in HTML. */
export function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char)
}

// JSON's own six-character escape for "<" (backslash, then u003c). Built from the backslash's
// character code, so the source holds no escape sequence a tool could turn back into "<".
const ESCAPED_LESS_THAN = `${String.fromCharCode(92)}u003c`

/** JSON for a <script> data block (JSON-LD, initial data): a "<" can never close it early. */
export function scriptJson(value: unknown): string {
  return JSON.stringify(value).replace(/</g, ESCAPED_LESS_THAN)
}
