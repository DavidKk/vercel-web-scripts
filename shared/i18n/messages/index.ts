import type { Locale } from '../locales'
import { en } from './en'
import type { MessageTree } from './types'
import { zh } from './zh'

export { en } from './en'
export type { MessageTree } from './types'
export { zh } from './zh'

export const MESSAGES: Record<Locale, MessageTree> = {
  en,
  zh,
  cht: zh,
  ja: en,
  fr: en,
  de: en,
  es: en,
  ru: en,
  'pt-BR': en,
  ko: en,
}
