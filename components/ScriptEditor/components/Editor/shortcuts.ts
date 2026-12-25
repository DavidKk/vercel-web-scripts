'use client'

import { completionKeymap } from '@codemirror/autocomplete'
import { defaultKeymap, historyKeymap, indentWithTab } from '@codemirror/commands'
import { foldKeymap } from '@codemirror/language'
import { lintKeymap } from '@codemirror/lint'
import { searchKeymap } from '@codemirror/search'
import { keymap } from '@codemirror/view'
import type { MutableRefObject } from 'react'

/**
 * Build CodeMirror 6 keyboard shortcuts for `InternalCodeEditor`.
 * Preserves Cmd/Ctrl+S local save without resetting cursor position.
 * @param onSaveRef Mutable ref holding the latest `onSave` callback
 * @returns CodeMirror 6 keymap extension
 */
export function buildCodeMirrorKeymap(onSaveRef: MutableRefObject<(() => void) | undefined>) {
  return keymap.of([
    {
      key: 'Mod-s',
      preventDefault: true,
      run: () => {
        onSaveRef.current?.()
        return true
      },
    },
    ...completionKeymap,
    ...lintKeymap,
    ...searchKeymap,
    ...foldKeymap,
    ...historyKeymap,
    indentWithTab,
    ...defaultKeymap,
  ])
}
