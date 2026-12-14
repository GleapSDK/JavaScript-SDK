// The reply buttons under a chat message's notification card.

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

/**
 * The stylesheet rules of the button row, for the SDK's main stylesheet.
 * @param {{ backgroundColor: string, textColor: string, primaryColor: string, contrastColor: string }} colors
 * @returns {string}
 */
export const notificationButtonStyles = (colors) => {
  throw new Error('not implemented');
};

/**
 * Adds the notification's reply buttons under its card.
 * @param {{ card: HTMLElement, notification: object, open: Function, close: Function }} args
 *   `open` opens the notification's conversation, `close` removes its card.
 * @returns {HTMLElement|null} the button row, or null when there is nothing to draw
 */
export const appendNotificationButtons = (args) => {
  throw new Error('not implemented');
};
