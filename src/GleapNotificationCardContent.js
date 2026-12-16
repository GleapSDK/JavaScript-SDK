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

const MARKUP_CHARACTERS = Object.freeze({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' });

/**
 * A message as markup that shows it as plain text: what looks like a tag or an entity in it
 * is displayed, never interpreted.
 * @param {string} text
 * @returns {string}
 */
export const notificationTextMarkup = (text) => String(text || '').replace(/[&<>"']/g, (char) => MARKUP_CHARACTERS[char]);

// A letter or digit of any script, without a Unicode property class in a pattern: the build
// would write such a class out as every range it stands for, in a bundle every page downloads.
// Letters with a case, digits, and the blocks of scripts without one (Hebrew to Hangul); not
// punctuation, symbols or emoji.
const isLetterOrDigit = (char) => {
  if (char.toLowerCase() !== char.toUpperCase() || (char >= '0' && char <= '9')) {
    return true;
  }
  const code = char.codePointAt(0);
  return (code >= 0x0590 && code < 0x2000) || (code >= 0x3040 && code < 0xfe00);
};

/**
 * Up to two initials of a sender's name, for a sender without a picture.
 * @param {string} name
 * @returns {string}
 */
export const notificationInitials = (name) =>
  String(name || '')
    .split(/\s+/)
    .map((word) => Array.from(word).find(isLetterOrDigit) || '')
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
  // A quote or a bracket in the name or the address must not end its attribute.
  const alt = notificationTextMarkup(sender.name);
  const classes = sender.isBot ? `${className} ${className}--bot` : className;
  return `<img class="${classes}" src="${notificationTextMarkup(sender.profileImageUrl)}" alt="${alt}" />`;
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
