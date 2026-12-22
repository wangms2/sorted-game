// Awards Night: picks the best few end-of-game awards from the game's history.
//
// Three spots go to rare moments and the rest to regular awards. If either kind runs
// out, the other fills the gap. Each pick favors players who have no award yet.
// Bonus rounds have their own award, which always gets a spot. So does MVP in team games.
//
// Each award: { label, winner, reason, color, ids }, plus isPersonal if it quotes a personal deck
//
// history: one entry per spotlight turn:
//   { spotlightId, fact, list, isPersonal, guessScores: { id: { points, exact, offByOne } },
//     guesses: { id: [cardId] }, ranking: [{ id, text }] }
//   and one per bonus round: { isBonus: true, spotlightId: null, guessScores }

const MAX_AWARDS = 6;
const RARE_SPOTS = 3;

// Card colors: muted, and dark enough for white text
const BLUE = '#56699B';
const PLUM = '#8F5377';
const TEAL = '#3A766F';
const RED = '#A04F4B';
const OLIVE = '#6B6F3C';
const PURPLE = '#6F5B9A';

const ORDINALS = ['1st', '2nd', '3rd', '4th', '5th', '6th', '7th', '8th', '9th', '10th'];
const average = (list) => list.reduce((sum, v) => sum + v, 0) / list.length;
const quote = (text) => (text.startsWith('"') ? text : `"${text.replaceAll('"', "'")}"`);

// The entries of a { id: value } map that share the highest value
function topIds(values) {
    const best = Math.max(...Object.values(values));
    return { best, ids: Object.keys(values).filter((id) => values[id] === best) };
}

const strongest = (list) => [...list].sort((a, b) => b.strength - a.strength)[0];

function pairsOf(ids) {
    return ids.flatMap((a, i) => ids.slice(i + 1).map((b) => [a, b]));
}

// Each function below returns one award or undefined

function openBook(history, name) {
    return strongest(history.flatMap((turn) => {
        const points = Object.values(turn.guessScores).map((s) => s.points);
        if (points.length < 2 || points.some((p) => p < 8)) return [];
        return {
            label: 'Open Book', color: TEAL, ids: [turn.spotlightId], strength: average(points),
            winner: name(turn.spotlightId), reason: `Everyone nailed ${turn.list}`, isPersonal: turn.isPersonal,
        };
    }));
}

function stumpedEveryone(history, name) {
    return strongest(history.flatMap((turn) => {
        const points = Object.values(turn.guessScores).map((s) => s.points);
        if (points.length < 2 || points.some((p) => p > 3)) return [];
        return {
            label: 'Stumped Everyone', color: PLUM, ids: [turn.spotlightId], strength: -average(points),
            winner: name(turn.spotlightId), reason: `Nobody could rank ${turn.list}`, isPersonal: turn.isPersonal,
        };
    }));
}

// Two guessers whose guesses for other people match at least 4 cards in 5
function mindMeld(history, name, ids) {
    return strongest(pairsOf(ids).flatMap(([a, b]) => {
        const matches = history
            .filter((turn) => turn.guesses[a] && turn.guesses[b])
            .map((turn) => turn.guesses[a].filter((card, i) => card === turn.guesses[b][i]).length);
        if (!matches.length || average(matches) < 4) return [];
        return {
            label: 'Mind Meld', color: PURPLE, ids: [a, b], strength: average(matches),
            winner: `${name(a)} & ${name(b)}`, reason: `${Math.round(average(matches) * 20)}% of their guesses matched`,
        };
    }));
}

function oneSided(pairPoints, name, ids) {
    return strongest(pairsOf(ids).flatMap(([a, b]) => [[a, b], [b, a]]).flatMap(([a, b]) => {
        const there = pairPoints[a]?.[b];
        const back = pairPoints[b]?.[a];
        if (!there || !back || average(there) < 8 || average(back) > 2) return [];
        return {
            label: 'One-Sided', color: RED, ids: [a, b], strength: average(there) - average(back),
            winner: name(a), reason: `Knows ${name(b)}, but not the other way around`,
        };
    }));
}

// Biggest climb between the halfway point and the end, two places or more
function comebackKid(history, name, ids, tiebreakWinnerId) {
    if (history.length < 4) return undefined;
    const totals = Object.fromEntries(ids.map((id) => [id, 0]));
    const place = (id) => 1 + ids.filter((other) => totals[other] > totals[id]).length;
    let halfway;
    history.forEach((turn, i) => {
        for (const [id, score] of Object.entries(turn.guessScores)) {
            if (id in totals) totals[id] += score.points;
            if (turn.spotlightId in totals) totals[turn.spotlightId] += score.exact;
        }
        if (i + 1 === Math.floor(history.length / 2)) {
            halfway = Object.fromEntries(ids.map((id) => [id, place(id)]));
        }
    });
    if (tiebreakWinnerId in totals) totals[tiebreakWinnerId] += 0.5; // so only the Sudden Death winner is 1st
    return strongest(ids.flatMap((id) => {
        const climbed = halfway[id] - place(id);
        if (climbed < 2) return [];
        return {
            label: 'Comeback Kid', color: BLUE, ids: [id], strength: climbed,
            winner: name(id), reason: `Climbed from ${ORDINALS[halfway[id] - 1]} to ${ORDINALS[place(id) - 1]}`,
        };
    }));
}

// A top pick that every guesser put third or lower
function plotTwist(history, name) {
    return strongest(history.flatMap((turn) => (turn.ranking || []).slice(0, 1).flatMap((card) => {
        const misses = Object.values(turn.guesses).map((guess) => guess.indexOf(card.id));
        if (misses.length < 2 || misses.some((m) => m < 2)) return [];
        return {
            label: 'Plot Twist', color: OLIVE, ids: [turn.spotlightId], strength: average(misses),
            winner: name(turn.spotlightId), reason: `Nobody guessed ${quote(card.text)} ${turn.fact}`, isPersonal: turn.isPersonal,
        };
    })));
}

// Zero points: every card was at least two spots off
function totalWhiff(history, name) {
    return strongest(history.flatMap((turn) => Object.entries(turn.guessScores)
        .filter(([, score]) => score.points === 0)
        .map(([id]) => ({
            label: 'Total Whiff', color: PLUM, ids: [id, turn.spotlightId], strength: 0,
            winner: name(id), reason: `Wasn't even close ranking ${turn.list}`, isPersonal: turn.isPersonal,
        }))));
}

// "Maya, Theo & Sam"
const listWinners = (ids, name) => (ids.length > 3 ? `${ids.length}-way tie` : ids.map(name).join(', ').replace(/, ([^,]*)$/, ' & $1'));

// Most points across the bonus rounds. Ties go to more exact spots; anyone still tied shares it.
function closestToGroup(history, players, name) {
    const totals = {};
    for (const turn of history.filter((t) => t.isBonus)) {
        for (const [id, { points, exact }] of Object.entries(turn.guessScores)) {
            if (!players[id]) continue;
            totals[id] ??= { points: 0, exact: 0 };
            totals[id].points += points;
            totals[id].exact += exact;
        }
    }
    if (!Object.keys(totals).length) return undefined;
    const { ids } = topIds(Object.fromEntries(Object.entries(totals).map(([id, t]) => [id, t.points + t.exact / 1000])));
    const { points } = totals[ids[0]];
    if (!points) return undefined;
    return {
        label: 'Group Mind', color: PURPLE, ids,
        winner: listWinners(ids, name),
        reason: `Closest to what the group thinks: ${points} bonus round ${points === 1 ? 'point' : 'points'}`,
    };
}

// The best guesser on the winning team, by points per guess, since people guess a different number
// of times. Ties go to more exact spots; anyone still tied shares it.
function mostValuable(turns, players, name, team) {
    const guesses = {};
    for (const { guessScores } of turns) {
        for (const [id, score] of Object.entries(guessScores)) {
            if (players[id].team === team) (guesses[id] ??= []).push(score);
        }
    }
    if (!Object.keys(guesses).length) return undefined;
    const points = (id) => average(guesses[id].map((s) => s.points));
    const { ids } = topIds(Object.fromEntries(Object.keys(guesses).map((id) => [id, points(id) + average(guesses[id].map((s) => s.exact)) / 1000])));
    return {
        label: 'MVP', color: BLUE, ids, winner: listWinners(ids, name),
        reason: `Best guesser on the winning team: ${points(ids[0]).toFixed(1).replace('.0', '')} of 10 on average`,
    };
}

// Most of something. Two tied players share it; a bigger tie means nobody stands out.
function mostOf(values, name, color, label, describe) {
    if (!Object.keys(values).length) return undefined;
    const { best, ids } = topIds(values);
    if (best <= 0 || ids.length > 2) return undefined;
    return { label, color, ids, winner: ids.map(name).join(' & '), reason: describe(best) };
}

export function pickAwards(history, players, { tiebreakWinnerId = null, isTeamGame = false, winningTeam = null, max = MAX_AWARDS } = {}) {
    // Leave out anyone who is no longer in the room
    const turns = (history || []).filter((turn) => players[turn.spotlightId]).map((turn) => ({
        ...turn,
        fact: (turn.fact || '').replace('{name}', () => players[turn.spotlightId].name),
        list: (turn.list || '').replace('{name}', () => players[turn.spotlightId].name),
        guessScores: Object.fromEntries(Object.entries(turn.guessScores).filter(([id]) => players[id])),
        guesses: Object.fromEntries(Object.entries(turn.guesses || {}).filter(([id]) => players[id])),
    })).filter((turn) => Object.keys(turn.guessScores).length);
    if (!turns.length) return [];

    // Bonus rounds count for the leaderboard, so Comeback Kid includes them
    const played = history.filter((turn) => turn.isBonus || players[turn.spotlightId]);

    const name = (id) => players[id].name;
    const ids = Object.keys(players);

    const exact = {};
    const close = {};
    const received = {}; // how well each spotlight player was guessed, one average per turn
    const pairPoints = {}; // pairPoints[guesser][spotlight] = [points per turn]
    for (const { spotlightId, guessScores } of turns) {
        for (const [id, score] of Object.entries(guessScores)) {
            exact[id] = (exact[id] || 0) + score.exact;
            close[id] = (close[id] || 0) + score.offByOne;
            ((pairPoints[id] ??= {})[spotlightId] ??= []).push(score.points);
        }
        (received[spotlightId] ??= []).push(average(Object.values(guessScores).map((s) => s.points)));
    }

    const readable = Object.fromEntries(Object.entries(received).map(([id, list]) => [id, average(list)]));
    const mysterious = Object.fromEntries(Object.entries(readable).map(([id, avg]) => [id, 10 - avg]));
    const pairTotals = Object.fromEntries(pairsOf(ids).map(([a, b]) => [
        `${a}|${b}`,
        [...(pairPoints[a]?.[b] || []), ...(pairPoints[b]?.[a] || [])].reduce((sum, v) => sum + v, 0),
    ]));
    const pair = topIds(pairTotals);

    // Roughly rarest first. Total Whiff is last because it's the only one at someone's expense.
    const rare = [
        !isTeamGame && mindMeld(turns, name, ids), // teammates talk
        stumpedEveryone(turns, name),
        plotTwist(turns, name),
        openBook(turns, name),
        !isTeamGame && comebackKid(played, name, ids, tiebreakWinnerId),
        oneSided(pairPoints, name, ids),
        totalWhiff(turns, name),
    ].filter(Boolean);

    const spotlights = Object.keys(readable).length;
    const regular = [
        mostOf(exact, name, BLUE, 'Mind Reader', (n) => `${n} exact ${n === 1 ? 'guess' : 'guesses'}`),
        pair.best > 0 && {
            label: 'Best Pair', color: TEAL, ids: pair.ids[0].split('|'),
            winner: pair.ids[0].split('|').map(name).join(' & '),
            reason: `${pair.best} ${pair.best === 1 ? 'point' : 'points'} guessing each other`,
        },
        mostOf(close, name, RED, 'So Close', (n) => `Off by one ${n} ${n === 1 ? 'time' : 'times'}`),
        spotlights > 1 && mostOf(readable, name, OLIVE, 'Most Predictable', (avg) => `Easiest to guess: ${avg.toFixed(1)} of 10 on average`),
        spotlights > 1 && mostOf(mysterious, name, PURPLE, 'Most Mysterious', (rest) => `Hardest to guess: ${(10 - rest).toFixed(1)} of 10 on average`),
    ].filter(Boolean);

    const awarded = new Set();
    const picks = [];
    const take = (pool, count) => {
        for (let n = 0; n < count && pool.length && picks.length < max; n++) {
            // First in the list whose winners include someone without an award
            const fresh = pool.findIndex((award) => award.ids.some((id) => !awarded.has(id)));
            const [award] = pool.splice(Math.max(0, fresh), 1);
            award.ids.forEach((id) => awarded.add(id));
            picks.push(award);
        }
    };
    const groupMind = closestToGroup(history, players, name);
    if (groupMind) take([groupMind], 1);
    const mvp = isTeamGame && mostValuable(turns, players, name, winningTeam);
    if (mvp) take([mvp], 1);
    take(rare, RARE_SPOTS);
    take(regular, max);
    take(rare, max);
    return picks;
}
