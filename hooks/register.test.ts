import { expect, mock, test } from 'claude-code/testing'

const QUESTIONS = [{ question: 'Ship it?', header: 'Ship', options: [{ label: 'Yes', description: '' }, { label: 'No', description: '' }], multiSelect: false }]

test('a popup answered from the dashboard closes with that answer', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  mock.env(on, { USERPROFILE: 'C:/u', OS: 'Windows_NT' })
  on('session.id', () => ({ value: 'S1' }))
  on('command.register', () => ({ value: { command: 'tokens-tower' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  let sent: any
  // The server: hands this session the answer the dashboard posted, once.
  let answered = false
  on('http.fetch', (_, e: any) => {
    if (String(e.url).endsWith('/api/snapshot')) sent = JSON.parse(e.init.body)
    const items = answered ? [] : [{ sessionId: 'S1', answer: { id: 'tu1', value: { 'Ship it?': 'Yes' } } }]
    if (String(e.url).endsWith('/api/snapshot') && sent.ask) answered = true
    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify(sent.ask ? items : []) } }
  })
  // The terminal dialog: left open, never answered there.
  on('tool.call', { tool: 'AskUserQuestion' }, () => new Promise(() => {}))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const call = $.tool.call({ tool: 'AskUserQuestion', tool_use_id: 'tu1', questions: QUESTIONS, answers: {} } as any)
  await clock.advance(3000)
  await clock.advance(3000)

  const r: any = await call
  expect(sent.self).toBe('S1')
  expect(r.result.answers).toEqual({ 'Ship it?': 'Yes' })
})

test('a permission check auto mode settles shows no card', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  mock.env(on, { USERPROFILE: 'C:/u', OS: 'Windows_NT' })
  on('session.id', () => ({ value: 'S1' }))
  on('command.register', () => ({ value: { command: 'tokens-tower' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  let sent: any
  on('http.fetch', (_, e: any) => {
    if (String(e.url).endsWith('/api/snapshot')) sent = JSON.parse(e.init.body)
    return { value: { status: 200, ok: true, headers: {}, text: '[]' } }
  })
  // Beneath the mod: the rules say ask, but nobody is prompted (the session never reports waiting).
  on('tool.check', () => ({ decision: 'ask' }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await $.tool.check({ tool: 'Bash', input: { command: 'ls' } } as any)
  await clock.advance(3000)

  expect(sent.ask).toBe(null)
})
