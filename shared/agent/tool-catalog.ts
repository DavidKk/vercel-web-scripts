/**
 * Canonical bilingual metadata catalog for built-in WebMCP & Extension control tools.
 * Feeds L0 BM25 + L2 Granite 97M INT8 hybrid retrieval (`shared/agent/capability-retrieval.ts`)
 * and L1/L2 capability tier filtering (`shared/agent/system-prompt.ts`).
 */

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
    aliases: ['打开页面', '跳转设置', '打开日志', '打开模型', '打开技能', 'go to settings', 'open page', 'navigate admin'],
  },
  { name: 'page_navigate', tier: 'L1', priority: 'P1', readOnly: false, aliases: ['刷新页面', '后退', '前进', '跳转网址', 'reload', 'back', 'forward', 'open url'] },
  { name: 'page_screenshot', tier: 'L1', priority: 'P1', readOnly: true, aliases: ['截图', '截屏', '抓图', 'screenshot', 'capture tab'] },
  { name: 'tabs_manage', tier: 'L1', priority: 'P1', readOnly: false, aliases: ['标签页', '切换标签', '新建标签', '关闭标签', 'list tabs', 'switch tab', 'close tab'] },
  { name: 'page_vision_analyze', tier: 'L2', priority: 'P1', readOnly: true, aliases: ['截图识别', '视觉识别', '看图', 'canvas识别', 'vision analyze', 'ocr'] },

  // Existing extension management tools
  { name: 'ext_scripts_list', tier: 'L1', priority: 'P0', readOnly: true, aliases: ['脚本列表', '查看脚本', 'list scripts'] },
  { name: 'ext_scripts_get', tier: 'L2', priority: 'P0', readOnly: true, aliases: ['读取脚本', '脚本源码', 'read script'] },
  { name: 'ext_scripts_toggle', tier: 'L1', priority: 'P0', readOnly: false, aliases: ['启用脚本', '禁用脚本', '开关脚本', 'toggle script'] },
  { name: 'ext_scripts_upsert', tier: 'L2', priority: 'P0', readOnly: false, aliases: ['创建脚本', '修改脚本', '写脚本', 'update script'] },
  { name: 'ext_config_update', tier: 'L1', priority: 'P0', readOnly: false, aliases: ['修改配置', '插件设置', 'update config'] },
  { name: 'ext_open_admin', tier: 'L1', priority: 'P0', readOnly: false, aliases: ['打开后台', '管理页面', 'open admin'] },
  { name: 'ext_skills_list', tier: 'L1', priority: 'P0', readOnly: true, aliases: ['技能列表', 'list skills'] },
  { name: 'ext_skills_get', tier: 'L2', priority: 'P0', readOnly: true, aliases: ['读取技能', 'read skill'] },
  { name: 'ext_skills_toggle', tier: 'L1', priority: 'P0', readOnly: false, aliases: ['启用技能', '禁用技能', 'toggle skill'] },
  { name: 'ext_skills_upsert', tier: 'L2', priority: 'P0', readOnly: false, aliases: ['创建技能', '更新技能', 'write skill'] },
  { name: 'ext_probe_diagnose', tier: 'L2', priority: 'P1', readOnly: true, aliases: ['诊断嗅探', '为什么没触发', 'probe diagnose'] },
  { name: 'ext_wake_reset', tier: 'L1', priority: 'P1', readOnly: false, aliases: ['重置冷却', 'wake reset', 'reset cooldown'] },
  { name: 'page_execute_script', tier: 'L2', priority: 'P0', readOnly: false, aliases: ['执行脚本', '运行js', 'execute javascript'] },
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
  return undefined
}
