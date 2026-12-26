import type {
  ChatMessage,
  HttpProxyRequest,
  LlmTransport,
  ModelConfig,
  StreamHandlers,
} from './types.js';
import {
  CHILDREN_JSON_DELIMITER,
  THINKING_DELIMITER,
  TREE_JSON_DELIMITER,
} from './parser.js';

function normalizeBaseUrl(url: string): string {
  return url.trim().replace(/\/+$/, '');
}

export function createBrowserFetchTransport(): LlmTransport {
  return {
    async requestJson(req: HttpProxyRequest, signal?: AbortSignal) {
      const res = await fetch(req.url, {
        method: req.method,
        headers: req.headers,
        body: req.body,
        signal,
      });
      const text = await res.text();
      return { status: res.status, text };
    },
    async requestStream(
      req: HttpProxyRequest,
      onDataLine: (line: string) => void,
      signal?: AbortSignal
    ) {
      const res = await fetch(req.url, {
        method: req.method,
        headers: req.headers,
        body: req.body,
        signal,
      });

      if (!res.ok) {
        const errText = await res.text().catch(() => res.statusText);
        throw new Error(`HTTP ${res.status}: ${errText.slice(0, 400)}`);
      }

      if (!res.body) {
        throw new Error('响应流为空');
      }

      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';

      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split(/\r?\n/);
        buffer = lines.pop() ?? '';
        for (const line of lines) {
          onDataLine(line);
        }
      }
      if (buffer.trim()) {
        onDataLine(buffer);
      }
    },
  };
}

function buildProviderRequest(
  config: ModelConfig,
  messages: ChatMessage[],
  stream: boolean,
  jsonObject = false
): HttpProxyRequest {
  const baseUrl = normalizeBaseUrl(config.baseUrl);

  if (config.protocol === 'anthropic') {
    const systemText = messages
      .filter((m) => m.role === 'system')
      .map((m) => m.content)
      .join('\n\n');
    const nonSystem = messages
      .filter((m) => m.role !== 'system')
      .map((m) => ({ role: m.role, content: m.content }));

    const headers: Record<string, string> = {
      'Content-Type': 'application/json',
      'anthropic-version': '2023-06-01',
    };
    if (config.apiKey.trim()) {
      headers['x-api-key'] = config.apiKey.trim();
    }

    return {
      url: `${baseUrl}/messages`,
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: config.model.trim(),
        max_tokens: config.maxTokens || 16384,
        temperature: config.temperature,
        system: systemText || undefined,
        messages: nonSystem,
        stream,
      }),
    };
  }

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
  };
  if (config.apiKey.trim()) {
    headers['Authorization'] = `Bearer ${config.apiKey.trim()}`;
  }

  return {
    url: `${baseUrl}/chat/completions`,
    method: 'POST',
    headers,
    body: JSON.stringify({
      model: config.model.trim(),
      messages,
      // Tree streams start with a delimiter. Only JSON-only calls opt in.
      response_format:
        jsonObject && /^https:\/\/api\.deepseek\.com(\/v1)?$/i.test(baseUrl)
          ? { type: 'json_object' }
          : undefined,
      temperature: config.temperature,
      max_tokens: config.maxTokens || 16384,
      stream,
    }),
  };
}

function extractTextFromJsonResponse(
  protocol: ModelConfig['protocol'],
  rawText: string
): string {
  const data = JSON.parse(rawText) as Record<string, unknown>;
  if (protocol === 'anthropic') {
    const content = Array.isArray(data.content) ? data.content : [];
    return content
      .map((block) => {
        const b = block as Record<string, unknown>;
        return typeof b.text === 'string' ? b.text : '';
      })
      .join('');
  }
  const choices = Array.isArray(data.choices) ? data.choices : [];
  const first = choices[0] as Record<string, unknown> | undefined;
  const msg = first?.message as Record<string, unknown> | undefined;
  return typeof msg?.content === 'string' ? msg.content : '';
}

function extractDeltaFromSseLine(
  protocol: ModelConfig['protocol'],
  line: string
): string | null {
  const trimmed = line.trim();
  if (!trimmed.startsWith('data:')) return null;
  const payload = trimmed.slice(5).trim();
  if (!payload || payload === '[DONE]') return null;

  try {
    const data = JSON.parse(payload) as Record<string, unknown>;
    if (protocol === 'anthropic') {
      if (data.type === 'content_block_delta') {
        const delta = data.delta as Record<string, unknown> | undefined;
        if (delta?.type === 'text_delta' && typeof delta.text === 'string') {
          return delta.text;
        }
      }
      return null;
    }

    const choices = Array.isArray(data.choices) ? data.choices : [];
    const first = choices[0] as Record<string, unknown> | undefined;
    const delta = first?.delta as Record<string, unknown> | undefined;
    if (typeof delta?.content === 'string') {
      return delta.content;
    }
    return null;
  } catch {
    return null;
  }
}

export class LlmClient {
  constructor(private transport: LlmTransport = createBrowserFetchTransport()) {}

  setTransport(transport: LlmTransport) {
    this.transport = transport;
  }

  async complete(
    config: ModelConfig,
    messages: ChatMessage[],
    signal?: AbortSignal
  ): Promise<string> {
    const req = buildProviderRequest(config, messages, false);
    const { status, text } = await this.transport.requestJson(req, signal);
    if (status < 200 || status >= 300) {
      throw new Error(`API 请求失败 (HTTP ${status}): ${text.slice(0, 400)}`);
    }
    return extractTextFromJsonResponse(config.protocol, text);
  }

  async stream(
    config: ModelConfig,
    messages: ChatMessage[],
    handlers: StreamHandlers
  ): Promise<string> {
    const req = buildProviderRequest(config, messages, true, handlers.jsonObject);
    let fullText = '';

    try {
      await this.transport.requestStream(
        req,
        (line) => {
          const delta = extractDeltaFromSseLine(config.protocol, line);
          if (delta) {
            fullText += delta;
            handlers.onChunk(delta);
          }
        },
        handlers.signal
      );
      handlers.onDone?.(fullText);
      return fullText;
    } catch (err) {
      const error = err instanceof Error ? err : new Error(String(err));
      handlers.onError?.(error);
      throw error;
    }
  }

  async testConnection(
    config: ModelConfig
  ): Promise<{ ok: boolean; latencyMs: number; message: string }> {
    const start = Date.now();
    try {
      const text = await this.complete(
        { ...config, maxTokens: 32, temperature: 0 },
        [{ role: 'user', content: 'Reply with OK only.' }]
      );
      return {
        ok: true,
        latencyMs: Date.now() - start,
        message: `连接成功（${text.trim().slice(0, 24) || 'OK'}）`,
      };
    } catch (err) {
      return {
        ok: false,
        latencyMs: Date.now() - start,
        message: err instanceof Error ? err.message : String(err),
      };
    }
  }
}

export { THINKING_DELIMITER, TREE_JSON_DELIMITER, CHILDREN_JSON_DELIMITER };
