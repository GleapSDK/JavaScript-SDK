/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it } from 'vitest';
import { shouldShowHolidayHat, syncHolidayHat } from './GleapHolidayHat';

const HAT = '.gleap-holiday-hat';

function makeLauncher() {
  const button = document.createElement('div');
  button.className = 'bb-feedback-button';
  const icon = document.createElement('div');
  icon.className = 'bb-feedback-button-icon';
  button.appendChild(icon);
  document.body.appendChild(button);
  return { button, icon };
}

afterEach(() => {
  document.body.replaceChildren();
});

describe('shouldShowHolidayHat', () => {
  it('is on for a decorated project with the round launcher', () => {
    expect(shouldShowHolidayHat({ holiday: true, feedbackButtonPosition: 'BOTTOM_RIGHT' })).toBe(true);
    expect(shouldShowHolidayHat({ holiday: true, feedbackButtonPosition: 'BOTTOM_LEFT' })).toBe(true);
    expect(shouldShowHolidayHat({ holiday: true })).toBe(true);
  });

  it('is off unless the server sent holiday: true', () => {
    expect(shouldShowHolidayHat({ feedbackButtonPosition: 'BOTTOM_RIGHT' })).toBe(false);
    expect(shouldShowHolidayHat({ holiday: false })).toBe(false);
    expect(shouldShowHolidayHat({ holiday: 'true' })).toBe(false);
    expect(shouldShowHolidayHat({ holiday: 1 })).toBe(false);
    expect(shouldShowHolidayHat(null)).toBe(false);
    expect(shouldShowHolidayHat(undefined)).toBe(false);
  });

  it('is off for the classic side tab and the hidden launcher', () => {
    for (const feedbackButtonPosition of ['BUTTON_CLASSIC', 'BUTTON_CLASSIC_LEFT', 'BUTTON_CLASSIC_BOTTOM', 'BUTTON_NONE']) {
      expect(shouldShowHolidayHat({ holiday: true, feedbackButtonPosition })).toBe(false);
    }
  });
});

describe('syncHolidayHat', () => {
  it('puts one hat inside the round button of a decorated project', () => {
    const { button, icon } = makeLauncher();

    syncHolidayHat({ button, flowConfig: { holiday: true } });

    expect(button.querySelectorAll(HAT)).toHaveLength(1);
    expect(icon.querySelector(HAT)).not.toBeNull();
  });

  it('keeps the hat out of the way of clicks and screen readers', () => {
    const { button } = makeLauncher();

    syncHolidayHat({ button, flowConfig: { holiday: true } });

    const hat = button.querySelector(HAT);
    expect(hat.getAttribute('aria-hidden')).toBe('true');
    expect(hat.style.pointerEvents).toBe('none');
    expect(hat.style.position).toBe('absolute');
  });

  it('draws nothing for a project that is not decorated', () => {
    const { button } = makeLauncher();

    syncHolidayHat({ button, flowConfig: {} });

    expect(button.querySelector(HAT)).toBeNull();
  });

  it('stays at one hat when it runs again', () => {
    const { button } = makeLauncher();

    syncHolidayHat({ button, flowConfig: { holiday: true } });
    syncHolidayHat({ button, flowConfig: { holiday: true } });

    expect(button.querySelectorAll(HAT)).toHaveLength(1);
  });

  it('takes the hat off when the project is no longer decorated', () => {
    const { button } = makeLauncher();
    syncHolidayHat({ button, flowConfig: { holiday: true } });

    syncHolidayHat({ button, flowConfig: { holiday: false } });

    expect(button.querySelector(HAT)).toBeNull();
  });

  it('takes the hat off when the launcher becomes the classic side tab', () => {
    const { button } = makeLauncher();
    syncHolidayHat({ button, flowConfig: { holiday: true } });

    syncHolidayHat({ button, flowConfig: { holiday: true, feedbackButtonPosition: 'BUTTON_CLASSIC' } });

    expect(button.querySelector(HAT)).toBeNull();
  });

  it('puts the hat back after the button icon was redrawn', () => {
    const { button } = makeLauncher();
    syncHolidayHat({ button, flowConfig: { holiday: true } });
    const redrawn = document.createElement('div');
    redrawn.className = 'bb-feedback-button-icon';
    button.replaceChildren(redrawn);

    syncHolidayHat({ button, flowConfig: { holiday: true } });

    expect(redrawn.querySelectorAll(HAT)).toHaveLength(1);
  });

  it('leaves the rest of the button as it was', () => {
    const { button, icon } = makeLauncher();
    const logo = document.createElement('img');
    logo.className = 'bb-logo-logo';
    icon.appendChild(logo);

    syncHolidayHat({ button, flowConfig: { holiday: true, buttonLogo: 'https://example.test/logo.png' } });

    expect(icon.querySelector('.bb-logo-logo')).toBe(logo);
    expect(icon.querySelector(HAT)).not.toBeNull();
  });

  it('does nothing without a launcher or without a round button in it', () => {
    const empty = document.createElement('div');

    expect(() => syncHolidayHat({ button: null, flowConfig: { holiday: true } })).not.toThrow();
    expect(() => syncHolidayHat({ button: empty, flowConfig: { holiday: true } })).not.toThrow();
    expect(empty.querySelector(HAT)).toBeNull();
  });
});
