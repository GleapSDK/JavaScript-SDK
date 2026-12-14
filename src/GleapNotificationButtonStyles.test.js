import { describe, it, expect } from 'vitest';
import { notificationButtonStyles } from './GleapNotificationButtonStyles';

describe('notificationButtonStyles', () => {
  it('styles only its own class, in the colours it is given', () => {
    const css = notificationButtonStyles({ backgroundColor: '#ffffff', textColor: '#111111', primaryColor: '#485bff', contrastColor: '#fefefe' });

    expect(css).toContain('#485bff');
    const selectors = css
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('}')
      .map((rule) => rule.split('{')[0].trim())
      .filter((selector) => selector && !selector.startsWith('@'));
    expect(selectors.length).toBeGreaterThan(0);
    for (const selector of selectors) {
      expect(selector).toMatch(/\.gleap-notification-item-button/);
    }
  });
});
