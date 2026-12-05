# The Great Bake Betrayal 🍰🥚

A party game for 6–16 players: the TV is the board, phones are the controllers. Faithful Bakers build a prize pot together while secret Bad Eggs sabotage the bakes and spoil a baker each night. Full design: [docs/DESIGN.md](docs/DESIGN.md).

## Run it

```sh
npm install
npm run dev
```

Open the address Vite prints with `/host` on the end (for example `http://localhost:5173/host`) on the screen everyone can see. Phones on the same wifi scan the QR code, or go to the address shown and type the room code. The first baker to join can start the game from their phone once six are in.

To try it alone, open several phone tabs with a different `?seat=` number each, e.g. `http://localhost:5173/?seat=2`. Each seat number is a separate baker.

For a single-process build: `npm run build && npm start`, then open `http://localhost:3001/host`. Set `PUBLIC_URL` if phones reach the game at a different address than the TV does, and `PORT` to change the port.

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Game server (port 3001) and client dev server (port 5173) together |
| `npm test` | Engine rules tests and server tests that play full games over real sockets |
| `npm run typecheck` | Type-check every package |
| `npm run sim` | Win rates per player count with the current balance table |
| `npm run sweep` | Search for balanced settings per player count (slow) |

## Layout

| Package | Role |
|---|---|
| `packages/engine` | The rules as a pure, deterministic state machine, plus the per-viewer filter that keeps secrets secret |
| `packages/sim` | Bots and the Monte Carlo balance simulator |
| `packages/server` | Rooms, room codes, seats that survive a refresh, phase timers. Sends each device only its own view |
| `packages/client` | React app: `/host` is the TV, `/` is the phone |

## Status

Phases 1 to 3 of the build plan are done: the rules engine, the simulator, networking with a lobby, and the TV and phone screens (drawn pastry avatars, role card, Kitchen Table with pointed whisks, read-out ballots, the oven reveal). Still to come: the other bake challenges (Phase 4), the optional AI host (Phase 5), and sound, awards and accessibility polish (Phase 6). The balance table and what the simulator found are in the design doc.
