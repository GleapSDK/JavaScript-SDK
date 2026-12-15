The `gleap` package customers embed in their own websites and web apps: plain JavaScript in `src/`,
Babel, webpack, no TypeScript sources; `index.d.ts` is written by hand. The code runs inside pages
we do not own, next to their frameworks and their Content Security Policy, in browsers we do not
choose. A merge to `master` reaches every page that loads `sdk.gleap.io/latest` within minutes and
there is no staging; npm versions stay in use for years. `AGENTS.md` and `.claude/rules/host-page.md`
have the full rules; the items below are the ones to check by name.

### Bugs to look for here

- **Throwing into the page:** a public `Gleap.*` method, an event listener, a timer or a wrapper
  around `fetch`, `XMLHttpRequest` or `console` that can throw for a value that can occur. A
  callback the customer passed must be called inside `try`.
- **Values that are not there:** a config field, a DOM node, `document.body`, `contentWindow` or a
  storage entry read without a guard. The config comes from the Server, so a field can be missing,
  `null` or of a type an older or newer Server sends; an element can be gone because the page
  removed it.
- **Work when the bundle loads:** a request, a layout read, a timer, a listener or a DOM write at
  module level or in a constructor of a singleton. Work starts in `Gleap.initialize` or later.
- **No teardown:** a listener, observer, timer, frame or element that is added and that
  `Gleap.destroy()` does not reach, or that is added again on every config update, soft reload or
  redraw. `updateFeedbackButtonState` and the frame manager run many times per page.
- **Wrappers:** a wrapped `fetch`, `XMLHttpRequest` or `console` that drops `this` or arguments,
  changes the return value, or on stop restores over a wrapper another tool installed since.
- **The page's own code:** a new `window.*` property, a changed built-in prototype, a polyfill, a
  custom element not named `gleap-*` or defined without checking `customElements.get`, CSS that
  reaches the page's elements.
- **Async out of order:** a config, session or frame answer applied after `Gleap.destroy()`, after
  the user was changed by `identify` or `clearIdentity`, or after a newer answer.
- **Browsers:** an API newer than Chrome 80, Firefox 74 or Safari 13.1 used without feature
  detection and a fallback. Babel compiles syntax; nothing adds missing APIs.

### Security here

- **Content Security Policy:** `eval`, `new Function`, a string given to `setTimeout`; a `<script>`
  or `<style>` created without `applyGleapCSPNonce`; a frame written without `bootstrapGleapFrame`;
  styles set through a `style` attribute, `setAttribute('style')` or `cssText` instead of
  `element.style`.
- **HTML sinks:** `innerHTML`, `insertAdjacentHTML`, `outerHTML` or `srcdoc` with text from the
  Server, a message or the page. Only static markup written in the SDK is allowed there.
- **Messages:** a `message` listener that acts before checking `event.source` against the frame or
  the origin with `originMatchesUrl`; `postMessage` with `'*'` that carries data; a message parsed
  outside `try`; a handler that fails on a name it does not know.
- **URLs from data:** a URL from the Server or a message opened or assigned without the url
  handler's `isSafeNavigationUrl` check.
- **Selectors from the dashboard:** `querySelector` with a Server value instead of
  `querySelectorSafe`.
- **Tokens and storage:** an identity token, grant or session hash written to a log, a URL or a
  storage key or cookie not made for it; `localStorage` or `document.cookie` used directly instead
  of the Gleap cache and cookie helpers; a renamed existing key, which signs users out; a write
  that ignores `Gleap.setUseCookies(false)`.
- **Capture:** a screenshot, replay, console or network log path that sends data without the shared
  masking and sanitising (`GleapInputMasking`, `GleapNetworkLogSanitizer`), or that turns masking
  off by default.

### Contracts here

- **Public API:** a removed or renamed `Gleap.*` method, parameter, option key, event, default,
  export field, `gleap-*` element or storage key, or one whose meaning changed. Customers on
  `latest` get it without a deploy of their own, so this is a finding, not a note.
- **Typings:** a method in `index.d.ts` that the runtime does not have, or a signature that no
  longer matches the code.
- **The Messenger:** a message name or field the SDK sends to or reads from the Messenger frame
  that was renamed or removed. The Messenger deploys on its own and old SDK versions keep talking
  to it, so both directions must keep working.
- **New behaviour without an opt-in:** something every project gets because the SDK was updated,
  not because of a dashboard setting or a new call. A missing setting must keep today's behaviour.
- **One customer in code:** a project, organisation or user id, a customer name or a domain in a
  condition.

### Performance here

- **Hot paths:** new work in a scroll, resize, mousemove, mutation or network-log handler that is
  not passive, throttled or bounded; a layout read in a loop; long synchronous work over 50 ms.
- **Unbounded memory:** a log, replay or event buffer without a cap; state per DOM node outside a
  `WeakMap`.
- **Bundle size:** a new runtime dependency or a large static asset. Every customer downloads the
  whole bundle on every page.

### Notes

- A file or function that is already too big and grows (`Gleap.js`, `GleapSession.js`, `UI.js`,
  `GleapFrameManager.js`): the new part belongs in its own module.
- A new default export, a new `index`, `utils` or `helpers` file, or a string literal compared
  where a frozen object of named constants exists.
- A new helper that repeats an existing one from the table in `.claude/rules/code-conventions.md`.
- An API change without its entry in `index.d.ts`, `CHANGELOG.md` or `README.md`.
- New behaviour without a test that would fail if it broke, or a test that asserts only that code
  ran.
- A `console.warn` or `console.error` that can repeat for one cause, or one that does not name
  Gleap.
