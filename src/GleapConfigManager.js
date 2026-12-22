import { loadFromGleapCache, saveToGleapCache, clearGleapCache } from './GleapHelper';
import GleapThemeManager from './GleapThemeManager';
import Gleap, {
  GleapFrameManager,
  GleapFeedbackButtonManager,
  GleapTranslationManager,
  GleapNetworkIntercepter,
  GleapSession,
  GleapReplayRecorder,
  GleapNotificationManager,
  GleapAiChatbarManager,
  GleapModalManager,
  GleapShortcutListener,
} from './Gleap';

// The flow config colors a color scheme can change.
const THEMED_COLOR_KEYS = ['color', 'headerColor', 'headerColor2', 'headerColor3', 'backgroundColor'];
// The header logo, header background image and composer glow a color scheme can change.
const THEMED_ASSET_KEYS = ['logo', 'bgImage', 'aurora'];

// Compared by value, as aurora is an object.
const themedValues = (keys, flowConfig) => JSON.stringify(keys.map((key) => flowConfig?.[key]));

const colorSchemeKey = (scheme, flowConfig) =>
  `${scheme}|${themedValues([...THEMED_COLOR_KEYS, ...THEMED_ASSET_KEYS], flowConfig)}`;

const parseIntWithDefault = (val, def) => {
  const parsed = parseInt(val);
  if (isNaN(parsed)) {
    return def;
  }
  return parsed;
};

export default class GleapConfigManager {
  // The config as delivered by the server; flowConfig is this with the active
  // color scheme (Gleap.setColorScheme) applied.
  rawFlowConfig = null;
  flowConfig = null;
  appliedColorScheme = null;
  projectActions = null;
  onConfigLoadedListener = [];
  onConfigLoaded = (onConfigLoaded) => {
    if (this.flowConfig !== null) {
      onConfigLoaded();
    } else {
      this.onConfigLoadedListener.push(onConfigLoaded);
    }
  };

  // GleapConfigManager singleton
  static instance;
  static getInstance() {
    if (!this.instance) {
      this.instance = new GleapConfigManager();
    }
    return this.instance;
  }

  /**
   * Returns the loaded flow config.
   * @returns
   */
  getFlowConfig() {
    return this.flowConfig;
  }

  /**
   * Load config.
   * @returns {string}
   */
  start = () => {
    const session = GleapSession.getInstance();
    const cachedConfig = loadFromGleapCache(
      `config-${session.sdkKey}-${GleapTranslationManager.getInstance().getActiveLanguage()}`
    );
    if (cachedConfig) {
      this.applyConfig(cachedConfig, { isCached: true });
      this.loadConfigFromServer().catch(function (e) {});
      return Promise.resolve();
    }

    return this.loadConfigFromServer();
  };

  loadConfigFromServer = () => {
    const self = this;
    return new Promise(function (resolve, reject) {
      const session = GleapSession.getInstance();
      const http = new XMLHttpRequest();
      const lang = GleapTranslationManager.getInstance().getActiveLanguage();
      http.open('GET', session.apiUrl + '/config/' + session.sdkKey + '?lang=' + lang);
      http.setRequestHeader('Content-Type', 'application/json;charset=UTF-8');
      session.injectSession(http);
      http.onerror = function () {
        reject();
      };
      http.onreadystatechange = function (e) {
        if (http.readyState === 4) {
          if (http.status === 403) {
            clearGleapCache(`config-${session.sdkKey}-${lang}`);
            Gleap.destroy();
          }
          if (http.status === 200 || http.status === 201) {
            try {
              const config = JSON.parse(http.responseText);
              try {
                saveToGleapCache(`config-${session.sdkKey}-${lang}`, config);
              } catch (exp) {}
              self.applyConfig(config);
              return resolve();
            } catch (e) {}
          }
          reject();
        }
      };
      http.send();
    });
  };

  applyStylesFromConfig() {
    const flowConfig = this.flowConfig;

    Gleap.setStyles(
      flowConfig.color ? flowConfig.color : '#485BFF',
      flowConfig.headerColor ? flowConfig.headerColor : '#485BFF',
      flowConfig.buttonColor ? flowConfig.buttonColor : '#485BFF',
      flowConfig.backgroundColor ? flowConfig.backgroundColor : '#FFFFFF',
      parseIntWithDefault(flowConfig.borderRadius, 20),
      parseIntWithDefault(flowConfig.buttonX, 20),
      parseIntWithDefault(flowConfig.buttonY, 20),
      flowConfig.feedbackButtonPosition,
      flowConfig.headerColor2,
      flowConfig.headerColor3
    );
  }

  /**
   * Re-applies the active color scheme to the loaded config and pushes the
   * result to the widget when it changed.
   */
  refreshColorScheme() {
    if (!this.rawFlowConfig) {
      return;
    }

    const themeManager = GleapThemeManager.getInstance();
    const flowConfig = themeManager.applyToFlowConfig(this.rawFlowConfig);
    // The active scheme also drives the chatbar style, so a change matters even
    // when the colors already fit.
    const appliedColorScheme = colorSchemeKey(themeManager.getActiveColorScheme(this.rawFlowConfig), flowConfig);
    if (appliedColorScheme === this.appliedColorScheme) {
      return;
    }
    this.appliedColorScheme = appliedColorScheme;
    const previous = this.flowConfig;
    const colorsChanged = themedValues(THEMED_COLOR_KEYS, flowConfig) !== themedValues(THEMED_COLOR_KEYS, previous);
    const assetsChanged = themedValues(THEMED_ASSET_KEYS, flowConfig) !== themedValues(THEMED_ASSET_KEYS, previous);
    this.flowConfig = flowConfig;

    const chatbar = GleapAiChatbarManager.getInstance();
    if (chatbar.comReady) {
      chatbar._sendConfigUpdate();
    }
    if (colorsChanged) {
      this.applyStylesFromConfig();
      GleapModalManager.getInstance().sendModalData();
      themeManager.applyToChecklists(flowConfig.color !== previous?.color);
    }
    if (colorsChanged || assetsChanged) {
      GleapFrameManager.getInstance().sendConfigUpdate();
    }
  }

  notifyConfigLoaded() {
    if (this.onConfigLoadedListener.length > 0) {
      for (var i = 0; i < this.onConfigLoadedListener.length; i++) {
        this.onConfigLoadedListener[i]();
      }
    }
    this.onConfigLoadedListener = [];
  }

  /**
   * Applies the Gleap config.
   * @param {*} config
   * @param {object} [options]
   * @param {boolean} [options.isCached] the server's config follows
   */
  applyConfig(config, { isCached = false } = {}) {
    try {
      this.rawFlowConfig = config.flowConfig;
      const themeManager = GleapThemeManager.getInstance();
      themeManager.updateWatching();
      const flowConfig = themeManager.applyToFlowConfig(config.flowConfig);
      const previous = this.flowConfig;
      this.flowConfig = flowConfig;
      this.appliedColorScheme = colorSchemeKey(themeManager.getActiveColorScheme(config.flowConfig), flowConfig);
      // Rendered checklists bake in the UI color, so re-render them when it changed.
      themeManager.applyToChecklists(!!previous && previous.color !== flowConfig.color);

      // Update styles.
      this.applyStylesFromConfig();

      // Send config update.
      GleapFrameManager.getInstance().sendConfigUpdate();
      GleapFeedbackButtonManager.getInstance().updateFeedbackButtonState();
      GleapNotificationManager.getInstance().updateContainerStyle();

      if (flowConfig.enableWebReplays) {
        // startIfNotRunning (not start) so re-applying the config - the cached
        // config first, then the server refresh - doesn't wipe the rolling
        // buffer of a recorder that was already started eagerly at init.
        GleapReplayRecorder.getInstance().startIfNotRunning();
      } else {
        GleapReplayRecorder.getInstance().stop();
      }

      GleapNetworkIntercepter.getInstance().setEnabledByDashboard({ enabled: flowConfig.enableNetworkLogs, isCached });
      GleapNetworkIntercepter.getInstance().setLoadAllResources(flowConfig.sendNetworkResources ? true : false);

      // Replaced (not appended) on every apply: the cached config is applied first, then the
      // server's. The lists set through the Gleap.* setters are kept separately.
      GleapNetworkIntercepter.getInstance().setRemoteFilters(flowConfig.networkLogPropsToIgnore || []);
      GleapNetworkIntercepter.getInstance().setRemoteBlacklist(flowConfig.networkLogBlacklist || []);

      GleapTranslationManager.getInstance().updateRTLSupport();

      GleapShortcutListener.getInstance().setEnabledByDashboard(flowConfig.enableShortcuts);

      if (config.aiBar) {
        GleapAiChatbarManager.getInstance().setConfig(config.aiBar);
      }

      this.notifyConfigLoaded();
    } catch (e) {}
  }
}
