import { expect, type Locator, type Page, type Response } from '@playwright/test'

/**
 * Sign-in is limited to 5 attempts a minute per address (`auth_login`), and every test signs in
 * from the same address. When the limit answers 429, wait the time it asks for and submit once
 * more. The retry must then succeed on its own merits, so real sign-in failures still fail.
 */
async function submitRespectingRateLimit(
  page: Page,
  submit: () => Promise<Response>,
): Promise<Response> {
  const response = await submit()
  if (response.status() !== 429) return response
  const seconds = Number(response.headers()['retry-after']) || 60
  await page.waitForTimeout((seconds + 1) * 1000)
  return submit()
}

export const E2E_BUYER_EMAIL = process.env.E2E_BUYER_EMAIL ?? 'e2e-buyer@example.com'
const E2E_BUYER_PASSWORD = process.env.E2E_BUYER_PASSWORD ?? 'E2eBuyerPass123!'
export const E2E_PRODUCT_SLUG = process.env.E2E_PRODUCT_SLUG ?? 'e2e-checkout-chair'

const E2E_ADMIN_EMAIL = process.env.E2E_ADMIN_EMAIL ?? 'e2e-admin@example.com'
const E2E_ADMIN_PASSWORD = process.env.E2E_ADMIN_PASSWORD ?? 'E2eAdminPass123!'

export const E2E_PLUGIN_SLUG = process.env.E2E_PLUGIN_SLUG ?? 'e2e-checkout-plugin'

const E2E_UNVERIFIED_EMAIL =
  process.env.E2E_UNVERIFIED_EMAIL ?? 'e2e-unverified@example.com'
const E2E_UNVERIFIED_PASSWORD =
  process.env.E2E_UNVERIFIED_PASSWORD ?? 'E2eUnverifiedPass123!'

async function openCustomerLoginDialog(page: Page): Promise<Locator> {
  // `/` only redirects to `/home`; land on the hub directly so the navbar
  // login control is stable before we interact with it.
  await page.goto('/home')

  const trigger = page.getByTestId('customer-login-trigger')
  await expect(trigger).toBeVisible()
  await trigger.click()

  const dialog = page.getByTestId('customer-auth-dialog')
  await expect(dialog).toBeVisible()
  return dialog
}

/**
 * Scope to the dialog and target the form submit control. A bare /sign in/i
 * name match is unsafe here because AuthModeTabs also exposes "Sign In".
 */
async function submitCustomerLogin(page: Page, dialog: Locator) {
  const submitButton = dialog.locator('form.auth-form button[type="submit"]')

  await expect(submitButton).toBeVisible()
  await expect(submitButton).toBeEnabled()
  await expect(submitButton).toHaveAccessibleName(/sign in/i)

  const loginResponsePromise = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/auth/login/') &&
      response.request().method() === 'POST',
  )

  await submitButton.click()
  return loginResponsePromise
}

export async function loginAsBuyer(page: Page, email = E2E_BUYER_EMAIL): Promise<void> {
  const dialog = await openCustomerLoginDialog(page)

  await dialog.locator('#auth-email').fill(email)
  await dialog.locator('#auth-password').fill(E2E_BUYER_PASSWORD)

  const loginResponse = await submitRespectingRateLimit(page, () =>
    submitCustomerLogin(page, dialog),
  )

  if (!loginResponse.ok()) {
    throw new Error(`Buyer login failed with HTTP ${loginResponse.status()}.`)
  }

  // Modal login returns users to the page where they opened it (`/home`).
  await expect(dialog).toBeHidden()
  await expect(page.getByTestId('customer-account-trigger')).toBeVisible()
}

export async function loginAsAdmin(page: Page): Promise<void> {
  await page.goto('/console/login')
  await expect(page.getByRole('heading', { name: /admin sign in/i })).toBeVisible()

  await page.locator('#admin-email').fill(E2E_ADMIN_EMAIL)
  await page.locator('#admin-password').fill(E2E_ADMIN_PASSWORD)

  // The marketplace navbar also renders a "Sign in" button on this route.
  // Scope to the labelled admin form so Playwright does not match both.
  const adminSignIn = page.getByRole('region', { name: /admin sign in/i })
  const loginResponse = await submitRespectingRateLimit(page, async () => {
    const loginResponsePromise = page.waitForResponse(
      (response) =>
        response.url().endsWith('/api/v1/auth/admin/login/') &&
        response.request().method() === 'POST',
    )
    await adminSignIn.getByRole('button', { name: /^Sign in$/i }).click()
    return loginResponsePromise
  })

  if (!loginResponse.ok()) {
    throw new Error(`Admin login failed with HTTP ${loginResponse.status()}.`)
  }

  await expect(page).toHaveURL(/\/console\/?$/, { timeout: 30_000 })
  await expect(page.getByRole('heading', { name: /admin dashboard/i })).toBeVisible({
    timeout: 30_000,
  })
}

export async function attemptUnverifiedLogin(page: Page): Promise<void> {
  const dialog = await openCustomerLoginDialog(page)

  await dialog.locator('#auth-email').fill(E2E_UNVERIFIED_EMAIL)
  await dialog.locator('#auth-password').fill(E2E_UNVERIFIED_PASSWORD)

  const loginResponse = await submitRespectingRateLimit(page, () =>
    submitCustomerLogin(page, dialog),
  )

  expect(loginResponse.status()).toBe(403)
}
