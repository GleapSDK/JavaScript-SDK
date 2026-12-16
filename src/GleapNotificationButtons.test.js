/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import GleapSession from './GleapSession';
import GleapFrameManager from './GleapFrameManager';
import { saveToGleapCache } from './GleapHelper';
import { appendNotificationButtons, dismissNotificationCard } from './GleapNotificationButtons';

vi.mock('./GleapSession', () => ({ __esModule: true, default: { getInstance: vi.fn() } }));
vi.mock('./GleapHelper', () => ({ saveToGleapCache: vi.fn() }));
vi.mock('./GleapFrameManager', () => ({ __esModule: true, default: { getInstance: vi.fn() } }));

const SHARE_TOKEN = 'share-token-1';
const ANSWER_URL = 'https://api.example.test/v3/shared/outbound-buttons/answer';

let requests;
let injectSession;
let urlHandler;
let RealXhr;

class MockXhr {
  constructor() {
    this.headers = {};
    requests.push(this);
  }
  open(method, url) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader(name, value) {
    this.headers[name] = value;
  }
  send(body) {
    this.body = body;
  }
  respond(status) {
    this.readyState = 4;
    this.status = status;
    if (this.onreadystatechange) this.onreadystatechange();
  }
  fail() {
    if (this.onerror) this.onerror();
  }
}

const notificationWith = (buttons, conversation = { shareToken: SHARE_TOKEN }) => ({
  outbound: 'outbound-1',
  data: { text: 'Hi there', conversation, buttons },
});

const mount = (buttons, conversation) => {
  const card = document.createElement('div');
  const cardClicked = vi.fn();
  card.onclick = cardClicked;
  document.body.appendChild(card);
  const open = vi.fn();
  const close = vi.fn();
  const row = appendNotificationButtons({ card, notification: notificationWith(buttons, conversation), open, close });
  return { card, row, open, close, cardClicked, buttons: () => Array.from(card.querySelectorAll('button')) };
};

beforeEach(() => {
  requests = [];
  injectSession = vi.fn();
  urlHandler = vi.fn();
  GleapSession.getInstance.mockReturnValue({ apiUrl: 'https://api.example.test', injectSession });
  GleapFrameManager.getInstance.mockReturnValue({ urlHandler });
  RealXhr = globalThis.XMLHttpRequest;
  globalThis.XMLHttpRequest = MockXhr;
});

afterEach(() => {
  globalThis.XMLHttpRequest = RealXhr;
  document.body.innerHTML = '';
});

describe('appendNotificationButtons', () => {
  it('adds nothing to a card without buttons', () => {
    for (const buttons of [undefined, null, [], 'reply', { 0: { id: 'a', label: 'A', action: 'reply' } }]) {
      const { card, row } = mount(buttons);
      expect(row).toBe(null);
      expect(card.children.length).toBe(0);
    }
  });

  it('draws one button per usable entry, with its label as plain text', () => {
    const { buttons } = mount([
      { id: 'a', label: 'I have a question', action: 'reply' },
      { id: 'b', label: '<img src=x onerror=alert(1)>', action: 'close' },
    ]);

    expect(buttons().map((button) => button.textContent)).toEqual(['I have a question', '<img src=x onerror=alert(1)>']);
    expect(document.querySelector('img')).toBe(null);
  });

  it('leaves out an entry it cannot act on: an action it does not know, no label, no id', () => {
    const { buttons } = mount([
      { id: 'a', label: 'From a newer server', action: 'teleport' },
      { id: 'b', label: '', action: 'reply' },
      { label: 'No id', action: 'reply' },
      null,
      { id: 'c', label: 'Kept', action: 'close' },
    ]);

    expect(buttons().map((button) => button.textContent)).toEqual(['Kept']);
  });

  it('leaves out a reply button when the card has no conversation to answer into', () => {
    const { buttons } = mount(
      [
        { id: 'a', label: 'I have a question', action: 'reply' },
        { id: 'b', label: 'Book a demo', action: 'workflow' },
        { id: 'c', label: 'Just looking', action: 'close' },
      ],
      null
    );

    expect(buttons().map((button) => button.textContent)).toEqual(['Just looking']);
  });

  it('a close button closes the card and does not open the conversation', () => {
    const { buttons, open, close, cardClicked } = mount([{ id: 'a', label: 'Just looking', action: 'close' }]);

    buttons()[0].click();

    expect(close).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    expect(cardClicked).not.toHaveBeenCalled();
    expect(requests).toEqual([]);
  });

  it('a link button opens its address in a new tab through the url handler and closes the card', () => {
    const { buttons, open, close, cardClicked } = mount([
      { id: 'a', label: 'Schedule a call', action: 'link', url: 'https://example.com/call' },
    ]);

    buttons()[0].click();

    expect(urlHandler).toHaveBeenCalledWith('https://example.com/call', true);
    expect(close).toHaveBeenCalledTimes(1);
    expect(open).not.toHaveBeenCalled();
    expect(cardClicked).not.toHaveBeenCalled();
    expect(requests).toEqual([]);
  });

  it('a link button without an address is left out', () => {
    const { buttons } = mount([{ id: 'a', label: 'Schedule a call', action: 'link' }]);

    expect(buttons()).toEqual([]);
  });

  it.each(['reply', 'workflow'])('a %s button sends the answer as the contact, then opens the conversation', (action) => {
    const { buttons, open, close, cardClicked } = mount([{ id: 'btn-1', label: 'I have a question', action }]);

    buttons()[0].click();

    expect(requests.length).toBe(1);
    expect(requests[0].method).toBe('POST');
    expect(requests[0].url).toBe(ANSWER_URL);
    expect(JSON.parse(requests[0].body)).toEqual({ ticketShareToken: SHARE_TOKEN, buttonId: 'btn-1' });
    expect(injectSession).toHaveBeenCalledWith(requests[0]);
    expect(open).not.toHaveBeenCalled();
    expect(cardClicked).not.toHaveBeenCalled();

    requests[0].respond(200);

    expect(close).toHaveBeenCalledTimes(1);
    expect(open).toHaveBeenCalledTimes(1);
  });

  it('while the answer is on its way every button is disabled and a second click sends nothing', () => {
    const { buttons } = mount([
      { id: 'a', label: 'I have a question', action: 'reply' },
      { id: 'b', label: 'Just looking', action: 'close' },
    ]);

    buttons()[0].click();
    buttons()[0].click();
    buttons()[1].click();

    expect(buttons().every((button) => button.disabled)).toBe(true);
    expect(requests.length).toBe(1);
  });

  it.each([
    ['the server refuses', (request) => request.respond(404)],
    ['the request fails', (request) => request.fail()],
  ])('still opens the conversation when %s, so the contact can type instead', (_name, settle) => {
    const { buttons, open } = mount([{ id: 'a', label: 'I have a question', action: 'reply' }]);

    buttons()[0].click();
    settle(requests[0]);

    expect(open).toHaveBeenCalledTimes(1);
  });

  it('opens the conversation once when a failed request also reports its end', () => {
    const { buttons, open, close } = mount([{ id: 'a', label: 'I have a question', action: 'reply' }]);

    buttons()[0].click();
    requests[0].fail();
    requests[0].respond(0);

    expect(open).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
  });

  it('opens the conversation without a request when there is no session to answer as', () => {
    GleapSession.getInstance.mockReturnValue({ apiUrl: 'https://api.example.test', injectSession: () => { throw new Error('no session'); } });
    const { buttons, open } = mount([{ id: 'a', label: 'I have a question', action: 'reply' }]);

    expect(() => buttons()[0].click()).not.toThrow();

    expect(open).toHaveBeenCalledTimes(1);
  });
});

describe('an answer that is still on its way', () => {
  const replyButton = [{ id: 'a', label: 'I have a question', action: 'reply' }];
  const sessionOf = (gleapId) => ({ apiUrl: 'https://api.example.test', injectSession, session: { gleapId } });

  it('does not open the conversation when the contact logged out or the SDK was destroyed meanwhile', () => {
    GleapSession.getInstance.mockReturnValue(sessionOf('contact-1'));
    const { buttons, open, close } = mount(replyButton);

    buttons()[0].click();
    GleapSession.getInstance.mockReturnValue(sessionOf(null));
    requests[0].respond(200);

    expect(open).not.toHaveBeenCalled();
    expect(close).not.toHaveBeenCalled();
  });

  it('does not open the conversation for the next contact either', () => {
    GleapSession.getInstance.mockReturnValue(sessionOf('contact-1'));
    const { buttons, open } = mount(replyButton);

    buttons()[0].click();
    GleapSession.getInstance.mockReturnValue(sessionOf('contact-2'));
    requests[0].respond(200);

    expect(open).not.toHaveBeenCalled();
  });

  it('keeps the buttons disabled on a card that is drawn again, and sends no second answer', () => {
    const notification = notificationWith(replyButton);
    const open = vi.fn();
    const close = vi.fn();
    const draw = () => {
      const card = document.createElement('div');
      document.body.appendChild(card);
      appendNotificationButtons({ card, notification, open, close });
      return Array.from(card.querySelectorAll('button'));
    };

    draw()[0].click();
    const drawnAgain = draw();
    drawnAgain[0].click();

    expect(drawnAgain.every((button) => button.disabled)).toBe(true);
    expect(requests.length).toBe(1);

    requests[0].respond(200);

    expect(open).toHaveBeenCalledTimes(1);
    expect(draw().every((button) => !button.disabled)).toBe(true);
  });
});

describe('dismissNotificationCard', () => {
  const managerWith = (notifications) => ({
    notifications,
    unreadNotificationsKey: 'unread-notifications',
    clearNotificationsForConversation: vi.fn(),
    renderNotifications: vi.fn(),
  });

  it("clears a conversation's card the way a read conversation does, so other tabs drop it too", () => {
    const card = notificationWith([]);
    const manager = managerWith([card]);

    dismissNotificationCard(manager, card);

    expect(manager.clearNotificationsForConversation).toHaveBeenCalledWith(SHARE_TOKEN);
  });

  it('removes only this card when it has no conversation, and keeps the others stored', () => {
    const card = notificationWith([], null);
    const other = notificationWith([], null);
    const manager = managerWith([other, card]);

    dismissNotificationCard(manager, card);

    expect(manager.notifications).toEqual([other]);
    expect(saveToGleapCache).toHaveBeenCalledWith('unread-notifications', [other]);
    expect(manager.renderNotifications).toHaveBeenCalledTimes(1);
    expect(manager.clearNotificationsForConversation).not.toHaveBeenCalled();
  });
});
