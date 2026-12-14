// The look of the reply buttons under a notification card. No imports: the
// SDK's main stylesheet (UI.js) reads this, and everything reads UI.js.

export const NOTIFICATION_BUTTON_ROW_CLASS = 'gleap-notification-item-buttons';
export const NOTIFICATION_BUTTON_CLASS = 'gleap-notification-item-button';

/**
 * The stylesheet rules of the button row, for the SDK's main stylesheet.
 * @param {{ backgroundColor: string, textColor: string, primaryColor: string, contrastColor: string, radius?: number, isDarkMode?: boolean }} colors
 * @returns {string}
 */
export const notificationButtonStyles = (colors) => {
  const { backgroundColor, textColor, primaryColor, contrastColor, radius = 999, isDarkMode = false } = colors;
  return `
    /* Sits under the card's box, inside the card element, so a stack measures
       and moves the two as one. */
    .${NOTIFICATION_BUTTON_ROW_CLASS} {
      display: flex;
      flex-wrap: wrap;
      justify-content: flex-end;
      gap: 8px;
      margin: -4px 0px 12px 0px;
    }

    .gleap-notification-container--left .${NOTIFICATION_BUTTON_ROW_CLASS} {
      justify-content: flex-start;
    }

    .${NOTIFICATION_BUTTON_CLASS} {
      appearance: none;
      -webkit-appearance: none;
      box-sizing: border-box;
      max-width: 100%;
      margin: 0px;
      padding: 7px 14px;
      border: 1px solid ${isDarkMode ? 'rgba(255, 255, 255, 0.1)' : 'rgba(0, 0, 0, 0.04)'};
      border-radius: ${radius}px;
      background-color: ${backgroundColor};
      color: ${textColor};
      font-family: inherit;
      font-size: 14px;
      font-weight: 500;
      line-height: 20px;
      white-space: nowrap;
      overflow: hidden;
      text-overflow: ellipsis;
      cursor: pointer;
      box-shadow: 0px 2px 6px rgba(0, 0, 0, 0.04), 0px 6px 18px rgba(0, 0, 0, 0.08);
      transition: background-color 0.15s ease-out, color 0.15s ease-out, border-color 0.15s ease-out;
      -webkit-tap-highlight-color: transparent;
    }

    .${NOTIFICATION_BUTTON_CLASS}:hover:not(:disabled) {
      background-color: ${primaryColor};
      border-color: ${primaryColor};
      color: ${contrastColor};
    }

    .${NOTIFICATION_BUTTON_CLASS}:disabled {
      opacity: 0.6;
      cursor: default;
    }
  `;
};
