const SVG_NAMESPACE = 'http://www.w3.org/2000/svg';
const HAT_CLASS = 'gleap-holiday-hat';
const ROUND_BUTTON_SELECTOR = '.bb-feedback-button-icon';

/** Where the hat sits: on the top right, tipped to the left while the unread badge takes that corner. */
export const HOLIDAY_HAT_STYLES = `
    .${HAT_CLASS} {
      left: 9px;
      transform: rotate(16deg);
    }

    .bb-feedback-button--has-badge .${HAT_CLASS} {
      left: -4px;
      transform: rotate(-16deg) scaleX(-1);
    }`;

// The launcher positions without a round button to wear the hat, with the strings the Server stores.
const HATLESS_POSITIONS = Object.freeze({
  CLASSIC: 'BUTTON_CLASSIC',
  CLASSIC_LEFT: 'BUTTON_CLASSIC_LEFT',
  CLASSIC_BOTTOM: 'BUTTON_CLASSIC_BOTTOM',
  NONE: 'BUTTON_NONE',
});

// The same drawing the dashboard puts on the project icon.
const HAT_SHAPES = Object.freeze([
  {
    tag: 'path',
    attributes: {
      d: 'M7 30 C9 15 19 5 30 5 C38 5 43 11 44 20 C41 17 37 16 34 17 C36 21 38 26 39 30 Z',
      fill: '#E5343B',
    },
  },
  { tag: 'rect', attributes: { x: '3', y: '27', width: '40', height: '9', rx: '4.5', fill: '#fff' } },
  { tag: 'circle', attributes: { cx: '44', cy: '21', r: '4.5', fill: '#fff' } },
]);

/**
 * Whether the launcher wears the Santa hat for this project's config.
 * @param {object} flowConfig The project's flow config from the Gleap API.
 * @returns {boolean}
 */
export function shouldShowHolidayHat(flowConfig) {
  // The Server sends holiday: true only while the project's switch is on and the season runs.
  if (!flowConfig || flowConfig.holiday !== true) {
    return false;
  }
  return !Object.values(HATLESS_POSITIONS).includes(flowConfig.feedbackButtonPosition);
}

/**
 * Builds the hat for the 48 px round button. HOLIDAY_HAT_STYLES places it on the left or right.
 * @returns {SVGElement}
 */
function createHat() {
  const hat = document.createElementNS(SVG_NAMESPACE, 'svg');
  hat.setAttribute('class', HAT_CLASS);
  hat.setAttribute('aria-hidden', 'true');
  hat.setAttribute('viewBox', '0 0 50 40');
  hat.setAttribute('width', '40');
  hat.setAttribute('height', '32');
  hat.style.position = 'absolute';
  hat.style.top = '-18px';
  hat.style.pointerEvents = 'none';
  hat.style.filter = 'drop-shadow(0px 1px 2px rgba(0, 0, 0, 0.2))';

  HAT_SHAPES.forEach(({ tag, attributes }) => {
    const shape = document.createElementNS(SVG_NAMESPACE, tag);
    Object.keys(attributes).forEach((name) => shape.setAttribute(name, attributes[name]));
    hat.appendChild(shape);
  });
  return hat;
}

/**
 * Adds the Santa hat to the round launcher button, or removes it, to match the config.
 * @param {{ button: HTMLElement | null, flowConfig: object }} options The launcher element and the project's flow config.
 * @returns {void}
 */
export function syncHolidayHat({ button, flowConfig }) {
  if (!button) {
    return;
  }

  const roundButton = button.querySelector(ROUND_BUTTON_SELECTOR);
  const isWanted = shouldShowHolidayHat(flowConfig) && roundButton !== null;
  button.querySelectorAll(`.${HAT_CLASS}`).forEach((hat) => {
    if (!isWanted || hat.parentNode !== roundButton) {
      hat.remove();
    }
  });

  if (isWanted && !roundButton.querySelector(`.${HAT_CLASS}`)) {
    roundButton.appendChild(createHat());
  }
}
