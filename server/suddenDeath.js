// Sudden Death: breaks a tie for 1st at the end of a game.
//
// Someone who isn't tied (the subject) ranks a new question for themselves while the tied
// players (the finalists) guess their order. Everyone else backs a finalist, for fun only.
// If everyone is tied, they all rank for themselves and the group's average order is the answer.
//
// Each player's part is kept on the player (player.duel), so it survives a reconnect.
// Finalists are identified by duel.key, never by socket id.
import { shuffle, drawDecks, drawCards } from './deckManager.js';
import { groupOrder } from './bonusRound.js';
import { tally } from './scoring.js';

const MIN_PLAYERS = 3;
const CARDS = 5;

const isPlaying = (player) => player.connected && !player.pendingMidGameChoice;
const finalistsOf = (room) => Object.values(room.players).filter((p) => p.duel?.key);
const subjectOf = (room) => Object.values(room.players).find((p) => p.duel?.isSubject);
const mustRank = (player) => !!(player.duel?.key || player.duel?.isSubject);
const spotsRevealed = (duel) => Array.from({ length: duel.revealed }, (_, i) => CARDS - 1 - i); // 5th place first

// The connected players tied for 1st, if there are at least two
function tiedPlayers(room) {
    const everyone = Object.values(room.players);
    const best = Math.max(...everyone.map((p) => p.score));
    const tied = everyone.filter((p) => isPlaying(p) && p.score === best);
    return tied.length > 1 ? tied : [];
}

export function needsSuddenDeath(room) {
    return room.mode === 'competitive' && !room.teamGame
        && Object.values(room.players).filter(isPlaying).length >= MIN_PLAYERS
        && tiedPlayers(room).length > 0;
}

export function startSuddenDeath(room) {
    const finalists = tiedPlayers(room);
    const [subject] = shuffle(Object.values(room.players).filter((p) => isPlaying(p) && !finalists.includes(p)));
    const [deck] = drawDecks(room, 1);
    const { id, prompt, named } = deck;
    const cards = drawCards(deck);

    room.phase = 'sudden_death';
    room.hotSeat = null;
    room.duel = { stage: 'playing', isGroup: !subject, assignment: { id, prompt, named }, cards, answer: null, revealed: 0 };
    for (const player of Object.values(room.players)) {
        const seat = finalists.indexOf(player);
        player.duel = {
            key: seat === -1 ? null : `finalist_${seat + 1}`,
            isSubject: player === subject,
            cards: shuffle(cards),
            order: null, draft: null, lockedAt: null, backs: null, ready: false,
        };
    }
}

function isValidOrder(room, order) {
    return Array.isArray(order) && order.length === CARDS && room.duel.cards.every((c) => order.includes(c.id));
}

export function draftOrder(room, player, order) {
    if (room.duel.stage === 'playing' && !player.duel?.lockedAt && isValidOrder(room, order)) player.duel.draft = order;
}

export function lockOrder(room, player, order) {
    if (room.duel.stage !== 'playing') return { error: 'Sudden Death has moved on' };
    if (!player.duel || !mustRank(player)) return { error: 'You are not ranking this one' };
    if (player.duel.lockedAt) return { error: 'Already locked in' };
    if (!isValidOrder(room, order)) return { error: 'Invalid ranking' };
    player.duel.order = order;
    player.duel.lockedAt = Date.now();
    return {};
}

export function unlockOrder(room, player) {
    if (room.duel.stage !== 'playing' || !player.duel?.lockedAt) return false;
    Object.assign(player.duel, { draft: player.duel.order, order: null, lockedAt: null });
    return true;
}

// Backing a finalist. Can change until the first card is revealed.
export function backFinalist(room, player, finalistId) {
    const finalist = room.players[finalistId];
    if (room.duel.revealed > 0 || !finalist?.duel?.key) return { error: 'Too late to pick' };
    if (player.pendingMidGameChoice || (player.duel && mustRank(player))) return { error: 'You are not picking this one' };
    player.duel ??= { key: null, isSubject: false }; // joined partway through
    player.duel.backs = finalist.duel.key;
    return {};
}

// Moves on if nothing more is needed: everyone locked in, or too few people left.
// Call after a lock-in, and whenever someone leaves. Returns true if something changed.
export function settleSuddenDeath(room, timeUp = false) {
    if (room.phase !== 'sudden_death') return false;
    const finalists = finalistsOf(room);
    const subject = subjectOf(room);
    const { duel } = room;

    if (finalists.length < 2 || (duel.stage === 'playing' && !duel.isGroup && !subject)) {
        finishSuddenDeath(room);
        return true;
    }
    if (duel.stage !== 'playing') return false;

    const ranking = [...finalists, ...(subject ? [subject] : [])];
    if (!timeUp && ranking.some((p) => p.connected && !p.duel.lockedAt)) return false;

    for (const player of ranking) {
        player.duel.order ??= player.duel.draft || player.duel.cards.map((c) => c.id);
        player.duel.lockedAt ??= Date.now();
    }
    duel.answer = duel.isGroup ? groupOrder(duel.cards, finalists.map((p) => p.duel.order)) : subject.duel.order;
    duel.stage = 'reveal';
    room.timerEndAt = null;
    return true;
}

// The subject reveals their own order. The host does it for a group order, or if the subject is away.
function revealerId(room) {
    const subject = subjectOf(room);
    return subject?.connected ? subject.id : room.hostId;
}

export function revealSuddenDeath(room, playerId, spot) {
    if (room.duel.stage !== 'reveal' || room.duel.revealed >= CARDS) return { error: 'Nothing to reveal' };
    if (playerId !== revealerId(room)) return { error: 'Only the person revealing can do that' };
    if (spot >= CARDS - room.duel.revealed) return {}; // the second half of a double tap: that card is already showing
    room.duel.revealed++;
    return {};
}

// Best first: points, then exact matches, then whoever locked in first
function standings(room) {
    const { answer } = room.duel;
    return finalistsOf(room)
        .map((p) => ({ player: p, ...tally(answer, p.duel.order), lockedAt: p.duel.lockedAt }))
        .sort((a, b) => b.points - a.points || b.exact - a.exact || a.lockedAt - b.lockedAt);
}

// Once everyone still here has tapped the button. Returns true when the game is over.
export function readyAfterSuddenDeath(room, player) {
    if (room.duel.revealed < CARDS) return false;
    player.duel ??= { key: null, isSubject: false };
    player.duel.ready = true;
    if (!Object.values(room.players).filter(isPlaying).every((p) => p.duel?.ready)) return false;
    finishSuddenDeath(room);
    return true;
}

export function finishSuddenDeath(room) {
    const finalists = finalistsOf(room);
    const winner = room.duel.revealed >= CARDS ? standings(room)[0]?.player : finalists.length === 1 ? finalists[0] : null;
    if (winner) winner.wonTiebreak = true;
    room.phase = 'game_end';
    room.timerEndAt = null;
    clearDuel(room);
}

export function clearDuel(room) {
    room.duel = null;
    for (const player of Object.values(room.players)) player.duel = null;
}

// What one player is allowed to see
export function filterSuddenDeath(room, playerId) {
    const { stage, isGroup, assignment, cards, answer, revealed } = room.duel;
    const me = room.players[playerId];
    const shown = stage === 'reveal' ? spotsRevealed(room.duel) : [];
    const isDone = revealed >= CARDS;
    const ranked = isDone ? standings(room) : [];
    // Finalists don't see who backs them until they lock in
    const showBackers = stage === 'reveal' || !me?.duel?.key || !!me.duel.lockedAt;

    return {
        stage,
        isGroup,
        assignment,
        cards: me?.duel?.cards || cards,
        subjectId: subjectOf(room)?.id || null,
        revealerId: revealerId(room),
        isRanking: !!me?.duel && mustRank(me),
        isLocked: !!me?.duel?.lockedAt,
        myOrder: me?.duel?.order || me?.duel?.draft || null,
        revealed,
        revealedCards: Object.fromEntries(shown.map((spot) => [spot, answer[spot]])),
        finalists: finalistsOf(room).sort((a, b) => a.duel.key.localeCompare(b.duel.key)).map((p) => ({
            id: p.id,
            locked: !!p.duel.lockedAt,
            points: shown.length ? tally(answer, p.duel.order, shown).points : 0,
            // Where they put each card revealed so far
            spots: Object.fromEntries(shown.map((spot) => [answer[spot], p.duel.order.indexOf(answer[spot]) + 1])),
            backers: showBackers
                ? Object.values(room.players).filter((b) => b.duel?.backs === p.duel.key).map((b) => b.id)
                : [],
        })),
        winnerId: ranked[0]?.player.id || null,
        // How the winner won, when points alone didn't settle it
        decidedBy: !isDone || ranked[0].points !== ranked[1].points ? 'points'
            : ranked[0].exact !== ranked[1].exact ? 'exact' : 'speed',
        readyCount: Object.values(room.players).filter((p) => isPlaying(p) && p.duel?.ready).length,
        isReady: !!me?.duel?.ready,
    };
}
