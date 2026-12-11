# Read the whole message behind a question

**Why:** when an agent ends its reply with a question, the slip shows only the paragraphs from the first `?` on, capped at 800 characters. The explanation before the question (the options, the findings) is lost, so you answer without knowing what's being asked.

**Goal:** from a reply slip, open Claude's whole last message and read it, then answer on the slip.
**Non-goals:** markdown rendering; popup (AskUserQuestion) option descriptions (my call: separate change); permission slips.
**Anti-goal:** the slip growing so tall the answer box scrolls out of view.

## Approaches
- **Expand in place:** a link unfolds the full text inside the 290px slip. Long messages become a narrow scroll that buries the answer box. Not chosen.
- **Open as a letter** (picked): a button opens a dialog with the full text on a wide paper sheet; closing returns to the slip untouched.

## Design
- `replyQuestion` also returns `full`: the whole last text, trimmed, capped at 8000 characters. `Ask` gets `full?: string`. The server passes asks through as-is, so no server change.
- The reply slip keeps its short excerpt. When `full` is longer than the excerpt, it adds a "Read the whole message" button under it.
- The button opens a new `<dialog id="letter">`, styled like the paper memos: header "<room name> wrote", the text in `white-space: pre-wrap` set with `textContent` (no HTML from the transcript), scrolls within `min(70vh, …)`, a "Back to the slip" close button. Esc and a backdrop click close it too.
- Test: `replyQuestion` on a message with intro paragraphs + a question returns the excerpt as before and `full` with the intro.
