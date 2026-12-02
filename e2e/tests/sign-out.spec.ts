import { expect, test, type Browser, type TestInfo } from '@playwright/test'

import { loginAsAdmin, loginAsBuyer } from '../helpers/auth'

/**
 * A second, separate browser (own cookies and storage), set up like the test's own `page`:
 * contexts made by hand do not get the config's baseURL or the closed cookie notice.
 */
async function newBrowser(browser: Browser, testInfo: TestInfo) {
  const { baseURL, storageState } = testInfo.project.use
  return browser.newContext({ baseURL, storageState })
}

test.describe('sign-out', () => {
  test('admin sign-out ends the session in this browser and every other one', async ({
    page,
    browser,
  }, testInfo) => {
    const otherBrowser = await newBrowser(browser, testInfo)
    const otherPage = await otherBrowser.newPage()
    try {
      await loginAsAdmin(page)
      await loginAsAdmin(otherPage)

      await test.step('sign out in the first browser', async () => {
        await page.getByRole('button', { name: /^Sign out$/ }).click()
        await expect(page).toHaveURL(/\/console\/login/)
        await expect(page.getByRole('heading', { name: /admin sign in/i })).toBeVisible()
      })

      await test.step('a reload does not restore the session from the cookie', async () => {
        await page.reload()
        await expect(page).toHaveURL(/\/console\/login/)
        await page.goto('/console/products')
        await expect(page).toHaveURL(/\/console\/login/, { timeout: 30_000 })
      })

      await test.step('the other browser is signed out too', async () => {
        await otherPage.goto('/console/products')
        await expect(otherPage).toHaveURL(/\/console\/login/, { timeout: 30_000 })
        await expect(otherPage.getByRole('heading', { name: /admin sign in/i })).toBeVisible()
      })
    } finally {
      await otherBrowser.close()
    }
  })

  test('buyer sign-out holds in every tab, even if the server never answers', async ({ page }) => {
    // One sign-in for both checks: sign-in is rate-limited per address.
    await loginAsBuyer(page)

    // A second tab of the same browser shares the sign-in cookie.
    const otherTab = await page.context().newPage()
    await otherTab.goto('/dashboard')
    await expect(otherTab).toHaveURL(/\/dashboard/)
    await expect(otherTab.getByTestId('customer-account-trigger')).toBeVisible({ timeout: 30_000 })

    await test.step('sign out in the first tab while the server never answers', async () => {
      // As when the tab is closed or reloaded straight after the click. Before the 2026-12-02
      // fix the browser was cleared only on the answer, so nothing below held.
      await page.route('**/api/v1/auth/logout/', () => {})
      await page.getByTestId('customer-account-trigger').click()
      await page.getByRole('menuitem', { name: /sign out/i }).click()
      await expect(page.getByTestId('customer-login-trigger')).toBeVisible()
    })

    await test.step('the other tab drops the account without a reload', async () => {
      await expect(otherTab.getByTestId('customer-account-trigger')).toBeHidden({ timeout: 15_000 })
      await expect(otherTab).not.toHaveURL(/\/dashboard/)
    })

    await test.step('a reload does not sign either tab back in from the cookie', async () => {
      await page.reload()
      await expect(page.getByTestId('customer-login-trigger')).toBeVisible({ timeout: 30_000 })
      await expect(page.getByTestId('customer-account-trigger')).toBeHidden()
      await otherTab.goto('/dashboard')
      await expect(otherTab).not.toHaveURL(/\/dashboard/, { timeout: 30_000 })
      await expect(otherTab.getByTestId('customer-account-trigger')).toBeHidden()
    })
  })
})
