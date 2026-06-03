# Self-Healing Locator Playwright Demo

Portfolio-ready Playwright project that demonstrates AI-assisted locator repair using a local Phi-3 model through Ollama.

## What This Shows

The main demo runs against [Automation Exercise](https://automationexercise.com/).

The test intentionally starts with a stale locator for the Signup / Login navigation link:

```ts
const staleLocator = '#signup-login-link';
```

The real website does not have that id. The helper captures the relevant `header` DOM, sends it with the failed locator and test intent to a local Phi-3 model through Ollama, validates the model's replacement locator with Playwright, and then clicks the healed locator.

## Tech Stack

- Playwright
- TypeScript
- Ollama
- Phi-3

## Project Structure

```text
self-healing-locator-playwright/
  src/
    selfHealingLocator.ts        # Ollama/local LLM locator repair helper
  tests/
    automation-exercise-self-healing.spec.ts # Real website demo
    self-healing-locator.spec.ts             # Local HTML fallback demo
  playwright.config.ts
  package.json
  README.md
```

## Setup

Install dependencies:

```bash
npm install
```

Install Playwright browsers:

```bash
npx playwright install
```

Install Ollama:

```text
https://ollama.com/download
```

Pull or run Phi-3:

```bash
ollama run phi3:mini
```

Keep Ollama running, then open another terminal and run the real website demo:

```bash
npm run test:automation-exercise
```

You can also run the local HTML fallback demo:

```bash
npm run test:self-healing
```

The first run can take longer because Ollama may need to load the model into memory. The demo allows up to 2 minutes for the model response and 3 minutes for the full Playwright test.

Use a different local model:

```powershell
$env:LOCAL_LLM_MODEL="phi3:medium"
npm run test:automation-exercise
```

Increase the Ollama request timeout if you are using a larger local model:

```powershell
$env:OLLAMA_REQUEST_TIMEOUT_MS="180000"
npm run test:automation-exercise
```

## How The Healing Works

1. Try the original locator.
2. If it fails, capture a scoped DOM snapshot from the relevant area of the page.
3. Send the failed locator, test intent, and scoped DOM to a local model through Ollama.
4. Parse the model's JSON suggestion.
5. Validate that the healed locator resolves to exactly one visible element before using it.
6. Attach the healing result to the Playwright report.

For larger pages, a test can pass `scopeSelector` so the model only receives DOM from the relevant area, such as `header` or a checkout form.

The model is not allowed to click directly. It only suggests a locator, and Playwright verifies the locator before the test continues.

## Example Report Artifact

The test attaches JSON like this to the Playwright report:

```json
{
  "failedLocator": "#signup-login-link",
  "healedSelector": "a[href=\"/login\"]",
  "strategy": "css",
  "reason": "The link points to the Signup / Login page in the header."
}
```
