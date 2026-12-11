import type { Ask } from '../types'

type PopupInput = { questions: { question: string; header: string; options: { label: string }[]; multiSelect: boolean }[] }

// The question ending the agent's last reply, when nothing came after it.
export const replyQuestion = (tail: string): { id: string; text: string; full: string } | undefined => {
  for (const line of tail.split('\n').filter(Boolean).reverse()) {
    let row: any
    try { row = JSON.parse(line) } catch { continue }
    const content = row?.message?.content
    // The person spoke after the question (an interrupt, a new prompt): it is no longer waiting.
    const isToolResult = Array.isArray(content) && content.some((c: any) => c?.type === 'tool_result')
    if (row?.type === 'user' && !isToolResult) return undefined
    if (row?.type !== 'assistant' || !Array.isArray(content) || !content.length) continue
    const last = content[content.length - 1]
    if (last?.type !== 'text') return undefined
    // Agents often add a closing remark after their questions: show from the first paragraph that asks, on.
    // ponytail: a "?" ending a line inside a code block counts too; skip fenced blocks if that misfires
    const paras = String(last.text).trim().split(/\n\s*\n/)
    const first = paras.findIndex(p => /\?[*_)"'`]*\s*$/m.test(p))
    if (first < 0) return undefined
    return { id: String(row.uuid ?? row.timestamp ?? ''), text: paras.slice(first).join('\n\n').trim().slice(0, 800), full: String(last.text).trim().slice(0, 8000) }
  }
  return undefined
}

export const popupAsk = (id: string, input: PopupInput): Ask => ({
  id,
  kind: 'popup',
  at: Date.now(),
  questions: input.questions.map(q => ({
    question: q.question,
    header: q.header,
    options: q.options.map(o => o.label),
    multiSelect: !!q.multiSelect,
  })),
})

// The AskUserQuestion result: answers keyed by question text, a typed "Other" passed through as given.
export const popupResult = <T extends PopupInput>(input: T, value: Record<string, string>) => ({
  questions: input.questions,
  answers: Object.fromEntries(input.questions.map(q => [q.question, String(value[q.question] ?? '')])),
})

export const permissionAsk = (tool: string, input: unknown): Ask => {
  const i = (input ?? {}) as Record<string, unknown>
  const raw = [i.command, i.file_path, i.url, i.pattern, i.path].find(v => typeof v === 'string') as string | undefined
  const detail = (raw ?? '').slice(0, 200)
  return { id: `perm-${tool}-${detail}`, kind: 'permission', at: Date.now(), tool, detail }
}
