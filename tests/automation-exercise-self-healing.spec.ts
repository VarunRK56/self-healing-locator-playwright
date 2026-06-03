import { expect, test } from '@playwright/test';
import { isOllamaAvailable, SelfHealingLocator } from '../src/selfHealingLocator';

test.describe('Real website self-healing locator demo', () => {
  test('heals a stale Signup/Login navigation locator on Automation Exercise', async ({ page }, testInfo) => {
    test.setTimeout(300_000);

    test.skip(
      !(await isOllamaAvailable()),
      'Start Ollama locally before running this demo: ollama run phi3:mini',
    );

    await page.route('**/*', async (route) => {
      const url = route.request().url();
      const blockedHosts = [
        'googlesyndication.com',
        'googleadservices.com',
        'doubleclick.net',
        'adservice.google.com',
      ];

      if (blockedHosts.some((host) => url.includes(host))) {
        await route.abort();
        return;
      }

      await route.continue();
    });

    await page.goto('https://automationexercise.com/', { waitUntil: 'domcontentloaded' });
    await expect(page).toHaveTitle(/Automation Exercise/);
    await dismissAdOverlay(page);

    const staleLocator = '#signup-login-link';
    await expect(page.locator(staleLocator)).toHaveCount(0);

    const healer = new SelfHealingLocator();
    const healed = await healer.heal(page, {
      failedLocator: staleLocator,
      intent: 'Click the Signup / Login navigation link in the website header.',
      scopeSelector: 'header',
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
    await dismissAdOverlay(page);
    await expect(page).toHaveURL(/\/login/);
    await expect(page.getByText('New User Signup!', { exact: true })).toBeVisible();

    await testInfo.attach('automation-exercise-healed-page', {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
  });
});

async function dismissAdOverlay(page: import('@playwright/test').Page): Promise<void> {
  const closeButton = page.getByText('Close', { exact: true });
  if (await closeButton.isVisible({ timeout: 2_000 }).catch(() => false)) {
    await closeButton.click();
  }
}
