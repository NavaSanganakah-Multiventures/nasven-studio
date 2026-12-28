/**
 * Centralized LLM Provider Presets for Nasven Studio.
 * All OpenAI-compatible providers share the clean native-fetch OpenAI adapter.
 */
export const PROVIDER_PRESETS = {
  demo: {
    id: 'demo',
    label: 'Local Demo Mode',
    protocol: 'demo',
    requiresKey: false,
    defaultBaseUrl: '',
    defaultModel: 'demo-smart-agent',
    suggestedModels: ['demo-smart-agent'],
    docsUrl: '',
    note: 'Built-in offline demo agent (no API key required).',
  },
  gemini: {
    id: 'gemini',
    label: 'Google Gemini API',
    protocol: 'gemini',
    requiresKey: true,
    keySlot: 'gemini',
    envVar: 'GEMINI_API_KEY',
    defaultBaseUrl: 'https://generativelanguage.googleapis.com/v1beta',
    defaultModel: 'gemini-2.5-flash',
    suggestedModels: ['gemini-2.5-flash', 'gemini-2.5-pro', 'gemini-2.0-flash'],
    docsUrl: 'https://aistudio.google.com/apikey',
    note: 'Direct Google Gemini API with native function calling.',
  },
  kilo: {
    id: 'kilo',
    label: 'Kilo AI Gateway',
    protocol: 'openai',
    requiresKey: true,
    keySlot: 'kilo',
    envVar: 'KILO_API_KEY',
    defaultBaseUrl: 'https://ai-gateway.kilo.ai/api/v1',
    defaultModel: 'anthropic/claude-sonnet-4.5',
    suggestedModels: [
      'kilo-auto/free',
      'anthropic/claude-sonnet-4.5',
      'google/gemini-2.5-pro',
      'openai/gpt-4o-mini',
    ],
    docsUrl: 'https://kilo.ai/docs/gateway/quickstart',
    note: 'Kilo AI Gateway (OpenAI-compatible, 500+ models including free tier).',
  },
  cloudflare: {
    id: 'cloudflare',
    label: 'Cloudflare AI Gateway',
    protocol: 'openai',
    requiresKey: true,
    keySlot: 'cloudflare',
    envVar: 'CF_AIG_TOKEN',
    defaultBaseUrl: '',
    defaultModel: '',
    suggestedModels: [],
    docsUrl: 'https://developers.cloudflare.com/ai-gateway/features/routing/dynamic-routing/usage/',
    note: 'Authenticated gateway with BYOK. Enter its /compat URL and a configured dynamic/route model. Configure budget limits in Cloudflare.',
  },
  opencode: {
    id: 'opencode',
    label: 'OpenCode (Custom API / Server)',
    protocol: 'openai',
    requiresKey: false,
    keySlot: 'opencode',
    envVar: 'OPENCODE_API_KEY',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'anthropic/claude-sonnet-4.5',
    suggestedModels: ['anthropic/claude-sonnet-4.5', 'google/gemini-2.5-flash', 'deepseek/deepseek-chat'],
    docsUrl: 'https://opencode.ai/docs/providers/',
    note: 'Connect an OpenCode-compatible API endpoint, or use OpenCode CLI directly in the Agents tab.',
  },
  openrouter: {
    id: 'openrouter',
    label: 'OpenRouter',
    protocol: 'openai',
    requiresKey: true,
    keySlot: 'openrouter',
    envVar: 'OPENROUTER_API_KEY',
    defaultBaseUrl: 'https://openrouter.ai/api/v1',
    defaultModel: 'google/gemini-2.5-flash',
    suggestedModels: [
      'google/gemini-2.5-flash',
      'anthropic/claude-sonnet-4.5',
      'openai/gpt-4o-mini',
      'deepseek/deepseek-r1',
    ],
    docsUrl: 'https://openrouter.ai/keys',
    note: 'Unified gateway for hundreds of cloud and free models.',
  },
  groq: {
    id: 'groq',
    label: 'Groq (Ultra-Fast)',
    protocol: 'openai',
    requiresKey: true,
    keySlot: 'groq',
    envVar: 'GROQ_API_KEY',
    defaultBaseUrl: 'https://api.groq.com/openai/v1',
    defaultModel: 'llama-3.3-70b-versatile',
    suggestedModels: ['llama-3.3-70b-versatile', 'qwen/qwen3-32b', 'openai/gpt-oss-120b'],
    docsUrl: 'https://console.groq.com/keys',
    note: 'Ultra-fast OpenAI-compatible inference.',
  },
  openai: {
    id: 'openai',
    label: 'OpenAI API',
    protocol: 'openai',
    requiresKey: true,
    keySlot: 'openai',
    envVar: 'OPENAI_API_KEY',
    defaultBaseUrl: 'https://api.openai.com/v1',
    defaultModel: 'gpt-4o-mini',
    suggestedModels: ['gpt-4o-mini', 'gpt-4o', 'o4-mini'],
    docsUrl: 'https://platform.openai.com/api-keys',
    note: 'Official OpenAI Chat Completions API.',
  },
  anthropic: {
    id: 'anthropic',
    label: 'Anthropic Claude API',
    protocol: 'anthropic',
    requiresKey: true,
    keySlot: 'anthropic',
    envVar: 'ANTHROPIC_API_KEY',
    defaultBaseUrl: 'https://api.anthropic.com',
    defaultModel: 'claude-3-7-sonnet-latest',
    suggestedModels: ['claude-3-7-sonnet-latest', 'claude-3-5-sonnet-latest'],
    docsUrl: 'https://console.anthropic.com/',
    note: 'Official Anthropic Messages API.',
  },
  ollama: {
    id: 'ollama',
    label: 'Ollama (Local Free Models)',
    protocol: 'ollama',
    requiresKey: false,
    defaultBaseUrl: 'http://localhost:11434',
    defaultModel: 'qwen2.5-coder',
    suggestedModels: ['qwen2.5-coder', 'llama3.1', 'deepseek-r1'],
    docsUrl: 'https://ollama.com/',
    note: 'Offline local models running on your PC via Ollama.',
  },
  lmstudio: {
    id: 'lmstudio',
    label: 'LM Studio (Local Server)',
    protocol: 'openai',
    requiresKey: false,
    keySlot: 'custom',
    defaultBaseUrl: 'http://localhost:1234/v1',
    defaultModel: 'local-model',
    suggestedModels: ['local-model'],
    docsUrl: 'https://lmstudio.ai/',
    note: 'Local OpenAI-compatible inference server.',
  },
  custom: {
    id: 'custom',
    label: 'Custom OpenAI-Compatible',
    protocol: 'openai',
    requiresKey: false,
    keySlot: 'custom',
    defaultBaseUrl: '',
    defaultModel: 'custom-model',
    suggestedModels: ['custom-model'],
    docsUrl: '',
    note: 'Any OpenAI-compatible endpoint (vLLM, Together, DeepSeek, proxy, etc.).',
  },
};

export function getProviderPreset(providerId) {
  return PROVIDER_PRESETS[providerId] || PROVIDER_PRESETS.demo;
}

function normalizeBaseUrl(input) {
  const value = String(input || '').trim();
  let end = value.length;
  while (end > 0 && value[end - 1] === '/') end--;
  return value.slice(0, end);
}

export function resolveProviderBaseUrl(settings, providerId = settings.provider) {
  const preset = getProviderPreset(providerId);
  const override = settings.providerBaseUrls?.[providerId];
  if (override && String(override).trim()) {
    return normalizeBaseUrl(override);
  }
  if (providerId === 'ollama' && settings.ollamaUrl) {
    return normalizeBaseUrl(settings.ollamaUrl);
  }
  if (providerId === 'custom' && settings.baseUrl) {
    return normalizeBaseUrl(settings.baseUrl);
  }
  return preset.defaultBaseUrl;
}

export function resolveProviderApiKey(settings, providerId = settings.provider) {
  const preset = getProviderPreset(providerId);
  if (!preset.keySlot) return '';
  const stored = settings.apiKeys?.[preset.keySlot];
  if (stored && String(stored).trim()) return String(stored).trim();
  if (preset.envVar && process.env[preset.envVar]) return process.env[preset.envVar];
  return '';
}

export function validateCloudflareBaseUrl(baseUrl) {
  const value = normalizeBaseUrl(baseUrl);
  if (!/^https:\/\/gateway\.ai\.cloudflare\.com\/v1\/[a-zA-Z0-9_-]+\/[a-zA-Z0-9_-]+\/compat$/.test(value)) {
    throw new Error('Cloudflare Gateway URL must be https://gateway.ai.cloudflare.com/v1/<account>/<gateway>/compat');
  }
  return value;
}

export function listProviderPresets() {
  return Object.values(PROVIDER_PRESETS);
}

/**
 * Fetch live models list from a configured provider (Gemini, Ollama, or OpenAI-compatible).
 */
export async function fetchProviderModels(settings, providerId = settings.provider) {
  const preset = getProviderPreset(providerId);
  if (preset.protocol === 'demo') {
    return { models: preset.suggestedModels, live: false };
  }
  if (preset.protocol === 'anthropic') {
    return { models: preset.suggestedModels, live: false };
  }

  const baseUrl = resolveProviderBaseUrl(settings, providerId);
  const apiKey = resolveProviderApiKey(settings, providerId);

  if (preset.protocol === 'gemini') {
    if (!apiKey) return { models: preset.suggestedModels, live: false, note: 'Add API key to fetch live models.' };
    const res = await fetch(
      `${baseUrl}/models?key=${encodeURIComponent(apiKey)}`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) throw new Error(`Gemini models HTTP ${res.status}`);
    const data = await res.json();
    const models = (data.models || [])
      .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes('generateContent'))
      .map((m) => String(m.name || '').replace(/^models\//, ''))
      .filter(Boolean)
      .slice(0, 60);
    return { models: models.length ? models : preset.suggestedModels, live: true };
  }

  if (preset.protocol === 'ollama') {
    const res = await fetch(`${baseUrl}/api/tags`, { signal: AbortSignal.timeout(5000) });
    if (!res.ok) throw new Error(`Ollama HTTP ${res.status}`);
    const data = await res.json();
    const models = (data.models || []).map((m) => m.name).filter(Boolean);
    return { models: models.length ? models : preset.suggestedModels, live: true };
  }

  if (providerId === 'cloudflare') {
    return { models: [], live: false, note: 'Enter a configured Cloudflare model or dynamic route ID; route discovery is not supported here.' };
  }

  // OpenAI-compatible /models endpoint
  if (!baseUrl) return { models: preset.suggestedModels, live: false, note: 'Set Base URL first.' };
  const headers = { Accept: 'application/json' };
  if (apiKey) headers.Authorization = `Bearer ${apiKey}`;
  const res = await fetch(`${baseUrl}/models`, {
    headers,
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`${preset.label} /models HTTP ${res.status}`);
  const data = await res.json();
  const list = Array.isArray(data?.data) ? data.data : Array.isArray(data?.models) ? data.models : [];
  const models = list.map((m) => (typeof m === 'string' ? m : m.id || m.name)).filter(Boolean).slice(0, 120);
  return { models: models.length ? models : preset.suggestedModels, live: true };
}

export async function testProviderConnection(settings, providerId = settings.provider) {
  const preset = getProviderPreset(providerId);
  const start = Date.now();
  if (preset.protocol === 'demo') {
    return { ok: true, provider: providerId, latencyMs: 1, models: preset.suggestedModels, message: 'Demo agent ready.' };
  }
  if (providerId === 'cloudflare') {
    try {
      validateCloudflareBaseUrl(resolveProviderBaseUrl(settings, providerId));
      if (!resolveProviderApiKey(settings, providerId)) throw new Error('Cloudflare Gateway token missing.');
      if (!String(settings.model || '').trim()) throw new Error('Cloudflare model or dynamic route ID missing.');
      return { ok: true, provider: providerId, live: false, latencyMs: Date.now() - start, models: [],
        message: 'Configuration validated locally. Send a chat to verify actual Gateway connectivity.' };
    } catch (err) {
      return { ok: false, provider: providerId, message: err.message };
    }
  }
  if (preset.protocol === 'anthropic') {
    const apiKey = resolveProviderApiKey(settings, providerId);
    if (!apiKey) return { ok: false, provider: providerId, message: 'Anthropic API key missing.' };
    const res = await fetch('https://api.anthropic.com/v1/messages', {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey,
        'anthropic-version': '2023-06-01',
      },
      body: JSON.stringify({
        model: settings.model || preset.defaultModel,
        max_tokens: 1,
        messages: [{ role: 'user', content: 'hi' }],
      }),
      signal: AbortSignal.timeout(8000),
    });
    if (!res.ok) {
      return { ok: false, provider: providerId, message: `Anthropic HTTP ${res.status}: ${(await res.text()).slice(0, 200)}` };
    }
    return { ok: true, provider: providerId, latencyMs: Date.now() - start, models: preset.suggestedModels, message: 'Connected to Anthropic API.' };
  }

  try {
    const res = await fetchProviderModels(settings, providerId);
    return {
      ok: true,
      provider: providerId,
      latencyMs: Date.now() - start,
      models: res.models,
      message: res.live ? `Connected (${res.models.length} models found).` : res.note || 'Ready.',
    };
  } catch (err) {
    return { ok: false, provider: providerId, latencyMs: Date.now() - start, message: err.message };
  }
}
