import AgentNetworkManager from './AgentNetworkManager';
import ChecklistNetworkManager from './ChecklistNetworkManager';
import GleapAdminManager from './GleapAdminManager';
import GleapAgentChat from './GleapAgentChat';
import { registerGleapAgentComponents, setGleapAgentConversationUrl } from './GleapAgentConversation';
import GleapAgentToolManager from './GleapAgentToolManager';
import GleapAiChatbarManager from './GleapAiChatbarManager';
import GleapAudioManager from './GleapAudioManager';
import GleapBannerManager from './GleapBannerManager';
import GleapCaptureManager from './GleapCaptureManager';
import { registerGleapChecklist } from './GleapChecklist';
import GleapClickListener from './GleapClickListener';
import GleapConfigManager from './GleapConfigManager';
import GleapConsoleLogManager from './GleapConsoleLogManager';
import GleapCustomActionManager from './GleapCustomActionManager';
import GleapCustomDataManager from './GleapCustomDataManager';
import GleapEventManager from './GleapEventManager';
import GleapFeedback from './GleapFeedback';
import GleapFeedbackButtonManager from './GleapFeedbackButtonManager';
import GleapFrameManager from './GleapFrameManager';
import {
  fixGleapHeight,
  flattenCompany,
  gleapDataParser,
  runFunctionWhenDomIsReady,
  setGleapCSPNonce,
} from './GleapHelper';
import GleapMarkerManager from './GleapMarkerManager';
import GleapMetaDataManager from './GleapMetaDataManager';
import GleapModalManager from './GleapModalManager';
import GleapNetworkIntercepter from './GleapNetworkIntercepter';
import GleapNotificationManager from './GleapNotificationManager';
import { checkPageRules } from './GleapPageFilter';
import { attachPageListeners, detachPageListeners } from './GleapPageListeners';
import GleapPreFillManager from './GleapPreFillManager';
import GleapProductTours from './GleapProductTours';
import GleapReplayRecorder from './GleapReplayRecorder';
import GleapSession from './GleapSession';
import GleapShortcutListener from './GleapShortcutListener';
import { dispatchSSEEvent, parseSSEStream } from './GleapSSEParser';
import GleapStreamedEvent from './GleapStreamedEvent';
import GleapTabCommunication from './GleapTabCommunication';
import GleapTagManager from './GleapTagManager';
import GleapThemeManager from './GleapThemeManager';
import GleapTooltipManager from './GleapTooltipManager';
import GleapTranslationManager from './GleapTranslationManager';
import { injectStyledCSS } from './UI';
import { normalizeSurveyOptions } from './GleapSurveyOptions';
import { checkForHighlightParam, HIGHLIGHT_PARAM } from './GleapHighlight';
import { isTourStartPage } from './GleapTourStartPage';
import { keepWebGLCanvasesReadable } from './GleapWebGLCapture';

keepWebGLCanvasesReadable();

if (typeof customElements !== 'undefined' && typeof HTMLElement !== 'undefined' && typeof window !== 'undefined') {
  registerGleapChecklist();
  registerGleapAgentComponents();
}

class Gleap {
  static invoked = true;
  static silentCrashReportSent = false;
  initialized = false;
  offlineMode = false;
  disablePageTracking = false;
  disableInAppNotifications = false;
  disableQueryParams = false;

  // Global data
  globalData = {
    screenRecordingData: null,
    // The feedback form's marked screenshot when it was taken from the tab (GleapMarkerManager).
    screenshotImage: null,
    webReplay: null,
    snapshotPosition: {
      x: 0,
      y: 0,
    },
  };

  // Gleap singleton
  static instance;
  static getInstance() {
    if (!this.instance) {
      this.instance = new Gleap();
      return this.instance;
    } else {
      return this.instance;
    }
  }

  /**
   * Main constructor
   */
  constructor() {
    if (typeof window !== 'undefined') {
      // Make sure all instances are ready.
      attachPageListeners();
      GleapMetaDataManager.getInstance();
      GleapConsoleLogManager.getInstance().start();
      GleapClickListener.getInstance().start();
      GleapAdminManager.getInstance().start();
    }
  }

  /**
   * Sets the development environment
   * @param {*} environment
   */
  static setEnvironment(environment) {
    GleapMetaDataManager.getInstance().environment = environment;
  }

  /**
   * Sets the env data props to ignore. They are removed before a ticket is sent.
   * @param {Array} propsToIgnore
   */
  static setEnvDataPropsToIgnore(propsToIgnore) {
    GleapMetaDataManager.setEnvDataPropsToIgnore(propsToIgnore);
  }

  /**
   * Disables the env data. While disabled, no env data is collected at all.
   * @param {boolean} disableEnvData
   */
  static setDisableEnvData(disableEnvData) {
    GleapMetaDataManager.setDisableEnvData(disableEnvData);
  }

  /**
   * Sets the page's Content-Security-Policy nonce, which the SDK then stamps onto every
   * <script>/<style> element it creates — including the widget frames' app bundles, which
   * a strict policy (nonce-based, 'strict-dynamic', no 'unsafe-inline') would otherwise
   * block.
   *
   * Only needed when the SDK's own <script> tag does not carry the nonce: if it does, the
   * SDK picks it up automatically and no call is required. Must be called before
   * Gleap.initialize() so the nonce is in place before any frame is bootstrapped.
   * @param {string} nonce
   */
  static setCSPNonce(nonce) {
    setGleapCSPNonce(nonce);
  }

  /**
   * Set tags to be submitted with each ticket.
   * @param {*} tags
   */
  static setTags(tags) {
    GleapTagManager.getInstance().setTags(tags);
  }

  /**
   * Sets a custom URL handler.
   * @param {*} urlHandler
   */
  static setUrlHandler(urlHandler) {
    GleapFrameManager.getInstance().setUrlHandler(urlHandler);
  }

  /**
   * Active the Gleap offline mode.
   * @param {*} offlineMode
   */
  static setOfflineMode(offlineMode) {
    const instance = this.getInstance();
    instance.offlineMode = offlineMode;
  }

  /** @deprecated Use setOfflineMode: false marks a site Gleap cannot reach, like setOfflineMode(true). */
  static setLiveSite(isLiveSite) {
    this.setOfflineMode(!isLiveSite);
  }

  /**
   * Disable the in-app notifications.
   * @param {*} disableInAppNotifications
   */
  static setDisableInAppNotifications(disableInAppNotifications) {
    const instance = this.getInstance();
    if (instance.disableInAppNotifications === disableInAppNotifications) {
      return;
    }
    instance.disableInAppNotifications = disableInAppNotifications;
    // Apply route changes to cards already on screen, without marking them read.
    GleapNotificationManager.getInstance().renderNotifications();
  }

  /**
   * Disable the default page tracking.
   * @param {*} disablePageTracking
   */
  static setDisablePageTracking(disablePageTracking) {
    const instance = this.getInstance();
    instance.disablePageTracking = disablePageTracking;
  }

  /**
   * Revert console log overwrite.
   */
  static disableConsoleLogOverwrite() {
    GleapConsoleLogManager.getInstance().stop();
  }

  /**
   * Set frontend-side tools that AI agents (including Kai) can call.
   * @deprecated Define Frontend tools on your AI agent in the Gleap dashboard
   * and register their handlers via Gleap.registerAgentTool(name, handler)
   * instead. setAiTools tools only return a static response to the AI.
   * @param {Array} tools - Tool definitions with name, description, response, parameters.
   */
  static setAiTools(tools) {
    GleapAgentToolManager.getInstance().setAgentTools(tools);
    GleapAiChatbarManager.getInstance().sendAgentToolsUpdate();
    GleapFrameManager.getInstance().sendConfigUpdate();
  }

  /**
   * Attaches external network logs (an array, or its JSON string). Replaces the previously
   * attached logs; they are redacted and blacklisted like the captured ones.
   */
  static attachNetworkLogs(networkLogs) {
    GleapNetworkIntercepter.getInstance().setExternalRequests(gleapDataParser(networkLogs));
  }

  /**
   * Add entry to logs.
   * @param {*} message
   * @param {*} logLevel
   * @returns
   */
  static log(message, logLevel = 'INFO') {
    GleapConsoleLogManager.getInstance().addLog(message, logLevel);
  }

  /**
   * Initializes the SDK with your Project ID (formerly called "SDK key" or "API key"; the
   * value is the same, existing keys keep working). Find it in the Gleap dashboard under
   * Settings → Project → General.
   * @param {string | { projectId: string, sessionDuration?: number }} projectId
   *   The Project ID, or an options object that carries it as `projectId`.
   * @param {boolean | { projectId?: string, disablePing?: boolean, sessionDuration?: number }} [options]
   *   sessionDuration: how long (ms) a signed session stays signed; the server never goes
   *   beyond the project's maximum. A boolean (the legacy `disablePing` argument) and
   *   `disablePing` are accepted and have no effect: the ping no longer exists.
   */
  static initialize(projectId, options) {
    const instance = this.getInstance();
    if (instance.initialized) {
      console.warn('Gleap already initialized.');
      return;
    }

    // Gleap.initialize({ projectId, ...options })
    if (projectId && typeof projectId === 'object') {
      options = projectId;
      projectId = options.projectId;
    } else if (!projectId && options && typeof options === 'object' && options.projectId) {
      projectId = options.projectId;
    }

    if (options && typeof options === 'object' && 'sessionDuration' in options) {
      GleapSession.getInstance().setSessionDuration(options.sessionDuration);
    }

    instance.initialized = true;

    // Start capturing the session replay as early as possible. Capture is
    // otherwise only kicked off once the config round-trip finishes, which
    // leaves a window (slow network, uncached first visit) where a user can
    // open feedback before the recorder is running and submit an empty replay.
    // It starts at the page's first idle moment (at most 2 s from now), so the
    // full snapshot of a large page does not block its load.
    // If this project has web replays disabled, applyConfig() stops the
    // recorder again. That transient buffer can't reach a ticket: the feedback
    // widget (the only thing that emits 'flow-started', which is what snapshots
    // the buffer) is injected after the config has loaded, i.e. after the stop.
    try {
      GleapReplayRecorder.getInstance().startIfNotRunning();
    } catch (error) {}

    try {
      fixGleapHeight();
    } catch (error) {}

    // Start session
    const sessionInstance = GleapSession.getInstance();
    sessionInstance.sdkKey = projectId;
    sessionInstance.setOnSessionReady(() => {
      // Run auto configuration.
      setTimeout(() => {
        GleapConfigManager.getInstance()
          .start()
          .then(() => {
            GleapStreamedEvent.getInstance().start();

            runFunctionWhenDomIsReady(() => {
              // Inject the widget buttons
              GleapFeedbackButtonManager.getInstance().injectFeedbackButton();

              // Inject the notification container
              GleapNotificationManager.getInstance().injectNotificationUI();

              // Check for uncompleted tour.
              Gleap.checkForUncompletedTour();

              // Check for URL params.
              Gleap.checkForUrlParams();

              // A capture request that was in progress before this page load.
              try {
                GleapCaptureManager.getInstance().resumeFromStorage();
              } catch (exp) {}

              // Notify event.
              GleapEventManager.notifyEvent('initialized');
            });
          })
          .catch(function (err) {
            console.warn('Failed to initialize Gleap.');
          });
      }, 0);
    });
    sessionInstance.startSession();
  }

  static openURL(url, newTab = false) {
    GleapFrameManager.getInstance().urlHandler(url, newTab);
  }

  static disableQueryParams(disableQueryParams = true) {
    this.getInstance().disableQueryParams = disableQueryParams;
  }

  static checkForUrlParams() {
    if (this.getInstance().disableQueryParams) {
      console.log('Query params are disabled.');
      return;
    }

    if (typeof window === 'undefined' || !window.location.search) {
      return;
    }

    try {
      const urlParams = new URLSearchParams(window.location.search);

      const widget = urlParams.get('gleap_widget');
      if (widget && widget.length > 0) {
        Gleap.open();
      }

      const conversationFlow = urlParams.get('gleap_conversation');
      if (conversationFlow && conversationFlow.length > 0) {
        if (conversationFlow === 'true') {
          Gleap.startConversation(true);
        } else {
          Gleap.startBot(conversationFlow, true);
        }
      }

      const feedbackFlow = urlParams.get('gleap_feedback');
      if (feedbackFlow && feedbackFlow.length > 0) {
        Gleap.startFeedbackFlow(feedbackFlow);
      }
      const surveyFlow = urlParams.get('gleap_survey');
      const surveyFlowFormat = urlParams.get('gleap_survey_format');
      if (surveyFlow && surveyFlow.length > 0) {
        const fullScreen = surveyFlowFormat === 'survey_full' || surveyFlowFormat === 'full';
        Gleap.showSurvey(surveyFlow, fullScreen ? 'survey_full' : 'survey');
      }
      // A "Show me" chat card opened this page: outline the button or field it names.
      if (urlParams.get(HIGHLIGHT_PARAM)) {
        checkForHighlightParam({ color: GleapConfigManager.getInstance().getFlowConfig()?.color });
      }

      const tourId = urlParams.get('gleap_tour');
      if (tourId && tourId.length > 0) {
        var tourDelay = parseInt(urlParams.get('gleap_tour_delay'));
        if (isNaN(tourDelay)) {
          tourDelay = 2;
        }

        setTimeout(() => {
          Gleap.startProductTour(tourId);
        }, tourDelay * 1000);
      }
    } catch (exp) {}
  }

  /**
   * Destroy
   * @returns
   */
  static destroy() {
    const steps = [
      () => GleapCaptureManager.getInstance().destroy(),
      () => GleapReplayRecorder.getInstance().stop(),
      () => GleapNetworkIntercepter.getInstance().destroy(),
      () => GleapConsoleLogManager.getInstance().destroy(),
      () => GleapClickListener.getInstance().stop(),
      () => GleapAdminManager.getInstance().destroy(),
      () => GleapShortcutListener.getInstance().stop(),
      () => GleapTooltipManager.instance?.destroy(),
      () => GleapProductTours.getInstance().stop(),
      () => GleapThemeManager.getInstance().stopWatching(),
      () => GleapStreamedEvent.getInstance().stop(),
      () => GleapFrameManager.getInstance().destroy(),
      () => GleapFeedbackButtonManager.getInstance().destroy(),
      () => GleapNotificationManager.getInstance().destroy(),
      () => GleapTabCommunication.getInstance().stop(),
      () => GleapAiChatbarManager.getInstance().destroy(),
      () => GleapBannerManager.getInstance().removeBannerUI(),
      () => GleapModalManager.getInstance().hideModal(),
      () => GleapSession.getInstance().destroy(),
      () => GleapMetaDataManager.getInstance().resetSessionStart(),
      detachPageListeners,
    ];
    steps.forEach((step) => {
      try {
        step();
      } catch (exp) {
        // One part that fails must not keep the others on the page.
      }
    });

    // Reset the initialized flag and clear the instance
    this.instance = null;
  }

  /**
   * Close any open banner.
   */
  static closeBanner() {
    GleapBannerManager.getInstance().removeBannerUI();
  }

  /**
   * Close any open modal.
   */
  static closeModal() {
    GleapModalManager.getInstance().hideModal();
  }

  /**
   * Show the AI bar.
   */
  static showAiChatbar() {
    const instance = GleapAiChatbarManager.getInstance();
    instance.manuallyHidden = false;
    instance.manuallyShown = true;
    instance.show();
  }

  /**
   * Hide the AI search.
   */
  static hideAiChatbar() {
    const instance = GleapAiChatbarManager.getInstance();
    instance.manuallyHidden = true;
    instance.manuallyShown = false;
    instance.hide();
  }

  /**
   * Start an agent conversation in the inline chatbar.
   * @param {string} agentId - The agent ID to converse with.
   * @param {object} [options] - Optional config: { context?, initialQuestion?, initialMessage? }
   *   - initialQuestion: a customer question delivered into the conversation and answered by the agent.
   *   - initialMessage: a greeting shown first from the agent (e.g. "Hey, how can I help you").
   *   Also accepts a plain context object for backward compatibility.
   */
  static startAgent(agentId, options) {
    try {
      GleapAiChatbarManager.getInstance().showWithAgent(agentId, options);
    } catch (e) {}
  }

  /**
   * Set the AI quick actions.
   * @param {Array<string>} quickActions
   */
  static setAiChatbarQuickActions(quickActions) {
    GleapAiChatbarManager.getInstance().setQuickActions(quickActions);
  }

  /**
   * Set the AI chatbar placeholder.
   * @param {string} placeholder
   */
  static setAiChatbarPlaceholder(placeholder) {
    GleapAiChatbarManager.getInstance().setPlaceholder(placeholder);
  }

  /**
   * Enable or disable Gleap session tracking through cookies.
   * @param {*} useCookies
   */
  static setUseCookies(useCookies) {
    GleapSession.getInstance().setUseCookies(useCookies);
  }

  static disableLocalStorage() {
    GleapSession.getInstance().localStorageDisabled = true;
  }

  /**
   * Identifies the user by user id and contact data. Without a signature this is an
   * unsigned contact; to sign the user in, use setUserJwt.
   * @param {string} userId
   * @param {*} userData
   * @param {string} [userHash] Older integrations pass the HMAC-SHA256 user hash here; it
   *   keeps working (see https://docs.gleap.ai/en/articles/16752008-upgrade-to-identity-tokens).
   */
  static identify(userId, userData, userHash) {
    return GleapSession.getInstance().identifySession(userId, flattenCompany(gleapDataParser(userData)), userHash);
  }

  /**
   * Identifies the user with an identity token (HS256 JWT signed by your backend).
   * The token is the whole identify: its `userId` (or `user_id`) claim names the user,
   * every other claim lands on the contact as signed data. Kept in memory only.
   * Call it after login and on every page load of a logged-in user; no separate identify
   * call is needed. See https://docs.gleap.ai/en/articles/709-customer-identity
   * Never rejects; refusals are logged.
   * @param {string} token
   * @returns {Promise<void>}
   */
  static setUserJwt(token) {
    return GleapSession.getInstance().setUserJwt(token);
  }

  /**
   * How long (ms) a signed session stays signed; the server never goes beyond
   * the project's maximum. Sent with every identify. `null` drops it.
   * Same as `initialize(projectId, { sessionDuration })`.
   * @param {number | null} sessionDuration
   */
  static setSessionDuration(sessionDuration) {
    GleapSession.getInstance().setSessionDuration(sessionDuration);
  }

  /**
   * Sets a function that returns a fresh identity token (or a Promise of one).
   * Gleap calls it when the current token expired or is about to, and once per page
   * load to sign the session again when the server reports Signed mode without a valid
   * grant and no token was passed to setUserJwt. `null` removes it.
   * @param {(() => (string | null | Promise<string | null>)) | null} provider
   */
  static setUserJwtProvider(provider) {
    GleapSession.getInstance().setUserJwtProvider(provider);
  }

  /**
   * Stores per-user tokens for your API tools on the signed contact
   * (`{{session.authTokens.<name>}}`). A `null` value removes a token. Kept in memory only.
   * @param {Object<string, string | null>} tokens
   * @returns {Promise<void>}
   */
  static setAuthTokens(tokens) {
    return GleapSession.getInstance().setAuthTokens(tokens);
  }

  /**
   * Updates the contact data.
   * @param {*} userData
   */
  static updateContact(userData) {
    return GleapSession.getInstance().updateSession(flattenCompany(gleapDataParser(userData)));
  }

  /**
   * Call on logout. Clears the current contact, its identity token, the grant and auth
   * tokens. The JWT provider stays set.
   */
  static clearIdentity() {
    GleapSession.getInstance().clearSession();
  }

  /**
   * Returns the current user session, plus `grant`: the signed-session credential
   * (null when the session is not signed). Hand `{ gleapId, gleapHash, grant }` to a
   * help center or portal to keep the user signed in there.
   */
  static getIdentity() {
    return { ...GleapSession.getInstance().getSession(), grant: GleapSession.getInstance().grant || null };
  }

  /**
   * Returns whether the user is identified or not.
   */
  static isUserIdentified() {
    const session = GleapSession.getInstance().session;
    if (session && session.userId && session.userId.length > 0) {
      return true;
    }
    return false;
  }

  /**
   * Widget opened status
   * @returns {boolean} isOpened
   */
  static isOpened() {
    return GleapFrameManager.getInstance().isOpened();
  }

  /**
   * Hides any open Gleap dialogs.
   */
  static hide() {
    GleapFrameManager.getInstance().hideWidget();
  }

  /**
   * Sets the maximum network request count.
   */
  static setMaxNetworkRequests(maxRequests) {
    GleapNetworkIntercepter.getInstance().setMaxRequests(maxRequests);
  }

  /**
   * Starts logging network requests, also when the dashboard has network logs turned off.
   */
  static startNetworkLogger() {
    GleapNetworkIntercepter.getInstance().startByApp();
  }

  /**
   * Stops network logging until startNetworkLogger is called, whatever the dashboard says: deletes
   * what was logged and sends no network data of any kind. Can be called before initialize.
   */
  static stopNetworkLogger() {
    GleapNetworkIntercepter.getInstance().stopByApp();
  }

  /**
   * Sets the network logger blacklist (urls containing an entry are left out). Each call
   * replaces the previous list; the project's blacklist from the dashboard applies as well.
   * @param {Array} networkLogBlacklist
   */
  static setNetworkLogsBlacklist(networkLogBlacklist) {
    GleapNetworkIntercepter.getInstance().setBlacklist(networkLogBlacklist);
  }

  /**
   * Sets the network logger props to ignore (removed from headers, bodies and query params).
   * Each call replaces the previous list; the project's props from the dashboard apply as well.
   * @param {Array} filters
   */
  static setNetworkLogPropsToIgnore(filters) {
    GleapNetworkIntercepter.getInstance().setFilters(filters);
  }

  /**
   * Set custom replay options.
   * @param {*} options
   */
  static setReplayOptions(options) {
    GleapReplayRecorder.getInstance().setOptions(options);
  }

  /**
   * Enables or disables screenshots and screen recordings that teammates, AI agents or workflows
   * ask the customer for in the widget (default: enabled). While disabled, the widget offers
   * uploading a file instead. Can be called before initialize.
   * @param {boolean} enabled
   */
  static setCaptureEnabled(enabled) {
    GleapCaptureManager.getInstance().setCaptureEnabled(enabled);
  }

  /**
   * Enables or disables sending logs when teammates, AI agents or workflows request them, on their
   * own or along with a screenshot or screen recording (default: enabled). Only data a bug report
   * carries is sent (console and network logs, custom data, environment data, events). Can be
   * called before initialize.
   * @param {boolean} enabled
   */
  static setRemoteLogCollectionEnabled(enabled) {
    GleapCaptureManager.getInstance().setRemoteLogCollectionEnabled(enabled);
  }

  /**
   * Closes any open Gleap dialogs.
   * @param {boolean} resetRoutes
   */
  static close(resetRoutes = false) {
    GleapFrameManager.getInstance().hideWidget(resetRoutes);
  }

  /**
   * Starts the Gleap flow.
   */
  static open() {
    GleapFrameManager.getInstance().setAppMode('widget');
    GleapFrameManager.getInstance().showWidget();
  }

  /**
   * Track a custom event
   * @param {string} name
   * @param {any} data
   */
  static trackEvent(name, data) {
    GleapStreamedEvent.getInstance().logEvent(name, data);
  }

  /**
   * Logs a custom event
   * @param {string} name
   * @param {any} data
   * @deprecated Please use trackEvent instead.
   */
  static logEvent(name, data) {
    GleapStreamedEvent.getInstance().logEvent(name, data);
  }

  /**
   * Prefills a specific form field.
   * @param {*} key
   * @param {*} value
   */
  static preFillForm(data) {
    const cleanedData = gleapDataParser(data);
    GleapPreFillManager.getInstance().formPreFill = cleanedData;
    GleapFrameManager.getInstance().sendMessage(
      {
        name: 'prefill-form-data',
        data: cleanedData,
      },
      true
    );
  }

  /**
   * Register events for Gleap.
   * @param {*} eventName
   * @param {*} callback
   */
  static on(eventName, callback) {
    GleapEventManager.on(eventName, callback);
  }

  /**
   * Enable or disable shortcuts. Wins over the dashboard setting.
   * @param {boolean} enabled
   */
  static enableShortcuts(enabled) {
    GleapShortcutListener.getInstance().setEnabledByPage(enabled);
  }

  /**
   * Show or hide the feedback button
   * @param {*} show
   * @returns
   */
  static showFeedbackButton(show) {
    GleapFeedbackButtonManager.getInstance().toggleFeedbackButton(show);
  }

  /**
   * Sets the app version code.
   * @param {string} appVersionCode
   */
  static setAppVersionCode(appVersionCode) {
    GleapMetaDataManager.setAppVersionCode(appVersionCode);
  }

  /**
   * Sets the app version code.
   * @param {string} appVersionCode
   */
  static setAppBuildNumber(appBuildNumber) {
    GleapMetaDataManager.setAppBuildNumber(appBuildNumber);
  }

  /**
   * Sets the data region. Call before initialize.
   * Applies the region's apiUrl, wsApiUrl and realtimeHost at once. The static
   * widget hosts (frameUrl, bannerUrl, modalUrl) are global and stay untouched.
   *
   * Order rule: the last call wins. A manual setter (setApiUrl, setWSApiUrl,
   * setRealtimeHost) called AFTER setRegion overrides that single host;
   * setRegion called after manual setters overrides all three region hosts.
   * Unknown regions log a warning and change nothing.
   * @param {"eu"|"us"} region The data region (case-insensitive). Defaults to "eu".
   */
  static setRegion(region) {
    GleapSession.getInstance().setRegion(region);
  }

  /**
   * Returns the current data region.
   * @returns {"eu"|"us"}
   */
  static getRegion() {
    return GleapSession.getInstance().getRegion();
  }

  /**
   * Set a custom ws api url.
   * @param {string} wsApiUrl
   */
  static setWSApiUrl(wsApiUrl) {
    GleapSession.getInstance().wsApiUrl = wsApiUrl;
  }

  /**
   * Set the messenger realtime hostname (without protocol or path).
   * Call before initialize. Separate from the SDK streaming URL (setWSApiUrl).
   * @param {string} realtimeHost
   */
  static setRealtimeHost(realtimeHost) {
    GleapSession.getInstance().realtimeHost = realtimeHost;
  }

  /**
   * Set a custom api url.
   * @param {string} apiUrl
   */
  static setApiUrl(apiUrl) {
    GleapSession.getInstance().apiUrl = apiUrl;
    // The SDK's own calls (with the session credential) stay out of the network logs.
    GleapNetworkIntercepter.getInstance().setSdkApiUrl(apiUrl);
  }

  /**
   * Set a custom banner url.
   * @param {string} bannerUrl
   */
  static setBannerUrl(bannerUrl) {
    GleapBannerManager.getInstance().setBannerUrl(bannerUrl);
  }

  /**
   * Set a custom modal url.
   * @param {string} modalUrl
   */
  static setModalUrl(modalUrl) {
    GleapModalManager.getInstance().setModalUrl(modalUrl);
  }

  /**
   * Set a custom agent conversation url (<gleap-agent-conversation>).
   * Applies to elements attached to the DOM after this call.
   * @param {string} agentConversationUrl
   */
  static setAgentConversationUrl(agentConversationUrl) {
    setGleapAgentConversationUrl(agentConversationUrl);
  }

  /**
   * Set a custom frame api url.
   * @param {string} frameUrl
   */
  static setFrameUrl(frameUrl) {
    GleapFrameManager.getInstance().frameUrl = frameUrl;
  }

  /**
   * This method is used to set ticket attributes programmatically.
   * @param {*} key The key of the attribute you want to add.
   * @param {*} value The value to set.
   */
  static setTicketAttribute(key, value) {
    GleapCustomDataManager.getInstance().setTicketAttribute(key, value);
  }

  /**
   * This method is used to unset ticket attributes programmatically.
   * @param {*} key The key of the attribute you want to unset.
   */
  static unsetTicketAttribute(key) {
    GleapCustomDataManager.getInstance().unsetTicketAttribute(key);
  }

  /**
   * This method is used to clear ticket attributes programmatically.
   */
  static clearTicketAttributes() {
    GleapCustomDataManager.getInstance().clearTicketAttributes();
  }

  /**
   * Set custom data that will be attached to the bug-report.
   * @param {*} data
   */
  static attachCustomData(data) {
    GleapCustomDataManager.getInstance().attachCustomData(data);
  }

  /**
   * Add one key value pair to the custom data object
   * @param {*} key The key of the custom data entry you want to add.
   * @param {*} value The custom data you want to add.
   */
  static setCustomData(key, value) {
    GleapCustomDataManager.getInstance().setCustomData(key, value);
  }

  /**
   * Remove one key value pair of the custom data object
   * @param {*} key The key of the custom data entry you want to remove.
   */
  static removeCustomData(key) {
    GleapCustomDataManager.getInstance().removeCustomData(key);
  }

  /**
   * Clear the custom data
   */
  static clearCustomData() {
    GleapCustomDataManager.getInstance().clearCustomData();
  }

  /**
   * Play or mute the sound.
   * @param {*} play
   */
  static playSound(play) {
    GleapAudioManager.playSound(play);
  }

  /**
   * Show or hide the notification badge count.
   * @param {boolean} showNotificationBadge show or hide the notification badge
   *
   */
  static showTabNotificationBadge(showNotificationBadge) {
    const notificationInstance = GleapNotificationManager.getInstance();
    notificationInstance.showNotificationBadge = showNotificationBadge;
    notificationInstance.updateTabBarNotificationCount();
  }

  /**
   * Override the browser language.
   * @param {string} language country code with two letters
   */
  static setLanguage(language) {
    GleapTranslationManager.getInstance().setOverrideLanguage(language);

    if (Gleap.getInstance().initialized) {
      setTimeout(() => {
        Gleap.getInstance().softReInitialize();

        // Update language for contact.
        // The SDK makes this call, so the host app can't catch a failed request.
        Gleap.updateContact({
          lang: language,
        })?.catch?.(() => {});
      }, 1000);
    }
  }

  /**
   * Register a callback for agent tool executions.
   * @deprecated Use Gleap.registerAgentTool(name, handler) with a
   * dashboard-defined Frontend tool instead.
   * @param {function} callback - Called with { name, params, result, message, toolCallId } when any tool finishes.
   */
  static registerAgentToolAction(callback) {
    GleapAgentToolManager.getInstance().registerAgentToolAction(callback);
  }

  /**
   * Register the handler for a Frontend tool defined on an AI agent in the
   * Gleap dashboard. The agent calls the handler with the configured
   * parameters and waits for its return value (string or JSON — JSON is
   * stringified). Thrown errors are caught and reported back to the AI.
   * @param {string} name - The tool's runtime name (shown in the dashboard, e.g. 'create-workflow').
   * @param {function} handler - async (params) => string | object
   */
  static registerAgentTool(name, handler) {
    GleapAgentToolManager.getInstance().registerAgentTool(name, handler);
  }

  /**
   * Register custom action
   * @param {*} action
   */
  static registerCustomAction(customAction) {
    GleapCustomActionManager.registerCustomAction(customAction);
  }

  /**
   * Triggers a custom action
   * @param {*} actionName
   */
  static triggerCustomAction(name) {
    GleapCustomActionManager.triggerCustomAction(name);
  }

  /**
   * Sets the widget's color scheme, overriding the dashboard's setting.
   * Until this is called, the dashboard setting applies.
   * Only takes effect when "Match light and dark mode" is on (Settings → Widget → Look);
   * while it is off the widget is never themed, whatever is set here.
   * - 'auto': follows the host app's dark/light mode (theme classes/attributes such as
   *   `class="dark"` or `data-theme="dark"`, the CSS color-scheme, the page background,
   *   then the OS preference) and switches live when it changes.
   * - 'light' / 'dark': forces a scheme, e.g. from your app's own theme toggle.
   * Any other value (including the former 'default') is treated as 'auto'.
   * Dark mode uses the dark colors set in the dashboard (header colors, UI color,
   * background) and the dark logo, header image and composer glow set there;
   * without dark colors the widget keeps its normal colors.
   * The options override the background of the respective scheme.
   * @param {'auto'|'light'|'dark'} colorScheme
   * @param {{ lightBackgroundColor?: string, darkBackgroundColor?: string }} options
   */
  static setColorScheme(colorScheme, options = {}) {
    GleapThemeManager.getInstance().setColorScheme(colorScheme, options);
  }

  /**
   * Sets a custom color scheme.
   * @param {string} primaryColor
   */
  static setStyles(
    primaryColor,
    headerColor,
    buttonColor,
    backgroundColor = '#ffffff',
    borderRadius = 20,
    buttonX = 20,
    buttonY = 20,
    buttonStyle = GleapFeedbackButtonManager.FEEDBACK_BUTTON_BOTTOM_LEFT,
    headerColor2 = undefined,
    headerColor3 = undefined
  ) {
    runFunctionWhenDomIsReady(() => {
      injectStyledCSS(primaryColor, headerColor, buttonColor, borderRadius, backgroundColor, buttonX, buttonY, buttonStyle, headerColor2, headerColor3);
    });
  }

  /**
   * Sends a silent feedback report
   * @param {*} formData
   * @param {*} priority
   * @param {*} excludeData
   */
  static sendSilentCrashReport(
    description = '',
    priority = 'MEDIUM',
    excludeData = {
      screenshot: true,
      replays: true,
      attachments: true,
    }
  ) {
    return Gleap.sendSilentCrashReportWithFormData(
      {
        description,
      },
      priority,
      excludeData
    );
  }

  /**
   * Sends a silent feedback report
   * @param {*} formData
   * @param {*} priority
   * @param {*} excludeData
   */
  static sendSilentCrashReportWithFormData(
    formData,
    priority = 'MEDIUM',
    excludeData = {
      screenshot: true,
      replays: true,
      attachments: true,
    }
  ) {
    if (this.silentCrashReportSent) {
      return;
    }

    this.silentCrashReportSent = true;
    setTimeout(() => {
      this.silentCrashReportSent = false;
    }, 10000);

    const excludeDataCleaned = excludeData ? gleapDataParser(excludeData) : {};
    const sessionInstance = GleapSession.getInstance();
    if (!sessionInstance.ready) {
      return;
    }

    var newFormData = formData ? formData : {};
    if (sessionInstance.session.email) {
      newFormData.reportedBy = sessionInstance.session.email;
    }

    const feedback = new GleapFeedback('CRASH', priority, newFormData, true, excludeDataCleaned);
    feedback
      .sendFeedback()
      .then(() => {})
      .catch((error) => {});
  }

  /**
   * Shows a survey.
   *
   * The second argument is either a legacy format string ('survey', 'survey_full', 'survey_web')
   * or an options object: { format?: 'card' | 'full' | 'page', fields?: Record<string, string>,
   * personalToken?: string, container?: HTMLElement | string, resume?: boolean }.
   * @param {string} surveyId
   * @param {string|object} formatOrOptions
   */
  static showSurvey(surveyId, formatOrOptions = 'survey') {
    // Called before the session is ready (right after initialize): show it once it is.
    const sessionInstance = GleapSession.getInstance();
    if (!sessionInstance.ready) {
      sessionInstance.setOnSessionReady(() => {
        Gleap.showSurvey(surveyId, formatOrOptions);
      });
      return;
    }

    // The messenger reads the contact once, when the survey starts, to skip the contact questions
    // it already knows: wait for an identify / updateContact still in flight (capped).
    sessionInstance.onContactSettled(() => {
      const options = normalizeSurveyOptions(formatOrOptions);
      Gleap.startFeedbackFlowWithOptions(
        surveyId,
        {
          hideBackButton: true,
          format: options.appMode,
          survey: options,
        },
        true
      );
    });
  }

  /**
   * Starts a classic feedback form.
   */
  static startClassicForm(formId, showBackButton) {
    Gleap.startFeedbackFlowWithOptions(formId, {
      hideBackButton: !showBackButton,
    });
  }

  /**
   * Starts the bug reporting flow.
   */
  static startFeedbackFlow(feedbackFlow, showBackButton) {
    Gleap.startFeedbackFlowWithOptions(feedbackFlow, {
      hideBackButton: !showBackButton,
    });
  }

  /**
   * Starts the bug reporting flow.
   */
  static startFeedbackFlowWithOptions(feedbackFlow, options = {}, isSurvey = false) {
    // Right after Gleap.identify() (e.g. a user switch in the same browser) the previous contact's
    // session is still active: the messenger would file the report for that contact. Start once the
    // identify / updateContact in flight has landed (capped at 5 s; immediate when none is).
    GleapSession.getInstance().onContactSettled(() => {
      Gleap.startFeedbackFlowNow(feedbackFlow, options, isSurvey);
    });
  }

  static startFeedbackFlowNow(feedbackFlow, options = {}, isSurvey = false) {
    const { autostartDrawing, hideBackButton, format, survey } = options;
    const sessionInstance = GleapSession.getInstance();
    if (!sessionInstance.ready) {
      return;
    }

    // Initially set scroll position
    Gleap.getInstance().setGlobalDataItem('snapshotPosition', {
      x: window.scrollX,
      y: window.scrollY,
    });

    var action = 'start-feedbackflow';
    if (isSurvey) {
      action = 'start-survey';
    }

    const surveyOptions = isSurvey ? survey || normalizeSurveyOptions(format) : null;
    const appMode = surveyOptions ? surveyOptions.appMode : 'widget';

    // The page format renders inline: the messenger frame lives in the given container.
    // Every other survey format (and the widget) lives in document.body.
    GleapFrameManager.getInstance().setFrameHost(
      surveyOptions && surveyOptions.format === 'page' ? surveyOptions.container : null
    );
    GleapFrameManager.getInstance().setAppMode(appMode);
    GleapFrameManager.getInstance().surveyKeyboard = !!(surveyOptions && surveyOptions.format === 'page' && surveyOptions.keyboard);

    const messageData = {
      flow: feedbackFlow,
      hideBackButton: hideBackButton,
      // `format` stays the messenger app mode ('survey' | 'survey_full' | 'survey_web' | 'survey_page').
      format: surveyOptions ? appMode : format,
    };
    if (surveyOptions) {
      messageData.surveyFormat = surveyOptions.format;
      messageData.fields = surveyOptions.fields;
      if (surveyOptions.personalToken) {
        messageData.personalToken = surveyOptions.personalToken;
      }
      messageData.resume = surveyOptions.resume;
      if (surveyOptions.outboundAction) {
        messageData.outboundAction = surveyOptions.outboundAction;
      }
      if (surveyOptions.resumeData) {
        messageData.resumeData = surveyOptions.resumeData;
      }
      const safeArea = GleapFrameManager.getInstance().getSafeAreaInsets();
      // The card sheet floats above the home indicator, so the survey itself needs no bottom inset.
      messageData.safeArea = surveyOptions.format === 'card' ? { ...safeArea, bottom: 0 } : safeArea;
    }

    GleapFrameManager.getInstance().sendMessage(
      {
        name: action,
        data: messageData,
      },
      true
    );

    if (autostartDrawing) {
      GleapFrameManager.getInstance().showDrawingScreen('screenshot');
    } else {
      GleapFrameManager.getInstance().showWidget();
    }
  }

  /**
   * Opens the conversations overview.
   */
  static openConversations(showBackButton = true) {
    GleapFrameManager.getInstance().setAppMode('widget');

    GleapFrameManager.getInstance().sendMessage(
      {
        name: 'open-conversations',
        data: {
          hideBackButton: !showBackButton,
        },
      },
      true
    );

    GleapFrameManager.getInstance().showWidget();
  }

  /**
   * Opens a conversation
   */
  static openConversation(shareToken, showBackButton = true) {
    if (!shareToken) {
      return;
    }

    GleapFrameManager.getInstance().setAppMode('widget');

    GleapFrameManager.getInstance().sendMessage(
      {
        name: 'open-conversation',
        data: {
          shareToken,
          hideBackButton: !showBackButton,
        },
      },
      true
    );

    GleapFrameManager.getInstance().showWidget();
  }

  /**
   * Starts a new conversation
   */
  static startConversation(showBackButton = true) {
    Gleap.startBot('', showBackButton);
  }

  /**
   * Starts a new conversation and attaches the bot with the given id.
   */
  static startBot(botId, showBackButton = true) {
    // Creates a conversation: wait for an identify still in flight (see startFeedbackFlowWithOptions).
    GleapSession.getInstance().onContactSettled(() => {
      GleapFrameManager.getInstance().setAppMode('widget');
      GleapFrameManager.getInstance().sendMessage(
        {
          name: 'start-bot',
          data: {
            botId: botId ? botId : '',
            hideBackButton: !showBackButton,
          },
        },
        true
      );

      GleapFrameManager.getInstance().showWidget();
    });
  }

  /**
   * Starts a new conversation and attaches the bot with the given id.
   */
  static askAI(question, showBackButton = true) {
    // Creates a conversation: wait for an identify still in flight (see startFeedbackFlowWithOptions).
    GleapSession.getInstance().onContactSettled(() => {
      GleapFrameManager.getInstance().setAppMode('widget');
      GleapFrameManager.getInstance().sendMessage(
        {
          name: 'ask-ai',
          data: {
            question,
            hideBackButton: !showBackButton,
          },
        },
        true
      );

      GleapFrameManager.getInstance().showWidget();
    });
  }

  /**
   * Send a message to an agent programmatically.
   * @param {string} agentId
   * @param {string} message
   * @param {{ conversationId?: string, additionalContext?: object }} [options={}]
   * @returns {Promise<{ runId: string, status: string, response: string, conversationId?: string }>}
   */
  static sendAgentMessage(agentId, message, options = {}) {
    if (!agentId || !message) {
      return Promise.reject(new Error('agentId and message are required.'));
    }

    const body = {
      messages: [{ role: 'user', content: message.trim() }],
    };
    if (options.conversationId) body.conversationId = options.conversationId;
    if (options.additionalContext) body.additionalContext = options.additionalContext;

    // Stream under the hood, collect and return full response
    return new Promise((resolve, reject) => {
      let fullResponse = '';
      let conversationId = options.conversationId || null;
      let runId = null;

      AgentNetworkManager.getInstance().streamAgent(agentId, body, {
        onMeta: (data) => {
          if (data.conversationId) conversationId = data.conversationId;
          if (data.runId) runId = data.runId;
        },
        onToken: (data) => {
          fullResponse += data.content || '';
          if (options.onToken) options.onToken(data);
        },
        onDone: (data) => {
          resolve({
            runId: runId || data?.runId,
            status: data?.status || 'completed',
            response: fullResponse || data?.response || '',
            conversationId,
          });
        },
        onError: (data) => {
          reject(data);
        },
        onToolStart: () => {},
        onToolEnd: () => {},
      });
    });
  }

  /**
   * Clear agent conversation state from the cache.
   */
  static clearAgentConversation() {
    AgentNetworkManager.getInstance().clearCache();
  }

  /**
   * Create a headless agent chat instance.
   * Framework-agnostic state manager for AI agent conversations.
   * @param {object} options
   * @returns {GleapAgentChat}
   */
  static createAgentChat(options) {
    return new GleapAgentChat(options);
  }

  /**
   * Opens a help center collection
   */
  static openHelpCenterCollection(collectionId, showBackButton = true) {
    if (!collectionId) {
      return;
    }

    GleapFrameManager.getInstance().setAppMode('widget');

    GleapFrameManager.getInstance().sendMessage(
      {
        name: 'open-help-collection',
        data: {
          collectionId,
          hideBackButton: !showBackButton,
        },
      },
      true
    );

    GleapFrameManager.getInstance().showWidget();
  }

  /**
   * Opens a help article
   */
  static openHelpCenterArticle(articleId, showBackButton = true) {
    if (!articleId) {
      return;
    }

    GleapFrameManager.getInstance().setAppMode('widget');

    GleapFrameManager.getInstance().sendMessage(
      {
        name: 'open-help-article',
        data: {
          articleId,
          hideBackButton: !showBackButton,
        },
      },
      true
    );

    GleapFrameManager.getInstance().showWidget();
  }

  /**
   * Opens the help center.
   */
  static openHelpCenter(showBackButton = true) {
    GleapFrameManager.getInstance().setAppMode('widget');

    GleapFrameManager.getInstance().sendMessage(
      {
        name: 'open-helpcenter',
        data: {
          hideBackButton: !showBackButton,
        },
      },
      true
    );

    GleapFrameManager.getInstance().showWidget();
  }

  /**
   * Search for news articles in the help center
   */
  static searchHelpCenter(term, showBackButton = true) {
    if (!term) {
      return;
    }

    GleapFrameManager.getInstance().setAppMode('widget');

    GleapFrameManager.getInstance().sendMessage(
      {
        name: 'open-helpcenter-search',
        data: {
          term,
          hideBackButton: !showBackButton,
        },
      },
      true
    );

    GleapFrameManager.getInstance().showWidget();
  }

  /**
   * Opens a news article
   */
  static openNewsArticle(id, showBackButton = true) {
    if (!id) {
      return;
    }

    GleapFrameManager.getInstance().setAppMode('widget');

    GleapFrameManager.getInstance().sendMessage(
      {
        name: 'open-news-article',
        data: {
          id,
          hideBackButton: !showBackButton,
        },
      },
      true
    );

    GleapFrameManager.getInstance().showWidget();
  }

  /**
   * Open the checklists overview.
   */
  static openChecklists(showBackButton = true) {
    GleapFrameManager.getInstance().setAppMode('widget');

    GleapFrameManager.getInstance().sendMessage(
      {
        name: 'open-checklists',
        data: {
          hideBackButton: !showBackButton,
        },
      },
      true
    );

    GleapFrameManager.getInstance().showWidget();
  }

  /**
   * Starts a new checklist and opens it.
   */
  static startChecklist(outboundId, showBackButton = true, sharedKey = undefined) {
    if (!outboundId) {
      return false;
    }

    GleapFrameManager.getInstance().setAppMode('widget');
    GleapFrameManager.getInstance().sendMessage(
      {
        name: 'start-checklist',
        data: {
          outboundId: outboundId,
          hideBackButton: !showBackButton,
          ...(sharedKey ? { sharedKey: sharedKey } : {}),
        },
      },
      true
    );

    GleapFrameManager.getInstance().showWidget();

    return true;
  }

  /**
   * Open an existing checklist.
   */
  static openChecklist(checklistId, showBackButton = true) {
    if (!checklistId) {
      return;
    }

    GleapFrameManager.getInstance().setAppMode('widget');
    GleapFrameManager.getInstance().sendMessage(
      {
        name: 'open-checklist',
        data: {
          id: checklistId,
          hideBackButton: !showBackButton,
        },
      },
      true
    );

    GleapFrameManager.getInstance().showWidget();
  }

  /**
   * Gets the full checklist data by validating the outbound ID and fetching the data.
   * @param {string} outboundId - The outbound checklist ID to get data for.
   * @param {string} [sharedKey] - Optional shared key for the checklist.
   * @returns {Promise<object>} A promise that resolves with the full checklist data.
   *
   * Available events for checklist updates (use Gleap.on() to listen):
   * - 'checklist-loaded': Fired when a checklist is initially loaded
   * - 'checklist-update': Fired when checklist data is updated
   * - 'checklist-step-completed': Fired when a step is marked as completed
   * - 'checklist-completed': Fired when the entire checklist is completed
   */
  static getChecklistData(outboundId, sharedKey) {
    if (!outboundId) {
      return Promise.reject(new Error('outboundId is required'));
    }

    const networkManager = ChecklistNetworkManager.getInstance();

    // First validate the checklist to get the internal ID
    return networkManager.validateChecklist(outboundId, sharedKey).then((internalId) => {
      // Then fetch the full checklist data
      return networkManager.fetchChecklist(internalId);
    });
  }

  /**
   * Opens the news overview.
   */
  static openNews(showBackButton = true) {
    GleapFrameManager.getInstance().setAppMode('widget');

    GleapFrameManager.getInstance().sendMessage(
      {
        name: 'open-news',
        data: {
          hideBackButton: !showBackButton,
        },
      },
      true
    );

    GleapFrameManager.getInstance().showWidget();
  }

  /**
   * Opens the feature requests overview.
   */
  static openFeatureRequests(showBackButton = true) {
    GleapFrameManager.getInstance().setAppMode('widget');

    GleapFrameManager.getInstance().sendMessage(
      {
        name: 'open-feature-requests',
        data: {
          hideBackButton: !showBackButton,
        },
      },
      true
    );

    GleapFrameManager.getInstance().showWidget();
  }

  isLiveMode() {
    if (this.offlineMode === true) {
      return false;
    }

    var hostname = window.location.hostname;
    const isLocalHost =
      ['localhost', '127.0.0.1', '0.0.0.0', '', '::1'].includes(hostname) ||
      hostname.startsWith('192.168.') ||
      hostname.startsWith('10.0.') ||
      hostname.endsWith('.local') ||
      !hostname.includes('.');
    return !isLocalHost;
  }

  softReInitialize() {
    GleapFrameManager.getInstance().destroy();
    GleapConfigManager.getInstance()
      .start()
      .then(() => {
        // Update the feedback button.
        GleapFeedbackButtonManager.getInstance().refresh();

        // Inject the notification container
        GleapNotificationManager.getInstance().injectNotificationUI();
      })
      .catch(function (err) {
        console.warn('Failed to initialize Gleap.');
      });
  }

  /**
   * Performs an action.
   * @param {*} action
   */
  performActions(actions) {
    for (let i = 0; i < actions.length; i++) {
      const action = actions[i];
      if (action && action.actionType) {
        // Notification bubbles get their page rules evaluated at render time
        // (and re-evaluated on URL changes) by GleapNotificationManager. The
        // server marks outbound actions as sent on delivery, so suppressing
        // them here on an excluded page would consume the notification
        // without the user ever seeing it. Banners, modals, surveys, tours
        // and checklists opening the widget stay gated at arrival.
        const pageRulesCheckedAtRenderTime =
          action.actionType === 'notification' && action?.data?.checklist?.popupType !== 'widget';

        if (
          !pageRulesCheckedAtRenderTime &&
          (action.pageRules?.length > 0 || action.pageFilter) &&
          window &&
          window.location
        ) {
          const passed = checkPageRules(window.location.href, action);

          if (!passed) {
            continue;
          }
        }

        if (action.actionType === 'notification') {
          if (action?.data?.checklist?.popupType === 'widget') {
            Gleap.openChecklist(action.data.checklist.id, true);
          } else {
            if (!this.disableInAppNotifications) {
              Gleap.showNotification(action);
            }
          }
        } else if (action.actionType === 'banner') {
          Gleap.showBanner(action);
        } else if (action.actionType === 'modal') {
          Gleap.showModal(action);
        } else if (action.actionType === 'tour') {
          Gleap.startProductTourWithConfig(action.outbound, action.data, false);
        } else {
          // An inline survey page owns the messenger frame: never swap it for a triggered survey.
          if (GleapFrameManager.getInstance().appMode === 'survey_page') {
            continue;
          }
          Gleap.showSurvey(action.actionType, {
            format: action.format,
            resume: action.resume === true,
            resumeData: action.resume === true ? action.data : undefined,
            outboundAction: action._id || action.id,
          });
        }
      }
    }
  }

  static startProductTour(tourId, checkStartUrl = false) {
    const self = this;
    GleapSession.getInstance()
      .startProductTourConfig(tourId)
      .then((config) => {
        if (checkStartUrl && config?.startURL && !isTourStartPage(config.startURL, window.location.href)) {
          window.location.href = Gleap.buildTourStartUrl(config.startURL, tourId);
          return;
        }

        self.startProductTourWithConfig(tourId, config, true);
      })
      .catch((error) => {});
  }

  // Adds the tour params to the start URL, keeping its own query (e.g. ?view=list) and hash.
  static buildTourStartUrl(startURL, tourId) {
    try {
      const url = new URL(startURL, window.location.href);
      url.searchParams.set('gleap_tour', tourId);
      url.searchParams.set('gleap_tour_delay', '1');
      return url.toString();
    } catch (exp) {
      const [base, hash] = startURL.split('#');
      const separator = base.includes('?') ? '&' : '?';
      return `${base}${separator}gleap_tour=${encodeURIComponent(tourId)}&gleap_tour_delay=1${
        hash !== undefined ? `#${hash}` : ''
      }`;
    }
  }

  static checkForUncompletedTour() {
    const tourData = GleapProductTours.getInstance().loadUncompletedTour();
    if (tourData) {
      GleapProductTours.getInstance().startWithConfig(tourData.tourId, tourData.tourData, 500);
    }
  }

  static startProductTourWithConfig(tourId, config, manually = false) {
    GleapProductTours.getInstance().startWithConfig(tourId, config, 0, manually);
  }

  static showBanner(data) {
    try {
      GleapBannerManager.getInstance().showBanner(data);
    } catch (e) {}
  }

  static showModal(data) {
    try {
      GleapModalManager.getInstance().showModal(data);
    } catch (e) {}
  }

  static showNotification(data) {
    GleapNotificationManager.getInstance().showNotification(data);
  }

  /**
   * Sets a global data value
   * @param {*} key
   * @param {*} value
   */
  setGlobalDataItem(key, value) {
    this.globalData[key] = value;
  }

  /**
   * Gets a global data value
   * @param {*} key
   * @returns
   */
  getGlobalDataItem(key) {
    return this.globalData[key];
  }

  /**
   * Takes the current replay and assigns it to the global data array.
   */
  takeCurrentReplay() {
    const replayData = GleapReplayRecorder.getInstance().getReplayData();

    // Only attach the replay when it actually captured something. A stopped or
    // not-yet-started recorder returns an empty buffer (no startDate, no
    // events); attaching that produces a ticket that advertises a web replay
    // but plays back blank. Leaving webReplay null keeps the ticket honest.
    const hasReplayData =
      replayData && replayData.startDate && Array.isArray(replayData.events) && replayData.events.length > 0;

    this.setGlobalDataItem('webReplay', hasReplayData ? replayData : null);
  }
}

// Check for unperformed Gleap actions.
if (typeof window !== 'undefined') {
  const GleapActions = window.GleapActions;
  if (GleapActions && GleapActions.length > 0) {
    for (var i = 0; i < GleapActions.length; i++) {
      const GLAction = GleapActions[i];
      if (GLAction && GLAction.e && Gleap[GLAction.e]) {
        Gleap[GLAction.e].apply(Gleap, GLAction.a);
      }
    }
  }
}

const handleGleapLink = (href) => {
  try {
    const urlParts = href.split('/');
    const type = urlParts[2];
    if (type === 'article') {
      const identifier = urlParts[3];
      Gleap.openHelpCenterArticle(identifier, true);
    }

    if (type === 'collection') {
      const identifier = urlParts[3];
      Gleap.openHelpCenterCollection(identifier, true);
    }

    if (type === 'flow') {
      const identifier = urlParts[3];
      Gleap.startFeedbackFlow(identifier, true);
    }

    if (type === 'survey') {
      const identifier = urlParts[3];
      Gleap.showSurvey(identifier);
    }

    if (type === 'bot') {
      const identifier = urlParts[3];
      Gleap.startBot(identifier, true);
    }

    if (type === 'news') {
      const identifier = urlParts[3];
      Gleap.openNewsArticle(identifier, true);
    }

    if (type === 'checklist') {
      const identifier = urlParts[3];
      Gleap.startChecklist(identifier, true, urlParts[4]);
    }

    if (type === 'tour') {
      const identifier = urlParts[3];
      Gleap.startProductTour(identifier);
    }
  } catch (e) {
    console.error('Failed to handle Gleap link: ', href);
  }
};

export {
  AgentNetworkManager,
  dispatchSSEEvent,
  GleapAdminManager,
  GleapAgentChat,
  GleapAgentToolManager,
  GleapAiChatbarManager,
  GleapAudioManager,
  GleapBannerManager,
  GleapCaptureManager,
  GleapClickListener,
  GleapConfigManager,
  GleapConsoleLogManager,
  GleapCustomActionManager,
  GleapCustomDataManager,
  GleapEventManager,
  GleapFeedback,
  GleapFeedbackButtonManager,
  GleapFrameManager,
  GleapMarkerManager,
  GleapMetaDataManager,
  GleapModalManager,
  GleapNetworkIntercepter,
  GleapNotificationManager,
  GleapPreFillManager,
  GleapProductTours,
  GleapReplayRecorder,
  GleapSession,
  GleapShortcutListener,
  GleapStreamedEvent,
  GleapTabCommunication,
  GleapTagManager,
  GleapThemeManager,
  GleapTranslationManager,
  handleGleapLink,
  parseSSEStream,
};

export default Gleap;
