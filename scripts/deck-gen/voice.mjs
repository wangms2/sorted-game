// Cards are written to the player ranking them ("Your travels"). Guessers see the
// same card about someone else ("Their travels"). This rewrites a card for guessers.

// Cards here are things said to or by someone, titles or songs, so "you" stays.
const KEEP_AS_IS = new Set([
    'compliments', 'hard_to_admit', 'advice', 'icebreakers', 'excuses', 'karaoke',
    'last_words', 'warning_label', 'catchphrase', 'life_movie', 'childhood_games', 'life_lessons',
]);

// Cards that need their own wording, mostly because they already say "they" or "them".
const OVERRIDES = {
    'Admitting you warned them': 'Admitting they were warned about it',
    'Checking their phone while you talk': 'Checking a phone while they talk',
    'Being nice only when they need you': "Being nice only when it's useful",
    'Losing something you lent them': 'Losing something they lent out',
    'Blaming you for their mistake': "Blaming them for someone else's mistake",
    'Telling someone you love them': 'Saying "I love you" to someone',
    'Telling a friend they hurt you': 'Telling a friend that something hurt',
    'They remember your birthday': 'The club remembers their birthday',
    "Forgetting they've met you": 'Forgetting having met them',
    "Text them once you're outside": 'Text everyone once outside',
    'Wait for them to find you': 'Wait to be found',
    "Decide you don't need any": "Decide friends aren't needed",
    'Blame the photo you showed them': 'Blame the photo the barber saw',
    'Playing your song at their party': 'Playing their song at another party',
    'Nobody can text you there': 'Nobody can text them there',
    'A waiter hearing you say "you too"': 'Saying "you too" to a waiter',
    "Telling a host you're leaving": "Telling a host it's time to leave",
    'Reading your texts over your shoulder': 'Reading texts over their shoulder',
};

const SUBJECT_VERBS = /^(were|are|have|had|do|don't|didn't|hate|love|like|can|can't|should|shouldn't|need|needed|talked?|left|handle|want|get|felt?|sleep|know|picked|made|judged|grew|played|read|had|watched|laugh|really|showed|ordered|missed|found|posted|sent|gave|got|said|look|sound|overthink|procrastinate|spent|napped|slept|paid|walk|locked|go|regret|trust|outrank|dislike|lent|forgot|dropped|signed|mentioned|see|clap|hiccup|narrate|sneeze|wave|always|must|enter|arrive|lie|say|own|leave|hit|talk|miss|replied|fell|thought|saw|opened|lost|asked|wanted|just)$/;
// "Making you laugh" is the exception to the verb list above
const ALWAYS_OBJECT_AFTER = /^making$/i;
const OBJECT_AFTER = /(ing|^(for|with|to|of|about|without|behind|beside|over|on|at|against|after|everyone|but|near|around|by|remember|call|pet|find))$/i;

function rewrite(text) {
    const matchCase = (from, to) => (/^[A-Z]/.test(from) ? to[0].toUpperCase() + to.slice(1) : to);
    if (/\b(love|thank) you\b/i.test(text)) return text; // "Saying I love you first"
    return text
        .replace(/\byourself\b/gi, (m) => matchCase(m, 'themselves'))
        .replace(/\byours\b/gi, (m) => matchCase(m, 'theirs'))
        .replace(/\byour\b/gi, (m) => matchCase(m, 'their'))
        .replace(/\byou('re|'ve|'d|'ll)/gi, (m, end) => matchCase(m, `they${end}`))
        .replace(/\byou\b/gi, (m, at, whole) => {
            const before = whole.slice(0, at).trim().split(/\s+/).pop() || '';
            const after = (whole.slice(at + 3).trim().split(/\s+/)[0] || '').replace(/[.,!?]$/, '').toLowerCase();
            const isObject = !after || ALWAYS_OBJECT_AFTER.test(before) || (OBJECT_AFTER.test(before) && !SUBJECT_VERBS.test(after));
            return matchCase(m, isObject ? 'them' : 'they');
        });
}

export function cardForGuessers(deckId, text) {
    if (KEEP_AS_IS.has(deckId)) return text;
    const override = OVERRIDES[text];
    if (override) return override;
    // Leave quoted speech alone
    return text.split(/("[^"]*")/).map((part) => (part.startsWith('"') ? part : rewrite(part))).join('');
}

export const overriddenCards = Object.keys(OVERRIDES);
