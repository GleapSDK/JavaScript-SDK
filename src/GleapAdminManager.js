import { loadIcon } from './UI';
import GleapAdminHelper from './GleapAdminHelper';
import Gleap, { GleapModalManager, GleapProductTours, GleapBannerManager } from './Gleap';
import { isGleapAdminOrigin, resolveGleapAdminOrigin } from './GleapAdminOrigins';
import { startEditorFocusGuard } from './GleapEditorFocusGuard';
import { pressElement } from './GleapElementPress';
import { querySelectorSafe } from './GleapSafeSelector';

export default class GleapAdminManager {
  libraryInstance = null;
  lastUrl = undefined;
  injectedFrame = false;
  gleapFrameContainer = null;
  gleapCollapseUI = null;
  injectedCollapseUI = false;
  gleapFrame = null;
  configData = null;
  adminHelper = null;
  status = 'navigate';
  initialized = false;
  started = false;
  messageListener = null;
  pageListenerInterval = null;
  stopFocusGuard = null;
  // Dashboard origin that opened the admin session (set from the validated `load` message).
  adminOrigin = null;

  // GleapAdminManager singleton
  static instance;
  static getInstance() {
    if (!this.instance) {
      this.instance = new GleapAdminManager();
    }

    return this.instance;
  }

  logCurrentPage() {
    const currentUrl = window.location.href;
    if (currentUrl && currentUrl !== this.lastUrl) {
      this.lastUrl = currentUrl;

      this.sendMessageToTourBuilder({
        name: 'page-changed',
        data: {
          page: currentUrl,
        },
      });
    }
  }

  startPageListener() {
    if (this.pageListenerInterval) {
      return;
    }
    const self = this;
    this.pageListenerInterval = setInterval(function () {
      self.logCurrentPage();
    }, 1000);
  }

  stopPageListener() {
    if (this.pageListenerInterval) {
      clearInterval(this.pageListenerInterval);
      this.pageListenerInterval = null;
    }
  }

  initAdminHelper() {
    const self = this;

    // Disable product tours.
    this.initialized = true;
    GleapProductTours.getInstance().disable();
    GleapBannerManager.getInstance().disable();
    GleapModalManager.getInstance().disable();
    Gleap.close();
    Gleap.showFeedbackButton(false);

    self.adminHelper = new GleapAdminHelper();

    try {
      self.adminHelper.onElementPicked = (selector) => {
        self.toggleCollapseUI(true);
        self.sendMessageToTourBuilder({
          name: 'element-picked',
          data: {
            selector,
          },
        });
      };
    } catch (e) {
      console.log(e);
    }

    self.injectFrame();
    self.injectCollapseUI();
    self.setFrameHeight('loading');
    self.startPageListener();
  }

  setFrameHeight(state) {
    if (this.gleapFrameContainer) {
      var height = '';
      if (state === 'picker' || state === 'navigate') {
        height = '65px';
      } else if (state === 'editor') {
        height = '100vh';
      } else {
        height = '0px';
      }
      this.gleapFrameContainer.style.height = height;
    }
  }

  start() {
    if (typeof window === 'undefined' || this.started) {
      return;
    }

    if (window.gleapAdminDisabled) {
      return;
    }

    this.started = true;
    var self = this;

    // Add window message listener.
    this.messageListener = (event) => {
      if (!isGleapAdminOrigin(event.origin)) {
        return;
      }

      try {
        const data = JSON.parse(event.data);

        if (data.type === 'admin') {
          if (data.name === 'load') {
            if (!self.adminOrigin) {
              self.adminOrigin = resolveGleapAdminOrigin(event.origin);
            }
            self.configData = data.data;
            self.initAdminHelper();
          }

          if (data.name === 'smartlink-search-result') {
            this.sendMessageToTourBuilder({
              name: 'smartlink-search-result',
              data: data.data,
            });
          }

          if (data.name === 'translate-complete') {
            this.sendMessageToTourBuilder({
              name: 'translate-complete',
              data: data.data,
            });
          }
        }

        if (data.type === 'tourbuilder') {
          if (data.name === 'loaddata') {
            this.sendMessageToTourBuilder({
              name: 'data',
              data: {
                ...self.configData,
                currentPage: window.location.href,
              },
            });
          }

          if (data.name === 'highlight-element') {
            // Cleanup.
            document.querySelectorAll('.gleap-admin-highlight').forEach((el) => {
              el.classList.remove('gleap-admin-highlight');
            });
            if (self.shadowHighlight) {
              self.shadowHighlight.style.removeProperty('box-shadow');
              self.shadowHighlight = null;
            }

            // Find the element and highlight it.
            if (data?.data?.selector) {
              const element = querySelectorSafe(data?.data?.selector);
              if (element) {
                element.classList.add('gleap-admin-highlight');
                // The class is styled in the document, which does not apply inside a shadow root.
                const root = element.getRootNode();
                if (root !== document && root.host) {
                  element.style.setProperty('box-shadow', '0px 0px 0px 4px red');
                  self.shadowHighlight = element;
                }
              }
            }
          }

          if (data.name === 'smartlink-search') {
            this.sendMessage({
              name: 'smartlink-search',
              data: data.data,
            });
          }

          if (data.name === 'product-tour-started') {
            this.sendMessage({
              name: 'product-tour-started',
              data: data.data,
            });
          }

          if (data.name === 'translate') {
            this.sendMessage({
              name: 'translate',
              data: data.data,
            });
          }

          if (data.name === 'save') {
            this.sendMessage({
              name: 'save',
              data: data.data,
            });
          }

          if (data.name === 'update-steps') {
            this.sendMessage({
              name: 'update-steps',
              data: data.data,
            });
          }

          if (data.name === 'click') {
            try {
              const element = querySelectorSafe(data.data.selector);
              if (element) {
                pressElement(element);
              }
            } catch (e) {
              console.log(e);
            }
          }

          if (data.name === 'status-changed') {
            self.status = data.data;
            this.setFrameHeight(self.status);
            self.adminHelper.stopPicker();

            if (self.status === 'picker') {
              self.adminHelper.startPicker();
            }
          }
        }
      } catch (exp) {}
    };
    window.addEventListener('message', this.messageListener);

    this.sendMessage({
      name: 'init',
    });
  }

  destroy() {
    this.stopPageListener();
    if (this.messageListener && typeof window !== 'undefined') {
      window.removeEventListener('message', this.messageListener);
      this.messageListener = null;
    }
    if (this.adminHelper && typeof this.adminHelper.stopPicker === 'function') {
      try {
        this.adminHelper.stopPicker();
      } catch (e) {}
    }
    if (this.stopFocusGuard) {
      this.stopFocusGuard();
      this.stopFocusGuard = null;
    }
    if (this.gleapFrameContainer) {
      this.gleapFrameContainer.remove();
      this.gleapFrameContainer = null;
    }
    if (this.gleapCollapseUI) {
      this.gleapCollapseUI.remove();
      this.gleapCollapseUI = null;
    }
    this.gleapFrame = null;
    this.injectedFrame = false;
    this.injectedCollapseUI = false;
    this.adminHelper = null;
    this.configData = null;
    this.adminOrigin = null;
    this.initialized = false;
    this.started = false;
    this.lastUrl = undefined;
  }

  sendMessage(data) {
    try {
      if (window && window.opener) {
        window.opener.postMessage(
          JSON.stringify({
            ...data,
            type: 'admin',
          }),
          // `init` goes out before the dashboard origin is known; everything after `load` is
          // only delivered to the dashboard that opened the session.
          this.adminOrigin || '*'
        );
      }
    } catch (e) {}
  }

  sendMessageToTourBuilder(data) {
    try {
      if (this.gleapFrame && this.gleapFrame.contentWindow) {
        this.gleapFrame.contentWindow.postMessage(
          JSON.stringify({
            ...data,
            type: 'tourbuilder',
          }),
          resolveGleapAdminOrigin(this.adminOrigin)
        );
      }
    } catch (e) {}
  }

  toggleCollapseUI = (onlyIfActive = false) => {
    const COLLAPSE_UI_ACTIVE_CLASS = 'gleap-admin-collapse-ui-active';
    const FRAME_CONTAINER_ACTIVE_CLASS = 'gleap-admin-frame-container-active';

    // Helper function to check if an element has an active class
    const isActive = (element, activeClass) => element && element.classList.contains(activeClass);

    // Check if onlyIfActive is true and if the UI elements are already inactive
    if (
      onlyIfActive &&
      (!isActive(this.gleapCollapseUI, COLLAPSE_UI_ACTIVE_CLASS) ||
        !isActive(this.gleapFrameContainer, FRAME_CONTAINER_ACTIVE_CLASS))
    ) {
      return; // Return early without toggling the UI
    }

    // Toggle the UI elements
    if (this.gleapCollapseUI) {
      this.gleapCollapseUI.classList.toggle(COLLAPSE_UI_ACTIVE_CLASS);
    }
    if (this.gleapFrameContainer) {
      this.gleapFrameContainer.classList.toggle(FRAME_CONTAINER_ACTIVE_CLASS);
    }
  };

  injectCollapseUI = () => {
    if (this.injectedCollapseUI) {
      return;
    }
    this.injectedCollapseUI = true;

    // Inject widget HTML.
    var elem = document.createElement('div');
    elem.className = 'gleap-admin-collapse-ui';
    elem.innerHTML = `<div class="gleap-admin-collapse-ui-icon">
    ${loadIcon('arrowdown')}
    </div>`;
    document.body.appendChild(elem);

    this.gleapCollapseUI = elem;

    elem.addEventListener('click', (e) => {
      e.stopImmediatePropagation();
      e.stopPropagation();
      e.preventDefault();

      this.toggleCollapseUI();
    });
  };

  injectFrame = () => {
    if (this.injectedFrame) {
      return;
    }
    this.injectedFrame = true;

    // Inject widget HTML.
    var elem = document.createElement('div');
    elem.className = 'gleap-admin-frame-container';
    elem.innerHTML = `<iframe src="${resolveGleapAdminOrigin(this.adminOrigin)}/${
      this?.configData?.type === 'tooltips' ? 'tooltipbuilder' : 'producttourbuilder'
    }" class="gleap-admin-frame" scrolling="no" title="Gleap Admin Window" allow="autoplay; encrypted-media; fullscreen;" frameborder="0"></iframe>`;
    document.body.appendChild(elem);

    this.gleapFrameContainer = elem;
    this.gleapFrame = document.querySelector('.gleap-admin-frame');
    this.stopFocusGuard = startEditorFocusGuard(elem);
  };
}
