import { describe, it, expect } from 'vitest';
import {
  notificationAvatarMarkup,
  notificationCardText,
  notificationInitials,
  notificationMessageAvatar,
  notificationTextMarkup,
} from './GleapNotificationCardContent';

describe('notificationCardText', () => {
  it('shows the full text when the server sends it', () => {
    expect(notificationCardText({ text: 'Hi there, our team is...', fullText: 'Hi there,\nour team is here.' })).toBe(
      'Hi there,\nour team is here.'
    );
  });

  it('falls back to the short preview of an older server', () => {
    expect(notificationCardText({ text: 'Hi there' })).toBe('Hi there');
    expect(notificationCardText({ text: 'Hi there', fullText: '' })).toBe('Hi there');
    expect(notificationCardText({ text: 'Hi there', fullText: { en: 'x' } })).toBe('Hi there');
  });

  it('is empty without a message', () => {
    expect(notificationCardText({})).toBe('');
    expect(notificationCardText(undefined)).toBe('');
  });
});

describe('notificationTextMarkup', () => {
  it('turns what could be markup into text', () => {
    expect(notificationTextMarkup('<img src="x" onerror=\'boom()\'> Tom & Jerry')).toBe(
      '&lt;img src=&quot;x&quot; onerror=&#39;boom()&#39;&gt; Tom &amp; Jerry'
    );
  });

  it('keeps plain text, line breaks and emoji as they are', () => {
    expect(notificationTextMarkup('Hi there 👋\nSecond line')).toBe('Hi there 👋\nSecond line');
    expect(notificationTextMarkup(undefined)).toBe('');
  });
});

describe('notificationInitials of other scripts', () => {
  it('takes letters without a case and skips symbols and emoji', () => {
    expect(notificationInitials('李 雷')).toBe('李雷');
    expect(notificationInitials('محمد علي')).toBe('مع');
    expect(notificationInitials('🚀 Lukas')).toBe('L');
    expect(notificationInitials('7 Eleven')).toBe('7E');
  });
});

describe('notificationInitials', () => {
  it('takes the first letters of the first two words', () => {
    expect(notificationInitials('Katie Supporté')).toBe('KS');
    expect(notificationInitials('élodie de la tour')).toBe('ÉD');
    expect(notificationInitials('lukas')).toBe('L');
  });

  it('is empty for a name without letters or digits', () => {
    expect(notificationInitials('  ')).toBe('');
    expect(notificationInitials('<b>')).toBe('B');
    expect(notificationInitials('"> <')).toBe('');
    expect(notificationInitials(undefined)).toBe('');
  });
});

describe('notificationAvatarMarkup', () => {
  it('draws the picture with the class it is given', () => {
    expect(notificationAvatarMarkup({ name: 'Katie', profileImageUrl: 'https://img.test/k.png' }, 'avatar')).toBe(
      '<img class="avatar" src="https://img.test/k.png" alt="Katie" />'
    );
  });

  it('marks a bot and keeps a quote in the name inside the alt text', () => {
    expect(
      notificationAvatarMarkup({ name: 'Kai "the" bot', profileImageUrl: 'https://img.test/kai.png', isBot: true }, 'avatar')
    ).toBe('<img class="avatar avatar--bot" src="https://img.test/kai.png" alt="Kai &quot;the&quot; bot" />');
  });

  it('draws nothing without a picture', () => {
    expect(notificationAvatarMarkup({ name: 'Katie' }, 'avatar')).toBe('');
    expect(notificationAvatarMarkup(undefined, 'avatar')).toBe('');
  });
});

describe('notificationMessageAvatar', () => {
  it('draws the picture of a sender who has one', () => {
    expect(notificationMessageAvatar({ name: 'Katie', profileImageUrl: 'https://img.test/k.png' })).toBe(
      '<img class="gleap-notification-item-avatar" src="https://img.test/k.png" alt="Katie" />'
    );
  });

  it('draws the initials of a sender without a picture', () => {
    expect(notificationMessageAvatar({ name: 'Katie Supporté' })).toBe(
      '<span class="gleap-notification-item-avatar gleap-notification-item-avatar--initials" aria-hidden="true">KS</span>'
    );
  });

  it('draws nothing without a sender or a usable name', () => {
    expect(notificationMessageAvatar(undefined)).toBe('');
    expect(notificationMessageAvatar({ name: '  ' })).toBe('');
  });
});
