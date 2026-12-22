// Shared localStorage opt-out flag set by Gleap.disableLocalStorage().
// Kept in its own module so storage callers can check it without pulling in the whole SDK.

let localStorageDisabled = false;

/**
 * Sets whether the SDK should avoid reading or writing localStorage.
 * @param {boolean} disabled
 */
export const setGleapLocalStorageDisabled = (disabled) => {
  localStorageDisabled = !!disabled;
};

/**
 * Whether localStorage usage has been disabled for the SDK.
 * @returns {boolean}
 */
export const isGleapLocalStorageDisabled = () => localStorageDisabled;
