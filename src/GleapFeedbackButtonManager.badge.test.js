/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ isOpened: false }));

// The real ./Gleap pulls in the whole SDK; the launcher reads only these managers.
vi.mock('./Gleap', () => ({
  GleapFrameManager: { getInstance: () => ({ isOpened: () => state.isOpened, appMode: 'widget' }) },
  GleapConfigManager: { getInstance: () => ({ getFlowConfig: () => ({ feedbackButtonPosition: 'BOTTOM_RIGHT' }) }) },
  GleapNotificationManager: { getInstance: () => ({ updateContainerStyle: () => {} }) },
  GleapTranslationManager: { getInstance: () => ({ isRTLLayout: false }) },
  GleapAiChatbarManager: { getInstance: () => ({ updateUIVisibility: () => {} }) },
  GleapSession: { getInstance: () => ({ isUser: () => false }) },
}));
vi.mock('./UI', () => ({ loadIcon: (name) => `<svg class="bb-logo-${name}"></svg>` }));

import GleapFeedbackButtonManager from './GleapFeedbackButtonManager';

const HAS_BADGE = 'bb-feedback-button--has-badge';
const launcher = () => document.querySelector('.bb-feedback-button');

afterEach(() => {
  state.isOpened = false;
  GleapFeedbackButtonManager.getInstance().destroy();
  GleapFeedbackButtonManager.instance = null;
  document.body.replaceChildren();
});

describe('the launcher knows when its unread badge shows', () => {
  it('is marked while the badge shows a count, and not once the count is zero', () => {
    const manager = GleapFeedbackButtonManager.getInstance();
    manager.injectFeedbackButton();
    expect(launcher().classList.contains(HAS_BADGE)).toBe(false);

    manager.updateNotificationBadge(2);
    expect(launcher().classList.contains(HAS_BADGE)).toBe(true);

    manager.updateNotificationBadge(0);
    expect(launcher().classList.contains(HAS_BADGE)).toBe(false);
  });

  it('keeps the mark when the launcher is drawn again', () => {
    const manager = GleapFeedbackButtonManager.getInstance();
    manager.injectFeedbackButton();
    manager.updateNotificationBadge(1);

    manager.updateFeedbackButtonState();

    expect(launcher().classList.contains(HAS_BADGE)).toBe(true);
  });

  it('loses the mark when the launcher is rebuilt with a hidden badge', () => {
    const manager = GleapFeedbackButtonManager.getInstance();
    manager.injectFeedbackButton();
    manager.updateNotificationBadge(1);

    // A changed icon makes the launcher write its content again.
    manager.lastButtonIcon = null;
    manager.updateFeedbackButtonState();

    const badge = launcher().querySelector('.bb-notification-bubble');
    const badgeShows = !!badge && !badge.classList.contains('bb-notification-bubble--hidden');
    expect(launcher().classList.contains(HAS_BADGE)).toBe(badgeShows);
  });

  it('is not marked while the widget is open, where the badge is hidden', () => {
    const manager = GleapFeedbackButtonManager.getInstance();
    manager.injectFeedbackButton();
    state.isOpened = true;

    manager.updateNotificationBadge(3);

    expect(launcher().classList.contains(HAS_BADGE)).toBe(false);
  });
});
