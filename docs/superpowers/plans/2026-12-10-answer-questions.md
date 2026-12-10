# Answer agents from the tower: implementation plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A floor whose session is waiting on the person shows a question card. The person answers reply-end questions and popups from the dashboard, sees permission prompts (approved in the terminal), and in the peek view is told the screen is private.

**Architecture:** Each session's mod reports its own pending question (`ask`) with every snapshot. The server keeps one ask per session and queues answers back only to that session. The mod resolves a waiting AskUserQuestion hook with the answer, or submits a reply-end answer as a prompt. The page renders asks on floor plates.

**Tech Stack:** a Claude Code mod (TypeScript hooks, `claude-code` API, `claude-code/testing`), a Python 3 stdlib server, and a plain HTML/JS page.

**Spec:** `docs/superpowers/specs/2026-12-10-answer-questions-design.md`

## Global Constraints

- Approach B: permission prompts are shown, never answered, from the dashboard.
- Copy, exact:
  - caught bubble: `Hey! Were you trying to be sneaky? This screen is private.`
  - permission card: `Approve it in the terminal`
  - after sending: `Sent`
- Answers reach only the session they are for. Messages keep going to other sessions (as in 0.2.3).
- Every write endpoint keeps the `X-Token` check.
- Bump `.claude-plugin/plugin.json` version to `0.3.0` before the final commit. Installed copies update only on a version change.
- No new dependencies: Python stdlib only, no npm packages.

## Review Focus

- **Popup answered in the terminal while the card is open.** The card disappears on the next snapshot, and a later dashboard answer for it is ignored, not submitted as a prompt. (Tasks 2 and 3.)
- **Popups with several questions, or multi-select.** Every question gets its own row. Multi-select answers are comma-joined labels, like the engine's own. (Tasks 2 and 4.)
- **A reply question already answered.** It does not come back once the answer is submitted, even before the session turns busy. (Task 3.)
- **A typed "Other" answer to a popup.** It is passed through as the answer text. (Task 2.)
- **Two sessions waiting at once.** Each floor shows its own card. One session's snapshot never erases the other's ask. (Task 1.)

---

## File Structure

- `web/server.py`: adds the per-session `asks` map, `/api/answer`, and answer routing.
- `web/test_server.py` (new): a stdlib self-check of the server's routing.
- `hooks/questions.ts` (new): pure helpers that build asks and popup results.
- `hooks/questions.test.ts` (new): tests for those helpers.
- `hooks/register.tsx`: detection hooks, the pending ask, and answer handling.
- `types/index.d.ts`: the `Ask` and `AskQuestion` types.
- `web/index.html`: the question card, the ringing floor, and the caught bubble.
- `README.md`, `.claude-plugin/plugin.json`: docs and the version.

### Task 1: Server keeps asks per session and routes answers to their own session

**Files:** Modify `web/server.py`. Create `web/test_server.py`.

**Interfaces:**
- Produces:
  - `POST /api/snapshot` body may carry `ask: Ask | null` and `self: string`.
    - `ask` sets or clears `asks[self]`.
    - `state["asks"]` is a `{sessionId: Ask}` dict, served by `GET /api/state`.
  - `POST /api/answer` takes `{sessionId, id, value}`. It queues `{sessionId, answer: {id, value}}`, needs `X-Token`, and returns 400 without `sessionId` or `id`.
  - A snapshot's response list holds:
    - messages (items without `answer`) whose `sessionId != self`;
    - answers whose `sessionId == self`.
    - Each item is handed out once.

- [ ] **Step 1: Write `web/test_server.py`.** It starts `server.py` on port 7801 with key `K` (`subprocess.Popen`), waits until the port answers, and asserts:
  - an answer for A posted to `/api/answer` is not in B's snapshot response, and is in A's;
  - a message for A posted to `/api/send` is in B's response and not in A's;
  - after A's snapshot with `ask={"id":"q1","kind":"reply","text":"Push?"}`, B's snapshot with `ask=null` leaves `GET /api/state` `asks == {"A": {...q1}}`, with B absent;
  - A's snapshot with `ask=null` removes A from `asks`;
  - `/api/answer` without the token returns 403, and without `id` returns 400.

  It ends with the server terminated in `finally`.
- [ ] **Step 2:** Run `python web/test_server.py`. Expected: it fails at the first answer assertion with a 404.
- [ ] **Step 3: Implement it in `server.py`.**
  - The module-level `asks = {}` lives inside `state` as `state["asks"]`.
  - Snapshot handling pops `self` and `ask`. It sets `asks[self] = ask` when `ask` is truthy, else `asks.pop(self, None)`. It keeps the existing reply merge.
  - Routing splits `outbox` by the two rules above.
- [ ] **Step 4:** Run `python web/test_server.py`. Expected: `ok`, exit 0.
- [ ] **Step 5:** Commit: `git add web/server.py web/test_server.py && git commit -m "Server: per-session asks, answers routed to their own session"`

### Task 2: Pure helpers for asks and popup answers

**Files:** Create `hooks/questions.ts` and `hooks/questions.test.ts`. Modify `types/index.d.ts`.

**Interfaces:**
- Produces, in `types/index.d.ts`:
  - `export type AskQuestion = { question: string; header: string; options: string[]; multiSelect: boolean }`
  - `export type Ask = { id: string; kind: 'reply' | 'popup' | 'permission'; at: number; text?: string; questions?: AskQuestion[]; tool?: string; detail?: string }`
  - `Room` gains nothing. Asks travel beside the rooms.
- Produces, in `hooks/questions.ts`:
  - `replyQuestion(tail: string): { id: string; text: string } | undefined`
    - It looks at the last assistant transcript row with content.
    - It returns that row's last text paragraph when it is the row's last part, no `tool_use` follows it, and the paragraph's trimmed text ends with `?`.
    - `id` is the row's `uuid`, or its `timestamp` when there is no `uuid`. `text` is cut to 400 characters.
  - `popupAsk(id: string, input: { questions: { question: string; header: string; options: { label: string }[]; multiSelect: boolean }[] }): Ask` with kind `'popup'`.
  - `popupResult(input, value: Record<string, string>): { questions: typeof input.questions; answers: Record<string, string> }`
    - Answers are keyed by question text.
    - Multi-select values arrive already comma-joined from the page.
  - `permissionAsk(tool: string, input: unknown): Ask` with kind `'permission'`.
    - `detail` is the first of `command`, `file_path`, `url`, `pattern` or `path`, cut to 200 characters, else `''`.
    - `id` is `` `perm-${tool}-${detail}` ``.

- [ ] **Step 1: Write `hooks/questions.test.ts`** with `test`/`expect` from `claude-code/testing`:
  - **`replyQuestion finds a closing question`:** a tail whose last assistant row is text `"Done.\n\nWant me to push?"` gives `{ text: 'Want me to push?' }`, with `id` equal to the row uuid.
  - **`replyQuestion ignores a question followed by a tool call`:** the row is text ending in `?` then a `tool_use`, and the result is `undefined`.
  - **`replyQuestion ignores a statement`:** the last text is `"All set."`, and the result is `undefined`.
  - **`popupResult keys answers by question and passes typed text`:** two questions, with values `{ 'Ship it?': 'Yes', 'Which branch?': 'my own text' }`. The result's `answers` equals that object, and `questions` is the input's.
  - **`permissionAsk names the command`:** `permissionAsk('Bash', { command: 'npm install' })` gives `kind: 'permission'`, `tool: 'Bash'`, `detail: 'npm install'`.
- [ ] **Step 2:** Run `claude plugin test .`. Expected: it fails because `hooks/questions.ts` doesn't exist.
- [ ] **Step 3:** Implement the four functions and add the types.
- [ ] **Step 4:** Run `claude plugin test .`. Expected: all five pass.
- [ ] **Step 5:** Commit: `git add hooks/questions.ts hooks/questions.test.ts types/index.d.ts && git commit -m "Helpers: build asks and popup answers"`

### Task 3: The mod detects, reports and answers

**Files:** Modify `hooks/register.tsx`.

**Interfaces:**
- Consumes: Task 2's helpers and types, and Task 1's snapshot and answer contract.
- Produces: each snapshot body carries `ask: Ask | null`. An answer item `{ answer: { id, value } }` is handled in this session.

- [ ] **Step 1: Write the test `a popup answered from the dashboard closes with that answer`** in `hooks/register.test.ts`:
  - Mock `http.fetch` so the snapshot response is `[{ sessionId: <id>, answer: { id: 'tu1', value: { 'Ship it?': 'Yes' } } }]`.
  - Mock `tool.call` for AskUserQuestion so it never resolves (the terminal dialog left open).
  - Raise `$.tool.call({ tool: 'AskUserQuestion', tool_use_id: 'tu1', questions: [...] })`, then advance the clock 3 s.
  - Assert the call resolves with `result.answers` equal to `{ 'Ship it?': 'Yes' }`.
- [ ] **Step 2:** Run `claude plugin test .`. Expected: it fails (the call never resolves).
- [ ] **Step 3: Implement it in `register.tsx`.**
  - **Module state:**
    - `let pending: Ask | undefined`;
    - `const waiters = new Map<string, (v: Record<string, string>) => void>()`;
    - `const answered = new Set<string>()`.
  - **`on('tool.call', { tool: 'AskUserQuestion' })`:**
    - Set `pending = popupAsk(e.tool_use_id ?? crypto.randomUUID(), e)`.
    - Race `next(e)` against a promise registered in `waiters` under that id.
    - If the dashboard wins, return `{ result: popupResult(e, value) }`. Returning with `next` pending aborts the dialog.
    - In `finally`, clear `pending` (when its id still matches) and delete the waiter.
    - If the hook throws before calling `next`, it falls back to `next(e)`, so the terminal dialog always works.
  - **`on('tool.check')`:**
    - `const r = await next(e)`.
    - If `r.decision === 'ask'` and the tool isn't `AskUserQuestion`, set `pending = permissionAsk(e.tool, e.input)`.
    - Return `r`.
  - **`on('session.state')`:** when `e.status !== 'waiting'` and `pending?.kind === 'permission'`, clear `pending`. Then return `next(e)`.
  - **In `scan`, for the room whose `sessionId === me`:**
    - The ask is `pending`. If there is none, and the room's status is `idle`, it is `replyQuestion(mainTail)` as kind `'reply'`, unless its id is in `answered`.
    - Send it as `ask` in the snapshot body, else `null`.
  - **In `pushToWeb`, for an item with `answer`:**
    - With a waiter for `answer.id`, resolve it.
    - Else, if `answer.id` is the current reply ask's id, add it to `answered` and call `$.prompt.submit({ text: String(answer.value) })`.
    - Otherwise ignore it: a popup already closed in the terminal.
    - Messages are handled as before.
- [ ] **Step 4:** Run `claude plugin test .`, `claude plugin validate .` and `tsc -p .` (or the scratch tsconfig). Expected: tests pass, `✔ Validation passed`, tsc exit 0.
- [ ] **Step 5:** Commit: `git add hooks && git commit -m "Mod: report what the session waits on, and answer popups and reply questions"`

### Task 4: The question card and the ringing floor

**Files:** Modify `web/index.html`.

**Interfaces:**
- Consumes: `state.asks[sessionId]: Ask`, and `POST /api/answer {sessionId, id, value}`, where `value` is a string for a reply or a `{question: answer}` object for a popup.

- [ ] **Step 1: Make a preview** at `scratchpad/preview/asks.html`: the page with mocked `fetch` (the pattern in `scratchpad/preview/peek.html`), with three floors whose asks are reply, popup (two questions, one multi-select) and permission (`Bash`, `npm install`).
- [ ] **Step 2: Implement it.**
  - **The floor:** when `asks[r.sessionId]` exists, the floor gets class `ringing`. That pulses the lights switch and shows a ☎ that shakes on the lead desk; a calm style applies with reduced motion.
  - **The card:** it replaces the intercom (`f.intercom.hidden = true`) and is reconciled in place by ask id, so typing survives polls.
    - reply: the question text, a textarea and `Send answer`;
    - popup: per question, its header and text, and one toggle button per option. A single-select pick sends that question's answer; multi-select toggles, then `Send answer`. There is also a textarea for your own words, which overrides the buttons for that question.
    - permission: `Wants to use {tool}: {detail}` and `Approve it in the terminal`, with no buttons.
  - **On send:** POST, then the card shows `Sent` until the ask disappears from the state.
- [ ] **Step 3: Verify.** `node --check` on the extracted script, then headless Edge screenshots of the preview: each card readable, the ringing floor visible, and nothing overlapping the room.
- [ ] **Step 4:** Commit: `git add web/index.html && git commit -m "Page: question cards on waiting floors"`

### Task 5: The caught bubble

**Files:** Modify `web/index.html`.

- [ ] **Step 1: Implement it.** A `.private` paper speech bubble inside `.shoulder`, above the mascot, with the text `Hey! Were you trying to be sneaky? This screen is private.` It is hidden until `#peek.caught`, then pops in with the `!`.
- [ ] **Step 2: Verify.** A headless Edge screenshot of `preview/peek.html` at virtual time 14000 shows the bubble fully inside the viewport at 1280×900 and at 390×844.
- [ ] **Step 3:** Commit: `git add web/index.html && git commit -m "Peek: the caught agent says its screen is private"`

### Task 6: Release

**Files:** Modify `.claude-plugin/plugin.json` and `README.md`.

- [ ] **Step 1:** Set the version to `0.3.0`. Add a README section, "Answer from the tower", with three lines: popups and reply questions are answered from the card; permission prompts are shown and approved in the terminal; answering in either place closes the other.
- [ ] **Step 2:** Run `python web/test_server.py`, `claude plugin test .` and `claude plugin validate .`. Expected: all pass.
- [ ] **Step 3:** Commit: `git commit -am "Release 0.3.0: answer agents from the tower"`. Push only after the person says so.
