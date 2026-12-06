# Good Evening, Murderers · Game Design

## Context
An original party game in the style of Jackbox: the TV is the board and phones are the controllers. It is a hidden-role game in the tradition of the folk parlour games Mafia and Werewolf, set in a spooky manor and played for laughs. 6–16 players, about 10–30 minutes.

**History.** The first version ("The Great Bake Betrayal", then this manor theme) was modelled on TV traitor shows: a shared prize, co-op searches the Killers could sabotage, a buyable shield, a recruitment twist and an endgame vote on whether to stop. Playtesting showed that was too much machinery for a party: people spent the evening reading their phones and working out the rules, not talking to each other. The game was rebuilt around the one part that worked, the argument. There is no prize and no mini-game any more; the phones only carry what has to be secret.

---

## 1. Core Pitch
Lord Mothwick is dead and the doors are locked. Most of the players are innocent **Guests**. A few are secretly **Killers** 🔪, who know each other. Every night the Killers murder one guest. Every day the survivors talk it over, out loud, and vote one guest into the cellar.
- **Guests** win when every Killer is in the cellar.
- **Killers** win as soon as they are no longer outnumbered (as many Killers as everyone else).

## 2. Roles
| Role | Side | What they do |
|---|---|---|
| **Guest** | Guests | No power. Wits and a vote |
| **Inspector** 🔎 | Guests | Each night, looks into one player and learns in the morning whether they are a Killer |
| **Doctor** 🩺 | Guests | Each night, watches over one player, who cannot be murdered that night. Not the same player two nights running; may pick themselves |
| **Killer** 🔪 | Killers | Each night the Killers pick one victim between them (majority, then a coin toss) |
| **Mastermind** 🎩 | Killers | A Killer the Inspector's inquiries cannot expose: they read as "not a Killer" |

Every table has one Inspector, one Doctor and at least two Killers, so the game people learn at six seats is the game they play at sixteen. Which roles are in play is public (the TV lists them when roles are dealt); who holds them is not. Nothing in the app ever confirms a claim: an Inspector who wants to be believed has to say so and be convincing, and a Killer is free to say the same thing.

## 3. Round Loop
1. **🌙 Night** (45s, ends early when everyone is done). *Every* living player picks one other player on their phone, and the screens look alike at a glance (up close, a Killer's shows their partners greyed out): a Killer picks the victim, the Inspector a suspect, the Doctor a patient, and a plain Guest notes a private hunch that does nothing. Nobody can tell who has a night job by watching thumbs, and the TV only shows "7 of 9 guests are ready".
2. **☀️ Morning**. The TV announces who was murdered, how (absurdly), and what they were. If the Doctor got there first: "the Killers struck, but their victim survived". The Inspector's answer, the Doctor's save and the Killers' failed attack appear only on those players' hold-to-reveal cards.
3. **🗣️ The Parlour** (3 minutes; the TV or the first guest can call the vote early). Talk. Accuse, defend, bluff, claim a role. Phones stay down: the TV shows the guests around the table and the clock, and nothing is tapped until the vote.
4. **🗳️ The vote** (45s). Secret ballots, then every ballot is read out on the TV. A tie means a 20-second re-vote between the tied players; a second tie and the cellar door picks one of them at random.
5. **🚪 The cellar**. The door opens on what they really were. Then night falls again.

**Ghosts.** A murdered or locked-up player is out, but their phone now shows every role, so they can enjoy watching the living get it wrong. They may not act or hint.

**Openings.** The first night is one of three kinds, set per table size (section 4): a normal night; a *quiet* night, where nobody is murdered but the Inspector still gets a look; or no first night at all, with the game opening in the parlour.

## 4. Balance Table
Tuned by simulation (`npm run sweep`, checked with `npm run sim`, 8,000 games per size). The source of truth is `BALANCE` in `packages/engine/src/config.ts`. Target: Guests win 45–55% of games.

| Players | Killers | Opening | Sim: Guests win | Bot games: Guests win (of 120) | Typical rounds |
|---|---|---|---|---|---|
| 6 | 2 | Quiet first night | 46% | 49% | 2.3 |
| 7 | 2 | No first night | 48% | 45% | 2.7 |
| 8 | 2 | Normal | 49% | 57% | 2.7 |
| 9 | 2 | Normal | 47% | 51% | 3.2 |
| 10 | 2, one a Mastermind | Quiet first night | 49% | 51% | 4.1 |
| 11 | 3 | Quiet first night | 48% | 45% | 4.6 |
| 12 | 3 | Quiet first night | 50% | 52% | 5.0 |
| 13 | 3 | Quiet first night | 53% | 47% | 5.4 |
| 14 | 3 | Normal | 49% | 50% | 5.4 |
| 15 | 3 | Normal | 49% | 52% | 5.9 |
| 16 | 3, one a Mastermind | Normal | 50% | 51% | 6.4 |

Every size also has one Inspector and one Doctor. "Bot games" are full games played through the real server by practice bots (section 12); with 120 games a size, each figure is good to about ±9 points.

**Knobs** (`GameConfig`): number of Killers; whether there is an Inspector, a Doctor, a Mastermind; the opening (`murder`, `quiet`, `day`); whether the Doctor may be their own patient. The Killer count is the coarse control (one more Killer costs the Guests 15–25 points). The opening and the Mastermind are the fine ones: a quiet first night is worth about +5 to +15 for the Guests, more at small tables; no first night sits between quiet and normal; the Mastermind costs the Guests about 5–15, more at small tables.

**What the simulator found**
- **Two Killers of six would win outright** after one bad vote and one murder (Guests 35%), so six seats get a quiet first night. One Killer was the alternative and is no fun: nobody to conspire with, and Guests win 70%.
- **Seven and ten sit between settings.** At seven, a normal opening gives the Guests 34% and a quiet one 58%; skipping the first night lands at 48%. At ten, two plain Killers give 56% and three give 35–41%; two Killers with a Mastermind and a quiet first night give 49%.
- **The Inspector is strong early and dies young.** An Inspector who names a Killer is usually believed and usually murdered the next night (in half to three quarters of games, rising with table size). The Doctor's main job turns out to be keeping a known Inspector alive for one more look.
- **Self-guarding barely matters** (within a point or two), so the Doctor is allowed to, which is simpler to explain.
- **A bug worth remembering:** the first version of the simulator let the Inspector's private knowledge leak into "the room's opinion" before they said a word, which overrated the Guests by 3–8 points. Bot games through the real server (below) showed the gap, and the table was re-tuned.

**How the simulated players think** (`DEFAULT_BOTS` in `packages/sim/src/sim.ts`). Each day's talk gives every Guest a noisy read of every other player; most of the noise is shared by the whole room (a confident liar fools everyone), and Killers come across as only slightly shiftier (`tell` 0.3 against noise of 1). Guests vote on a blend of their own read and the room's. An Inspector who has found a living Killer says so 85% of days; the room mostly believes it, unless the accused answers with a claim of their own (30%), which splits the room until the cellar door shows which of the two was lying. A helper about to be voted out reveals themselves half the time; a Killer in the same spot bluffs a fifth of the time. Killers vote with the room, and at night go for a guest who has claimed a role (85%) or else for whoever seems most onto them. These numbers are guesses about people. They matter less than how the win rate *moves* when a knob changes, and they should be revisited after real playtests.

## 5. Why it should work at a party
- **One thing to learn.** Night: tap a name. Day: talk, then tap a name. The how-to-play intro is six short slides and can be skipped.
- **Phones down during the day.** The only daytime phone action is one ballot. An earlier build let guests point the finger on their phones during the discussion, with arrows on the TV; it was cut, because the argument happens out loud and the vote is the part people care about.
- **Everyone is busy at night**, so there is no "eyes closed" ritual and no moderator; the TV is the moderator.
- **Information every morning**: a body with a role, last night's ballots, and whatever the Inspector chooses to say.
- **Short games.** A six-seat game is two or three rounds; sixteen seats is six or seven. Being murdered early is softened by ghost sight and by the next game starting soon.

## 6. Funny & Quirky Layer
- **Host**: *Graves, the butler*, who narrates the evening with the weary calm of a man who has mopped up after worse.
- **Characters**: in the lobby each player picks one of sixteen illustrated characters with a one-line reputation (the Duchess: "Has outlived four husbands. Coincidence."). They can draw a personal mark that appears on their portrait. Each character is available to one guest, and costumes are independent of secret roles.
- **Absurd flavor**: causes of death ("flattened by a chandelier that had been perfectly secure for 200 years"), and (planned) end-of-game awards. The private hunches plain Guests record at night are logged for exactly that: "sharpest nose".
- **The reveal**. A drumroll and a rattling cellar door precede the verdict. The door swings open on a portrait and role. A caught Killer gets a burst of sparks and a strings sting, and an innocent gets a sad trombone.

## 7. Sound
All sound is synthesized in the browser with the Web Audio API (`packages/client/src/audio.ts`): there are no audio files to license or load. Only the TV makes sound.
- **Music**: one eight-bar D-minor waltz, arranged four ways. *Lobby*: a music box over an oom-pah-pah bass. *Day* (morning and the Parlour): the same waltz, slower and sparser, so it sits under conversation. *Tense* (every vote): a ticking ostinato over a walking bass. *Night*: a low drone with stray music-box notes and wind. Reveals play in silence so the effects land.
- **Effects**: thunder at nightfall, a tolling bell for a murder, a chime when the victim survives, three knocks when voting opens, a pop for each ballot and each night pick, a drumroll, the Killer and innocent stings, a tick for each of the last five seconds of a decision, and win and lose fanfares.
- **Rule**: every cue is tied to something the whole room can already see. Sound must never hint at who is doing what in secret. (The night pops are safe because everybody picks.)
- Browsers stay silent until someone clicks or presses a key on the page. The TV shows "Click anywhere for sound" until then, and has Music and Effects switches in the corner.

## 8. Optional AI (Claude): adds flavor, never controls the rules (not built)
The server calls `claude-haiku-5-5` with short timeouts (≤2.5s). If a call fails or is slow, the game silently uses prewritten content instead. The game must be fully playable with AI off. Uses:
- Butler banter that reacts to the round, e.g. summarizing the vote drama.
- Fresh causes of death and accusations.
- End-game awards based on what players submitted.
- Content safety: a family-friendly system prompt, and a host toggle for "Spicy" or "Family".

AI never judges game outcomes. Outcomes stay deterministic so the game stays fair and balanced.


## 9. Visual design

- **Art direction**. The manor is a crooked, colorful cartoon stage, with hand-inked shapes and the texture of printed tabletop art. Fraunces is used for titles and Source Sans 3 for controls and game text.
- **TV**. The lobby pairs the room code and QR with a painting of Mothwick Manor. Illustrated phase scenes frame the public action, from the parlour table to the cellar verdict. Atmospheric movement, ballot cues and the door opening follow the shared game state.
- **Phone**. Players join through an illustrated invitation and use large controls to make picks and votes. A sealed role card reveals private information only while held. The costumes remain visible on both devices.
- The [redesign handoff](REDESIGN.md) records the client changes and artwork inventory.

Rules the screens are held to:

- **The TV is read from across a room.** Its whole stage scales with the screen: on the TV page `1rem` is 1/45 of the height of a 16:9 screen (16px at 720p, 24px at 1080p, 48px at 4K), so every size keeps the proportions it has at 1280 × 720. Text the room needs to read is at least about 2% of the screen's height. A screen wider than 16:9 keeps the lobby's shape and centres it.
- **The players come before the painting.** Where the room has to read portraits, names, ballots or a verdict (the parlour table, the vote, the cellar door, the credits) the backdrop is dimmed, and at the cellar blurred, so it never competes with them.
- **Nothing on a phone tells a neighbour your role.** The held role card looks the same for every role apart from its words and token, and the sealed card is identical for everyone.
- **One picture per role.** Wherever the room is told a role (the cast list, the guest row, the credits, the phone's who-is-who) it is the painted token and the role's name.
- **States are visible.** A character somebody else has taken is greyed and outlined with dashes, not only labelled; a disabled control looks disabled; a chosen one carries a tick as well as a colour.
- **Text meets a 4.5:1 contrast ratio** against its own card or panel, and focus is always outlined. Motion is decoration only: with reduced motion switched on nothing animates and the game is unchanged.


## 10. Tech Architecture
TypeScript monorepo using npm workspaces:
```
packages/
  engine/   # pure, deterministic game state machine (rules, roles) + unit tests
  sim/      # Monte Carlo balance simulator using engine + bot strategies
  server/   # Node + Socket.IO authoritative server; rooms, reconnection, practice bots, recorder, report
  client/   # React + Vite; /host is the TV, / is the phone; synthesized audio
```
- **Rooms**: 4-letter codes with no vowels, so they never spell a word. A phone joins by entering the code at the game URL or by scanning a QR code on the TV.
- **Authoritative server**: clients send intents, and the server sends each client only the state it is allowed to see. Role secrecy is enforced on the server: a living Guest's phone is never sent another living player's role, the Killers' picks go only to Killers, and the Inspector's findings only to the Inspector.
- **Reconnect**: a session token in localStorage lets a player rejoin mid-game after their phone locks.
- **Engine**: phases are explicit states (`LOBBY → (TUTORIAL) → ROLE_REVEAL → NIGHT → MORNING → PARLOUR → VOTE → REVEAL → NIGHT → … → END`) with timers driven by the server. The win check runs after the room has seen each death, so the last murder still gets its morning.

## 11. Status
Built: the rules engine, the simulator, networking and the lobby, the TV and phone screens, the how-to-play intro, music and sound effects, practice bots, the gameplay recorder and `npm run report`.

Not built: the optional AI host (section 8), end-of-game awards, and accessibility polish (role icons that never rely on color alone, captions for sound cues).

## 12. Verification and playtesting
- `npm test` runs the engine unit tests (every phase, each role's night, tie-breaks, win conditions, what each seat may see) and server tests that play full games over real sockets.
- `npm run sim -- --players 6..16 --games 8000` checks that win rates stay within 45–55% for every player count.
- **Playtesting with bots**: one person can play a full game with practice bots in the other seats (see the README). Every game is recorded to `recordings/`, and `npm run report` turns the recordings into a summary and a list of signals.
- **Practice bots are scaffolding for the beta**, kept in step with the simulator. A bot cannot hear table talk, so the server keeps a "bot table" (`BotTable` in `packages/server/src/bots.ts`): the same faint, shared read of each player the simulator uses, plus the role claims bots make to each other, which also appear as speech bubbles on the TV. `BOT_PARAMS` mirrors `DEFAULT_BOTS`. Bots also tell the table who they suspect each round, and lean a little toward whoever other bots accuse (`herd`); that stays inside the bot table and off the screen, apart from the speech bubbles. Bots cannot hear people, and since the discussion has no phone input, a person has no way to sway them. Two more limits to keep in mind when people play alongside bots. First, bot claims are more honest than people's: only a real Inspector bot ever says "I am the Inspector, and X is a Killer", and only a real Killer bot answers "no, *I* am the Inspector", so a person can take both lines at face value. Second, a Killer bot whose partner is a person picks on the same clock as every other bot and then switches to the person's victim the moment they choose (`partnerPicks`); it must never wait for them, because the TV's ready count would then give the Killers away.
- Still needed: a real playtest with 6+ people around a TV. Bots test the flow, the screens and the arithmetic, not the conversation, and the conversation is now the whole game.

**Playtest log**

The first two entries are from the old rules (searches, a prize, an endgame vote) and are kept for the record.
- *First solo playtest (6 seats: 1 person, 5 bots; bakery theme).* Killers won in 2 rounds and 3:50. The player, a Guest, survived but lost when two innocent Guests had been voted out; they made two votes, pointed twice, and were never on a search party. Rated 2 of 4: "Slightly confusing and the theme makes it weird. I think there should be a tutorial." Changes made: the how-to-play intro, the manor theme, music and sound effects, and a clearer end message when the Killers win by numbers. Open question: 6-seat games give each player very little to do. Options to test: a longer first round at 6, or everyone taking part in the search.
- *Bot batches at every table size (manor theme).* 110 bot-only games, ten per size from 6 to 16, plus browser games with a scripted player at 6, 7, 10, 13 and 16 seats. Nothing broke, but: (1) Killers won 69 of 110, and all 20 games at 7 and 8 seats. The bots were at fault: Guest bots guessed blind and followed the crowd, and Killer bots steered the crowd, so a first-round vote found a Killer 12% of the time against about 25% by chance. (2) 7- and 8-seat games had a single search. (3) Almost no game ended on the vault vote (3 of 110). Changes made: a shared table read for the bots and Killer bots that follow the room, bots taking the Deadbolt and offering the accomplice note as often as the simulator assumes, and the new 7- and 8-seat settings. A second batch of 660 games: Guests won 51% overall, a first-round vote found a Killer 30% of the time, and 19% of games ended on the vault vote. Per size the Guests won between 35% (6 seats) and 67% (15 seats) of 60 games; most sizes were within a few points of half. Still open at the time: short games, and nothing for eliminated players to do.
- *Rebuilt as a night-roles game.* The owner's verdict after those batches: the traitor-show structure does not work for a party; make it about factions and talking. The prize, searches, Deadbolt, accomplice note and endgame vote were removed, and the Inspector, Doctor and Mastermind added. Tuning: a sweep of 36 to 72 role mixes per table size (about 630 in all, 1,500 simulated games each), a closer grid of the mixes that keep both helpers, then full games through the real server by practice bots, in three rounds: 220 games (everything ran; nothing refused), 1,320 games (Guests 47% overall, and 41% at six seats against a simulated 54%, which exposed the simulator's Inspector leak described in section 4), and after re-tuning ten and thirteen seats, 1,320 more: Guests won 658 (50%), every size between 45% and 57%, no refused actions, no bot ever late. In those games the first vote found a Killer 23–55% of the time, the Doctor saved someone in about half of games at small tables and two thirds at large ones, and an Inspector bot went public in most games. At real pace with a host who calls the vote after 35 seconds, games ran 3 to 10 minutes; with people talking for two or three minutes a day, expect roughly 8 to 30.
