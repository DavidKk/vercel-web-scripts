import { buildExtensionScriptEnabledGuard } from '../extension-script-enabled-guard'
import { formatScriptExecutingFailureLog, formatScriptExecutingLog } from '../script-trigger-log'

const USERSCRIPT_OPEN_TAG = '// ==UserScript=='
const USERSCRIPT_CLOSE_TAG = '// ==/UserScript=='

/**
 * Parsed metadata extracted from a `// ==UserScript==` block.
 */
export interface ParsedUserscriptMeta {
  /** Display title from `@name` */
  name?: string
  /** Summary from `@description` */
  description?: string
  /** Semver version from `@version` */
  version?: string
  /** Author from `@author` */
  author?: string
  /** Icon URL or data URI from `@icon` */
  icon?: string
  /** Execution timing (`document-start`, `document-body`, `document-end`, `document-idle`) */
  runAt: 'document-start' | 'document-body' | 'document-end' | 'document-idle'
  /** Combined `@match` and `@include` wildcard patterns */
  matches: string[]
}

/**
 * Source entry passed into {@link compileLocalUserscriptsBundle}.
 */
export interface LocalUserscriptCompileInput {
  /** Raw `.ts` or `.js` userscript source */
  content: string
  /** Last modified timestamp in epoch milliseconds */
  updatedAt?: number
}

/**
 * Output produced by {@link compileLocalUserscriptsBundle}.
 */
export interface CompiledLocalUserscriptsBundle {
  /** Wrapped executable JavaScript bundle ready for `preset-core` */
  bundleCode: string
  /** Deterministic content hash of `bundleCode` */
  bundleHash: string
}

/**
 * Compute a fast deterministic 64-bit FNV-1a hex digest for local bundle ETag comparison.
 * @param input Input UTF-16 string
 * @returns 16-character lowercase hex hash
 */
export function computeDeterministicLocalHash(input: string): string {
  let h1 = 0x811c9dc5
  let h2 = 0xcbf29ce4
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i)
    h1 ^= c
    h1 = Math.imul(h1, 0x01000193)
    h2 ^= c ^ (i & 0xff)
    h2 = Math.imul(h2, 0x01000197)
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`
}

/**
 * Parse `// ==UserScript== ... // ==/UserScript==` metadata fields from raw script source.
 * @param content Raw userscript source text
 * @returns Normalized userscript metadata
 */
export function extractUserscriptMeta(content: string): ParsedUserscriptMeta {
  const openIdx = content.indexOf(USERSCRIPT_OPEN_TAG)
  const closeIdx = content.indexOf(USERSCRIPT_CLOSE_TAG)
  if (openIdx === -1 || closeIdx === -1 || closeIdx < openIdx) {
    return { runAt: 'document-idle', matches: [] }
  }

  const block = content.slice(openIdx + USERSCRIPT_OPEN_TAG.length, closeIdx)
  const matches: string[] = []
  let name: string | undefined
  let description: string | undefined
  let version: string | undefined
  let author: string | undefined
  let icon: string | undefined
  let runAt: ParsedUserscriptMeta['runAt'] = 'document-idle'

  for (const rawLine of block.split(/\r?\n/)) {
    const trimmed = rawLine.trim().replace(/^\/\/\s*/, '')
    if (!trimmed.startsWith('@')) {
      continue
    }
    const spaceMatch = /^@([^\s]+)\s+(.*)$/.exec(trimmed)
    if (!spaceMatch) {
      continue
    }
    const key = spaceMatch[1]?.trim() ?? ''
    const val = spaceMatch[2]?.trim() ?? ''
    if (!val) {
      continue
    }

    if (key === 'name' && !name) {
      name = val
    } else if (key === 'description' && !description) {
      description = val
    } else if (key === 'version' && !version) {
      version = val
    } else if (key === 'author' && !author) {
      author = val
    } else if (key === 'icon' && !icon) {
      icon = val
    } else if (key === 'run-at') {
      if (val === 'document-start' || val === 'document-body' || val === 'document-end' || val === 'document-idle') {
        runAt = val
      }
    } else if (key === 'match' || key === 'include') {
      matches.push(val)
    }
  }

  return {
    ...(name ? { name } : {}),
    ...(description ? { description } : {}),
    ...(version ? { version } : {}),
    ...(author ? { author } : {}),
    ...(icon ? { icon } : {}),
    runAt,
    matches,
  }
}

/**
 * Remove `// ==UserScript== ... // ==/UserScript==` metadata blocks from raw script source.
 * @param content Raw userscript source text
 * @returns Script body without metadata block
 */
export function clearUserscriptMeta(content: string): string {
  let out = content
  while (true) {
    const openIdx = out.indexOf(USERSCRIPT_OPEN_TAG)
    const closeIdx = out.indexOf(USERSCRIPT_CLOSE_TAG)
    if (openIdx === -1 || closeIdx === -1 || closeIdx < openIdx) {
      break
    }
    out = `${out.slice(0, openIdx)}${out.slice(closeIdx + USERSCRIPT_CLOSE_TAG.length)}`
  }
  return out.trim()
}

type TokenKind = 'ws' | 'comment' | 'string' | 'template' | 'regex' | 'ident' | 'number' | 'punct'

interface Token {
  kind: TokenKind
  text: string
  hasNewline?: boolean
}

const REGEX_PRECEDING_KEYWORDS = new Set(['return', 'throw', 'case', 'typeof', 'void', 'delete', 'in', 'instanceof', 'await', 'yield', 'new', 'else', 'do'])

const REGEX_PRECEDING_PUNCT = new Set([
  '(',
  '[',
  '{',
  ',',
  ';',
  ':',
  '!',
  '&',
  '|',
  '?',
  '+',
  '-',
  '*',
  '%',
  '^',
  '~',
  '=',
  '==',
  '===',
  '!=',
  '!==',
  '<',
  '<=',
  '>',
  '>=',
  '&&',
  '||',
  '??',
  '=>',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '...',
])

const MULTI_CHAR_PUNCT = [
  '>>>=',
  '===',
  '!==',
  '>>>',
  '<<=',
  '>>=',
  '**=',
  '&&=',
  '||=',
  '??=',
  '...',
  '=>',
  '==',
  '!=',
  '<=',
  '>=',
  '&&',
  '||',
  '??',
  '?.',
  '++',
  '--',
  '<<',
  '>>',
  '**',
  '+=',
  '-=',
  '*=',
  '/=',
  '%=',
  '&=',
  '|=',
  '^=',
]

function canStartRegex(prevSig: Token | null): boolean {
  if (!prevSig) {
    return true
  }
  if (prevSig.kind === 'ident') {
    return REGEX_PRECEDING_KEYWORDS.has(prevSig.text)
  }
  if (prevSig.kind === 'punct') {
    return REGEX_PRECEDING_PUNCT.has(prevSig.text)
  }
  return false
}

function readTemplateLiteral(src: string, start: number): { text: string; end: number } {
  let i = start + 1
  let out = '`'
  while (i < src.length) {
    const ch = src[i]!
    if (ch === '\\') {
      out += src.slice(i, i + 2)
      i += 2
      continue
    }
    if (ch === '`') {
      out += '`'
      i += 1
      break
    }
    if (ch === '$' && src[i + 1] === '{') {
      out += '${'
      i += 2
      const exprStart = i
      let depth = 1
      while (i < src.length && depth > 0) {
        const c = src[i]!
        if (c === '\\') {
          i += 2
          continue
        }
        if (c === "'" || c === '"') {
          const quote = c
          i += 1
          while (i < src.length) {
            if (src[i] === '\\') {
              i += 2
            } else if (src[i] === quote) {
              i += 1
              break
            } else {
              i += 1
            }
          }
          continue
        }
        if (c === '`') {
          const nested = readTemplateLiteral(src, i)
          i = nested.end
          continue
        }
        if (c === '/' && src[i + 1] === '/') {
          i += 2
          while (i < src.length && src[i] !== '\n') i += 1
          continue
        }
        if (c === '/' && src[i + 1] === '*') {
          i += 2
          while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) i += 1
          i += 2
          continue
        }
        if (c === '{') {
          depth += 1
        } else if (c === '}') {
          depth -= 1
          if (depth === 0) {
            break
          }
        }
        i += 1
      }
      const rawExpr = src.slice(exprStart, i)
      out += stripTypeScriptTypes(rawExpr)
      if (src[i] === '}') {
        out += '}'
        i += 1
      }
      continue
    }
    out += ch
    i += 1
  }
  return { text: out, end: i }
}

function tokenizeTs(src: string): Token[] {
  const tokens: Token[] = []
  let prevSig: Token | null = null
  let i = 0

  while (i < src.length) {
    const ch = src[i]!

    // Whitespace
    if (/\s/.test(ch)) {
      const start = i
      let hasNewline = false
      while (i < src.length && /\s/.test(src[i]!)) {
        if (src[i] === '\n' || src[i] === '\r') {
          hasNewline = true
        }
        i += 1
      }
      tokens.push({ kind: 'ws', text: src.slice(start, i), hasNewline })
      continue
    }

    // Line comment
    if (ch === '/' && src[i + 1] === '/') {
      const start = i
      i += 2
      while (i < src.length && src[i] !== '\n') {
        i += 1
      }
      tokens.push({ kind: 'comment', text: src.slice(start, i) })
      continue
    }

    // Block comment
    if (ch === '/' && src[i + 1] === '*') {
      const start = i
      i += 2
      let hasNewline = false
      while (i < src.length && !(src[i] === '*' && src[i + 1] === '/')) {
        if (src[i] === '\n' || src[i] === '\r') {
          hasNewline = true
        }
        i += 1
      }
      i = Math.min(src.length, i + 2)
      tokens.push({ kind: 'comment', text: src.slice(start, i), hasNewline })
      continue
    }

    // String literal
    if (ch === "'" || ch === '"') {
      const quote = ch
      const start = i
      i += 1
      while (i < src.length) {
        if (src[i] === '\\') {
          i += 2
        } else if (src[i] === quote) {
          i += 1
          break
        } else {
          i += 1
        }
      }
      const tok: Token = { kind: 'string', text: src.slice(start, i) }
      tokens.push(tok)
      prevSig = tok
      continue
    }

    // Template literal
    if (ch === '`') {
      const tpl = readTemplateLiteral(src, i)
      const tok: Token = { kind: 'template', text: tpl.text, hasNewline: tpl.text.includes('\n') }
      tokens.push(tok)
      prevSig = tok
      i = tpl.end
      continue
    }

    // Regex literal
    if (ch === '/' && src[i + 1] !== '/' && src[i + 1] !== '*' && src[i + 1] !== '=' && canStartRegex(prevSig)) {
      const start = i
      i += 1
      let inCharClass = false
      let valid = false
      while (i < src.length) {
        const c = src[i]!
        if (c === '\n' || c === '\r') {
          break
        }
        if (c === '\\') {
          i += 2
          continue
        }
        if (c === '[') {
          inCharClass = true
        } else if (c === ']') {
          inCharClass = false
        } else if (c === '/' && !inCharClass) {
          i += 1
          while (i < src.length && /[a-z]/i.test(src[i]!)) {
            i += 1
          }
          valid = true
          break
        }
        i += 1
      }
      if (valid) {
        const tok: Token = { kind: 'regex', text: src.slice(start, i) }
        tokens.push(tok)
        prevSig = tok
        continue
      }
      i = start
    }

    // Identifier
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i
      i += 1
      while (i < src.length && /[A-Za-z0-9_$]/.test(src[i]!)) {
        i += 1
      }
      const tok: Token = { kind: 'ident', text: src.slice(start, i) }
      tokens.push(tok)
      prevSig = tok
      continue
    }

    // Number
    if (/[0-9]/.test(ch)) {
      const start = i
      i += 1
      while (i < src.length && /[0-9a-fA-FxXoObBeE._+-]/.test(src[i]!)) {
        if ((src[i] === '+' || src[i] === '-') && src[i - 1] !== 'e' && src[i - 1] !== 'E') {
          break
        }
        i += 1
      }
      if (src[i] === 'n') {
        i += 1
      }
      const tok: Token = { kind: 'number', text: src.slice(start, i) }
      tokens.push(tok)
      prevSig = tok
      continue
    }

    // Punctuation
    let matchedPunct = ''
    for (const candidate of MULTI_CHAR_PUNCT) {
      if (src.startsWith(candidate, i)) {
        matchedPunct = candidate
        break
      }
    }
    if (!matchedPunct) {
      matchedPunct = ch
    }
    const tok: Token = { kind: 'punct', text: matchedPunct }
    tokens.push(tok)
    prevSig = tok
    i += matchedPunct.length
  }

  return tokens
}

function nextSigIndex(tokens: readonly Token[], from: number): number {
  let idx = from
  while (idx < tokens.length && (tokens[idx]!.kind === 'ws' || tokens[idx]!.kind === 'comment')) {
    idx += 1
  }
  return idx
}

function hasNewlineBetween(tokens: readonly Token[], fromExclusive: number, toExclusive: number): boolean {
  for (let i = fromExclusive + 1; i < toExclusive && i < tokens.length; i += 1) {
    if (tokens[i]!.hasNewline) {
      return true
    }
  }
  return false
}

function skipBalancedGroup(tokens: readonly Token[], openIdx: number, openChar: string, closeChar: string): number {
  let depth = 0
  for (let i = openIdx; i < tokens.length; i += 1) {
    const t = tokens[i]!
    if (t.kind !== 'punct') continue
    if (t.text === openChar) {
      depth += 1
    } else if (t.text === closeChar) {
      depth -= 1
      if (depth === 0) {
        return i + 1
      }
    } else if (closeChar === '>' && (t.text === '>>' || t.text === '>>>')) {
      const count = t.text.length
      if (depth <= count) {
        return i + 1
      }
      depth -= count
    }
  }
  return tokens.length
}

const VALID_TYPE_ANGLE_PUNCT = new Set(['<', '>', '>>', '>>>', ',', '|', '&', '(', ')', '[', ']', '{', '}', ':', '?', '=', '=>', '.', ';', '-', '+', '*'])

/**
 * Attempt to match a TypeScript generic `<...>` parameter/argument list starting at `openIdx`.
 * Returns the index immediately after the closing `>`, or `-1` when `<` is a comparison operator.
 */
function tryMatchTypeAngleGroup(tokens: readonly Token[], openIdx: number): number {
  if (tokens[openIdx]?.kind !== 'punct' || tokens[openIdx]?.text !== '<') {
    return -1
  }
  let angleDepth = 0
  let parenDepth = 0
  let braceDepth = 0
  let bracketDepth = 0

  for (let i = openIdx; i < tokens.length; i += 1) {
    const t = tokens[i]!
    if (t.kind === 'ws' || t.kind === 'comment') {
      continue
    }
    if (t.kind === 'regex') {
      return -1
    }
    if (t.kind === 'punct') {
      if (!VALID_TYPE_ANGLE_PUNCT.has(t.text)) {
        return -1
      }
      if (t.text === ';' && braceDepth === 0) {
        return -1
      }
      if (t.text === '(') parenDepth += 1
      else if (t.text === ')') {
        parenDepth -= 1
        if (parenDepth < 0) return -1
      } else if (t.text === '{') braceDepth += 1
      else if (t.text === '}') {
        braceDepth -= 1
        if (braceDepth < 0) return -1
      } else if (t.text === '[') bracketDepth += 1
      else if (t.text === ']') {
        bracketDepth -= 1
        if (bracketDepth < 0) return -1
      } else if (t.text === '<' && parenDepth === 0 && braceDepth === 0 && bracketDepth === 0) {
        angleDepth += 1
      } else if ((t.text === '>' || t.text === '>>' || t.text === '>>>') && parenDepth === 0 && braceDepth === 0 && bracketDepth === 0) {
        if (t.text.length > angleDepth) {
          return -1
        }
        angleDepth -= t.text.length
        if (angleDepth === 0) {
          return i + 1
        }
      }
    }
  }
  return -1
}

const TYPE_CONTINUATION_NEXT_PUNCT = new Set(['|', '&', '[', '.', '<', '?', ':'])
const TYPE_PREFIX_KEYWORDS = new Set(['keyof', 'typeof', 'readonly', 'infer', 'unique', 'asserts', 'is', 'extends', 'new'])
const TYPE_CONTINUATION_PREV_PUNCT = new Set(['|', '&', '<', ':', '?', '=>'])

/**
 * Consume a TypeScript type expression starting at `startIdx` and return the index of the first token AFTER the type.
 * @param tokens Full token stream
 * @param startIdx Index of the first token inside the type annotation
 * @param stopBefore Set of top-level punctuation/keywords that terminate the type expression
 * @param options Controls whether `=>` or `{` at top level belongs to the surrounding JS construct
 */
function consumeTypeExpression(
  tokens: readonly Token[],
  startIdx: number,
  stopBefore: ReadonlySet<string>,
  options?: { allowTopLevelArrow?: boolean; stopBeforeOpenBraceAfterAtom?: boolean; allowNewlineContinuation?: boolean }
): number {
  let idx = nextSigIndex(tokens, startIdx)
  let lastConsumedSig = -1
  let sawTypeAtom = false

  while (idx < tokens.length) {
    const t = tokens[idx]!

    if (lastConsumedSig !== -1 && hasNewlineBetween(tokens, lastConsumedSig, idx)) {
      const prevTok = tokens[lastConsumedSig]!
      const prevContinues = (prevTok.kind === 'punct' && TYPE_CONTINUATION_PREV_PUNCT.has(prevTok.text)) || (prevTok.kind === 'ident' && TYPE_PREFIX_KEYWORDS.has(prevTok.text))
      const nextContinues =
        (t.kind === 'punct' && (t.text === '|' || t.text === '&' || (options?.allowNewlineContinuation && (t.text === '?' || t.text === ':')))) ||
        (t.kind === 'ident' && t.text === 'extends' && Boolean(options?.allowNewlineContinuation))
      if (!prevContinues && !nextContinues) {
        break
      }
    }

    if (t.kind === 'punct') {
      if (stopBefore.has(t.text)) {
        break
      }
      if (t.text === '=>' && !options?.allowTopLevelArrow) {
        break
      }
      if (t.text === '{') {
        if (options?.stopBeforeOpenBraceAfterAtom && sawTypeAtom) {
          const prevTok = lastConsumedSig !== -1 ? tokens[lastConsumedSig]! : null
          const prevAllowsObjectType =
            !prevTok || (prevTok.kind === 'punct' && (prevTok.text === '|' || prevTok.text === '&' || prevTok.text === ':' || prevTok.text === '?' || prevTok.text === '=>'))
          if (!prevAllowsObjectType) {
            break
          }
        }
        lastConsumedSig = skipBalancedGroup(tokens, idx, '{', '}') - 1
        sawTypeAtom = true
        idx = nextSigIndex(tokens, lastConsumedSig + 1)
        continue
      }
      if (t.text === '(') {
        const afterParen = skipBalancedGroup(tokens, idx, '(', ')')
        const afterParenSig = nextSigIndex(tokens, afterParen)
        // `(a: string) => number` function type inside a type annotation
        if (tokens[afterParenSig]?.kind === 'punct' && tokens[afterParenSig]?.text === '=>') {
          lastConsumedSig = afterParenSig
          sawTypeAtom = false
          idx = nextSigIndex(tokens, afterParenSig + 1)
          continue
        }
        lastConsumedSig = afterParen - 1
        sawTypeAtom = true
        idx = afterParenSig
        continue
      }
      if (t.text === '[') {
        lastConsumedSig = skipBalancedGroup(tokens, idx, '[', ']') - 1
        sawTypeAtom = true
        idx = nextSigIndex(tokens, lastConsumedSig + 1)
        continue
      }
      if (t.text === '<') {
        const afterAngle = tryMatchTypeAngleGroup(tokens, idx)
        if (afterAngle !== -1) {
          lastConsumedSig = afterAngle - 1
          sawTypeAtom = true
          idx = nextSigIndex(tokens, afterAngle)
          continue
        }
        break
      }
      if (t.text === '|' || t.text === '&' || t.text === '.' || t.text === '?' || t.text === ':' || (t.text === '=>' && options?.allowTopLevelArrow)) {
        lastConsumedSig = idx
        if (t.text !== '?') {
          sawTypeAtom = false
        }
        idx = nextSigIndex(tokens, idx + 1)
        continue
      }
      if ((t.text === '-' || t.text === '+') && !sawTypeAtom) {
        lastConsumedSig = idx
        idx = nextSigIndex(tokens, idx + 1)
        continue
      }
      break
    }

    if (t.kind === 'ident') {
      if (stopBefore.has(t.text)) {
        break
      }
      if (TYPE_PREFIX_KEYWORDS.has(t.text)) {
        lastConsumedSig = idx
        sawTypeAtom = false
        idx = nextSigIndex(tokens, idx + 1)
        continue
      }
      if (sawTypeAtom) {
        const prevTok = lastConsumedSig !== -1 ? tokens[lastConsumedSig]! : null
        const prevCanPrecedeIdent =
          !prevTok || (prevTok.kind === 'punct' && TYPE_CONTINUATION_NEXT_PUNCT.has(prevTok.text)) || (prevTok.kind === 'ident' && TYPE_PREFIX_KEYWORDS.has(prevTok.text))
        if (!prevCanPrecedeIdent) {
          break
        }
      }
      lastConsumedSig = idx
      sawTypeAtom = true
      idx = nextSigIndex(tokens, idx + 1)
      continue
    }

    if (t.kind === 'string' || t.kind === 'number' || t.kind === 'template') {
      if (sawTypeAtom) {
        const prevTok = lastConsumedSig !== -1 ? tokens[lastConsumedSig]! : null
        const prevAllowsLiteral =
          !prevTok || (prevTok.kind === 'punct' && (prevTok.text === '|' || prevTok.text === '&' || prevTok.text === '-' || prevTok.text === '+' || prevTok.text === ':'))
        if (!prevAllowsLiteral) {
          break
        }
      }
      lastConsumedSig = idx
      sawTypeAtom = true
      idx = nextSigIndex(tokens, idx + 1)
      continue
    }

    break
  }

  return lastConsumedSig === -1 ? startIdx : lastConsumedSig + 1
}

function isParamListParen(tokens: readonly Token[], openParenIdx: number, prevSigIdx: number): boolean {
  const afterParen = skipBalancedGroup(tokens, openParenIdx, '(', ')')
  const afterSig = nextSigIndex(tokens, afterParen)
  const afterTok = tokens[afterSig]
  if (afterTok?.kind === 'punct' && afterTok.text === '=>') {
    return true
  }
  if (afterTok?.kind === 'punct' && afterTok.text === ':') {
    // Check if `(...): ReturnType =>` or `function foo(...): ReturnType {`
    const afterRet = consumeTypeExpression(tokens, afterSig + 1, new Set([';', ',']), {
      allowTopLevelArrow: false,
      stopBeforeOpenBraceAfterAtom: true,
    })
    const afterRetSig = nextSigIndex(tokens, afterRet)
    if (tokens[afterRetSig]?.kind === 'punct' && tokens[afterRetSig]?.text === '=>') {
      return true
    }
    if (tokens[afterRetSig]?.kind === 'punct' && tokens[afterRetSig]?.text === '{') {
      const prevTok = prevSigIdx >= 0 ? tokens[prevSigIdx] : null
      if (prevTok && !(prevTok.kind === 'ident' && (prevTok.text === 'if' || prevTok.text === 'for' || prevTok.text === 'while' || prevTok.text === 'switch'))) {
        return true
      }
    }
  }
  const prevTok = prevSigIdx >= 0 ? tokens[prevSigIdx] : null
  if (!prevTok) {
    return false
  }
  if (prevTok.kind === 'ident') {
    if (prevTok.text === 'function' || prevTok.text === 'catch') {
      return true
    }
    if (prevTok.text === 'if' || prevTok.text === 'for' || prevTok.text === 'while' || prevTok.text === 'switch' || prevTok.text === 'return' || prevTok.text === 'typeof') {
      return false
    }
    if (afterTok?.kind === 'punct' && afterTok.text === '{') {
      return true
    }
  }
  // Generic function `function foo<T>(...)` where `<T>` was already stripped or preceded `(`
  if (prevTok.kind === 'punct' && (prevTok.text === '>' || prevTok.text === '*')) {
    if (afterTok?.kind === 'punct' && (afterTok.text === '{' || afterTok.text === ':')) {
      return true
    }
  }
  return false
}

const CONTROL_PAREN_KEYWORDS = new Set(['if', 'for', 'while', 'switch', 'with'])
const NON_EXPRESSION_KEYWORDS = new Set([
  'return',
  'throw',
  'case',
  'typeof',
  'void',
  'delete',
  'in',
  'instanceof',
  'await',
  'yield',
  'new',
  'else',
  'do',
  'const',
  'let',
  'var',
  'function',
  'class',
])

const CLASS_MODIFIERS = new Set(['public', 'private', 'protected', 'readonly', 'override', 'abstract'])

/**
 * Strip TypeScript type annotations, interfaces, type aliases, generics, and `as` assertions
 * from a userscript body, producing standard ESNext JavaScript without `eval` or heavy compiler deps.
 * @param source TypeScript or JavaScript source body
 * @returns Executable JavaScript source text
 */
export function stripTypeScriptTypes(source: string): string {
  const tokens = tokenizeTs(source)
  const out: string[] = []

  type BraceContext = 'block' | 'class' | 'object'
  type ParenContext = 'params' | 'control' | 'expr'

  const braceStack: BraceContext[] = []
  const parenStack: ParenContext[] = []
  let inVarDeclHead = false
  let varDeclBraceDepth = 0
  let varDeclParenDepth = 0
  let varDeclBracketDepth = 0
  let ternaryDepth = 0
  let lastEmittedSigIdx = -1
  let atStatementStart = true

  let i = 0
  while (i < tokens.length) {
    const tok = tokens[i]!

    if (tok.kind === 'ws' || tok.kind === 'comment') {
      out.push(tok.text)
      if (tok.hasNewline && parenStack.length === 0) {
        const lastTok = lastEmittedSigIdx >= 0 ? tokens[lastEmittedSigIdx] : null
        if (!lastTok || (lastTok.kind === 'punct' && (lastTok.text === ';' || lastTok.text === '{' || lastTok.text === '}'))) {
          atStatementStart = true
        }
      }
      i += 1
      continue
    }

    // 1. Statement-start TypeScript declarations: `import type`, `export`, `declare`, `interface`, `type`
    if (atStatementStart && parenStack.length === 0) {
      if (tok.kind === 'ident' && tok.text === 'import') {
        const n1 = nextSigIndex(tokens, i + 1)
        if (tokens[n1]?.kind === 'ident' && tokens[n1]?.text === 'type') {
          const n2 = nextSigIndex(tokens, n1 + 1)
          if (tokens[n2]?.kind !== 'punct' || (tokens[n2]?.text !== '.' && tokens[n2]?.text !== '(')) {
            let end = n2
            while (end < tokens.length) {
              if (tokens[end]!.kind === 'punct' && tokens[end]!.text === '{') {
                end = skipBalancedGroup(tokens, end, '{', '}')
                continue
              }
              if (tokens[end]!.kind === 'punct' && tokens[end]!.text === ';') {
                end += 1
                break
              }
              if (tokens[end]!.kind === 'string') {
                const afterFrom = nextSigIndex(tokens, end + 1)
                i = tokens[afterFrom]?.kind === 'punct' && tokens[afterFrom]?.text === ';' ? afterFrom + 1 : end + 1
                end = -1
                break
              }
              end += 1
            }
            if (end !== -1) {
              i = end
            }
            continue
          }
        }
      }

      if (tok.kind === 'ident' && tok.text === 'export') {
        const n1 = nextSigIndex(tokens, i + 1)
        const nextTok = tokens[n1]
        if (nextTok?.kind === 'ident' && (nextTok.text === 'type' || nextTok.text === 'interface')) {
          i = n1
          continue
        }
        if (nextTok?.kind === 'punct' && nextTok.text === '{') {
          const afterExportBraces = skipBalancedGroup(tokens, n1, '{', '}')
          const afterSemi = nextSigIndex(tokens, afterExportBraces)
          i = tokens[afterSemi]?.kind === 'punct' && tokens[afterSemi]?.text === ';' ? afterSemi + 1 : afterExportBraces
          continue
        }
        if (nextTok?.kind === 'ident' && nextTok.text === 'default') {
          const n2 = nextSigIndex(tokens, n1 + 1)
          if (tokens[n2]?.kind === 'ident' && (tokens[n2]?.text === 'function' || tokens[n2]?.text === 'class' || tokens[n2]?.text === 'async')) {
            i = n2
            continue
          }
        }
        if (
          nextTok?.kind === 'ident' &&
          (nextTok.text === 'function' || nextTok.text === 'async' || nextTok.text === 'const' || nextTok.text === 'let' || nextTok.text === 'var' || nextTok.text === 'class')
        ) {
          i = n1
          continue
        }
      }

      if (tok.kind === 'ident' && tok.text === 'declare') {
        const n1 = nextSigIndex(tokens, i + 1)
        if (tokens[n1]?.kind === 'ident') {
          let end = n1
          while (end < tokens.length) {
            const cur = tokens[end]!
            if (cur.kind === 'punct' && cur.text === '{') {
              end = skipBalancedGroup(tokens, end, '{', '}')
              break
            }
            if (cur.kind === 'punct' && cur.text === ';') {
              end += 1
              break
            }
            if (cur.hasNewline && end > n1) {
              break
            }
            end += 1
          }
          i = end
          continue
        }
      }

      if (tok.kind === 'ident' && tok.text === 'interface') {
        const n1 = nextSigIndex(tokens, i + 1)
        if (tokens[n1]?.kind === 'ident' && !hasNewlineBetween(tokens, i, n1)) {
          let cur = n1 + 1
          while (cur < tokens.length) {
            if (tokens[cur]!.kind === 'punct' && tokens[cur]!.text === '{') {
              cur = skipBalancedGroup(tokens, cur, '{', '}')
              break
            }
            cur += 1
          }
          i = cur
          continue
        }
      }

      if (tok.kind === 'ident' && tok.text === 'type') {
        const n1 = nextSigIndex(tokens, i + 1)
        if (tokens[n1]?.kind === 'ident' && !hasNewlineBetween(tokens, i, n1)) {
          let eqIdx = nextSigIndex(tokens, n1 + 1)
          if (tokens[eqIdx]?.kind === 'punct' && tokens[eqIdx]?.text === '<') {
            const afterAngle = tryMatchTypeAngleGroup(tokens, eqIdx)
            if (afterAngle !== -1) {
              eqIdx = nextSigIndex(tokens, afterAngle)
            }
          }
          if (tokens[eqIdx]?.kind === 'punct' && tokens[eqIdx]?.text === '=') {
            const afterType = consumeTypeExpression(tokens, eqIdx + 1, new Set([';']), {
              allowTopLevelArrow: true,
              allowNewlineContinuation: true,
            })
            const maybeSemi = nextSigIndex(tokens, afterType)
            i = tokens[maybeSemi]?.kind === 'punct' && tokens[maybeSemi]?.text === ';' ? maybeSemi + 1 : afterType
            continue
          }
        }
      }
    }

    // 2. Class member modifiers (`private`, `protected`, `public`, `readonly`, `override`, `abstract`)
    if (braceStack[braceStack.length - 1] === 'class' && parenStack.length === 0 && atStatementStart && tok.kind === 'ident' && CLASS_MODIFIERS.has(tok.text)) {
      const n1 = nextSigIndex(tokens, i + 1)
      const nextTok = tokens[n1]
      if (nextTok && !(nextTok.kind === 'punct' && (nextTok.text === '(' || nextTok.text === ':' || nextTok.text === '=' || nextTok.text === ';'))) {
        i = n1
        continue
      }
    }

    // 3. `class Foo<T> extends Bar<T> implements Baz<T>`
    if (tok.kind === 'ident' && tok.text === 'class') {
      out.push(tok.text)
      lastEmittedSigIdx = i
      atStatementStart = false
      i += 1
      while (i < tokens.length) {
        const ct = tokens[i]!
        if (ct.kind === 'ws' || ct.kind === 'comment') {
          out.push(ct.text)
          i += 1
          continue
        }
        if (ct.kind === 'punct' && ct.text === '<') {
          const afterAngle = tryMatchTypeAngleGroup(tokens, i)
          if (afterAngle !== -1) {
            i = afterAngle
            continue
          }
        }
        if (ct.kind === 'ident' && ct.text === 'implements') {
          let implIdx = i + 1
          while (implIdx < tokens.length) {
            const it = tokens[implIdx]!
            if (it.kind === 'punct' && it.text === '<') {
              const afterAngle = tryMatchTypeAngleGroup(tokens, implIdx)
              if (afterAngle !== -1) {
                implIdx = afterAngle
                continue
              }
            }
            if (it.kind === 'punct' && it.text === '{') {
              break
            }
            implIdx += 1
          }
          i = implIdx
          continue
        }
        if (ct.kind === 'punct' && ct.text === '{') {
          out.push('{')
          braceStack.push('class')
          lastEmittedSigIdx = i
          atStatementStart = true
          i += 1
          break
        }
        out.push(ct.text)
        lastEmittedSigIdx = i
        i += 1
      }
      continue
    }

    // 4. Generic `<...>` on functions, arrow functions, or call expressions (`querySelector<HTMLElement>(...)`, `new Map<string, number>()`)
    if (tok.kind === 'punct' && tok.text === '<') {
      const prevTok = lastEmittedSigIdx >= 0 ? tokens[lastEmittedSigIdx] : null
      const canHaveGeneric =
        prevTok &&
        ((prevTok.kind === 'ident' && (!NON_EXPRESSION_KEYWORDS.has(prevTok.text) || prevTok.text === 'function' || prevTok.text === 'async')) ||
          (prevTok.kind === 'punct' && (prevTok.text === ')' || prevTok.text === ']')))
      if (canHaveGeneric) {
        const afterAngle = tryMatchTypeAngleGroup(tokens, i)
        if (afterAngle !== -1) {
          const afterSig = nextSigIndex(tokens, afterAngle)
          const nextAfterAngle = tokens[afterSig]
          if (
            (nextAfterAngle?.kind === 'punct' && nextAfterAngle.text === '(') ||
            nextAfterAngle?.kind === 'template' ||
            (prevTok?.kind === 'ident' && prevTok.text === 'function' && nextAfterAngle?.kind === 'punct' && nextAfterAngle.text === '(')
          ) {
            i = afterAngle
            continue
          }
        }
      }
    }

    // 5. Track `const` / `let` / `var` head for variable type annotations
    if (tok.kind === 'ident' && (tok.text === 'const' || tok.text === 'let' || tok.text === 'var') && parenStack[parenStack.length - 1] !== 'params') {
      inVarDeclHead = true
      varDeclBraceDepth = braceStack.length
      varDeclParenDepth = parenStack.length
      varDeclBracketDepth = 0
      out.push(tok.text)
      lastEmittedSigIdx = i
      atStatementStart = false
      i += 1
      continue
    }

    // 6. Parentheses tracking & Return type annotations `): ReturnType =>` / `): ReturnType {`
    if (tok.kind === 'punct' && tok.text === '(') {
      const prevTok = lastEmittedSigIdx >= 0 ? tokens[lastEmittedSigIdx] : null
      let pKind: ParenContext = 'expr'
      if (prevTok?.kind === 'ident' && CONTROL_PAREN_KEYWORDS.has(prevTok.text)) {
        pKind = 'control'
      } else if (isParamListParen(tokens, i, lastEmittedSigIdx)) {
        pKind = 'params'
      }
      parenStack.push(pKind)
      out.push('(')
      lastEmittedSigIdx = i
      atStatementStart = false
      i += 1
      continue
    }

    if (tok.kind === 'punct' && tok.text === ')') {
      const closedParen = parenStack.pop()
      out.push(')')
      lastEmittedSigIdx = i
      atStatementStart = false
      i += 1

      // Check for return type annotation `): Type =>` or `): Type {`
      if (closedParen === 'params') {
        const n1 = nextSigIndex(tokens, i)
        if (tokens[n1]?.kind === 'punct' && tokens[n1]?.text === ':') {
          const afterRet = consumeTypeExpression(tokens, n1 + 1, new Set([';', ',']), {
            allowTopLevelArrow: false,
            stopBeforeOpenBraceAfterAtom: true,
          })
          const afterRetSig = nextSigIndex(tokens, afterRet)
          if (tokens[afterRetSig]?.kind === 'punct' && (tokens[afterRetSig]?.text === '=>' || tokens[afterRetSig]?.text === '{')) {
            i = afterRet
          }
        }
      }
      continue
    }

    // 7. Braces & Brackets tracking
    if (tok.kind === 'punct' && tok.text === '{') {
      const prevTok = lastEmittedSigIdx >= 0 ? tokens[lastEmittedSigIdx] : null
      const isObjLiteral =
        prevTok != null &&
        ((prevTok.kind === 'punct' &&
          (prevTok.text === '=' ||
            prevTok.text === ':' ||
            prevTok.text === '(' ||
            prevTok.text === '[' ||
            prevTok.text === ',' ||
            prevTok.text === '?' ||
            prevTok.text === '&&' ||
            prevTok.text === '||' ||
            prevTok.text === '??')) ||
          (prevTok.kind === 'ident' && prevTok.text === 'return'))
      braceStack.push(isObjLiteral ? 'object' : 'block')
      out.push('{')
      lastEmittedSigIdx = i
      atStatementStart = !isObjLiteral
      i += 1
      continue
    }

    if (tok.kind === 'punct' && tok.text === '}') {
      braceStack.pop()
      out.push('}')
      lastEmittedSigIdx = i
      atStatementStart = parenStack.length === 0
      i += 1
      continue
    }

    if (tok.kind === 'punct' && tok.text === '[') {
      if (inVarDeclHead) varDeclBracketDepth += 1
      out.push('[')
      lastEmittedSigIdx = i
      atStatementStart = false
      i += 1
      continue
    }

    if (tok.kind === 'punct' && tok.text === ']') {
      if (inVarDeclHead && varDeclBracketDepth > 0) varDeclBracketDepth -= 1
      out.push(']')
      lastEmittedSigIdx = i
      atStatementStart = false
      i += 1
      continue
    }

    // 8. Optional `?` on function parameters (`(a?: string, b?)`) or class fields (`foo?: number = 1`)
    if (tok.kind === 'punct' && tok.text === '?') {
      const prevTok = lastEmittedSigIdx >= 0 ? tokens[lastEmittedSigIdx] : null
      const n1 = nextSigIndex(tokens, i + 1)
      const nextTok = tokens[n1]
      const inTopLevelParams = parenStack[parenStack.length - 1] === 'params'
      const inClassBody = braceStack[braceStack.length - 1] === 'class' && parenStack.length === 0
      if (
        (inTopLevelParams || inClassBody) &&
        prevTok &&
        (prevTok.kind === 'ident' || (prevTok.kind === 'punct' && (prevTok.text === '}' || prevTok.text === ']'))) &&
        nextTok?.kind === 'punct' &&
        (nextTok.text === ':' || nextTok.text === ',' || nextTok.text === ')' || nextTok.text === '=' || nextTok.text === ';')
      ) {
        i += 1
        continue
      }
      ternaryDepth += 1
      out.push('?')
      lastEmittedSigIdx = i
      atStatementStart = false
      i += 1
      continue
    }

    // 9. Type annotations `: Type` on parameters, variable declarations, and class fields
    if (tok.kind === 'punct' && tok.text === ':') {
      if (ternaryDepth > 0) {
        ternaryDepth -= 1
        out.push(':')
        lastEmittedSigIdx = i
        atStatementStart = false
        i += 1
        continue
      }

      const inTopLevelParams = parenStack[parenStack.length - 1] === 'params' && braceStack.length === (inVarDeclHead ? varDeclBraceDepth : braceStack.length)
      const inTopLevelVarDecl = inVarDeclHead && braceStack.length === varDeclBraceDepth && parenStack.length === varDeclParenDepth && varDeclBracketDepth === 0
      const inClassField = braceStack[braceStack.length - 1] === 'class' && parenStack.length === 0

      if (inTopLevelParams && braceStack[braceStack.length - 1] !== 'object') {
        i = consumeTypeExpression(tokens, i + 1, new Set([',', ')', '=']), { allowTopLevelArrow: true })
        continue
      }

      if (inTopLevelVarDecl) {
        i = consumeTypeExpression(tokens, i + 1, new Set(['=', ';', ',', 'of', 'in']), { allowTopLevelArrow: true })
        continue
      }

      if (inClassField) {
        i = consumeTypeExpression(tokens, i + 1, new Set(['=', ';']), {
          allowTopLevelArrow: true,
          stopBeforeOpenBraceAfterAtom: true,
        })
        continue
      }
    }

    // End of `const x = ...` head when `=` or `;` or `of` / `in` reached
    if (inVarDeclHead && braceStack.length === varDeclBraceDepth && parenStack.length === varDeclParenDepth && varDeclBracketDepth === 0) {
      if ((tok.kind === 'punct' && (tok.text === '=' || tok.text === ';')) || (tok.kind === 'ident' && (tok.text === 'of' || tok.text === 'in'))) {
        inVarDeclHead = tok.kind === 'punct' && tok.text === '=' ? false : false
      }
    }

    // 10. `as Type` and `satisfies Type` assertions
    if (tok.kind === 'ident' && (tok.text === 'as' || tok.text === 'satisfies')) {
      const prevTok = lastEmittedSigIdx >= 0 ? tokens[lastEmittedSigIdx] : null
      const prevCanEndExpr =
        prevTok != null &&
        !hasNewlineBetween(tokens, lastEmittedSigIdx, i) &&
        ((prevTok.kind === 'ident' && !NON_EXPRESSION_KEYWORDS.has(prevTok.text)) ||
          prevTok.kind === 'number' ||
          prevTok.kind === 'string' ||
          prevTok.kind === 'template' ||
          prevTok.kind === 'regex' ||
          (prevTok.kind === 'punct' && (prevTok.text === ')' || prevTok.text === ']' || prevTok.text === '}')))
      if (prevCanEndExpr) {
        i = consumeTypeExpression(
          tokens,
          i + 1,
          new Set([
            ';',
            ',',
            ')',
            ']',
            '}',
            '=',
            '==',
            '===',
            '!=',
            '!==',
            '+',
            '-',
            '*',
            '/',
            '%',
            '&&',
            '||',
            '??',
            '?.',
            '.',
            '?',
            ':',
            '<',
            '<=',
            '>',
            '>=',
            'as',
            'satisfies',
            'in',
            'instanceof',
          ]),
          { allowTopLevelArrow: false, stopBeforeOpenBraceAfterAtom: true }
        )
        continue
      }
    }

    // 11. Postfix non-null / definite assignment `!` (`el!.focus()`, `map.get(k)!`, `field!: string`)
    if (tok.kind === 'punct' && tok.text === '!') {
      const prevTok = lastEmittedSigIdx >= 0 ? tokens[lastEmittedSigIdx] : null
      const n1 = nextSigIndex(tokens, i + 1)
      const nextTok = tokens[n1]
      const prevCanHavePostfixBang =
        prevTok != null &&
        !hasNewlineBetween(tokens, lastEmittedSigIdx, i) &&
        ((prevTok.kind === 'ident' && !NON_EXPRESSION_KEYWORDS.has(prevTok.text)) ||
          prevTok.kind === 'string' ||
          prevTok.kind === 'template' ||
          (prevTok.kind === 'punct' && (prevTok.text === ')' || prevTok.text === ']')))
      const nextFollowsPostfixBang =
        !nextTok ||
        (nextTok.kind === 'punct' &&
          (nextTok.text === '.' ||
            nextTok.text === '?.' ||
            nextTok.text === '[' ||
            nextTok.text === '(' ||
            nextTok.text === ';' ||
            nextTok.text === ',' ||
            nextTok.text === ')' ||
            nextTok.text === ']' ||
            nextTok.text === '}' ||
            nextTok.text === ':' ||
            nextTok.text === '=' ||
            nextTok.text === '&&' ||
            nextTok.text === '||' ||
            nextTok.text === '??' ||
            nextTok.text === '+' ||
            nextTok.text === '-' ||
            nextTok.text === '==' ||
            nextTok.text === '===' ||
            nextTok.text === '!=' ||
            nextTok.text === '!==')) ||
        (nextTok.kind === 'ident' && (nextTok.text === 'as' || nextTok.text === 'satisfies' || nextTok.text === 'in' || nextTok.text === 'instanceof')) ||
        hasNewlineBetween(tokens, i, n1)
      if (prevCanHavePostfixBang && nextFollowsPostfixBang) {
        i += 1
        continue
      }
    }

    if (tok.kind === 'punct' && tok.text === ';') {
      inVarDeclHead = false
      if (parenStack.length === 0) {
        atStatementStart = true
      }
      out.push(';')
      lastEmittedSigIdx = i
      i += 1
      continue
    }

    out.push(tok.text)
    lastEmittedSigIdx = i
    atStatementStart = false
    i += 1
  }

  return out.join('')
}

function isGlobalAllSitesPattern(pattern: string): boolean {
  const normalized = pattern.trim().toLowerCase()
  return normalized === '*://*/*' || normalized === 'https://*/*' || normalized === 'http://*/*' || normalized === '<all_urls>' || normalized === '*'
}

function isGlobalAllSitesScript(meta: ParsedUserscriptMeta): boolean {
  return meta.matches.length > 0 && meta.matches.every(isGlobalAllSitesPattern)
}

function wrapCompiledUserscript(runAt: ParsedUserscriptMeta['runAt'], moduleName: string, matches: string[], file: string, compiledBody: string, scriptBuiltAt: number): string {
  const builtAtDisplay = scriptBuiltAt > 0 && Number.isFinite(scriptBuiltAt) ? new Date(scriptBuiltAt).toLocaleString() : 'local'
  const inner = `
        try {${buildExtensionScriptEnabledGuard(file)}
          if (typeof hasScriptRule === 'function' && hasScriptRule(${JSON.stringify(file)}) ? matchRule(${JSON.stringify(file)}) : ${JSON.stringify(matches)}.some((m) => matchUrl(m)) || matchRule(${JSON.stringify(file)})) {
            beginScriptRunTrace();
            try {
              GME_ok(${JSON.stringify(formatScriptExecutingLog(file, builtAtDisplay))});
              enterScriptPermissionScope(${JSON.stringify(file)});
              enterScriptLogScope(${JSON.stringify(moduleName)});
              try {
                ${compiledBody}
              } catch (error) {
                const message = error instanceof Error ? error.message : Object.prototype.toString.call(error);
                GME_fail(${JSON.stringify(formatScriptExecutingFailureLog(file))}, message);
              } finally {
                exitScriptPermissionScope();
                exitScriptLogScope();
              }
            } finally {
              endScriptRunTrace();
            }
          }
        } catch (error) {
          const message = error instanceof Error ? error.message : Object.prototype.toString.call(error);
          GME_fail(${JSON.stringify(formatScriptExecutingFailureLog(file))}, message);
        }
      `

  if (runAt === 'document-start') {
    return `;(function() {${inner}})()`
  }
  if (runAt === 'document-body') {
    return `;(function() {
        function executeScript() {${inner}}
        if (document.body) {
          executeScript();
        } else {
          const observer = new MutationObserver(function(_mutations, obs) {
            if (document.body) {
              obs.disconnect();
              executeScript();
            }
          });
          observer.observe(document.documentElement, { childList: true, subtree: true });
        }
      })()`
  }
  if (runAt === 'document-end') {
    return `;(function() {
        function executeScript() {${inner}}
        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', executeScript);
        } else {
          executeScript();
        }
      })()`
  }
  return `;(function() {
        function executeScript() {${inner}}
        function runWhenIdle() {
          if (typeof window.requestIdleCallback === 'function') {
            window.requestIdleCallback(executeScript, { timeout: 2000 });
          } else {
            setTimeout(executeScript, 1);
          }
        }
        if (document.readyState === 'loading') {
          document.addEventListener('DOMContentLoaded', runWhenIdle);
        } else {
          runWhenIdle();
        }
      })()`
}

/**
 * Compile a map of browser-local `.ts` / `.js` userscripts into a single `preset-core`-compatible bundle.
 * Domain-specific scripts are ordered ahead of global `<all_urls>` probes so site adapters set fast-skip markers first.
 * @param files Map from managed script filename to raw content and timestamp
 * @returns Compiled JavaScript bundle and deterministic hash
 */
export function compileLocalUserscriptsBundle(files: Record<string, LocalUserscriptCompileInput>): CompiledLocalUserscriptsBundle {
  const entries = Object.entries(files)
    .filter(([file, item]) => Boolean(file && item?.content?.trim()))
    .map(([file, item]) => ({
      file,
      content: item.content,
      updatedAt: item.updatedAt ?? Date.now(),
      meta: extractUserscriptMeta(item.content),
    }))
    .sort((a, b) => {
      const aGlobal = isGlobalAllSitesScript(a.meta) ? 1 : 0
      const bGlobal = isGlobalAllSitesScript(b.meta) ? 1 : 0
      if (aGlobal !== bGlobal) {
        return aGlobal - bGlobal
      }
      return a.file.localeCompare(b.file)
    })

  const parts: string[] = []
  for (const entry of entries) {
    const bodyWithoutMeta = clearUserscriptMeta(entry.content)
    const jsBody = entry.file.toLowerCase().endsWith('.ts') ? stripTypeScriptTypes(bodyWithoutMeta) : bodyWithoutMeta
    if (!jsBody.trim()) {
      continue
    }
    const defaultName = entry.file.replace(/\.[^/.]+$/, '')
    const moduleName = entry.meta.name || defaultName
    const wrapped = wrapCompiledUserscript(entry.meta.runAt, moduleName, entry.meta.matches, entry.file, jsBody, entry.updatedAt)
    parts.push(`// ${entry.file}\n${wrapped}`)
  }

  const joined = parts.join('\n\n').trim()
  const bundleCode = joined ? `// vws-wrapper:2\n// vws-track:stable\n${joined}` : ''
  return {
    bundleCode,
    bundleHash: computeDeterministicLocalHash(bundleCode),
  }
}
