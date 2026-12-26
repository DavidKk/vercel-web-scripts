/** Base URL for the application */
declare const __BASE_URL__: string

/** API URL for rule management */
declare const __RULE_API_URL__: string

/** URL for the editor interface */
declare const __EDITOR_URL__: string

/** Project version (from package.json), injected at preset build time */
declare const __PROJECT_VERSION__: string
/** Preset build timestamp (ms), replaced at preset build time */
declare const __SCRIPT_UPDATED_AT__: string
/** Preset bundle content hash (SHA-1 hex), replaced at build time by Vite plugin */
declare const __PRESET_BUILD_HASH__: string

/**
 * Response object from GM_xmlhttpRequest
 */
declare interface GMXMLHttpRequestResponse {
  /** Final URL after redirects */
  finalUrl: string
  /** Ready state of the request */
  readyState: number
  /** Response headers as a string */
  responseHeaders: string
  /** Response data (parsed based on responseType) */
  response: any
  /** Response text */
  responseText: string
  /** Response as XML document, or null if not XML */
  responseXML: Document | null
  /** HTTP status code */
  status: number
  /** HTTP status text */
  statusText: string
}

/**
 * Error object from GM_xmlhttpRequest
 */
declare interface GMXMLHttpRequestError {
  /** Error type or code */
  error: string
  /** Optional error message */
  message?: string
}

/**
 * Request details for GM_xmlhttpRequest
 */
declare interface GMXMLHttpRequestDetails {
  /** HTTP method (GET, POST, etc.) */
  method?: string
  /** Request URL, Blob, or File */
  url: string | URL | Blob | File
  /** Optional request headers */
  headers?: Record<string, string>
  /** Optional request data */
  data?: string | Document | Blob | FormData | ArrayBuffer | URLSearchParams | object | any[]
  /** Redirect handling */
  redirect?: 'follow' | 'error' | 'manual'
  /** Cookie to patch into sent cookie set */
  cookie?: string
  /** Cookie partition key */
  cookiePartition?: {
    topLevelSite?: string
  }
  /** Send data string in binary mode */
  binary?: boolean
  /** Don't cache the resource */
  nocache?: boolean
  /** Revalidate maybe cached content */
  revalidate?: boolean
  /** Request timeout in milliseconds */
  timeout?: number
  /** Property added to response object */
  context?: any
  /** Response type */
  responseType?: 'arraybuffer' | 'blob' | 'json' | 'stream' | 'text'
  /** MIME type override */
  overrideMimeType?: string
  /** Don't send cookies with the request */
  anonymous?: boolean
  /** Use fetch instead of XMLHttpRequest */
  fetch?: boolean
  /** Proxy configuration (Firefox only) */
  proxy?: {
    type: 'direct' | 'http' | 'https' | 'socks' | 'socks4'
    host: string
    port: number
    username?: string
    password?: string
    proxyDNS?: boolean
    failoverTimeout?: number
    proxyAuthorizationHeader?: string
    connectionIsolationKey?: string
  }
  /** User name for authentication */
  user?: string
  /** Password for authentication */
  password?: string
  /** Callback when request is aborted */
  onabort?: (error: GMXMLHttpRequestError) => void
  /** Callback when request fails */
  onerror?: (error: GMXMLHttpRequestError) => void
  /** Callback on load start */
  onloadstart?: (response: GMXMLHttpRequestResponse) => void
  /** Callback for progress updates */
  onprogress?: (event: ProgressEvent) => void
  /** Callback when ready state changes */
  onreadystatechange?: (response: GMXMLHttpRequestResponse) => void
  /** Callback when request times out */
  ontimeout?: (error: GMXMLHttpRequestError) => void
  /** Callback when request completes successfully */
  onload?: (response: GMXMLHttpRequestResponse) => void
}

/** Unsafe window object that bypasses content security policy */
declare const unsafeWindow: Window

/**
 * Make an HTTP request using Greasemonkey API
 * @param details Request configuration details
 * @returns Object with abort function to cancel the request
 */
declare function GM_xmlhttpRequest(details: GMXMLHttpRequestDetails): {
  abort: () => void
}

/**
 * Store a value in the script's storage
 * @param key Storage key
 * @param value Value to store
 */
declare function GM_setValue(key: string, value: any): void

/**
 * Retrieve a boolean value from the script's storage (widens boolean literals `true`/`false` to `boolean`)
 * @param key Storage key
 * @param defaultValue Default boolean value if key doesn't exist
 * @returns Stored boolean value or default value
 */
declare function GM_getValue(key: string, defaultValue: boolean): boolean
/**
 * Retrieve a numeric value from the script's storage (widens number literals to `number`)
 * @param key Storage key
 * @param defaultValue Default numeric value if key doesn't exist
 * @returns Stored numeric value or default value
 */
declare function GM_getValue(key: string, defaultValue: number): number
/**
 * Retrieve a string value from the script's storage (widens string literals to `string`)
 * @param key Storage key
 * @param defaultValue Default string value if key doesn't exist
 * @returns Stored string value or default value
 */
declare function GM_getValue(key: string, defaultValue: string): string
/**
 * Retrieve a value from the script's storage
 * @param key Storage key
 * @param defaultValue Default value if key doesn't exist
 * @returns Stored value or default value
 */
declare function GM_getValue<T = any>(key: string, defaultValue?: T): T

/**
 * Delete a value from the script's storage
 * @param key Storage key to delete
 */
declare function GM_deleteValue(key: string): void

/**
 * Get all storage keys
 * @returns Array of all storage keys
 */
declare function GM_listValues(): string[]

/**
 * Store multiple values in the script's storage
 * @param obj Object with key-value pairs to store
 */
declare function GM_setValues(obj: Record<string, any>): void

/**
 * Retrieve multiple values from the script's storage
 * @param keysOrDefaults Array of storage keys or object with default values
 * @returns Object with key-value pairs
 */
declare function GM_getValues(keys: string[] | Record<string, any>): Record<string, any>

/**
 * Delete multiple values from the script's storage
 * @param keys Array of storage keys to delete
 */
declare function GM_deleteValues(keys: string[]): void

/**
 * Add a listener for value changes
 * @param key Storage key to watch
 * @param callback Callback function called when value changes
 * @returns Listener ID for removal
 */
declare function GM_addValueChangeListener(key: string, callback: (name: string, oldValue: any, newValue: any, remote: boolean) => void): string

/**
 * Remove a value change listener
 * @param listenerId Listener ID returned from GM_addValueChangeListener
 */
declare function GM_removeValueChangeListener(listenerId: string): void

/**
 * Log messages to the console
 * @param messages Messages to log
 */
declare function GM_log(...messages: any[]): void

/**
 * Set clipboard content
 * @param data Text or HTML to copy to clipboard
 * @param info Clipboard format - can be a string ('text' or 'html') or an object with type and optional mimetype
 * @param cb Optional callback function called when the clipboard has been set
 */
declare function GM_setClipboard(data: string | Blob, info?: 'text' | 'html' | { type: 'text' | 'html' | 'image'; mimetype?: string }, cb?: () => void): void

/**
 * Register a menu command in the userscript menu
 * @param name Menu item name
 * @param callback Function to execute when menu item is clicked
 * @param optionsOrAccessKey Options object or access key string
 * @returns Menu command ID
 */
declare function GM_registerMenuCommand(
  name: string,
  callback: (event: MouseEvent | KeyboardEvent) => void,
  optionsOrAccessKey?:
    | {
        id?: number | string
        accessKey?: string
        autoClose?: boolean
        title?: string
      }
    | string
): number | string

/**
 * Unregister a menu command
 * @param menuCmdId Menu command ID returned from GM_registerMenuCommand
 */
declare function GM_unregisterMenuCommand(menuCmdId: number | string): void

/**
 * Show a notification
 * @param details Notification details object or text string
 * @param titleOrOndone Title string or ondone callback (if details is string)
 * @param image Image URL (if details is string)
 * @param onClick Click callback (if details is string)
 */
declare function GM_notification(
  details:
    | {
        text: string
        title?: string
        tag?: string
        image?: string
        highlight?: boolean
        silent?: boolean
        timeout?: number
        url?: string
        onclick?: (event: Event) => void
        ondone?: () => void
      }
    | string,
  titleOrOndone?: string | (() => void),
  image?: string,
  onClick?: () => void
): void

/**
 * Get information about the userscript and Tampermonkey
 * This is a constant object, not a function
 */
declare const GM_info: {
  container?: {
    id: string
    name?: string
  }
  downloadMode: string
  isFirstPartyIsolation?: boolean
  isIncognito: boolean
  sandboxMode?: 'js' | 'raw' | 'dom'
  scriptHandler: string
  scriptMetaStr: string | null
  scriptUpdateURL: string | null
  scriptWillUpdate: boolean
  userAgentData?: {
    brands?: { brand: string; version: string }[]
    mobile?: boolean
    platform?: string
    architecture?: string
    bitness?: string
  }
  version?: string
  script: {
    antifeatures: { [antifeature: string]: { [locale: string]: string } }
    author: string | null
    blockers: string[]
    connects: string[]
    copyright: string | null
    deleted?: number
    description_i18n: { [locale: string]: string } | null
    description: string
    downloadURL: string | null
    excludes: string[]
    fileURL: string | null
    grant: string[]
    header: string | null
    homepage: string | null
    icon: string | null
    icon64: string | null
    includes: string[]
    lastModified: number
    matches: string[]
    name_i18n: { [locale: string]: string } | null
    name: string
    namespace: string | null
    position: number
    resources: Array<{
      name: string
      url: string
      error?: string
      content?: string
      meta?: string
    }>
    supportURL: string | null
    system?: boolean
    'run-at': string | null
    'run-in': string[] | null
    unwrap: boolean | null
    updateURL: string | null
    version: string
    webRequest: Array<{
      selector: { include?: string | string[]; match?: string | string[]; exclude?: string | string[] } | string
      action: string | { cancel?: boolean; redirect?: { url: string; from?: string; to?: string } | string }
    }> | null
    options: {
      check_for_updates: boolean
      comment: string | null
      compatopts_for_requires: boolean
      compat_wrappedjsobject: boolean
      compat_metadata: boolean
      compat_foreach: boolean
      compat_powerful_this: boolean | null
      sandbox: string | null
      noframes: boolean | null
      unwrap: boolean | null
      run_at: string | null
      run_in: string | null
      override: {
        use_includes: string[]
        orig_includes: string[]
        merge_includes: boolean
        use_matches: string[]
        orig_matches: string[]
        merge_matches: boolean
        use_excludes: string[]
        orig_excludes: string[]
        merge_excludes: boolean
        use_connects: string[]
        orig_connects: string[]
        merge_connects: boolean
        use_blockers: string[]
        orig_run_at: string | null
        orig_run_in: string[] | null
        orig_noframes: boolean | null
      }
    }
  }
}

/**
 * Open a URL in a new tab
 * @param url URL to open
 * @param options Options object or boolean for loadInBackground
 * @returns Object with close function, onclose listener, and closed flag
 */
declare function GM_openInTab(
  url: string,
  options?:
    | {
        active?: boolean
        insert?: number
        setParent?: boolean
        incognito?: boolean
        loadInBackground?: boolean
      }
    | boolean
): {
  close: () => void
  onclose: () => void
  closed: boolean
}

/**
 * Download a file
 * @param details Download configuration object or URL string
 * @param name Filename (if details is string)
 * @returns Object with abort function
 */
declare function GM_download(
  details:
    | {
        url: string | Blob | File
        name: string
        saveAs?: boolean
        conflictAction?: 'uniquify' | 'overwrite' | 'prompt'
        headers?: Record<string, string>
        onerror?: (error: { error: string; details?: string }) => void
        ontimeout?: () => void
        onload?: () => void
        onprogress?: (event: ProgressEvent) => void
      }
    | string,
  name?: string
): {
  abort: () => void
}

/**
 * Get resource text by name
 * @param name Resource name
 * @returns Resource text content
 */
declare function GM_getResourceText(name: string): string

/**
 * Get resource URL by name
 * @param name Resource name
 * @returns Resource URL
 */
declare function GM_getResourceURL(name: string): string

/**
 * Add an element to the DOM
 * @param parentOrTagName Parent element, document, or tag name string
 * @param tagNameOrAttributes Tag name string or attributes object
 * @param attributes Optional element attributes (if parent is provided)
 * @returns Created element
 */
declare function GM_addElement(
  parentOrTagName: HTMLElement | Document | string,
  tagNameOrAttributes?: string | Record<string, string>,
  attributes?: Record<string, string>
): HTMLElement

/**
 * Add CSS styles to the page
 * @param css CSS string to inject
 * @returns Created style element
 */
declare function GM_addStyle(css: string): HTMLStyleElement

/**
 * Get current tab information
 * @param callback Optional callback function with tab information
 */
declare function GM_getTab(callback?: (tab: any) => void): void

/**
 * Save tab information
 * @param tab Tab object to save
 * @param callback Optional callback function called when operation completes
 */
declare function GM_saveTab(tab: any, callback?: (error?: string) => void): void

/**
 * Get all tabs information
 * @param callback Optional callback function with tabs object
 */
declare function GM_getTabs(callback?: (tabs: Record<string, any>) => void): void

/**
 * Intercept and modify web requests
 * @param details Request interception details
 */
declare function GM_webRequest(details: any): void

/**
 * Manage cookies
 * @param details Cookie operation details
 */
declare function GM_cookie(details: any): void

/**
 * Menu item configuration for custom menu commands
 */
declare interface MenuItem {
  /** Unique menu item identifier */
  id: string
  /** Menu item text */
  text: string
  /** Optional icon URL or identifier */
  icon?: string
  /** Optional hint text */
  hint?: string
  /** Optional action function */
  action?: () => void
}

/**
 * Register a custom menu command with extended options
 * @param item Menu item configuration
 * @returns Menu command identifier
 */
declare function GME_registerMenuCommand(item: MenuItem): any

/**
 * Update an existing menu command by id
 * @param id Menu item id to update
 * @param updates Partial menu item properties to update
 * @returns Whether the menu item was found and updated
 */
declare function GME_updateMenuCommand(id: string, updates: Partial<Omit<MenuItem, 'id'>>): boolean

/**
 * Command palette command definition
 */
declare interface CommandPaletteCommand {
  id: string
  text?: string
  keywords?: string[]
  title?: string
  icon?: string
  /** Raw HTML (e.g. inline MDI SVG). Used when set, else `icon`. */
  iconHtml?: string
  hint?: string
  /** Boost sort: only `page` (本页) is moved to the top; DEBUG commands always stay last. */
  contextScope?: 'page' | 'domain'
  /**
   * Optional gate to decide whether this command should be shown in the dropdown.
   * Called with the current user input (trimmed, not lowercased).
   * Return `false` to hide the item even if title/keywords match.
   */
  onShown?: (input: string) => boolean
  /**
   * Backward-compatible alias for `onShown`.
   * (Some scripts use `onShow` name.)
   */
  onShow?: (input: string) => boolean
  /**
   * Called when user selects this command.
   * `input` is the current trimmed input from the palette.
   */
  action: (input?: string) => void
}

/**
 * Register a command in the command palette.
 * @param command Command definition (id, keywords, title, icon?, hint?, action)
 */
declare function GME_registerCommandPaletteCommand(command: CommandPaletteCommand): void

/**
 * Open the MagickMonkey Agent side panel (extension shell).
 * Falls back to the keyboard shortcut ⌘⇧M / Ctrl+Shift+M when Chrome requires a user gesture.
 */
declare function GME_openAgentSidePanel(): Promise<void>

/**
 * Open the command palette programmatically
 */
declare function GME_openCommandPalette(): void

/**
 * Button definition for the node toolbar (per-node tools bar, tooltip-like)
 */
declare interface NodeToolbarButton {
  /** Unique id for this button within the toolbar */
  id: string
  /** Label text */
  text: string
  /** Optional icon (emoji or character) */
  icon?: string
  /** Called when the button is clicked; may receive the current node (e.g. to open link in new tab) */
  action: (() => void) | ((element: HTMLElement | SVGElement) => void)
}

/**
 * Options when registering a node toolbar
 */
declare interface NodeToolbarOptions {
  /** Buttons to show in the toolbar */
  buttons: NodeToolbarButton[]
  /** Show outline on the target node (default true). Independent from node-selector; clearAllMarks does not affect this. */
  outline?: boolean
  /** Outline color (default: blue). Ignored if outline is false. */
  outlineColor?: string
  /** Optional short label shown on the node (e.g. badge). */
  label?: string
}

/**
 * Callback that returns current elements that should have the toolbar (for dynamic content)
 */
declare type NodeToolbarQuery = () => (HTMLElement | SVGElement)[]

/**
 * Register a toolbar for a single node. Toolbar appears on hover below the node, clamped to viewport.
 * For dynamic nodes use GME_registerNodeToolbarQuery.
 *
 * @param element Target node (e.g. a link or button)
 * @param options Toolbar options (buttons with id, text, optional icon, action)
 * @returns Unregister function to remove the toolbar from this node
 */
declare function GME_registerNodeToolbar(element: HTMLElement | SVGElement, options: NodeToolbarOptions): () => void

/**
 * Register toolbar by query: getElements() returns current nodes; on DOM change we sync (bind new, unbind removed).
 * Use for dynamic content (e.g. () => document.querySelectorAll('.my-link')).
 *
 * @param getElements Callback that returns current elements
 * @param options Toolbar options (buttons)
 * @returns Unregister function to stop watching and unbind all
 */
declare function GME_registerNodeToolbarQuery(getElements: NodeToolbarQuery, options: NodeToolbarOptions): () => void

/**
 * Unregister the toolbar for a node
 * @param element The node that was previously registered
 */
declare function GME_unregisterNodeToolbar(element: HTMLElement | SVGElement): void

/**
 * Options for waiting for DOM elements
 */
declare interface WaitForOptions {
  /** Timeout flag (deprecated, use timeout value instead) */
  timeout?: boolean
  /**
   * Container element to observe for DOM changes
   * If not specified, defaults to document.body
   * @default document.body
   */
  container?: Node
  /**
   * MutationObserver options
   * If not specified, defaults to { subtree: true, childList: true }
   * @default { subtree: true, childList: true }
   */
  observerOptions?: MutationObserverInit
}

/**
 * Options for watching DOM elements
 */
declare interface WatchForOptions {
  /**
   * Minimum interval in milliseconds between callback executions
   * Even if MutationObserver triggers frequently, callback will execute at most once per interval
   * @default undefined (no interval limit)
   */
  minInterval?: number
  /**
   * Container element to observe for DOM changes
   * If not specified, defaults to document.body
   * @default document.body
   */
  container?: Node
  /**
   * MutationObserver options
   * If not specified, defaults to { subtree: true, childList: true, characterData: true, attributes: true }
   * @default { subtree: true, childList: true, characterData: true, attributes: true }
   */
  observerOptions?: MutationObserverInit
}

/**
 * Options for polling DOM elements
 */
declare interface PollForOptions {
  /**
   * Interval in milliseconds between each poll execution
   * @default 1000 (1 second)
   */
  interval?: number
  /**
   * Use requestIdleCallback for polling when available
   * This can help reduce CPU load on busy pages
   * @default false
   */
  useIdleCallback?: boolean
}

/**
 * Query function type that returns DOM elements synchronously
 */
declare type Query = () => (HTMLElement | SVGElement)[] | HTMLElement | SVGElement | NodeListOf<Element> | Element[] | any[] | null

/**
 * Async query function type that returns DOM elements synchronously or asynchronously
 */
declare type AsyncQuery =
  | (() => (HTMLElement | SVGElement)[] | HTMLElement | SVGElement | NodeListOf<Element> | Element[] | any[] | null)
  | (() => Promise<(HTMLElement | SVGElement)[] | HTMLElement | SVGElement | NodeListOf<Element> | Element[] | any[] | null>)

/**
 * Fetch-like function using GM_xmlhttpRequest
 * Compatible with standard fetch API but uses Tampermonkey's GM_xmlhttpRequest
 * @param input Request URL or Request object
 * @param init Optional request options (method, headers, body, etc.)
 * @returns Promise that resolves to a Response object
 */
declare function GME_fetch(input: RequestInfo | URL, init?: RequestInit): Promise<Response>

/**
 * Execute curl command and return result
 * @param content Curl command content
 * @returns Promise that resolves to the curl result
 */
declare function GME_curl(content: string): Promise<any>

/**
 * Preview a file in the editor
 * @param file File name or path
 * @param content File content to preview
 */
declare function GME_preview(file: string, content: string): void

/** Options for {@link GME_captureScreenshot}. */
declare interface CaptureScreenshotOptions {
  format?: 'png' | 'jpeg'
  quality?: number
}

/**
 * Capture the visible viewport of the current tab (MagickMonkey Chrome extension only).
 * Prompts for `capture-screenshot` permission on the current page host.
 * Download, clipboard, and UI flow are left to user scripts (`GM_download`, `GM_setClipboard`, etc.).
 * @param options Optional image format and JPEG quality
 * @returns PNG or JPEG blob
 */
declare function GME_captureScreenshot(options?: CaptureScreenshotOptions): Promise<Blob>

/** Input for {@link GME_registerWebMcpTool} (short local tool name). */
declare interface GME_WebMcpToolDefinition {
  /** Short local name; registered as `vws.{scriptKey}.{name}`. */
  name: string
  description: string
  inputSchema: Record<string, unknown>
  execute: (input: Record<string, unknown>) => unknown | Promise<unknown>
  annotations?: { readOnlyHint?: boolean }
  title?: string
}

/** Result of {@link GME_registerWebMcpTool}. */
declare interface GME_RegisterWebMcpToolResult {
  ok: boolean
  canonicalName?: string
  reason?: 'unsupported' | 'missing_script_key' | 'invalid_local_name' | 'duplicate' | 'register_failed'
  message?: string
}

/**
 * Register a WebMCP tool for the MagickMonkey extension Agent (MagickMonkey plugin namespace).
 * Requires Chrome WebMCP testing flag. No-ops with warning when API is unavailable.
 * @param definition Tool metadata and execute handler
 * @param options Optional abort signal to unregister
 * @returns Registration result with canonical `vws.{scriptKey}.{name}` when successful
 */
declare function GME_registerWebMcpTool(definition: GME_WebMcpToolDefinition, options?: { signal?: AbortSignal }): Promise<GME_RegisterWebMcpToolResult>

declare interface GME_AgentWakeRequest {
  skill?: string
  key?: string
  reason: string
  mode?: 'materialize' | 'always_agent'
  context?: Record<string, unknown>
  cooldownMs?: number
  /** Optional user-facing confirmation prompt shown in `<magky-agent-pill>` wake banner. */
  confirmPrompt?: string
  /** True when model precheck was skipped so user confirmation is mandatory before invoking L2. */
  precheckSkipped?: boolean
}

declare interface GME_AgentWakeResult {
  ok: boolean
  decision: 'allowed' | 'cooldown' | 'auto_run_off' | 'invalid' | 'error'
  key?: string
  wakeId?: string
  retryAfterMs?: number
  message?: string
}

/**
 * Ask the Magky extension Agent (Kiki) to wake up for a matching Skill strategy.
 * Enforces cooldowns, Skill `autoRun` policy (`off`/`ask`/`silent`), and secret redaction.
 */
declare function GME_requestAgent(request: GME_AgentWakeRequest): Promise<GME_AgentWakeResult>

/**
 * Report a lightweight skip/diagnostic reason (e.g. `no_video_element`, `canvas_detected`,
 * `cross_origin_iframe`) so users asking Kiki "why didn't it trigger?" get evidence-backed answers.
 */
declare function GME_reportProbeStatus(reason: string, detail?: Record<string, unknown>, script?: string): void

declare interface GME_SiteAdapterCheckOptions {
  /** Optional script filenames to exclude from matching (e.g. the calling global probe script itself). */
  excludeFiles?: string[]
  /** Optional capability/skill slug used to check page-level `dataset` fast-skip markers. */
  capabilityKey?: string
}

declare interface GME_SiteAdapterCheckResult {
  ok: boolean
  /** True when at least one enabled non-global URL rule + enabled script covers the current tab URL. */
  adapted: boolean
  /** Count of matching enabled site-specific scripts on the current tab URL. */
  matchedCount: number
}

/**
 * Check whether the current tab URL already has an active non-global site-specific userscript bound in URL rules.
 * Accessible only to injected Magky userscripts (isolated from host webpage scripts).
 * @param options Optional exclusions (`excludeFiles`, `capabilityKey`)
 * @returns Privacy-scoped match status for the current tab URL
 */
declare function GME_hasSiteAdapter(options?: GME_SiteAdapterCheckOptions): Promise<GME_SiteAdapterCheckResult>

declare interface GME_ModelFieldSchema {
  type: 'boolean' | 'string' | 'number' | 'integer'
  nullable?: boolean
  enum?: readonly (string | number | boolean)[]
  description?: string
}

declare interface GME_ModelJsonSchema {
  type: 'object'
  properties: Record<string, GME_ModelFieldSchema>
  required?: readonly string[]
}

declare interface GME_AskModelRequest {
  /** Focused single-decision instruction for the model. */
  prompt: string
  /** Optional compact structured input (e.g. candidate DOM control descriptors). */
  input?: unknown
  /** Optional visual input: `'viewport'` (requires `capture-screenshot` permission) or base64 image data URL. */
  image?: 'viewport' | string
  /** Required flat JSON object schema enforced on the response. */
  schema: GME_ModelJsonSchema
  /** Tier preference (`'small-first'` small-to-large default, or `'small-only'`). */
  tierPriority?: 'small-first' | 'small-only'
  /** Optional custom cache key suffix. */
  cacheKey?: string
  /** Cache TTL in milliseconds (default `300_000`; `0` disables caching). */
  cacheTtlMs?: number
  /** Max output tokens (default `256`, clamped to `[32, 512]`). */
  maxTokens?: number
}

declare interface GME_AskModelResult<T = Record<string, unknown>> {
  ok: boolean
  data?: T
  usedTier?: 'small' | 'large'
  model?: string
  cached?: boolean
  /** True when background precheck was skipped per user policy so the script should ask the user directly. */
  skippedForConfirm?: boolean
  errorCode?:
    | 'CONFIRM_REQUIRED'
    | 'NO_SMALL_MODEL'
    | 'NO_VISION_MODEL'
    | 'NO_MODEL_CONFIGURED'
    | 'PERMISSION_DENIED'
    | 'RATE_LIMITED'
    | 'INVALID_REQUEST'
    | 'INVALID_JSON_SCHEMA'
    | 'UPSTREAM_ERROR'
    | 'TIMEOUT'
  error?: string
}

/**
 * Run a single-shot stateless model judgment (Small-to-Large priority: prioritizes `isSmallModel`-tagged
 * channels or ready on-device models, and honors user background policy when only a large model is configured).
 * Zero Skills, zero MCP/tools, zero chat history, returning a validated fixed JSON object.
 * Accessible only to injected Magky userscripts (isolated from host webpage scripts).
 * @param request Single-shot prompt, optional input/image, and required JSON schema
 * @returns Validated fixed JSON result or `skippedForConfirm` status
 */
declare function GME_askModel<T = Record<string, unknown>>(request: GME_AskModelRequest): Promise<GME_AskModelResult<T>>

/**
 * Alias of {@link GME_askModel} prioritizing `isSmallModel`-tagged model channels.
 * @param request Single-shot prompt, optional input/image, and required JSON schema
 * @returns Validated fixed JSON result or `skippedForConfirm` status
 */
declare function GME_askSmallModel<T = Record<string, unknown>>(request: GME_AskModelRequest): Promise<GME_AskModelResult<T>>

/**
 * Wait for DOM elements to appear
 * @param query Query function that returns elements
 * @param options Optional wait options
 * @returns Promise that resolves to the query result
 */
declare function GME_waitFor<T extends AsyncQuery>(query: T, options?: WaitForOptions): Promise<Awaited<ReturnType<T>>>

/**
 * Watch for DOM elements and execute callback when they appear or change
 * @param query Query function that returns elements
 * @param callback Callback function called when elements are found
 * @param options Optional watch options
 * @returns Function to stop watching
 */
declare function GME_watchFor<T extends AsyncQuery>(query: T, callback: (nodes: (HTMLElement | SVGElement)[]) => void, options?: WatchForOptions): () => void

/**
 * Watch for visible DOM elements and execute callback when they become visible
 * @param query Query function that returns elements
 * @param callback Callback function called when visible elements are found
 * @param options Optional watch options
 * @returns Function to stop watching
 */
declare function GME_watchForVisible<T extends AsyncQuery>(query: T, callback: (nodes: (HTMLElement | SVGElement)[]) => void, options?: WatchForOptions): () => void

/**
 * Poll for DOM elements at regular intervals
 * @param query Query function that returns elements
 * @param callback Callback function called when elements are found
 * @param options Optional polling options
 * @returns Function to stop polling
 */
declare function GME_pollFor<T extends AsyncQuery>(query: T, callback: (nodes: (HTMLElement | SVGElement)[]) => void, options?: PollForOptions): () => void

/**
 * Sleep for a specified number of milliseconds
 * @param ms Milliseconds to sleep
 * @returns Promise that resolves after the sleep duration
 */
declare function GME_sleep(ms: number): Promise<unknown>

/**
 * Calculate SHA-1 hash of a string
 * @param str String to hash
 * @returns Promise that resolves to the SHA-1 hash
 */
declare function GME_sha1(str: string): Promise<string>

/**
 * Calculate MD5 hash of a string (hex). Synchronous, for non-crypto use (e.g. checksums).
 * @param str String to hash (UTF-8)
 * @returns 32-char hex string
 */
declare function GME_md5(str: string): string

/**
 * Create a debounced version of a function
 * @param fn Function to debounce
 * @param wait Wait time in milliseconds
 * @returns Debounced function
 */
declare function GME_debounce<T extends (...args: any[]) => any>(fn: T, wait: number): (...args: Parameters<T>) => void

/**
 * Create a throttled version of a function
 * @param fn Function to throttle
 * @param wait Wait time in milliseconds
 * @returns Throttled function
 */
declare function GME_throttle<T extends (...args: any[]) => any>(fn: T, wait: number): (...args: Parameters<T>) => void

/**
 * Check if an element is visible
 * @param element Element to check
 * @returns True if element is visible, false otherwise
 */
declare function GME_isVisible(element: Element | null | undefined): boolean

/**
 * Create logging functions with a module prefix
 * @param prefix Optional prefix to add to log messages (e.g., module name)
 * @returns Object containing logging functions with module prefix
 */
declare function createGMELogger(prefix?: string): {
  /** Log success message with module prefix */
  GME_ok: (...contents: any[]) => void
  /** Log info message with module prefix */
  GME_info: (...contents: any[]) => void
  /** Log error message with module prefix */
  GME_fail: (...contents: any[]) => void
  /** Log warning message with module prefix */
  GME_warn: (...contents: any[]) => void
  /** Log debug message with module prefix */
  GME_debug: (...contents: any[]) => void
}

/**
 * User GIST script logger — always prints to the browser console (ignores Logger Viewer/Off).
 * @param prefix Module name shown in log prefix
 */
declare function createScriptLogger(prefix?: string): {
  script_ok: (...contents: any[]) => void
  script_info: (...contents: any[]) => void
  script_fail: (...contents: any[]) => void
  script_warn: (...contents: any[]) => void
  script_debug: (...contents: any[]) => void
}

/**
 * User GIST script logger as `GME_*` (always console; not affected by Logger mode).
 * Remote wrappers use this; script sources may call `GME_info` from the returned object or top-level aliases.
 * @param prefix Module name shown in log prefix
 */
declare function createScriptGMELogger(prefix?: string): {
  GME_ok: (...contents: any[]) => void
  GME_info: (...contents: any[]) => void
  GME_fail: (...contents: any[]) => void
  GME_warn: (...contents: any[]) => void
  GME_debug: (...contents: any[]) => void
}

/**
 * Remote compile wrapper only — marks user module body for script logging (do not call from GIST sources).
 * @param scope Module namespace from `@namespace` or filename
 */
declare function enterScriptLogScope(scope: string): void

/** Pairs with {@link enterScriptLogScope} after module body runs. */
declare function exitScriptLogScope(): void

/** Open TraceId scope for one script run (Executing + body). Runtime wrapper calls this. */
declare function beginScriptRunTrace(traceId?: string): string

/** Close TraceId scope opened by {@link beginScriptRunTrace}. */
declare function endScriptRunTrace(): void

/** Begin permission scope for a remote Gist module (pairs with {@link exitScriptPermissionScope}). */
declare function enterScriptPermissionScope(file: string, contentHash?: string): void

/** End permission scope opened by {@link enterScriptPermissionScope}. */
declare function exitScriptPermissionScope(): void

/**
 * Log success message
 * @param contents Messages to log
 */
declare function GME_ok(...contents: any[]): void

/**
 * Log info message
 * @param contents Messages to log
 */
declare function GME_info(...contents: any[]): void

/**
 * Log error message
 * @param contents Messages to log
 */
declare function GME_fail(...contents: any[]): void

/**
 * Log warning message
 * @param contents Messages to log
 */
declare function GME_warn(...contents: any[]): void

/**
 * Log debug message
 * @param contents Messages to log
 */
declare function GME_debug(...contents: any[]): void

/**
 * Group logger interface
 * Provides methods to log within a group and end the group
 */
interface GroupLogger {
  /** Log info message within the group */
  info(...contents: any[]): GroupLogger
  /** Log success message within the group */
  ok(...contents: any[]): GroupLogger
  /** Log warning message within the group */
  warn(...contents: any[]): GroupLogger
  /** Log error message within the group */
  fail(...contents: any[]): GroupLogger
  /** Log debug message within the group */
  debug(...contents: any[]): GroupLogger
  /** End the group and output summary */
  end(): void
}

/**
 * Create a log group
 * Returns a GroupLogger object with info, ok, warn, fail, debug, and end methods
 * Logs are immediately output and also collected for summary
 * @param label Group label
 * @returns GroupLogger instance
 * @example
 * const group = GME_group('User Authentication')
 * group.info('Fetching user data')
 * group.ok('User authenticated')
 * group.fail('Connection failed') // Immediately output, not blocked
 * group.end() // Output summary with all collected logs
 * @example
 * // Chain calls
 * GME_group('Processing Data')
 *   .info('Step 1')
 *   .ok('Step 2 completed')
 *   .end()
 */
declare function GME_group(label: string): GroupLogger

/**
 * Generate a UUID
 * @returns UUID string
 */
declare function GME_uuid(): string

/**
 * Notification display type (use 'loading' for progress bar; 'warning' is an alias of 'warn')
 */
type GME_NotificationType = 'success' | 'error' | 'info' | 'warn' | 'warning' | 'loading'

/**
 * Options for loading notifications (progress bar)
 */
interface GME_NotificationLoadingOptions {
  /** Progress 0–100; omit for indeterminate bar */
  progress?: number
  /** Show indeterminate progress bar */
  indeterminate?: boolean
  /** Auto-close duration in ms; 0 = no auto-close */
  duration?: number
}

/**
 * Updates for an existing notification (e.g. loading → success)
 */
interface GME_NotificationUpdate {
  message?: string
  type?: GME_NotificationType
  progress?: number
  indeterminate?: boolean
}

/**
 * Show a notification.
 * @param message Message text
 * @param type Notification type; use 'loading' for progress bar
 * @param duration Auto-close duration in ms (0 = no auto-close)
 * @param options For type 'loading': progress, indeterminate, duration
 * @returns Notification id for update/close, or undefined if container not ready
 */
declare function GME_notification(message: string, type?: GME_NotificationType, duration?: number, options?: GME_NotificationLoadingOptions): string | undefined

/**
 * Update an existing notification (e.g. loading → success).
 * @param id Notification id from GME_notification
 * @param updates Message, type, progress, or indeterminate
 */
declare function GME_notification_update(id: string, updates: GME_NotificationUpdate): void

/**
 * Close a notification by id.
 * @param id Notification id from GME_notification
 */
declare function GME_notification_close(id: string): void

/**
 * Editor profile for {@link GME_ensureEditorLib} / editor-lib module.
 */
type EditorProfile = 'plain' | 'json' | 'javascript' | 'html' | 'css' | 'markdown'

interface EditorLibCreateOptions {
  parent: HTMLElement
  profile?: EditorProfile
  readOnly?: boolean
  value?: string
  onChange?: (value: string) => void
  onContextMenu?: (coords: { clientX: number; clientY: number }) => void
  isolated?: boolean
}

interface EditorHandle {
  getValue(): string
  setValue(value: string): void
  focus(): void
  destroy(): void
}

interface EditorLibApi {
  version: 1
  ready: true
  create(options: EditorLibCreateOptions): EditorHandle
  formatDocument(profile: EditorProfile | 'json' | 'css', code: string): { ok: true; text: string } | { ok: false; error: string }
}

/**
 * Lazily load editor-lib OTA module (CodeMirror 6). Returns null on failure without blocking scripts.
 */
declare function GME_ensureEditorLib(): Promise<EditorLibApi | null>

interface ExplorerChromeOptions {
  title?: string
  searchPlaceholder?: string
  onSearchChange?: (query: string) => void
}

interface ExplorerChromeHandle {
  root: HTMLElement
  treeHost: HTMLElement
  getSearchQuery(): string
  setSearchQuery(query: string): void
  setSearchOpen(open: boolean): void
  toggleSearch(): void
  focusSearch(): void
  destroy(): void
}

interface ExplorerLibApi {
  version: 1
  ready: true
  createChrome(parent: HTMLElement, options?: ExplorerChromeOptions): ExplorerChromeHandle
  createTabBar(parent: HTMLElement, options?: TabBarOptions): TabBarHandle
  listLoadingHtml(message?: string): string
  listNoDataHtml(options?: { search?: boolean; title?: string; hint?: string }): string
}

interface TabBarOptions {
  onTabSwitch?: (path: string) => void | Promise<void>
  onTabClose?: (path: string) => void
  isDirty?: (path: string) => boolean
  getFileName?: (path: string) => string
  renderFileIcon?: (fileName: string) => string
}

interface TabBarHandle {
  openTab(path: string, options?: { preview?: boolean }): void
  closeTab(path: string): void
  switchTab(path: string): void
  closeAllTabs(): void
  closeOtherTabs(path: string): void
  closeTabsToRight(path: string): void
  getActiveTab(): string | null
  getOpenTabs(): string[]
  isTabOpen(path: string): boolean
  refresh(): void
  destroy(): void
}

/**
 * Lazily load explorer-lib OTA module (file explorer chrome). Returns null on failure.
 */
declare function GME_ensureExplorerLib(): Promise<ExplorerLibApi | null>

/**
 * Decrypted credential returned by `GME_getSecret(key)` after passing `allowedHosts`,
 * script `vault` permission, and First-Unlock Master Passphrase authentication.
 */
interface GME_VaultSecretResult {
  /** Vault secret key identifier */
  key: string
  /** Credential kind (`login` or `secret`) */
  type: 'login' | 'secret'
  /** Optional login username when `type === 'login'` */
  username?: string
  /** Decrypted password, API key, or bearer token */
  value: string
}

/**
 * Target DOM input(s) accepted by `GME_fillSecret`:
 * a single CSS selector, an `HTMLElement`, or a `{ username, password, value }` field map.
 */
type GME_FillSecretTarget =
  | string
  | HTMLElement
  | {
      username?: string | HTMLElement
      password?: string | HTMLElement
      value?: string | HTMLElement
    }

/**
 * Options for `GME_fillSecret`.
 */
interface GME_FillSecretOptions {
  /** Field to inject when `target` is a single selector or element (defaults to `'value'`) */
  field?: 'value' | 'username'
}

/**
 * Zero-plaintext result returned by `GME_fillSecret`.
 */
interface GME_FillSecretResult {
  /** True when at least one form input was filled */
  ok: boolean
  /** Names of filled credential fields */
  filled: Array<'username' | 'password' | 'value'>
  /** Error message when `ok === false` */
  error?: string
}

/**
 * Blindly fill `<input>` / `<textarea>` form controls from the E2EE Secret Vault via the Isolated Content Script
 * without exposing raw password strings to webpage JavaScript.
 * @param target CSS selector, DOM element, or `{ username, password }` selector/element map
 * @param secretKey Vault credential key configured in `Admin -> Vault`
 * @param options Optional single-input field selector (`'value'` or `'username'`)
 * @returns Promise resolving to `{ ok, filled, error? }`
 */
declare function GME_fillSecret(target: GME_FillSecretTarget, secretKey: string, options?: GME_FillSecretOptions): Promise<GME_FillSecretResult>

/**
 * Retrieve a decrypted secret by key from the E2EE Secret Vault.
 * Throws `VAULT_KEY_NOT_FOUND` immediately when the key does not exist (use `GME_ensureSecret` instead
 * if you want missing credentials to trigger input in the Chrome Native Side Panel).
 * @param secretKey Vault credential key configured in `Admin -> Vault`
 * @returns Promise resolving to `{ key, type, username?, value }`
 */
declare function GME_getSecret(secretKey: string): Promise<GME_VaultSecretResult>

/**
 * Options for `GME_ensureSecret(secretKey, options?)`.
 */
interface GME_EnsureSecretOptions {
  /** Credential kind shown in the Chrome Native Side Panel capture card when missing (defaults to `'login'`) */
  type?: 'login' | 'secret'
  /** Human-readable display label shown in the Side Panel card (defaults to `secretKey`) */
  label?: string
  /** Optional hint explaining why the script needs this credential */
  description?: string
  /** Default multi-device E2EE cloud sync state in the Side Panel card (defaults to `true`) */
  syncEnabled?: boolean
  /** Force opening the Side Panel input card to update/overwrite an existing credential */
  forceUpdate?: boolean
  /** When `false`, ensures the credential is stored without returning plaintext `value` to script JS (e.g. before `GME_fillSecret`) */
  returnValue?: boolean
}

/**
 * Ensure a credential exists in the E2EE Secret Vault for the current website:
 * - If `secretKey` already exists (and `forceUpdate` is not set), behaves like `GME_getSecret(secretKey)`.
 * - If `secretKey` is missing (or `forceUpdate: true`), prompts the user strictly inside the **Chrome Native Side Panel**
 *   (never rendering password inputs inside webpage DOM), binds `allowedHosts` to the current tab's hostname,
 *   encrypts & saves the credential, and resolves immediately so the script can continue without a reload.
 * @param secretKey Vault credential key identifier (`[a-zA-Z0-9_.-]{1,64}`)
 * @param options Optional capture form type, label, description, sync flag, or `forceUpdate`
 * @returns Promise resolving to `{ key, type, username?, value }`
 */
declare function GME_ensureSecret(secretKey: string, options?: GME_EnsureSecretOptions): Promise<GME_VaultSecretResult>

/**
 * Browser File System Access API type definitions (ambient global declarations)
 */
interface Window {
  /**
   * Show directory picker dialog
   * @returns Promise that resolves to the selected directory handle
   */
  showDirectoryPicker(): Promise<FileSystemDirectoryHandle>
}

/**
 * Directory handle in the File System Access API
 */
interface FileSystemDirectoryHandle {
  /** Always 'directory' for directory handles */
  kind: 'directory'
  /** Directory name */
  name: string
  /**
   * Get entries in the directory
   * @returns Async iterator of [name, handle] pairs
   */
  entries(): AsyncIterableIterator<[string, FileSystemHandle]>
  /**
   * Get a file handle by name
   * @param name File name
   * @returns Promise that resolves to the file handle
   */
  getFile(name: string): Promise<FileSystemFileHandle>
  /**
   * Request permission to access the directory
   * @param options Permission options
   * @returns Promise that resolves to the permission state
   */
  requestPermission(options?: { mode?: 'read' | 'readwrite' }): Promise<PermissionState>
}

/**
 * File handle in the File System Access API
 */
interface FileSystemFileHandle {
  /** Always 'file' for file handles */
  kind: 'file'
  /** File name */
  name: string
  /**
   * Get the file object
   * @returns Promise that resolves to the File object
   */
  getFile(): Promise<File>
}

/**
 * Base interface for file system handles
 */
interface FileSystemHandle {
  /** Handle type: 'file' or 'directory' */
  kind: 'file' | 'directory'
  /** Handle name */
  name: string
}
