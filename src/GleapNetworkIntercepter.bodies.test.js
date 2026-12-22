/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import GleapNetworkIntercepter from './GleapNetworkIntercepter';

const JSON_TYPE = { 'content-type': 'application/json' };

let intercepter;
let pageFetch;

const log = () => intercepter.getRequests()[0];
const settle = async () => {
  for (let i = 0; i < 20; i++) {
    await Promise.resolve();
  }
};

// A response that sends its chunks and then stays open.
const openResponse = (...chunks) => {
  const sent = { cancelled: false };
  const body = new ReadableStream({
    start: (controller) => chunks.forEach((chunk) => controller.enqueue(new TextEncoder().encode(chunk))),
    cancel: () => {
      sent.cancelled = true;
    },
  });
  return { response: new Response(body, { headers: JSON_TYPE }), sent };
};

beforeEach(() => {
  pageFetch = vi.fn(async () => new Response('{"ok":true}', { headers: JSON_TYPE }));
  vi.stubGlobal('fetch', pageFetch);
  intercepter = new GleapNetworkIntercepter();
  intercepter.startByApp();
});

afterEach(() => {
  intercepter.stopByApp();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('the body of a Request object', () => {
  it('is logged and still sent', async () => {
    let received;
    pageFetch.mockImplementation(async (request) => {
      received = await request.text();
      return new Response('{"ok":true}', { headers: JSON_TYPE });
    });

    await window.fetch(new Request('https://app.test/orders', { method: 'POST', headers: JSON_TYPE, body: '{"id":7}' }));

    await vi.waitFor(() => expect(log().request.payload).toBe('{"id":7}'));
    expect(received).toBe('{"id":7}');
  });
});

describe('a response body that does not end', () => {
  it('is logged as far as it came after 30 seconds, and the app can read on', async () => {
    vi.useFakeTimers();
    const { response, sent } = openResponse('{"part":', '1');
    pageFetch.mockResolvedValue(response);

    const received = await window.fetch('https://app.test/slow');
    await settle();
    expect(log().response.responseText).toBe('[body pending]');
    await vi.advanceTimersByTimeAsync(30000);

    expect(log().response.responseText).toBe('{"part":1\n… [truncated, more than 9 bytes]');
    expect(sent.cancelled).toBe(false);
    const reader = received.body.getReader();
    expect(new TextDecoder().decode((await reader.read()).value)).toBe('{"part":');
  });

  it('is no longer read once the logger is destroyed', async () => {
    const { response, sent } = openResponse('{"part":');
    pageFetch.mockResolvedValue(response);
    const received = await window.fetch('https://app.test/slow');
    await settle();

    intercepter.destroy();
    await received.body.cancel();

    expect(sent.cancelled).toBe(true);
  });
});

describe('a relative api url (Gleap.setApiUrl)', () => {
  it("leaves out the SDK's own calls only", async () => {
    intercepter.setSdkApiUrl('/api');

    await window.fetch('/api/sessions');
    await window.fetch('https://shop.test/api/orders');

    expect(intercepter.getRequests().map((entry) => entry.url)).toEqual(['https://shop.test/api/orders']);
  });

  it('is ignored when empty', async () => {
    intercepter.setSdkApiUrl('  ');
    await window.fetch('/orders');
    expect(intercepter.getRequests()).toHaveLength(1);
  });
});

describe('the number of logged requests', () => {
  it.each([
    [NaN, 30],
    [undefined, 30],
    [-5, 0],
    [12.7, 12],
    [500, 70],
  ])('for setMaxRequests(%s) is at most %s', (value, expected) => {
    intercepter.setMaxRequests(value);
    expect(intercepter.maxRequests).toBe(expected);
  });

  it('is capped for attached logs, keeping the newest', () => {
    intercepter.setExternalRequests(Array.from({ length: 120 }, (_, i) => ({ type: 'GET', url: `https://app.test/${i}` })));

    expect(intercepter.externalRequests).toHaveLength(70);
    expect(intercepter.externalRequests[69].url).toBe('https://app.test/119');
  });
});
