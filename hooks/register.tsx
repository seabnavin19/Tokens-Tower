import { atom, read, update } from 'claude-code'
import type { Register } from 'claude-code'

import type { Agent, Ask, Reply, Room, Step } from '../types'

import { permissionAsk, popupAsk, popupResult, replyQuestion } from './questions'

const TAG = '[rooms]'
const rooms = atom({ plugin: 'tokens-tower', key: 'rooms' } as const, [], { shape: 'rooms-1' })
const replies = atom({ plugin: 'tokens-tower', key: 'replies' } as const, [], { shape: 'replies-1' })

const short = (s: string, n = 90) => {
  const one = s.replace(/\s+/g, ' ').trim()
  return one.length > n ? one.slice(0, n - 1) + '…' : one
}

// What an agent did lately, newest first, from the tail of its transcript.
const recentOf = (tail: string, n = 14): Step[] => {
  const out: Step[] = []
  for (const line of tail.split('\n').filter(Boolean).reverse()) {
    if (out.length >= n) break
    let row: any
    try { row = JSON.parse(line) } catch { continue }
    const content = row?.message?.content
    if (row?.type !== 'assistant' || !Array.isArray(content)) continue
    const at = typeof row.timestamp === 'string' ? row.timestamp : ''
    for (const part of [...content].reverse()) {
      if (out.length >= n) break
      if (part.type === 'tool_use') {
        const i = part.input ?? {}
        const arg = i.description ?? i.command ?? i.file_path ?? i.pattern ?? i.prompt ?? i.url ?? i.query ?? ''
        out.push({ at, text: short(`${part.name} ${typeof arg === 'string' ? arg : ''}`, 160) })
      } else if (part.type === 'text' && part.text?.trim()) out.push({ at, text: short(`says: ${part.text}`, 280) })
    }
  }
  return out
}

// What we ask a session; its reply starts with TAG so session.receive can catch it.
const askText = (agentLabel?: string) =>
  `${agentLabel ? `About your subagent "${agentLabel}": ` : ''}` +
  `What is your progress right now? Reply in 3-5 lines with SendMessage to the sender of this message, ` +
  `and your reply MUST begin with the exact text ${TAG}. Then carry on with your work.`

// When we last messaged a room (an ask or a typed message): a peer message soon after is taken as the answer,
// even when the other session forgot the tag.
// ponytail: any peer message in that window counts as a reply; match the sender if that misfires
let askedAt = 0

// What this session waits on the person for, as the dashboard shows it (module state: a reload forgets it).
let pending: Ask | undefined
// A popup open in the terminal, answered by whichever comes first: the terminal or the dashboard.
const waiters = new Map<string, (value: Record<string, string>) => void>()
// Reply questions already answered from the dashboard, so they are not asked again.
const answered = new Set<string>()
let replyAsk: Ask | undefined
// What this session waits on right now: a permission card shows only for a permission prompt.
let waitingFor: string | undefined

const PORT = 7788
// One key for the dashboard, shared by every session through the plugin's store, so any session's
// /tokens-tower link works with whichever session's server holds the port.
let web: { token: string } | undefined
const sharedToken = async ($: any): Promise<string> => {
  const held = await $.store.get('token', { isVersioned: true })
  if (typeof held.value === 'string') return held.value
  const fresh = crypto.randomUUID()
  const { isSet } = await $.store.set('token', fresh, { ifVersion: held.version })
  return isSet ? fresh : String(await $.store.get('token'))
}

// The dashboard server. Whichever session started it owns the process, so when that session ends the
// server goes too; every session then restarts it (same key, so open links keep working), but only for
// someone who has opened the dashboard with /tokens-tower ('dashboard' in the store).
let lastStart = 0
const startServer = async ($: any, token: string) => {
  lastStart = Date.now()
  const isWin = (await $.env.get('OS')) === 'Windows_NT'
  const server = $.process.spawn({ argv: [isWin ? 'python' : 'python3', `${$.plugin.root}/web/server.py`, String(PORT), token] })
  void (async () => {
    let err = ''
    for await (const { stream, text } of server) if (stream === 'stderr') err += text
    if (err && !/in use|10048/i.test(err)) $.ui.toast(`Token Towers server stopped: ${err.trim().split('\n').at(-1)}`)
  })().catch((e: unknown) => $.ui.toast(`Token Towers server failed: ${e}`))
}

// Stops the Token Towers server on the port: only a process running web/server.py, never anything else.
// True when it stopped one.
const stopServer = async ($: any, isWin: boolean): Promise<boolean> => {
  const stop = isWin
    ? ['powershell', '-NoProfile', '-Command',
       `Get-NetTCPConnection -LocalPort ${PORT} -State Listen -ErrorAction SilentlyContinue | ForEach-Object { ` +
       `$p = Get-CimInstance Win32_Process -Filter "ProcessId=$($_.OwningProcess)"; ` +
       `if ($p.CommandLine -like '*web?server.py*') { Stop-Process -Id $p.ProcessId -Force; 'stopped' } }`]
    : ['sh', '-c', `for p in $(lsof -ti tcp:${PORT} -sTCP:LISTEN); do ps -o command= -p $p | grep -q 'web/server.py' && kill $p && echo stopped; done`]
  const out = await $.process.run(stop).then((r: any) => r.stdout, () => '')
  return out.includes('stopped')
}

export const register: Register = on => {
  on('session.start', async ($, e, next) => {
    const base =
      (await $.env.get('CLAUDE_CONFIG_DIR')) ??
      `${(await $.env.get('USERPROFILE')) ?? (await $.env.get('HOME'))}/.claude`
    // /clear (or /resume) gives this session a new id, and with it a new room: look it up on every scan.
    let me = await $.session.id()

    // A turn can end with a prompt snapshot over 100 KB written after the reply: when the window holds
    // no reply at all, look further back once.
    const tail = async (path: string, window = 64 * 1024): Promise<{ text: string; at: number } | undefined> => {
      try {
        const { size, mtimeMs } = await $.fs.stat(path)
        const offset = Math.max(0, size - window)
        const text = await $.fs.read(path, { offset, length: size - offset })
        if (offset > 0 && window < 1 << 20 && !text.includes('"type":"assistant"')) return tail(path, 1 << 20)
        return { text, at: mtimeMs }
      } catch {
        return undefined
      }
    }

    const scan = async () => {
      me = await $.session.id()
      const found: Room[] = []
      const entries = await $.fs.list(`${base}/sessions`).catch(() => [])
      for (const f of entries) {
        if (!f.name.endsWith('.json')) continue
        let s: any
        try { s = JSON.parse(await $.fs.read(`${base}/sessions/${f.name}`)) } catch { continue }
        if (!s?.sessionId) continue
        const dir = `${base}/projects/${String(s.cwd).replace(/[^a-zA-Z0-9]/g, '-')}`
        const agents: Agent[] = []
        const main = await tail(`${dir}/${s.sessionId}.jsonl`)
        const mainSteps = main ? recentOf(main.text) : []
        if (s.sessionId === me) {
          const q = s.status === 'idle' && main ? replyQuestion(main.text) : undefined
          replyAsk = q && !answered.has(q.id) ? { id: q.id, kind: 'reply', at: main!.at, text: q.text, full: q.full } : undefined
        }
        agents.push({ id: 'main', label: 'main', isDone: false, doing: main ? mainSteps[0]?.text ?? 'starting…' : 'no transcript', at: main?.at ?? 0, recent: mainSteps })
        const subDir = `${dir}/${s.sessionId}/subagents`
        for (const sf of await $.fs.list(subDir).catch(() => [])) {
          if (!sf.name.endsWith('.meta.json')) continue
          let meta: any
          try { meta = JSON.parse(await $.fs.read(`${subDir}/${sf.name}`)) } catch { continue }
          const id = sf.name.replace('.meta.json', '')
          const t = await tail(`${subDir}/${id}.jsonl`)
          const steps = t ? recentOf(t.text) : []
          agents.push({
            id,
            label: `${meta.agentType ?? 'agent'}: ${meta.description ?? id}`,
            isDone: !!meta.finished,
            doing: meta.finished ? 'finished' : steps[0]?.text ?? '…',
            at: t?.at ?? 0,
            recent: steps,
          })
        }
        // ponytail: finished subagents pile up over a long session; show only the last 5 of them
        const done = agents.filter(a => a.isDone).slice(-5)
        found.push({
          sessionId: s.sessionId,
          name: s.name ?? s.sessionId.slice(0, 8),
          cwd: s.cwd,
          status: s.status ?? '?',
          isSelf: s.sessionId === me,
          updatedAt: s.updatedAt ?? 0,
          agents: [...agents.filter(a => !a.isDone), ...done],
        })
      }
      found.sort((a, b) => b.updatedAt - a.updatedAt)
      await update($, rooms, () => found)
      if (web) await pushToWeb(found)
    }

    // Hand the browser the snapshot; take back what it queued and send it.
    const pushToWeb = async (found: Room[]) => {
      const res = await $.http
        .fetch(`http://127.0.0.1:${PORT}/api/snapshot`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json', 'X-Token': web!.token },
          body: JSON.stringify({ rooms: found, replies: await read($, replies), at: Date.now(), self: me, ask: (pending?.kind === 'permission' && waitingFor !== 'permission prompt' ? undefined : pending) ?? replyAsk ?? null }),
          timeoutMs: 2000,
        })
        .catch(() => undefined)
      // No answer at all: the server is gone. Bring it back, at most every 10s across this session.
      // ponytail: several sessions may race to start it; the losers exit on 'address in use'
      if (!res && Date.now() - lastStart > 10_000 && (await $.store.get('dashboard'))) await startServer($, web!.token)
      if (!res?.ok) return
      const queued: { sessionId: string; text?: string; ask?: string; answer?: { id: string; value: unknown } }[] = JSON.parse(res.text)
      for (const q of queued) {
        if (q.answer) {
          // An answer from the dashboard, for this session: a waiting popup, else the reply question.
          const { id, value } = q.answer
          const waiter = waiters.get(id)
          if (waiter && value && typeof value === 'object') waiter(value as Record<string, string>)
          else if (replyAsk?.id === id && typeof value === 'string' && value.trim()) {
            answered.add(id)
            replyAsk = undefined
            await $.prompt.submit({ text: value, asUser: true })
          }
          continue
        }
        const room = found.find(r => r.sessionId === q.sessionId)
        if (!room || room.isSelf) continue
        const text = q.text ?? askText(q.ask || undefined)
        askedAt = Date.now()
        const r: any = await $.session.send({ to: { sessionId: q.sessionId }, text })
        $.ui.toast(r && 'deny' in r ? `Not sent: ${r.deny}` : `Sent to ${room.name} (from browser)`)
      }
    }

    await $.command.register({ name: 'tokens-tower', description: 'Open Token Towers in your browser: every Claude session as a room, with its agents ("/tokens-tower off" stops its server)' })
    // Every session feeds the dashboard when a server is up; with none, the push fails fast and is skipped.
    web = { token: await sharedToken($) }
    void scan()
    // ponytail: polls the disk every 3s; a file watch if this ever feels slow
    $.clock.every(3000, () => void scan())
    return next(e)
  })

  on('command.run', { command: 'tokens-tower' }, async ($, e) => {
    const isWin = (await $.env.get('OS')) === 'Windows_NT'
    if (e.args.trim().toLowerCase() === 'off') {
      // The flag first, so no session brings the server back once it is stopped.
      await $.store.set('dashboard', false)
      await stopServer($, isWin)
      return { text: 'Token Towers is off. Run /tokens-tower to turn it back on.' }
    }
    const token = (web ??= { token: await sharedToken($) }).token
    // From now on every session keeps the dashboard server running.
    await $.store.set('dashboard', true)
    // 404 means a server that knows our key (an empty send is refused after the key check); 403 one that does not.
    const probe = () => $.http
      .fetch(`http://127.0.0.1:${PORT}/api/send`, { method: 'POST', headers: { 'X-Token': token }, body: '{}', timeoutMs: 1500 })
      .then(r => r.status, () => 0)
    let status = await probe()
    if (status === 403) {
      // A Token Towers server we have no key for (an older version, or another copy of the mod): stop it, then start ours.
      if (!(await stopServer($, isWin)))
        return { text: `Port ${PORT} is held by a program that isn't a Token Towers server. Free the port, then run /tokens-tower again.` }
      for (let i = 0; i < 10 && status !== 0; i++) { await $.clock.sleep(300); status = await probe() }
    }
    if (status === 0) {
      await startServer($, token)
      for (let i = 0; i < 10 && status === 0; i++) { await $.clock.sleep(300); status = await probe() }
    }
    if (status === 403) return { text: `Another Token Towers server took port ${PORT} again. Run /tokens-tower once more.` }
    if (status === 0) return { text: `Token Towers could not start its server. Check that Python 3 is installed and port ${PORT} is free.` }
    const url = `http://127.0.0.1:${PORT}/?t=${token}`
    // Open the browser: Windows, then macOS, then Linux. The link is printed as well, in case none works.
    const opener = isWin ? ['rundll32', 'url.dll,FileProtocolHandler', url] : ['open', url]
    await $.process.run(opener).catch(() => $.process.run(['xdg-open', url])).catch(() => undefined)
    return { text: `Token Towers: ${url}` }
  })

  // A popup: the terminal dialog stays open, and the dashboard can answer it too; the first answer wins.
  on('tool.call', { tool: 'AskUserQuestion' }, async ($, e, next) => {
    const input = e as any
    const id: string = e.tool_use_id ?? crypto.randomUUID()
    pending = popupAsk(id, input)
    const fromDashboard = new Promise<Record<string, string>>(resolve => waiters.set(id, resolve))
    try {
      const won = await Promise.race([next(e).then(r => ({ r })), fromDashboard.then(value => ({ value }))])
      // Returning while the dialog is still pending closes it.
      return 'r' in won ? won.r : { result: popupResult(input, won.value) as any }
    } finally {
      waiters.delete(id)
      if (pending?.id === id) pending = undefined
    }
  }).catch(($, e, next) => (next.called ? undefined as any : next(e)))

  // A permission prompt: shown on the dashboard, answered only in the terminal.
  on('tool.check', async ($, e, next) => {
    const r = await next(e)
    if (r.decision === 'ask' && e.tool !== 'AskUserQuestion') pending = permissionAsk(e.tool, e.input)
    return r
  })
  on('session.state', async ($, e, next) => {
    waitingFor = e.status === 'waiting' ? e.waitingFor : undefined
    if (e.status !== 'waiting' && pending?.kind === 'permission') pending = undefined
    return next(e)
  })

  // Replies to our progress questions land in the dashboard, not in this conversation.
  on('session.receive', async ($, e, next) => {
    const tagged = e.text.includes(TAG)
    const isPeer = 'kind' in e.origin && e.origin.kind === 'peer'
    if (!tagged && !(isPeer && Date.now() - askedAt < 10 * 60_000)) return next(e)
    // The delivery may still carry the peer envelope: take its sender, keep only the body.
    const from = /from-name="([^"]*)"/.exec(e.text)?.[1]
    const body = /<cross-session-message[^>]*>([\s\S]*?)(<\/cross-session-message>|$)/.exec(e.text)?.[1] ?? e.text
    const text = body.replace(TAG, '').replace(/<\/?cross-session-message[^>]*>/g, '').trim()
    await update($, replies, list => [...list, { at: Date.now(), text, from } as Reply].slice(-20))
    $.ui.toast('Token Towers: a session replied')
    return { consumed: 'reply shown in Token Towers' }
  })
}
