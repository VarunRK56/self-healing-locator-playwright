import { expect, test } from '@playwright/test';
import { isOllamaAvailable, SelfHealingLocator } from '../src/selfHealingLocator';

test.describe('Self-healing locator demo with local Phi-3', () => {
  test('repairs a stale checkout button locator', async ({ page }, testInfo) => {
    test.setTimeout(180_000);

    test.skip(
      !(await isOllamaAvailable()),
      'Start Ollama locally before running this demo: ollama run phi3:mini',
    );

    await page.setContent(`
      <main>
        <h1>Demo Shop Checkout</h1>
        <p>Release note: the old #checkout-button id was removed during a UI refresh.</p>
        <section aria-label="Cart summary">
          <button data-testid="continue-shopping">Continue shopping</button>
          <button
            class="primary-action"
            data-testid="place-order"
            aria-label="Place order"
            onclick="document.querySelector('[data-testid=status]').textContent='Order placed'"
          >
            Place order
          </button>
        </section>
        <p data-testid="status">Waiting</p>
      </main>
    `);

    const staleLocator = '#checkout-button';
    await expect(page.locator(staleLocator)).toHaveCount(0);

    const healer = new SelfHealingLocator();
    const healed = await healer.heal(page, {
      failedLocator: staleLocator,
      intent: 'Click the primary Place order checkout button to submit the cart.',
    });

    await testInfo.attach('self-healing-result', {
      body: JSON.stringify({
        failedLocator: staleLocator,
        healedSelector: healed.healedSelector,
        strategy: healed.strategy,
        reason: healed.reason,
      }, null, 2),
      contentType: 'application/json',
    });

    await healed.locator.click();
    await expect(page.getByTestId('status')).toHaveText('Order placed');

    await testInfo.attach('healed-checkout-page', {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
  });
});
