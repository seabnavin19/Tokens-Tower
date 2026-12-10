# Off Switch Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** `/tokens-tower off` stops the dashboard server and keeps it stopped in every session until the next `/tokens-tower`.

**Architecture:** The `command.run` hook for `tokens-tower` branches on `e.args`. `off` sets the store's `dashboard` key to false (which the restart in `pushToWeb` already checks), then stops the server with the stop command the 403 path already uses, moved into one shared helper.

**Tech Stack:** Claude Code mod (TypeScript, `claude-code` API), tests with `claude-code/testing`, run with `claude plugin test .`.

**Spec:** `docs/superpowers/specs/2026-12-10-off-switch-design.md`

## Global Constraints

- Stop only a process whose command line matches `web?server.py` (Windows) / `web/server.py` (others) on port 7788, never anything else.
- Reply text, exactly: `Token Towers is off. Run /tokens-tower to turn it back on.`
- Any argument other than `off` behaves like bare `/tokens-tower`.
- Version 0.3.3 in `.claude-plugin/plugin.json`.

## Review Focus

- `off` with no server running: the stop finds nothing; it still clears the flag and gives the same reply, with no error. (Test below: the mock stop returns empty output.)
- `OFF` / ` off `: trim and lowercase the argument, so these work the same.
- `off`, then bare `/tokens-tower`: the flag is true again and the server starts (already covered by the existing start path, which sets `dashboard` to true).

---

### Task 1: `/tokens-tower off`

**Files:**
- Modify: `hooks/register.tsx` (the `command.run` hook for `tokens-tower`, and `$.command.register`'s description)
- Test: `hooks/register.test.ts`
- Modify: `README.md` (the Use section), `.claude-plugin/plugin.json` (version)

**Interfaces:**
- Produces: `stopServer($: any, isWin: boolean): Promise<boolean>` at module level in `register.tsx`. It returns true when it stopped a Token Towers server. The 403 path and `off` both call it.

- [ ] **Step 1: Write the failing test** `'/tokens-tower off clears the dashboard flag and stops the server'` in `hooks/register.test.ts`. Setup follows `startWithDeadServer`: store `{ token: 'K', dashboard: true }`, record `process.run` argv and return `{ value: { code: 0, stdout: '', stderr: '' } }`, then run `await $.command.run({ command: 'tokens-tower', args: 'off' })`. Assertions:

```ts
expect(r.text).toBe('Token Towers is off. Run /tokens-tower to turn it back on.')
expect(await $.store.get('dashboard')).toBeFalsy()
expect(ran.some(argv => argv.join(' ').includes('server.py'))).toBe(true)
expect(spawned.length).toBe(0) // after clock.advance(3000): no restart
```

Add the same test run with `args: ' OFF '`, asserting only the reply text.

- [ ] **Step 2: Run `claude plugin test .`**: the new tests fail, because `off` currently opens the dashboard.

- [ ] **Step 3: Implement.** Move the stop argv out of the 403 branch into `stopServer`. At the start of the command hook: `if (e.args.trim().toLowerCase() === 'off')`, run `$.store.set('dashboard', false)` first, then `stopServer`, then return the reply. Change the description to: `Open Token Towers in your browser (or "/tokens-tower off" to stop its server)`.

- [ ] **Step 4: Run `claude plugin test .`**: every test passes (17).

- [ ] **Step 5: Docs, version, commit.** In the README Use section, after the "keeps it up" paragraph, add: `` Run `/tokens-tower off` to stop the server; it stays off in every session until you run `/tokens-tower` again. `` Set plugin.json to `0.3.3`.

```bash
git add hooks/register.tsx hooks/register.test.ts README.md .claude-plugin/plugin.json docs/superpowers
git commit -m "Off switch: /tokens-tower off stops the server until the next /tokens-tower"
```
