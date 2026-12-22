// Masks credentials in console log lines before they are buffered. The patterns run on every
// console call of the page, so each of them reads the text once and never backtracks over it.

import { REDACTED_VALUE } from './GleapNetworkLogSanitizer';

const SECRET_KEYS = [
  'api[_-]?key',
  'api[_-]?token',
  'access[_-]?token',
  'id[_-]?token',
  'refresh[_-]?token',
  'auth[_-]?token',
  'session[_-]?token',
  'csrf[_-]?token',
  'xsrf[_-]?token',
  'security[_-]?token',
  'client[_-]?secret',
  'private[_-]?key',
  'gleap-hash',
  'gleap-grant',
  'x-file-session',
  'passwd',
  'password',
  'secret',
].join('|');

const URL_PARAMS =
  'token|access_token|id_token|refresh_token|api_key|apikey|password|secret|jwt|x-amz-security-token|x-amz-signature|sig';

// `"key":`, `key=` and the escaped `\"key\":` of JSON inside JSON. A bare literal stays readable:
// "password: undefined" is a hint for the developer and no credential. Swift prints an optional as
// `Optional("...")`: the wrapper stays, the value in its quotes is masked.
const SEPARATOR =
  '(\\\\?["\']?\\s*[:=]\\s*(?:Optional\\((?=\\\\?["\']))?)' +
  '(?!\\\\?["\']?(?:undefined|null|true|false|nil|none|nan)\\b)';

// The closing quote is optional: a line cut at the length limit can end inside a value.
const QUOTED_VALUE = '"(?:\\\\.|[^"\\\\\\r\\n])*"?|\'(?:\\\\.|[^\'\\\\\\r\\n])*\'?|\\\\"[^"\\\\\\r\\n]*(?:\\\\")?';

const BARE_VALUE = '[^\\s"\'&,;}\\])\\[{\\\\]+';

// "token" alone also names parser tokens and counts, and "Failed to get token: IOException" is no
// credential: its value is masked from 6 characters with a digit, in quotes also from 16 characters
// without one. An address stays readable.
const TOKEN_CHAR = '[A-Za-z0-9._~+/=:|%-]';
const LOOKS_LIKE_TOKEN =
  '(?!\\\\?["\']?https?://)' +
  `(?=\\\\?["']${TOKEN_CHAR}{16}|\\\\?["']?(?=${TOKEN_CHAR}{6})${TOKEN_CHAR}{0,63}[0-9])`;

const PRIVATE_KEY_PATTERN = /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?(?:-----END [A-Z ]*PRIVATE KEY-----|$)/g;
const URL_USERINFO_PATTERN = /(:\/\/)[^\s/?#@"'\\]+@/g;
const URL_PARAM_PATTERN = new RegExp('([?&#](?:' + URL_PARAMS + ')=)[^&#\\s"\'<>\\\\]+', 'gi');
// Cookies and authorization values contain spaces, commas and semicolons: masked up to the line's end.
const HEADER_PATTERN = new RegExp(
  '(authorization|cookie)' + SEPARATOR + '(' + QUOTED_VALUE + '|\\[[^\\]\\r\\n]*\\]?|[^\\r\\n"\'}\\]\\[\\\\]+)',
  'gi'
);
const KEY_VALUE_PATTERN = new RegExp(
  '(' + SECRET_KEYS + ')' + SEPARATOR + '(' + QUOTED_VALUE + '|' + BARE_VALUE + ')',
  'gi'
);
const TOKEN_PATTERN = new RegExp(
  '((?:^|[^A-Za-z0-9_-])token)' + SEPARATOR + LOOKS_LIKE_TOKEN + '(' + QUOTED_VALUE + '|' + BARE_VALUE + ')',
  'gi'
);
const JWT_PATTERN = /(^|[^A-Za-z0-9_-])eyJ[A-Za-z0-9_-]{4,}\.eyJ[A-Za-z0-9_-]{4,}(?:\.[A-Za-z0-9_-]*)?/g;
// The lookahead asks for a digit or mixed case, so "Basic information" stays text.
const AUTH_SCHEME_PATTERN =
  /\b(Bearer|bearer|BEARER|Basic|basic|BASIC)(\s+)(?=[A-Za-z.+/~-]*(?:[0-9_=]|[a-z][A-Z]))[A-Za-z0-9._~+/=-]{8,}/g;

// quality-allow params: String.replace calls it with the match and its groups
const maskKeyedValue = (match, key, separator, value) => {
  let quote = '';
  if (value.startsWith('\\"')) {
    quote = '\\"';
  } else if (value.charAt(0) === '"' || value.charAt(0) === "'") {
    quote = value.charAt(0);
  }
  return key + separator + quote + REDACTED_VALUE + quote;
};

/**
 * Masks credentials in a log line: authorization and cookie headers, passwords, tokens, API keys
 * and secrets by their key, secret URL params, URL credentials, JWTs and private keys.
 * @param {string} text
 * @returns {string}
 */
export const scrubLogText = (text) => {
  if (typeof text !== 'string' || text.length === 0) {
    return text;
  }

  return text
    .replace(PRIVATE_KEY_PATTERN, REDACTED_VALUE)
    .replace(URL_USERINFO_PATTERN, '$1***@')
    .replace(URL_PARAM_PATTERN, '$1' + REDACTED_VALUE)
    .replace(HEADER_PATTERN, maskKeyedValue)
    .replace(KEY_VALUE_PATTERN, maskKeyedValue)
    .replace(TOKEN_PATTERN, maskKeyedValue)
    .replace(JWT_PATTERN, '$1' + REDACTED_VALUE)
    .replace(AUTH_SCHEME_PATTERN, '$1$2' + REDACTED_VALUE);
};
