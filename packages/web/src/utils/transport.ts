import {
  createBrowserFetchTransport,
  LlmClient,
  type HttpProxyRequest,
  type LlmTransport,
} from '@prompt-mama/core';

function createElectronIpcTransport(): LlmTransport {
  const bridge = window.promptMama!;
  return {
    async requestJson(req: HttpProxyRequest) {
      return bridge.httpRequest(req);
    },
    async requestStream(
      req: HttpProxyRequest,
      onDataLine: (line: string) => void,
      signal?: AbortSignal
    ) {
      const streamId = `s_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

      return new Promise<void>((resolve, reject) => {
        const unsubLine = bridge.onHttpStreamLine((payload) => {
          if (payload.streamId === streamId) {
            onDataLine(payload.line);
          }
        });

        const cleanup = () => {
          unsubLine();
          unsubEnd();
          if (signal) {
            signal.removeEventListener('abort', onAbort);
          }
        };

        const unsubEnd = bridge.onHttpStreamEnd((payload) => {
          if (payload.streamId !== streamId) return;
          cleanup();
          if (payload.error) {
            reject(new Error(payload.error));
          } else {
            resolve();
          }
        });

        const onAbort = () => {
          bridge.httpStreamAbort(streamId);
          cleanup();
          reject(new DOMException('Aborted', 'AbortError'));
        };

        if (signal) {
          if (signal.aborted) {
            onAbort();
            return;
          }
          signal.addEventListener('abort', onAbort, { once: true });
        }

        bridge.httpStreamStart(streamId, req).catch((err) => {
          cleanup();
          reject(err instanceof Error ? err : new Error(String(err)));
        });
      });
    },
  };
}

export function createAppLlmClient(): LlmClient {
  if (typeof window !== 'undefined' && window.promptMama?.isElectron) {
    return new LlmClient(createElectronIpcTransport());
  }
  return new LlmClient(createBrowserFetchTransport());
}

export const sharedLlmClient = createAppLlmClient();
