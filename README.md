# Self-Healing Locator Playwright Demo

Portfolio-ready Playwright project that demonstrates AI-assisted locator repair using a local Phi-3 model through Ollama.

## What This Shows

The demo test starts with a stale locator:

```ts
const staleLocator = '#checkout-button';
```

The current UI no longer has that id. The helper captures visible interactive DOM candidates, asks a local model to choose a better locator, validates the model answer with Playwright, and clicks the healed locator.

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
    self-healing-locator.spec.ts # Showcase test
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

Keep Ollama running, then open another terminal and run:

```bash
npm run test:self-healing
```

Run the real website demo against Automation Exercise:

```bash
npm run test:automation-exercise
```

The first run can take longer because Ollama may need to load the model into memory. The demo allows up to 2 minutes for the model response and 3 minutes for the full Playwright test.

Use a different local model:

```powershell
$env:LOCAL_LLM_MODEL="phi3:medium"
npm run test:self-healing
```

Increase the Ollama request timeout if you are using a larger local model:

```powershell
$env:OLLAMA_REQUEST_TIMEOUT_MS="180000"
npm run test:self-healing
```

## How The Healing Works

1. Try the original locator.
2. If it fails, collect visible interactive elements from the DOM.
3. Send the failed locator, test intent, and candidate list to a local model through Ollama.
4. Parse the model's JSON suggestion.
5. Validate the healed locator with Playwright before using it.
6. Attach the healing result to the Playwright report.

For larger pages, a test can pass `scopeSelector` so the model only receives candidates from the relevant area, such as `header` or a checkout form.

The model is not allowed to click directly. It only suggests a locator, and Playwright verifies the locator before the test continues.

## Example Report Artifact

The test attaches JSON like this to the Playwright report:

```json
{
  "failedLocator": "#checkout-button",
  "healedSelector": "[data-testid=\"place-order\"]",
  "strategy": "css",
  "reason": "The data-testid points to the visible Place order button."
}
```

## LinkedIn Summary

Built a self-healing Playwright automation proof of concept using a local Phi-3 model through Ollama. When a stale CSS locator fails, the framework captures DOM candidates, asks the local model for the best replacement, validates the result in Playwright, and continues the test. This keeps the AI decision auditable and avoids blindly trusting generated selectors.
