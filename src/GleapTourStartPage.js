// Where a product tour starts: on the page the person is on, or after a navigation to the tour's start page.

const TOUR_PARAM = 'gleap_tour';
const TOUR_DELAY_PARAM = 'gleap_tour_delay';

// "/home/" and "/home" are the same page.
const pagePath = (url) => url.pathname.replace(/\/+$/, '') || '/';

const isSamePage = (start, current) => {
  if (start.origin !== current.origin || pagePath(start) !== pagePath(current)) {
    return false;
  }
  // The start URL's own query (?view=list) and hash (#board) are part of the page it names.
  for (const [key, value] of start.searchParams) {
    if (current.searchParams.get(key) !== value) {
      return false;
    }
  }
  return !start.hash || start.hash === current.hash;
};

/**
 * Whether the person already is on a tour's start page, so the tour can start without a navigation.
 * @param {string} startURL the tour's start page, absolute or relative to the current page
 * @param {string} currentHref the current page, window.location.href
 * @returns {boolean}
 */
export const isTourStartPage = (startURL, currentHref) => {
  if (typeof startURL !== 'string' || typeof currentHref !== 'string') {
    return false;
  }
  try {
    return isSamePage(new URL(startURL, currentHref), new URL(currentHref));
  } catch (exp) {
    return false;
  }
};

/**
 * The tour a link starts when it points at the page the person is on. Opening such a link would
 * only reload the page to start the tour there.
 * @param {string} url the link, with the gleap_tour query param
 * @param {string} currentHref the current page, window.location.href
 * @returns {string|null} the tour id, or null when the link leads elsewhere or starts no tour
 */
export const tourOfSamePageLink = (url, currentHref) => {
  if (typeof url !== 'string' || typeof currentHref !== 'string') {
    return null;
  }
  try {
    const target = new URL(url, currentHref);
    const tourId = target.searchParams.get(TOUR_PARAM);
    if (!tourId) {
      return null;
    }
    target.searchParams.delete(TOUR_PARAM);
    target.searchParams.delete(TOUR_DELAY_PARAM);
    return isSamePage(target, new URL(currentHref)) ? tourId : null;
  } catch (exp) {
    return null;
  }
};

/**
 * Opens the link of a frame's "open-url" message. A tour link for the current page starts the tour in place.
 * @param {{data: string, newTab?: boolean}} message the frame's message: the link, and whether it opens in a new tab
 * @param {object} handlers
 * @param {function(string, boolean): void} handlers.openUrl the url handler, for every other link
 * @param {function(string): void} handlers.startTour starts a product tour by id
 * @returns {void}
 */
export const openFrameLink = (message, { openUrl, startTour }) => {
  const newTab = message.newTab ? true : false;
  const tourId = newTab || typeof window === 'undefined' ? null : tourOfSamePageLink(message.data, window.location.href);
  if (tourId) {
    startTour(tourId);
    return;
  }
  openUrl(message.data, newTab);
};
