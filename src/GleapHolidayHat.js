/**
 * Whether the launcher wears the Santa hat for this project's config.
 * @param {object} flowConfig The project's flow config from the Gleap API.
 * @returns {boolean}
 */
export function shouldShowHolidayHat(flowConfig) {
  throw new Error('not implemented');
}

/**
 * Adds the Santa hat to the round launcher button, or removes it, to match the config.
 * @param {{ button: HTMLElement | null, flowConfig: object }} options The launcher element and the project's flow config.
 * @returns {void}
 */
export function syncHolidayHat({ button, flowConfig }) {
  throw new Error('not implemented');
}
