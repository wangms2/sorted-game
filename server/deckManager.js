import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';

const __filename = fileURLToPath(import.meta.url);
const __dirname = dirname(__filename);

const deckPath = join(__dirname, '..', 'shared', 'deck.json');
const deckData = JSON.parse(readFileSync(deckPath, 'utf8'));

export const MOODS = ['new_friends', 'mix', 'close_friends'];

function shuffle(array) {
    const arr = [...array];
    for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(Math.random() * (i + 1));
        [arr[i], arr[j]] = [arr[j], arr[i]];
    }
    return arr;
}

// The next decks for this room, marked as used
export function drawDecks(room, count) {
    // New Friends never sees personal decks. Mix and Close Friends can draw from everything.
    const mood = room.settings.mood;
    const allowed = mood === 'new_friends' ? deckData.decks.filter((d) => !d.personal) : deckData.decks;

    // Decks this room hasn't seen come first (personal ones first in Close Friends),
    // then the ones played longest ago
    const lastPlayed = new Map(room.usedDeckIds.map((id, i) => [id, i]));
    const isUnseen = (d) => !lastPlayed.has(d.id);
    const pool = shuffle(allowed).sort((a, b) => {
        if (isUnseen(a) && isUnseen(b)) return mood === 'close_friends' ? b.personal - a.personal : 0;
        return (lastPlayed.get(a.id) ?? -1) - (lastPlayed.get(b.id) ?? -1);
    });

    const drawn = pool.slice(0, count);
    room.usedDeckIds.push(...drawn.map((d) => d.id));
    return drawn;
}

export function drawCards(deck) {
    return shuffle(deck.cards).slice(0, 5).sort((a, b) => a.id.localeCompare(b.id));
}

// Gives a player a question to rank
export function giveCards(player, deck, cards = drawCards(deck)) {
    Object.assign(player, {
        assignment: {
            id: deck.id,
            label: deck.label,
            prompt: deck.prompt,
            named: deck.named,
            isPersonal: deck.personal,
            fact: deck.fact,
            list: deck.list,
            tier: deck.tier,
        },
        cards,
        ranking: null,
        hasRanked: false,
        currentGuess: null,
        draftGuess: null,
        draftRanking: null,
        hasGuessed: false,
    });
}

export function dealRound(room) {
    const playerIds = room.playerOrder.filter(
        (id) => room.players[id] && room.players[id].connected
            && !room.players[id].guesserOnly && !room.players[id].pendingMidGameChoice
    );

    // Anyone away or only guessing has nothing to rank this round
    for (const [id, player] of Object.entries(room.players)) {
        if (!playerIds.includes(id)) Object.assign(player, { assignment: null, cards: [], ranking: null, hasRanked: true });
    }

    if (room.teamGame) {
        dealTeamHands(room, playerIds.map((id) => room.players[id]));
        return;
    }

    const decks = drawDecks(room, playerIds.length);

    playerIds.forEach((id, i) => giveCards(room.players[id], decks[i]));
}

// A question and five cards that a player from each team can share. isPlayed: it has been in the Spotlight.
export function drawHand(room) {
    const [deck] = drawDecks(room, 1);
    return { deck, cards: drawCards(deck), isPlayed: false };
}

export function giveHand(player, hand) {
    giveCards(player, hand.deck, hand.cards);
    player.hand = hand; // never sent to clients
}

// Pairs up players across the teams: both rank the same cards, then share the Spotlight
function dealTeamHands(room, players) {
    const teams = [0, 1].map((team) => shuffle(players).filter((p) => p.team === team));
    for (let i = 0; i < Math.max(...teams.map((t) => t.length)); i++) {
        const hand = drawHand(room);
        teams.forEach((team) => { if (team[i]) giveHand(team[i], hand); });
    }
}

export { deckData, shuffle };
