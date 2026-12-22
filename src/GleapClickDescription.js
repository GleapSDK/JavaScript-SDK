import { isInsidePrivateElement, isPrivateElement } from './GleapInputMasking';

const MAX_TEXT_LENGTH = 40;

// Their text is code or something the user typed.
const TEXT_FREE_ELEMENTS = ['script', 'style', 'template', 'noscript', 'textarea'];

// Reads text nodes only until there is enough: a click on a page's container must not collect the
// whole page's text, nor force a layout as innerText does.
const readableText = (element, options) => {
  let text = '';
  const read = (node) => {
    if (TEXT_FREE_ELEMENTS.indexOf(node.localName) !== -1 || isPrivateElement(node, options)) {
      return;
    }
    for (let child = node.firstChild; child && text.length <= MAX_TEXT_LENGTH; child = child.nextSibling) {
      if (child.nodeType === 3) {
        text += child.nodeValue.replace(/\s+/g, ' ');
      } else if (child.nodeType === 1) {
        read(child);
      }
    }
  };
  read(element);
  return text.trim();
};

const attributeText = (element, name) => {
  const value = element.getAttribute ? element.getAttribute(name) : null;
  return value ? ` ${name}="${value}"` : '';
};

/**
 * One line for the activity log about a clicked element: `<button id="save">Save</button>`. Text
 * that screenshots and replays mask is left out here too.
 * @param {Element} element
 * @param {object} [options] The site's Gleap.setReplayOptions.
 * @returns {string}
 */
export const describeClickedElement = (element, options) => {
  const tag = (element.tagName || '').toLowerCase();
  let text = isInsidePrivateElement(element, options) ? '' : readableText(element, options);
  if (text.length > MAX_TEXT_LENGTH) {
    text = text.slice(0, MAX_TEXT_LENGTH) + '...';
  }
  return `<${tag}${attributeText(element, 'id')}${attributeText(element, 'class')}>${text}</${tag}>`;
};
