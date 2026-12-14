(() => {
  // node_modules/@openchamber/sdk/dist/api-version.js
  var OPENCHAMBER_SDK_CHANNEL = "openchamber.sdk";
  var OPENCHAMBER_SDK_API_VERSION = 1;

  // node_modules/@openchamber/sdk/dist/scrollbar-style.js
  var GUEST_SCROLLING_ATTRIBUTE = "data-oc-scrolling";
  var GUEST_SCROLLBAR_CSS = `
:root {
  /* Quiet at rest like the app's own thumbs; hover gives a clear grab target. */
  --oc-scrollbar-thumb: color-mix(in srgb, var(--oc-muted, currentColor) 18%, transparent);
  --oc-scrollbar-thumb-hover: color-mix(in srgb, var(--oc-muted, currentColor) 36%, transparent);
  scrollbar-gutter: stable;
}
* {
  scrollbar-width: thin;
  scrollbar-color: transparent transparent;
}
:hover, [${GUEST_SCROLLING_ATTRIBUTE}] {
  scrollbar-color: var(--oc-scrollbar-thumb) transparent;
}
/* Chromium's standard scrollbar properties otherwise override its pseudo-elements. */
@supports selector(::-webkit-scrollbar) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-width: auto; scrollbar-color: auto; }
  ::-webkit-scrollbar { width: 6px; height: 6px; background: transparent; }
  ::-webkit-scrollbar-track { background: transparent; }
  ::-webkit-scrollbar-thumb {
    background: transparent;
    border-radius: 999px;
    min-width: 24px;
    min-height: 24px;
  }
  :hover::-webkit-scrollbar-thumb, [${GUEST_SCROLLING_ATTRIBUTE}]::-webkit-scrollbar-thumb { background: var(--oc-scrollbar-thumb); }
  ::-webkit-scrollbar-thumb:hover { background: var(--oc-scrollbar-thumb-hover); }
  ::-webkit-scrollbar-corner { background: transparent; }
  ::-webkit-scrollbar-button { display: none; width: 0; height: 0; }
}
@media (forced-colors: active) {
  *, :hover, [${GUEST_SCROLLING_ATTRIBUTE}] { scrollbar-color: auto; }
  ::-webkit-scrollbar-thumb, ::-webkit-scrollbar-thumb:hover { background: CanvasText; }
}
`;
  function installGuestScrollbarActivity(doc) {
    const root = doc.documentElement;
    if (root.hasAttribute("data-oc-scrollbar-activity"))
      return;
    root.setAttribute("data-oc-scrollbar-activity", "");
    const timers = /* @__PURE__ */ new WeakMap();
    doc.addEventListener("scroll", (event) => {
      const target = event.target === doc ? root : event.target;
      if (!(target instanceof Element))
        return;
      if (!target.hasAttribute("data-oc-scrolling"))
        target.setAttribute("data-oc-scrolling", "");
      const pending = timers.get(target);
      if (pending !== void 0)
        clearTimeout(pending);
      timers.set(target, setTimeout(() => {
        timers.delete(target);
        target.removeAttribute("data-oc-scrolling");
      }, 1e3));
    }, { capture: true, passive: true });
  }
  var GUEST_SCROLLBAR_SCRIPT = `(${installGuestScrollbarActivity.toString()})(document);`;

  // node_modules/@openchamber/sdk/dist/workspace.js
  var GUEST_STORAGE_KEY_MAX = 128;
  var GUEST_STORAGE_VALUE_BYTES = 65536;

  // node_modules/@openchamber/sdk/dist/shells.js
  var GUEST_SHELL_ID_MAX = 128;
  var GUEST_SHELL_OUTPUT_TAIL_MAX = 65536;

  // node_modules/@openchamber/sdk/dist/microphone.js
  var GUEST_MICROPHONE_SAMPLE_RATE_MIN = 8e3;
  var GUEST_MICROPHONE_SAMPLE_RATE_MAX = 192e3;
  var GUEST_MICROPHONE_OPEN_TIMEOUT_MS = 12e4;
  var createSampleQueue = (capacity) => {
    const chunks = [];
    let offset = 0;
    let queued = 0;
    return {
      push: (samples) => {
        chunks.push(samples);
        queued += samples.length;
        while (queued - offset > capacity && chunks.length > 1) {
          const dropped = chunks.shift();
          queued -= dropped?.length ?? 0;
          offset = 0;
        }
      },
      pull: (out) => {
        let written = 0;
        while (written < out.length && chunks.length > 0) {
          const head = chunks[0];
          const count = Math.min(out.length - written, head.length - offset);
          out.set(head.subarray(offset, offset + count), written);
          written += count;
          offset += count;
          if (offset >= head.length) {
            chunks.shift();
            queued -= head.length;
            offset = 0;
          }
        }
        out.fill(0, written);
      },
      clear: () => {
        chunks.length = 0;
        offset = 0;
        queued = 0;
      },
      get size() {
        return queued - offset;
      }
    };
  };

  // node_modules/@openchamber/sdk/dist/status-controls.js
  var GUEST_STATUS_CONTROLS_MAX = 4;
  var GUEST_STATUS_CONTROL_ID = /^[a-z][a-z0-9-]{0,39}$/;
  var GUEST_STATUS_CONTROL_LABEL_MAX = 60;
  var GUEST_STATUS_CONTROL_OPTIONS_MAX = 16;
  var GUEST_STATUS_CONTROL_VALUE_MAX = 80;
  var isControlObject = (value) => Object(value) === value && !Array.isArray(value);
  var hasOnlyKeys = (value, keys) => Object.keys(value).every((key) => keys.includes(key));
  var isLabel = (value) => String(value) === value && value.length >= 1 && value.length <= GUEST_STATUS_CONTROL_LABEL_MAX;
  var isValue = (value) => String(value) === value && value.length >= 1 && value.length <= GUEST_STATUS_CONTROL_VALUE_MAX;
  var isGuestStatusControls = (controls) => {
    if (!Array.isArray(controls) || controls.length > GUEST_STATUS_CONTROLS_MAX)
      return false;
    const ids = /* @__PURE__ */ new Set();
    for (const control of controls) {
      if (!isControlObject(control) || !GUEST_STATUS_CONTROL_ID.test(control.id) || !isLabel(control.label))
        return false;
      if (control.disabled !== void 0 && control.disabled !== true && control.disabled !== false)
        return false;
      if (ids.has(control.id))
        return false;
      ids.add(control.id);
      if (control.kind === "button") {
        if (!hasOnlyKeys(control, ["kind", "id", "label", "disabled"]))
          return false;
        continue;
      }
      if (control.kind !== "select" || !hasOnlyKeys(control, ["kind", "id", "label", "value", "options", "disabled"]))
        return false;
      if (!isValue(control.value) || !Array.isArray(control.options) || control.options.length < 1 || control.options.length > GUEST_STATUS_CONTROL_OPTIONS_MAX)
        return false;
      const values = /* @__PURE__ */ new Set();
      for (const option of control.options) {
        if (!isControlObject(option) || !hasOnlyKeys(option, ["value", "label"]) || !isValue(option.value) || !isLabel(option.label) || values.has(option.value))
          return false;
        values.add(option.value);
      }
      if (!values.has(control.value))
        return false;
    }
    return true;
  };

  // node_modules/@openchamber/sdk/dist/manifest.js
  var GUEST_PROVIDER_LOGO_BYTES_MAX = 1024 * 1024;
  var TRACKER_URL_TOKENS = ["{id}", "{segment}", "{segments+}"];
  var TRACKER_URL_TOKEN_SET = new Set(TRACKER_URL_TOKENS);

  // node_modules/@openchamber/sdk/dist/session-events.js
  var GUEST_SESSION_EVENT_TYPES = [
    "turn-finished",
    "turn-failed",
    "permission-asked",
    "question-asked",
    "turn-started",
    "session-created",
    "session-archived",
    "session-deleted"
  ];
  var SESSION_EVENTS_IDLE_MS = 10 * 6e4;
  var EVENT_TYPES = new Set(GUEST_SESSION_EVENT_TYPES);

  // node_modules/@openchamber/sdk/dist/service-host.js
  var SERVICE_SCHEDULE_IDLE_MS = 10 * 6e4;
  var MENTIONS_IDLE_MS = 10 * 6e4;

  // node_modules/@openchamber/sdk/dist/file-editor.js
  var GUEST_FILE_EDITOR_CONTENT_MAX = 2e7;
  var GUEST_FILE_EDITOR_VERSION_MAX = 256;
  var fileEditorPayloadSize = (value) => "bytes" in value ? value.bytes.byteLength : value.content.length;
  var sameFileEditorDocument = (left, right) => {
    if (left.path !== right.path || left.readOnly !== right.readOnly)
      return false;
    if (left.encoding === "text" || right.encoding === "text") {
      return left.encoding === "text" && right.encoding === "text" && left.content === right.content;
    }
    if (left.bytes.byteLength !== right.bytes.byteLength)
      return false;
    for (let index = 0; index < left.bytes.byteLength; index += 1) {
      if (left.bytes[index] !== right.bytes[index])
        return false;
    }
    return true;
  };

  // node_modules/@openchamber/sdk/dist/popover.js
  var GUEST_POPOVER_ID = /^[A-Za-z0-9_-]{1,80}$/;
  var GUEST_POPOVER_COORDINATE_MAX = 1e5;
  var GUEST_POPOVER_WIDTH_MIN = 160;
  var GUEST_POPOVER_WIDTH_MAX = 640;
  var GUEST_POPOVER_HEIGHT_MIN = 48;
  var GUEST_POPOVER_HEIGHT_MAX = 480;
  var GUEST_POPOVER_DATA_MAX = 16e3;
  var GUEST_POPOVER_DATA_DEPTH_MAX = 32;
  var GUEST_POPOVER_SIDES = ["left", "right", "top", "bottom"];
  var hasBoundedJsonTree = (value, depth = 0, budget = { remaining: GUEST_POPOVER_DATA_MAX }) => {
    if (--budget.remaining < 0 || depth >= GUEST_POPOVER_DATA_DEPTH_MAX)
      return false;
    if (value === null)
      return true;
    const children = Array.isArray(value) ? value : Object(value) === value ? Object.values(value) : [];
    for (const item of children) {
      if (!hasBoundedJsonTree(item, depth + 1, budget))
        return false;
    }
    return true;
  };
  var isFiniteJson = (value) => {
    if (value === null || value === true || value === false)
      return true;
    if (Array.isArray(value))
      return Object.keys(value).every((key) => /^(0|[1-9]\d*)$/.test(key) && Number(key) < value.length) && value.every(isFiniteJson);
    if (Object(value) === value) {
      const prototype = Object.getPrototypeOf(value);
      return (prototype === null || prototype === Object.prototype) && Object.values(value).every(isFiniteJson);
    }
    return String(value) === value || Number.isFinite(value);
  };
  var isGuestPopoverRequest = (request) => {
    try {
      if (String(request.id) !== request.id || !GUEST_POPOVER_ID.test(request.id) || !Number.isFinite(request.anchor.x) || Math.abs(request.anchor.x) > GUEST_POPOVER_COORDINATE_MAX || !Number.isFinite(request.anchor.y) || Math.abs(request.anchor.y) > GUEST_POPOVER_COORDINATE_MAX || !Number.isFinite(request.anchor.width) || !Number.isFinite(request.anchor.height) || request.anchor.width <= 0 || request.anchor.height <= 0 || request.anchor.width > GUEST_POPOVER_COORDINATE_MAX || request.anchor.height > GUEST_POPOVER_COORDINATE_MAX || !Number.isInteger(request.width) || request.width < GUEST_POPOVER_WIDTH_MIN || request.width > GUEST_POPOVER_WIDTH_MAX || !Number.isInteger(request.height) || request.height < GUEST_POPOVER_HEIGHT_MIN || request.height > GUEST_POPOVER_HEIGHT_MAX || request.side !== void 0 && !GUEST_POPOVER_SIDES.includes(request.side) || request.focus !== void 0 && request.focus !== true && request.focus !== false || !hasBoundedJsonTree(request.data) || !isFiniteJson(request.data))
        return false;
      return JSON.stringify(request.data).length <= GUEST_POPOVER_DATA_MAX;
    } catch {
      return false;
    }
  };

  // node_modules/@openchamber/sdk/dist/navigation.js
  var GUEST_COMMIT_SHA = /^[0-9a-f]{7,64}$/i;
  var isGuestCommitSha = (value) => GUEST_COMMIT_SHA.test(value);
  var GUEST_WALKTHROUGH_BASE_MAX = 255;
  var guestNavigationCalls = (request, nextId2, refuse) => ({
    openCommit: (sha) => isGuestCommitSha(sha) ? request({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: "open-commit", id: nextId2(), payload: { sha } }) : refuse("Commit id must be 7 to 64 hex characters."),
    openWalkthrough: ({ base }) => {
      const trimmed = base.trim();
      if (!trimmed || trimmed.length > GUEST_WALKTHROUGH_BASE_MAX)
        return refuse(`Base must contain 1 to ${GUEST_WALKTHROUGH_BASE_MAX} characters.`);
      return request({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: "open-walkthrough", id: nextId2(), payload: { base: trimmed } });
    }
  });

  // node_modules/@openchamber/sdk/dist/contract.js
  var GUEST_BLOCK_ANSWER_MAX = 2e3;
  var GUEST_FILE_STAT_KINDS = ["file", "directory", "other", "missing"];
  var isStartSessionResult = (value) => Boolean(value && "sessionId" in value);
  var isPromptResult = (value) => Boolean(value && "sent" in value && !("sessionId" in value));
  var GUEST_TOAST_MAX = 500;
  var GUEST_CLIPBOARD_TEXT_MAX = 32e3;
  var GUEST_COMPOSE_TEXT_MAX = 16e3;
  var GUEST_ATTACH_ID_MAX = 128;
  var GUEST_ATTACH_TITLE_MAX = 200;
  var GUEST_ATTACH_URL_MAX = 2e3;
  var GUEST_ATTACH_TEXT_MAX = 16e3;
  var GUEST_ATTACH_AUTHOR_MAX = 80;
  var GUEST_ATTACH_BRANCH_MAX = 200;
  var GUEST_ATTACH_DATA_MAX = 16e3;
  var GUEST_REQUEST_PATH_MAX = 2e3;
  var GUEST_REQUEST_TIMEOUT_MS = 2e4;
  var GUEST_FILE_PATH_MAX = 1024;
  var GUEST_FILE_CONTENT_MAX = 2e6;
  var GUEST_GENERATE_PROMPT_MAX = 64e3;
  var GUEST_GENERATE_SYSTEM_MAX = 8e3;
  var GUEST_GENERATE_OUTPUT_TOKENS_MAX = 4e3;
  var GUEST_GENERATE_TIMEOUT_MS = 96e4;
  var GUEST_GENERATE_LATE_KEEP_MS = 60 * 6e4;
  var GUEST_BADGE_MAX = 999;
  var GUEST_FRAME_HEIGHT_MAX = 1e4;
  var GUEST_RESOLVE_ERROR_MAX = 500;
  var HOST_REQUEST_ERROR_CODES = [
    "HOST_UNAVAILABLE",
    "HOST_TIMEOUT",
    "HOST_REJECTED",
    "DISCONNECTED",
    "DISABLED",
    "BAD_PATH",
    "NO_INTEGRATION",
    "NO_SERVICE",
    "SERVICE_FAILED",
    "REQUEST_FAILED",
    "RESPONSE_TOO_LARGE",
    "NO_SESSION",
    "SESSION_BUSY",
    "NOT_GRANTED",
    "NO_DIRECTORY",
    "NOT_FOUND",
    "FILE_TOO_LARGE",
    "DENIED",
    "NO_MODEL",
    "MODEL_FAILED",
    "UNSUPPORTED"
  ];
  var SERVICE_STATUS_VALUES = ["stopped", "starting", "ready", "failed"];
  var hostRequestErrorCodeSet = new Set(HOST_REQUEST_ERROR_CODES);
  var isHostRequestErrorCode = (value) => hostRequestErrorCodeSet.has(value);
  var resolveHostRequestErrorCode = (value) => value && isHostRequestErrorCode(value) ? value : "HOST_REJECTED";
  var isJsonValue = (value) => {
    if (value === void 0)
      return false;
    if (value === null || value === true || value === false)
      return true;
    if (String(value) === value)
      return true;
    if (Number(value) === value)
      return Number.isFinite(value);
    if (Array.isArray(value))
      return value.every(isJsonValue);
    if (Object(value) === value)
      return Object.values(value).every(isJsonValue);
    return false;
  };
  var isAttachData = (value) => isJsonValue(value) && JSON.stringify(value).length <= GUEST_ATTACH_DATA_MAX;
  var clampBranch = (value) => value?.trim().slice(0, GUEST_ATTACH_BRANCH_MAX) ?? "";
  var clampAttachRequest = (request) => {
    const id = request.id.trim().slice(0, GUEST_ATTACH_ID_MAX);
    const title = request.title.trim().slice(0, GUEST_ATTACH_TITLE_MAX);
    const url = request.url.trim().slice(0, GUEST_ATTACH_URL_MAX);
    const text = request.text?.trim().slice(0, GUEST_ATTACH_TEXT_MAX);
    const author = request.author?.trim().slice(0, GUEST_ATTACH_AUTHOR_MAX);
    const kind = request.kind === "pull" ? "pull" : "issue";
    const next = {
      providerId: request.providerId.trim(),
      id,
      title: title || id,
      url,
      kind
    };
    if (text) {
      next.text = text;
    }
    if (author) {
      next.author = author;
    }
    if (kind === "pull") {
      const head = clampBranch(request.branches?.head);
      const base = clampBranch(request.branches?.base);
      if (head && base) {
        next.branches = { head, base };
      }
    }
    if (isAttachData(request.data)) {
      next.data = request.data;
    }
    return next;
  };
  var clampStartSessionRequest = (request) => {
    const next = clampAttachRequest(request);
    if (request.projectId)
      next.projectId = request.projectId;
    if (request.navigation)
      next.navigation = request.navigation;
    if (request.worktree) {
      next.worktree = request.worktree;
    }
    return next;
  };
  var clampPromptRequest = (request) => {
    const next = {
      text: request.text.trim().slice(0, GUEST_COMPOSE_TEXT_MAX)
    };
    if (request.send) {
      next.send = true;
    }
    return next;
  };
  var clampBadgeCount = (count) => {
    if (count === null || !Number.isFinite(count))
      return null;
    return Math.min(GUEST_BADGE_MAX, Math.max(0, Math.round(count)));
  };
  var clampFrameHeight = (height) => {
    if (!Number.isFinite(height))
      return 0;
    return Math.min(GUEST_FRAME_HEIGHT_MAX, Math.max(0, Math.ceil(height)));
  };
  var isGuestFilePath = (value) => value.length > 0 && value.length <= GUEST_FILE_PATH_MAX && !value.includes("\0") && !value.includes("\\");
  var isGuestRequestPath = (value) => {
    if (!value.startsWith("/") || value.includes("\0") || value.includes("\\") || value.includes("://")) {
      return false;
    }
    if (value.length > GUEST_REQUEST_PATH_MAX) {
      return false;
    }
    const segments = value.split("/");
    return !segments.some((segment) => segment === "." || segment === "..");
  };
  var serviceStatusSet = new Set(SERVICE_STATUS_VALUES);
  var isServiceStatusResult = (value) => Boolean(value && "status" in value && serviceStatusSet.has(String(value.status)) && !("body" in value));
  var isGuestRequestResult = (value) => Boolean(value && "status" in value && "body" in value && Number.isInteger(value.status));
  var isFileReadResult = (value) => Boolean(value && "content" in value && String(value.content) === value.content);
  var isFileWriteResult = (value) => Boolean(value && "written" in value && value.written === true);
  var isFileListResult = (value) => Boolean(value && "entries" in value && Array.isArray(value.entries));
  var fileStatKindSet = new Set(GUEST_FILE_STAT_KINDS);
  var isFileStatResult = (value) => Boolean(value && "kind" in value && "size" in value && fileStatKindSet.has(String(value.kind)) && Number.isFinite(value.size));
  var isGenerateResult = (value) => Boolean(value && "text" in value && String(value.text) === value.text && !("status" in value));
  var HOST_PUSH_TYPES = /* @__PURE__ */ new Set([
    "workspace",
    "shells",
    "ready",
    "directory",
    "session",
    "connection",
    "settings",
    "session-lifecycle",
    "item",
    "resolve",
    "action",
    "service-event",
    "status-control-event",
    "popover-closed",
    "file-open",
    "file-snapshot",
    "file-saved",
    "generate-late",
    "microphone-audio",
    "microphone-ended"
  ]);
  var asWireRecord = (data) => Object(data) === data ? data : null;
  var isNonEmptyString = (value) => String(value) === value && value.length > 0;
  var readResultMessage = (wire) => {
    if (!isNonEmptyString(wire.id))
      return null;
    if (wire.ok === true) {
      const message = {
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "result",
        id: wire.id,
        ok: true
      };
      if (Object(wire.payload) === wire.payload) {
        message.payload = wire.payload;
      }
      return message;
    }
    if (wire.ok === false && isNonEmptyString(wire.error)) {
      return {
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "result",
        id: wire.id,
        ok: false,
        error: wire.error,
        code: resolveHostRequestErrorCode(isNonEmptyString(wire.code) ? wire.code : void 0)
      };
    }
    return null;
  };
  var readHostMessage = (data) => {
    const wire = asWireRecord(data);
    if (!wire || wire.channel !== OPENCHAMBER_SDK_CHANNEL || wire.v !== OPENCHAMBER_SDK_API_VERSION)
      return null;
    if (wire.type === "result")
      return readResultMessage(wire);
    if (!HOST_PUSH_TYPES.has(String(wire.type)) || Object(wire.payload) !== wire.payload)
      return null;
    return wire;
  };

  // node_modules/@openchamber/sdk/dist/host.js
  var isKeyEvent = (event) => "key" in event && "metaKey" in event && "ctrlKey" in event;
  var isSaveShortcut = (event) => (event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "s";
  var HostRequestError = class extends Error {
    code;
    constructor(code, message) {
      super(message);
      this.name = "HostRequestError";
      this.code = code;
    }
  };
  var rejectBadPath = () => Promise.reject(new HostRequestError("BAD_PATH", 'Request path must start with "/" and stay on the declared origin.'));
  var rejectBadFilePath = () => Promise.reject(new HostRequestError("BAD_PATH", `File path must be 1 to ${GUEST_FILE_PATH_MAX} characters without NUL or backslash.`));
  var deviceStorageScope = (options) => {
    if (options === void 0)
      return void 0;
    if (Object(options) !== options || Array.isArray(options) || options.scope !== void 0 && options.scope !== "instance" && options.scope !== "device") {
      throw new HostRequestError("HOST_REJECTED", 'Storage scope must be "instance" or "device".');
    }
    return options.scope === "device" ? "device" : void 0;
  };
  var nextId = (n) => {
    n.value += 1;
    return `oc-${n.value}`;
  };
  var connectHost = (options = {}) => {
    const target = options.target ?? ("window" in globalThis ? window : null);
    if (!target) {
      throw new HostRequestError("HOST_UNAVAILABLE", "No window. connectHost runs in a browser frame.");
    }
    const acceptSource = options.acceptSource ?? ((source) => source === target.parent);
    const requestTimeoutMs = options.requestTimeoutMs ?? GUEST_REQUEST_TIMEOUT_MS;
    const readyListeners = /* @__PURE__ */ new Set();
    const directoryListeners = /* @__PURE__ */ new Set();
    const sessionListeners = /* @__PURE__ */ new Set();
    const lifecycleListeners = /* @__PURE__ */ new Set();
    const connectionListeners = /* @__PURE__ */ new Set();
    const settingsListeners = /* @__PURE__ */ new Set();
    const itemListeners = /* @__PURE__ */ new Set();
    const blockListeners = /* @__PURE__ */ new Set();
    const serviceEventListeners = /* @__PURE__ */ new Set();
    const statusControlListeners = /* @__PURE__ */ new Set();
    const popoverClosedListeners = /* @__PURE__ */ new Set();
    const lateGenerateListeners = /* @__PURE__ */ new Set();
    const unclaimedLateGenerate = [];
    let resolveHandler = null;
    let actionHandler = null;
    const fileOpenListeners = /* @__PURE__ */ new Set();
    const fileSavedListeners = /* @__PURE__ */ new Set();
    let fileSnapshotHandler = null;
    let lastFile = null;
    let saveShortcutInstalled = false;
    const pending = /* @__PURE__ */ new Map();
    const workspaceListeners = /* @__PURE__ */ new Map();
    const shellsListeners = /* @__PURE__ */ new Map();
    let disposed = false;
    const ids = { value: 0 };
    let lastReady = null;
    let lastLifecycle = null;
    let popoverPointerActive = false;
    let popoverFocusActive = false;
    let popoverActivityReported = null;
    let microphone = null;
    const lifecycleFromSession = (session) => {
      if (!session)
        return null;
      return {
        sessionId: session.id,
        phase: session.busy ? "started" : "completed"
      };
    };
    const post = (message) => {
      target.parent.postMessage(message, "*");
    };
    const listenForLateGenerate = () => {
      if (disposed || target.parent === target || lateGenerateListeners.size === 0 || lastReady?.features?.lateGenerateResults !== true)
        return;
      post({ channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION, type: "generate-late-listen" });
    };
    const emit = (listeners, value) => {
      for (const listener of listeners) {
        try {
          listener(value);
        } catch (error) {
          console.error(error);
        }
      }
    };
    const onMessage = (event) => {
      if (!(event instanceof MessageEvent))
        return;
      if (!acceptSource(event.source))
        return;
      const message = readHostMessage(event.data);
      if (!message)
        return;
      if (message.type === "workspace") {
        const listener = workspaceListeners.get(message.payload.subscriptionId);
        if (listener)
          emit([listener], message.payload.snapshot);
        return;
      }
      if (message.type === "shells") {
        const listener = shellsListeners.get(message.payload.subscriptionId);
        if (listener)
          emit([listener], message.payload.snapshot);
        return;
      }
      if (message.type === "microphone-audio") {
        microphone?.queue.push(message.payload.samples);
        return;
      }
      if (message.type === "microphone-ended") {
        const open = microphone;
        if (!open)
          return;
        microphone = null;
        open.release();
        emit(open.endedListeners, message.payload.reason);
        return;
      }
      if (message.type === "ready") {
        lastReady = message.payload;
        lastLifecycle = lifecycleFromSession(message.payload.session);
        emit(readyListeners, message.payload);
        emit(directoryListeners, message.payload.directory);
        emit(sessionListeners, message.payload.session);
        if (lastLifecycle) {
          emit(lifecycleListeners, lastLifecycle);
        }
        emit(connectionListeners, message.payload.connection);
        emit(settingsListeners, message.payload.settings);
        emit(itemListeners, message.payload.item);
        if (message.payload.block)
          emit(blockListeners, message.payload.block);
        listenForLateGenerate();
        return;
      }
      if (message.type === "service-event") {
        emit(serviceEventListeners, message.payload);
        return;
      }
      if (message.type === "generate-late") {
        if (lateGenerateListeners.size === 0)
          unclaimedLateGenerate.push(message.payload);
        else
          emit(lateGenerateListeners, message.payload);
        return;
      }
      if (message.type === "directory") {
        if (lastReady) {
          lastReady = { ...lastReady, directory: message.payload.directory };
        }
        emit(directoryListeners, message.payload.directory);
        return;
      }
      if (message.type === "session") {
        if (lastReady) {
          lastReady = { ...lastReady, session: message.payload.session };
        }
        if (!message.payload.session) {
          lastLifecycle = null;
        } else if (lastLifecycle?.sessionId !== message.payload.session.id) {
          lastLifecycle = lifecycleFromSession(message.payload.session);
        }
        emit(sessionListeners, message.payload.session);
        return;
      }
      if (message.type === "session-lifecycle") {
        lastLifecycle = message.payload;
        emit(lifecycleListeners, message.payload);
        return;
      }
      if (message.type === "connection") {
        if (lastReady) {
          lastReady = { ...lastReady, connection: message.payload.connection };
        }
        emit(connectionListeners, message.payload.connection);
        return;
      }
      if (message.type === "settings") {
        if (lastReady) {
          lastReady = { ...lastReady, settings: message.payload.settings };
        }
        emit(settingsListeners, message.payload.settings);
        return;
      }
      if (message.type === "item") {
        if (lastReady) {
          lastReady = { ...lastReady, item: message.payload.item };
        }
        emit(itemListeners, message.payload.item);
        return;
      }
      if (message.type === "status-control-event") {
        emit(statusControlListeners, message.payload);
        return;
      }
      if (message.type === "popover-closed") {
        emit(popoverClosedListeners, message.payload);
        return;
      }
      if (message.type === "action") {
        const answer = (payload) => {
          if (!disposed)
            post({
              channel: OPENCHAMBER_SDK_CHANNEL,
              v: OPENCHAMBER_SDK_API_VERSION,
              type: "action-result",
              id: message.id,
              payload
            });
        };
        const handler = actionHandler;
        if (!handler) {
          answer({ ok: false, error: "This extension does not handle background actions." });
          return;
        }
        Promise.resolve().then(() => handler(message.payload)).then(() => answer({ ok: true }), (error) => {
          const text = (error instanceof Error ? error.message : String(error)).trim();
          answer({ ok: false, error: (text || "Action failed.").slice(0, GUEST_RESOLVE_ERROR_MAX) });
        });
        return;
      }
      if (message.type === "file-open") {
        const next = message.payload;
        if (lastFile && sameFileEditorDocument(lastFile, next))
          return;
        lastFile = next;
        emit(fileOpenListeners, message.payload);
        return;
      }
      if (message.type === "file-saved") {
        emit(fileSavedListeners, message.payload.version);
        return;
      }
      if (message.type === "file-snapshot") {
        const answer = (payload) => {
          if (!disposed)
            post({
              channel: OPENCHAMBER_SDK_CHANNEL,
              v: OPENCHAMBER_SDK_API_VERSION,
              type: "file-snapshot-result",
              id: message.id,
              payload
            });
        };
        const fail = (text) => answer({ error: (text.trim() || "Could not read the edited file.").slice(0, GUEST_RESOLVE_ERROR_MAX) });
        const handler = fileSnapshotHandler;
        if (!handler) {
          fail("This extension does not edit files.");
          return;
        }
        Promise.resolve().then(() => handler(message.payload.purpose)).then((snapshot) => {
          if (fileEditorPayloadSize(snapshot) > GUEST_FILE_EDITOR_CONTENT_MAX) {
            fail(`The file is over ${GUEST_FILE_EDITOR_CONTENT_MAX} ${"bytes" in snapshot ? "bytes" : "characters"}.`);
            return;
          }
          if (snapshot.version.length > GUEST_FILE_EDITOR_VERSION_MAX) {
            fail(`The snapshot version is over ${GUEST_FILE_EDITOR_VERSION_MAX} characters.`);
            return;
          }
          answer({ snapshot: "bytes" in snapshot ? { bytes: snapshot.bytes, version: snapshot.version } : { content: snapshot.content, version: snapshot.version } });
        }, (error) => fail(error instanceof Error ? error.message : String(error)));
        return;
      }
      if (message.type === "resolve") {
        const answer = (payload) => {
          post({
            channel: OPENCHAMBER_SDK_CHANNEL,
            v: OPENCHAMBER_SDK_API_VERSION,
            type: "resolve-result",
            id: message.id,
            payload
          });
        };
        const handler = resolveHandler;
        if (!handler) {
          answer({ error: "This extension does not resolve commands." });
          return;
        }
        Promise.resolve().then(() => handler(message.payload)).then((item) => answer({ item: item ? clampAttachRequest(item) : null }), (error) => {
          const text = (error instanceof Error ? error.message : String(error)).trim();
          answer({ error: (text || "Command failed.").slice(0, GUEST_RESOLVE_ERROR_MAX) });
        });
        return;
      }
      const waiter = pending.get(message.id);
      if (!waiter)
        return;
      clearTimeout(waiter.timer);
      pending.delete(message.id);
      if (message.ok) {
        waiter.resolve(message.payload);
        return;
      }
      waiter.reject(new HostRequestError(message.code, message.error));
    };
    target.addEventListener("message", onMessage);
    post({
      channel: OPENCHAMBER_SDK_CHANNEL,
      v: OPENCHAMBER_SDK_API_VERSION,
      type: "hello"
    });
    const send = (message, timeoutMs = requestTimeoutMs) => {
      if (disposed || target.parent === target) {
        return Promise.reject(new HostRequestError("HOST_UNAVAILABLE", "No host frame. This page is not in an iframe."));
      }
      return new Promise((resolve, reject) => {
        const timer = setTimeout(() => {
          pending.delete(message.id);
          reject(new HostRequestError("HOST_TIMEOUT", "Host did not answer in time."));
        }, timeoutMs);
        pending.set(message.id, { resolve, reject, timer });
        post(message);
      });
    };
    const request = (message) => send(message).then(() => void 0);
    const envelope = { channel: OPENCHAMBER_SDK_CHANNEL, v: OPENCHAMBER_SDK_API_VERSION };
    const notify = (message) => {
      if (!disposed && target.parent !== target)
        post(message);
    };
    const requestFileSave = () => notify({ ...envelope, type: "file-save" });
    const postMicrophoneClose = () => {
      if (!disposed && target.parent !== target)
        post({ ...envelope, type: "microphone-close", id: nextId(ids) });
    };
    const openMicrophone = async () => {
      if (microphone)
        throw new HostRequestError("HOST_REJECTED", "The microphone is already open in this frame.");
      if (lastReady?.features?.microphone !== true) {
        throw new HostRequestError("UNSUPPORTED", "This OpenChamber cannot share the microphone with extensions.");
      }
      const AudioContextCtor = globalThis.AudioContext;
      if (typeof AudioContextCtor !== "function")
        throw new HostRequestError("UNSUPPORTED", "This frame has no Web Audio.");
      const context = new AudioContextCtor();
      if (context.sampleRate < GUEST_MICROPHONE_SAMPLE_RATE_MIN || context.sampleRate > GUEST_MICROPHONE_SAMPLE_RATE_MAX) {
        void context.close().catch(() => void 0);
        throw new HostRequestError("UNSUPPORTED", `Audio at ${context.sampleRate} Hz is not supported.`);
      }
      const resumed = context.state === "suspended" ? context.resume().catch(() => void 0) : void 0;
      const queue = createSampleQueue(Math.round(context.sampleRate / 4));
      const processor = context.createScriptProcessor(1024, 1, 1);
      processor.onaudioprocess = (event) => queue.pull(event.outputBuffer.getChannelData(0));
      const destination = context.createMediaStreamDestination();
      processor.connect(destination);
      const endedListeners = /* @__PURE__ */ new Set();
      const open = {
        queue,
        endedListeners,
        release: () => {
          processor.onaudioprocess = null;
          processor.disconnect();
          queue.clear();
          for (const track of destination.stream.getTracks())
            track.stop();
          void context.close().catch(() => void 0);
        }
      };
      microphone = open;
      try {
        const result = await send({ ...envelope, type: "microphone-open", id: nextId(ids), payload: { sampleRate: context.sampleRate } }, GUEST_MICROPHONE_OPEN_TIMEOUT_MS);
        if (!result || !("opened" in result) || result.opened !== true) {
          throw new HostRequestError("HOST_REJECTED", "Host did not open the microphone.");
        }
        await resumed;
        if (microphone !== open)
          throw new HostRequestError("DISCONNECTED", "The microphone closed while it was opening.");
      } catch (error) {
        if (microphone === open)
          microphone = null;
        open.release();
        postMicrophoneClose();
        throw error;
      }
      return {
        stream: destination.stream,
        close: () => {
          if (microphone !== open)
            return;
          microphone = null;
          open.release();
          postMicrophoneClose();
        },
        onEnded: (listener) => {
          endedListeners.add(listener);
          return () => {
            endedListeners.delete(listener);
          };
        }
      };
    };
    const onSaveShortcut = (event) => {
      if (!isKeyEvent(event) || !isSaveShortcut(event))
        return;
      event.preventDefault();
      requestFileSave();
    };
    const onPopoverEscape = (event) => {
      if (!isKeyEvent(event) || event.key !== "Escape" || lastReady?.surface !== "popover" || !lastReady.popover)
        return;
      event.preventDefault();
      void closePopover(lastReady.popover.id, "escape").catch(() => void 0);
    };
    const reportPopoverActivity = () => {
      const popover = lastReady?.surface === "popover" ? lastReady.popover : void 0;
      if (!popover)
        return;
      const active = popoverPointerActive || popoverFocusActive;
      if (popoverActivityReported === active)
        return;
      popoverActivityReported = active;
      void setPopoverAnchorActive(popover.id, active).catch(() => void 0);
    };
    const onPopoverPointerOver = () => {
      if (lastReady?.surface !== "popover" || popoverPointerActive)
        return;
      popoverPointerActive = true;
      reportPopoverActivity();
    };
    const onPopoverPointerOut = (event) => {
      if (lastReady?.surface !== "popover" || event.relatedTarget !== null || !popoverPointerActive)
        return;
      popoverPointerActive = false;
      reportPopoverActivity();
    };
    const onPopoverFocus = () => {
      if (lastReady?.surface !== "popover" || popoverFocusActive)
        return;
      popoverFocusActive = true;
      reportPopoverActivity();
    };
    const onPopoverBlur = () => {
      if (lastReady?.surface !== "popover" || !popoverFocusActive)
        return;
      popoverFocusActive = false;
      reportPopoverActivity();
    };
    const requireIdentity = (value, maximum = 1024) => {
      if (!value.trim() || value.length > maximum)
        throw new HostRequestError("HOST_REJECTED", `Identity must contain 1 to ${maximum} characters.`);
    };
    const readWorkspace = async (query) => {
      if (query.kind !== "projects")
        requireIdentity(query.projectId);
      const result = await send({ ...envelope, type: "workspace-read", id: nextId(ids), payload: query });
      if (!result || !("kind" in result) || !("state" in result) || result.kind !== query.kind) {
        throw new HostRequestError("HOST_REJECTED", "Host did not return workspace data.");
      }
      return result;
    };
    const subscribeWorkspace = async (query, listener) => {
      if (query.kind !== "projects")
        requireIdentity(query.projectId);
      const subscriptionId = nextId(ids);
      workspaceListeners.set(subscriptionId, listener);
      try {
        await request({ ...envelope, type: "workspace-subscribe", id: nextId(ids), payload: { subscriptionId, query } });
      } catch (error) {
        workspaceListeners.delete(subscriptionId);
        if (!disposed)
          post({ ...envelope, type: "workspace-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
        throw error;
      }
      return () => {
        if (!workspaceListeners.delete(subscriptionId) || disposed)
          return;
        post({ ...envelope, type: "workspace-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
      };
    };
    const subscribeShells = async (scope, listener) => {
      if (scope.kind === "session")
        requireIdentity(scope.sessionId);
      if (scope.kind === "project")
        requireIdentity(scope.projectId);
      const subscriptionId = nextId(ids);
      shellsListeners.set(subscriptionId, listener);
      try {
        await request({ ...envelope, type: "shells-subscribe", id: nextId(ids), payload: { subscriptionId, scope } });
      } catch (error) {
        shellsListeners.delete(subscriptionId);
        if (!disposed)
          post({ ...envelope, type: "shells-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
        throw error;
      }
      return () => {
        if (!shellsListeners.delete(subscriptionId) || disposed)
          return;
        post({ ...envelope, type: "shells-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
      };
    };
    const storage = async (payload) => {
      if ("key" in payload && (payload.key.length === 0 || payload.key.length > GUEST_STORAGE_KEY_MAX)) {
        throw new HostRequestError("HOST_REJECTED", "Storage key must contain 1 to 128 characters.");
      }
      if (payload.op === "set" && !isJsonValue(payload.value)) {
        throw new HostRequestError("HOST_REJECTED", "Storage values must be JSON.");
      }
      if (payload.op === "set" && new TextEncoder().encode(JSON.stringify(payload.value)).length > GUEST_STORAGE_VALUE_BYTES) {
        throw new HostRequestError("HOST_REJECTED", "Storage value exceeds 64 KiB.");
      }
      if (payload.scope === "device" && lastReady?.features?.deviceStorage !== true) {
        throw new HostRequestError("UNSUPPORTED", "This host does not support device storage.");
      }
      const result = await send({ ...envelope, type: "storage", id: nextId(ids), payload });
      if (!result || !("storage" in result) || result.op !== payload.op)
        throw new HostRequestError("HOST_REJECTED", "Host did not return storage data.");
      return result;
    };
    const closePopover = (id, reason) => lastReady?.features?.popovers !== true && !(lastReady?.surface === "popover" && lastReady.popover?.id === id) ? Promise.reject(new HostRequestError("UNSUPPORTED", "This host does not support popovers.")) : request({ ...envelope, type: "popover-close", id: nextId(ids), payload: reason ? { id, reason } : { id } });
    const setPopoverAnchorActive = (id, active) => lastReady?.features?.popovers !== true && !(lastReady?.surface === "popover" && lastReady.popover?.id === id) ? Promise.reject(new HostRequestError("UNSUPPORTED", "This host does not support popovers.")) : request({ ...envelope, type: "popover-anchor", id: nextId(ids), payload: { id, active } });
    target.addEventListener("keydown", onPopoverEscape, true);
    target.addEventListener("pointerover", onPopoverPointerOver);
    target.addEventListener("pointermove", onPopoverPointerOver);
    target.addEventListener("pointerout", onPopoverPointerOut);
    target.addEventListener("focus", onPopoverFocus);
    target.addEventListener("blur", onPopoverBlur);
    return {
      onAction: (handler) => {
        actionHandler = handler;
        return () => {
          if (actionHandler === handler)
            actionHandler = null;
        };
      },
      listProjects: async () => {
        const result = await readWorkspace({ kind: "projects" });
        if (result.kind !== "projects")
          throw new HostRequestError("HOST_REJECTED", "Expected projects.");
        return result;
      },
      listWorktrees: async (projectId2) => {
        const result = await readWorkspace({ kind: "worktrees", projectId: projectId2 });
        if (result.kind !== "worktrees")
          throw new HostRequestError("HOST_REJECTED", "Expected worktrees.");
        return result;
      },
      listSessions: async (projectId2) => {
        const result = await readWorkspace({ kind: "sessions", projectId: projectId2 });
        if (result.kind !== "sessions")
          throw new HostRequestError("HOST_REJECTED", "Expected sessions.");
        return result;
      },
      onProjects: (listener) => subscribeWorkspace({ kind: "projects" }, (snapshot) => {
        if (snapshot.kind === "projects")
          listener(snapshot);
      }),
      onWorktrees: (projectId2, listener) => subscribeWorkspace({ kind: "worktrees", projectId: projectId2 }, (snapshot) => {
        if (snapshot.kind === "worktrees")
          listener(snapshot);
      }),
      onSessions: (projectId2, listener) => subscribeWorkspace({ kind: "sessions", projectId: projectId2 }, (snapshot) => {
        if (snapshot.kind === "sessions")
          listener(snapshot);
      }),
      onRunningShells: (scope, listener) => subscribeShells(scope, listener),
      readShellOutput: async (shellId, options2) => {
        requireIdentity(shellId, GUEST_SHELL_ID_MAX);
        const cursor = options2?.cursor;
        if (cursor !== void 0 && (!Number.isInteger(cursor) || cursor < 0)) {
          throw new HostRequestError("HOST_REJECTED", "Shell output cursor must be a non-negative integer.");
        }
        const tailBytes = options2?.tailBytes;
        if (tailBytes !== void 0 && (!Number.isInteger(tailBytes) || tailBytes < 1 || tailBytes > GUEST_SHELL_OUTPUT_TAIL_MAX)) {
          throw new HostRequestError("HOST_REJECTED", `Shell output tailBytes must be an integer between 1 and ${GUEST_SHELL_OUTPUT_TAIL_MAX}.`);
        }
        const result = await send({ ...envelope, type: "shell-output", id: nextId(ids), payload: { shellId, cursor, tailBytes } });
        const output = result;
        if (!output || typeof output.output !== "string" || !Number.isFinite(output.cursor)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return shell output.");
        }
        return output;
      },
      stopShell: async (shellId) => {
        requireIdentity(shellId, GUEST_SHELL_ID_MAX);
        const result = await send({ ...envelope, type: "shell-stop", id: nextId(ids), payload: { shellId } });
        if (result?.stopped !== true)
          throw new HostRequestError("HOST_REJECTED", "Host did not stop the shell.");
        return { stopped: true };
      },
      openSession: async (sessionId) => {
        requireIdentity(sessionId);
        await request({ ...envelope, type: "open-session", id: nextId(ids), payload: { sessionId } });
      },
      storage: {
        get: async (key, options2) => {
          const scope = deviceStorageScope(options2);
          const payload = { op: "get", key };
          if (scope)
            payload.scope = scope;
          const result = await storage(payload);
          return result.op === "get" && result.found ? result.value : void 0;
        },
        set: async (key, value, options2) => {
          const scope = deviceStorageScope(options2);
          const payload = { op: "set", key, value };
          if (scope)
            payload.scope = scope;
          await storage(payload);
        },
        delete: async (key, options2) => {
          const scope = deviceStorageScope(options2);
          const payload = { op: "delete", key };
          if (scope)
            payload.scope = scope;
          await storage(payload);
        },
        keys: async (options2) => {
          const scope = deviceStorageScope(options2);
          const payload = { op: "keys" };
          if (scope)
            payload.scope = scope;
          const result = await storage(payload);
          if (result.op !== "keys")
            throw new HostRequestError("HOST_REJECTED", "Expected storage keys.");
          return result.keys;
        }
      },
      onReady: (listener) => {
        readyListeners.add(listener);
        if (lastReady)
          listener(lastReady);
        return () => {
          readyListeners.delete(listener);
        };
      },
      onDirectory: (listener) => {
        directoryListeners.add(listener);
        if (lastReady)
          listener(lastReady.directory);
        return () => {
          directoryListeners.delete(listener);
        };
      },
      onSession: (listener) => {
        sessionListeners.add(listener);
        if (lastReady)
          listener(lastReady.session);
        return () => {
          sessionListeners.delete(listener);
        };
      },
      onSessionLifecycle: (listener) => {
        lifecycleListeners.add(listener);
        if (lastLifecycle)
          listener(lastLifecycle);
        return () => {
          lifecycleListeners.delete(listener);
        };
      },
      onConnection: (listener) => {
        connectionListeners.add(listener);
        if (lastReady)
          listener(lastReady.connection);
        return () => {
          connectionListeners.delete(listener);
        };
      },
      onSettings: (listener) => {
        settingsListeners.add(listener);
        if (lastReady)
          listener(lastReady.settings);
        return () => {
          settingsListeners.delete(listener);
        };
      },
      onItem: (listener) => {
        itemListeners.add(listener);
        if (lastReady)
          listener(lastReady.item);
        return () => {
          itemListeners.delete(listener);
        };
      },
      onBlock: (listener) => {
        blockListeners.add(listener);
        if (lastReady?.block)
          listener(lastReady.block);
        return () => {
          blockListeners.delete(listener);
        };
      },
      onServiceEvent: (listener) => {
        serviceEventListeners.add(listener);
        return () => {
          serviceEventListeners.delete(listener);
        };
      },
      onStatusControl: (listener) => {
        statusControlListeners.add(listener);
        return () => {
          statusControlListeners.delete(listener);
        };
      },
      onPopoverClosed: (listener) => {
        popoverClosedListeners.add(listener);
        return () => {
          popoverClosedListeners.delete(listener);
        };
      },
      setStatusControls: (controls) => {
        if (lastReady?.features?.statusControls !== true) {
          return Promise.reject(new HostRequestError("UNSUPPORTED", "This host does not support status controls."));
        }
        if (!isGuestStatusControls(controls)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", "Status controls must have unique bounded ids and valid selected options."));
        }
        return request({ ...envelope, type: "status-controls", id: nextId(ids), payload: { controls } });
      },
      openPopover: (payload) => {
        if (lastReady?.features?.popovers !== true) {
          return Promise.reject(new HostRequestError("UNSUPPORTED", "This host does not support popovers."));
        }
        if (!isGuestPopoverRequest(payload)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", "Popover requests need bounded geometry and JSON data."));
        }
        return request({ ...envelope, type: "popover-open", id: nextId(ids), payload });
      },
      closePopover,
      setPopoverAnchorActive,
      onResolve: (handler) => {
        resolveHandler = handler;
        return () => {
          if (resolveHandler === handler)
            resolveHandler = null;
        };
      },
      toast: (payload) => {
        const message = payload.message.trim();
        if (!message || message.length > GUEST_TOAST_MAX) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", `Toast message must contain 1 to ${GUEST_TOAST_MAX} characters.`));
        }
        if (payload.copy && payload.copy !== true && (!payload.copy.text.length || payload.copy.text.length > GUEST_CLIPBOARD_TEXT_MAX)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", `Toast copy text must contain 1 to ${GUEST_CLIPBOARD_TEXT_MAX} characters.`));
        }
        return request({
          channel: OPENCHAMBER_SDK_CHANNEL,
          v: OPENCHAMBER_SDK_API_VERSION,
          type: "toast",
          id: nextId(ids),
          payload: { ...payload, message }
        });
      },
      openUrl: (url) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "open-url",
        id: nextId(ids),
        payload: { url }
      }),
      ...guestNavigationCalls(request, () => nextId(ids), (message) => Promise.reject(new HostRequestError("HOST_REJECTED", message))),
      answerBlock: (text) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "block-answer",
        id: nextId(ids),
        payload: { text: text.trim().slice(0, GUEST_BLOCK_ANSWER_MAX) }
      }),
      openSurface: (surfaceId) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "open-surface",
        id: nextId(ids),
        payload: { surfaceId }
      }),
      writeClipboard: (text) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "clipboard-write",
        id: nextId(ids),
        payload: { text }
      }),
      compose: (payload) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "compose",
        id: nextId(ids),
        payload
      }),
      attach: (payload) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "attach",
        id: nextId(ids),
        payload: clampAttachRequest(payload)
      }),
      startSession: async (payload) => {
        if (payload.projectId !== void 0)
          requireIdentity(payload.projectId);
        const worktree = payload.worktree;
        if (worktree && worktree !== true) {
          if (worktree.kind === "existing")
            requireIdentity(worktree.directory);
          else {
            if (worktree.name !== void 0)
              requireIdentity(worktree.name, 200);
            if (worktree.baseBranch !== void 0)
              requireIdentity(worktree.baseBranch, 200);
          }
        }
        const result = await send({
          channel: OPENCHAMBER_SDK_CHANNEL,
          v: OPENCHAMBER_SDK_API_VERSION,
          type: "start-session",
          id: nextId(ids),
          payload: clampStartSessionRequest(payload)
        }, options.requestTimeoutMs ?? 18e4);
        if (!isStartSessionResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return a session.");
        }
        return result;
      },
      prompt: (payload) => send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "prompt",
        id: nextId(ids),
        payload: clampPromptRequest(payload)
      }).then((result) => {
        if (!isPromptResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return a prompt result.");
        }
        return result;
      }),
      sessionLink: (payload) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "session-link",
        id: nextId(ids),
        payload: clampAttachRequest(payload)
      }),
      close: () => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "close",
        id: nextId(ids)
      }),
      oauthStart: () => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "oauth-start",
        id: nextId(ids)
      }),
      oauthDisconnect: () => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "oauth-disconnect",
        id: nextId(ids)
      }),
      request: (payload) => (isGuestRequestPath(payload.path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "request",
        id: nextId(ids),
        payload
      }) : rejectBadPath()).then((result) => {
        if (!isGuestRequestResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host request result was empty.");
        }
        return result;
      }),
      serviceRequest: (payload) => (isGuestRequestPath(payload.path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "service-request",
        id: nextId(ids),
        payload
      }) : rejectBadPath()).then((result) => {
        if (!isGuestRequestResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host service request result was empty.");
        }
        return result;
      }),
      serviceStatus: () => send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "service-status",
        id: nextId(ids)
      }).then((result) => {
        if (!isServiceStatusResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return service status.");
        }
        return result;
      }),
      readFile: (path) => (isGuestFilePath(path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "file-read",
        id: nextId(ids),
        payload: { path }
      }) : rejectBadFilePath()).then((result) => {
        if (!isFileReadResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return file content.");
        }
        return result;
      }),
      writeFile: (path, content) => {
        if (!isGuestFilePath(path)) {
          return rejectBadFilePath();
        }
        if (content.length > GUEST_FILE_CONTENT_MAX) {
          return Promise.reject(new HostRequestError("FILE_TOO_LARGE", `Content is over ${GUEST_FILE_CONTENT_MAX} characters.`));
        }
        return send({
          channel: OPENCHAMBER_SDK_CHANNEL,
          v: OPENCHAMBER_SDK_API_VERSION,
          type: "file-write",
          id: nextId(ids),
          payload: { path, content }
        }).then((result) => {
          if (!isFileWriteResult(result)) {
            throw new HostRequestError("HOST_REJECTED", "Host did not confirm the write.");
          }
          return result;
        });
      },
      listDir: (path) => (isGuestFilePath(path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "file-list",
        id: nextId(ids),
        payload: { path }
      }) : rejectBadFilePath()).then((result) => {
        if (!isFileListResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return directory entries.");
        }
        return result;
      }),
      stat: (path) => (isGuestFilePath(path) ? send({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "file-stat",
        id: nextId(ids),
        payload: { path }
      }) : rejectBadFilePath()).then((result) => {
        if (!isFileStatResult(result)) {
          throw new HostRequestError("HOST_REJECTED", "Host did not return file status.");
        }
        return result;
      }),
      generate: (input) => {
        const prompt = input.prompt.trim();
        const system = input.system?.trim();
        if (prompt.length === 0 || prompt.length > GUEST_GENERATE_PROMPT_MAX) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", `Prompt must be 1 to ${GUEST_GENERATE_PROMPT_MAX} characters.`));
        }
        if (system !== void 0 && (system.length === 0 || system.length > GUEST_GENERATE_SYSTEM_MAX)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", `System prompt must be 1 to ${GUEST_GENERATE_SYSTEM_MAX} characters.`));
        }
        const maxOutputTokens = input.maxOutputTokens === void 0 ? void 0 : Math.min(GUEST_GENERATE_OUTPUT_TOKENS_MAX, Math.max(1, Math.floor(input.maxOutputTokens)));
        if (maxOutputTokens !== void 0 && !Number.isFinite(maxOutputTokens)) {
          return Promise.reject(new HostRequestError("HOST_REJECTED", "maxOutputTokens must be a number."));
        }
        const payload = { prompt };
        if (system !== void 0)
          payload.system = system;
        if (maxOutputTokens !== void 0)
          payload.maxOutputTokens = maxOutputTokens;
        return send({
          channel: OPENCHAMBER_SDK_CHANNEL,
          v: OPENCHAMBER_SDK_API_VERSION,
          type: "generate",
          id: nextId(ids),
          payload
        }, options.requestTimeoutMs ?? GUEST_GENERATE_TIMEOUT_MS).then((result) => {
          if (!isGenerateResult(result)) {
            throw new HostRequestError("HOST_REJECTED", "Host did not return generated text.");
          }
          return result;
        });
      },
      onLateGenerateResult: (listener) => {
        lateGenerateListeners.add(listener);
        for (const result of unclaimedLateGenerate.splice(0))
          emit([listener], result);
        listenForLateGenerate();
        return () => {
          lateGenerateListeners.delete(listener);
        };
      },
      openMicrophone,
      setBadge: (count) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "badge",
        id: nextId(ids),
        payload: { count: clampBadgeCount(count) }
      }),
      setHeight: (height) => request({
        channel: OPENCHAMBER_SDK_CHANNEL,
        v: OPENCHAMBER_SDK_API_VERSION,
        type: "resize",
        id: nextId(ids),
        payload: { height: clampFrameHeight(height) }
      }),
      onFileOpen: (listener) => {
        fileOpenListeners.add(listener);
        if (!saveShortcutInstalled) {
          saveShortcutInstalled = true;
          target.addEventListener("keydown", onSaveShortcut, true);
        }
        if (lastFile)
          listener(lastFile);
        return () => {
          fileOpenListeners.delete(listener);
        };
      },
      onFileSnapshot: (handler) => {
        fileSnapshotHandler = handler;
        return () => {
          if (fileSnapshotHandler === handler)
            fileSnapshotHandler = null;
        };
      },
      onFileSaved: (listener) => {
        fileSavedListeners.add(listener);
        return () => {
          fileSavedListeners.delete(listener);
        };
      },
      reportFileChange: (change) => notify({ ...envelope, type: "file-change", payload: { dirty: change.dirty, edited: change.edited } }),
      requestFileSave,
      reportFileUnsupported: () => notify({ ...envelope, type: "file-unsupported" }),
      dispose: () => {
        for (const subscriptionId of workspaceListeners.keys()) {
          post({ ...envelope, type: "workspace-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
        }
        workspaceListeners.clear();
        for (const subscriptionId of shellsListeners.keys()) {
          post({ ...envelope, type: "shells-unsubscribe", id: nextId(ids), payload: { subscriptionId } });
        }
        shellsListeners.clear();
        if (microphone) {
          postMicrophoneClose();
          microphone.release();
          microphone = null;
        }
        disposed = true;
        resolveHandler = null;
        actionHandler = null;
        fileSnapshotHandler = null;
        fileOpenListeners.clear();
        fileSavedListeners.clear();
        if (saveShortcutInstalled)
          target.removeEventListener("keydown", onSaveShortcut, true);
        target.removeEventListener("message", onMessage);
        target.removeEventListener("keydown", onPopoverEscape, true);
        target.removeEventListener("pointerover", onPopoverPointerOver);
        target.removeEventListener("pointermove", onPopoverPointerOver);
        target.removeEventListener("pointerout", onPopoverPointerOut);
        target.removeEventListener("focus", onPopoverFocus);
        target.removeEventListener("blur", onPopoverBlur);
        for (const waiter of pending.values()) {
          clearTimeout(waiter.timer);
          waiter.reject(new HostRequestError("HOST_UNAVAILABLE", "Host client was disposed."));
        }
        pending.clear();
        readyListeners.clear();
        directoryListeners.clear();
        sessionListeners.clear();
        lifecycleListeners.clear();
        connectionListeners.clear();
        settingsListeners.clear();
        itemListeners.clear();
        blockListeners.clear();
        serviceEventListeners.clear();
        statusControlListeners.clear();
        popoverClosedListeners.clear();
        lateGenerateListeners.clear();
        unclaimedLateGenerate.length = 0;
      }
    };
  };

  // node_modules/@openchamber/sdk/dist/service-providers.js
  var BROWSER_CONTROL_ACTIONS = [
    "browser.open",
    "browser.snapshot",
    "browser.click",
    "browser.type",
    "browser.select",
    "browser.scroll",
    "browser.back",
    "browser.forward",
    "browser.inspect",
    "browser.capture",
    "browser.resize",
    "browser.close"
  ];
  var BROWSER_PROVIDER_IDLE_MS = 10 * 6e4;
  var CONTROL_ACTIONS = new Set(BROWSER_CONTROL_ACTIONS);
  var SOURCE_CONTROL_PROVIDER_IDLE_MS = 10 * 6e4;
  var NOTIFICATIONS_PROVIDER_IDLE_MS = 10 * 6e4;
  var TRACKER_PROVIDER_IDLE_MS = 10 * 6e4;
  var QUOTA_PROVIDER_IDLE_MS = 10 * 6e4;

  // node_modules/@openchamber/sdk/dist/service-surface.js
  var SURFACE_CONTROLLERS = ["none", "agent", "user"];
  var CONTROLLERS = new Set(SURFACE_CONTROLLERS);

  // .github/extensions/completion/overview.mjs
  var week = 7 * 24 * 60 * 60 * 1e3;
  var columns = {
    "needs-user": "Needs action by me",
    "needs-agent": "Agent work",
    "waiting-on-others": "Waiting on others",
    resolved: "Resolved",
    archived: "Archived with open work"
  };
  var sourceNames = /* @__PURE__ */ new Map([
    ["jira", "Jira"],
    ["slack", "Slack"],
    ["github-pr", "GitHub PR"],
    ["github-issue", "GitHub issue"],
    ["other", "Other"],
    ["none", "No source"]
  ]);
  var chipTags = { jira: "Jira", slack: "Slack", "github-pr": "PR", "github-issue": "Issue", other: "Link" };
  var visibleChipLimit = 5;
  var sentences = new Intl.Segmenter("en", { granularity: "sentence" });
  function nudgeTargets(views, sessions) {
    return views.filter((view) => {
      if (classify(view) !== "needs-agent" || view.parent || view.sessionState === "archived") return false;
      const session = sessions.get(view.session);
      if (!session?.idle || session.archived || session.parent) return false;
      return !(Date.parse(view.nudgedAt) >= Date.parse(view.updatedAt));
    });
  }
  function classify(view) {
    if (["completed", "abandoned", "not-ours"].includes(view.outcome?.kind)) return "resolved";
    if (view.orphaned || view.sessionState === "archived") return "archived";
    if (view.headline === "waiting-on-others") return "waiting-on-others";
    return view.headline === "needs-user" ? "needs-user" : "needs-agent";
  }
  function recent(views, now = Date.now()) {
    return views.filter((view) => {
      if (classify(view) !== "resolved") return true;
      const updated = Date.parse(view.updatedAt);
      return updated >= now - week && updated <= now;
    });
  }
  function initiatingSource(view) {
    return view.sources?.find((item) => item.role === "initiating" && !item.removed);
  }
  function sourceInfo(source, labels = []) {
    if (!source) return { type: "none" };
    const { url, identity = "" } = source;
    const parsed = URL.parse(url);
    const path = parsed?.pathname ?? "";
    const host3 = parsed?.hostname;
    const jiraKey = /(?:^|\/)browse\/([A-Z][A-Z0-9_]*-\d+)(?:\/|$)/i.exec(path)?.[1];
    const github = /^\/([^/]+\/[^/]+)\/(pull|issues)\/(\d+)(?:\/|$)/.exec(path);
    const provider = identity?.split(":", 1)[0];
    if (provider === "jira-issue" || path.includes("/browse/")) {
      return { type: "jira", where: jiraKey?.toUpperCase().split("-")[0], label: jiraKey, name: jiraKey ?? host3 };
    }
    if (provider === "slack-thread" || /(?:^|\.)slack\.com$/i.test(parsed?.hostname ?? "")) {
      const channelId = /^[CGD][A-Z0-9]{2,}$/;
      const channelLabel = labels.find(({ id: id2, value }) => id2 === "channel" && /^#[\w.-]{1,80}$/.test(value))?.value;
      const names = [
        /(?:^|[:/])#([a-z0-9_-]+)(?:$|[:/])/i.exec(identity ?? "")?.[1],
        parsed?.searchParams.get("channel"),
        parsed?.hash.slice(1),
        /\/(?:archives|channels|messages)\/(?:%23)?([^/]+)/i.exec(path)?.[1]
      ];
      const identityParts = provider === "slack-thread" ? identity.split(/[:/]/) : [];
      const id = [...identityParts, ...names].find((value) => value && channelId.test(value));
      const name = names.find((value) => value && /^[a-z0-9_-]+$/i.test(value) && !channelId.test(value));
      const label = channelLabel ?? (name ? `#${name}` : void 0);
      return { type: "slack", where: channelLabel ?? id, label, name: channelLabel ?? id ?? label ?? host3 };
    }
    if (provider === "github-pr" || provider === "github-issue" || github) {
      const [, repo, kind, number] = github ?? [];
      const type = kind === "pull" || !kind && provider === "github-pr" ? "github-pr" : "github-issue";
      return {
        type,
        where: repo,
        label: repo ? `${repo}#${number}` : void 0,
        name: repo ? `${repo.split("/")[1]}#${number}` : host3
      };
    }
    return { type: "other", name: host3 };
  }
  function sourceChips(view, initiating = initiatingSource(view), primaryInfo = sourceInfo(initiating, view.labels)) {
    const added = (view.sources ?? []).filter((source) => !source.removed && source !== initiating);
    const ordered = initiating ? [initiating, ...added] : added;
    const chips = ordered.map((source) => {
      const primary = source === initiating;
      const { type, name } = primary ? primaryInfo : sourceInfo(source);
      return {
        id: source.id,
        tag: chipTags[type],
        name: name ?? "Source",
        url: source.url,
        ask: source.ask,
        identity: source.identity ?? null,
        primary,
        met: source.endState === "met"
      };
    });
    return { chips: chips.slice(0, visibleChipLimit), overflow: chips.slice(visibleChipLimit) };
  }
  var labelName = (id) => id.replaceAll("-", " ").replace(/^./, (first) => first.toUpperCase());
  var sameLabel = (a, b) => a.namespace === b.namespace && a.id === b.id && a.value === b.value;
  function commonLabels(views) {
    if (views.length < 2) return [];
    const [first, ...rest] = views;
    return (first.labels ?? []).filter((label) => rest.every((view) => view.labels?.some((other) => sameLabel(label, other))));
  }
  function sessionTitleText(text, session) {
    const value = titleText(text, session);
    return /^(?:new session|untitled)\b|^(?:child )?session\s*[-–]?\s*\d{4}-\d{2}-\d{2}/i.test(value) ? "" : value;
  }
  function card(view, { headline, common = [] } = {}) {
    const initiating = initiatingSource(view);
    const info = sourceInfo(initiating, view.labels);
    const goal = titleText(view.goal, view.session);
    const sessionTitle = sessionTitleText(view.sessionTitle, view.session);
    const status2 = titleText(view.status, view.session);
    const firstSentence = sentences.segment(status2).containing(0)?.segment.trim() ?? "";
    const updated = Date.parse(view.updatedAt);
    const date = Number.isFinite(updated) ? new Date(updated).toISOString().slice(0, 10) : "";
    const fallback = titleText(firstSentence, view.session);
    const characters = [...fallback];
    const shortStatus = characters.length > 120 ? `${characters.slice(0, 119).join("").trimEnd()}\u2026` : fallback;
    const title = goal || shortStatus || ["Untitled session", date].filter(Boolean).join(" \xB7 ");
    const actor = view.nextActors?.find((next) => next.kind === "external");
    const waiting = actor?.unblock || actor?.name;
    const badges = [];
    const section = classify(view);
    if (section === "needs-user" && view.nextActors?.some((next) => next.kind === "agent" && !next.pending)) {
      badges.push("Agent can also act");
    }
    if (view.overdue?.length) badges.push("overdue");
    const nudgedAt = Number.isFinite(Date.parse(view.nudgedAt)) ? view.nudgedAt : void 0;
    let promoted;
    if (headline) {
      const label = (view.labels ?? []).find((item) => groupKey(item) === headline);
      promoted = { name: labelName(headline.slice(headline.indexOf("/") + 1)), value: label?.value ?? null };
    }
    const labels = (view.labels ?? []).filter((label) => groupKey(label) !== headline && !common.some((item) => sameLabel(item, label))).map(({ namespace, id, value }) => ({ key: `${namespace}/${id}`, name: labelName(id), value }));
    return {
      session: view.session,
      title: sessionTitle || [info.label, title].filter(Boolean).join(" \xB7 "),
      goal: sessionTitle && goal !== sessionTitle ? goal : "",
      headline: promoted,
      labels,
      meta: section === "waiting-on-others" && waiting ? `Waiting: ${waiting}` : view.status,
      source: info.type === "none" ? void 0 : facetValue("source", info.type),
      updatedAt: view.updatedAt,
      nudgedAt,
      badges,
      ...sourceChips(view, initiating, info)
    };
  }
  function titleText(text, session) {
    const value = text?.trim() ?? "";
    return value === session || /^ses_\S+$|^[a-z][a-z\d+.-]*:\/\/\S+$/i.test(value) ? "" : value;
  }
  var groupKey = (label) => `${label.namespace}/${label.id}`;
  function valuesFor(view) {
    const { type, where } = sourceInfo(initiatingSource(view), view.labels);
    const values = /* @__PURE__ */ new Map([["source", type], ["state", classify(view)]]);
    if (where) values.set("where", where);
    if (view.repository) values.set("repository", view.repository);
    for (const label of view.labels ?? []) values.set(groupKey(label), label.value);
    return values;
  }
  function facets(views, { visibleGroups = new Set(Object.keys(columns)), selected = {}, repositoryFacet = false } = {}) {
    const entries = /* @__PURE__ */ new Map();
    for (const [key, values] of Object.entries(selected)) {
      if (values.length) entries.set(key, new Map(values.map((value) => [value, 0])));
    }
    for (const view of views) {
      const visible = visibleGroups.has(classify(view));
      for (const [key, value] of valuesFor(view)) {
        if (key === "repository" ? !repositoryFacet : !visible) continue;
        if (!entries.has(key)) entries.set(key, /* @__PURE__ */ new Map());
        const counts = entries.get(key);
        counts.set(value, (counts.get(value) ?? 0) + 1);
      }
    }
    const valuesForKey = (key) => {
      const values = [...entries.get(key) ?? []].map(([value, count]) => ({ value, count }));
      values.sort((a, b) => b.count - a.count || facetValue(key, a.value).localeCompare(facetValue(key, b.value)));
      return values;
    };
    const labelKeys = [...entries.keys()].filter((key) => key.includes("/")).sort();
    const menus = [
      { key: "source", label: "Source", groups: [{ key: "source", values: valuesForKey("source") }] },
      { key: "where", label: "Where", groups: [{ key: "where", values: valuesForKey("where") }] },
      { key: "labels", label: "Labels", groups: labelKeys.map((key) => ({ key, values: valuesForKey(key) })) },
      { key: "state", label: "State", groups: [{ key: "state", values: valuesForKey("state") }] },
      ...repositoryFacet ? [
        { key: "repository", label: "Repository", groups: [{ key: "repository", values: valuesForKey("repository") }] }
      ] : []
    ];
    return menus.filter(({ key, groups }) => groups.some((group) => selected[group.key]?.length) || groups.reduce((count, group) => count + group.values.length, 0) >= (key === "repository" ? 1 : 2));
  }
  function facetValue(key, value) {
    if (key === "source") return sourceNames.get(value) ?? value;
    return key === "state" ? columns[value] ?? value : value;
  }
  function filter(views, selected = {}) {
    const active = Object.entries(selected).filter(([, values]) => values.length > 0);
    if (!active.length) return views;
    return views.filter((view) => {
      const values = valuesFor(view);
      return active.every(([key, choices]) => values.has(key) && choices.includes(values.get(key)));
    });
  }

  // .github/extensions/completion/source-chips.mjs
  function node(tag, text, className) {
    const element = document.createElement(tag);
    element.textContent = text;
    if (className) element.className = className;
    return element;
  }
  function sourceChip(data, options) {
    const chip = chipElement(data, options);
    if (!options.menu) return chip;
    const item = node("span", "", "source-chip-item");
    item.append(chip, options.menu(data));
    return item;
  }
  function chipElement({ tag, name, url, ask, identity, primary, met }, { openUrl, onError, linkFallback }) {
    const source = URL.parse(url);
    const valid = source && ["http:", "https:"].includes(source.protocol) && !source.username && !source.password;
    const element = valid && openUrl ? "button" : valid && linkFallback ? "a" : "span";
    const chip = node(element, "", "chip source-chip");
    if (primary) chip.classList.add("source-chip-primary");
    chip.title = [url, ask, identity].filter(Boolean).join("\n");
    chip.append(node("span", tag, "source-chip-tag"), node("span", name));
    if (met) {
      const check = node("span", "\u2713", "source-chip-met");
      check.setAttribute("role", "img");
      check.setAttribute("aria-label", "End state met");
      chip.append(check);
    }
    if (element === "button") {
      chip.type = "button";
      chip.addEventListener("click", () => openUrl(source.href).catch((error) => onError(error.message)));
    } else if (element === "a") {
      chip.href = source.href;
      chip.target = "_blank";
      chip.rel = "noopener noreferrer";
    }
    return chip;
  }
  function renderSourceChips({ chips, overflow }, options) {
    const row = node("div", "", "source-chips");
    row.setAttribute("role", "group");
    row.setAttribute("aria-label", "Sources");
    if (options.title !== false) row.append(node("span", "Sources", "record-metadata-title"));
    row.append(...chips.map((chip) => sourceChip(chip, options)));
    if (overflow.length) {
      let expanded = options.expanded;
      const extra = overflow.map((chip) => sourceChip(chip, options));
      const toggle = node("button", "", "chip source-chip");
      toggle.type = "button";
      const update = () => {
        toggle.textContent = expanded ? "Show fewer" : `+${overflow.length} more`;
        toggle.setAttribute("aria-expanded", String(expanded));
        for (const chip of extra) chip.hidden = !expanded;
      };
      toggle.addEventListener("click", () => {
        expanded = !expanded;
        options.setExpanded(expanded);
        update();
      });
      update();
      row.append(toggle, ...extra);
    }
    return row;
  }

  // .github/extensions/completion/overview-page.mjs
  var $ = (id) => document.getElementById(id);
  var collapsibleGroups = new Map(["resolved", "archived"].map((key) => [key, $(key).closest("details")]));
  var expandedSources = /* @__PURE__ */ new Set();
  var visibleRecords = [];
  var facetMenus = [];
  var displayedFacets = "";
  var hasSnapshot = false;
  var displayed = "";
  var host;
  var hash = "";
  var nudgeConfirm = null;
  var nudging = false;
  var agentViews = [];
  function node2(tag, text, className) {
    const el = document.createElement(tag);
    if (text) el.textContent = text;
    if (className) el.className = className;
    return el;
  }
  function showError(message) {
    $("error").textContent = message;
    $("error").hidden = !message;
  }
  function preferences() {
    const selection = /* @__PURE__ */ Object.create(null);
    const expanded = /* @__PURE__ */ new Set();
    let headline = "";
    for (const [key, encoded] of new URLSearchParams(hash)) {
      if (key === "harness") continue;
      if (key === "headline") {
        headline = encoded;
        continue;
      }
      if (encoded.startsWith("value:")) {
        const value = encoded.slice(6);
        const choices = selection[key] ??= [];
        if (key === "state" && value === "needs-action") choices.push("needs-user", "needs-agent");
        else choices.push(value);
      }
      if (key === "expanded" && collapsibleGroups.has(encoded)) expanded.add(encoded);
    }
    return { selection, expanded, headline };
  }
  function savePreferences({ selection, expanded, headline }) {
    const params = new URLSearchParams();
    for (const [key, values] of Object.entries(selection)) {
      for (const value of values) params.append(key, `value:${value}`);
    }
    for (const key of expanded) params.append("expanded", key);
    if (headline) params.set("headline", headline);
    restorePreferences(params.toString());
    host.savePreferences?.(hash);
  }
  function restorePreferences(value) {
    const next = value.replace(/^#/, "");
    if (next === hash) return;
    hash = next;
    renderResults();
  }
  function selectValue(key, value, checked) {
    const state = preferences();
    const { selection } = state;
    const choices = new Set(selection[key]);
    if (checked) choices.add(value);
    else choices.delete(value);
    selection[key] = [...choices];
    savePreferences(state);
  }
  var menuKey = (key) => key.includes("/") ? "labels" : key;
  function renderFacets(menus) {
    const snapshot = JSON.stringify(menus);
    if (snapshot === displayedFacets) return;
    displayedFacets = snapshot;
    const previous = new Map(facetMenus.map((menu) => [menu.key, menu]));
    const focused = document.activeElement;
    let nextFocus;
    facetMenus = menus.map(({ key, label, groups }) => {
      const dropdown = node2("details", "", "facet");
      const summary = node2("summary", label);
      const menu = node2("div", "", "facet-options");
      const options = [];
      for (const group of groups) {
        const field = node2("fieldset");
        const legend = node2("legend", key === "labels" ? group.key : label);
        if (key !== "labels") legend.className = "visually-hidden";
        field.append(legend);
        for (const { value, count } of group.values) {
          const option = node2("label");
          const input = node2("input");
          input.type = "checkbox";
          options.push({ key: group.key, value, input });
          input.addEventListener("change", () => selectValue(group.key, value, input.checked));
          option.append(input, node2("span", `${facetValue(group.key, value)} (${count})`));
          field.append(option);
        }
        menu.append(field);
      }
      dropdown.append(summary, menu);
      const prior = previous.get(key);
      if (prior) {
        dropdown.open = prior.dropdown.open;
        if (prior.dropdown.contains(focused)) {
          const choice = prior.options.find((option) => option.input === focused);
          nextFocus = options.find((option) => choice && option.key === choice.key && option.value === choice.value)?.input ?? summary;
        }
      }
      return { key, label, dropdown, summary, options };
    });
    $("facets").replaceChildren(...facetMenus.map(({ dropdown }) => dropdown));
    if (focused && !focused.isConnected) (nextFocus ?? facetMenus[0]?.summary ?? $("refresh")).focus();
  }
  function renderSelection(selection) {
    const active = Object.entries(selection).flatMap(([key, values]) => values.map((value) => ({ key, value })));
    for (const { key, label, summary, options } of facetMenus) {
      const choices = active.filter((choice) => menuKey(choice.key) === key);
      const suffix = choices.length === 1 ? facetValue(choices[0].key, choices[0].value) : choices.length;
      summary.textContent = choices.length ? `${label} \xB7 ${suffix}` : label;
      summary.title = summary.textContent;
      for (const { key: key2, value, input } of options) input.checked = selection[key2]?.includes(value) ?? false;
    }
    const chips = $("chips");
    const focusedIndex = Array.from(chips.children).indexOf(document.activeElement);
    const focusedMenu = document.activeElement?.dataset.menu;
    const labels = { source: "Source", where: "Where", state: "State", repository: "Repository" };
    chips.replaceChildren(...active.map(({ key, value }) => {
      const text = `${labels[key] ?? key}: ${facetValue(key, value)}`;
      const chip = node2("button", `${text} \u2715`, "chip");
      chip.type = "button";
      chip.title = text;
      chip.setAttribute("aria-label", `Remove ${text} filter`);
      chip.dataset.menu = menuKey(key);
      chip.addEventListener("click", () => selectValue(key, value, false));
      return chip;
    }));
    $("clear").hidden = !active.length;
    $("filters").hidden = !facetMenus.length && !active.length;
    if (focusedIndex >= 0 || document.activeElement === $("clear") && !active.length) {
      const next = chips.children[focusedIndex] ?? chips.lastElementChild ?? facetMenus.find((menu) => menu.key === focusedMenu)?.summary;
      (next ?? facetMenus[0]?.summary ?? $("refresh")).focus();
    }
  }
  function updateTimes(now = Date.now()) {
    const units = [[1440, "day"], [60, "hr"], [1, "min"]];
    for (const time of $("groups").querySelectorAll("time")) {
      const minutes = Math.max(0, Math.floor((now - Date.parse(time.dateTime)) / 6e4));
      const unit = units.find(([size2]) => minutes >= size2);
      if (!unit) {
        time.textContent = "just now";
        continue;
      }
      const [size, label] = unit;
      const count = Math.floor(minutes / size);
      time.textContent = `${count} ${label}${label === "day" && count !== 1 ? "s" : ""} ago`;
    }
  }
  function sessionIdControls(session) {
    const controls = node2("div", "", "session-id-controls");
    const id = node2("input", "", "session-id");
    id.value = session;
    id.readOnly = true;
    id.setAttribute("aria-label", "Session ID");
    const copy = node2("button", "Copy session ID", "chip");
    copy.type = "button";
    copy.addEventListener("click", async () => {
      id.focus();
      id.select();
      try {
        await navigator.clipboard.writeText(session);
      } catch {
        showError("Could not copy automatically. Use your keyboard to copy the selected session ID.");
      }
    });
    controls.append(id, copy);
    return controls;
  }
  function removeRecordControls(session) {
    const controls = node2("div", "", "session-id-controls");
    const remove = node2("button", "Remove record", "chip");
    const prompt = node2("span", "Remove this completion record and release its sources?");
    const confirm = node2("button", "Confirm removal", "chip");
    const cancel = node2("button", "Cancel", "chip");
    remove.type = confirm.type = cancel.type = "button";
    function confirmRemoval(show) {
      remove.hidden = show;
      prompt.hidden = confirm.hidden = cancel.hidden = !show;
    }
    confirmRemoval(false);
    remove.addEventListener("click", () => {
      confirmRemoval(true);
      cancel.focus();
    });
    cancel.addEventListener("click", () => {
      confirmRemoval(false);
      remove.focus();
    });
    confirm.addEventListener("click", async () => {
      confirm.disabled = cancel.disabled = true;
      try {
        await host.removeRecord(session);
      } catch (error) {
        showError(error.message);
      } finally {
        confirm.disabled = cancel.disabled = false;
      }
    });
    controls.append(remove, prompt, confirm, cancel);
    return controls;
  }
  function labelChip({ key, name, value }) {
    const chip = node2("span", "", "chip source-chip label-chip");
    chip.title = key;
    chip.append(node2("span", name, "source-chip-tag"), node2("span", value));
    return chip;
  }
  function renderRow(view, display = {}) {
    const { session, title, goal, headline, labels, meta, badges, chips, overflow, source: sourceName, updatedAt, nudgedAt } = card(view, display);
    const entry = node2("article", "", "record-row");
    const tag = node2("span", sourceName, "source-tag");
    const text = node2("div", "", "record-text");
    const canOpen = !view.sessionMissing && (host.canOpenSession?.(view) ?? true);
    const heading = node2("h3", "", "record-heading");
    if (headline) {
      const badge = node2(
        "span",
        headline.value ?? `No ${headline.name.toLowerCase()}`,
        headline.value ? "headline-label" : "headline-label absent"
      );
      badge.title = headline.value ? headline.name : `No ${headline.name.toLowerCase()} label`;
      heading.append(badge);
    }
    if (!canOpen) heading.append(node2("span", title, "record-title-text"));
    text.append(heading);
    if (canOpen) {
      const open = node2("button", title, "record-title");
      open.type = "button";
      open.title = title;
      open.addEventListener("click", async () => {
        try {
          await host.openSession(session);
        } catch (error) {
          showError(error.message);
          if (host.copyOnOpenFailure && !text.querySelector(".session-id-controls")) heading.after(sessionIdControls(session));
        }
      });
      heading.append(open);
    } else {
      text.append(sessionIdControls(session));
    }
    if (meta) {
      const line = node2("p", meta, "meta");
      line.title = meta;
      text.append(line);
    }
    if (chips.length) {
      text.append(renderSourceChips({ chips, overflow }, {
        openUrl: host.openUrl,
        onError: showError,
        expanded: expandedSources.has(session),
        setExpanded: (expanded) => expanded ? expandedSources.add(session) : expandedSources.delete(session)
      }));
    }
    if (goal || labels.length) {
      const details = node2("details", "", "record-details");
      details.append(node2("summary", "Details"));
      if (goal) details.append(node2("p", goal, "record-goal"));
      if (labels.length) {
        const group = node2("div", "", "source-chips");
        group.setAttribute("role", "group");
        group.setAttribute("aria-label", "Labels");
        group.append(node2("span", "Labels", "record-metadata-title"), ...labels.map(labelChip));
        details.append(group);
      }
      text.append(details);
    }
    if (view.sessionMissing && host.removeRecord) text.append(removeRecordControls(session));
    const footer = node2("footer");
    if (view.sessionMissing) footer.append(node2("span", "Session missing", "badge"));
    for (const badge of badges) footer.append(node2("span", badge, "badge"));
    if (nudgedAt) {
      const nudged = node2("span", "Nudged ", "badge nudged");
      const time = node2("time");
      time.dateTime = new Date(nudgedAt).toISOString();
      time.title = `Nudged at ${new Date(nudgedAt).toLocaleString()}`;
      nudged.append(time);
      footer.append(nudged);
    }
    if (Number.isFinite(Date.parse(updatedAt))) {
      const time = node2("time");
      time.dateTime = new Date(updatedAt).toISOString();
      time.title = new Date(updatedAt).toLocaleString();
      footer.append(time);
    }
    entry.append(tag, text, footer);
    return entry;
  }
  function renderNudge(views) {
    const container = $("nudge");
    if (!host.nudgeTargets) {
      container.hidden = true;
      return;
    }
    const { targets, unavailable } = host.nudgeTargets(views);
    const focused = container.contains(document.activeElement) ? document.activeElement.dataset.role : null;
    const button = (label, role) => {
      const item = node2("button", label, "chip");
      item.type = "button";
      item.dataset.role = role;
      return item;
    };
    const children = [];
    if (nudgeConfirm) {
      const titles = nudgeConfirm.map(({ title }) => node2("li", title));
      const list = node2("ul");
      list.append(...titles);
      const send = button(`Send to ${nudgeConfirm.length}`, "confirm");
      const cancel = button("Cancel", "cancel");
      send.disabled = cancel.disabled = nudging;
      send.addEventListener("click", async () => {
        nudging = true;
        renderNudge(views);
        try {
          await host.nudge(nudgeConfirm.map(({ session }) => session));
        } catch (error) {
          showError(error.message);
        } finally {
          nudging = false;
          nudgeConfirm = null;
          renderResults();
        }
      });
      cancel.addEventListener("click", () => {
        nudgeConfirm = null;
        renderNudge(views);
        $("nudge").querySelector("[data-role=open]")?.focus();
      });
      children.push(node2("span", "Ask these sessions to re-evaluate their criteria and continue?"), list, send, cancel);
    } else {
      const open = button(`Re-evaluate and continue (${unavailable ? 0 : targets.length})`, "open");
      open.disabled = Boolean(unavailable) || !targets.length;
      open.title = unavailable ?? (targets.length ? "Send each idle session a fixed prompt to re-evaluate its criteria and continue." : "No idle top-level session in this section needs a nudge.");
      open.addEventListener("click", () => {
        nudgeConfirm = targets.map((view) => ({ session: view.session, title: card(view).title }));
        renderNudge(views);
        $("nudge").querySelector("[data-role=cancel]")?.focus();
      });
      children.push(open);
      if (unavailable) children.push(node2("p", unavailable, "meta"));
    }
    container.replaceChildren(...children);
    container.hidden = false;
    if (focused) container.querySelector(`[data-role=${focused}]`)?.focus();
  }
  function renderHeadline(menus, headline) {
    const select = $("headline");
    const keys = [.../* @__PURE__ */ new Set([
      ...menus.find((menu) => menu.key === "labels")?.groups.map((group) => group.key) ?? [],
      ...visibleRecords.flatMap((view) => (view.labels ?? []).map((label) => `${label.namespace}/${label.id}`)),
      ...headline ? [headline] : []
    ])].sort();
    const snapshot = JSON.stringify([keys, headline]);
    if (select.dataset.snapshot !== snapshot) {
      select.dataset.snapshot = snapshot;
      select.replaceChildren(new Option("None", ""), ...keys.map((key) => new Option(key, key)));
      select.value = headline;
    }
    $("headline-control").hidden = !keys.length;
  }
  function renderResults() {
    const { selection, expanded, headline } = preferences();
    const visibleGroups = new Set(Object.keys(columns));
    for (const [key, details] of collapsibleGroups) {
      details.open = expanded.has(key);
      if (!details.open) visibleGroups.delete(key);
    }
    renderFacets(facets(visibleRecords, { visibleGroups, selected: selection, repositoryFacet: host.repositoryFacet }));
    renderSelection(selection);
    renderHeadline(facetMenus, headline);
    const grouped = Object.fromEntries(Object.keys(columns).map((key) => [key, []]));
    for (const view of filter(visibleRecords, selection)) grouped[classify(view)].push(view);
    for (const [key, views] of Object.entries(grouped)) {
      const common = commonLabels(views);
      const shared = node2("div", "", "source-chips section-labels");
      if (common.length) {
        shared.append(node2("span", "All", "record-metadata-title"), ...common.map(({ namespace, id, value }) => labelChip({ key: `${namespace}/${id}`, name: id.replaceAll("-", " ").replace(/^./, (first) => first.toUpperCase()), value })));
      }
      const rows = views.map((view) => renderRow(view, { headline, common }));
      $(key).replaceChildren(...views.length ? [...common.length ? [shared] : [], ...rows] : [node2("p", "No records", "meta")]);
      const suffix = key === "resolved" && host.recentOnly ? " \xB7 last 7 days" : "";
      $(`${key}-heading`).textContent = `${columns[key]} \xB7 ${views.length}${suffix}`;
    }
    agentViews = grouped["needs-agent"];
    renderNudge(agentViews);
    updateTimes();
    $("groups").hidden = !hasSnapshot;
  }
  function setRecords(records, ready) {
    hasSnapshot = ready;
    $("groups").hidden = !ready;
    visibleRecords = host.recentOnly ? recent(records) : records;
    const snapshot = JSON.stringify(visibleRecords);
    if (displayed === snapshot) {
      renderNudge(agentViews);
      updateTimes();
    } else {
      displayed = snapshot;
      renderResults();
    }
    return visibleRecords.length;
  }
  function resetRecords() {
    expandedSources.clear();
    nudgeConfirm = null;
    setRecords([], false);
  }
  function mountOverview(options) {
    host = options;
    $("refresh").addEventListener("click", host.refresh);
    $("headline").addEventListener("change", (event) => savePreferences({ ...preferences(), headline: event.target.value }));
    $("clear").addEventListener("click", (event) => {
      event.preventDefault();
      savePreferences({ ...preferences(), selection: {} });
    });
    for (const key of collapsibleGroups.keys()) {
      $(`${key}-heading`).addEventListener("click", (event) => {
        event.preventDefault();
        const state = preferences();
        if (!state.expanded.delete(key)) state.expanded.add(key);
        savePreferences(state);
      });
    }
    document.addEventListener("click", (event) => {
      for (const { dropdown } of facetMenus) {
        if (!dropdown.contains(event.target)) dropdown.open = false;
      }
    });
    document.addEventListener("keydown", (event) => {
      if (event.key !== "Escape") return;
      const menu = facetMenus.find(({ dropdown }) => dropdown.open);
      if (menu) {
        event.preventDefault();
        menu.dropdown.open = false;
        menu.summary.focus();
      }
    });
    const timer = setInterval(() => {
      if (!document.hidden && !$("filters").contains(document.activeElement) && !facetMenus.some(({ dropdown }) => dropdown.open) && !document.activeElement?.matches("input, select, textarea, [contenteditable]")) void host.refresh();
    }, 1e4);
    window.addEventListener("pagehide", () => clearInterval(timer), { once: true });
  }

  // openchamber/overview/overview.mjs
  var host2 = connectHost();
  var $2 = (id) => document.getElementById(id);
  var project = $2("project");
  var status = $2("status");
  var filterStorageKey = "overview-filters";
  var projectId = "";
  var requestVersion = 0;
  var refreshing = false;
  var hasSnapshot2 = false;
  var projectsSubscribed = false;
  var filterStorageOptions;
  var preferencesChanged = false;
  var sessionInfo = /* @__PURE__ */ new Map();
  async function readBatch(sessions) {
    try {
      const response = await host2.serviceRequest({ method: "POST", path: "/overview", body: JSON.stringify({ sessions }) });
      const data = JSON.parse(response.body);
      if (response.status !== 200) throw new Error(data.error ?? "Completion is unavailable.");
      return data.records;
    } catch (error) {
      if (error.code !== "RESPONSE_TOO_LARGE" || sessions.length < 2) throw error;
      const middle = Math.floor(sessions.length / 2);
      return [...await readBatch(sessions.slice(0, middle)), ...await readBatch(sessions.slice(middle))];
    }
  }
  async function refresh() {
    if (!projectId || refreshing) return;
    const version = ++requestVersion;
    refreshing = true;
    showError("");
    if (!hasSnapshot2) status.textContent = "Loading sessions\u2026";
    try {
      const { state, sessions } = await host2.listSessions(projectId);
      if (version !== requestVersion) return;
      sessionInfo = new Map(sessions.map((session) => [
        session.id,
        { idle: session.activity === "idle", archived: session.archivedAt != null, parent: session.parentId }
      ]));
      const topLevel = sessions.filter((session) => !session.parentId);
      const titles = new Map(sessions.map((session) => [session.id, session.title]));
      const views = [];
      const batchSize = 300;
      for (let start = 0; start < topLevel.length; start += batchSize) {
        const batch = await readBatch(topLevel.slice(start, start + batchSize).map((session) => session.id));
        views.push(...batch.map((view) => titles.get(view.session) ? { ...view, sessionTitle: titles.get(view.session) } : view));
        if (version !== requestVersion) return;
      }
      hasSnapshot2 = state === "ready" || sessions.length > 0;
      const count = setRecords(views, hasSnapshot2);
      status.textContent = {
        error: "Some sessions could not be loaded.",
        loading: "Loading sessions\u2026",
        ready: count ? "" : "No current completion records for this project."
      }[state];
    } catch (error) {
      if (version !== requestVersion) return;
      status.textContent = hasSnapshot2 ? "Showing records from the last successful refresh." : "";
      showError(error.message);
    } finally {
      if (version === requestVersion) refreshing = false;
    }
  }
  function selectProject(id) {
    if (id === projectId) return;
    projectId = id;
    requestVersion++;
    refreshing = false;
    hasSnapshot2 = false;
    $2("refresh").disabled = !id;
    resetRecords();
    if (id) void refresh();
  }
  mountOverview({
    refresh,
    recentOnly: true,
    openSession: (session) => host2.openSession(session),
    openUrl: (url) => host2.openUrl(url),
    nudgeTargets: (views) => ({ targets: nudgeTargets(views, sessionInfo) }),
    async nudge(sessions) {
      showError("");
      const response = await host2.serviceRequest({ method: "POST", path: "/nudge", body: JSON.stringify({ sessions }) });
      const data = JSON.parse(response.body);
      if (response.status !== 200) throw new Error(data.error ?? "Completion is unavailable.");
      await refresh();
      if (data.skipped.length) throw new Error(`${data.skipped.length} session(s) were not nudged because they are no longer idle or could not be reached.`);
    },
    savePreferences(value) {
      preferencesChanged = true;
      location.hash = value;
    }
  });
  $2("project-control").hidden = false;
  status.textContent = "Loading projects\u2026";
  project.addEventListener("change", () => selectProject(project.value));
  restorePreferences(location.hash);
  window.addEventListener("hashchange", () => {
    preferencesChanged = true;
    restorePreferences(location.hash);
    void host2.storage.set(filterStorageKey, location.hash, filterStorageOptions).catch(() => {
    });
  });
  host2.onReady(({ theme, directory, features }) => {
    const root = document.documentElement;
    root.dataset.colorMode = theme.mode;
    root.style.setProperty("--source-primary", theme.tokens?.primary ?? "");
    root.style.setProperty("--source-success", theme.tokens?.successText ?? "");
    if (projectsSubscribed) return;
    projectsSubscribed = true;
    filterStorageOptions = features?.deviceStorage ? { scope: "device" } : void 0;
    if (!location.hash) {
      void host2.storage.get(filterStorageKey, filterStorageOptions).then((hash2) => {
        if (!preferencesChanged && !location.hash && typeof hash2 === "string" && hash2.startsWith("#")) location.hash = hash2;
      }).catch(() => {
      });
    }
    void host2.onProjects(({ state, projects }) => {
      project.replaceChildren(...projects.map(({ id, name }) => new Option(name, id)));
      project.disabled = !projects.length;
      const current = projects.find(({ id }) => id === projectId) ?? projects.find((item) => item.directory === directory);
      project.value = current?.id ?? projects[0]?.id ?? "";
      selectProject(project.value);
      if (!projects.length) {
        status.textContent = { loading: "Loading projects\u2026", ready: "No projects available.", error: "Projects could not be loaded." }[state];
      }
    }).catch((error) => {
      projectsSubscribed = false;
      status.textContent = "";
      showError(error.message);
    });
  });
  window.addEventListener("pagehide", () => host2.dispose(), { once: true });
})();
