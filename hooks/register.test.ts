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

test('a question rings even when a large prompt snapshot was written after it', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  mock.env(on, { USERPROFILE: 'C:/u', OS: 'Windows_NT' })
  on('session.id', () => ({ value: 'S1' }))
  on('command.register', () => ({ value: { command: 'tokens-tower' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  // Disk: the reply, then a 100 KB attachment row, as Claude Code writes after a turn.
  const file =
    JSON.stringify({ type: 'assistant', uuid: 'u10', timestamp: '2026-12-10T10:00:00.000Z', message: { content: [{ type: 'text', text: 'Want me to push?' }] } }) + '\n' +
    JSON.stringify({ type: 'attachment', attachment: { type: 'prompt_snapshot', systemPrompt: ['x'.repeat(100_000)] } }) + '\n'
  on('fs.list', (_, e: any) => ({ value: /[\\/]sessions$/.test(String(e.path)) ? [{ name: '1.json', kind: 'file' as const, size: 80, mtimeMs: 1, isLink: false }] : [] }))
  on('fs.stat', () => ({ value: { kind: 'file' as const, size: file.length, mtimeMs: 1, isLink: false } }))
  on('fs.read', (_, e: any) => {
    if (String(e.path).endsWith('1.json')) return { value: JSON.stringify({ sessionId: 'S1', cwd: 'C:/p', status: 'idle' }) }
    const at = e.options?.offset ?? e.offset ?? 0
    return { value: file.slice(at, at + (e.options?.length ?? e.length ?? file.length)) }
  })
  let sent: any
  on('http.fetch', (_, e: any) => {
    if (String(e.url).endsWith('/api/snapshot')) sent = JSON.parse(e.init.body)
    return { value: { status: 200, ok: true, headers: {}, text: '[]' } }
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(3000)

  expect(sent.ask?.id).toBe('u10')
})

test('after /clear the session reports as its new room', async ($, on) => {
  const clock = mock.clock(on)
  mock.store(on)
  mock.env(on, { USERPROFILE: 'C:/u', OS: 'Windows_NT' })
  // /clear gives the session a new id (a new transcript file); the session file follows it.
  let id = 'OLD'
  on('session.id', () => ({ value: id }))
  on('command.register', () => ({ value: { command: 'tokens-tower' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('fs.list', (_, e: any) => ({ value: /[\\/]sessions$/.test(String(e.path)) ? [{ name: '1.json', kind: 'file' as const, size: 80, mtimeMs: 1, isLink: false }] : [] }))
  on('fs.stat', () => ({ value: { kind: 'file' as const, size: 10, mtimeMs: 1, isLink: false } }))
  on('fs.read', (_, e: any) => ({ value: String(e.path).endsWith('1.json') ? JSON.stringify({ sessionId: id, cwd: 'C:/p', status: 'idle' }) : '' }))
  let sent: any
  on('http.fetch', (_, e: any) => {
    if (String(e.url).endsWith('/api/snapshot')) sent = JSON.parse(e.init.body)
    return { value: { status: 200, ok: true, headers: {}, text: '[]' } }
  })

  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  id = 'NEW'
  await clock.advance(3000)

  expect(sent.self).toBe('NEW')
  expect(sent.rooms[0].isSelf).toBe(true)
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

const startWithDeadServer = async ($: any, on: any, stored: Record<string, unknown>) => {
  const clock = mock.clock(on)
  mock.store(on, stored)
  mock.env(on, { USERPROFILE: 'C:/u', OS: 'Windows_NT' })
  on('session.id', () => ({ value: 'S1' }))
  on('command.register', () => ({ value: { command: 'tokens-tower' } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  // Nothing listens on the port: the session that ran the server has gone.
  on('http.fetch', () => ({ deny: 'connection refused' }))
  const spawned: string[][] = []
  on('process.spawn', async function* (_: any, e: any) { spawned.push([...e.argv]); return { value: { code: 0, signal: null } } })
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  await clock.advance(3000)
  return spawned
}

test('a session restarts the dashboard server once it has gone', async ($, on) => {
  const spawned = await startWithDeadServer($, on, { token: 'K', dashboard: true })
  expect(spawned.some(argv => argv.some(a => a.endsWith('server.py')) && argv.includes('K'))).toBe(true)
})

const runOff = async ($: any, on: any, args: string) => {
  const clock = mock.clock(on)
  mock.store(on, { token: 'K', dashboard: true })
  mock.env(on, { USERPROFILE: 'C:/u', OS: 'Windows_NT' })
  on('session.id', () => ({ value: 'S1' }))
  on('command.register', () => ({ value: { command: 'tokens-tower' } }))
  on('session.start', (_: any, e: any) => ({ cwd: e.cwd }))
  on('http.fetch', () => ({ deny: 'connection refused' }))
  const ran: string[][] = []
  on('process.run', (_: any, e: any) => { ran.push([...e.argv]); return { value: { code: 0, stdout: '', stderr: '' } } })
  const spawned: string[][] = []
  on('process.spawn', async function* (_: any, e: any) { spawned.push([...e.argv]); return { value: { code: 0, signal: null } } })
  on('ui.toast', () => ({ value: undefined }))
  await $.session.start({ cwd: '/', surface: 'terminal', isInteractive: true })
  const r: any = await $.command.run({ command: 'tokens-tower', args })
  await clock.advance(3000)
  return { r, ran, spawned }
}

test('/tokens-tower off clears the dashboard flag and stops the server', async ($, on) => {
  const { r, ran, spawned } = await runOff($, on, 'off')
  expect(r.text).toBe('Token Towers is off. Run /tokens-tower to turn it back on.')
  expect(ran.some(argv => argv.join(' ').includes('server.py'))).toBe(true)
  expect(spawned.length).toBe(0)
})

test('/tokens-tower OFF with spaces turns it off too', async ($, on) => {
  const { r } = await runOff($, on, ' OFF ')
  expect(r.text).toBe('Token Towers is off. Run /tokens-tower to turn it back on.')
})

test('no server is started for someone who never opened the dashboard', async ($, on) => {
  const spawned = await startWithDeadServer($, on, { token: 'K' })
  expect(spawned.length).toBe(0)
})
