/**
 * @vitest-environment jsdom
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cssImage, escapeHtml, isSafeMediaUrl, safeCssColor, sanitizeRichHtml } from './GleapHtmlSanitizer';

describe('sanitizeRichHtml', () => {
  it.each([
    '<p>Hello <strong>world</strong></p>',
    '<h2 style="text-align: center">Title</h2><ul><li>One</li></ul>',
    '<a href="gleap://checklist/6739f47e013864770e120adf">Start the checklist</a>',
    '<a href="/pricing">Pricing</a><a href="mailto:me@example.com">Mail</a><a href="myapp://open">App</a>',
    '<img src="https://cdn.example.com/a.png" alt="A"><img src="data:image/svg+xml,%3Csvg/%3E">',
    '<div class="youtube-video"><iframe src="https://www.youtube.com/embed/x" allowfullscreen=""></iframe></div>',
    '<video src="https://cdn.example.com/a.mp4" controls=""></video>',
    '<svg viewBox="0 0 24 24"><path d="M1 1"></path></svg>',
    '<label><input type="checkbox"><span>Done</span></label>',
  ])('keeps what the dashboard editor writes: %s', (html) => {
    expect(sanitizeRichHtml(html)).toBe(html);
  });

  it.each([
    ['<p>a</p><script>alert(1)</script>', '<p>a</p>'],
    ['<img src="x" onerror="alert(1)">', '<img src="x">'],
    ['<svg onload="alert(1)"></svg>', '<svg></svg>'],
    ['<a href="javascript:alert(1)">a</a>', '<a>a</a>'],
    ['<a href="java\tscript:alert(1)">a</a>', '<a>a</a>'],
    ['<a href="data:text/html,<script>alert(1)</script>">a</a>', '<a>a</a>'],
    ['<svg><a xlink:href="javascript:alert(1)">a</a></svg>', '<svg><a>a</a></svg>'],
    ['<svg><a><animate attributeName="href" values="javascript:alert(1)"></animate>a</a></svg>', '<svg><a>a</a></svg>'],
    ['<iframe src="javascript:alert(1)"></iframe>b', 'b'],
    ['<iframe src="/same-origin"></iframe>b', 'b'],
    ['<iframe src="https://a.example" srcdoc="<script>alert(1)</script>"></iframe>', '<iframe src="https://a.example"></iframe>'],
    ['<form action="javascript:alert(1)"><button formaction="javascript:alert(1)">b</button></form>', '<form><button>b</button></form>'],
    ['<object data="https://a.example/x"></object><embed src="https://a.example/x">c', 'c'],
    ['<meta http-equiv="refresh" content="0;url=https://a.example"><base href="https://a.example/">d', 'd'],
    ['<template><img src="x" onerror="alert(1)"></template>e', 'e'],
  ])('takes the code out of %s', (html, expected) => {
    expect(sanitizeRichHtml(html)).toBe(expected);
  });

  // Markup that is harmless when parsed once and turns into an element when it is parsed again.
  it.each([
    '<noscript><p title="</noscript><img src=x onerror=alert(1)>"></noscript>',
    '<noembed><p title="</noembed><img src=x onerror=alert(1)>"></noembed>',
    '<svg><style><a title="</style><img src=x onerror=alert(1)>"></style></svg>',
    '<svg><title><a title="</title><img src=x onerror=alert(1)>"></title></svg>',
    '<math><mtext><table><mglyph><style><!--</style><img title="--&gt;&lt;img src=x onerror=alert(1)&gt;">',
    '<svg><iframe src="https://a.example"><a title="</iframe><img src=x onerror=alert(1)>"></iframe></svg>',
  ])('leaves nothing to run in %s', (html) => {
    const element = document.createElement('div');
    element.innerHTML = sanitizeRichHtml(html);
    element.innerHTML = element.innerHTML;

    expect(element.querySelector('[onerror], script, style')).toBe(null);
  });

  describe('with names that hide what a browser says about an element', () => {
    // As browsers do, unlike jsdom: a form's named fields hide the form's own properties, a named
    // image or form hides the document's.
    const hide = (target, element) => Object.defineProperty(target, element.getAttribute('name'), { value: element });

    beforeEach(() => {
      const { parseFromString } = DOMParser.prototype;
      vi.spyOn(DOMParser.prototype, 'parseFromString').mockImplementation(function (...args) {
        const page = parseFromString.apply(this, args);
        page.querySelectorAll('form input[name]').forEach((input) => hide(input.closest('form'), input));
        page.querySelectorAll('img[name], form[name]').forEach((element) => hide(page, element));
        return page;
      });
    });

    afterEach(() => {
      vi.restoreAllMocks();
    });

    it.each(['attributes', 'localName', 'removeAttribute', 'getAttribute'])('cleans a form with a field named %s', (name) => {
      expect(
        sanitizeRichHtml(`<form onmouseover="run()" action="javascript:run()" class="a"><input name="${name}"></form>`)
      ).toBe(`<form class="a"><input name="${name}"></form>`);
    });

    it.each(['img', 'form'])('cleans the whole text when it has a tag %s named body', (tag) => {
      const cleaned = sanitizeRichHtml(`<p onclick="run()">Text</p><${tag} name="body" onclick="run()">`);
      expect(cleaned).toContain('<p>Text</p>');
      expect(cleaned).not.toContain('onclick');
    });
  });

  it('turns anything but text into nothing', () => {
    expect(sanitizeRichHtml(undefined)).toBe('');
    expect(sanitizeRichHtml({})).toBe('');
  });
});

describe('isSafeMediaUrl', () => {
  it.each(['https://a.example/a.png', '/a.png', 'blob:https://a.example/1', 'data:image/png;base64,iVBO', 'capacitor://localhost/a.png'])(
    'allows %s',
    (url) => expect(isSafeMediaUrl(url)).toBe(true)
  );

  it.each(['javascript:alert(1)', 'data:text/html,<script>alert(1)</script>', '', undefined])('refuses %s', (url) =>
    expect(isSafeMediaUrl(url)).toBe(false)
  );
});

describe('escapeHtml', () => {
  it('shows markup as text', () => {
    expect(escapeHtml(`<b title="a">'&`)).toBe('&lt;b title=&quot;a&quot;&gt;&#39;&amp;');
    expect(escapeHtml(undefined)).toBe('');
  });
});

describe('safeCssColor', () => {
  it.each(['#485BFF', 'red', 'rgba(10, 20, 30, 0.5)', 'hsl(120deg 50% 50% / 0.4)', 'oklch(60% 0.2 250)', 'var(--brand)'])(
    'keeps %s',
    (color) => expect(safeCssColor(color, '#000')).toBe(color)
  );

  it.each(['red; background: url(https://a.example)', '"><script>', 'red}', undefined])('replaces %s', (color) =>
    expect(safeCssColor(color, '#000')).toBe('#000')
  );
});

describe('cssImage', () => {
  it.each([
    ["https://cdn.example.com/o'neil.png?x=(1)", `url("https://cdn.example.com/o'neil.png?x=(1)")`],
    ['https://a.example/a"); color: red; x: url("b', 'url("https://a.example/a\\"); color: red; x: url(\\"b")'],
    ['javascript:alert(1)', 'none'],
    [undefined, 'none'],
  ])('keeps %s inside the url', (url, css) => expect(cssImage(url)).toBe(css));
});
