import assert from 'node:assert/strict'
import test from 'node:test'
import { explain, refused } from '../src/agent/errors.ts'

test('an error from OpenRouter reads as a sentence', () => {
  assert.equal(
    explain('402: {"error":{"message":"Insufficient credits","code":402}}'),
    'OpenRouter: Insufficient credits (402). Add credits at OpenRouter, or choose another model with /model.',
  )
  // Photos have a model of their own.
  assert.match(
    explain('402: {"error":{"message":"Insufficient credits","code":402}}', '/image-model'),
    /choose another model with \/image-model\.$/,
  )
  assert.equal(
    explain('503 {\n"message": "Provider returned error."}'),
    'OpenRouter: Provider returned error (503).',
  )
})
test('any other error stays as it is', () => {
  for (const text of [
    'Connection error.',
    '500: {broken',
    '500: {"error":{}}',
    '500: {"error":null}',
    '',
  ])
    assert.equal(explain(text), text)
})
test('a refusal is not a failure', () => {
  assert.ok(refused('The user did not allow this change. Leave the file alone.'))
  assert.ok(refused('The user declined the agent preference change.'))
  assert.ok(!refused('File changed. Read it again before editing.'))
})
