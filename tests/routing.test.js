import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRoutingState, normalizeFallbackRoutes, ProviderHttpError, providerHttpError, readFallbackConfig, runWithFallback } from '../server/routing.js';
import { callLLM, toGeminiSchema } from '../server/llm.js';
import { validateCloudflareBaseUrl } from '../server/providers.js';

const settings = {
  provider: 'openai', model: 'primary',
  fallbackEnabled: true,
  fallbackRoutes: [{ provider: 'groq', model: 'secondary' }, { provider: 'ollama', model: 'local' }],
};

test('fallback is opt-in, deduplicated and bounded; demo never falls back', () => {
  assert.equal(createRoutingState({ ...settings, fallbackEnabled: false }).routes.length, 1);
  assert.equal(createRoutingState({ ...settings, provider: 'demo' }).routes.length, 1);
  assert.equal(createRoutingState({ ...settings, fallbackRoutes: [{ provider: 'openai', model: 'primary' }, ...settings.fallbackRoutes] }).routes.length, 3);
  assert.throws(() => normalizeFallbackRoutes([{ provider: 'demo', model: 'demo' }]));
  assert.throws(() => normalizeFallbackRoutes([{ provider: 'unknown', model: 'x' }]));
  assert.throws(() => normalizeFallbackRoutes(Array(6).fill({ provider: 'groq', model: 'x' })));
});

test('rate limit picks next configured route and stays there across steps', async () => {
  const state = createRoutingState(settings), called = [], events = [];
  const attempt = async route => {
    called.push(route.provider);
    if (route.provider === 'openai') throw new ProviderHttpError('OpenAI', 429);
    return { text: 'ok' };
  };
  const result = await runWithFallback({ state, attempt, onFallback: e => events.push(e) });
  assert.equal(result.route.provider, 'groq');
  assert.equal(events[0].status, 429);
  await runWithFallback({ state, attempt });
  assert.deepEqual(called, ['openai', 'groq', 'groq']);
});

test('unavailable routes exhaust once; auth, billing and malformed requests stop', async () => {
  for (const status of [401, 402, 403, 400, 429, 503]) {
    const called = [];
    await assert.rejects(runWithFallback({ state: createRoutingState(settings), attempt: async route => {
      called.push(route.provider);
      throw new ProviderHttpError(route.provider, status);
    } }));
    assert.equal(called.length, [429, 503].includes(status) ? 3 : 1);
  }
});

test('cancellation prevents the next provider call', async () => {
  const controller = new AbortController();
  let count = 0;
  await assert.rejects(runWithFallback({state: createRoutingState(settings), signal: controller.signal,
    attempt: async () => { count++; controller.abort(); throw new ProviderHttpError('provider', 429); }}));
  assert.equal(count, 1);
});

test('Cloudflare uses the authenticated compatibility endpoint and reports actual model', async () => {
  const originalFetch = globalThis.fetch;
  const base = 'https://gateway.ai.cloudflare.com/v1/account/gateway/compat';
  assert.throws(() => validateCloudflareBaseUrl('https://other.example/v1/account/gateway/compat'));
  assert.equal(validateCloudflareBaseUrl(base + '/'), base);
  try {
    globalThis.fetch = async (url, options) => {
      assert.equal(url, base + '/chat/completions');
      assert.equal(options.headers['cf-aig-authorization'], 'Bearer fixture');
      assert.equal(options.headers.Authorization, undefined);
      assert.equal(options.redirect, 'error');
      assert.equal(JSON.parse(options.body).model, 'dynamic/test');
      return new Response(JSON.stringify({ choices: [{ message: { content: 'done' } }] }), {
        headers: { 'cf-aig-model': 'served-model', 'cf-aig-provider': 'provider-name' },
      });
    };
    const result = await callLLM({ settings: {provider: 'cloudflare', model: 'dynamic/test',
      providerBaseUrls: {cloudflare: base}, apiKeys: {cloudflare: 'fixture'} }, systemPrompt: 'test', messages: [], tools: [] });
    assert.equal(result.text, 'done');
    assert.equal(result.route.actualModel, 'served-model');
    assert.equal(result.route.actualProvider, 'provider-name');
  } finally { globalThis.fetch = originalFetch; }
});

test('invalid stored route configuration disables fallback instead of blocking primary or an unrelated save', () => {
  const invalid = { ...settings, fallbackRoutes: [{ provider: 'unknown', model: 'x' }] };
  assert.deepEqual(readFallbackConfig(invalid), { enabled: false, routes: [], invalid: true });
  assert.deepEqual(createRoutingState(invalid).routes, [{ provider: 'openai', model: 'primary' }]);
});

test('provider errors retain safe code and retry-after, not arbitrary upstream text', async () => {
  const error = await providerHttpError('Fixture', new Response(JSON.stringify({ error: { code: 'rate_limit_exceeded', message: 'private fixture' } }), {
    status: 429, headers: { 'Retry-After': '30' },
  }));
  assert.equal(error.reason, 'Rate limit or quota reached');
  assert.equal(error.code, 'rate_limit_exceeded');
  assert.equal(error.retryAfter, '30s');
  assert.doesNotMatch(error.message, /private fixture/);
  assert.match(error.message, /429.*rate_limit_exceeded/);
});

test('Gemini tool schemas drop unsupported JSON Schema fields', async () => {
  assert.deepEqual(toGeminiSchema({ type: 'object', additionalProperties: false,
    properties: { query: { type: 'string', minLength: 1 }, options: { type: 'array', items: { type: 'integer', minimum: 1 } } },
    required: ['query'] }), {
    type: 'object', properties: { query: { type: 'string' }, options: { type: 'array', items: { type: 'integer' } } },
    required: ['query'],
  });
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = async (_url, options) => {
      const declaration = JSON.parse(options.body).tools[0].functionDeclarations[0];
      assert.equal(declaration.parameters.properties.query.minLength, undefined);
      assert.equal(declaration.parameters.additionalProperties, undefined);
      return new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: 'OK' }] } }] }));
    };
    const result = await callLLM({ settings: { provider: 'gemini', model: 'test-model', apiKeys: { gemini: 'fixture' } },
      systemPrompt: 'test', messages: [{ role: 'user', content: 'OK?' }],
      tools: [{ name: 'plugin_impact_scan', description: 'test', parameters: { type: 'object',
        properties: { query: { type: 'string', minLength: 1 } }, additionalProperties: false } }] });
    assert.equal(result.text, 'OK');
  } finally { globalThis.fetch = originalFetch; }
});

test('Gemini 400 hints are categorized without revealing upstream text', async () => {
  const error = await providerHttpError('Gemini', new Response(JSON.stringify({ error: {
    code: 'INVALID_ARGUMENT', message: 'Unknown name "minLength" in functionDeclarations; private fixture',
  } }), { status: 400 }));
  assert.match(error.message, /Tool declaration rejected/);
  assert.doesNotMatch(error.message, /minLength|private fixture/);
});
