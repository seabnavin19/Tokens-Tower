export type Step = { at: string; text: string }
export type Agent = { id: string; label: string; isDone: boolean; doing: string; at: number; recent?: Step[] }
export type Room = {
  sessionId: string
  name: string
  cwd: string
  status: string
  isSelf: boolean
  updatedAt: number
  agents: Agent[]
}
export type Reply = { at: number; text: string; from?: string }
// What a session waits on the person for: a question ending its reply, a popup, or a permission prompt.
export type AskQuestion = { question: string; header: string; options: string[]; multiSelect: boolean }
export type Ask = {
  id: string
  kind: 'reply' | 'popup' | 'permission'
  at: number
  text?: string
  full?: string // a reply's whole message, for reading in full
  questions?: AskQuestion[]
  tool?: string
  detail?: string
}

declare module 'claude-code' {
  interface PluginState {
    'tokens-tower': {
      rooms: Shaped<Room[]>
      replies: Shaped<Reply[]>
    }
  }
}
