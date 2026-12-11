# Read the Whole Message Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** A reply slip can open Claude's whole last message in a letter dialog.

**Architecture:** `replyQuestion` returns the full text next to the excerpt; `register.tsx` puts it on the `Ask` as `full`; the dashboard adds a button on the reply slip that opens a new `<dialog id="letter">`.

**Tech Stack:** Claude Code mod (TypeScript, `claude-code/testing`, run with `claude plugin test .`), plain HTML/CSS/JS in `web/index.html`.

**Spec:** `docs/superpowers/specs/2026-12-11-read-whole-message-design.md`

## Global Constraints

- `full` is the whole last text, trimmed, capped at 8000 characters.
- Text goes into the page with `textContent` only, never `innerHTML`.
- No markdown rendering. Popup and permission slips unchanged.
- Version 0.3.4.

## Review Focus

- A message that is only the question: `full` equals the excerpt, so no button appears (slip looks as today).
- A message over 8000 characters: `full` is cut at 8000, no crash.
- Opening the letter, then the slip is re-rendered by the 3s poll with the same ask id: the dialog stays open and the slip keeps typed text (slip rebuilds only on id change — keep it that way).
- Transcript text containing `<script>` or HTML: shown literally.
- Esc, the close button, and a backdrop click each close the letter.

---

### Task 1: Carry the full message on the reply ask

**Files:**
- Modify: `hooks/questions.ts:6-25`, `types/index.d.ts:15-23`, `hooks/register.tsx:136-137`
- Test: `hooks/questions.test.ts`

**Interfaces:**
- Produces: `replyQuestion(tail: string): { id: string; text: string; full: string } | undefined`; `Ask.full?: string` (set only for `kind: 'reply'`).

- [ ] **Step 1: Write the failing tests** in `hooks/questions.test.ts`:
  - `'replyQuestion keeps the whole message'`: text `'I found two ways.\n\nA is fast, B is safe.\n\nWhich one?'` → `toEqual({ id: 'u8', text: 'Which one?', full: 'I found two ways.\n\nA is fast, B is safe.\n\nWhich one?' })`.
  - `'replyQuestion caps the whole message'`: text `'x'.repeat(9000) + '\n\nOk?'` → `replyQuestion(...)!.full.length` is `8000`.
  - Update the two existing `toEqual` assertions to include `full` (`'Done.\n\nWant me to push?'` and the u7 input text).

- [ ] **Step 2: Run `claude plugin test .`** — the new and updated tests fail (no `full`).

- [ ] **Step 3: Implement.** In `replyQuestion`, return `full: String(last.text).trim().slice(0, 8000)`. Add `full?: string` to `Ask`. In `register.tsx:137` pass `full: q.full` on the reply ask.

- [ ] **Step 4: Run `claude plugin test .`** — all tests pass (19).

- [ ] **Step 5: Commit**

```bash
git add hooks/questions.ts hooks/questions.test.ts hooks/register.tsx types/index.d.ts
git commit -m "Carry the whole message on a reply question"
```

### Task 2: The letter dialog

**Files:**
- Modify: `web/index.html` (CSS near `#peek`, markup after `#peek`, `drawSlip` reply branch at ~430), `.claude-plugin/plugin.json` (version `0.3.4`), `README.md` (one line under the questions feature)

**Interfaces:**
- Consumes: `ask.full` from Task 1.
- Produces: `openLetter(name: string, text: string): void`.

- [ ] **Step 1: Markup.** After `#peek` add `<dialog id="letter" aria-labelledby="letter-title">` holding an `<h2 id="letter-title">`, a `<div class="letter-body" id="letter-body">`, and `<form method="dialog"><button>Back to the slip</button></form>`.

- [ ] **Step 2: Style.** Paper sheet in the memo look (`var(--paper)`, `var(--ink)`, `border-left: 6px solid var(--lamp)`, slight rotate), width `min(720px, 94vw)`; `.letter-body` has `white-space: pre-wrap; overflow-wrap: anywhere; max-height: min(70vh, 640px); overflow: auto; font: 15px/1.6 var(--text)`. Backdrop like `#peek::backdrop`. Respects the existing reduced-motion rule.

- [ ] **Step 3: Script.** `openLetter(name, text)` sets title `` `${name} wrote` `` and body via `textContent`, then `showModal()`. Backdrop close: `letter.onclick = e => { if (e.target === letter) letter.close() }`. In the `ask.kind === 'reply'` branch of `drawSlip`, after the `.q` paragraph: if `ask.full && ask.full.length > ask.text.length`, append `el('button', 'more', 'Read the whole message')` with `type = 'button'` (it sits inside the slip form) and `onclick = () => openLetter(r.name, ask.full)`. Style `.slip .more` as a text link in `#8c2f45`, underlined, no fill.

- [ ] **Step 4: Verify in the browser.** Run `/tokens-tower`, end a session turn with intro paragraphs then a question. Check: the button shows; the letter shows the intro; `<b>x</b>` in the message appears literally; Esc, the button and a backdrop click close it; typed answer text on the slip survives open/close and a poll. A turn that is only a question shows no button.

- [ ] **Step 5: Commit**

```bash
git add web/index.html .claude-plugin/plugin.json README.md docs/superpowers
git commit -m "Read the whole message behind a question"
```
