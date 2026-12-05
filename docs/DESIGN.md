# THE GREAT BAKE BETRAYAL 🍰🥚 — Game Design & Build Plan

## Context
The `party-games` repo is empty. The goal is an original party game in the style of Jackbox: the TV is the board and phones are the controllers. It takes the social-deduction tension of *The Traitors* (hidden traitors, round tables, banishments, murders at night, a shared prize pot, and a final standoff) and puts it in a bright, silly competition-bakery theme. Decisions so far: **bakery-sabotage concept**, **6–16 players**, and an **optional AI host** with prewritten fallback content.

---

## 1. Core Pitch
Everyone is a contestant in a chaotic baking competition. Together the bakers earn **Dough** (the prize pot) by winning silly co-op baking challenges. A few players are secretly **Bad Eggs** 🥚. They wreck bakes in ways they can deny, and at night they **Spoil** one baker, which knocks that baker out of the competition. Each round ends with the **Kitchen Table**, where everyone accuses, defends, and votes to banish one player.
- **Faithful Bakers** win if the game ends with no Bad Eggs left. The Faithful **still at the table** split the pot.
- **Bad Eggs** win if any Bad Egg survives to the end. The surviving Bad Eggs take the whole pot.

## 2. Roles & Balance Table
Tuned by simulation (`npm run sweep`). The source of truth is `BALANCE` in `packages/engine/src/config.ts`.

| Players | Bad Eggs | Final Table at | Extras | Sim Faithful win |
|---|---|---|---|---|
| 6 | 2 | 4 | Sleepy Start | 48% |
| 7 | 2 | 5 | – | 49% |
| 8 | 2 | 6 | Recruitment | 50% |
| 9 | 2 | 4 | – | 53% |
| 10 | 2 | 6 | Recruitment | 52% |
| 11 | 2 | 6 | Recruitment | 47% |
| 12 | 3 | 6 | – | 52% |
| 13 | 3 | 5 | – | 52% |
| 14 | 2 | 5 | Recruitment | 49% |
| 15 | 2 | 5 | Recruitment | 54% |
| 16 | 4 | 6 | – | 47% |

Win rates are from `npm run sim -- --games 4000` with the default bots. They are a model, not a measurement: the bots are simple, and the numbers should be re-checked against real playtests.

Findings from simulation:
- Each regular round removes two bakers, so only every other headcount is ever reached. A Final Table threshold of 4 or 5 often plays identically.
- Recruitment is a big swing toward the Bad Eggs (about -10 to -15 points for the Faithful).
- **The Final Table now has real tension.** Before, banished roles were always revealed, so the Faithful could work out whether a Bad Egg was left and "Serve the Cake" was never a real decision; the old bots served anyway, which flattered the Bad Eggs in small games. Now the ovens stay shut at the Final Table (see section 3), and the bots serve only when they believe every egg is gone. With the tuned table, 17–44% of 7+ player games end on a served cake (none at 9, where the Final Table is one last banishment), and 9–25% of games end with a Bad Egg baked inside.
- Bots turn suspicion into belief with a `conviction` setting. At the default (0.3) their beliefs are well calibrated: when they are 70% sure the eggs are gone, they are right about 66% of the time. Overconfident bots (0.45) shift every player count by at most 3 points toward the Bad Eggs; 11 players drops to 44%.
- **Small games needed a different fix.** With sensible Final Table play, one Bad Egg is hopeless at 6–7 players (64–76% Faithful), and two win by round two at 6 (32%). So 6 players get two Bad Eggs plus a **Sleepy Start**: nobody is spoiled on the first night, which gives the Faithful a second vote before the kitchen shrinks. 7 players get two Bad Eggs and a five-seat Final Table.
- **Double Batch is no longer on by default.** It was added to prop up the lone Bad Egg at 7 players; two Bad Eggs do that job better now. It stays in the engine as an optional twist (`doubleBatch` in the config). In the sweep it sometimes *helped* the Faithful, because the bots use it the first night it is offered whether or not that is wise.
- 6-player games are short (about 2.6 rounds), and never reach a "Serve the Cake" vote: their Final Table is a single shut-oven banishment.

- At game start, Bad Eggs see each other on their phones and share a private "Coop" chat for planning at night.
- **Recruitment** (like the show): the first time a Bad Egg is banished, the remaining Bad Eggs may offer one Faithful a secret deal. The Faithful can accept (and switch sides) or refuse. A refusal is also a **Spoil**, so the deal is an ultimatum. Recruitment happens once per game at most.

## 3. Round Loop (~4–5 min per round, 5–7 rounds, 25–40 min per game)
1. **☀️ Breakfast Reveal**: The TV dramatically shows who was Spoiled overnight, with absurd causes of death ("found face-down in the custard").
2. **🧁 Bake Challenge**: A co-op mini-game. Success adds Dough to the pot. Every challenge gives Bad Eggs a way to sabotage that they can deny.
3. **🥖 Golden Whisk**: Some challenges offer a shield. A player can take it, which protects them from Spoiling tonight, but taking it costs the pot Dough. This trades personal safety against the team.
4. **🍽️ Kitchen Table**: A timed discussion (90s). On their phones, players can "point the whisk" at a suspect, and the TV shows a live **Suspicion Web**. Each player gets one 15s "defend yourself" spotlight on request.
5. **🗳️ Banishment Vote**: Votes are secret, then revealed one at a time on the TV for drama. The banished player's oven opens on screen: a golden loaf 🍞 means Faithful, and a cracked green egg 🥚💚 means Bad Egg.
6. **🌙 Night**: Bad Eggs choose one baker to Spoil, or a recruitment if it's available. Faithful phones show a "sleeping" screen with a fake-busy tap mini-game, so no one can tell who is plotting just by watching hands.

**The Final Table**: When the remaining count hits the threshold, bakes and nights stop. Everyone knows a Bad Egg is still in the room (the game would be over otherwise), so it opens with a banishment. From here **the ovens stay shut**: nobody learns whether a banished baker was Faithful or a Bad Egg until the game ends. After each banishment comes a secret vote: **"Serve the Cake"** (end the game) or **"Keep Baking"** (banish again). Serving takes everyone; only the split of the vote is shown, never who voted which way. The game also ends when two bakers are left, or at once if the Bad Eggs match the Faithful in number. Endings are Traitors-style: if any Bad Egg is left, the Bad Eggs steal the pot.

Only winners still at the table share the pot. That is what makes "Keep Baking" a gamble for a Faithful who thinks the eggs are gone: the next baker banished might be them.

## 4. Bake Challenges (pick 3–4 per game; each has hard info plus funny output)
| Challenge | How it works | How Bad Eggs sabotage | What deduction it gives |
|---|---|---|---|
| **Pantry Run** *(core, every game)* | The group nominates a crew of 3–4. Each crew member secretly adds 🍬 Sugar or 🧂 Salt to the bowl | Add Salt. Any Salt ruins the bake | The TV reveals **how many** Salts, but not who added them. This is solid evidence |
| **Recipe Relay** | Players take turns writing one word each to build a cake recipe toward a secret theme only Faithfuls know | Bad Eggs only get a vague hint, so they must bluff along. Odd words stand out | The group reads the recipe and spots the odd words |
| **Frosting Frenzy** | Players draw an exquisite-corpse cake, one slice each, toward a customer's order | Each Bad Egg secretly gets a "sneak-in" item, like a tiny skeleton or a sock | Viewers vote on whether the cake matches the order and argue about who drew the sock |
| **Taste Test** | Players estimate an answer (e.g. "how many sprinkles in this jar?"). The pot pays based on how close the group average is | Skew the average | Everyone's guesses are revealed afterward, and outliers look suspicious but can always claim "I'm just bad at guessing" |
| **Customer Complaints** | The AI or a prewritten deck creates a ridiculous customer. Players write responses, and the group votes on the best | One Bad Egg vote is secretly worth -1 | Results look slightly off, which adds paranoia |

Pantry Run keeps the game grounded in real evidence. The creative challenges supply the comedy, and their deduction clues are weaker on purpose.

## 5. Keeping Eliminated Players Engaged: "Crumbs" 👻🍪
Spoiled or banished players become **Crumbs**, little ghost cookies on the TV. They can:
- Throw emoji reactions that float across the TV
- Cast a **Crumb Vote** each round for "Most Suspicious", shown as a hint with no extra knowledge behind it (Crumbs are never told roles)
- Keep playing creative challenges to add bonus Dough, at half value

## 6. Balance Strategy
- **Information budget**: every round produces at least one hard clue (a Pantry Salt count, a vote pattern, or a shield claim) so Faithfuls can actually deduce something.
- **Tempo**: each round removes 2 players (one banished, one Spoiled), and the Final Table threshold adapts to player count. Shields slow the Bad Eggs; recruitment slows the Faithfuls.
- **Pot tension**: the Golden Whisk costs Dough, so self-preservation hurts the team. This creates suspicion ("why did *you* want the shield?").
- **Sabotage cost**: Bad Eggs must not always sabotage. A sabotage that gets caught is a tell. The pot only matters to whoever wins, which nudges Bad Eggs toward subtle sabotage.
- **Tune with numbers**: build a **Monte Carlo simulator** of the engine with simple bot heuristics. Tune the table in section 2 until Faithful and Bad Egg win rates sit at **45–55%** for every player count. Re-check after real playtests using per-game telemetry: win side, round count, and how often a Bad Egg was banished in round 1.
- **Host tie-breaks**: a tied banishment vote leads to a 20s re-vote between only the tied players. If it ties again, a random "the oven decides" spin picks one.

## 7. Funny & Quirky Layer
- **Host**: *Chef Crème Brûlée*, a dramatic, easily wounded croissant with a French accent written into the text, plus voice-line SFX.
- **Avatars**: each player picks a pastry body and **draws its face** on their phone.
- **Absurd flavor**: Spoil causes of death, banishment speeches, "customer" orders, and end-of-game awards ("Most Unhinged Recipe Word", "Shadiest Vote", "Gullible Gâteau").
- **The reveal**: an oven opening with a drumroll, with confetti sprinkles for Bad Egg catches and a sad trombone for Faithful mistakes.

## 8. Optional AI (Claude): adds flavor, never controls the rules
The server calls `claude-haiku-5-5` with short timeouts (≤2.5s). If a call fails or is slow, the game silently uses prewritten content instead. The game must be fully playable with AI off. Uses:
- Host banter that reacts to the round, e.g. roasting the recipe or summarizing the vote drama.
- Fresh customer orders and recipe themes, plus Spoil causes of death.
- End-game awards based on what players submitted.
- Content safety: a family-friendly system prompt, and a host toggle for "Spicy" or "Family".

AI never judges game outcomes. Outcomes stay deterministic so the game stays fair and balanced.

## 9. Visual Design: bright and cool
- **Palette**: deep blueberry background `#1B1340` (so colors pop on a TV); accents hot frosting pink `#FF4FA3`, mint `#3DF5C4`, butter `#FFD84D`, grape `#7B5CFF`; Bad Egg green `#8BE04E`.
- **Style**: chunky rounded type (Fredoka or Baloo 2), sticker-style outlined cards with thick dark borders and offset drop shadows, wobbly bouncy animations, and sprinkle confetti.
- **TV**: big readable layouts (minimum 32px text), a kitchen-set backdrop, and an avatar shelf showing everyone's state (alive, Crumb, shielded).
- **Phone**: one big action per screen, thumb-sized buttons, and haptic buzz on reveals. For secrecy, the role card is hold-to-reveal.

## 10. Tech Architecture
TypeScript monorepo using npm workspaces:
```
packages/
  engine/   # pure, deterministic game state machine (rules, roles, challenges) + unit tests
  sim/      # Monte Carlo balance simulator using engine + bot strategies
  server/   # Node + Socket.IO authoritative server; rooms, reconnection, AI host adapter
  client/   # React + Vite; routes /host (TV) and /play (phone); Framer Motion, Howler audio
  content/  # JSON decks: themes, orders, causes of death, host lines (AI fallback)
```
- **Rooms**: 4-letter codes with no vowels, so they never spell a word. A phone joins by entering the code at the game URL or by scanning a QR code on the TV.
- **Authoritative server**: clients send intents, and the server sends each client only the state it is allowed to see. Role secrecy is enforced on the server.
- **Reconnect**: a session token in localStorage lets a player rejoin mid-game after their phone locks.
- **Engine**: phases are explicit states (`LOBBY → ROLE_REVEAL → BREAKFAST → CHALLENGE → TABLE → VOTE → REVEAL → NIGHT → … → FINAL_TABLE → END`) with timers driven by the server.

## 11. Build Phases
1. ✅ **Engine + sim**: rules, role assignment, voting, Spoil, shields, recruitment, Final Table, and Pantry Run. Write unit tests and a sim script that reports win rates per player count.
2. ✅ **Networking + lobby**: rooms, join flow, QR code, reconnection, and per-player state filtering.
3. ✅ **TV + phone UI shell**: design tokens, avatar drawing, role reveal, Kitchen Table with the Suspicion Web, vote, oven reveal, night decoy, and the host's prewritten lines. Not built yet: the 15-second "defend yourself" spotlight, and anything for Crumbs to do (section 5).
4. **Challenges**: Recipe Relay, Frosting Frenzy, Taste Test, Customer Complaints.
5. **AI host**: the adapter, prompt templates, timeouts, fallback decks, and content toggle.
6. **Polish**: audio, animations, awards, and accessibility (colorblind-safe role icons that never rely on color alone).

## 12. Verification
- `npm test` runs the engine unit tests, which cover every phase transition, tie-breaks, recruitment edge cases, and win conditions.
- `npm run sim -- --players 6..16 --games 10000` checks that win rates stay within 45–55% for every player count.
- Local playtest: run the server, open `/host` in one browser window, and open N `/play` tabs, using a different `?seat=` number in each so every tab is its own baker. Play a full game and confirm that no secret state leaks into non-Bad-Egg tabs, using the socket payload inspector.
- Real playtest with 6+ people on a TV, recording the telemetry from section 6.
