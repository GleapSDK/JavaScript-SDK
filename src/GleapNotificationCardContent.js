// What a notification card shows of its message and its sender. Strings only,
// so the notification manager can keep building its cards as markup.

const MESSAGE_AVATAR_CLASS = 'gleap-notification-item-avatar';

/**
 * The message a card shows: the full text when the server sends it, else the short preview.
 * @param {{ text?: string, fullText?: string }} data the notification's data
 * @returns {string}
 */
export const notificationCardText = (data) => {
  const { text, fullText } = data || {};
  if (typeof fullText === 'string' && fullText.length > 0) {
    return fullText;
  }
  return typeof text === 'string' ? text : '';
};

/**
 * Up to two initials of a sender's name, for a sender without a picture.
 * @param {string} name
 * @returns {string}
 */
export const notificationInitials = (name) =>
  String(name || '')
    .split(/\s+/)
    .map((word) => (word.match(/[\p{L}\p{N}]/u) || [''])[0])
    .filter(Boolean)
    .slice(0, 2)
    .join('')
    .toUpperCase();

/**
 * The sender's picture as markup, or nothing without one.
 * @param {{ name?: string, profileImageUrl?: string, isBot?: boolean }} sender
 * @param {string} className the picture's class; a bot's gets `--bot` added
 * @returns {string}
 */
export const notificationAvatarMarkup = (sender, className) => {
  if (!sender || !sender.profileImageUrl) {
    return '';
  }
  // A quote in a display name would otherwise close the alt attribute.
  const alt = String(sender.name || '').replace(/"/g, '&quot;');
  const classes = sender.isBot ? `${className} ${className}--bot` : className;
  return `<img class="${classes}" src="${sender.profileImageUrl}" alt="${alt}" />`;
};

/**
 * The avatar of a message card: the sender's picture, or their initials without one.
 * @param {{ name?: string, profileImageUrl?: string, isBot?: boolean }} sender
 * @returns {string}
 */
export const notificationMessageAvatar = (sender) => {
  const picture = notificationAvatarMarkup(sender, MESSAGE_AVATAR_CLASS);
  if (picture) {
    return picture;
  }
  const initials = notificationInitials(sender && sender.name);
  return initials
    ? `<span class="${MESSAGE_AVATAR_CLASS} ${MESSAGE_AVATAR_CLASS}--initials" aria-hidden="true">${initials}</span>`
    : '';
};
