// The look of a message's notification card and of the stack's close button.
// No imports: the SDK's main stylesheet (UI.js) reads this, and everything reads UI.js.

/**
 * @typedef {{ backgroundColor: string, textColor: string, metaColor: string, tintColor: string, avatarRadius: number, isDarkMode?: boolean }} NotificationCardLook
 */

/**
 * The close button that floats over the stack's corner.
 * @param {NotificationCardLook} look
 * @returns {string}
 */
const notificationCloseStyles = ({ backgroundColor, textColor, isDarkMode = false }) => `
    /* Floats over the stack's top-right corner instead of taking a row of its
       own above it, so the notifications read as one contained unit. */
    .gleap-notification-close {
      position: absolute;
      top: -8px;
      right: -8px;
      box-sizing: border-box;
      border-radius: 100%;
      width: 21px;
      height: 21px;
      transition: transform 0.2s cubic-bezier(0.4, 0, 0.2, 1);
      background-color: ${backgroundColor};
      border: 1px solid ${isDarkMode ? 'rgba(255, 255, 255, 0.12)' : 'rgba(0, 0, 0, 0.07)'};
      box-shadow: 0px 0px 4px rgba(9, 14, 21, 0.16);
      display: flex;
      justify-content: center;
      align-items: center;
      cursor: pointer;
      visibility: hidden;
      pointer-events: none;
      z-index: 1;
    }

    .gleap-notification-close:hover {
      transform: scale(1.2);
    }

    /* A finger needs more than the 21px circle. */
    .gleap-notification-close::after {
      content: '';
      position: absolute;
      inset: -8px;
    }

    [dir=rtl].gleap-notification-container .gleap-notification-close {
      left: -8px;
      right: initial;
    }

    .gleap-notification-container:hover .gleap-notification-close {
      visibility: visible;
      pointer-events: auto;
      animation-duration: 0.3s;
      animation-fill-mode: both;
      animation-name: bbFadeInOpacity;
    }

    @media only screen and (max-width: 450px) {
      .gleap-notification-close {
        visibility: visible;
        pointer-events: auto;
        animation-duration: 0.3s;
        animation-fill-mode: both;
        animation-name: bbFadeInOpacity;
      }
    }

    .gleap-notification-close svg {
      width: 8px;
      height: 8px;
      object-fit: contain;
      fill: ${textColor};
    }
`;

/**
 * The sender's picture or initials on a message card.
 * @param {NotificationCardLook} look
 * @returns {string}
 */
const notificationAvatarStyles = ({ textColor, tintColor, avatarRadius }) => `
    .gleap-notification-item-avatar {
      width: 32px;
      height: 32px;
      min-width: 32px;
      border-radius: 100%;
      object-fit: cover;
      display: block;
      margin: 5px 10px 0px 0px;
    }

    /* The AI is a product, not a person: a rounded square reads as a logo and
       keeps it distinct from the circular teammate avatars. */
    .gleap-notification-item-avatar--bot {
      border-radius: ${avatarRadius}px;
    }

    .gleap-notification-item-avatar--initials {
      display: flex;
      align-items: center;
      justify-content: center;
      background-color: ${tintColor};
      color: ${textColor};
      font-size: 13px;
      font-weight: 500;
      line-height: 1;
    }

    [dir=rtl] .gleap-notification-item-avatar {
      margin: 5px 0px 0px 10px;
    }
`;

/**
 * The message card's box, text and sender line.
 * @param {NotificationCardLook} look
 * @returns {string}
 */
const notificationMessageStyles = ({ textColor, metaColor }) => `
    .gleap-notification-item-container {
      display: flex;
      align-items: flex-start;
      padding: 12px 14px;
      font-size: 14px;
      line-height: 1.4;
      color: ${textColor};
    }

    /* min-width: 0 so a long unbroken word shrinks the body instead of pushing
       the card past the container. */
    .gleap-notification-item-body {
      display: flex;
      flex-direction: column;
      flex: 1;
      min-width: 0;
    }

    /* The message as written, line breaks included; a very long one scrolls. */
    .gleap-notification-item-content {
      color: ${textColor};
      line-height: 1.4;
      word-wrap: break-word;
      word-break: break-word;
      white-space: pre-line;
      max-height: 300px;
      overflow-y: auto;
      margin-bottom: 3px;
    }

    .gleap-notification-item-meta {
      display: flex;
      align-items: center;
      font-size: 13px;
      line-height: 1.4;
      color: ${metaColor};
      overflow: hidden;
    }

    .gleap-notification-item-meta span {
      line-height: 1.4;
    }

    .gleap-notification-item-sender {
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
    }

    .gleap-notification-item-meta-dot {
      margin: 0px 4px;
    }

    .gleap-notification-item-time {
      white-space: nowrap;
    }
`;

/**
 * The stylesheet rules of the message card, for the SDK's main stylesheet.
 * @param {NotificationCardLook} look
 * @returns {string}
 */
export const notificationCardStyles = (look) =>
  notificationCloseStyles(look) + notificationAvatarStyles(look) + notificationMessageStyles(look);
