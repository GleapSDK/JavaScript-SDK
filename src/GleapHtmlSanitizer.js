// Markup from the dashboard (tours, tooltips, checklists) before it goes into the customer's page:
// everything its editor can write stays, everything that could run code goes.

import { isScriptUrl } from './GleapMessageSecurity';

const HTML_NAMESPACE = 'http://www.w3.org/1999/xhtml';

// Elements that run or load code, and those a browser can read differently the second time it
// parses the markup (raw text, MathML, HTML inside SVG): with those, harmless attribute text can
// turn into a tag.
const REMOVED_ELEMENTS = [
  'script',
  'style',
  'link',
  'meta',
  'base',
  'object',
  'embed',
  'applet',
  'frame',
  'frameset',
  'template',
  'noscript',
  'noembed',
  'noframes',
  'xmp',
  'plaintext',
  'textarea',
  'title',
  'math',
  'foreignobject',
  'desc',
  'use',
  'set',
  'animate',
  'animatemotion',
  'animatetransform',
];

const URL_ATTRIBUTES = ['href', 'xlink:href', 'action', 'formaction', 'src', 'poster'];
const MEDIA_DATA_URL = /^\s*data:(?:image|video|audio)\//i;
const FRAME_URL = /^\s*(?:https?:)?\/\//i;
const CSS_COLOR = /^#?[\w\s(),.%/+-]+$/;

const ESCAPED_CHARACTERS = Object.freeze({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' });

/**
 * Text as markup that shows it literally, for attribute values and plain text.
 * @param {*} text
 * @returns {string}
 */
export const escapeHtml = (text) => String(text ?? '').replace(/[&<>"']/g, (char) => ESCAPED_CHARACTERS[char]);

/**
 * Whether a url may be the source of an image, a video or an audio element.
 * @param {*} url
 * @returns {boolean}
 */
export const isSafeMediaUrl = (url) =>
  typeof url === 'string' && url.trim().length > 0 && (MEDIA_DATA_URL.test(url) || !isScriptUrl(url));

/**
 * The CSS value for a background image: quotes and brackets in the url stay part of the url.
 * @param {*} url
 * @returns {string}
 */
export const cssImage = (url) => (isSafeMediaUrl(url) ? `url(${JSON.stringify(url)})` : 'none');

/**
 * A color for a style sheet or an inline style, or the fallback when it holds more than a color.
 * @param {*} color
 * @param {string} fallback
 * @returns {string}
 */
export const safeCssColor = (color, fallback) => (typeof color === 'string' && CSS_COLOR.test(color) ? color : fallback);

// Names in the markup hide what the browser says about an element: `<input name="attributes">` hides
// its form's attributes, `<img name="body">` the document's body. The prototype has the real ones.
const realGetter = (owner, name) => Object.getOwnPropertyDescriptor(owner.prototype, name).get;

const isAllowedElement = (element) => {
  const name = realGetter(Element, 'localName').call(element).toLowerCase();
  if (name === 'iframe') {
    // Embedded videos: another site's page, never one that inherits this page's origin.
    return element.namespaceURI === HTML_NAMESPACE && FRAME_URL.test(element.getAttribute('src') || '');
  }
  return REMOVED_ELEMENTS.indexOf(name) === -1;
};

const isAllowedAttribute = ({ name, value }) => {
  const attribute = name.toLowerCase();
  if (attribute.indexOf('on') === 0 || attribute === 'srcdoc') {
    return false;
  }
  if (URL_ATTRIBUTES.indexOf(attribute) === -1) {
    return true;
  }
  return attribute === 'src' || attribute === 'poster' ? isSafeMediaUrl(value) : !isScriptUrl(value);
};

/**
 * Removes everything from markup that could run code in the page: scripts, event handlers, script
 * urls and elements that load documents. Formatting, links (gleap: links too), images and embedded
 * videos stay.
 * @param {*} html
 * @returns {string}
 */
export const sanitizeRichHtml = (html) => {
  if (typeof html !== 'string' || html.length === 0) {
    return '';
  }
  try {
    const body = realGetter(Document, 'body').call(new DOMParser().parseFromString(html, 'text/html'));
    body.querySelectorAll('*').forEach((element) => {
      if (!isAllowedElement(element)) {
        element.remove();
        return;
      }
      Array.from(realGetter(Element, 'attributes').call(element)).forEach((attribute) => {
        if (!isAllowedAttribute(attribute)) {
          Element.prototype.removeAttribute.call(element, attribute.name);
        }
      });
    });
    return body.innerHTML;
  } catch (exp) {
    return escapeHtml(html);
  }
};
