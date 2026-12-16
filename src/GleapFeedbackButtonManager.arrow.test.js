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

const WAS_OPEN = 'bb-feedback-button--was-open';
const launcher = () => document.querySelector('.bb-feedback-button');

afterEach(() => {
  state.isOpened = false;
  GleapFeedbackButtonManager.getInstance().destroy();
  GleapFeedbackButtonManager.instance = null;
  document.body.replaceChildren();
});

describe('the launcher remembers that the widget was open', () => {
  it('a fresh launcher has no close arrow to animate away', () => {
    GleapFeedbackButtonManager.getInstance().injectFeedbackButton();

    expect(launcher().classList.contains(WAS_OPEN)).toBe(false);
  });

  it('keeps the mark after the widget closes, so the arrow can animate out', () => {
    const manager = GleapFeedbackButtonManager.getInstance();
    manager.injectFeedbackButton();

    state.isOpened = true;
    manager.updateFeedbackButtonState();
    expect(launcher().classList.contains('bb-feedback-button--open')).toBe(true);
    expect(launcher().classList.contains(WAS_OPEN)).toBe(true);

    state.isOpened = false;
    manager.updateFeedbackButtonState();
    expect(launcher().classList.contains('bb-feedback-button--open')).toBe(false);
    expect(launcher().classList.contains(WAS_OPEN)).toBe(true);
  });
});
