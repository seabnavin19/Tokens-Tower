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

declare module 'claude-code' {
  interface PluginState {
    'token-towers': {
      rooms: Shaped<Room[]>
      replies: Shaped<Reply[]>
    }
  }
}
