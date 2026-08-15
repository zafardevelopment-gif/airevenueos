import { describe, it, expect } from 'vitest';
import {
  parseAssets,
  lintTemplate,
  generateOnboardingAssets,
  type GenerationInput,
  type GenerationLlm,
} from './generation';

const validAssets = {
  faqs: [{ question: 'What does it cost?', answer: 'The Pro plan is Rs. 5000 a month.' }],
  objections: [
    { objection: 'Too expensive', response: 'I understand. Let me explain what is included.' },
  ],
  greeting: 'Hi, this is Emma from Acme Realty. Is now a good time to talk?',
  systemPrompt:
    'You are Emma, a sales representative for Acme Realty. Answer only from verified knowledge. '.repeat(
      3,
    ),
};

describe('parseAssets', () => {
  it('accepts a well-formed response', () => {
    const result = parseAssets(JSON.stringify(validAssets));
    expect(result.ok).toBe(true);
  });

  it('strips markdown code fences', () => {
    // Models add these despite explicit instructions not to.
    const result = parseAssets('```json\n' + JSON.stringify(validAssets) + '\n```');
    expect(result.ok).toBe(true);
  });

  it('strips an unterminated fence from a truncated response', () => {
    const result = parseAssets('```json\n' + JSON.stringify(validAssets));
    expect(result.ok).toBe(true);
  });

  it('rejects malformed JSON with a usable message', () => {
    const result = parseAssets('{ "faqs": [ ');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('PROVIDER_ERROR');
      expect(result.error.message).not.toContain('JSON');
    }
  });

  it('rejects a response missing required keys', () => {
    const result = parseAssets(JSON.stringify({ faqs: validAssets.faqs }));
    expect(result.ok).toBe(false);
  });

  it('rejects an empty FAQ list', () => {
    const result = parseAssets(JSON.stringify({ ...validAssets, faqs: [] }));
    expect(result.ok).toBe(false);
  });

  it('rejects a system prompt too short to be useful', () => {
    const result = parseAssets(JSON.stringify({ ...validAssets, systemPrompt: 'Be nice.' }));
    expect(result.ok).toBe(false);
  });
});

describe('generateOnboardingAssets', () => {
  const input: GenerationInput = {
    companyName: 'Acme Realty',
    industry: 'real_estate',
    languages: ['en'],
    country: 'IN',
    currency: 'INR',
    knowledgeExcerpt: 'Acme Realty sells apartments in Mumbai. '.repeat(10),
    products: [{ name: '3BHK Powai', pricing: 'Rs. 2.5 crore' }],
  };

  const stubLlm = (content: string): GenerationLlm => ({
    complete: () => Promise.resolve({ content }),
  });

  it('refuses to generate without enough source material', async () => {
    // Generating from nothing produces confident generic content — worse than
    // no content, because it looks finished.
    const result = await generateOnboardingAssets(
      { ...input, knowledgeExcerpt: 'Hi' },
      stubLlm(JSON.stringify(validAssets)),
    );

    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.code).toBe('VALIDATION');
      expect(result.error.message).toContain('website');
    }
  });

  it('returns validated assets on success', async () => {
    const result = await generateOnboardingAssets(input, stubLlm(JSON.stringify(validAssets)));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value.faqs).toHaveLength(1);
  });

  it('surfaces a provider failure without leaking internals', async () => {
    const failing: GenerationLlm = {
      complete: () => Promise.reject(new Error('ECONNRESET at api.openai.com:443')),
    };

    const result = await generateOnboardingAssets(input, failing);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.error.message).not.toContain('openai');
      expect(result.error.message).not.toContain('ECONNRESET');
    }
  });
});

describe('lintTemplate', () => {
  const valid = {
    name: 'welcome_v1',
    body: 'Hi {{1}}, thanks for your interest in {{2}}. Reply here with any questions.',
    category: 'utility',
  };

  it('passes a well-formed template', () => {
    expect(lintTemplate(valid).filter((i) => i.severity === 'error')).toHaveLength(0);
  });

  it('rejects an invalid name', () => {
    const issues = lintTemplate({ ...valid, name: 'Welcome V1' });
    expect(issues.some((i) => i.severity === 'error' && i.message.includes('lowercase'))).toBe(
      true,
    );
  });

  it('rejects a bare link — Meta’s most common rejection', () => {
    const issues = lintTemplate({ ...valid, body: 'https://acme.com/offer' });
    expect(issues.some((i) => i.severity === 'error' && i.message.includes('link'))).toBe(true);
  });

  it('rejects a bare phone number', () => {
    const issues = lintTemplate({ ...valid, body: '+91 98765 43210' });
    expect(issues.some((i) => i.severity === 'error')).toBe(true);
  });

  it('rejects content that is only variables', () => {
    const issues = lintTemplate({ ...valid, body: '{{1}} {{2}}' });
    expect(issues.some((i) => i.severity === 'error')).toBe(true);
  });

  it('rejects non-sequential variables', () => {
    const issues = lintTemplate({
      ...valid,
      body: 'Hello {{1}}, your order {{3}} is ready for collection.',
    });
    expect(issues.some((i) => i.message.includes('no gaps'))).toBe(true);
  });

  it('rejects a template over the character limit', () => {
    const issues = lintTemplate({ ...valid, body: 'a'.repeat(1100) });
    expect(issues.some((i) => i.message.includes('1024'))).toBe(true);
  });

  it('warns when a template opens with a variable', () => {
    const issues = lintTemplate({
      ...valid,
      body: '{{1}} your appointment is confirmed for tomorrow.',
    });
    expect(issues.some((i) => i.severity === 'warning')).toBe(true);
  });

  it('warns that marketing templates are slower to approve', () => {
    const issues = lintTemplate({ ...valid, category: 'marketing' });
    expect(issues.some((i) => i.message.includes('opt-in'))).toBe(true);
  });
});
