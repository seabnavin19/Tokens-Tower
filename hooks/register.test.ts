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

test('a reply answered from the dashboard is submitted as the person', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  mock.env(on, { USERPROFILE: 'C:/u', OS: 'Windows_NT' })
  on('session.id', () => ({ value: 'S1' }))
  on('command.register', () => ({ value: { command: 'tokens-tower' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  // Disk: one idle session whose last reply ends in a question.
  const tail = JSON.stringify({ type: 'assistant', uuid: 'u9', timestamp: '2026-12-10T10:00:00.000Z', message: { content: [{ type: 'text', text: 'Want me to push?' }] } }) + '\n'
  on('fs.list', (_, e: any) => ({ value: /[\\/]sessions$/.test(String(e.path)) ? [{ name: '1.json', kind: 'file' as const, size: 80, mtimeMs: 1, isLink: false }] : [] }))
  on('fs.stat', () => ({ value: { kind: 'file' as const, size: tail.length, mtimeMs: 1, isLink: false } }))
  on('fs.read', (_, e: any) => ({ value: String(e.path).endsWith('1.json') ? JSON.stringify({ sessionId: 'S1', cwd: 'C:/p', status: 'idle' }) : tail }))
  let given = false
  on('http.fetch', (_, e: any) => {
    const body = JSON.parse(e.init.body)
    const items = !given && body.ask?.id === 'u9' ? [{ sessionId: 'S1', answer: { id: 'u9', value: 'yes, push to main' } }] : []
    if (items.length) given = true
    return { value: { status: 200, ok: true, headers: {}, text: JSON.stringify(items) } }
  })
  let submitted: any
  on('prompt.submit', (_, e: any) => { submitted = e; return { text: e.text } })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(3000)
  await clock.advance(3000)

  expect(submitted?.text).toBe('yes, push to main')
  expect(submitted?.origin?.asUser ?? submitted?.asUser).toBe(true)
})

test('a wait that is not a permission prompt shows no permission card', async ($, on) => {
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
  on('tool.check', () => ({ decision: 'ask' }))
  on('session.state', (_, e) => ({ status: e.status }))

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  // Auto mode settled this ask with no prompt; later the session waits on something else.
  await $.tool.check({ tool: 'Bash', input: { command: 'npm install' } } as any)
  await $.session.state({ status: 'waiting', waitingFor: 'sandbox request' })
  await clock.advance(3000)

  expect(sent.ask).toBe(null)
})
