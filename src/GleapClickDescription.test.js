/**
 * @vitest-environment jsdom
 */
import { describe, expect, it } from 'vitest';
import { describeClickedElement } from './GleapClickDescription';

const describeClick = (html, selector, options) => {
  document.body.innerHTML = html;
  return describeClickedElement(document.querySelector(selector), options);
};

describe('describeClickedElement', () => {
  it('names the element with its id, class and text', () => {
    expect(describeClick('<button id="ok" class="big red">Save\n   <b>now</b></button>', 'button')).toBe(
      '<button id="ok" class="big red">Save now</button>'
    );
  });

  it('cuts long text and does not collect the whole page', () => {
    const html = `<main>${'<p>0123456789</p>'.repeat(20)}</main>`;
    expect(describeClick(html, 'main')).toBe(`<main>${'0123456789'.repeat(4)}...</main>`);
  });

  it.each([
    ['a mask marker', '<div class="rr-mask"><b>4111 1111</b></div>', 'b', undefined],
    ['a blocked element', '<div class="rr-block"><b>4111 1111</b></div>', 'b', undefined],
    ["the site's own mask class", '<div class="card"><b>4111 1111</b></div>', 'b', { maskTextClass: 'card' }],
    ["the site's own mask selector", '<div data-private><b>4111 1111</b></div>', 'b', { maskTextSelector: '[data-private]' }],
  ])('leaves out the text inside %s', (label, html, selector, options) => {
    expect(describeClick(html, selector, options)).toBe('<b></b>');
  });

  it('leaves out private text when something around it is clicked', () => {
    expect(describeClick('<section>Card <i class="rr-mask">4111</i> ok</section>', 'section')).toBe('<section>Card  ok</section>');
  });

  it('leaves out what the user typed and the code of the page', () => {
    expect(describeClick('<textarea>my secret</textarea>', 'textarea')).toBe('<textarea></textarea>');
    expect(describeClick('<div>a<script>let b;</script><style>c{}</style></div>', 'div')).toBe('<div>a</div>');
  });
});
