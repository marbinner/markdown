import { settings } from './config.ts'

/** Every TeX definition in use, one per line. */
export const allMacros = () => settings.macros.join('\n')
