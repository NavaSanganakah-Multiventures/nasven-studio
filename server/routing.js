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
  if (settings.fallbackEnabled === true && provider !== 'demo') {
    for (const route of normalizeFallbackRoutes(settings.fallbackRoutes)) {
      if (!routes.some(existing => existing.provider === route.provider && existing.model === route.model)) routes.push(route);
    }
  }
  return { routes, index: 0 };
}

export class ProviderHttpError extends Error {
  constructor(label, status) {
    super(`${label} API HTTP ${status}`);
    this.name = 'ProviderHttpError';
    this.status = status;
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
      onFallback?.({ from: route, to: next, status: error.status });
    }
  }
  throw new Error('No configured model route available.');
}
