// Where the widget fills the screen instead of floating as a window: phones, and phones in
// landscape (short touch screens), where a window would show little more than its header.
export const WIDGET_FULL_SCREEN_MEDIA =
  'only screen and (max-width: 450px), only screen and (orientation: landscape) and (hover: none) and (pointer: coarse) and (max-height: 500px)';

/**
 * Whether the widget is shown full screen on this viewport, by the same query as its CSS.
 * @returns {boolean} true on phones in portrait and landscape.
 */
export const isWidgetFullScreen = () => {
  try {
    return typeof window.matchMedia === 'function' && window.matchMedia(WIDGET_FULL_SCREEN_MEDIA).matches;
  } catch (e) {
    return false;
  }
};
