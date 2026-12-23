// Team games: each team guesses one of its own. Always on with 11+ players, the host's choice
// with 4 to 10.
//
// Everyone ranks a hand of cards at the start of a round. Then each turn puts one player from each
// team in the Spotlight, both teams guess their own player at the same time, and the two orders are
// revealed one after the other. Both players have the same question and cards, so it's a fair race.
// A team's guess is the average of its members' rankings.
// A round lasts until everyone has had a turn, and starts with everyone ranking new cards. In
// uneven teams, someone on the smaller one goes twice: they rank new cards while their team guesses.
// So does anyone whose partner has gone, if they're matched with someone else.
//
// player.team is 0 or 1. room.teamGame is null outside a team game:
//   { scores: [a, b], scoresBefore: at the start of the round, turns: [a, b] this round,
//     first: who reveals first this round, winner: set by Sudden Death }
// During a turn, player.inSpotlight marks the two players and room.hotSeat also has:
//   { isDuel, order: teams in reveal order, step: which one is being revealed,
//     teams: [{ shuffledCards, guess, points, exact, lockedAt }, ...], winner, decidedBy }
// hotSeat.playerId is the player being revealed.
import { shuffle, drawHand, giveHand } from './deckManager.js';
import { groupOrder } from './bonusRound.js';

const MIN_PLAYERS = 4;
const ALWAYS_TEAMS = 11;
const MIN_TEAM = 2;

const isHere = (player) => player.connected && !player.pendingMidGameChoice;
const teamOf = (room, team) => Object.values(room.players).filter((p) => p.team === team);
const hereOn = (room, team) => teamOf(room, team).filter(isHere);
export const teamSpotlight = (room, team) => teamOf(room, team).find((p) => p.inSpotlight);

export function usesTeams(room) {
    const count = Object.values(room.players).filter(isHere).length;
    return count >= ALWAYS_TEAMS || (count >= MIN_PLAYERS && !!room.pendingSettings?.teams);
}

export function smallerTeam(room) {
    return teamOf(room, 0).length <= teamOf(room, 1).length ? 0 : 1;
}

export function shuffleTeams(room) {
    shuffle(Object.values(room.players)).forEach((player, i) => { player.team = i % 2; });
}

// Returns an error message if the teams can't play
export function checkTeams(room) {
    return [0, 1].some((team) => hereOn(room, team).length < MIN_TEAM) ? `Each team needs at least ${MIN_TEAM} players` : null;
}

export function startTeamGame(room) {
    room.teamGame = { scores: [0, 0], turns: [0, 0], first: Math.random() < 0.5 ? 0 : 1, winner: null };
    for (const player of Object.values(room.players)) player.turnsTaken = 0;
    startTeamRound(room);
}

// Call before dealing
export function startTeamRound(room) {
    const { scores, turns, first } = room.teamGame;
    Object.assign(room.teamGame, { scoresBefore: [...scores], turns: [0, 0], first: (first + Math.max(...turns)) % 2 });
    for (const player of Object.values(room.players)) Object.assign(player, { cards: [], hand: null, turnsThisRound: 0, inSpotlight: false });
}

// Players who could be in the Spotlight, fewest turns first: this round, then in the whole game, so
// it isn't always the same person going twice. Someone else has to be there to guess.
function candidates(room, team) {
    const here = hereOn(room, team);
    if (here.length < MIN_TEAM) return [];
    return shuffle(here.filter((p) => !p.guesserOnly)).sort((a, b) => a.turnsThisRound - b.turnsThisRound || a.turnsTaken - b.turnsTaken);
}

// Turns left for each team this round, until everyone has had one
export function turnsLeft(room) {
    const { turns } = room.teamGame;
    const total = Math.max(...[0, 1].map((team) => turns[team] + candidates(room, team).filter((p) => !p.turnsThisRound).length));
    return turns.map((taken) => total - taken);
}

// Cards this player has ranked and nobody has seen the answer to yet
const readyHand = (player) => (!player.turnsThisRound && player.hand && !player.hand.isPlayed ? player.hand : null);

// Two players who ranked the same cards this round and are both still to go
function readyPair([a, b]) {
    for (const player of a) {
        const partner = readyHand(player) && b.find((p) => readyHand(p) === player.hand);
        if (partner) return [player, partner];
    }
    return null;
}

// The players in the next turn, or none if the round is over. Pairs go first, so anyone without a
// partner is matched with someone going again. A team that's short of people sits
// out, but if it's already a turn behind, the game ends.
export function nextSpotlights(room) {
    const { turns } = room.teamGame;
    const left = turnsLeft(room);
    const available = [0, 1].map((team) => (left[team] > 0 ? candidates(room, team) : []));
    const picks = readyPair(available) || available.map((list) => list[0]);
    const isStuck = [0, 1].some((team) => !picks[team] && left[team] > 0 && turns[team] < turns[1 - team]);
    return isStuck ? [] : picks.filter(Boolean);
}

// 0 or 1, or null if the teams are level
export function winningTeam({ winner, scores }) {
    return winner ?? (scores[0] === scores[1] ? null : scores[0] > scores[1] ? 0 : 1);
}

export function needsTeamDuel(room) {
    const { scores } = room.teamGame;
    return scores[0] === scores[1] && duelSpotlights(room).length === 2;
}

export const duelSpotlights = (room) => [0, 1].map((team) => candidates(room, team)[0]).filter(Boolean);

// Puts these players in the Spotlight and gets their teams ready to guess
export function setSpotlights(room, spotlights, { isDuel = false } = {}) {
    const { teamGame } = room;
    const turn = Math.max(...teamGame.turns);
    const order = (teamGame.first + turn) % 2 ? [1, 0] : [0, 1]; // take turns going first
    room.hotSeat = {
        playerId: null,
        revealIndex: 0,
        revealedPositions: [],
        roundScores: {},
        readyPlayers: [],
        perfectGuessers: [],
        playerShuffles: {},
        isDuel,
        order: order.filter((team) => spotlights.some((p) => p.team === team)),
        step: 0,
        teams: [null, null],
    };
    for (const player of Object.values(room.players)) {
        player.inSpotlight = false;
        if (!player.pendingMidGameChoice) Object.assign(player, { currentGuess: null, draftGuess: null, hasGuessed: true });
    }

    // Both players get the same question: one they've already ranked if possible, except in Sudden Death
    const hand = (!isDuel && spotlights.map(readyHand).find(Boolean)) || drawHand(room);
    for (const player of spotlights) {
        if (!isDuel) teamGame.turns[player.team]++;
        putInSpotlight(room, player, hand);
    }
    hand.isPlayed = true;
    room.hotSeat.playerId = teamSpotlight(room, room.hotSeat.order[0]).id;
}

function putInSpotlight(room, player, hand) {
    const { hotSeat } = room;
    if (readyHand(player) !== hand) giveHand(player, hand);
    if (!hotSeat.isDuel) {
        player.turnsTaken++;
        player.turnsThisRound++;
    }
    player.inSpotlight = true;
    player.hasGuessed = player.hasRanked; // done, unless they have new cards to rank
    hotSeat.teams[player.team] = {
        shuffledCards: shuffle(player.cards), hand, guess: null, points: 0, exact: 0, lockedAt: Infinity,
    };
    for (const guesser of teamOf(room, player.team)) {
        if (guesser === player || guesser.pendingMidGameChoice) continue;
        Object.assign(guesser, { currentGuess: null, draftGuess: null, hasGuessed: false });
        hotSeat.roundScores[guesser.id] = 0;
        hotSeat.playerShuffles[guesser.id] = shuffle(player.cards);
    }
}

// The Spotlight player was removed while people were guessing: someone else on their team takes
// over with the same cards. Returns true if anyone did.
export function replaceSpotlights(room) {
    const { hotSeat } = room;
    let isReplaced = false;
    for (const team of [...hotSeat.order]) {
        if (teamSpotlight(room, team)) continue;
        const [next] = candidates(room, team);
        if (next) {
            putInSpotlight(room, next, hotSeat.teams[team].hand);
            isReplaced = true;
        } else {
            hotSeat.order = hotSeat.order.filter((t) => t !== team);
            teamOf(room, team).forEach((p) => { p.hasGuessed = true; });
        }
    }
    hotSeat.playerId = hotSeat.order.length ? teamSpotlight(room, hotSeat.order[0]).id : null;
    return isReplaced;
}

// Whose cards this player is guessing
export function guessTarget(room, player) {
    return room.teamGame ? teamSpotlight(room, player.team) : room.players[room.hotSeat.playerId];
}

const guessersOn = (room, team) => teamOf(room, team).filter((p) => !p.inSpotlight);

// Locking in shows a team guess to whoever made it with others, so it's final: nobody can
// change theirs to steer the average
export const isGuessFinal = (room, player) => !!room.teamGame && guessersOn(room, player.team).some((p) => p !== player && !p.pendingMidGameChoice);

// Everyone has guessed: settle each team's order
export function setTeamGuesses(room) {
    for (const team of room.hotSeat.order) {
        const entry = room.hotSeat.teams[team];
        const guessers = guessersOn(room, team).filter((p) => p.currentGuess);
        if (!guessers.length) continue;
        entry.guess = groupOrder(entry.shuffledCards, guessers.map((p) => p.currentGuess));
        entry.lockedAt = Math.max(...guessers.map((p) => p.guessedAt || Infinity));
    }
}

// { playerId: order } for everyone who has one
const guessesOf = (guessers, orderOf) => Object.fromEntries(guessers.map((p) => [p.id, orderOf(p)]).filter(([, order]) => order));

const orderFrom = (entry, guesses) => groupOrder(entry.shuffledCards, Object.values(guesses));

// For the Spotlight player while their team is guessing: { guess, locked }, following every move
export function teamPreview(room, team) {
    const entry = room.hotSeat.teams[team];
    // A locked-in guess counts even if that person has dropped out since
    const guessers = guessersOn(room, team).filter((p) => isHere(p) || (p.hasGuessed && p.currentGuess));
    const guesses = guessesOf(guessers, (p) => (p.hasGuessed ? p.currentGuess : p.draftGuess));
    if (!entry || !Object.keys(guesses).length) return null;
    return { guess: orderFrom(entry, guesses), locked: guessers.every((p) => p.hasGuessed) };
}

// For teammates who have locked in: { guess, guesses }, from everyone else who has
export function lockedPreview(room, team) {
    const entry = room.hotSeat.teams[team];
    const guesses = guessesOf(guessersOn(room, team), (p) => p.hasGuessed && p.currentGuess);
    return entry && Object.keys(guesses).length ? { guess: orderFrom(entry, guesses), guesses } : null;
}

export function scoreTeamPosition(room, points) {
    const team = room.players[room.hotSeat.playerId].team;
    const entry = room.hotSeat.teams[team];
    entry.points += points;
    if (points === 2) entry.exact++;
    if (!room.hotSeat.isDuel) room.teamGame.scores[team] += points;
}

export const isLastReveal = ({ hotSeat, ...room }) => !hotSeat.order.slice(hotSeat.step + 1).some((team) => teamSpotlight(room, team));

// Moves on to the other team's player. False if there isn't one.
export function showNextReveal(room) {
    const { hotSeat } = room;
    while (!isLastReveal(room)) {
        hotSeat.step++;
        const player = teamSpotlight(room, hotSeat.order[hotSeat.step]);
        if (!player) continue;
        Object.assign(hotSeat, { playerId: player.id, revealIndex: 0, revealedPositions: [], readyPlayers: [], perfectGuessers: [] });
        return true;
    }
    return false;
}

// Sudden Death: more points, then more exact spots, then whichever team was all locked in first, then a coin flip
export function settleTeamDuel(room) {
    const [a, b] = room.hotSeat.teams;
    const [key, sign] = a.points !== b.points ? ['points', 1] : a.exact !== b.exact ? ['exact', 1] : ['lockedAt', -1];
    // Only level here if both teams ran out of time
    const isLevel = a[key] === b[key];
    room.hotSeat.winner = isLevel ? Math.round(Math.random()) : (a[key] - b[key]) * sign > 0 ? 0 : 1;
    room.hotSeat.decidedBy = isLevel ? 'coin' : key;
    room.teamGame.winner = room.hotSeat.winner;
}
