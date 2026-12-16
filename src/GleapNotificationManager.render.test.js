/**
 * @vitest-environment jsdom
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import Gleap from './Gleap';
import GleapSession from './GleapSession';
import GleapNotificationManager from './GleapNotificationManager';

// The barrel pulls in the whole SDK: only what a rendered card reads is stubbed.
vi.mock('./Gleap', () => ({
  __esModule: true,
  default: { getInstance: vi.fn(), openConversation: vi.fn(), openChecklist: vi.fn(), open: vi.fn() },
  GleapFeedbackButtonManager: { getInstance: vi.fn(() => ({ updateNotificationBadge: vi.fn() })) },
  GleapConfigManager: { getInstance: vi.fn(() => ({ getFlowConfig: () => ({}) })) },
  GleapSession: { getInstance: vi.fn(() => ({ getName: () => 'Ada', session: { gleapId: 'contact-1' } })) },
  GleapAudioManager: { ping: vi.fn() },
  GleapTranslationManager: {
    getInstance: vi.fn(() => ({ isRTLLayout: false, getActiveLanguage: () => 'en' })),
    translateText: (text) => text,
  },
  GleapEventManager: { notifyEvent: vi.fn() },
  GleapAiChatbarManager: { getInstance: vi.fn(() => ({})) },
  GleapTabCommunication: { getInstance: vi.fn(() => ({ sendMessage: vi.fn() })) },
}));
vi.mock('./GleapSession', () => ({ __esModule: true, default: { getInstance: vi.fn() } }));
vi.mock('./GleapFrameManager', () => ({ __esModule: true, default: { getInstance: vi.fn(() => ({ urlHandler: vi.fn() })) } }));
vi.mock('./GleapHelper', () => ({
  loadFromGleapCache: vi.fn(() => null),
  saveToGleapCache: vi.fn(),
  formatRelativeTime: vi.fn(() => 'now'),
}));
vi.mock('./GleapPageFilter', () => ({ checkPageRules: vi.fn(() => true) }));
vi.mock('./UI', () => ({ loadIcon: vi.fn(() => '') }));

const SHARE_TOKEN = 'share-token-1';

let requests;
let RealXhr;

class MockXhr {
  constructor() {
    requests.push(this);
  }
  open(method, url) {
    this.method = method;
    this.url = url;
  }
  setRequestHeader() {}
  send(body) {
    this.body = body;
  }
  respond(status) {
    this.readyState = 4;
    this.status = status;
    if (this.onreadystatechange) this.onreadystatechange();
  }
}

const message = (data) => ({
  outbound: 'outbound-1',
  createdAt: new Date().toISOString(),
  data: { type: 'comment', text: 'Hi there', conversation: { shareToken: SHARE_TOKEN }, sender: { name: 'Katie' }, ...data },
});

const render = (notification) => {
  const manager = GleapNotificationManager.getInstance();
  manager.notificationContainer = document.createElement('div');
  document.body.appendChild(manager.notificationContainer);
  manager.notifications = [notification];
  manager.renderNotifications();
  return manager;
};

beforeEach(() => {
  requests = [];
  Gleap.getInstance.mockReturnValue({ disableInAppNotifications: false });
  GleapSession.getInstance.mockReturnValue({
    apiUrl: 'https://api.example.test',
    injectSession: vi.fn(),
    session: { gleapId: 'contact-1' },
  });
  GleapNotificationManager.instance = null;
  RealXhr = globalThis.XMLHttpRequest;
  globalThis.XMLHttpRequest = MockXhr;
});

afterEach(() => {
  globalThis.XMLHttpRequest = RealXhr;
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

describe('a chat message card', () => {
  it('shows the message as plain text: markup in it is not interpreted', () => {
    const text = '<img src="x" onerror="boom()"> Tom & Jerry <b>50% off</b>';
    const manager = render(message({ fullText: text }));

    const content = manager.notificationContainer.querySelector('.gleap-notification-item-content');
    expect(content.textContent).toBe(text);
    expect(content.children.length).toBe(0);
  });

  it('shows the sender name as plain text', () => {
    const manager = render(message({ sender: { name: 'Tom & "Jerry" <b>' } }));

    const sender = manager.notificationContainer.querySelector('.gleap-notification-item-sender');
    expect(sender.textContent).toBe('Tom & "Jerry" <b>');
    expect(sender.children.length).toBe(0);
  });

  it('puts the contact name where the message says {{name}}', () => {
    const manager = render(message({ fullText: 'Hi {{name}}, welcome.' }));

    expect(manager.notificationContainer.querySelector('.gleap-notification-item-content').textContent).toBe('Hi Ada, welcome.');
  });

  it('draws its reply buttons, and a click answers for the contact, removes the card and opens the conversation', () => {
    const manager = render(message({ buttons: [{ id: 'btn-1', label: 'I have a question', action: 'reply' }] }));
    const button = manager.notificationContainer.querySelector('.gleap-notification-item button');
    expect(button.textContent).toBe('I have a question');

    button.click();

    expect(Gleap.openConversation).not.toHaveBeenCalled();
    expect(JSON.parse(requests[0].body)).toEqual({ ticketShareToken: SHARE_TOKEN, buttonId: 'btn-1' });

    requests[0].respond(200);

    expect(manager.notifications).toEqual([]);
    expect(manager.notificationContainer.querySelector('.gleap-notification-item')).toBeNull();
    expect(Gleap.openConversation).toHaveBeenCalledTimes(1);
    expect(Gleap.openConversation.mock.calls[0][0]).toBe(SHARE_TOKEN);
  });
});

describe('a news card', () => {
  const news = (data) => ({
    outbound: 'outbound-news',
    createdAt: new Date().toISOString(),
    data: { type: 'news', news: { id: 'n1' }, text: 'A title', coverImageUrl: '', ...data },
  });

  it('shows the preview text as plain text', () => {
    const manager = render(news({ previewText: 'Save <b>50%</b> & more' }));

    const preview = manager.notificationContainer.querySelector('.gleap-notification-item-news-preview');
    expect(preview.textContent).toBe('Save <b>50%</b> & more');
    expect(preview.children.length).toBe(0);
  });

  it('shows the sender instead when the article has no preview, with the name as plain text', () => {
    const manager = render(news({ sender: { name: 'Katie <i>S</i>' } }));

    const sender = manager.notificationContainer.querySelector('.gleap-notification-item-news-sender');
    expect(sender.textContent.trim()).toBe('Katie <i>S</i>');
    expect(sender.querySelector('i')).toBeNull();
  });
});
