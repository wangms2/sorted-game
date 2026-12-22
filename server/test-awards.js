// Checks which end-of-game awards are picked. Needs no server.
//   node test-awards.js
import { pickAwards } from '../client/src/utils/awards.js';

let passed = 0;
let failed = 0;
function check(name, ok, detail = '') {
    console.log(`  ${ok ? 'PASS' : 'FAIL'} ${name}${ok ? '' : ` ${JSON.stringify(detail)}`}`);
    if (ok) passed++; else failed++;
}

const CARDS = ['a', 'b', 'c', 'd', 'e'];
const people = (...names) => Object.fromEntries(names.map((n) => [n, { name: n }]));

// One turn: the spotlight's ranking is a-e, guesses are strings such as 'abced'
function turn(spotlightId, guesses) {
    const guessScores = {};
    const lists = {};
    for (const [id, text] of Object.entries(guesses)) {
        const guess = text.split('');
        const off = CARDS.map((c, i) => Math.abs(guess.indexOf(c) - i));
        const exact = off.filter((n) => n === 0).length;
        const offByOne = off.filter((n) => n === 1).length;
        guessScores[id] = { points: exact * 2 + offByOne, exact, offByOne, missed: 5 - exact - offByOne };
        lists[id] = guess;
    }
    return {
        spotlightId, fact: 'is the food {name} loves most', list: "{name}'s favorite foods", guessScores, guesses: lists,
        ranking: CARDS.map((id) => ({ id, text: `Card ${id}` })),
    };
}
// "Winner: reason", or undefined if the award was not given
const find = (awards, label) => {
    const award = awards.find((a) => a.label === label);
    return award && `${award.winner}: ${award.reason}`;
};
const all = (history, players) => pickAwards(history, players, { max: 99 });

console.log('\n=== Awards ===');
const trio = people('Ann', 'Bo', 'Cy');

check('no history gives no awards', pickAwards([], trio).length === 0 && pickAwards(undefined, trio).length === 0);

let awards = all([turn('Ann', { Bo: 'abcde', Cy: 'abced' })], trio);
check('Open Book when everyone reads the spotlight', find(awards, 'Open Book') === 'Ann: Everyone nailed Ann\'s favorite foods', awards);
check('Mind Reader is the most exact guesses', find(awards, 'Mind Reader') === 'Bo: 5 exact guesses', awards);
check('So Close counts off-by-one guesses', find(awards, 'So Close') === 'Cy: Off by one 2 times', awards);
check('one spotlight cannot be both most predictable and mysterious',
    !find(awards, 'Most Predictable') && !find(awards, 'Most Mysterious'), awards);

awards = all([turn('Ann', { Bo: 'edcba', Cy: 'debca' })], trio);
check('Plot Twist names the biggest surprise', find(awards, 'Plot Twist') === 'Ann: Nobody guessed "Card a" is the food Ann loves most', awards);
awards = all([turn('Ann', { Bo: 'edcba', Cy: 'abcde' })], trio);
check('no Plot Twist when someone saw it coming', !find(awards, 'Plot Twist'), awards);

const quoted = turn('Ann', { Bo: 'edcba', Cy: 'debca' });
quoted.ranking.forEach((c) => { c.text = '"Hear me out"'; });
check('quoted cards are not quoted twice', find(all([quoted], trio), 'Plot Twist').includes('guessed "Hear me out" is'));

// A guess where no card is within one spot: zero points
const whiff = turn('Ann', { Bo: 'cdeab', Cy: 'abcde' });
check('Total Whiff is about the whole ranking', find(all([whiff], trio), 'Total Whiff') === "Bo: Wasn't even close ranking Ann's favorite foods", find(all([whiff], trio), 'Total Whiff'));

// Bonus rounds: their own award, and nothing added to the others
const bonus = (points) => ({ isBonus: true, spotlightId: null, guessScores: Object.fromEntries(
    Object.entries(points).map(([id, n]) => [id, { points: n, exact: Math.floor(n / 2), offByOne: n % 2 }])) });
const plain = [turn('Ann', { Bo: 'abcde', Cy: 'bacde' })];
awards = all([...plain, bonus({ Ann: 4, Bo: 7, Cy: 9 }), bonus({ Ann: 3, Bo: 6, Cy: 8 })], trio);
check('Group Mind adds up bonus rounds', find(awards, 'Group Mind') === 'Cy: Closest to what the group thinks: 17 bonus round points', awards);
check('other awards ignore bonus rounds', awards.filter((a) => a.label !== 'Group Mind').map((a) => a.reason).sort().join()
    === all(plain, trio).map((a) => a.reason).sort().join(), awards);
const tied = { isBonus: true, spotlightId: null, guessScores: { Ann: { points: 6, exact: 2 }, Bo: { points: 6, exact: 3 }, Cy: { points: 6, exact: 3 } } };
check('Group Mind ties go to more exact spots, then are shared', /^Bo & Cy: /.test(find(all([...plain, tied], trio), 'Group Mind')));
const crowd = people('Ann', 'Bo', 'Cy', 'Di', 'Ed');
check('Group Mind still shows when many tie', /^4-way tie: /.test(find(all([...plain, bonus({ Ann: 6, Bo: 6, Cy: 6, Di: 6, Ed: 2 })], crowd), 'Group Mind')));
check('no Group Mind without a bonus round', !find(all(plain, trio), 'Group Mind'));

awards = all([turn('Ann', { Bo: 'abcde' }), turn('Bo', { Ann: 'bcdea' })], trio);
check('two tied players share an award', !find(all([turn('Cy', { Ann: 'abcde', Bo: 'abcde' })], trio), 'Mind Reader').includes('Cy')
    && find(all([turn('Cy', { Ann: 'abcde', Bo: 'abcde' })], trio), 'Mind Reader') === 'Ann & Bo: 5 exact guesses', awards);

const four = people('Ann', 'Bo', 'Cy', 'Di');
awards = all([turn('Di', { Ann: 'abcde', Bo: 'abcde', Cy: 'abcde' })], four);
check('a three-way tie gives no award', !find(awards, 'Mind Reader'), awards);

const early = (s, others) => turn(s, { ...Object.fromEntries(others.map((n) => [n, 'abcde'])), Di: 'edcba' });
const late = (s, others) => turn(s, { ...Object.fromEntries(others.map((n) => [n, 'cdeab'])), Di: 'abcde' });
awards = all([
    early('Ann', ['Bo', 'Cy']), early('Bo', ['Ann', 'Cy']), early('Cy', ['Ann', 'Bo']),
    turn('Di', { Ann: 'cdeab', Bo: 'cdeab', Cy: 'cdeab' }),
    late('Ann', ['Bo', 'Cy']), late('Bo', ['Ann', 'Cy']), late('Cy', ['Ann', 'Bo']), late('Ann', ['Bo', 'Cy']),
], four);
check('Comeback Kid climbs from halfway to the end', /^Di: Climbed from 4th to 1st$/.test(find(awards, 'Comeback Kid') || ''), awards);

// Someone left: their turns and guesses must not appear
awards = all([turn('Gone', { Ann: 'abcde', Bo: 'abcde' }), turn('Ann', { Bo: 'abced', Gone: 'abcde' })], trio);
check('players who left get no awards', awards.length > 0 && awards.every((a) => !/Gone|undefined|Unknown/.test(a.winner + a.reason)), awards);

// Team games: the MVP is on the winning team, and teammates agreeing isn't a Mind Meld
const teams = { Ann: { name: 'Ann', team: 0 }, Bo: { name: 'Bo', team: 0 }, Cy: { name: 'Cy', team: 0 }, Di: { name: 'Di', team: 1 }, Ed: { name: 'Ed', team: 1 } };
const teamAwards = (history, winningTeam) => pickAwards(history, teams, { isTeamGame: true, winningTeam });
const teamTurns = [turn('Ann', { Bo: 'abcde', Cy: 'abced' }), turn('Bo', { Ann: 'abced', Cy: 'abced' }), turn('Di', { Ed: 'abcde' }), turn('Ed', { Di: 'abcde' })];
awards = teamAwards(teamTurns, 0);
check('MVP: best average on the winning team', awards[0].label === 'MVP' && awards[0].winner === 'Bo' && /10 of 10/.test(awards[0].reason), awards[0]);
check('MVP: ties share it', teamAwards(teamTurns, 1)[0].winner === 'Ed & Di', teamAwards(teamTurns, 1)[0]);
check('no MVP without a winner, and no Mind Meld or Comeback Kid in teams', !teamAwards(teamTurns, null).some((a) => ['MVP', 'Mind Meld', 'Comeback Kid'].includes(a.label)));

// Many random games: always at most six (3 players can tie on so much that only 1 or 2 are left), no repeats, and awards are shared around
const shuffled = () => CARDS.slice().sort(() => Math.random() - 0.5).join('');
let sane = true;
let spread = 0;
const counts = {};
const GAMES = 3000;
for (let g = 0; g < GAMES; g++) {
    const names = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7', 'P8', 'P9', 'P10'].slice(0, 3 + (g % 8));
    const history = names.map((s) => turn(s, Object.fromEntries(names.filter((n) => n !== s).map((n) => [n, shuffled()]))));
    if (g % 2) history.push(bonus(Object.fromEntries(names.map((n, i) => [n, i === g % names.length ? 9 : 4]))));
    const picks = pickAwards(history, people(...names));
    const labels = picks.map((a) => a.label);
    if (picks.length < (names.length === 3 ? 1 : 3) || picks.length > 6 || new Set(labels).size !== labels.length) sane = false;
    if ((g % 2 === 1) !== labels.includes('Group Mind')) sane = false;
    if (picks.some((a) => /undefined|NaN|Infinity|\{name\}/.test(a.winner + a.reason + a.color))) sane = false;
    spread += new Set(picks.flatMap((a) => a.ids)).size;
    labels.forEach((l) => { counts[l] = (counts[l] || 0) + 1; });
}
check('a sensible number of different awards in every random game', sane);
check('awards reach several players', spread / GAMES > 3, spread / GAMES);
console.log(`  average players with an award: ${(spread / GAMES).toFixed(1)}`);
console.log('  how often each award shows:', Object.fromEntries(
    Object.entries(counts).sort((a, b) => b[1] - a[1]).map(([l, n]) => [l, `${Math.round((n / GAMES) * 100)}%`])));

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
