// The bonus round at the end of each round: everyone ranks the same five players,
// and the group's average order is the answer. 5+ players, never in New Friends.
import { shuffle } from './deckManager.js';
import { FRIEND_QUESTIONS } from './friendQuestions.js';

const MIN_PLAYERS = 5;
const CARDS = 5;

const isPlaying = (player) => player.connected && !player.pendingMidGameChoice;

// Whether this round still has a bonus round to come
export function hasBonusRound(room) {
    return room.mode === 'competitive' && !room.teamGame
        && room.settings.mood !== 'new_friends'
        && room.lastBonusRound !== room.currentRoundNumber
        && Object.values(room.players).filter(isPlaying).length >= MIN_PLAYERS;
}

export function dealBonusRound(room) {
    room.lastBonusRound = room.currentRoundNumber;

    // Questions this room hasn't seen come first, then the ones asked longest ago
    room.usedFriendQuestions ??= [];
    const lastAsked = (q) => room.usedFriendQuestions.lastIndexOf(q.id);
    const { id, prompt } = shuffle(FRIEND_QUESTIONS).sort((a, b) => lastAsked(a) - lastAsked(b))[0];
    room.usedFriendQuestions.push(id);

    // People who have been on the fewest cards come first
    const timesPicked = (player) => player.timesOnBonusCards || 0;
    const picked = shuffle(Object.values(room.players).filter(isPlaying))
        .sort((a, b) => timesPicked(a) - timesPicked(b)).slice(0, CARDS);
    picked.forEach((player) => { player.timesOnBonusCards = timesPicked(player) + 1; });

    // Cards have their own ids because a player's id changes when they reconnect
    const cards = shuffle(picked).map((player, i) => ({ id: `friend_${i + 1}`, text: player.name, isPlayer: true }));
    room.bonus = { assignment: { id, prompt, isBonus: true }, cards };

    // Includes anyone who dropped out, so they can still rank if they return in time
    for (const player of Object.values(room.players)) {
        if (player.pendingMidGameChoice) continue;
        player.assignment = room.bonus.assignment;
        player.cards = shuffle(cards);
        player.ranking = null;
        player.draftRanking = null;
        player.hasRanked = false;
        player.currentGuess = null;
    }
}

// The average of everyone's rankings. In a tie, more first places wins, then more second places, and so on.
export function groupOrder(cards, rankings) {
    const spots = new Map(cards.map(({ id }) => [id, cards.map((_, spot) => rankings.filter((r) => r[spot] === id).length)]));
    const total = (id) => spots.get(id).reduce((sum, votes, spot) => sum + votes * spot, 0);
    return cards.map((c) => c.id).sort((a, b) => {
        if (total(a) !== total(b)) return total(a) - total(b);
        const spot = cards.findIndex((_, i) => spots.get(a)[i] !== spots.get(b)[i]);
        return spot === -1 ? 0 : spots.get(b)[spot] - spots.get(a)[spot];
    });
}

// Everyone has ranked: work out the group's order and get ready to reveal it
export function startBonusReveal(room) {
    const { cards } = room.bonus;
    const isComplete = (ranking) => ranking?.length === CARDS && cards.every((c) => ranking.includes(c.id));
    const players = Object.values(room.players);
    for (const player of players) {
        player.currentGuess = isComplete(player.ranking) ? player.ranking : null;
        player.hasRanked = true;
    }
    room.bonus.ranking = groupOrder(cards, players.map((p) => p.currentGuess).filter(Boolean));
    room.hotSeat = {
        playerId: null, // nobody is in the spotlight
        isBonus: true,
        revealIndex: 0,
        revealedPositions: [],
        roundScores: Object.fromEntries(players.filter(isPlaying).map((p) => [p.id, 0])),
        readyPlayers: [],
        perfectGuessers: [],
    };
    room.phase = 'reveal';
}
