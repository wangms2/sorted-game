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

export function dealRound(room) {
    const playerIds = room.playerOrder.filter(
        (id) => room.players[id] && room.players[id].connected
            && !room.players[id].guesserOnly && !room.players[id].pendingMidGameChoice
    );

    // Anyone away or only guessing has nothing to rank this round
    for (const [id, player] of Object.entries(room.players)) {
        if (!playerIds.includes(id)) Object.assign(player, { assignment: null, cards: [], ranking: null, hasRanked: true });
    }

    const decks = drawDecks(room, playerIds.length);

    playerIds.forEach((socketId, i) => {
        const entry = decks[i];
        const cards = drawCards(entry);

        room.players[socketId].assignment = {
            id: entry.id,
            label: entry.label,
            prompt: entry.prompt,
            named: entry.named,
            isPersonal: entry.personal,
            fact: entry.fact,
            list: entry.list,
            tier: entry.tier,
        };
        room.players[socketId].cards = cards;
        room.players[socketId].ranking = null;
        room.players[socketId].hasRanked = false;
        room.players[socketId].currentGuess = null;
        room.players[socketId].draftGuess = null;
        room.players[socketId].draftRanking = null;
        room.players[socketId].hasGuessed = false;
    });
}

export { deckData, shuffle };
