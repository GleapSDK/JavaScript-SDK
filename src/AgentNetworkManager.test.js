import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AgentNetworkManager from './AgentNetworkManager';

// Stub the barrel so the manager loads without a DOM.
vi.mock('./Gleap', () => ({
  __esModule: true,
  GleapSession: { getInstance: () => ({ apiUrl: 'https://api.example.com' }) },
  GleapTranslationManager: { getInstance: () => ({}) },
}));

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

// Every answer the fake server is sending: the test decides what comes and when it ends.
let answers;

const fakeFetch = (url, { signal } = {}) => {
  if (signal?.aborted) return Promise.reject(new DOMException('Aborted', 'AbortError'));
  let stream;
  const body = new ReadableStream({ start: (controller) => (stream = controller) });
  signal?.addEventListener('abort', () => stream.error(new DOMException('Aborted', 'AbortError')));
  answers.push({
    send: (event, data) => stream.enqueue(new TextEncoder().encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`)),
    end: () => stream.close(),
    break: () => stream.error(new TypeError('network error')),
  });
  return Promise.resolve(new Response(body));
};

describe('streamAgent', () => {
  let manager;
  const message = { messages: [{ role: 'user', content: 'Hi' }] };

  beforeEach(() => {
    answers = [];
    vi.stubGlobal('fetch', vi.fn(fakeFetch));
    AgentNetworkManager.instance = null;
    manager = AgentNetworkManager.getInstance();
  });

  afterEach(() => vi.unstubAllGlobals());

  it('sends the next message as soon as the answer is complete, also while the connection is still open', async () => {
    const onDone = vi.fn(() => manager.streamAgent('agent', message, { onDone: secondDone }));
    const secondDone = vi.fn();
    manager.streamAgent('agent', message, { onDone });
    await settled();

    answers[0].send('done', { status: 'completed' });
    await settled();
    expect(answers).toHaveLength(2);

    // The end of the first connection does not release the running second one.
    answers[0].end();
    await settled();
    const onError = vi.fn();
    manager.streamAgent('agent', message, { onError });
    expect(onError).toHaveBeenCalledTimes(1);

    answers[1].send('done', { status: 'completed' });
    await settled();
    expect(secondDone).toHaveBeenCalledTimes(1);
  });

  it('reports a message sent while the agent still answers, instead of dropping it silently', async () => {
    manager.streamAgent('agent', message, {});
    await settled();
    const onError = vi.fn();
    await manager.streamAgent('agent', message, { onError });

    expect(answers).toHaveLength(1);
    expect(onError).toHaveBeenCalledWith({ message: 'Agent execution already in progress.' });
  });

  it('sends the next message right after a cancelled one', async () => {
    const abort = new AbortController();
    const onError = vi.fn();
    manager.streamAgent('agent', message, { onError }, abort.signal);
    await settled();
    abort.abort();
    manager.streamAgent('agent', message, { onError });
    await settled();

    expect(answers).toHaveLength(2);
    expect(onError).not.toHaveBeenCalled();
  });

  it('sends the next message right after one that was cancelled before it started', async () => {
    const abort = new AbortController();
    abort.abort();
    const onError = vi.fn();
    manager.streamAgent('agent', message, { onError }, abort.signal);
    await settled();
    manager.streamAgent('agent', message, { onError });
    await settled();

    expect(answers).toHaveLength(1);
    expect(onError).not.toHaveBeenCalled();
  });

  it('reports an answer whose connection closes before it is complete', async () => {
    const callbacks = { onToken: vi.fn(), onDone: vi.fn(), onError: vi.fn() };
    manager.streamAgent('agent', message, callbacks);
    await settled();
    answers[0].send('token', { content: 'Hel' });
    answers[0].end();
    await settled();

    expect(callbacks.onToken).toHaveBeenCalledTimes(1);
    expect(callbacks.onDone).not.toHaveBeenCalled();
    expect(callbacks.onError).toHaveBeenCalledWith({ message: 'Stream interrupted.' });
  });

  it('reports nothing more once the answer is complete, also when the connection breaks afterwards', async () => {
    const callbacks = { onDone: vi.fn(), onError: vi.fn() };
    manager.streamAgent('agent', message, callbacks);
    await settled();
    answers[0].send('done', { status: 'completed' });
    await settled();
    answers[0].break();
    await settled();

    expect(callbacks.onDone).toHaveBeenCalledTimes(1);
    expect(callbacks.onError).not.toHaveBeenCalled();
  });
});
