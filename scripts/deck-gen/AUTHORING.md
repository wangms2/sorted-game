# Card Authoring Guide

Cards are the items players drag into a ranked order. Each deck has exactly **25 cards**;
five are dealt at random per player per round.

## The game's purpose

Sorted is about **learning about your friends**. A player ranks their own five cards, and
everyone else tries to guess that exact ranking. A deck only works if a friend's ranking
would actually **teach you something about them**.

## Prompt rules

A player should know what to rank after one read.

1. **Ask a short, direct question.** Never "Rank these by...". The screen already shows Most and Least.
2. **About 10 words or fewer**, 60 characters at most.
3. **Say what goes at the top**, with a word like most, first, longest or best.
4. **Everyday words, one idea.** No double negatives, no setup to explain.
5. **Clear without the label.** If it needs a second read, rewrite it or cut the deck.

| Bad | Good |
|---|---|
| `Rank these by how much they help you when you are going through something hard.` | `What helps you most when life gets hard?` |
| `Rank these by how long you would hold a grudge over them.` | `What would you hold a grudge over longest?` |

## Hard constraints (enforced by `assemble.mjs`)

- Prompts: 60 characters at most, second person, one sentence, not starting with "Rank".
- Exactly 25 cards per deck, each **40 characters or fewer**. Target 2-5 words.
- No duplicate card text within a deck, and no card text in more than two decks.
- At least 40 decks marked `personal`, since the Close Friends mood deals those first.

## Card writing rules

1. **Swap test.** For any two cards, you can describe a believable person who ranks them either way. This is the most important rule.
2. **Same weight.** Similar severity, cost and effort, so no card is the obvious first or last. Cheating next to Being messy fails.
3. **Story test.** The top or bottom pick should make someone ask "wait, why?"
4. **Rank attitude, never fact.** No trivia or recall. Absurd decks ask what you'd enjoy or put up with, not "could you beat it in a fight", since size settles that.
5. **Answer the prompt.** Read the prompt, then the card, and check it parses. Keep one grammatical shape within a deck.
6. **Roast behavior, never** looks, money, intelligence or relationships.
7. **Friend-and-family safe.** No sex, drugs, heavy trauma, or politics or religion as a wedge. Say "your group", not "your friends", and don't assume a partner, kids, a job or a car.
8. **Second person.** "Your fears", not "My fears", except in quoted lines.
9. **Few brands or dated references** unless the deck is about them (Nostalgia, Apps).
10. **Distinct.** Twenty-five different ideas, not three ideas reworded. If someone could shrug and say two cards are the same answer ("Silence" and "Nobody talking to you"), replace one. The build can't catch this, so read the whole deck.
11. **Clear on one read.** If anyone would ask "what does that mean?", replace the card ("One who slams just one door", "Being untagged"). Funny is fine, a puzzle isn't.

Before adding a silly deck, check that:
- it isn't an ordinary question another deck already asks, in a costume. "Ghost roommates" was the roommate habits deck again.
- "most want" has options someone could actually want.

## Personal decks

Set `personal: true` in `deck-specs.mjs` when a deck is too revealing or teasing for people who just met. The New Friends mood skips these.

## Bad vs. good

| Bad | Why | Good |
|---|---|---|
| `A really good taco from a truck` | Too long and over-described | `Tacos` |
| `Winning the lottery` (in Small Wins) | Not plausibly anyone's #5 | `Finding cash in an old coat` |
| `Being a good person` (in Values) | Nobody ranks this low; no spread | `Loyalty` |
| `Liking a 3-year-old Instagram post` | Recall-flavored, over-specific | `Texting the wrong person` |

## Module format

Cards live in `scripts/deck-gen/decks-NN.mjs`, keyed by deck id. Card ids are generated.

```js
export default {
    foods: [
        'Tacos',
        // ... 25 total
    ],
};
```

## Verifying

From the repo root, run `npm run deck:build`. It assembles `shared/deck.json` and fails
with a list of violations if anything breaks the constraints above.

## Two versions: the player and the guessers

The player ranking their own cards sees "you". Guessers see the same question about that player.

- **`prompt`:** "Where would you most want to live?"
- **`named`:** "Where would {name} most want to live?" Use `{name}` once. No "you", "he" or "she".
- **Awards:** the build also turns `named` into a sentence part for the end-of-game awards, using `statement.mjs`: `fact` ("Nobody guessed \"Paris\" *is where Maya would most want to live*"). Read it in `shared/deck.json` after adding a deck, and add an override if one reads badly. Every deck also needs a line in `lists.mjs` naming the whole ranking ("Wasn't even close ranking *Maya's favorite foods*").
- **Cards:** write them to the player ("Your travels"). The build makes the guesser version ("Their travels") with `voice.mjs`. After adding cards that say "you", check `guessText` in `shared/deck.json`, and add an entry to `OVERRIDES` if it reads badly. This mostly happens when the card already says "they" or "them".
