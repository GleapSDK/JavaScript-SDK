// The reply buttons under a chat message's notification card.
import GleapFrameManager from './GleapFrameManager';
import { saveToGleapCache } from './GleapHelper';
import { NOTIFICATION_BUTTON_CLASS, NOTIFICATION_BUTTON_ROW_CLASS } from './GleapNotificationButtonStyles';
import GleapSession from './GleapSession';

/**
 * What a click on a notification button does. The values are the Server's
 * (OutboundReplyButtonAction); a value it adds later is ignored here.
 */
export const NotificationButtonAction = Object.freeze({
  REPLY: 'reply',
  WORKFLOW: 'workflow',
  LINK: 'link',
  CLOSE: 'close',
});

const ANSWER_PATH = '/v3/shared/outbound-buttons/answer';
const ANSWER_TIMEOUT_MS = 8000;

// The notifications whose answer is on its way. A card is drawn again whenever another
// notification arrives, and a reload from the cache builds new notification objects, so
// the state lives under the delivery's id, not in the button row or on the object.
const pendingAnswers = new Set();

// The delivery's id as the Server sends it; a notification without one keys by itself.
const pendingKeyOf = (notification) => notification._id || notification.id || notification;

// The contact the SDK acts for, to tell a logout or a destroy from the same session.
const currentContactId = () => {
  try {
    const session = GleapSession.getInstance().session;
    return session && session.gleapId ? session.gleapId : null;
  } catch (exp) {
    return null;
  }
};

const answeredByServer = (action) =>
  action === NotificationButtonAction.REPLY || action === NotificationButtonAction.WORKFLOW;

/**
 * The entries a click can act on: a known action, an id and a label, a link
 * with its address, and a conversation for the ones the server answers.
 */
const usableButtons = (notification) => {
  const stored = notification && notification.data ? notification.data.buttons : null;
  if (!Array.isArray(stored)) {
    return [];
  }
  const shareToken = notification.data.conversation ? notification.data.conversation.shareToken : null;
  const known = Object.values(NotificationButtonAction);
  return stored.filter((button) => {
    if (!button || typeof button.id !== 'string' || typeof button.label !== 'string' || !button.label) {
      return false;
    }
    if (!known.includes(button.action)) {
      return false;
    }
    if (button.action === NotificationButtonAction.LINK) {
      return typeof button.url === 'string' && !!button.url;
    }
    return !answeredByServer(button.action) || !!shareToken;
  });
};

/**
 * Sends the clicked button to the Gleap API as the contact's answer. `done`
 * runs once, whether the request succeeded or not.
 */
const sendAnswer = ({ shareToken, buttonId, done }) => {
  let settled = false;
  const settle = () => {
    if (!settled) {
      settled = true;
      done();
    }
  };
  try {
    const session = GleapSession.getInstance();
    const xhr = new XMLHttpRequest();
    xhr.open('POST', session.apiUrl + ANSWER_PATH);
    session.injectSession(xhr);
    xhr.setRequestHeader('Content-Type', 'application/json;charset=UTF-8');
    xhr.timeout = ANSWER_TIMEOUT_MS;
    xhr.onreadystatechange = () => {
      if (xhr.readyState === 4) {
        settle();
      }
    };
    xhr.onerror = settle;
    xhr.ontimeout = settle;
    xhr.send(JSON.stringify({ ticketShareToken: shareToken, buttonId }));
  } catch (exp) {
    settle();
  }
};

/**
 * Removes one notification card. A conversation's card goes the way a read
 * conversation's does, which also drops it in the contact's other tabs.
 * @param {object} manager the GleapNotificationManager showing the card
 * @param {object} notification the card's notification
 * @returns {void}
 */
export const dismissNotificationCard = (manager, notification) => {
  const conversation = notification && notification.data ? notification.data.conversation : null;
  if (conversation && conversation.shareToken) {
    manager.clearNotificationsForConversation(conversation.shareToken);
    return;
  }
  manager.notifications = manager.notifications.filter((entry) => entry !== notification);
  saveToGleapCache(manager.unreadNotificationsKey, manager.notifications);
  manager.renderNotifications();
};

/**
 * Adds the notification's reply buttons under its card.
 * @param {{ card: HTMLElement, notification: object, open: Function, close: Function }} args
 *   `open` opens the notification's conversation, `close` removes its card.
 * @returns {HTMLElement|null} the button row, or null when there is nothing to draw
 */
export const appendNotificationButtons = ({ card, notification, open, close }) => {
  const buttons = usableButtons(notification);
  if (!card || buttons.length === 0) {
    return null;
  }

  const row = document.createElement('div');
  row.className = NOTIFICATION_BUTTON_ROW_CLASS;
  // A click between two buttons is not a click on the card.
  row.onclick = (event) => event.stopPropagation();
  const pendingKey = pendingKeyOf(notification);
  const busy = () => pendingAnswers.has(pendingKey);

  const act = (button) => {
    if (button.action === NotificationButtonAction.CLOSE) {
      close();
      return;
    }
    if (button.action === NotificationButtonAction.LINK) {
      GleapFrameManager.getInstance().urlHandler(button.url, true);
      close();
      return;
    }
    pendingAnswers.add(pendingKey);
    Array.prototype.forEach.call(row.children, (element) => {
      element.disabled = true;
    });
    const answeredAs = currentContactId();
    // Opened also after a failed answer, so the contact can type it instead.
    sendAnswer({
      shareToken: notification.data.conversation.shareToken,
      buttonId: button.id,
      done: () => {
        pendingAnswers.delete(pendingKey);
        // After a logout or a destroy the card is gone and the conversation is not this contact's.
        if (currentContactId() !== answeredAs) {
          return;
        }
        close();
        open();
      },
    });
  };

  buttons.forEach((button) => {
    const element = document.createElement('button');
    element.type = 'button';
    element.className = NOTIFICATION_BUTTON_CLASS;
    element.textContent = button.label;
    element.onclick = (event) => {
      event.stopPropagation();
      if (busy()) {
        return;
      }
      try {
        act(button);
      } catch (exp) {}
    };
    element.disabled = busy();
    row.appendChild(element);
  });

  card.appendChild(row);
  return row;
};
