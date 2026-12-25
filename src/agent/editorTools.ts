import { arr, bool, int, map, obj, oneOf, opt, str } from '@earendil-works/pi-schema'
import { settings, touch } from '../core/config'
import { readGuide, topics } from '../ui/guide'
import { fontRange, fonts, parseSettings, widthRange, type Settings } from '../core/settings'
import type { Question } from './question'
import { tool } from './tool'

const patch = obj({
  fontSize: opt(int({ minimum: fontRange[0], maximum: fontRange[1] })),
  editorWidth: opt(int({ minimum: widthRange[0], maximum: widthRange[1] })),
  theme: opt(oneOf(['system', 'light', 'dark'])),
  font: opt(oneOf(Object.keys(fonts))),
  alignment: opt(oneOf(['left', 'center', 'right'])),
  layout: opt(oneOf(['live', 'editor'])),
  lineNumbers: opt(oneOf(['absolute', 'relative', 'off'])),
  vim: opt(bool()),
  wrap: opt(bool()),
  sidebar: opt(bool()),
  outline: opt(bool()),
  comments: opt(bool()),
  numbered: opt(bool()),
  keys: opt(map(str({ maxLength: 4 }))),
  plugins: opt(map(bool())),
  macros: opt(arr(str())),
  agent: opt(
    obj({ model: opt(str()), imageModel: opt(str()), voiceModel: opt(str()), instructions: opt(str()) }),
  ),
})

type Key = keyof Settings
type Apply = (next: Partial<Settings>) => boolean

function pick(config: Settings, fields: Key[]) {
  return Object.fromEntries(fields.map((key) => [key, config[key]]))
}

const describe = ({ model, imageModel, voiceModel, instructions }: Settings['agent']) =>
  `Model: ${model}\n${imageModel && `Model for images: ${imageModel}\n`}` +
  (voiceModel && `Model for voice messages: ${voiceModel}\n`) +
  (instructions || 'No personal instructions')

export function editorTools(
  apply: Apply,
  ask: (question: Question) => Promise<boolean>,
  checking: () => boolean,
) {
  let last: { before: Partial<Settings>; after: string; fields: Key[] } | undefined
  const tools = [
    tool(
      'read_guide',
      'Read one chapter of the built-in editor guide. Use this for site features and how-to questions.',
      obj({ topic: oneOf(topics) }),
      ({ topic }) => readGuide(topic),
    ),
    tool(
      'read_settings',
      'Read current browser preferences. Defaults to appearance and editing options. Choose keys, macros or agent for those sections.',
      obj({ section: opt(oneOf(['editor', 'keys', 'macros', 'agent'])) }),
      ({ section = 'editor' }) => {
        const { keys, macros, agent, ...editor } = settings
        return JSON.stringify({ editor, keys, macros, agent }[section])
      },
    ),
    tool(
      'update_settings',
      'Apply only explicitly requested changes in this browser. Send changed fields together. keys, plugins and agent merge. macros replaces the list, so read it first. Model and instruction changes require local review.',
      patch,
      async (changes) => {
        if (checking())
          throw new Error('This is a check, so the settings stay as they are until you are done.')
        const fields = Object.keys(changes) as Key[]
        if (!fields.length || fields.some((k) => !Object.hasOwn(settings, k)))
          throw new Error('Provide named editor settings to change.')
        // Validate the complete result before updating any live controls.
        const merge = () =>
          parseSettings(
            JSON.stringify({
              ...settings,
              ...changes,
              keys: { ...settings.keys, ...changes.keys },
              plugins: { ...settings.plugins, ...changes.plugins },
              agent: { ...settings.agent, ...changes.agent },
            }),
            touch(),
          )
        let next = merge()
        const current = JSON.stringify(pick(settings, fields))
        if (JSON.stringify(pick(next, fields)) === current) return 'Already set. ' + current
        const agent = describe(settings.agent)
        if (describe(next.agent) !== agent) {
          const allowed = await ask({
            title: 'Let the agent change its own settings?',
            detail: 'This applies to every later message.',
            before: agent,
            after: describe(next.agent),
          })
          if (!allowed)
            throw new Error(
              'The user declined the agent preference change. No settings changed. Do not retry.',
            )
          // Keep whatever else changed while the question was open.
          next = merge()
        }
        const before = pick(settings, fields)
        const after = JSON.stringify(pick(next, fields))
        const saved = apply(next)
        last = { before, after, fields }
        return (
          (saved ? 'Saved in this browser. ' : 'Applied until reload only. Storage unavailable. ') +
          after
        )
      },
    ),
  ]
  function undo() {
    if (!last) return 'No agent settings change to undo in this tab.'
    if (JSON.stringify(pick(settings, last.fields)) !== last.after)
      return 'These settings changed again. Undo stopped to preserve the newer values.'
    const saved = apply(last.before)
    last = undefined
    return saved ? 'Previous settings restored.' : 'Previous settings restored until reload.'
  }
  return {
    tools,
    undo,
    clear: () => {
      last = undefined
    },
  }
}
