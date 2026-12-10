# Off switch for Token Towers

**Why:** once `/tokens-tower` has run, every Claude session restarts the dashboard server whenever it is gone, so it never stays stopped. The person wants to turn it off.

**Goal:** `/tokens-tower off` stops the server and keeps it stopped, across every session, until the next `/tokens-tower`.
**Non-goals:** stopping on its own when no browser is watching; stopping the sessions' snapshot pushes (they fail at once with no server, which is fine).
**Anti-goal:** stopping anything on port 7788 that isn't a Token Towers server.

## Approaches
- **Manual `/tokens-tower off`** (picked): one command, predictable, smallest change.
- Auto-stop after ~10 minutes with no browser looking: nothing to remember, but it can go off while you're away. Not chosen.

## Design
- `command.run` for `tokens-tower` reads `e.args`. When it is `off`:
  1. Set `dashboard` to false in the store first, so no session restarts the server.
  2. Stop the server with the existing stop code (kills only a process running `web/server.py` on the port), moved into a helper both paths share.
  3. Reply: "Token Towers is off. Run /tokens-tower to turn it back on."
- Bare `/tokens-tower` works as now and sets `dashboard` back to true.
- Any other argument: treated as bare `/tokens-tower` (my call: no usage errors for one option).
- Command description mentions `off`. README gets one line. Version 0.3.3.
- Test: after `off`, the store holds false, the stop command ran, and a scan with no server starts nothing.
