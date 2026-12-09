/**
 * `next` arrives from a query string or a form field, i.e. from the user.
 * Only ever accept a same-site absolute path so a crafted link cannot turn
 * our post-login redirect into an open redirect to another origin.
 *
 * Prefix checks alone are not enough: '//evil.com' is protocol-relative,
 * and browsers (and `new URL()`) read a backslash as a slash, so
 * '/\evil.com' also lands on evil.com. Tabs and newlines are stripped by
 * the URL parser too, which lets '/\t/evil.com' slip past as well. So the
 * candidate is rejected outright if it holds a backslash or a control
 * character, and then resolved against a placeholder origin: anything that
 * resolves elsewhere is refused.
 *
 * Client-safe (no server-only imports) — the auth forms need it too.
 */
const PLACEHOLDER_ORIGIN = 'https://placeholder.invalid'

export function safeNext(next: string | null | undefined): string {
  if (!next) return '/compte'
  if (!next.startsWith('/') || next.startsWith('//')) return '/compte'
  // eslint-disable-next-line no-control-regex
  if (/[\\\u0000-\u001f\u007f]/.test(next)) return '/compte'

  try {
    if (new URL(next, PLACEHOLDER_ORIGIN).origin !== PLACEHOLDER_ORIGIN) return '/compte'
  } catch {
    return '/compte'
  }

  return next
}
