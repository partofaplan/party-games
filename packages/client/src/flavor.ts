/**
 * Prewritten lines for Chef Crème Brûlée, the dramatic croissant who hosts the show.
 * Phase 5 lets an AI host write fresh ones; these are what the game falls back on.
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

export const CAUSES = [
  'found face-down in the custard',
  'over-proofed. There was nothing anyone could do',
  'slipped on a suspiciously placed banana tart',
  'locked in the walk-in fridge with only a baguette for company',
  'discovered under 40 kilos of icing sugar',
  'whisked away. Literally',
  'caramelised beyond recognition',
  'last seen arguing with the sourdough starter',
  'flattened by a rogue wedding cake',
  'took a blind taste test far too seriously',
  'folded. Gently, but firmly',
  'left in the oven at gas mark 9',
  'glazed. All over. No one knows how',
  'lost a duel with a rolling pin',
] as const;

export const CHEF = {
  roles: [
    'Bonsoir, my little pastries. Some of you are… how you say… rotten.',
    'Welcome to my kitchen! Touch nothing. Trust no one.',
    'Look at your phones. Do not gasp. Gasping is for amateurs.',
  ],
  firstMorning: [
    'A new day! The ovens are warm and so are my suspicions.',
    'Bake well, my friends. One of you is already disappointing me.',
  ],
  quietNight: [
    'Everybody lived? How boring. How suspicious.',
    'Nobody was spoiled. I am almost disappointed.',
    'A peaceful night. I do not trust it.',
  ],
  sleepyStart: ['The Bad Eggs overslept! Typical. No one was spoiled.', 'A gentle first night. Enjoy it. It will not happen again.'],
  mourning: ['Mon dieu! A tragedy! Anyway, breakfast.', 'We will name a croissant in their honour. A small one.', 'So young. So under-baked.'],
  nominate: ['Choose your crew wisely, Head Baker. Or badly. It is funnier.', 'Who do you trust near the sugar?'],
  bake: ['Sugar, please. Only sugar. I am begging.', 'What happens in the pantry… ends up in the cake.'],
  ruined: ['SALT?! In MY kitchen?!', 'This tastes like betrayal. And also salt.', 'Someone in that pantry is a liar and a bad cook.'],
  perfect: ['Magnifique! I am crying. It is the onions. There are no onions.', 'A perfect bake! I take full credit.'],
  table: ['Point your whisks. Accuse with confidence, not evidence.', 'Now we talk. Loudly, and all at once.', 'Somebody here smells of sulphur.'],
  finalTable: [
    'The Final Table! From now on, my ovens stay shut. You will not know what you banished.',
    'No more nights. No more peeking in the oven. Only trust… ha!',
  ],
  vote: ['Vote! And remember: I see everything. The room sees it in a moment.', 'Choose someone to leave my kitchen. Forever.'],
  tie: ['A tie! You cannot even betray each other properly.', 'Again! And this time, commit.'],
  drumroll: ['Let us see what was really baking…', 'Open the oven! Slowly. For drama.'],
  caughtEgg: ['ROTTEN! I knew it. I always knew it.', 'A Bad Egg! Out of my kitchen, you sulphurous little liar!'],
  wrongBaker: ['Oh. Oh no. That one was innocent.', 'A perfectly good baker, thrown away. Bravo, everyone.', 'Faithful. The Bad Eggs are laughing at you.'],
  sealed: ['The oven stays shut. You will find out when the cake is served.', 'Faithful? Rotten? I know. You do not.'],
  night: ['Lights out. Eyes on your own phone, s’il vous plaît.', 'Sleep well. Most of you.'],
  finalVote: ['Serve the cake, or keep baking? It ends only if you ALL agree.', 'Are you sure they are all gone? Sure enough to eat it?'],
  faithfulWin: ['The kitchen is clean! I am so proud. Mostly of myself.', 'Not a rotten egg in sight. Magnifique!'],
  eggsWin: ['The cake is ruined, the Dough is gone, and I am furious.', 'Outplayed by eggs. EGGS.'],
} as const;
