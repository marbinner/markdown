import { backlinks, follow } from './links/index.ts'
import { template } from './templates/index.ts'

// Each entry supplies both its palette/Vim metadata and its command.
export const featureCommands = { follow, template, backlinks }
