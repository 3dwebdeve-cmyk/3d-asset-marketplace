import { expect, test } from '@playwright/test'

import { E2E_PLUGIN_SLUG, loginAsBuyer } from '../helpers/auth'

test.describe('plugin checkout commerce', () => {
  test('login → plugin detail → cart → checkout confirm', async ({ page }) => {
    await loginAsBuyer(page)

    await page.goto(`/plugins/${E2E_PLUGIN_SLUG}`)
    await expect(page.getByRole('heading', { name: 'E2E Checkout Plugin' })).toBeVisible({
      timeout: 30_000,
    })

    await page.getByRole('button', { name: /Add to Cart/i }).click()
    await expect(page.getByRole('button', { name: /^In cart$/ })).toBeVisible({
      timeout: 15_000,
    })

    // Add to cart leaves the buyer on the page; the header's cart button opens the cart panel.
    await page.getByRole('button', { name: 'Cart', exact: true }).click()
    const cart = page.getByRole('dialog', { name: /^Cart/ })
    await expect(cart.getByText('E2E Checkout Plugin')).toBeVisible()

    // EU/UK law: clicking the checkout button is the buyer's agreement to immediate access.
    await expect(page.getByText(/By clicking Checkout securely, you ask for instant access/)).toBeVisible()
    await cart.getByRole('button', { name: /^Checkout securely/ }).click()

    await expect(page).toHaveURL(/\/checkout\/success\?order_id=/, { timeout: 60_000 })
    await expect(page.getByRole('heading', { name: 'Payment successful' })).toBeVisible({
      timeout: 60_000,
    })
    await expect(page.getByText(/ready to download/i)).toBeVisible()
  })
})
