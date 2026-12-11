import { expect, test } from 'claude-code/testing'

import { permissionAsk, popupResult, replyQuestion } from './questions'

const row = (uuid: string, content: unknown[]) =>
  JSON.stringify({ type: 'assistant', uuid, timestamp: '2026-12-10T10:00:00.000Z', message: { content } })
const tailOf = (...rows: string[]) => rows.join('\n') + '\n'

test('replyQuestion finds a closing question', async () => {
  const tail = tailOf(
    row('u1', [{ type: 'tool_use', name: 'Bash', input: {} }]),
    row('u2', [{ type: 'text', text: 'Done.\n\nWant me to push?' }]),
  )
  expect(replyQuestion(tail)).toEqual({ id: 'u2', text: 'Want me to push?', full: 'Done.\n\nWant me to push?' })
})

test('replyQuestion finds questions followed by a closing remark', async () => {
  const text = 'Here are three questions:\n\n1. **Role:** Backend or frontend?\n2. **Style:** Terse or detailed?\n\nIf you like, I will save your answers.'
  expect(replyQuestion(tailOf(row('u7', [{ type: 'text', text }])))).toEqual({
    id: 'u7',
    text: '1. **Role:** Backend or frontend?\n2. **Style:** Terse or detailed?\n\nIf you like, I will save your answers.',
    full: text,
  })
})

test('replyQuestion keeps the whole message', async () => {
  const text = 'I found two ways.\n\nA is fast, B is safe.\n\nWhich one?'
  expect(replyQuestion(tailOf(row('u8', [{ type: 'text', text }])))).toEqual({ id: 'u8', text: 'Which one?', full: text })
})

test('replyQuestion caps the whole message', async () => {
  const text = 'x'.repeat(9000) + '\n\nOk?'
  expect(replyQuestion(tailOf(row('u9', [{ type: 'text', text }])))!.full.length).toBe(8000)
})

test('replyQuestion ignores a question followed by a tool call', async () => {
  const tail = tailOf(row('u3', [{ type: 'text', text: 'Shall I check?' }, { type: 'tool_use', name: 'Read', input: {} }]))
  expect(replyQuestion(tail)).toBe(undefined)
})

test('replyQuestion ignores a statement', async () => {
  expect(replyQuestion(tailOf(row('u4', [{ type: 'text', text: 'All set.' }])))).toBe(undefined)
})

test('popupResult keys answers by question and passes typed text', async () => {
  const input = {
    questions: [
      { question: 'Ship it?', header: 'Ship', options: [{ label: 'Yes' }, { label: 'No' }], multiSelect: false },
      { question: 'Which branch?', header: 'Branch', options: [{ label: 'main' }], multiSelect: false },
    ],
  }
  const value = { 'Ship it?': 'Yes', 'Which branch?': 'my own text' }
  const result = popupResult(input, value)
  expect(result.answers).toEqual(value)
  expect(result.questions).toEqual(input.questions)
})

test('permissionAsk names the command', async () => {
  const ask = permissionAsk('Bash', { command: 'npm install' })
  expect(ask.kind).toBe('permission')
  expect(ask.tool).toBe('Bash')
  expect(ask.detail).toBe('npm install')
})

test('replyQuestion ignores a question the person already moved past', async () => {
  const user = JSON.stringify({ type: 'user', uuid: 'u6', message: { content: [{ type: 'text', text: '[Request interrupted by user]' }] } })
  expect(replyQuestion(tailOf(row('u5', [{ type: 'text', text: 'Want me to push?' }]), user))).toBe(undefined)
})
