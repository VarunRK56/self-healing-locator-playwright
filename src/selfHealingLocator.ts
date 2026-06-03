import { type Locator, type Page } from '@playwright/test';

type LocatorStrategy =
  | 'css'
  | 'xpath'
  | 'role'
  | 'text'
  | 'label'
  | 'placeholder'
  | 'testId'
  | 'altText'
  | 'title';

export type HealRequest = {
  failedLocator: string;
  intent: string;
  scopeSelector?: string;
  timeoutMs?: number;
};

export type HealResult = {
  locator: Locator;
  healedSelector: string;
  strategy: LocatorStrategy;
  reason: string;
};

type Candidate = {
  index: number;
  tag: string;
  text: string;
  selector: string;
  role: string | null;
  ariaLabel: string | null;
  href: string | null;
  type: string | null;
};

type ModelSuggestion = {
  strategy?: LocatorStrategy;
  locator?: string;
  name?: string;
  exact?: boolean;
  reason?: string;
};

export class SelfHealingLocator {
  private readonly ollamaUrl: string;
  private readonly model: string;
  private readonly requestTimeoutMs: number;

  constructor({
    ollamaUrl = process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434',
    model = process.env.LOCAL_LLM_MODEL ?? process.env.PHI3_MODEL ?? 'phi3:mini',
    requestTimeoutMs = Number(process.env.OLLAMA_REQUEST_TIMEOUT_MS ?? 240_000),
  } = {}) {
    this.ollamaUrl = ollamaUrl;
    this.model = model;
    this.requestTimeoutMs = requestTimeoutMs;
  }

  async heal(page: Page, request: HealRequest): Promise<HealResult> {
    const timeoutMs = request.timeoutMs ?? 2_000;
    const original = page.locator(request.failedLocator).first();

    if (await isLocatorUsable(original, timeoutMs)) {
      return {
        locator: original,
        healedSelector: request.failedLocator,
        strategy: 'css',
        reason: 'Original locator still works.',
      };
    }

    const domSnapshot = await collectDomSnapshot(page, request.scopeSelector);
    const suggestion = await this.askLocalModelForLocator(request, domSnapshot);
    const healed = await this.trySuggestion(page, suggestion, timeoutMs);

    if (healed) {
      return {
        locator: healed,
        healedSelector: suggestion.locator ?? '',
        strategy: suggestion.strategy ?? 'css',
        reason: suggestion.reason ?? 'The local model selected the closest matching element.',
      };
    }

    const candidates = await collectInteractiveCandidates(page, request.scopeSelector);
    const fallback = await this.findBestCandidate(page, candidates, request.intent, timeoutMs);
    if (fallback) {
      return fallback;
    }

    throw new Error(`Self-healing failed for locator "${request.failedLocator}".`);
  }

  private async askLocalModelForLocator(request: HealRequest, domSnapshot: string): Promise<ModelSuggestion> {
    const prompt = [
      'You are an expert QA automation engineer repairing a failed Playwright locator after a UI change.',
      'Use the failed locator, the user intent, and the relevant current DOM to return one valid replacement locator.',
      '',
      'Return only valid JSON. Do not include markdown, explanation, or code fences.',
      '',
      'JSON schema:',
      '{',
      '  "strategy": "css | xpath | role | text | label | placeholder | testId | altText | title",',
      '  "locator": "locator value",',
      '  "name": "optional accessible name, only for role strategy",',
      '  "exact": true,',
      '  "reason": "short reason"',
      '}',
      '',
      `Failed locator: ${request.failedLocator}`,
      `Element intent: ${request.intent}`,
      `DOM scope: ${request.scopeSelector ?? 'body'}`,
      '',
      'Current relevant DOM:',
      domSnapshot,
      '',
      'Locator rules:',
      '- Prefer stable user-facing Playwright locators when possible: role with name, label, placeholder, text.',
      '- Prefer testId when a stable data-testid or data-test attribute exists.',
      '- Prefer simple CSS for stable id, name, href, aria-label, or unique attributes.',
      '- Use XPath only when no reliable Playwright or CSS locator exists.',
      '- Avoid brittle selectors based on long class chains, layout position, generated ids, nth-child, or styling-only classes.',
      '- The locator must identify exactly the element described by the intent.',
      '',
      'Examples:',
      '{"strategy":"role","locator":"link","name":"Signup / Login","exact":true,"reason":"Header link has accessible name Signup / Login."}',
      '{"strategy":"css","locator":"a[href=\\"/login\\"]","exact":true,"reason":"The href points to the login page."}',
      '{"strategy":"xpath","locator":"//a[contains(normalize-space(.), \\"Signup / Login\\")]","exact":true,"reason":"The link text matches the intent."}',
    ].join('\n');

    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.requestTimeoutMs);

    let response: Response;
    try {
      response = await fetch(`${this.ollamaUrl}/api/chat`, {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        signal: controller.signal,
        body: JSON.stringify({
          model: this.model,
          stream: false,
          format: 'json',
          messages: [{ role: 'user', content: prompt }],
          options: {
            temperature: 0,
            num_ctx: 2048,
            num_predict: 160,
          },
        }),
      });
    } finally {
      clearTimeout(timeout);
    }

    if (!response.ok) {
      throw new Error(`Ollama returned ${response.status}: ${await response.text()}`);
    }

    const payload = await response.json() as { message?: { content?: string } };
    return parseModelJson(payload.message?.content ?? '');
  }

  private async trySuggestion(
    page: Page,
    suggestion: ModelSuggestion,
    timeoutMs: number,
  ): Promise<Locator | null> {
    if (!suggestion.strategy || !suggestion.locator) {
      return null;
    }

    const locator = createLocator(page, {
      ...suggestion,
      strategy: suggestion.strategy,
      locator: suggestion.locator,
    });
    return await isLocatorUsable(locator, timeoutMs) ? locator : null;
  }

  private async findBestCandidate(
    page: Page,
    candidates: Candidate[],
    intent: string,
    timeoutMs: number,
  ): Promise<HealResult | null> {
    const intentWords = new Set(intent.toLowerCase().split(/\W+/).filter(Boolean));

    const ranked = candidates
      .map((candidate) => ({
        candidate,
        score: candidate.text
          .toLowerCase()
          .split(/\W+/)
          .filter((word) => intentWords.has(word)).length,
      }))
      .sort((a, b) => b.score - a.score);

    for (const { candidate, score } of ranked) {
      if (score === 0) {
        break;
      }

      const locator = page.locator(candidate.selector).first();
      if (await isLocatorUsable(locator, timeoutMs)) {
        return {
          locator,
          healedSelector: candidate.selector,
          strategy: 'css',
          reason: 'Fallback chose the visible candidate with the closest text match.',
        };
      }
    }

    return null;
  }
}

export async function isOllamaAvailable(
  ollamaUrl = process.env.OLLAMA_URL ?? 'http://127.0.0.1:11434',
): Promise<boolean> {
  try {
    const response = await fetch(`${ollamaUrl}/api/tags`);
    return response.ok;
  } catch {
    return false;
  }
}

async function collectInteractiveCandidates(page: Page, scopeSelector?: string): Promise<Candidate[]> {
  const root = scopeSelector ? page.locator(scopeSelector) : page.locator('body');
  const elements = root.locator('button, a, input, select, textarea, [role="button"], [data-testid], [aria-label]');
  const count = await elements.count();
  const candidates: Candidate[] = [];

  for (let index = 0; index < Math.min(count, 60); index += 1) {
    const element = elements.nth(index);
    if (!(await element.isVisible().catch(() => false))) {
      continue;
    }

    const tag = (await element.evaluate((node) => node.tagName.toLowerCase())).trim();
    const text = normalize(await element.textContent() ?? await element.getAttribute('value') ?? '');
    const role = await element.getAttribute('role');
    const ariaLabel = await element.getAttribute('aria-label');
    const href = await element.getAttribute('href');
    const type = await element.getAttribute('type');
    const selector = await buildStableSelector(element, tag);

    candidates.push({
      index: candidates.length,
      tag,
      text,
      selector,
      role,
      ariaLabel,
      href,
      type,
    });
  }

  return candidates;
}

async function collectDomSnapshot(page: Page, scopeSelector?: string): Promise<string> {
  const root = scopeSelector ? page.locator(scopeSelector).first() : page.locator('body').first();
  const html = await root.evaluate((node) => node.outerHTML);

  return compactHtml(html).slice(0, 16_000);
}

async function buildStableSelector(element: Locator, tag: string): Promise<string> {
  const testId = await element.getAttribute('data-testid');
  if (testId) {
    return `[data-testid="${escapeAttribute(testId)}"]`;
  }

  const id = await element.getAttribute('id');
  if (id) {
    return `#${cssEscape(id)}`;
  }

  const name = await element.getAttribute('name');
  if (name) {
    return `${tag}[name="${escapeAttribute(name)}"]`;
  }

  const ariaLabel = await element.getAttribute('aria-label');
  if (ariaLabel) {
    return `${tag}[aria-label="${escapeAttribute(ariaLabel)}"]`;
  }

  const href = await element.getAttribute('href');
  if (href) {
    return `${tag}[href="${escapeAttribute(href)}"]`;
  }

  return tag;
}

function createLocator(page: Page, suggestion: Required<Pick<ModelSuggestion, 'strategy' | 'locator'>> & ModelSuggestion): Locator {
  const { strategy, locator } = suggestion;

  if (strategy === 'css' || strategy === 'xpath') {
    return page.locator(locator);
  }

  if (strategy === 'text') {
    return page.getByText(locator, { exact: suggestion.exact ?? true });
  }

  if (strategy === 'role') {
    const role = locator as Parameters<Page['getByRole']>[0];
    return suggestion.name
      ? page.getByRole(role, { name: suggestion.name, exact: suggestion.exact ?? true })
      : page.getByRole(role);
  }

  if (strategy === 'label') {
    return page.getByLabel(locator, { exact: suggestion.exact ?? true });
  }

  if (strategy === 'placeholder') {
    return page.getByPlaceholder(locator, { exact: suggestion.exact ?? true });
  }

  if (strategy === 'testId') {
    return page.getByTestId(locator);
  }

  if (strategy === 'altText') {
    return page.getByAltText(locator, { exact: suggestion.exact ?? true });
  }

  if (strategy === 'title') {
    return page.getByTitle(locator, { exact: suggestion.exact ?? true });
  }

  return page.locator(locator);
}

async function isLocatorUsable(locator: Locator, timeoutMs: number): Promise<boolean> {
  try {
    if (await locator.count() !== 1) {
      return false;
    }

    await locator.first().waitFor({ state: 'visible', timeout: timeoutMs });
    return true;
  } catch {
    return false;
  }
}

function parseModelJson(content: string): ModelSuggestion {
  const jsonMatch = content.match(/\{[\s\S]*\}/);
  if (!jsonMatch) {
    return {};
  }

  try {
    return JSON.parse(jsonMatch[0]) as ModelSuggestion;
  } catch {
    return {};
  }
}

function normalize(value: string): string {
  return value.replace(/\s+/g, ' ').trim();
}

function compactHtml(value: string): string {
  return value
    .replace(/<script[\s\S]*?<\/script>/gi, '')
    .replace(/<style[\s\S]*?<\/style>/gi, '')
    .replace(/\s(on\w+|style)="[^"]*"/gi, '')
    .replace(/\s+/g, ' ')
    .replace(/>\s+</g, '><')
    .trim();
}

function escapeAttribute(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
}

function cssEscape(value: string): string {
  return value.replace(/[^a-zA-Z0-9_-]/g, (character) => `\\${character}`);
}
