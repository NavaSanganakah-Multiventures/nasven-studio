import { PROVIDER_PRESETS } from './providers.js';

// Only the explicitly configured fallback chain is used. The list is finite,
// deduplicated, opt-in, and never implicitly includes a paid model or demo.
export function normalizeFallbackRoutes(value) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > 5) throw new Error('Specify at most five fallback routes.');
  return value.map(item => {
    const provider = typeof item?.provider === 'string' ? item.provider.trim() : '';
    const model = typeof item?.model === 'string' ? item.model.trim() : '';
    if (!Object.hasOwn(PROVIDER_PRESETS, provider) || provider === 'demo' || !model || model.length > 200 || /[\r\n]/.test(model)) {
      throw new Error('Each fallback requires a supported non-demo provider and model ID.');
    }
    return { provider, model };
  });
}

export function createRoutingState(settings) {
  const provider = settings.provider || 'demo';
  const primary = { provider, model: settings.model || PROVIDER_PRESETS[provider]?.defaultModel || '' };
  const routes = [primary];
  const fallback = readFallbackConfig(settings);
  if (fallback.enabled && provider !== 'demo') {
    for (const route of fallback.routes) {
      if (!routes.some(existing => existing.provider === route.provider && existing.model === route.model)) routes.push(route);
    }
  }
  return { routes, index: 0 };
}

const STATUS_REASONS = {
  400: 'Invalid request', 401: 'Authentication failed', 402: 'Billing or quota payment required',
  403: 'Access forbidden', 404: 'Model or endpoint unavailable', 408: 'Request timeout',
  429: 'Rate limit or quota reached', 500: 'Provider server error', 502: 'Bad gateway',
  503: 'Provider unavailable', 504: 'Gateway timeout',
};

export class ProviderHttpError extends Error {
  constructor(label, status, detail = {}) {
    const reason = STATUS_REASONS[status] || 'Provider request failed';
    super(`${label} API HTTP ${status}: ${reason}${detail.code ? ' (' + detail.code + ')' : ''}${detail.hint ? '; ' + detail.hint : ''}${detail.retryAfter ? '; retry after ' + detail.retryAfter : ''}`);
    this.name = 'ProviderHttpError';
    this.status = status;
    this.reason = reason;
    this.code = detail.code || null;
    this.retryAfter = detail.retryAfter || null;
    this.hint = detail.hint || null;
  }
}

// Never surface arbitrary upstream response text: a provider or proxy could
// echo credentials, request data or workspace content. Use bounded error codes.
export async function providerHttpError(label, response) {
  let code = null;
  let hint = null;
  try {
    const body = await response.json();
    const raw = body?.error?.code ?? body?.error?.status ?? body?.error?.type ?? body?.code;
    if (typeof raw === 'number' && Number.isInteger(raw) && raw >= 0 && raw <= 999999) code = String(raw);
    const safeCodes = new Set(['rate_limit_exceeded', 'insufficient_quota', 'model_not_found', 'invalid_api_key',
      'authentication_error', 'permission_denied', 'invalid_request_error', 'server_error', 'overloaded_error',
      'resource_exhausted', 'not_found', 'unavailable', 'deadline_exceeded', 'invalid_argument', 'unauthenticated']);
    if (typeof raw === 'string' && safeCodes.has(raw.toLowerCase())) code = raw;
    if (label === 'Gemini' && response.status === 400) {
      const message = String(body?.error?.message || '').toLowerCase();
      if (/thought.?signature/.test(message)) hint = 'Conversation signature rejected; start a new conversation.';
      else if (/function|tool|schema|unknown name/.test(message)) hint = 'Tool declaration rejected; test the model and tools in Settings.';
      else if (/model/.test(message)) hint = 'Model request rejected; choose an ID from the live Gemini model list.';
      else hint = 'Test the selected model in Settings to isolate the request.';
    }
  } catch {}
  const rawRetry = response.headers.get('retry-after') || '';
  const retryAfter = /^\d{1,8}$/.test(rawRetry) ? rawRetry + 's' : null;
  return new ProviderHttpError(label, response.status, { code, hint, retryAfter });
}

export function readFallbackConfig(settings) {
  try {
    return { enabled: settings.fallbackEnabled === true, routes: normalizeFallbackRoutes(settings.fallbackRoutes), invalid: false };
  } catch {
    // Fail closed to the user's primary model; do not try a partially valid chain.
    return { enabled: false, routes: [], invalid: true };
  }
}

export function canFallback(error, signal) {
  // Auth/access, billing, malformed requests and user cancellation must not
  // silently move to another provider. Only standard availability failures.
  if (signal?.aborted || error?.name === 'AbortError') return false;
  return error instanceof ProviderHttpError && [404, 408, 429, 500, 502, 503, 504].includes(error.status);
}

export async function runWithFallback({ state, signal, attempt, onFallback }) {
  const { routes } = state;
  while (state.index < routes.length) {
    signal?.throwIfAborted();
    const route = routes[state.index];
    try {
      const result = await attempt(route);
      signal?.throwIfAborted();
      return { ...result, route: { ...route, ...result.route } };
    } catch (error) {
      if (!canFallback(error, signal) || state.index + 1 >= routes.length) throw error;
      const next = routes[++state.index];
      onFallback?.({ from: route, to: next, status: error.status, reason: error.reason, code: error.code, retryAfter: error.retryAfter });
    }
  }
  throw new Error('No configured model route available.');
}
