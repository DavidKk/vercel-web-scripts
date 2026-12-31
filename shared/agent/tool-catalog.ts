/**
 * Canonical bilingual metadata catalog for built-in WebMCP & Extension control tools.
 * Feeds L0 BM25 + L2 Granite 97M INT8 hybrid retrieval (`shared/agent/capability-retrieval.ts`)
 * and L1/L2 capability tier filtering (`shared/agent/system-prompt.ts`).
 */

declare const __EXTENSION_IS_STORE_BUILD__: boolean | undefined
const IS_STORE_BUILD = typeof __EXTENSION_IS_STORE_BUILD__ === 'boolean' && __EXTENSION_IS_STORE_BUILD__ === true

export type ToolCapabilityTier = 'L1' | 'L2'
export type ToolPriority = 'P0' | 'P1' | 'P2'

export interface ToolCatalogEntry {
  /** Local or full tool name (matches `function.name` or canonical `vws.page.<localName>`). */
  name: string
  tier: ToolCapabilityTier
  priority: ToolPriority
  readOnly: boolean
  /** Bilingual search aliases so Chinese & English user prompts hit accurately in BM25 + Embedding. */
  aliases: string[]
}

export const BUILTIN_TOOL_CATALOG: readonly ToolCatalogEntry[] = [
  // Existing page tools
  { name: 'snapshot', tier: 'L1', priority: 'P0', readOnly: true, aliases: ['快照', '页面结构', 'dom map', 'interactive elements', '按钮列表', '元素索引'] },
  { name: 'outline', tier: 'L1', priority: 'P0', readOnly: true, aliases: ['大纲', '标题', 'h1', 'h2', 'headings', 'section titles'] },
  { name: 'page_meta', tier: 'L1', priority: 'P0', readOnly: true, aliases: ['页面信息', '网页标题', '当前网址', 'url', 'title'] },
  { name: 'click', tier: 'L1', priority: 'P0', readOnly: false, aliases: ['点击', '按钮', 'tap', 'press button'] },
  { name: 'fill', tier: 'L1', priority: 'P0', readOnly: false, aliases: ['输入', '填写', '表单', 'type text', 'search box'] },
  { name: 'scroll', tier: 'L1', priority: 'P0', readOnly: false, aliases: ['滚动', '翻页', '上滑', '下滑', 'scroll down', 'scroll up'] },

  // P0–P2 page DOM, popup & workflow tools
  { name: 'dom_find', tier: 'L1', priority: 'P0', readOnly: true, aliases: ['查找节点', '找元素', '查按钮', 'find element', 'query selector', 'locate node'] },
  { name: 'dom_get_text', tier: 'L1', priority: 'P0', readOnly: true, aliases: ['读取文本', '获取内容', '查看属性', 'get text', 'read attribute', 'inner text'] },
  { name: 'popup_detect', tier: 'L1', priority: 'P0', readOnly: true, aliases: ['检测弹窗', '发现弹框', '遮罩', 'cookie banner', 'modal', 'dialog', 'overlay'] },
  { name: 'popup_dismiss', tier: 'L1', priority: 'P0', readOnly: false, aliases: ['关闭弹窗', '关掉弹框', '关广告', '关公告', 'close popup', 'dismiss modal', 'close dialog'] },
  { name: 'dom_wait_for', tier: 'L1', priority: 'P0', readOnly: true, aliases: ['等待元素', '等加载', 'wait for', 'appear', 'disappear'] },
  { name: 'dom_highlight', tier: 'L1', priority: 'P1', readOnly: true, aliases: ['高亮元素', '标记节点', '框选', 'highlight node', 'flash element'] },
  { name: 'form_select', tier: 'L1', priority: 'P1', readOnly: false, aliases: ['下拉选择', '选择选项', 'select option', 'dropdown', 'combobox'] },
  { name: 'keyboard_press', tier: 'L1', priority: 'P1', readOnly: false, aliases: ['按键', '回车', 'esc', 'escape', 'enter', 'tab', 'press key'] },
  { name: 'dom_extract_table', tier: 'L1', priority: 'P1', readOnly: true, aliases: ['提取表格', '抓取列表', 'extract table', 'scrape rows', 'structured data'] },
  { name: 'dom_hover', tier: 'L1', priority: 'P1', readOnly: false, aliases: ['悬停', '鼠标移上去', 'hover menu', 'mouseover'] },
  { name: 'media_control', tier: 'L1', priority: 'P1', readOnly: false, aliases: ['视频控制', '播放', '暂停', '静音', '进度', 'video', 'audio', 'play', 'pause', 'mute'] },
  { name: 'clipboard_copy', tier: 'L1', priority: 'P2', readOnly: false, aliases: ['复制', '剪贴板', 'copy text', 'clipboard'] },
  { name: 'page_storage_read', tier: 'L2', priority: 'P2', readOnly: true, aliases: ['读取缓存', '本地存储', 'localStorage', 'sessionStorage', 'site preferences'] },
  { name: 'dom_batch_actions', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['批量操作', '连续动作', '工作流', 'batch actions', 'multi step'] },
  { name: 'iframe_probe', tier: 'L2', priority: 'P2', readOnly: true, aliases: ['检测iframe', '内嵌框架', '跨域检测', 'probe iframe', 'cross origin'] },
  { name: 'console_error_watch', tier: 'L2', priority: 'P2', readOnly: true, aliases: ['报错监控', '控制台错误', '页面报错', 'console errors', 'runtime error'] },
  { name: 'dom_mutation_watch', tier: 'L2', priority: 'P2', readOnly: true, aliases: ['监听变化', '监听弹窗', 'dom变化', 'mutation observer', 'watch changes'] },

  // App, browser, navigation, screenshot & vision tools
  { name: 'app_set_theme', tier: 'L1', priority: 'P0', readOnly: false, aliases: ['切换主题', '深色模式', '浅色模式', '暗色模式', 'dark mode', 'light mode', 'theme'] },
  {
    name: 'app_navigate',
    tier: 'L1',
    priority: 'P0',
    readOnly: false,
    aliases: [
      '打开页面',
      '切换页面',
      '跳转页面',
      '跳转设置',
      '打开脚本',
      '脚本页面',
      '能力页面',
      '打开日志',
      '日志页面',
      '打开模型',
      '模型页面',
      '添加模型',
      '打开规则',
      '规则页面',
      '打开技能',
      '技能页面',
      '打开服务',
      '新增服务',
      '添加服务',
      'go to settings',
      'open page',
      'navigate admin',
    ],
  },
  { name: 'page_navigate', tier: 'L1', priority: 'P1', readOnly: false, aliases: ['刷新页面', '后退', '前进', '跳转网址', 'reload', 'back', 'forward', 'open url'] },
  { name: 'page_screenshot', tier: 'L1', priority: 'P1', readOnly: true, aliases: ['截图', '截屏', '抓图', 'screenshot', 'capture tab'] },
  { name: 'tabs_manage', tier: 'L1', priority: 'P1', readOnly: false, aliases: ['标签页', '切换标签', '新建标签', '关闭标签', 'list tabs', 'switch tab', 'close tab'] },
  { name: 'page_vision_analyze', tier: 'L2', priority: 'P1', readOnly: true, aliases: ['截图识别', '视觉识别', '看图', 'canvas识别', 'vision analyze', 'ocr'] },

  // Existing extension management tools
  { name: 'ext_scripts_list', tier: 'L1', priority: 'P0', readOnly: true, aliases: ['脚本列表', '查看脚本', 'list scripts'] },
  { name: 'ext_scripts_get', tier: 'L2', priority: 'P0', readOnly: true, aliases: ['读取脚本', '脚本源码', 'read script'] },
  { name: 'ext_scripts_toggle', tier: 'L1', priority: 'P0', readOnly: false, aliases: ['启用脚本', '禁用脚本', '开关脚本', 'toggle script'] },
  {
    name: 'ext_scripts_upsert',
    tier: 'L2',
    priority: 'P0',
    readOnly: false,
    aliases: ['创建脚本', '修改脚本', '写脚本', '生成脚本', '编写脚本', '探针脚本', '专属脚本', '自动脚本', 'update script', 'create script', 'generate script', 'userscript'],
  },
  { name: 'ext_rules_list', tier: 'L1', priority: 'P0', readOnly: true, aliases: ['规则列表', '查看规则', '匹配规则', 'url规则', 'list rules', 'url rules'] },
  {
    name: 'ext_rules_upsert',
    tier: 'L2',
    priority: 'P0',
    readOnly: false,
    aliases: ['绑定规则', '添加规则', '创建规则', '配置规则', 'url匹配', 'add rule', 'bind rule', 'upsert rule'],
  },
  { name: 'ext_rules_delete', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['删除规则', '移除规则', '解绑规则', 'delete rule', 'remove rule'] },
  { name: 'ext_config_update', tier: 'L1', priority: 'P0', readOnly: false, aliases: ['修改配置', '插件设置', 'update config'] },
  { name: 'ext_open_admin', tier: 'L1', priority: 'P0', readOnly: false, aliases: ['打开后台', '管理页面', 'open admin'] },
  {
    name: 'ext_vault_list',
    tier: 'L1',
    priority: 'P0',
    readOnly: true,
    aliases: ['凭据列表', '密码保险箱', '密钥列表', '账号密码', 'vault', 'secrets', 'credentials', 'login password'],
  },
  { name: 'ext_skills_list', tier: 'L1', priority: 'P0', readOnly: true, aliases: ['技能列表', 'list skills'] },
  { name: 'ext_skills_get', tier: 'L2', priority: 'P0', readOnly: true, aliases: ['读取技能', 'read skill'] },
  { name: 'ext_skills_toggle', tier: 'L1', priority: 'P0', readOnly: false, aliases: ['启用技能', '禁用技能', 'toggle skill'] },
  {
    name: 'ext_skills_upsert',
    tier: 'L2',
    priority: 'P0',
    readOnly: false,
    aliases: ['创建技能', '更新技能', '生成技能', '配套 skill', 'write skill', 'create skill', 'generate skill'],
  },
  { name: 'ext_probe_diagnose', tier: 'L2', priority: 'P1', readOnly: true, aliases: ['诊断嗅探', '为什么没触发', 'probe diagnose'] },
  { name: 'ext_wake_reset', tier: 'L1', priority: 'P1', readOnly: false, aliases: ['重置冷却', 'wake reset', 'reset cooldown'] },
  ...(IS_STORE_BUILD
    ? []
    : [{ name: 'page_execute_script', tier: 'L2' as const, priority: 'P0' as const, readOnly: false, aliases: ['执行脚本', '运行js', 'execute javascript'] }]),

  // Server global shell WebMCP tools (`components/webmcp/GlobalShellWebMcpHost.tsx`)
  {
    name: 'mm_nav_get_state',
    tier: 'L1',
    priority: 'P0',
    readOnly: true,
    aliases: ['我在哪个页面', '当前页面', '功能区', '页面状态', '导航状态', 'current page', 'where am i', 'page state'],
  },
  {
    name: 'mm_nav_goto',
    tier: 'L1',
    priority: 'P0',
    readOnly: false,
    aliases: ['跳转页面', '切换页面', '打开编辑器', '去编辑器', '打开规则', '打开设置', '打开日志', 'navigate', 'go to editor', 'switch page'],
  },
  {
    name: 'mm_ui_set_theme',
    tier: 'L1',
    priority: 'P0',
    readOnly: false,
    aliases: ['切换主题', '深色模式', '暗色模式', '浅色模式', '黑夜模式', '跟随系统', 'dark mode', 'light mode', 'set theme'],
  },
  {
    name: 'mm_ui_set_locale',
    tier: 'L1',
    priority: 'P1',
    readOnly: false,
    aliases: ['切换语言', '语言设置', '中文', '英文', 'set language', 'locale'],
  },
  {
    name: 'mm_agent_drawer',
    tier: 'L1',
    priority: 'P1',
    readOnly: false,
    aliases: ['打开抽屉', '关闭抽屉', '收起侧栏', 'kiki drawer', 'toggle drawer'],
  },
  {
    name: 'mm_page_tools_list',
    tier: 'L1',
    priority: 'P1',
    readOnly: true,
    aliases: ['页面工具', '有哪些功能', '可用工具', 'list page tools', 'capabilities'],
  },

  // Extension Admin Capabilities WebMCP tools (`extension/src/ui/admin/admin-webmcp-host.ts`)
  {
    name: 'mm_capabilities_list',
    tier: 'L1',
    priority: 'P0',
    readOnly: true,
    aliases: ['有哪些能力', '能力列表', '脚本列表', '看看能力', '已安装能力', '未安装能力', 'list capabilities', 'capabilities list'],
  },
  {
    name: 'mm_capabilities_get_source',
    tier: 'L1',
    priority: 'P0',
    readOnly: true,
    aliases: ['查看能力源码', '查看脚本代码', '查看skill内容', '看看代码', 'inspect capability source', 'view script code'],
  },
  {
    name: 'mm_capabilities_open_editor',
    tier: 'L1',
    priority: 'P0',
    readOnly: false,
    aliases: ['打开能力编辑器', '打开源码预览', '打开脚本', '点开看看', 'open capability editor', 'open source viewer'],
  },
  {
    name: 'mm_capabilities_open_create',
    tier: 'L1',
    priority: 'P0',
    readOnly: false,
    aliases: ['新建本地脚本', '新建本地skill', '添加本地脚本', '打开新建编辑器', 'new local script', 'new local skill'],
  },
  {
    name: 'mm_capabilities_fork_to_local',
    tier: 'L2',
    priority: 'P0',
    readOnly: false,
    aliases: ['复制到本机编辑', '克隆到本地', '转存到本机', 'fork到本地', 'fork to local', 'copy demo script to local'],
  },
  {
    name: 'mm_capabilities_set_filter',
    tier: 'L1',
    priority: 'P1',
    readOnly: false,
    aliases: ['搜索能力', '筛选能力', '只看已安装', '只看未安装', 'filter capabilities', 'search capabilities'],
  },

  // Server rules WebMCP tools (`app/settings/rules/_webmcp/rulesWebMcpTools.ts`)
  {
    name: 'mm_rules_list',
    tier: 'L1',
    priority: 'P0',
    readOnly: true,
    aliases: ['几条规则', '规则数量', '规则列表', '查看规则', '列出规则', 'list rules', 'how many rules'],
  },
  {
    name: 'mm_rules_refresh',
    tier: 'L1',
    priority: 'P1',
    readOnly: false,
    aliases: ['刷新规则', 'reload rules'],
  },
  {
    name: 'mm_rules_open_create',
    tier: 'L1',
    priority: 'P0',
    readOnly: false,
    aliases: ['点开新增规则', '打开新增规则', '新增规则', '添加规则', '新建规则', 'open create rule', 'new rule form'],
  },
  {
    name: 'mm_rules_open_edit',
    tier: 'L1',
    priority: 'P1',
    readOnly: false,
    aliases: ['编辑规则', '修改规则', 'open edit rule'],
  },
  { name: 'mm_rules_create', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['直接创建规则', 'create rule'] },
  { name: 'mm_rules_update', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['更新规则', 'update rule'] },
  { name: 'mm_rules_delete', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['删除规则', 'delete rule'] },
  { name: 'mm_rule_editor_get_state', tier: 'L1', priority: 'P1', readOnly: true, aliases: ['规则表单状态', 'get rule form'] },
  { name: 'mm_rule_editor_set_fields', tier: 'L1', priority: 'P0', readOnly: false, aliases: ['填写规则', '模式填', '填匹配模式', 'set rule fields', 'fill wildcard'] },
  { name: 'mm_rule_editor_submit', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['提交规则', '保存规则', 'submit rule'] },
  { name: 'mm_rule_editor_delete', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['删除当前规则'] },
  { name: 'mm_rule_editor_back', tier: 'L1', priority: 'P1', readOnly: false, aliases: ['返回规则列表', '取消规则编辑', '关闭表单', 'back to rules'] },

  // Server editor WebMCP tools (`app/editor/webmcp/tools/`)
  {
    name: 'editor_get_session',
    tier: 'L1',
    priority: 'P0',
    readOnly: true,
    aliases: ['编辑器状态', '当前编辑器', '功能区', '工作区状态', 'editor session', 'editor overview'],
  },
  {
    name: 'editor_list_open_tabs',
    tier: 'L1',
    priority: 'P0',
    readOnly: true,
    aliases: ['打开了哪些文件', '打开的标签', '标签列表', 'open tabs', 'opened files'],
  },
  {
    name: 'editor_get_active_buffer',
    tier: 'L1',
    priority: 'P0',
    readOnly: true,
    aliases: ['打开了什么内容', '当前打开的文件', '当前文件内容', '看看编辑器', 'active file', 'active buffer', 'current script'],
  },
  {
    name: 'editor_get_diagnostics',
    tier: 'L1',
    priority: 'P0',
    readOnly: true,
    aliases: ['代码报错', '语法错误', '类型错误', '检查错误', '红线', '代码问题', 'diagnostics', 'ts errors', 'typecheck'],
  },
  { name: 'editor_get_layout', tier: 'L1', priority: 'P1', readOnly: true, aliases: ['功能区', '页面布局', '面板状态', 'editor layout'] },
  { name: 'editor_list_dirty_files', tier: 'L1', priority: 'P1', readOnly: true, aliases: ['未保存文件', 'dirty files'] },
  { name: 'editor_open_tab', tier: 'L1', priority: 'P1', readOnly: false, aliases: ['打开文件', 'open file', 'open tab'] },
  { name: 'editor_switch_tab', tier: 'L1', priority: 'P1', readOnly: false, aliases: ['切换文件', '切换标签', 'switch tab'] },
  { name: 'editor_close_tab', tier: 'L1', priority: 'P1', readOnly: false, aliases: ['关闭文件', '关闭标签', 'close tab'] },
  { name: 'editor_toggle_ai_panel', tier: 'L1', priority: 'P1', readOnly: false, aliases: ['打开ai面板', '关闭ai面板', 'toggle ai panel'] },
  { name: 'editor_toggle_rules_panel', tier: 'L1', priority: 'P1', readOnly: false, aliases: ['打开规则面板', '关闭规则面板', 'toggle rules panel'] },
  {
    name: 'editor_get_rules_for_script',
    tier: 'L1',
    priority: 'P1',
    readOnly: true,
    aliases: ['脚本规则', '当前脚本有哪些规则', '查看规则', '获取规则', 'rules for script', 'list script rules', 'get rules'],
  },
  // Heavy / destructive / AI-panel-gated editor tools -> L2 only
  { name: 'editor_get_file_buffer', tier: 'L2', priority: 'P1', readOnly: true, aliases: ['读取指定文件'] },
  { name: 'editor_apply_buffer', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['覆盖文件内容'] },
  { name: 'editor_apply_patch', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['应用补丁'] },
  { name: 'editor_discard_changes', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['放弃修改'] },
  { name: 'editor_create_file', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['新建脚本文件'] },
  { name: 'editor_rename_file', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['重命名文件'] },
  { name: 'editor_delete_file', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['删除文件'] },
  { name: 'editor_save_local', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['本地保存'] },
  { name: 'editor_compile_active', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['编译脚本'] },
  { name: 'editor_publish_debug', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['发布调试版'] },
  { name: 'editor_publish_stable', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['发布正式版'] },
  { name: 'editor_ai_rewrite', tier: 'L2', priority: 'P2', readOnly: false, aliases: ['ai改写'] },
  { name: 'editor_ai_get_pending_diff', tier: 'L2', priority: 'P2', readOnly: true, aliases: ['查看ai差异'] },
  { name: 'editor_ai_apply_diff', tier: 'L2', priority: 'P2', readOnly: false, aliases: ['应用ai差异'] },
  { name: 'editor_ai_reject_diff', tier: 'L2', priority: 'P2', readOnly: false, aliases: ['拒绝ai差异'] },
  { name: 'editor_add_rule', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['编辑器添加规则'] },
  { name: 'editor_update_rule', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['编辑器更新规则'] },
  { name: 'editor_delete_rule', tier: 'L2', priority: 'P1', readOnly: false, aliases: ['编辑器删除规则'] },
] as const

const CATALOG_BY_NAME = new Map<string, ToolCatalogEntry>(BUILTIN_TOOL_CATALOG.map((entry) => [entry.name, entry]))

/**
 * Look up catalog metadata for a tool by exact name or `vws.page.<localName>` suffix.
 */
export function lookupToolCatalogEntry(toolName: string): ToolCatalogEntry | undefined {
  const direct = CATALOG_BY_NAME.get(toolName)
  if (direct) return direct
  const pagePrefix = 'vws.page.'
  if (toolName.startsWith(pagePrefix)) {
    return CATALOG_BY_NAME.get(toolName.slice(pagePrefix.length))
  }
  const normalizedPrefix = 'vws_page_'
  if (toolName.startsWith(normalizedPrefix)) {
    return CATALOG_BY_NAME.get(toolName.slice(normalizedPrefix.length))
  }
  const escapedPrefix = 'vws__page__'
  if (toolName.startsWith(escapedPrefix)) {
    return CATALOG_BY_NAME.get(toolName.slice(escapedPrefix.length))
  }
  return undefined
}
