/**
 * Prewritten lines for Graves, the butler of Mothwick Manor, who hosts the evening with the
 * weary calm of a man who has mopped up after worse. Phase 5 lets an AI host write fresh
 * ones; these are what the game falls back on.
 */
function hash(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) h = Math.imul(h ^ text.charCodeAt(i), 16777619);
  return h >>> 0;
}

/** The same key always gives the same line, so a refresh doesn't change what the TV says. */
export function pickLine(lines: readonly string[], key: string): string {
  return lines[hash(key) % lines.length]!;
}

/** How the night's victim was found. Always "was …". */
export const CAUSES = [
  'found in the library, under the heaviest possible dictionary',
  'discovered in the fountain. The fountain has been dry since 1904',
  'flattened by a chandelier that had been perfectly secure for 200 years',
  'found in a suit of armour. Nobody knows how. The armour is two sizes too small',
  'last seen following a mysterious note marked "definitely not a trap"',
  'poisoned by the soup. Everyone had the soup. Curious',
  'pushed down the dumbwaiter, which the manor does not have',
  'found in the greenhouse, strangled by a houseplant with an alibi',
  'discovered behind the bookcase that nobody knew was a door',
  'struck by a falling portrait of themselves',
  'found at the bottom of the grand staircase, the middle of it, and the top',
  'smothered with a cushion embroidered "Home Sweet Home"',
  'locked in the wine cellar with a very good vintage and a very bad draught',
  'bonked with the dinner gong. It rang for some time',
] as const;

export const HOST = {
  tutorial: ['Do pay attention. I shall only explain this once per evening.', 'A brief orientation, before the screaming starts.'],
  roles: [
    'Good evening. One or more of you is a murderer. Drinks are in the parlour.',
    'Welcome to Mothwick Manor. Do try not to bleed on the carpets.',
    'Consult your telephones. Discreetly. Gasping is frowned upon.',
  ],
  night: ['Lights out. Eyes on your own telephone, if you please.', 'Sleep well. Most of you.', 'Everybody has someone to choose tonight. Do get on with it.'],
  firstNight: ['His Lordship is dead, the doors are locked, and it is bedtime. Good luck.', 'The first night. I have counted the guests. I shall count again at breakfast.'],
  mourning: ['How dreadful. I shall fetch the mop.', 'We shall remember them fondly, and briefly.', 'Another one. The carpets will never recover.'],
  survived: ['Somebody was attacked, and somebody is annoyingly hard to kill.', 'A full house at breakfast. I had only laid for fewer.', 'Everyone survived. I do not trust it.'],
  quietFirstNight: ['The killers lay low last night. Enjoy it. It will not happen twice.', 'A quiet first night. I shall air out the spare coffins regardless.'],
  parlour: ['Phones down, voices up. Accuse with confidence, not evidence.', 'Now we talk. Loudly, and all at once, as is tradition.', 'Somebody in this room is lying. Possibly everybody.'],
  vote: ['Vote. Every ballot will be read aloud, so do choose with courage.', 'Select someone for the cellar. It is quite damp.'],
  tie: ['A tie. You cannot even condemn one another properly.', 'Again, please. With conviction this time.'],
  drumroll: ['Let us see who we have locked away…', 'One moment. I am searching their pockets.'],
  caughtKiller: ['A KILLER. I never liked them. I like so few people.', 'Guilty! Do mind the step on your way down.'],
  caughtMastermind: ['The Mastermind! And such lovely manners, too.', 'The brains of the operation, in my cellar. I shall charge rent.'],
  wrongGuest: ['Ah. That one was innocent. How awkward for everyone.', 'An innocent guest, locked in the cellar. Well done, all.', 'Innocent. The killers send their thanks.'],
  wrongInspector: ['You have locked up the Inspector. The one person doing any work.', 'That was the Inspector. The killers could not have planned it better.'],
  wrongDoctor: ['The Doctor. In the cellar. Do try not to need one tonight.', 'That was the Doctor. I shall look out the bandages myself.'],
  guestsWin: ['The manor is safe. I shall put the kettle on.', 'Not a killer left standing. His Lordship would be… mildly pleased.'],
  killersWin: ['The guests are outnumbered, the doors are locked, and I shall be needing a new position.', 'Outwitted. In evening wear, no less.'],
} as const;

/** The how-to-play intro: one entry per slide. Keep the count equal to TUTORIAL_SLIDES. */
export const TUTORIAL = [
  { icon: '🏚️', title: 'Welcome to Mothwick Manor', body: 'Lord Mothwick is dead and the doors are locked. Most of you are innocent Guests. A few of you are secretly Killers. Your phone will tell you which.' },
  { icon: '🌙', title: '1. Night', body: 'Every night, everyone picks one person on their phone. The Killers pick who dies. Everybody else is picking too, so nobody can tell who is who.' },
  { icon: '🗣️', title: '2. Morning in the parlour', body: 'This screen shows who was murdered. Then put your phones down and talk it over, out loud. Accuse, defend, bluff.' },
  { icon: '🗳️', title: '3. Vote someone into the cellar', body: 'Everyone votes in secret, then every vote is read out. Whoever gets the most is locked in the cellar, and the door shows what they really were.' },
  { icon: '🔎', title: 'Secret helpers', body: 'The Inspector checks one person each night: Killer or not? The Doctor guards one person each night: they cannot be murdered. A Mastermind, if there is one, is a Killer who fools the Inspector.' },
  { icon: '🏆', title: 'How it ends', body: 'Guests win when every Killer is in the cellar. Killers win when they are no longer outnumbered. If you die you become a ghost: watch, but no hints.' },
] as const;
