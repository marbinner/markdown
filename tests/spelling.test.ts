import assert from 'node:assert/strict'
import { test } from 'node:test'
import { markdown, markdownLanguage } from '@codemirror/lang-markdown'
import { EditorState } from '@codemirror/state'
import { EditorView } from '@codemirror/view'
import { spellcheck } from '../src/plugins/spellcheck/index.ts'

test('a phone corrects sentences, but not math or code', () => {
  const editor = {} as Parameters<NonNullable<typeof spellcheck.extensions>>[0]
  const extensions = [markdown({ base: markdownLanguage }), spellcheck.extensions!(editor)]
  /** What the note tells the browser with the cursor at |. */
  function at(text: string) {
    const doc = text.replace('|', '')
    const state = EditorState.create({ doc, selection: { anchor: text.indexOf('|') }, extensions })
    const [attributes] = state.facet(EditorView.contentAttributes)
    return attributes as Record<string, string>
  }
  const words = { spellcheck: 'true', autocorrect: 'on', autocapitalize: 'sentences' }
  const symbols = { spellcheck: 'true', autocorrect: 'off', autocapitalize: 'off' }
  assert.deepEqual(at('Every| group'), words)
  assert.deepEqual(at('Let $x|$ be'), symbols)
  assert.deepEqual(at('$$\nx|\n$$'), symbols)
  assert.deepEqual(at('Run `npm|` now'), symbols)
  assert.deepEqual(at('```\nlet x|\n```'), symbols)
})
