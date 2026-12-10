# Answer agents from the tower, and the "this is private" line

Date: 2026-12-10. Status: proposed.

## Intent

When a Claude session is waiting on the person, the tower shows it on that floor. The person can answer from the dashboard without switching to the terminal. Separately, in the peek view, the agent that catches you says out loud that its screen is private.

## Goals

- Show every kind of "waiting on you" on the floor that is waiting:
  - a question at the end of a reply;
  - a multiple-choice popup (AskUserQuestion);
  - a permission prompt.
- Answer the first two from the dashboard.
- For permission prompts, show what is being asked (tool and command or path) and say to approve it in the terminal.
- When caught in the peek view, a speech bubble over the mascot says the screen is private.

## Non-goals

- Approving or denying permission prompts from the dashboard (approach B, chosen over A).
- Subagent questions: subagents can't ask the person, so questions belong to a floor's lead desk.

## Anti-goals

- The terminal popup and the dashboard disagreeing: one answered while the other stays open.
- An answer arriving in the session as a message "from another Claude session" instead of as the person's own reply.
- A floor shown as waiting after it has been answered.

## Approaches considered

- **A.** Answer everything, permission prompts included. Rejected: anyone holding the dashboard link could approve commands in any session, and the terminal prompt would vanish.
- **B (chosen).** Answer reply-end questions and popups. Show permission prompts, approved in the terminal.
- **C.** Alerts only. Rejected: it doesn't let the person answer.

## How

Each session's own mod reports the questions it is waiting on, and only that session's mod answers them.

1. **Detecting the questions**, in each session's mod:
   - *Reply-end question:* the session is idle and its last reply ends in a question. Read from the transcript, like the rest of the scan.
   - *Popup:* a `tool.call` hook on AskUserQuestion. It records the questions and options, and waits for either the terminal dialog (`next(e)`) or a dashboard answer.
     - If the dashboard answers first, the hook returns that answer as the tool's result, which closes the terminal dialog.
     - If the terminal answers first, the dashboard card clears.
   - *Permission prompt:* the `session.state` event says `waiting` / `permission prompt`. A `tool.check` hook that sees the verdict `ask` records which tool and input it is about. Both clear when the session stops waiting.
2. **Reporting:** each snapshot carries `self` and that session's pending question, or none. The server keeps one pending question per session, so other sessions' snapshots don't erase it.
3. **Answering:** the browser posts `{ sessionId, answer }`. The server queues answers per session and hands each one only to the session it is for. This is unlike messages, which another session delivers. That session's mod then:
   - for a popup, resolves the waiting hook with the answer;
   - for a reply-end question, submits the answer as a prompt with `$.prompt.submit`, so it arrives as the person's turn.
4. **Dashboard:**
   - A waiting floor rings: a ☎ on the lead desk and a pulsing floor light.
   - The floor plate shows a question card in place of the intercom:
     - the question text;
     - one button per popup option, plus a free-text box (the "Other" answer);
     - for reply-end questions, just the text box;
     - for permissions, the tool and its input with "Approve it in the terminal", and no buttons.
   - After sending, the card shows "Sent" until the session clears it.
5. **Caught line:** when the peek view's caught state fires, a paper speech bubble appears over the mascot: "Hey! Were you trying to be sneaky? This screen is private."

## Left to the builder

- Exact visuals of the ringing state and the card, following the tower's existing tokens.
- How a multi-select popup takes several choices: toggle buttons, then Send.
- Timeouts: a popup answered nowhere stays waiting, like the terminal does.
