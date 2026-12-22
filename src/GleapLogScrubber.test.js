import { describe, expect, it } from 'vitest';
import { scrubLogText } from './GleapLogScrubber';

// The same cases hold in every Gleap SDK: a line must not be masked on one platform and leak on another.
const CASES = [
  ['Cookie: sid=abc123; refresh=SECRET2', 'Cookie: [REDACTED]'],
  ['Set-Cookie: sid=abc123; Path=/; HttpOnly\nnext line', 'Set-Cookie: [REDACTED]\nnext line'],
  ['{"cookie":"sid=abc123","a":1}', '{"cookie":"[REDACTED]","a":1}'],
  ['{"set-cookie":["sid=abc123; Path=/"],"a":1}', '{"set-cookie":[REDACTED],"a":1}'],
  ['{"x-api-key":"abc123"}', '{"x-api-key":"[REDACTED]"}'],
  ['{"password":"my secret pass"}', '{"password":"[REDACTED]"}'],
  ['{"password":"pa\\"ss","a":1}', '{"password":"[REDACTED]","a":1}'],
  ['{"password":"cut off he', '{"password":"[REDACTED]"'],
  ['{\\"password\\":\\"hunter2\\",\\"a\\":1}', '{\\"password\\":\\"[REDACTED]\\",\\"a\\":1}'],
  ["{password: 'hunter2', a: 1}", "{password: '[REDACTED]', a: 1}"],
  ['db_password=hunter2 ok', 'db_password=[REDACTED] ok'],
  ['newPassword: hunter2', 'newPassword: [REDACTED]'],
  ['accessToken=abc.def', 'accessToken=[REDACTED]'],
  ['clientSecret: abc', 'clientSecret: [REDACTED]'],
  ['GET https://a.com/x?token=abc123&tab=1', 'GET https://a.com/x?token=[REDACTED]&tab=1'],
  ['https://a.com/cb#access_token=abc&state=1', 'https://a.com/cb#access_token=[REDACTED]&state=1'],
  ['postgres://user:pass@db/x', 'postgres://***@db/x'],
  ['Authorization: Bearer abcdefgh1234', 'Authorization: [REDACTED]'],
  [
    "curl -H 'Authorization: Bearer abcdefgh1234' -H 'Accept: json'",
    "curl -H 'Authorization: [REDACTED]' -H 'Accept: json'",
  ],
  ['{authorization: "Basic dXNlcjpwYXNz"}', '{authorization: "[REDACTED]"}'],
  ['using bearer abcdefgh1234 now', 'using bearer [REDACTED] now'],
  ['sent Basic dXNlcjpwYXNz', 'sent Basic [REDACTED]'],
  ['jwt eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxMjMifQ.abc-DEF_1 end', 'jwt [REDACTED] end'],
  ['-----BEGIN RSA PRIVATE KEY-----\nMIIabc\n-----END RSA PRIVATE KEY----- after', '[REDACTED] after'],
  ['Basic information is required', 'Basic information is required'],
  ['Bearer authentication failed.', 'Bearer authentication failed.'],
  ['password: undefined', 'password: undefined'],
  ['{"hasPassword":true,"password":null}', '{"hasPassword":true,"password":null}'],
  ['{"password":["must be 8 characters"]}', '{"password":["must be 8 characters"]}'],
  ['secretary: Bob, token count: 5', 'secretary: Bob, token count: 5'],
  ['mail me@example.com, see https://a.com/p@2x.png?q=1#top', 'mail me@example.com, see https://a.com/p@2x.png?q=1#top'],
  ['', ''],
];

describe('scrubLogText', () => {
  it.each(CASES)('turns %j into %j', (line, expected) => {
    expect(scrubLogText(line)).toBe(expected);
  });

  it.each(CASES)('leaves an already masked line alone: %j', (line, expected) => {
    expect(scrubLogText(expected)).toBe(expected);
  });

  it('returns values that are not text as they are', () => {
    expect(scrubLogText(undefined)).toBe(undefined);
    expect(scrubLogText(null)).toBe(null);
  });

  it.each([
    ['an unclosed quote', 'password="' + 'a\\'.repeat(60000)],
    ['spaces after a key', 'password' + ' '.repeat(120000)],
    ['many schemes', 'Bearer '.repeat(20000)],
    ['many key beginnings', '-----BEGIN PRIVATE KEY-----'.repeat(5000)],
    ['a long token without a digit', 'Bearer ' + 'a'.repeat(120000)],
  ])('stays fast for %s', (label, line) => {
    const start = performance.now();
    scrubLogText(line);
    expect(performance.now() - start).toBeLessThan(500);
  });
});
