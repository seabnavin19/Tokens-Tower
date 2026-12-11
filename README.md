# Token Towers

A Claude Code mod that turns every Claude Code session running on your machine into a floor of an office tower, live in your browser.

- Each session is a floor. The lights are on while it works and off while it waits.
- The main agent and its subagents sit at desks as Claude Code pixel avatars. Each one shows what it is doing (reading, writing, searching, running commands, researching, planning, delegating), and dozes when idle.
- Hover an agent and press **Ask** to ask that session for a progress update. Use the intercom on each floor to send it a message.
- Replies land on the dashboard, not in your chat.

## Install

At the prompt of a Claude Code terminal session:

```
/plugin install tokens-tower --marketplace seabnavin19/Tokens-Tower
```

Answer `y` to add the marketplace, then press Enter to install for your user.

From a shell:

```
claude plugin install tokens-tower --marketplace seabnavin19/Tokens-Tower
```

## Use

In any Claude Code session, run:

```
/tokens-tower
```

It opens the dashboard at `http://127.0.0.1:7788/?t=<key>` and prints the link too. The link keeps working: while any Claude session runs, it keeps the dashboard server up and restarts it if it stops.

Run `/tokens-tower off` to stop the server; it stays off in every session until you run `/tokens-tower` again.

## Answer from the tower

- When a session waits on you, its floor rings: a phone on the lead desk, a flashing light, and a "While you were out" slip.
- Multiple-choice popups and questions at the end of a reply are answered from the slip. Answering in the terminal or on the slip closes the other.
- A reply slip shows the question; "Read the whole message" opens everything Claude wrote before it on a full sheet.
- Permission prompts show what Claude wants to run, and you approve them in the terminal.

## Requirements

- Python 3 on your `PATH` (`python` on Windows, `python3` on macOS and Linux). It runs a small local server using the standard library only.
- Port 7788 free on your machine.

## Tokens and privacy

- Watching the tower costs no tokens. The mod reads session files on your disk every 3 seconds.
- Each **Ask** or intercom message is a prompt to the session you send it to, so it spends tokens there.
- The server listens on `127.0.0.1` only. Sending requires the key in the link, so other web pages cannot send messages to your sessions.

## License

MIT
