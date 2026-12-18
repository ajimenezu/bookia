/**
 * Post-login "return to" handling, shared by the proxy, the login form and the
 * OAuth callback. Only same-site, root-relative paths are accepted so `?next=`
 * can't be used as an open redirect (e.g. `//evil.com`, `/\evil.com`, `https://…`).
 */
export function safeNextPath(next: string | null | undefined): string | null {
  if (!next || next.length > 512) return null
  if (!next.startsWith("/") || next.startsWith("//") || next.startsWith("/\\")) return null
  // Don't bounce back into the auth pages themselves.
  if (/^\/(login|register|auth)(\/|\?|$)/.test(next)) return null
  return next
}

/**
 * Where to send the user after signing in: the page they originally asked for,
 * unless the role-based destination is mandatory (forced password change).
 */
export function resolvePostLoginPath(roleBasedPath: string, next: string | null | undefined): string {
  const forced = roleBasedPath === "/update-password" || roleBasedPath.startsWith("/admin/perfil/cambiar-password")
  return (!forced && safeNextPath(next)) || roleBasedPath
}
