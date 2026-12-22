import { readFileSync } from 'fs';
import { fileURLToPath } from 'url';
import { dirname, join } from 'path';
import { FRIEND_QUESTIONS } from './friendQuestions.js';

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

const FRIEND_QUESTION_PLAYERS = 6; // five cards plus the person ranking them

// With 6+ players, one person per round ranks five of the others. Never in New Friends.
// Returns { playerId, question, cards }, or null when this round has none.
function dealFriendQuestion(room, playerIds) {
    if (room.settings.mood === 'new_friends' || playerIds.length < FRIEND_QUESTION_PLAYERS) return null;

    // Everyone gets a turn before anyone gets a second one
    let waiting = playerIds.filter((id) => !room.players[id].hadFriendQuestion);
    if (waiting.length === 0) {
        playerIds.forEach((id) => { room.players[id].hadFriendQuestion = false; });
        waiting = playerIds;
    }
    const playerId = shuffle(waiting)[0];
    room.players[playerId].hadFriendQuestion = true;

    // Questions this room hasn't seen come first, then the ones asked longest ago
    room.usedFriendQuestions ??= [];
    const lastAsked = (q) => room.usedFriendQuestions.lastIndexOf(q.id);
    const question = shuffle(FRIEND_QUESTIONS).sort((a, b) => lastAsked(a) - lastAsked(b))[0];
    room.usedFriendQuestions.push(question.id);

    // Cards have their own ids because a player's id changes when they reconnect
    const cards = shuffle(playerIds.filter((id) => id !== playerId)).slice(0, 5)
        .map((id, i) => ({ id: `friend_${i + 1}`, text: room.players[id].name, isPlayer: true }));
    return { playerId, question, cards };
}

export function dealRound(room) {
    const playerIds = room.playerOrder.filter(
        (id) => room.players[id] && room.players[id].connected
            && !room.players[id].guesserOnly && !room.players[id].pendingMidGameChoice
    );
    const friends = dealFriendQuestion(room, playerIds);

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

    playerIds.forEach((socketId) => {
        const isFriends = friends?.playerId === socketId;
        const entry = isFriends ? friends.question : pool.shift();
        const cards = isFriends
            ? friends.cards
            : shuffle(entry.cards).slice(0, 5).sort((a, b) => a.id.localeCompare(b.id));

        room.players[socketId].assignment = {
            id: entry.id,
            label: entry.label,
            prompt: entry.prompt,
            named: entry.named,
            topic: entry.topic,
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

        if (!isFriends) room.usedDeckIds.push(entry.id);
    });
}

export { deckData, shuffle };
