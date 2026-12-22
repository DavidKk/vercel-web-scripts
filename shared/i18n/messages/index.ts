import type { Locale } from '../locales'
import { cht } from './cht'
import { de } from './de'
import { en } from './en'
import { es } from './es'
import { fr } from './fr'
import { ja } from './ja'
import { ko } from './ko'
import { ptBR } from './pt-BR'
import { ru } from './ru'
import type { MessageTree } from './types'
import { zh } from './zh'

export { cht } from './cht'
export { de } from './de'
export { en } from './en'
export { es } from './es'
export { fr } from './fr'
export { ja } from './ja'
export { ko } from './ko'
export { ptBR } from './pt-BR'
export { ru } from './ru'
export type { MessageTree } from './types'
export { zh } from './zh'

export const MESSAGES: Record<Locale, MessageTree> = {
  en,
  zh,
  cht,
  ja,
  fr,
  de,
  es,
  ru,
  'pt-BR': ptBR,
  ko,
}
