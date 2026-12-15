/**
 * @vitest-environment jsdom
 */
import { afterEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({ flowConfig: {} }));

// The real ./Gleap pulls in the whole SDK; the launcher reads only these managers.
vi.mock('./Gleap', () => ({
  GleapFrameManager: { getInstance: () => ({ isOpened: () => false, appMode: 'widget' }) },
  GleapConfigManager: { getInstance: () => ({ getFlowConfig: () => state.flowConfig }) },
  GleapNotificationManager: { getInstance: () => ({ updateContainerStyle: () => {} }) },
  GleapTranslationManager: { getInstance: () => ({ isRTLLayout: false }) },
  GleapAiChatbarManager: { getInstance: () => ({ updateUIVisibility: () => {} }) },
  GleapSession: { getInstance: () => ({ isUser: () => false }) },
}));
vi.mock('./UI', () => ({ loadIcon: (name) => `<svg class="bb-logo-${name}"></svg>` }));

import GleapFeedbackButtonManager from './GleapFeedbackButtonManager';

const HAT = '.gleap-holiday-hat';

afterEach(() => {
  GleapFeedbackButtonManager.getInstance().destroy();
  GleapFeedbackButtonManager.instance = null;
  document.body.replaceChildren();
});

describe('the launcher in holiday mode', () => {
  it('wears the hat when the project is decorated', () => {
    state.flowConfig = { holiday: true, feedbackButtonPosition: 'BOTTOM_RIGHT' };

    GleapFeedbackButtonManager.getInstance().injectFeedbackButton();

    expect(document.querySelectorAll(`.bb-feedback-button ${HAT}`)).toHaveLength(1);
  });

  it('has no hat for a project that is not decorated', () => {
    state.flowConfig = { feedbackButtonPosition: 'BOTTOM_RIGHT' };

    GleapFeedbackButtonManager.getInstance().injectFeedbackButton();

    expect(document.querySelector('.bb-feedback-button')).not.toBeNull();
    expect(document.querySelector(HAT)).toBeNull();
  });

  it('gets the hat once the config arrives and loses it when the config drops it', () => {
    const manager = GleapFeedbackButtonManager.getInstance();
    state.flowConfig = {};
    manager.injectFeedbackButton();

    state.flowConfig = { holiday: true };
    manager.updateFeedbackButtonState();
    manager.updateFeedbackButtonState();
    expect(document.querySelectorAll(HAT)).toHaveLength(1);

    state.flowConfig = {};
    manager.updateFeedbackButtonState();
    expect(document.querySelector(HAT)).toBeNull();
  });

  it('has no hat on the classic side tab', () => {
    state.flowConfig = { holiday: true, feedbackButtonPosition: 'BUTTON_CLASSIC', widgetButtonText: 'Feedback' };

    GleapFeedbackButtonManager.getInstance().injectFeedbackButton();

    expect(document.querySelector(HAT)).toBeNull();
  });
});
