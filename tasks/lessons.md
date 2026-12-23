# Lessons Learned

(Updated after corrections from the user)

## Stale Client Build
- **Always rebuild client dist after making client-side changes** — the production server serves from `client/dist/`, not the source files
- After implementing features that span both client and server (like SYNC_GUESS), verify the built JS contains the new code: `grep -c "sync_guess" client/dist/assets/*.js`
- The `npm run build` from the root package.json runs `cd client && npm run build`

## Socket ID Remapping
- When remapping socket IDs (in `reconnectPlayer`, `rejoinAsPlayer`), ALL hotSeat maps keyed by socketId must be updated: `playerShuffles`, `roundScores`, `playerId`, `coopSecondId`
- Easy to miss new maps added later — treat this as a checklist item when adding new per-player data to hotSeat

## Generated Content Files
- `shared/deck.json` is **generated**, not source. Edit `scripts/deck-gen/deck-specs.mjs` (labels/prompts/tiers) or `scripts/deck-gen/decks-*.mjs` (cards), then run `npm run deck:build`
- The assembler doubles as the validator — it fails the build on style-guide violations, so there is no separate lint step to remember

## Committed node_modules
- `client/node_modules` and `client/dist` are tracked in git and there is no `.gitignore`
- Never `rm -rf client/node_modules` to fix a build — it produces a 1,200-file diff. If a reinstall is unavoidable, restore afterwards with `git checkout -- client/node_modules client/package-lock.json && git clean -fdq client/node_modules`

## Deck Prompts
- **Prompts are short, direct questions**, never "Rank these by...". The player should know what to rank after one read. See `scripts/deck-gen/AUTHORING.md`
- No card should be the obvious first or last pick, especially in absurd decks
- Keep lobby settings minimal. One simple choice with a good default beats a slider

## Visual Design
- **Orange is part of Sorted's identity.** Tweak its shade, don't replace it
- Keep colors soft and slightly muted. Bright primary colors feel wrong for this game, name tags included

## Copy
- Plain, short wording. No three-beat slogans like "Rank it. Guess it. Prove it."
- Don't label what's already obvious. If a heading repeats the line next to it, cut it

- Explain the game once. Don't split instructions by mode or name the modes; add one line for what differs.
- Every tap that does something invisible (like copying) needs visible feedback.

- With dnd-kit, use `CSS.Translate` for lists with mixed heights and never override the `transition` from `useSortable`. Overriding it makes cards jump on release.
- Check animations by measuring frames during a drag, not only with still screenshots.
- Keep the reveal page short. New information goes inside an existing card where possible.

- Aim for pages that fit without scrolling on a 390 x 664 visible area. Use `short:` (under 800px tall) to tighten spacing, and `min-h-dvh`, never `min-h-screen`, which scrolls on iPhones.
- Edit values in place. Do not open a second box for something the button itself can hold.
- No emoji as icons for new features. They look lazy and generic. Use the game's own cards, colors and type.
- The user turned down character art on the award cards. Keep them plain: colored strip, name, reason.
- When an award is about one question, say it as one sentence: Nobody guessed "Seeing the world" would make life feel most complete for Maya. Not a question followed by an answer.
- Match the wording to what was scored. Total Whiff is about all five cards, so it can't end in "loves most", which is only the top card.
- Don't put a message in an orange box with a dark edge. It looks like a button.

## Self-contained tests each need their own port
`test-names.js` first used a port that `test-stats.js` also starts a server on, so they only failed when run together. Before picking a port, check it with `grep -n "31[0-9][0-9]" server/test-*.js`.

## A player can reach the spotlight without a ranking
Someone who dropped before ranking and came back before their turn had `ranking: null`, and revealing it crashed the server for every room. Before a turn starts, check the player has cards, and fill in their draft or dealt order.

## Removing someone mid-game
Removing the Spotlight player crashed the server for every room, because the reveal looked them up after they were gone. Anything that removes a player must also move the game on (`carryOnWithout`).

## Waiting for everyone
- "Everyone is ready" must be re-checked when someone drops out or is removed, not only when someone taps. Otherwise the game can wait forever.
- If a tap can move to another screen in the same phase, a double tap must not count twice.

## New game modes
- Say who guesses whom in one plain sentence before building. I built teams guessing the same person; the user meant each team guessing its own.

## Checking the real app
- Browser checks must cover a dropped connection, not just a page reload. Reloading rejoined the room, so nobody noticed that a dropped connection left the screen frozen.

## Tests with random games
- Any test that plays a random game to the end can finish in a tie, which goes to Sudden Death. Accept both endings, and end Sudden Death before Play Again.

## Shell commands
- Never run `cat` without a file: it waits for input forever, and everything after it silently never runs. Check that a test file really changed before blaming the test.

## Showing the same thing twice
- Before adding a box to a screen, check whether one already there covers it. The reveal had this turn's points at the top and the leaderboard at the bottom; the user wanted one box with totals and a small "+X" once scored.

## Showing people new information
- When a screen starts showing other people's choices, check what they can still change. Teammates' guesses appeared after locking in while "Change my order" was still there, so the average could be steered. The user spotted it.

- **Cards that mean the same thing:** after writing or changing a deck, read all 25 cards together and replace any that give the same answer in other words. Checking for duplicate text doesn't find these.
- **Silly decks:** the ghost roommate deck was cut because the question needed explaining, nobody would want any of the options, and it repeated the roommate deck. Check all three before adding one, and replace any card a player would have to ask about.
