import { GleapConsoleLogManager, GleapFrameManager, GleapReplayRecorder, handleGleapLink } from './Gleap';
import { describeClickedElement } from './GleapClickDescription';

export default class GleapClickListener {
  clickListener = null;

  static instance;
  static getInstance() {
    if (!this.instance) {
      this.instance = new GleapClickListener();
    }
    return this.instance;
  }

  start() {
    if (this.clickListener || typeof document === 'undefined') {
      return;
    }

    this.clickListener = (e) => {
      if (!e.target) {
        return;
      }

      // Resolve the closest anchor, as the click target can be a child node
      // of the link (bold text, a span, an icon, ...).
      const anchor = e.target.closest ? e.target.closest('a') : null;
      if (anchor && anchor.protocol === 'gleap:') {
        e.preventDefault();

        handleGleapLink(anchor.href);
      }

      const consoleLogManager = GleapConsoleLogManager.getInstance();
      if (consoleLogManager.disabled) {
        return;
      }

      // While a capture request hides the widget the customer uses the page, so clicks count; the
      // capture bar's own clicks don't.
      const frameManager = GleapFrameManager.getInstance();
      const captureHidden = typeof frameManager.isCaptureHidden === 'function' && frameManager.isCaptureHidden();
      if (!frameManager.isOpened() || captureHidden) {
        const ownCaptureUi = e.target.closest ? e.target.closest('.gleap-capture-root') : null;
        if (!ownCaptureUi) {
          consoleLogManager.addLog(
            describeClickedElement(e.target, GleapReplayRecorder.getInstance().customOptions),
            'CLICK'
          );
        }
      }
    };

    document.addEventListener('click', this.clickListener);
  }

  stop() {
    if (this.clickListener && typeof document !== 'undefined') {
      document.removeEventListener('click', this.clickListener);
      this.clickListener = null;
    }
  }
}
