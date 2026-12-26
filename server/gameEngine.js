import { dealRound, shuffle } from './deckManager.js';
import { hasBonusRound, dealBonusRound, startBonusReveal } from './bonusRound.js';
import { needsSuddenDeath, startSuddenDeath, settleSuddenDeath, finishSuddenDeath, clearDuel } from './suddenDeath.js';
import { scoreGuesserPosition, tally } from './scoring.js';
import {
    usesTeams, checkTeams, startTeamGame, nextSpotlights, needsTeamDuel, duelSpotlights, setSpotlights, replaceSpotlights,
    guessTarget, setTeamGuesses, scoreTeamPosition, isLastReveal, showNextReveal, settleTeamDuel, turnsLeft,
    isGuessFinal, startTeamRound,
} from './teams.js';

import { safely } from './safely.js';

export { scoreGuesserPosition };

const timers = new Map(); // roomCode -> { id, callback, msLeft }. msLeft is only set while the game is paused.

export function clearRoomTimer(roomCode) {
    clearTimeout(timers.get(roomCode)?.id);
    timers.delete(roomCode);
}

function setRoomTimer(room, durationSeconds, callback) {
    clearRoomTimer(room.code);
    room.timerEndAt = Date.now() + durationSeconds * 1000;
    const id = setTimeout(safely('a room timer', () => {
        timers.delete(room.code);
        room.timerEndAt = null;
        callback();
    }), durationSeconds * 1000);
    timers.set(room.code, { id, callback });
}

const MIN_SECONDS_LEFT = 5; // so nobody comes back to a timer that's about to run out

export function pauseRoomTimer(room) {
    const timer = timers.get(room.code);
    if (!timer) return;
    clearTimeout(timer.id);
    timer.msLeft = room.timerEndAt - Date.now();
    room.timerEndAt = null;
}

export function resumeRoomTimer(room) {
    const timer = timers.get(room.code);
    if (timer) setRoomTimer(room, Math.max(MIN_SECONDS_LEFT, timer.msLeft / 1000), timer.callback);
}

export function startGame(room, totalRounds, io, emitRoomUpdate) {
    const connectedPlayers = Object.values(room.players).filter((p) => p.connected);
    if (connectedPlayers.length < 2) {
        return { error: 'Need at least 2 players to start' };
    }
    if (totalRounds < 1 || totalRounds > 10) {
        return { error: 'Rounds must be between 1 and 10' };
    }

    const teams = usesTeams(room);
    const teamError = teams && checkTeams(room);
    if (teamError) return { error: teamError };

    room.mode = connectedPlayers.length === 2 ? 'coop' : 'competitive';
    room.totalRounds = totalRounds;
    room.currentRoundNumber = 1;
    room.hotSeatIndex = 0;
    room.coopStats = { exact: 0, offByOne: 0, missed: 0 };
    room.gameHistory = [];
    room.bonus = null;
    room.lastBonusRound = null;
    clearDuel(room);

    // Shuffle spotlight order
    room.playerOrder = shuffle([...room.playerOrder]);

    // Reset all scores
    for (const player of Object.values(room.players)) {
        player.score = 0;
        player.scoreBefore = 0; // at the start of the round
        player.wonTiebreak = false;
    }

    room.teamGame = null;
    if (teams) startTeamGame(room);

    dealRound(room);
    room.phase = 'ranking';

    if (room.settings.rankingTimerSeconds > 0) {
        setRoomTimer(room, room.settings.rankingTimerSeconds, () => {
            handleRankingTimeout(room, io, emitRoomUpdate);
        });
    }

    return {};
}

// In a team game, a Spotlight player with new cards ranks them while their team guesses
export function isRankingTime(room, socketId) {
    return room.phase === 'ranking' || (room.phase === 'guessing' && !!room.teamGame && !!room.players[socketId]?.inSpotlight);
}

export function submitRanking(room, socketId, ranking) {
    if (!isRankingTime(room, socketId)) return { error: 'Not in ranking phase' };
    if (!Array.isArray(ranking)) return { error: 'Invalid ranking format' };

    const player = room.players[socketId];
    if (!player) return { error: 'Player not found' };
    if (player.hasRanked) return { error: 'Already submitted ranking' };

    // Validate ranking contains exactly the player's card IDs
    const playerCardIds = player.cards.map((c) => c.id).sort();
    const rankingIds = [...ranking].sort();
    if (
        ranking.length !== playerCardIds.length ||
        !rankingIds.every((id, i) => id === playerCardIds[i])
    ) {
        return { error: 'Invalid ranking: must contain exactly your dealt cards' };
    }

    player.ranking = ranking;
    player.hasRanked = true;
    player._rankedAt = Date.now();
    if (room.phase === 'guessing') player.hasGuessed = true; // their part of this turn

    return {};
}

// Takes back a locked-in ranking or guess, until everyone has locked in. The order is kept as
// a draft, so it still counts if time runs out. Returns true if something was unlocked.
export function unlock(room, socketId) {
    const player = room.players[socketId];
    if (room.phase === 'ranking' && player?.hasRanked && player.ranking) {
        Object.assign(player, { draftRanking: player.ranking, ranking: null, hasRanked: false });
        return true;
    }
    // Not for a team's Spotlight player, or teammates guessing together: they can see their team's guess
    if (room.phase === 'guessing' && player?.hasGuessed && player.currentGuess && !isGuessFinal(room, player)) {
        Object.assign(player, { draftGuess: player.currentGuess, currentGuess: null, hasGuessed: false });
        return true;
    }
    return false;
}

// Whether to wait for this player to lock in. With 2 players there's no game without the other one.
function isNeeded(room, player) {
    return !player.pendingMidGameChoice && (player.connected || room.mode === 'coop');
}

// Too few people to go on. Someone still choosing how to join doesn't count.
export function hasTooFew(room) {
    return room.phase !== 'lobby' && Object.values(room.players).filter((p) => p.connected && !p.pendingMidGameChoice).length < 2;
}

export function checkAllRanked(room, io, emitRoomUpdate) {
    if (room.pausedAt || hasTooFew(room)) return false; // everyone may have lost their connection, so wait for them
    const allRanked = Object.values(room.players)
        .filter((p) => isNeeded(room, p))
        .every((p) => p.hasRanked);

    if (allRanked) {
        clearRoomTimer(room.code);
        room.timerEndAt = null;
        afterRanking(room, io, emitRoomUpdate);
        return true;
    }
    return false;
}

function afterRanking(room, io, emitRoomUpdate) {
    if (room.bonus) {
        startBonusReveal(room);
        emitRoomUpdate(io, room);
    } else {
        startGuessingPhase(room, io, emitRoomUpdate);
    }
}

function handleRankingTimeout(room, io, emitRoomUpdate) {
    // Auto-submit for players who haven't ranked — use synced draft if available
    for (const player of Object.values(room.players)) {
        if (!player.hasRanked && isNeeded(room, player)) {
            player.ranking = player.draftRanking || player.cards.map((c) => c.id);
            player.hasRanked = true;
        }
    }
    room.timerEndAt = null;
    afterRanking(room, io, emitRoomUpdate);
}

// Not while they're away, only guessing, or were away when cards were dealt
function canTakeSpotlight(player) {
    return !!player && player.connected && !player.guesserOnly && player.cards.length > 0;
}

// Dropped out before ranking and came back since: use the order they had
function fillRanking(player) {
    player.ranking ??= player.draftRanking || player.cards.map((c) => c.id);
}

export function startGuessingPhase(room, io, emitRoomUpdate) {
    // Coop 2-player: both guess each other simultaneously
    if (room.mode === 'coop') {
        startCoopGuessingPhase(room, io, emitRoomUpdate);
        return;
    }
    if (room.teamGame) {
        startTeamTurn(room, io, emitRoomUpdate);
        return;
    }

    const hotSeatPlayerId = room.playerOrder[room.hotSeatIndex];
    const hotSeatPlayer = room.players[hotSeatPlayerId];

    if (!canTakeSpotlight(hotSeatPlayer)) {
        if (advanceHotSeat(room, io, emitRoomUpdate)) return;
        // If no more players, handled by advanceHotSeat
        return;
    }

    fillRanking(hotSeatPlayer);

    room.phase = 'guessing';
    room.hotSeat = {
        playerId: hotSeatPlayerId,
        revealIndex: 0,
        revealedPositions: [],
        roundScores: {},
        readyPlayers: [],
        perfectGuessers: [],
        shuffledCards: shuffle(hotSeatPlayer.cards), // store shuffled order for guessers
        playerShuffles: {}, // per-guesser stable shuffle
    };

    // Initialize round scores to 0 for all connected players
    for (const [id, player] of Object.entries(room.players)) {
        if (player.connected && !player.pendingMidGameChoice) {
            room.hotSeat.roundScores[id] = 0;
        }
    }

    // Assign each guesser a stable shuffle of the hot seat player's cards
    for (const [id, player] of Object.entries(room.players)) {
        if (id !== hotSeatPlayerId && player.connected && !player.pendingMidGameChoice) {
            room.hotSeat.playerShuffles[id] = shuffle([...hotSeatPlayer.cards]);
        }
    }

    // Reset guesses for all players
    for (const player of Object.values(room.players)) {
        if (player.pendingMidGameChoice) continue; // pending players stay blocked
        player.currentGuess = null;
        player.draftGuess = null;
        player.hasGuessed = false;
    }
    // Hot seat player doesn't guess
    hotSeatPlayer.hasGuessed = true;

    startGuessingTimer(room, io, emitRoomUpdate);
    emitRoomUpdate(io, room);
}

function startGuessingTimer(room, io, emitRoomUpdate) {
    if (room.settings.guessingTimerSeconds > 0) {
        setRoomTimer(room, room.settings.guessingTimerSeconds, () => {
            handleGuessingTimeout(room, io, emitRoomUpdate);
        });
    }
}

// The next turn of a team game, the scores between rounds, Sudden Death, or the end
function startTeamTurn(room, io, emitRoomUpdate) {
    const wasDuel = !!room.hotSeat?.isDuel;
    if (wasDuel && room.teamGame.winner === null) settleTeamDuel(room); // a finalist was removed
    const spotlights = wasDuel ? [] : nextSpotlights(room);
    if (!spotlights.length && isTeamRoundNext(room)) {
        showRoundScores(room, io, emitRoomUpdate);
        return;
    }
    if (spotlights.length || (!wasDuel && needsTeamDuel(room))) {
        const isDuel = !spotlights.length;
        setSpotlights(room, isDuel ? duelSpotlights(room) : spotlights, { isDuel });
        room.phase = 'guessing';
        startGuessingTimer(room, io, emitRoomUpdate);
    } else {
        if (!wasDuel && Math.max(...turnsLeft(room)) > 0) room.endedEarly = true; // a team ran out of people
        room.phase = 'game_end';
        room.hotSeat = null;
    }
    emitRoomUpdate(io, room);
}

function startCoopGuessingPhase(room, io, emitRoomUpdate) {
    const [idA, idB] = room.playerOrder.filter((id) => room.players[id]?.cards.length);
    const playerA = room.players[idA];
    const playerB = room.players[idB];

    if (!playerA || !playerB) return;

    room.phase = 'guessing';

    // Track ranking submission order for reveal ordering
    const aRankedFirst = playerA._rankedAt <= playerB._rankedAt;
    const firstId = aRankedFirst ? idA : idB;
    const secondId = aRankedFirst ? idB : idA;

    room.hotSeat = {
        playerId: firstId, // Who reveals first
        coopSecondId: secondId,
        coopPhase: 'guessing', // guessing → reveal_first → reveal_second
        revealIndex: 0,
        revealedPositions: [],
        roundScores: {},
        readyPlayers: [],
        perfectGuessers: [],
        shuffledCards: shuffle(room.players[firstId].cards),
        coopSecondShuffledCards: shuffle(room.players[secondId].cards),
        playerShuffles: {},
    };

    // Each player gets a stable shuffle of the OTHER player's cards
    room.hotSeat.playerShuffles[idA] = shuffle([...room.players[idB].cards]);
    room.hotSeat.playerShuffles[idB] = shuffle([...room.players[idA].cards]);

    // Initialize round scores
    room.hotSeat.roundScores[idA] = 0;
    room.hotSeat.roundScores[idB] = 0;

    // Both players guess — neither is pre-marked
    for (const player of [playerA, playerB]) {
        player.currentGuess = null;
        player.draftGuess = null;
        player.hasGuessed = false;
    }

    startGuessingTimer(room, io, emitRoomUpdate);
    emitRoomUpdate(io, room);
}

// Whether ids is an order of exactly these cards
export const isOrderOf = (cards, ids) => Array.isArray(ids) && ids.length === cards.length && cards.every((c) => ids.includes(c.id));

// Keeps the order on someone's screen in case time runs out or they reconnect. False if it
// isn't for the cards they're guessing, like one sent just before the Spotlight player was replaced.
export function draftGuess(room, player, order) {
    const target = room.mode !== 'coop' ? guessTarget(room, player)
        : room.players[[room.hotSeat.playerId, room.hotSeat.coopSecondId].find((id) => id !== player.id)];
    if (!target || !isOrderOf(target.cards, order)) return false;
    player.draftGuess = order;
    return true;
}

export function submitGuess(room, socketId, guess) {
    if (room.phase !== 'guessing') return { error: 'Not in guessing phase' };
    if (!Array.isArray(guess)) return { error: 'Invalid guess format' };

    const player = room.players[socketId];
    if (!player) return { error: 'Player not found' };

    // Check hot seat role before hasGuessed (hot seat has hasGuessed=true preemptively)
    if (room.mode !== 'coop' && room.hotSeat && (room.teamGame ? player.inSpotlight : room.hotSeat.playerId === socketId)) {
        return { error: 'Hot seat player cannot guess' };
    }

    if (player.hasGuessed) return { error: 'Already submitted guess' };

    if (room.mode === 'coop') {
        // In coop, each player guesses the OTHER player's cards
        const otherId = socketId === room.hotSeat.playerId
            ? room.hotSeat.coopSecondId
            : room.hotSeat.playerId;
        const otherPlayer = room.players[otherId];
        const otherCardIds = otherPlayer.cards.map((c) => c.id).sort();
        const guessIds = [...guess].sort();
        if (
            guess.length !== otherCardIds.length ||
            !guessIds.every((id, i) => id === otherCardIds[i])
        ) {
            return { error: 'Invalid guess: must contain exactly the other player\'s cards' };
        }
    } else {
        // Validate guess contains exactly the hot seat player's card IDs
        const hotSeatPlayer = guessTarget(room, player);
        const hotSeatCardIds = (hotSeatPlayer?.cards || []).map((c) => c.id).sort();
        const guessIds = [...guess].sort();
        if (
            guess.length !== hotSeatCardIds.length ||
            !guessIds.every((id, i) => id === hotSeatCardIds[i])
        ) {
            return { error: 'Invalid guess: must contain exactly the hot seat cards' };
        }
    }

    player.currentGuess = guess;
    player.guessedAt = Date.now();
    player.hasGuessed = true;

    return {};
}

export function checkAllGuessed(room, io, emitRoomUpdate) {
    if (room.pausedAt || hasTooFew(room)) return false;
    const allGuessed = Object.values(room.players)
        .filter((p) => isNeeded(room, p))
        .every((p) => p.hasGuessed);

    if (allGuessed) {
        clearRoomTimer(room.code);
        room.timerEndAt = null;
        room.phase = 'reveal';

        if (room.mode === 'coop') {
            // Start revealing the first player's ranking
            room.hotSeat.coopPhase = 'reveal_first';
            room.hotSeat.revealIndex = 0;
            room.hotSeat.revealedPositions = [];
            room.hotSeat.readyPlayers = [];
        } else {
            readyToReveal(room);
        }
        revealIfAway(room, io, emitRoomUpdate);

        emitRoomUpdate(io, room);
        return true;
    }
    return false;
}

function handleGuessingTimeout(room, io, emitRoomUpdate) {
    if (room.mode === 'coop') {
        // Auto-submit for both players who haven't guessed
        const firstId = room.hotSeat.playerId;
        const secondId = room.hotSeat.coopSecondId;
        for (const player of Object.values(room.players)) {
            if (!player.hasGuessed && isNeeded(room, player)) {
                // Use draft guess (synced from client) if available, otherwise fall back to player's stable shuffle
                const otherId = player.id === firstId ? secondId : firstId;
                const otherPlayer = room.players[otherId];
                const fallback = room.hotSeat.playerShuffles?.[player.id] || otherPlayer.cards;
                player.currentGuess = player.draftGuess || fallback.map((c) => c.id);
                player.hasGuessed = true;
            }
        }
        room.timerEndAt = null;
        room.phase = 'reveal';
        room.hotSeat.coopPhase = 'reveal_first';
        room.hotSeat.revealIndex = 0;
        room.hotSeat.revealedPositions = [];
        room.hotSeat.readyPlayers = [];
        revealIfAway(room, io, emitRoomUpdate);
        emitRoomUpdate(io, room);
        return;
    }

    // Auto-submit for players who haven't guessed
    for (const player of Object.values(room.players)) {
        if (!player.hasGuessed && player.connected && player.id !== room.hotSeat.playerId && !(room.teamGame && player.inSpotlight)) {
            // Use draft guess (synced from client) if available, otherwise fall back to player's stable shuffle
            const fallback = room.hotSeat.playerShuffles?.[player.id] || guessTarget(room, player).cards;
            player.currentGuess = player.draftGuess || fallback.map((c) => c.id);
            player.guessedAt = null;
            player.hasGuessed = true;
        }
    }
    room.timerEndAt = null;
    room.phase = 'reveal';
    readyToReveal(room);

    revealIfAway(room, io, emitRoomUpdate);

    emitRoomUpdate(io, room);
}

// Everyone has guessed
function readyToReveal(room) {
    if (!room.teamGame) return;
    Object.values(room.players).filter((p) => p.inSpotlight).forEach(fillRanking);
    setTeamGuesses(room);
}

// { playerId: guess } for the player being revealed
function guessesToScore(room) {
    const revealed = room.players[room.hotSeat.playerId];
    return Object.fromEntries(Object.entries(room.players)
        .filter(([, p]) => p !== revealed && p.currentGuess && (!room.teamGame || p.team === revealed.team))
        .map(([id, p]) => [id, p.currentGuess]));
}

export function scoreHotSeatPosition(actualRanking, allGuesses, positionIndex) {
    const actualCardId = actualRanking[positionIndex];
    let count = 0;
    for (const guess of Object.values(allGuesses)) {
        if (guess.indexOf(actualCardId) === positionIndex) count++;
    }
    return count;
}

function revealBonusPosition(room, positionIndex) {
    const { ranking } = room.bonus;
    const ranked = Object.values(room.players).filter((p) => p.currentGuess);
    for (const player of ranked) {
        const points = scoreGuesserPosition(ranking, player.currentGuess, positionIndex);
        player.score += points;
        room.hotSeat.roundScores[player.id] = (room.hotSeat.roundScores[player.id] || 0) + points;
    }
    room.hotSeat.revealedPositions.push(positionIndex);
    room.hotSeat.revealIndex = room.hotSeat.revealedPositions.length;

    if (room.hotSeat.revealIndex >= 5) {
        const guessScores = Object.fromEntries(ranked.map((p) => [p.id, tally(ranking, p.currentGuess)]));
        room.hotSeat.perfectGuessers = Object.keys(guessScores).filter((id) => guessScores[id].points === 10);
        room.gameHistory.push({ isBonus: true, spotlightId: null, guessScores });
    }
}

function revealPosition(room, positionIndex) {
    const isCoop = room.mode === 'coop';
    const isSecondReveal = isCoop && room.hotSeat.coopPhase === 'reveal_second';

    // In coop second reveal, we're revealing the second player's ranking
    const revealPlayerId = isSecondReveal ? room.hotSeat.coopSecondId : room.hotSeat.playerId;
    const revealPlayer = room.players[revealPlayerId];
    const actualRanking = revealPlayer.ranking;

    if (isCoop) {
        // In coop, the guesser is the OTHER player
        const guesserId = isSecondReveal ? room.hotSeat.playerId : room.hotSeat.coopSecondId;
        const guesser = room.players[guesserId];
        if (guesser && guesser.currentGuess) {
            const points = scoreGuesserPosition(actualRanking, guesser.currentGuess, positionIndex);
            // Track cumulative coop stats
            if (points === 2) room.coopStats.exact++;
            else if (points === 1) room.coopStats.offByOne++;
            else room.coopStats.missed++;
            if (points > 0) {
                guesser.score += points;
                room.hotSeat.roundScores[guesserId] = (room.hotSeat.roundScores[guesserId] || 0) + points;
            }
        }
    } else {
        // Competitive mode
        const allGuesses = guessesToScore(room);

        if (room.teamGame) {
            const { guess } = room.hotSeat.teams[revealPlayer.team];
            if (guess) scoreTeamPosition(room, scoreGuesserPosition(actualRanking, guess, positionIndex));
        }

        // Score guessers for this position. In a team game these only decide the MVP.
        for (const [id, guess] of Object.entries(allGuesses)) {
            const points = scoreGuesserPosition(actualRanking, guess, positionIndex);
            if (points > 0 && !room.hotSeat.isDuel) {
                room.players[id].score += points;
                room.hotSeat.roundScores[id] = (room.hotSeat.roundScores[id] || 0) + points;
            }
        }

        // Score hot seat player for this position
        const hotSeatPoints = scoreHotSeatPosition(actualRanking, allGuesses, positionIndex);
        if (hotSeatPoints > 0 && !room.teamGame) {
            revealPlayer.score += hotSeatPoints;
            room.hotSeat.roundScores[room.hotSeat.playerId] =
                (room.hotSeat.roundScores[room.hotSeat.playerId] || 0) + hotSeatPoints;
        }
    }

    room.hotSeat.revealedPositions.push(positionIndex);
    room.hotSeat.revealIndex = room.hotSeat.revealedPositions.length;

    // After all 5 revealed, track perfect guessers for display (no bonus)
    if (room.hotSeat.revealIndex >= 5) {
        if (isCoop) {
            const guesserId = isSecondReveal ? room.hotSeat.playerId : room.hotSeat.coopSecondId;
            const guesser = room.players[guesserId];
            if (guesser && guesser.currentGuess) {
                let total = 0;
                for (let i = 0; i < actualRanking.length; i++) {
                    total += scoreGuesserPosition(actualRanking, guesser.currentGuess, i);
                }
                if (total === 10) room.hotSeat.perfectGuessers.push(guesserId);
            }
        } else {
            const allGuesses = guessesToScore(room);
            const perfectIds = [];
            for (const [id, guess] of Object.entries(allGuesses)) {
                let total = 0;
                for (let i = 0; i < actualRanking.length; i++) {
                    total += scoreGuesserPosition(actualRanking, guess, i);
                }
                if (total === 10) perfectIds.push(id);
            }
            room.hotSeat.perfectGuessers = perfectIds;
        }

        if (room.hotSeat.isDuel) {
            if (isLastReveal(room)) settleTeamDuel(room);
            return; // Sudden Death doesn't count toward awards
        }

        // Record spotlight summary for end-game awards
        if (!room.gameHistory) room.gameHistory = [];
        const historyGuessScores = {};
        const historyGuesses = {};
        if (isCoop) {
            const gId = isSecondReveal ? room.hotSeat.playerId : room.hotSeat.coopSecondId;
            const g = room.players[gId];
            if (g && g.currentGuess) {
                let ex = 0, ob = 0, mi = 0;
                for (let i = 0; i < actualRanking.length; i++) {
                    const pts = scoreGuesserPosition(actualRanking, g.currentGuess, i);
                    if (pts === 2) ex++; else if (pts === 1) ob++; else mi++;
                }
                historyGuessScores[gId] = { points: ex * 2 + ob, exact: ex, offByOne: ob, missed: mi };
                historyGuesses[gId] = [...g.currentGuess];
            }
        } else {
            for (const [id, guess] of Object.entries(guessesToScore(room))) {
                historyGuessScores[id] = tally(actualRanking, guess);
                historyGuesses[id] = [...guess];
            }
        }
        const spotlightPlayer = room.players[revealPlayerId];
        room.gameHistory.push({
            spotlightId: revealPlayerId,
            isPersonal: !!spotlightPlayer?.assignment?.isPersonal, // kept off the share image
            fact: spotlightPlayer?.assignment?.fact || '',
            list: spotlightPlayer?.assignment?.list || '',
            guessScores: historyGuessScores,
            guesses: historyGuesses,
            // Worded for guessers, for the end-of-game awards
            ranking: actualRanking.map((id) => {
                const card = revealPlayer.cards.find((c) => c.id === id);
                return { id, text: card?.guessText || card?.text || '' };
            }),
        });
    }
}

export function revealNext(room, socketId, io, emitRoomUpdate, positionIndex) {
    if (room.phase !== 'reveal') return { error: 'Not in reveal phase' };

    if (room.hotSeat?.isBonus) {
        if (socketId !== room.hostId) return { error: 'Only the host can reveal' };
    } else if (room.mode === 'coop') {
        // In coop, the person being revealed (spotlight) controls the reveal
        if (socketId !== revealerId(room)) {
            return { error: 'Only the spotlight player can reveal' };
        }
    } else {
        if (!room.hotSeat || room.hotSeat.playerId !== socketId) {
            return { error: 'Only the hot seat player can reveal' };
        }
    }

    if (room.hotSeat.revealIndex >= 5) return { error: 'All cards already revealed' };

    // Validate positionIndex — fall back to next unrevealed position in order
    let pos;
    if (room.hotSeat.isBonus || room.hotSeat.isDuel) {
        pos = 4 - room.hotSeat.revealIndex; // always 5th place up to 1st
    } else if (typeof positionIndex === 'number') {
        pos = positionIndex;
    } else {
        pos = [0, 1, 2, 3, 4].find(i => !room.hotSeat.revealedPositions.includes(i));
        if (pos === undefined) return { error: 'All cards already revealed' };
    }
    if (![0, 1, 2, 3, 4].includes(pos)) return { error: 'Invalid position' };
    // The second half of a double tap, for a card that's already showing
    if (room.hotSeat.revealedPositions.includes(positionIndex)) return {};

    if (room.hotSeat.isBonus) revealBonusPosition(room, pos);
    else revealPosition(room, pos);

    // All revealed → stay in reveal, wait for players to click proceed
    if (room.hotSeat.revealIndex >= 5) {
        room.hotSeat.readyPlayers = [];
    }

    emitRoomUpdate(io, room);
    return {};
}

export function autoRevealRemaining(room, io, emitRoomUpdate) {
    if (room.phase !== 'reveal') return;
    if (!room.hotSeat || room.hotSeat.revealIndex >= 5) return;

    // Reveal all remaining positions
    while (room.hotSeat.revealIndex < 5) {
        const nextPos = [0, 1, 2, 3, 4].find(i => !room.hotSeat.revealedPositions.includes(i));
        if (nextPos === undefined) break;
        revealPosition(room, nextPos);
    }

    // Stay in reveal phase — players click proceed
    room.hotSeat.readyPlayers = [];

    emitRoomUpdate(io, room);
}

// Whose ranking is being revealed. Nobody's in the bonus round.
export function revealerId(room) {
    const { hotSeat } = room;
    return hotSeat?.coopPhase === 'reveal_second' ? hotSeat.coopSecondId : hotSeat?.playerId;
}

// If the person revealing has dropped out, their cards are revealed for them
export function revealIfAway(room, io, emitRoomUpdate) {
    if (room.pausedAt || timers.has(room.code)) return; // already counting down
    const revealer = room.phase === 'reveal' && room.hotSeat.revealIndex < 5 && room.players[revealerId(room)];
    if (revealer && !revealer.connected) scheduleAutoReveal(room, io, emitRoomUpdate);
}

function scheduleAutoReveal(room, io, emitRoomUpdate) {
    setRoomTimer(room, 10, () => {
        autoRevealRemaining(room, io, emitRoomUpdate);
    });
}

const NEXT_SECONDS = 15; // for the last few people, once most have tapped Next

const isHere = (player) => player.connected && !player.pendingMidGameChoice;

// Everyone who still has to tap Next, or null if there's nothing to tap yet
export function waitingFor(room) {
    const { phase, hotSeat, duel } = room;
    if (phase === 'sudden_death' ? duel.revealed < 5 : phase !== 'reveal' || !hotSeat || hotSeat.revealIndex < 5) return null;
    return Object.entries(room.players)
        .filter(([id, p]) => isHere(p) && !(phase === 'sudden_death' ? p.duel?.ready : hotSeat.readyPlayers.includes(id)))
        .map(([id]) => id);
}

// force: the host moves everyone on
export function playerReady(room, socketId, io, emitRoomUpdate, force = false) {
    if (!waitingFor(room)) return { error: 'Cannot proceed yet' };
    if (room.phase === 'sudden_death') {
        const player = room.players[socketId];
        player.duel ??= { key: null, isSubject: false };
        player.duel.ready = true;
    } else if (!room.hotSeat.readyPlayers.includes(socketId)) {
        room.hotSeat.readyPlayers.push(socketId);
    }

    if (continueIfReady(room, io, emitRoomUpdate, force)) return {};

    emitRoomUpdate(io, room);
    return {};
}

// Moves on from a finished reveal once everyone has tapped Next. When more than half have, the
// rest get a countdown, so one person can't hold up the game. Also checked when someone drops
// out or is removed, in case they were the last one. Returns true if it moved on or started the countdown.
export function continueIfReady(room, io, emitRoomUpdate, force = false) {
    const waiting = waitingFor(room);
    if (room.pausedAt || !waiting) return false;
    const count = Object.values(room.players).filter(isHere).length;

    if (!force && waiting.length > 0 && waiting.length < count / 2 && !timers.has(room.code)) {
        setRoomTimer(room, NEXT_SECONDS, () => {
            // If everyone has lost their connection, wait for them to come back
            if (hasTooFew(room) || !continueIfReady(room, io, emitRoomUpdate, true)) emitRoomUpdate(io, room);
        });
        emitRoomUpdate(io, room);
        return true;
    }

    if (force || (count > 0 && waiting.length === 0)) {
        if (room.phase === 'sudden_death') {
            clearRoomTimer(room.code);
            finishSuddenDeath(room);
            emitRoomUpdate(io, room);
            return true;
        }

        // Coop: transition from reveal_first → reveal_second
        if (room.mode === 'coop' && room.hotSeat.coopPhase === 'reveal_first') {
            room.hotSeat.coopPhase = 'reveal_second';
            room.hotSeat.revealIndex = 0;
            room.hotSeat.revealedPositions = [];
            room.hotSeat.readyPlayers = [];
            room.hotSeat.perfectGuessers = [];

            // Swap guesses: now the second player's ranking is revealed,
            // and the first player is the guesser
            revealIfAway(room, io, emitRoomUpdate);
            emitRoomUpdate(io, room);
            return true;
        }

        if (room.teamGame && showNextReveal(room)) {
            startNextReveal(room, io, emitRoomUpdate);
            return true;
        }

        advanceFromReveal(room, io, emitRoomUpdate);
        return true;
    }
    return false;
}

function startNextReveal(room, io, emitRoomUpdate) {
    clearRoomTimer(room.code);
    room.timerEndAt = null;
    revealIfAway(room, io, emitRoomUpdate);
    emitRoomUpdate(io, room);
}

export function cancelAutoReveal(room) {
    if (room.phase === 'reveal' && room.hotSeat.revealIndex < 5) {
        clearRoomTimer(room.code);
        room.timerEndAt = null;
    }
}

function advanceFromReveal(room, io, emitRoomUpdate) {
    if (room.phase !== 'reveal') return { error: 'Not in reveal phase' };
    clearRoomTimer(room.code);
    room.timerEndAt = null;

    // Try next hot seat player
    if (!advanceHotSeat(room, io, emitRoomUpdate)) {
        emitRoomUpdate(io, room);
    }
}

// Whether the last spotlight or bonus round is over and a tie for 1st needs settling
export function isSuddenDeathNext(room) {
    return room.phase === 'reveal' && room.hotSeat?.revealIndex >= 5
        && room.currentRoundNumber >= room.totalRounds
        && !hasBonusRound(room)
        && !room.playerOrder.slice(room.hotSeatIndex + 1).some((id) => canTakeSpotlight(room.players[id]))
        && needsSuddenDeath(room);
}

// Whether everyone has had their turn this round, with another round to play
const isTeamRoundNext = (room) => !room.hotSeat?.isDuel && Math.max(...turnsLeft(room)) === 0 && room.currentRoundNumber < room.totalRounds;

// What the button after a team reveal leads to, and how many turns are left this round
export function teamNextUp(room) {
    if (!room.teamGame || room.phase !== 'reveal' || room.hotSeat.revealIndex < 5) return null;
    const left = Math.max(...turnsLeft(room));
    if (!isLastReveal(room)) return { step: 'reveal', turnsLeft: left };
    if (room.hotSeat.isDuel) return { step: 'end', turnsLeft: 0 };
    if (nextSpotlights(room).length) return { step: 'turn', turnsLeft: left };
    if (isTeamRoundNext(room)) return { step: 'scores', turnsLeft: 0 };
    return { step: needsTeamDuel(room) ? 'duel' : 'end', turnsLeft: 0 };
}

// Someone has been away for a few seconds: move on if they're all everyone was waiting for
export function stopWaitingFor(room, io, emitRoomUpdate) {
    if (room.phase === 'ranking') checkAllRanked(room, io, emitRoomUpdate);
    else if (room.phase === 'guessing') checkAllGuessed(room, io, emitRoomUpdate);
    else continueIfReady(room, io, emitRoomUpdate);
}

// Someone was removed from the room for good, so don't wait for them
export function carryOnWithout(room, io, emitRoomUpdate) {
    if (room.teamGame && room.hotSeat && room.phase === 'guessing') {
        const isReplaced = replaceSpotlights(room);
        if (!room.hotSeat.order.length) {
            clearRoomTimer(room.code);
            startTeamTurn(room, io, emitRoomUpdate);
            return;
        }
        if (isReplaced) startGuessingTimer(room, io, emitRoomUpdate); // they have cards to rank
    }
    if (room.teamGame && room.phase === 'reveal' && !room.players[room.hotSeat.playerId]) {
        clearRoomTimer(room.code);
        room.timerEndAt = null;
        if (showNextReveal(room)) {
            startNextReveal(room, io, emitRoomUpdate);
            return;
        }
    }
    // Sudden Death was waiting for their reveal, so it's over
    const isDuelOver = room.phase === 'reveal' && room.hotSeat.isDuel && room.hotSeat.revealIndex >= 5 && isLastReveal(room);
    if (isDuelOver && room.teamGame.winner === null) settleTeamDuel(room);

    const wasSpotlight = ['guessing', 'reveal'].includes(room.phase) && room.hotSeat
        && !room.hotSeat.isBonus && !room.players[room.hotSeat.playerId];
    if (wasSpotlight && room.mode !== 'coop') {
        clearRoomTimer(room.code);
        room.timerEndAt = null;
        advanceHotSeat(room, io, emitRoomUpdate);
    } else if (room.phase === 'ranking') {
        checkAllRanked(room, io, emitRoomUpdate);
    } else if (room.phase === 'guessing' && room.mode !== 'coop') {
        checkAllGuessed(room, io, emitRoomUpdate);
    } else if (room.mode !== 'coop') {
        continueIfReady(room, io, emitRoomUpdate);
    }
}

// Between rounds: the leaderboard, until the host starts the next one
function showRoundScores(room, io, emitRoomUpdate) {
    room.phase = 'scores';
    room.hotSeat = null;
    emitRoomUpdate(io, room);
}

export function startNextRound(room, io, emitRoomUpdate) {
    room.currentRoundNumber++;
    room.hotSeatIndex = 0;
    for (const player of Object.values(room.players)) player.scoreBefore = player.score;
    if (room.teamGame) startTeamRound(room);
    dealRound(room);
    room.phase = 'ranking';
    if (room.settings.rankingTimerSeconds > 0) {
        setRoomTimer(room, room.settings.rankingTimerSeconds, () => {
            handleRankingTimeout(room, io, emitRoomUpdate);
        });
    }
    emitRoomUpdate(io, room);
}

// Returns true if it handled the transition (emitted update), false otherwise
function advanceHotSeat(room, io, emitRoomUpdate) {
    // In coop mode, both players already guessed each other — skip hot seat rotation
    if (room.mode === 'coop') {
        if (room.currentRoundNumber < room.totalRounds) {
            showRoundScores(room, io, emitRoomUpdate);
            return true;
        }

        // All rounds done
        room.phase = 'game_end';
        room.hotSeat = null;
        emitRoomUpdate(io, room);
        return true;
    }

    if (room.teamGame) {
        startTeamTurn(room, io, emitRoomUpdate);
        return true;
    }

    room.hotSeatIndex++;

    while (
        room.hotSeatIndex < room.playerOrder.length &&
        !canTakeSpotlight(room.players[room.playerOrder[room.hotSeatIndex]])
    ) {
        room.hotSeatIndex++;
    }

    if (room.hotSeatIndex < room.playerOrder.length) {
        // More hot seat players in this round
        startGuessingPhase(room, io, emitRoomUpdate);
        return true;
    }

    // All hot seats done for this round
    room.bonus = null;
    if (hasBonusRound(room)) {
        dealBonusRound(room);
        room.phase = 'ranking';
        room.hotSeat = null;
        if (room.settings.rankingTimerSeconds > 0) {
            setRoomTimer(room, room.settings.rankingTimerSeconds, () => {
                handleRankingTimeout(room, io, emitRoomUpdate);
            });
        }
        emitRoomUpdate(io, room);
        return true;
    }

    if (room.currentRoundNumber < room.totalRounds) {
        showRoundScores(room, io, emitRoomUpdate);
        return true;
    }

    // All rounds done
    if (needsSuddenDeath(room)) {
        startSuddenDeath(room);
        if (room.settings.rankingTimerSeconds > 0) {
            setRoomTimer(room, room.settings.rankingTimerSeconds, () => {
                if (settleSuddenDeath(room, true)) emitRoomUpdate(io, room);
            });
        }
        emitRoomUpdate(io, room);
        return true;
    }
    room.phase = 'game_end';
    room.hotSeat = null;
    emitRoomUpdate(io, room);
    return true;
}

export function playAgain(room, io, emitRoomUpdate) {
    if (room.phase !== 'game_end') return { error: 'Game not ended' };

    clearRoomTimer(room.code);

    // Reset game state, keep players and usedDeckIds (so the next game deals new decks)
    room.phase = 'lobby';
    room.mode = null;
    room.currentRoundNumber = 0;
    room.hotSeatIndex = 0;
    room.hotSeat = null;
    room.bonus = null;
    room.teamGame = null;
    clearDuel(room);
    room.timerEndAt = null;
    room.coopStats = { exact: 0, offByOne: 0, missed: 0 };
    room.gameHistory = [];

    for (const player of Object.values(room.players)) {
        player.score = 0;
        player.wonTiebreak = false;
        player.assignment = null;
        player.cards = [];
        player.ranking = null;
        player.hasRanked = false;
        player.currentGuess = null;
        player.hasGuessed = false;
        player.guesserOnly = false;
        player.pendingMidGameChoice = false;
    }

    // Remove disconnected players
    for (const [id, player] of Object.entries(room.players)) {
        if (!player.connected) {
            delete room.players[id];
            room.playerOrder = room.playerOrder.filter((pid) => pid !== id);
        }
    }

    // Reassign host if needed
    if (!room.players[room.hostId] && room.playerOrder.length > 0) {
        room.hostId = room.playerOrder[0];
    }

    return {};
}
