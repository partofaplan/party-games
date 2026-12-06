/**
 * Practice bots: stand-in guests for playtesting alone or filling out a small group. They are
 * scaffolding for beta testing, not a feature: the game is meant to be argued out loud.
 *
 * A bot is handed what a phone in its seat would be sent (its own GameView), plus what a
 * phone never gets: the BotTable, which stands in for everything the bots would have heard
 * had they been able to listen. It holds a faint, noisy read of who seemed shifty in each
 * round's talk, and the role claims bots make to each other ("I am the Inspector, and Monty
 * is a Killer"). The balance simulator (packages/sim) gives its players the same things, and
 * the numbers below are kept in step with it.
 *
 * Bots cannot hear people, so nothing a person says or does in the parlour moves them. They
 * do "hear" each other: each bot names a suspect to the table, and the rest lean that way.
 */
import { isKillerRole, type Action, type Finding, type GameState, type GameView, type PlayerId, type Role } from '../../engine/src/index.js';
import { AVATAR_BODIES, type Avatar, type AvatarBody, type ClientAction } from './protocol.js';

/** The practice cast is named for its portraits. Secret roles are dealt separately. */
export const BOT_NAMES: Readonly<Record<AvatarBody, string>> = {
  gent: 'Sir Reggie',
  duchess: 'Lady Plum',
  sleuth: 'Gus Briar',
  maid: 'Aggie Dust',
  medium: 'Madam Hex',
  colonel: 'Col. Huff',
  heiress: 'Miss Vane',
  gardener: 'Bert Moss',
  admiral: 'Adm. Brine',
  cook: 'Mrs. Crumb',
  vicar: 'Rev. Rook',
  aviator: 'Pippa Prop',
  widow: 'Widow Wren',
  artist: 'Cleo Daub',
  baron: 'Buck Crude',
  soprano: 'Diva Forte',
};

/**
 * Kept in step with DEFAULT_BOTS in packages/sim/src/sim.ts, which is what the balance table
 * is tuned against. If you change one, play a batch of bot games again.
 */
export const BOT_PARAMS = {
  /** How much a Killer gives away in each round of talk. */
  tell: 0.3,
  /** The room's shared impression of each player is mostly noise... */
  roomNoise: 1,
  /** ...plus a smaller gut feeling of each bot's own. */
  gutNoise: 0.5,
  /** How far a bot is swayed by each bot already accusing someone (up to three). */
  herd: 0.3,
  /** What a read-out ballot says about the voter, once the cellar shows who they voted for. */
  votedOutAGuest: 0.1,
  votedOutAKiller: -0.15,
  sparedAKiller: 0.075,
  /** Chance per day that an Inspector who has found a living Killer says so. */
  claim: 0.85,
  /** How hard the room swings when somebody claims a role or names a Killer. */
  belief: 4,
  /** Chance an accused Killer bot answers "no, I am the Inspector", which splits the room. */
  counterClaim: 0.3,
  /** Chance an Inspector or Doctor the room has turned on reveals their role. */
  plea: 0.5,
  /** Chance a Killer in the same spot makes a role up. */
  bluff: 0.2,
  /** Chance the Killers go straight for a guest who has claimed a role. */
  hunt: 0.85,
  /** Chance the Doctor guards a guest who has claimed to be the Inspector. */
  escort: 0.75,
  /** Chance the Doctor is their own patient on a night with nobody to escort. */
  selfCare: 0.3,
};

type Rand = () => number;

function gaussian(rand: Rand): number {
  return Math.sqrt(-2 * Math.log(Math.max(rand(), 1e-12))) * Math.cos(2 * Math.PI * rand());
}

const pick = <T>(rand: Rand, xs: readonly T[]): T => xs[Math.floor(rand() * xs.length)]!;

function circle(cx: number, cy: number, r: number): number[] {
  const pts: number[] = [];
  for (let i = 0; i <= 8; i++) pts.push(Math.round(cx + Math.cos((i / 8) * Math.PI * 2) * r), Math.round(cy + Math.sin((i / 8) * Math.PI * 2) * r));
  return pts;
}

/** A random character with a face assembled from a few stock eyes, brows and mouths. */
export function botAvatar(rand: Rand = Math.random, body: Avatar['body'] = pick(rand, AVATAR_BODIES)): Avatar {
  const eyes = pick(rand, [
    [[33, 40], [67, 40]],
    [[26, 40, 40, 40], [60, 40, 74, 40]],
    [[26, 44, 33, 36, 40, 44], [60, 44, 67, 36, 74, 44]],
    [circle(33, 40, 6), circle(67, 40, 6)],
  ]);
  const brows = pick(rand, [[], [], [[24, 26, 42, 32], [76, 26, 58, 32]], [[24, 32, 42, 26], [76, 32, 58, 26]]]);
  const mouth = pick(rand, [
    [34, 62, 42, 70, 50, 72, 58, 70, 66, 62],
    [34, 72, 42, 65, 50, 63, 58, 65, 66, 72],
    [36, 67, 64, 67],
    circle(50, 68, 6),
    [36, 66, 50, 69, 64, 60],
    [34, 66, 42, 62, 50, 68, 58, 62, 66, 66],
  ]);
  return { body, face: [...eyes, ...brows, mouth] };
}


const LINES = {
  accuse: [
    "It's {t}. Nobody is that calm at a murder.",
    '{t} has been VERY quiet. Suspiciously quiet.',
    "I don't trust {t}. Look at that face.",
    '{t}, where were you last night?',
    'My gut says {t}. My gut is never wrong.',
    'Has anyone else noticed {t} sweating?',
    'I had a dream it was {t}. That is my whole case.',
    '{t} has blood on their cuffs. Or jam. Either way.',
  ],
  agree: ["I'm with the room on {t}.", 'Yes… {t}. Something is off.', 'Fine. {t}. Convince me otherwise.'],
  defend: [
    "Why is everyone looking at ME? I've been in the library all evening.",
    "You're making a mistake. A grave one.",
    'Lock me up and the Killers win. Think about it.',
    'I was asleep! Ask the cat!',
  ],
  clueless: ['I have no idea. I only came for the canapés.', "Could be anyone. Could be me! (It's not me.)", 'Can we go back to the part with the sherry?'],
  found: ['I am the Inspector. I looked into {t} last night: KILLER.', 'Cards on the table: I am the Inspector, and {t} is a Killer.'],
  cleared: ['For the record, I looked into {t}. Innocent.', 'I have checked {t}. Not a Killer.'],
  counter: ['Nonsense. *I* am the Inspector, and {t} is the one lying.', 'How convenient, {t}. The real Inspector is ME.'],
  inspectorPlea: ['Stop! I am the Inspector. Lock me up and you are blind.'],
  doctorPlea: ['Wait, wait. I am the Doctor. You need me breathing.', "I'm the Doctor! Who do you think has been keeping you alive?"],
} as const;

// A function, so a name with `$&` in it is not read as a replacement pattern.
const fill = (line: string, name: string) => line.replace('{t}', () => name);

export interface BotTableDeps {
  say(from: PlayerId, text: string): void;
  isBot(id: PlayerId): boolean;
  /** The truth, which the table only uses to decide how shifty somebody came across. */
  isKiller(id: PlayerId): boolean;
  nameOf(id: PlayerId): string;
}

/**
 * Everything the bots at one table have "heard": the room's shared read of each player, and
 * what bots have claimed to each other. One per room; every bot adds its own gut feeling on top.
 */
export class BotTable {
  private swayed = new Map<PlayerId, number>();
  /** Bots whose role claim the table currently accepts. */
  private claimed = new Map<PlayerId, 'inspector' | 'doctor'>();
  private named = new Set<PlayerId>();
  private cleared = new Set<PlayerId>();
  private pleaded = new Set<PlayerId>();
  /** An accused Killer who answered with a claim of their own: the cellar door will settle it. */
  private duel: { inspector: PlayerId; accused: PlayerId } | null = null;
  /** Who each bot is accusing in the current round's talk. People do this out loud instead. */
  private accusing = new Map<PlayerId, PlayerId>();
  private accusingRound = 0;
  /** Every accusation made this game, once per round, accuser and accused. */
  private accusations: { by: PlayerId; target: PlayerId }[] = [];
  private seen = new Set<string>();

  constructor(
    private readonly deps: BotTableDeps,
    private readonly rand: Rand = Math.random,
  ) {}

  reset(): void {
    this.swayed.clear();
    this.claimed.clear();
    this.named.clear();
    this.cleared.clear();
    this.pleaded.clear();
    this.duel = null;
    this.accusing.clear();
    this.accusingRound = 0;
    this.accusations = [];
    this.seen.clear();
  }

  private once(key: string): boolean {
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    return true;
  }

  private line(lines: readonly string[], about?: PlayerId): string {
    const line = lines[Math.floor(this.rand() * lines.length)]!;
    return about ? fill(line, this.deps.nameOf(about)) : line;
  }

  /** How suspicious the table as a whole finds this player. Higher is worse. */
  suspicion(id: PlayerId): number {
    return this.swayed.get(id) ?? 0;
  }

  private sway(id: PlayerId, by: number): void {
    this.swayed.set(id, this.suspicion(id) + by);
  }

  /** Guests with an accepted role claim. */
  claimants(): [PlayerId, 'inspector' | 'doctor'][] {
    return [...this.claimed];
  }

  /** Whether this guest has already told the table what they are. */
  isOut(id: PlayerId): boolean {
    return this.claimed.has(id) || this.duel?.inspector === id;
  }

  /**
   * A round of talk: mostly noise that everyone shares (a confident liar fools the room, a
   * nervous innocent worries it), nudged up a little for real Killers.
   */
  talk(round: number, living: PlayerId[]): void {
    if (!this.once(`talk:${round}`)) return;
    for (const id of living) this.sway(id, (this.deps.isKiller(id) ? BOT_PARAMS.tell : 0) + gaussian(this.rand) * BOT_PARAMS.roomNoise);
  }

  /** A bot tells the table who it suspects this round. Changing its mind replaces the earlier name. */
  accuse(round: number, by: PlayerId, target: PlayerId): void {
    if (round !== this.accusingRound) {
      this.accusing.clear();
      this.accusingRound = round;
    }
    this.accusing.set(by, target);
    if (this.once(`accuse:${round}:${by}:${target}`)) this.accusations.push({ by, target });
  }

  /** Who each bot is accusing in this round's talk, as [accuser, accused] pairs. */
  accusers(round: number): [PlayerId, PlayerId][] {
    return round === this.accusingRound ? [...this.accusing] : [];
  }

  /** How many times this guest has accused somebody `guilty` picks out, over the whole game. */
  accusedCount(by: PlayerId, guilty: (id: PlayerId) => boolean): number {
    return this.accusations.filter((a) => a.by === by && guilty(a.target)).length;
  }

  /** The Inspector tells the table everything they know. */
  comeClean(inspector: PlayerId, findings: Finding[], alive: (id: PlayerId) => boolean): void {
    const { belief } = BOT_PARAMS;
    for (const f of findings) {
      if (!alive(f.target)) continue;
      if (f.killer && !this.named.has(f.target)) {
        this.named.add(f.target);
        this.deps.say(inspector, this.line(LINES.found, f.target));
        if (!this.duel && !this.claimed.has(inspector) && this.deps.isBot(f.target) && this.rand() < BOT_PARAMS.counterClaim) {
          this.duel = { inspector, accused: f.target };
          this.sway(f.target, belief / 2);
          this.sway(inspector, belief / 2);
          this.deps.say(f.target, this.line(LINES.counter, inspector));
          continue;
        }
        this.sway(f.target, belief);
      } else if (!f.killer && !this.cleared.has(f.target)) {
        this.cleared.add(f.target);
        this.sway(f.target, -belief / 2);
        if (this.claimed.has(inspector)) this.deps.say(inspector, this.line(LINES.cleared, f.target));
      }
    }
    if (!this.duel && !this.claimed.has(inspector)) {
      this.claimed.set(inspector, 'inspector');
      this.sway(inspector, -belief);
    }
  }

  /**
   * A bot the room has turned on gets one last word per game. Returns whether it used it.
   * `findings` is what an Inspector has to show for themselves.
   */
  plead(id: PlayerId, role: Role, findings: Finding[], alive: (id: PlayerId) => boolean): boolean {
    if (this.pleaded.has(id) || this.isOut(id) || this.duel?.accused === id) return false;
    this.pleaded.add(id);
    const { belief, plea, bluff } = BOT_PARAMS;
    if (role === 'inspector' && this.rand() < plea) {
      this.deps.say(id, this.line(LINES.inspectorPlea));
      this.comeClean(id, findings, alive);
      return true;
    }
    if (role === 'doctor' && this.rand() < plea) {
      this.claimed.set(id, 'doctor');
      this.sway(id, -belief);
      this.deps.say(id, this.line(LINES.doctorPlea));
      return true;
    }
    if (isKillerRole(role) && !this.named.has(id) && this.rand() < bluff) {
      this.sway(id, -belief / 2);
      this.deps.say(id, this.line(LINES.doctorPlea));
      return true;
    }
    return false;
  }

  /** The cellar door opened: re-read the ballots, and settle any duel of claims. */
  reveal(round: number, out: { id: PlayerId; role: Role }, ballots: Record<PlayerId, PlayerId>): void {
    if (!this.once(`reveal:${round}:${out.id}`)) return;
    const guilty = isKillerRole(out.role);
    for (const [voter, target] of Object.entries(ballots)) {
      if (target === out.id) this.sway(voter, guilty ? BOT_PARAMS.votedOutAKiller : BOT_PARAMS.votedOutAGuest);
      else if (guilty) this.sway(voter, BOT_PARAMS.sparedAKiller);
    }
    this.claimed.delete(out.id);
    if (!this.duel) return;
    const { inspector, accused } = this.duel;
    if (out.id === inspector) {
      this.sway(accused, BOT_PARAMS.belief * 2);
      this.duel = null;
    } else if (out.id === accused) {
      this.claimed.set(inspector, 'inspector');
      this.sway(inspector, -BOT_PARAMS.belief * 2);
      this.duel = null;
    }
  }

  /** Somebody died in the night: their claims, and any duel they were in, die with them. */
  buried(id: PlayerId): void {
    this.claimed.delete(id);
    if (this.duel && (this.duel.inspector === id || this.duel.accused === id)) this.duel = null;
  }
}

/**
 * A person playing a Killer stays in charge of the night. When they pick, Killer bots that
 * have already picked switch to the same victim, and the room applies these picks ahead of
 * the person's own. (A Killer bot that has not picked yet copies its partners when it does.)
 *
 * Bots must not simply wait for the person instead: every seat's "ready" shows on the TV, so
 * a bot that held back would point straight at the Killers. And the switch cannot come after
 * the person's pick, because that pick may end the night with the Killers still split.
 */
export function partnerPicks(state: GameState, by: PlayerId, target: PlayerId, isBot: (id: PlayerId) => boolean): Action[] {
  const picks = state.night?.picks;
  const me = state.players.find((p) => p.id === by);
  if (state.phase !== 'NIGHT' || !picks || !me?.alive || !isKillerRole(me.role) || isBot(by)) return [];
  return state.players
    .filter((p) => p.alive && isKillerRole(p.role) && isBot(p.id) && picks[p.id] !== undefined && picks[p.id] !== target)
    .map((p) => ({ type: 'nightPick', by: p.id, target }));
}

/** What a bot needs from the room it sits in. */
export interface BotHost {
  act(action: ClientAction): void;
  say(text: string): void;
  /** Milliseconds until the current phase times out, if it is timed. */
  timeLeft(): number | null;
  table: BotTable;
}

export class Bot {
  /** This bot's own gut feeling about each player, on top of what the whole table thinks. */
  private gut = new Map<PlayerId, number>();
  /** Killer bots only: how much each guest's ballots show they are onto the Killers. */
  private danger = new Map<PlayerId, number>();
  private seen = new Set<string>();
  private timers = new Set<NodeJS.Timeout>();
  private view: GameView | null = null;
  private planned = '';

  constructor(
    readonly id: PlayerId,
    private readonly host: BotHost,
    /** Multiplies every pause. 1 is human pace; tests use something tiny. */
    private readonly speed = 1,
    private readonly rand: Rand = Math.random,
  ) {}

  /** Call with this seat's view after every change to the game. */
  onState(view: GameView): void {
    if (view.phase === 'LOBBY') return this.reset();
    this.view = view;
    this.observe(view);
    const moment = `${view.phase}:${view.round}:${view.vote?.isRevote ? 'again' : ''}`;
    if (moment === this.planned) return;
    this.planned = moment;
    this.cancel();
    if (view.me?.alive) this.plan(view);
  }

  stop(): void {
    this.cancel();
  }

  private reset(): void {
    this.cancel();
    this.gut.clear();
    this.danger.clear();
    this.seen.clear();
    this.view = null;
    this.planned = '';
  }

  private cancel(): void {
    for (const t of this.timers) clearTimeout(t);
    this.timers.clear();
  }

  /** Runs `fn` with the latest view after a pause of minS..maxS seconds, never past the phase clock. */
  private later(minS: number, maxS: number, fn: (view: GameView) => void): void {
    let ms = (minS + this.rand() * (maxS - minS)) * 1000 * this.speed;
    const left = this.host.timeLeft();
    if (left !== null) ms = Math.min(ms, left * 0.7);
    const t = setTimeout(() => {
      this.timers.delete(t);
      if (this.view?.me?.alive) fn(this.view);
    }, ms);
    t.unref();
    this.timers.add(t);
  }

  private once(key: string): boolean {
    if (this.seen.has(key)) return false;
    this.seen.add(key);
    return true;
  }

  private bump(map: Map<PlayerId, number>, id: PlayerId, by: number): void {
    map.set(id, (map.get(id) ?? 0) + by);
  }

  // ---------- reading the room ----------

  private observe(view: GameView): void {
    const me = view.me;
    if (!me) return;
    const { table } = this.host;
    const kills = (id: PlayerId) => isKillerRole(view.players.find((p) => p.id === id)?.role ?? 'guest');
    const iKill = isKillerRole(me.role);
    const living = view.players.filter((p) => p.alive).map((p) => p.id);

    if (view.phase === 'MORNING' && view.lastNight?.murdered) table.buried(view.lastNight.murdered);

    // Table talk: the room's shared read of everyone, plus this bot's own smaller gut feeling.
    if (view.phase === 'PARLOUR') {
      table.talk(view.round, living);
      if (!iKill && this.once(`talk:${view.round}`)) {
        for (const id of living) if (id !== me.id) this.bump(this.gut, id, gaussian(this.rand) * BOT_PARAMS.gutNoise);
      }
    }

    const out = view.lastCellar;
    if (view.phase === 'REVEAL' && out && view.revealedBallots) {
      table.reveal(view.round, out, view.revealedBallots);
      if (iKill && this.once(`reveal:${view.round}:${out.id}`)) {
        for (const [by, target] of Object.entries(view.revealedBallots)) if (kills(target)) this.bump(this.danger, by, 1.5);
      }
    }
  }

  /** How suspicious this bot finds a player: the table's view, its own gut, and anything it knows for sure. */
  private suspicion(view: GameView, id: PlayerId): number {
    const finding = view.findings?.find((f) => f.target === id);
    if (finding) return finding.killer ? 99 : -99;
    return this.host.table.suspicion(id) + (this.gut.get(id) ?? 0);
  }

  /** How many bots are accusing each player this round, leaving out the accusers `skip` picks. */
  private heat(view: GameView, skip: (by: PlayerId) => boolean = () => false): Map<PlayerId, number> {
    const counts = new Map<PlayerId, number>();
    for (const [by, target] of this.host.table.accusers(view.round)) if (!skip(by)) counts.set(target, (counts.get(target) ?? 0) + 1);
    return counts;
  }

  private best(ids: PlayerId[], score: (id: PlayerId) => number): PlayerId | undefined {
    let top: PlayerId | undefined;
    let topScore = -Infinity;
    for (const id of ids) {
      const s = score(id) + this.rand() * 0.05; // break ties at random
      if (s > topScore) [top, topScore] = [id, s];
    }
    return top;
  }

  /** Who to accuse or vote for, out of `options`. */
  private suspect(view: GameView, options: PlayerId[]): PlayerId | undefined {
    const me = view.me!;
    const kills = (id: PlayerId) => isKillerRole(view.players.find((p) => p.id === id)?.role ?? 'guest');
    const herd = (heat: Map<PlayerId, number>, id: PlayerId) => BOT_PARAMS.herd * Math.min(3, heat.get(id) ?? 0);
    if (isKillerRole(me.role)) {
      // Killers follow the room, they don't lead it: they join whichever Guest the table
      // already suspects. Counting each other's accusations would let two Killers start a
      // stampede on their own, which no table of people would fall for every single round.
      const heat = this.heat(view, kills);
      const guests = options.filter((id) => !kills(id));
      return this.best(guests.length ? guests : options, (id) => this.host.table.suspicion(id) + herd(heat, id));
    }
    // Guests trust their own read first, and lean a little toward whoever the others accuse.
    const heat = this.heat(view, (by) => by === me.id);
    return this.best(options, (id) => this.suspicion(view, id) + herd(heat, id));
  }

  // ---------- acting ----------

  private plan(view: GameView): void {
    const me = view.me!;
    const { table } = this.host;
    const alive = (id: PlayerId) => !!this.view!.players.find((p) => p.id === id)?.alive;
    const others = () => this.view!.players.filter((p) => p.alive && p.id !== me.id).map((p) => p.id);
    const nameOf = (id: PlayerId) => this.view!.players.find((p) => p.id === id)?.name ?? 'someone';
    const say = (lines: readonly string[], target?: PlayerId) => {
      const line = lines[Math.floor(this.rand() * lines.length)]!;
      this.host.say(target ? fill(line, nameOf(target)) : line);
    };
    // At a big table not every bot speaks every round, or the parlour is a wall of text.
    const chatty = () => this.rand() < 4 / Math.max(4, others().length);

    switch (view.phase) {
      case 'PARLOUR':
        // An Inspector with a Killer to name, or one already out in the open, shares what the night showed.
        if (me.role === 'inspector') {
          this.later(3, 9, (v) => {
            const news = (v.findings ?? []).some((f) => f.killer && alive(f.target));
            if (table.isOut(me.id) || (news && this.rand() < BOT_PARAMS.claim)) table.comeClean(me.id, v.findings ?? [], alive);
          });
        }
        this.later(2, 10, (v) => {
          if (this.rand() < 0.12) return void (chatty() && say(LINES.clueless));
          const target = this.suspect(v, others());
          if (!target) return;
          table.accuse(v.round, me.id, target);
          if (chatty()) say((this.heat(v).get(target) ?? 0) >= 2 ? LINES.agree : LINES.accuse, target);
        });
        // A second look once the room has shown its hand.
        return this.later(11, 22, (v) => {
          const heat = this.heat(v);
          const mine = heat.get(me.id) ?? 0;
          if (mine >= 2 && mine >= Math.max(...heat.values())) {
            if (!table.plead(me.id, me.role, v.findings ?? [], alive)) say(LINES.defend);
            const accusers = table.accusers(v.round).filter(([, target]) => target === me.id).map(([by]) => by);
            const back = this.suspect(v, accusers.filter(alive));
            if (back) table.accuse(v.round, me.id, back);
          } else {
            const target = this.suspect(v, others());
            if (target) table.accuse(v.round, me.id, target);
          }
        });

      case 'VOTE':
        return this.later(2, 10, (v) => {
          const vote = v.vote;
          if (!vote || vote.myBallot) return;
          const target = this.suspect(v, others().filter((id) => !vote.candidates || vote.candidates.includes(id)));
          if (target) this.host.act({ type: 'vote', target });
        });

      case 'NIGHT': {
        if (!view.night) return;
        // Everybody picks on the same clock, Killers included: see partnerPicks.
        return this.later(4, 13, (v) => {
          if (!v.night || v.night.myPick) return;
          const target = this.nightPick(v);
          if (target) this.host.act({ type: 'nightPick', target });
        });
      }
    }
  }

  private nightPick(view: GameView): PlayerId | undefined {
    const me = view.me!;
    const { table } = this.host;
    const living = view.players.filter((p) => p.alive).map((p) => p.id);
    const others = living.filter((id) => id !== me.id);
    const kills = (id: PlayerId) => isKillerRole(view.players.find((p) => p.id === id)?.role ?? 'guest');

    if (isKillerRole(me.role)) {
      // Bots agree with whichever Killer chose first.
      const earlier = Object.entries(view.night!.killerPicks ?? {}).find(([id]) => id !== me.id)?.[1];
      if (earlier) return earlier;
      const prey = others.filter((id) => !kills(id));
      const exposed = table.claimants().map(([id]) => id).filter((id) => prey.includes(id));
      if (exposed.length && this.rand() < BOT_PARAMS.hunt) return exposed[0];
      return this.best(prey, (id) => (this.danger.get(id) ?? 0) + table.accusedCount(id, kills));
    }
    if (me.role === 'doctor') {
      const allowed = living.filter((id) => id !== view.night!.cantGuard && (id !== me.id || view.rules?.doctorSelf));
      const inspector = table.claimants().find(([id, role]) => role === 'inspector' && allowed.includes(id))?.[0];
      if (inspector && this.rand() < BOT_PARAMS.escort) return inspector;
      if (allowed.includes(me.id) && this.rand() < BOT_PARAMS.selfCare) return me.id;
      const patients = allowed.filter((id) => id !== me.id);
      return this.best(patients, (id) => -this.suspicion(view, id) + this.rand()) ?? allowed[0];
    }
    if (me.role === 'inspector') {
      const looked = new Set((view.findings ?? []).map((f) => f.target));
      const fresh = others.filter((id) => !looked.has(id));
      return this.best(fresh.length ? fresh : others, (id) => this.suspicion(view, id));
    }
    return this.best(others, (id) => this.suspicion(view, id));
  }
}
