// What a notification card shows of its message and its sender. Strings only,
// so the notification manager can keep building its cards as markup.

/**
 * The message a card shows: the full text when the server sends it, else the short preview.
 * @param {{ text?: string, fullText?: string }} data the notification's data
 * @returns {string}
 */
export const notificationCardText = (data) => {
  throw new Error('not implemented');
};

/**
 * Up to two initials of a sender's name, for a sender without a picture.
 * @param {string} name
 * @returns {string}
 */
export const notificationInitials = (name) => {
  throw new Error('not implemented');
};

/**
 * The sender's picture as markup, or nothing without one.
 * @param {{ name?: string, profileImageUrl?: string, isBot?: boolean }} sender
 * @param {string} className the picture's class; a bot's gets `--bot` added
 * @returns {string}
 */
export const notificationAvatarMarkup = (sender, className) => {
  throw new Error('not implemented');
};

/**
 * The avatar of a message card: the sender's picture, or their initials without one.
 * @param {{ name?: string, profileImageUrl?: string, isBot?: boolean }} sender
 * @returns {string}
 */
export const notificationMessageAvatar = (sender) => {
  throw new Error('not implemented');
};
