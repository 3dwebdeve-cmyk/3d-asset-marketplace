export const ROLE_ADMINISTRATOR = 'Administrator'
export const ROLE_SEO_EDITOR = 'SEO Editor'
export const ROLE_CUSTOMER = 'Customer'

export function isAdministrator(role: string | null | undefined): boolean {
  return role === ROLE_ADMINISTRATOR
}

/** The SEO team's role: opens the SEO console (/console/seo) only. */
export function isSeoEditor(role: string | null | undefined): boolean {
  return role === ROLE_SEO_EDITOR
}

/** Administrator or SEO Editor: a console account, never a shopping customer. */
export function isConsoleStaff(role: string | null | undefined): boolean {
  return isAdministrator(role) || isSeoEditor(role)
}

/** Where a signed-in console account starts: the admin console or the SEO console. */
export function consoleHomeFor(role: string | null | undefined): string | null {
  if (isAdministrator(role)) return '/console'
  if (isSeoEditor(role)) return '/console/seo'
  return null
}
