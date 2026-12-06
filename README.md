# Murder at Mothwick Manor 🕯️🔪

A party game for 6–16 players: the TV is the board, phones are the controllers. Lord Mothwick is dead, the doors are locked, and a few of the guests are secretly Killers. Every night the Killers murder someone. Every day the survivors argue it out, face to face, and vote one guest into the cellar. Full design: [docs/DESIGN.md](docs/DESIGN.md).

It is a hidden-role game in the tradition of the parlour games Mafia and Werewolf, with two helpers on the Guests' side (an Inspector and a Doctor) and, at some table sizes, a Mastermind among the Killers. The phones only handle what has to be secret: roles, night picks and ballots. The game itself is the talking.

## Run it

```sh
npm install
npm run dev
```

Open the address Vite prints with `/host` on the end (for example `http://localhost:5173/host`) on the screen everyone can see. Phones on the same wifi scan the QR code, or go to the address shown and type the room code. The first guest to join can start the game from their phone once six are in. While they wait, guests pick a character from a menu of sixteen (one guest each) and draw its face; the character is only a costume, and secret roles are dealt at random when the game starts.

Before a room's first game the TV plays a one-minute how-to-play intro. Skip it from the TV or the first guest's phone, or untick **Explain the rules first** in the lobby.

The TV plays music and sound effects, all synthesized in the browser. Browsers stay silent until someone clicks or presses a key on the page, so click the TV window once. The Music and Effects switches are in its bottom-right corner.

To try it alone, open several phone tabs with a different `?seat=` number each, e.g. `http://localhost:5173/?seat=2`. Each seat number is a separate guest.

For a single-process build: `npm run build && npm start`, then open `http://localhost:3001/host`. Set `PUBLIC_URL` if phones reach the game at a different address than the TV does, and `PORT` to change the port.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Game server (port 3001) and client dev server (port 5173) together |
| `npm test` | Engine rules tests and server tests that play full games over real sockets |
| `npm run typecheck` | Type-check every package |
| `npm run sim` | Win rates per player count with the current balance table |
| `npm run sweep` | Search for balanced settings per player count (slow) |
| `npm run report` | Playtest report from the gameplay recordings in `recordings/` |

## Playtesting with bots

You can test the game alone: practice bots fill the empty seats.

1. `npm run dev`, then open the address it prints with `/host` on the end. That window is the TV.
2. Join as yourself: scan the QR code with your phone, or open the join address in a second browser window.
3. On the TV, press **Add a practice bot** (or **Fill to 6 with bots**) until the manor is as full as you want, then start.
4. Play. Bots make night picks, vote, and heckle each other in the Parlour (their accusations show as speech bubbles on the TV). The discussion clock is three minutes; when you have heard enough, press **call the vote** on your phone (or the TV).
5. If anything is confusing, slow or unfair, tap **🚩 Flag this moment** on your phone. When the game ends, rate it.
6. `npm run report` prints what happened in every recorded game, and a list of signals: where you ran out of time, what the game refused to let you do, how long you sat eliminated, and what you flagged.

What bots can and can't do: bots are scaffolding for beta testing, since the real game is argued out loud and a bot cannot hear. A bot sees what a phone in its seat would see, plus what the server calls the bot table: a faint, noisy read of who came across as shifty in each discussion, and the role claims bots make to each other (an Inspector bot that finds a Killer says so, in a speech bubble on the TV, and the other bots mostly believe it). Both stand in for table talk, and both are tuned so that games full of bots are won by each side about half the time, like the balance simulator. Nothing a person says or does in the Parlour moves the bots: the discussion happens out loud, with no phone input, and they cannot hear your brilliant speech. So do not judge the game by whether the bots believed you. Bots are also more honest than people: a bot that claims to be the Inspector always is one.

Every game is recorded to `recordings/` (one `.jsonl` file per room, kept out of git because it holds names and secret roles). Set `RECORDINGS=off` to stop recording, or `RECORDINGS=/some/folder` to move it.

## Layout

| Package | Role |
|---|---|
| `packages/engine` | The rules as a pure, deterministic state machine, plus the per-viewer filter that keeps secrets secret |
| `packages/sim` | Bots and the Monte Carlo balance simulator |
| `packages/server` | Rooms, room codes, seats that survive a refresh, phase timers. Sends each device only its own view. Also the practice bots, the gameplay recorder and the playtest report |
| `packages/client` | React app: `/host` is the TV, `/` is the phone. Music and sound effects are synthesized in `audio.ts` |

## Status

Built: the rules engine (night roles, the parlour, the cellar vote), the balance simulator, networking with a lobby, the TV and phone screens (drawn avatars, role card, night picks, read-out ballots, the cellar reveal), practice bots with gameplay recording, the how-to-play intro, and music and sound effects. Still to come: playtests with a full room of people, the optional AI host, awards and accessibility polish. The balance table, what the simulator found and the playtest log are in the design doc.
