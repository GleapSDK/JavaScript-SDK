import { describe, it, expect } from 'vitest';
import { notificationCardStyles } from './GleapNotificationCardStyles';

describe('notificationCardStyles', () => {
  it('styles only the notification card, in the colours it is given', () => {
    const css = notificationCardStyles({
      backgroundColor: '#ffffff',
      textColor: '#14161a',
      metaColor: '#6c6f74',
      tintColor: '#f3f3f3',
      avatarRadius: 11,
    });

    expect(css).toContain('#14161a');
    expect(css).toContain('#6c6f74');
    expect(css).not.toContain('undefined');
    const selectors = css
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('}')
      .map((rule) => rule.split('{').slice(-2)[0].trim())
      .filter((selector) => selector && !selector.startsWith('@'));
    expect(selectors.length).toBeGreaterThan(10);
    for (const selector of selectors) {
      expect(selector).toMatch(/\.gleap-notification-/);
    }
  });
});
