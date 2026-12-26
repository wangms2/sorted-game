import { v4 as uuidv4 } from 'uuid';
import { shuffle } from './deckManager.js';
import { hasBonusRound } from './bonusRound.js';
import { clearRoomTimer, isSuddenDeathNext, carryOnWithout, teamNextUp, hasTooFew, waitingFor } from './gameEngine.js';
import { usesTeams, smallerTeam, guessTarget } from './teams.js';
import { defaultRounds } from './rounds.js';
import { recordIfOver } from './stats.js';
import { settleSuddenDeath, filterSuddenDeath } from './suddenDeath.js';
import { safely } from './safely.js';

const rooms = new Map();
const socketToRoom = new Map();
const disconnectTimers = new Map();

export const MAX_PLAYERS = 20;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O (avoidable confusion)

// Remap oldId → newId in all gameHistory entries
function remapGameHistory(room, oldId, newId) {
    if (!room.gameHistory) return;
    for (const entry of room.gameHistory) {
        if (entry.spotlightId === oldId) entry.spotlightId = newId;
        for (const obj of [entry.guessScores, entry.guesses]) {
            if (obj && obj[oldId] !== undefined) {
                obj[newId] = obj[oldId];
                delete obj[oldId];
            }
        }
    }
}

function generateRoomCode() {
    let code;
    do {
        code = '';
        for (let i = 0; i < 4; i++) {
            code += LETTERS[Math.floor(Math.random() * LETTERS.length)];
        }
    } while (rooms.has(code));
    return code;
}

function createPlayer(name, socketId, deviceId) {
    return {
        id: socketId,
        name,
        sessionToken: uuidv4(),
        deviceId, // for stats and returning to a seat; never sent to clients
        score: 0,
        assignment: null,
        cards: [],
        ranking: null,
        hasRanked: false,
        currentGuess: null,
        hasGuessed: false,
        connected: true,
        team: 0,
    };
}

export function createRoom(playerName, socketId, deviceId = null) {
    const code = generateRoomCode();
    const player = createPlayer(playerName, socketId, deviceId);
    const room = {
        code,
        hostId: socketId,
        originalHostId: socketId,
        phase: 'lobby',
        players: { [socketId]: player },
        playerOrder: [socketId],
        hotSeatIndex: 0,
        currentRoundNumber: 0,
        totalRounds: 1,
        usedDeckIds: [],
        hotSeat: null,
        settings: {
            rankingTimerSeconds: 60,
            guessingTimerSeconds: 90,
            mood: 'mix',
        },
        pendingSettings: {
            totalRounds: null, // the host's pick, or the default for this many players
            timerSeconds: 60,
            mood: 'mix',
            teams: false,
        },
        timerEndAt: null,
        pausedAt: null,
    };
    rooms.set(code, room);
    socketToRoom.set(socketId, code);
    return room;
}

const NAME_TAKEN = 'That name is taken in this room. Pick another.';

// The players using a name, ignoring capitals and extra spaces
function playersNamed(room, name) {
    const plain = (text) => text.trim().replace(/\s+/g, ' ').toLowerCase();
    return Object.values(room.players).filter((p) => plain(p.name) === plain(name));
}

export function joinRoom(code, playerName, socketId, deviceId = null) {
    const upperCode = code.toUpperCase();
    const room = rooms.get(upperCode);
    if (!room) return { error: 'Room not found' };

    const [sameName] = playersNamed(room, playerName);
    if (sameName) {
        if (sameName.connected) return { error: NAME_TAKEN };
        // Someone who dropped out is back on the same device: give them their seat
        if (deviceId && sameName.deviceId === deviceId) return reconnectPlayer(sameName.sessionToken, upperCode, socketId);
        // From another device, they can take their seat back on the mid-game join screen
        if (room.phase === 'lobby') return { error: NAME_TAKEN };
    }
    if (Object.keys(room.players).length >= MAX_PLAYERS) return { error: 'Room is full' };

    const player = createPlayer(playerName, socketId, deviceId);

    player.team = smallerTeam(room);

    // Mid-game join: mark as pending choice so they don't block current phase
    if (room.phase !== 'lobby') {
        player.hasRanked = true;
        player.hasGuessed = true;
        player.pendingMidGameChoice = true;
    }

    room.players[socketId] = player;
    room.playerOrder.push(socketId);
    socketToRoom.set(socketId, upperCode);
    return { room };
}

export function rejoinAsPlayer(room, socketId, targetPlayerId) {
    const joiner = room.players[socketId];
    if (!joiner || !joiner.pendingMidGameChoice) return { error: 'Not pending choice' };

    const target = room.players[targetPlayerId];
    if (!target || target.connected) return { error: 'Player not available to take over' };
    if (playersNamed(room, joiner.name).some((p) => p !== joiner && p !== target)) return { error: NAME_TAKEN };

    // Clear disconnect timer for the target
    const timerId = disconnectTimers.get(targetPlayerId);
    if (timerId) {
        clearTimeout(timerId);
        disconnectTimers.delete(targetPlayerId);
    }

    // Transfer target's game state to joiner's socket
    const joinerName = joiner.name;
    delete room.players[socketId];
    delete room.players[targetPlayerId];

    target.id = socketId;
    target.name = joinerName;
    target.sessionToken = joiner.sessionToken;
    target.deviceId = joiner.deviceId;
    target.connected = true;
    room.players[socketId] = target;

    // Update playerOrder: replace target with new socketId, remove joiner's original entry
    const targetIdx = room.playerOrder.indexOf(targetPlayerId);
    if (targetIdx !== -1) room.playerOrder[targetIdx] = socketId;
    // Remove the joiner's original entry (added at end by joinRoom)
    const joinerOrigIdx = room.playerOrder.lastIndexOf(socketId);
    if (joinerOrigIdx !== -1 && joinerOrigIdx !== targetIdx) {
        room.playerOrder.splice(joinerOrigIdx, 1);
    }

    // Update hostId if needed
    if (room.hostId === targetPlayerId) room.hostId = socketId;
    hostIfNone(room, socketId);

    // Update hotSeat references
    if (room.hotSeat) {
        if (room.hotSeat.playerId === targetPlayerId) room.hotSeat.playerId = socketId;
        if (room.hotSeat.coopSecondId === targetPlayerId) room.hotSeat.coopSecondId = socketId;
        if (room.hotSeat.roundScores[targetPlayerId] !== undefined) {
            room.hotSeat.roundScores[socketId] = room.hotSeat.roundScores[targetPlayerId];
            delete room.hotSeat.roundScores[targetPlayerId];
        }
        if (room.hotSeat.playerShuffles && room.hotSeat.playerShuffles[targetPlayerId]) {
            room.hotSeat.playerShuffles[socketId] = room.hotSeat.playerShuffles[targetPlayerId];
            delete room.hotSeat.playerShuffles[targetPlayerId];
        }
    }

    // Remap socketToRoom
    socketToRoom.delete(targetPlayerId);
    socketToRoom.set(socketId, room.code);

    // Update gameHistory references
    remapGameHistory(room, targetPlayerId, socketId);

    return { room };
}

export function joinAsGuesser(room, socketId) {
    const player = room.players[socketId];
    if (!player || !player.pendingMidGameChoice) return { error: 'Not pending choice' };
    if (room.mode === 'coop') return { error: 'This game is just for 2 players' };
    if (playersNamed(room, player.name).length > 1) {
        return { error: `${player.name} dropped out of this game. If that's you, tap their name. If not, leave and pick another name.` };
    }

    player.guesserOnly = true;
    player.pendingMidGameChoice = false;
    player.hasRanked = true; // never ranks
    hostIfNone(room, socketId);

    // If joining during guessing phase, allow them to guess this turn
    if (room.phase === 'guessing' && room.hotSeat) {
        player.hasGuessed = false;
        player.currentGuess = null;
        room.hotSeat.roundScores[socketId] = 0;
        // Assign a stable shuffle for this new guesser
        const hotSeatPlayer = guessTarget(room, player);
        if (!hotSeatPlayer) player.hasGuessed = true; // their team sits this turn out
        if (hotSeatPlayer && !room.hotSeat.playerShuffles) room.hotSeat.playerShuffles = {};
        if (hotSeatPlayer) {
            room.hotSeat.playerShuffles[socketId] = shuffle([...hotSeatPlayer.cards]);
        }
    }

    return { room };
}

export function getRoom(code) {
    return rooms.get(code) || null;
}

export function getRoomBySocketId(socketId) {
    const code = socketToRoom.get(socketId);
    return code ? rooms.get(code) || null : null;
}

export function reconnectPlayer(sessionToken, roomCode, newSocketId) {
    const room = rooms.get(roomCode.toUpperCase());
    if (!room) return { error: 'Room not found' };

    const oldSocketId = Object.keys(room.players).find(
        (id) => room.players[id].sessionToken === sessionToken
    );
    if (!oldSocketId) return { error: 'Session not found' };

    const player = room.players[oldSocketId];

    // Clear any pending disconnect timer
    const timerId = disconnectTimers.get(oldSocketId);
    if (timerId) {
        clearTimeout(timerId);
        disconnectTimers.delete(oldSocketId);
    }

    // Remap socket ID
    delete room.players[oldSocketId];
    player.id = newSocketId;
    player.connected = true;
    room.players[newSocketId] = player;

    // Update playerOrder
    const orderIdx = room.playerOrder.indexOf(oldSocketId);
    if (orderIdx !== -1) room.playerOrder[orderIdx] = newSocketId;

    // Update hostId if needed
    if (room.hostId === oldSocketId) room.hostId = newSocketId;

    // Restore host role if original host reconnects
    if (room.originalHostId === oldSocketId) {
        room.originalHostId = newSocketId;
        room.hostId = newSocketId;
    }
    hostIfNone(room, newSocketId);

    // Update hotSeat playerId if needed
    if (room.hotSeat && room.hotSeat.playerId === oldSocketId) {
        room.hotSeat.playerId = newSocketId;
    }
    if (room.hotSeat && room.hotSeat.coopSecondId === oldSocketId) {
        room.hotSeat.coopSecondId = newSocketId;
    }

    // Update roundScores keys
    if (room.hotSeat && room.hotSeat.roundScores[oldSocketId] !== undefined) {
        room.hotSeat.roundScores[newSocketId] = room.hotSeat.roundScores[oldSocketId];
        delete room.hotSeat.roundScores[oldSocketId];
    }

    // Someone who tapped Next doesn't have to again
    for (const list of [room.hotSeat?.readyPlayers, room.hotSeat?.perfectGuessers]) {
        if (list?.includes(oldSocketId)) list[list.indexOf(oldSocketId)] = newSocketId;
    }

    // Update playerShuffles keys
    if (room.hotSeat && room.hotSeat.playerShuffles && room.hotSeat.playerShuffles[oldSocketId]) {
        room.hotSeat.playerShuffles[newSocketId] = room.hotSeat.playerShuffles[oldSocketId];
        delete room.hotSeat.playerShuffles[oldSocketId];
    }

    // Remap socketToRoom
    socketToRoom.delete(oldSocketId);
    socketToRoom.set(newSocketId, roomCode.toUpperCase());

    // Update gameHistory references
    remapGameHistory(room, oldSocketId, newSocketId);

    return { room };
}

export function removePlayer(socketId, io) {
    const room = getRoomBySocketId(socketId);
    if (!room?.players[socketId]) { // Play Again may have removed them already
        socketToRoom.delete(socketId);
        return null;
    }

    // Keep our place in the Spotlight order
    if (room.phase !== 'lobby' && room.playerOrder.indexOf(socketId) <= room.hotSeatIndex) room.hotSeatIndex--;

    delete room.players[socketId];
    room.playerOrder = room.playerOrder.filter((id) => id !== socketId);
    socketToRoom.delete(socketId);

    // If room is now empty, delete it
    if (room.playerOrder.length === 0) {
        rooms.delete(room.code);
        return null;
    }

    // If host left, reassign
    if (room.hostId === socketId) {
        room.hostId = room.playerOrder[0];
    }

    // Clear originalHostId if original host permanently left
    if (room.originalHostId === socketId) {
        room.originalHostId = null;
    }

    return room;
}

export function handleDisconnect(socketId, io, emitRoomUpdate) {
    const room = getRoomBySocketId(socketId);
    if (!room) {
        socketToRoom.delete(socketId);
        return;
    }

    const player = room.players[socketId];
    if (!player) return;

    // Mark disconnected and temporarily reassign host
    player.connected = false;
    settleSuddenDeath(room);

    if (room.hostId === socketId) {
        const nextHost = room.playerOrder.find(
            (id) => id !== socketId && room.players[id]?.connected
        );
        if (nextHost) room.hostId = nextHost;
    }

    emitRoomUpdate(io, room);

    if (!room.pausedAt) removeLater(room, socketId, io, emitRoomUpdate); // a pause holds everyone's seat
}

// Removes someone who dropped out, unless they return in time
function removeLater(room, socketId, io, emitRoomUpdate) {
    // Lobby: short grace period for refreshes; Mid-game: longer window
    const timeout = room.phase === 'lobby' ? 15000 : 600000;
    const leftAt = Date.now();

    const timerId = setTimeout(safely('removing a player', () => {
        disconnectTimers.delete(socketId);
        const updatedRoom = removePlayer(socketId, io);
        if (!updatedRoom) return;

        if (updatedRoom.phase !== 'lobby') {
            if (hasTooFew(updatedRoom)) {
                clearRoomTimer(updatedRoom.code);
                updatedRoom.timerEndAt = null;
                if (updatedRoom.phase !== 'game_end') Object.assign(updatedRoom, { endedEarly: true, endedAt: leftAt });
                updatedRoom.phase = 'game_end';
            }
            settleSuddenDeath(updatedRoom);
            carryOnWithout(updatedRoom, io, emitRoomUpdate);
        }

        emitRoomUpdate(io, updatedRoom);
    }), timeout);

    disconnectTimers.set(socketId, timerId);
}

export function holdSeats(room) {
    for (const id of Object.keys(room.players)) {
        clearTimeout(disconnectTimers.get(id));
        disconnectTimers.delete(id);
    }
}

export function stopHoldingSeats(room, io, emitRoomUpdate) {
    for (const player of Object.values(room.players)) {
        if (!player.connected) removeLater(room, player.id, io, emitRoomUpdate);
    }
}

// If everyone dropped out, the first one back is the host
function hostIfNone(room, socketId) {
    if (!room.players[room.hostId]?.connected) room.hostId = socketId;
}

export function filterRoomForPlayer(room, socketId) {
    const filtered = {
        code: room.code,
        hostId: room.hostId,
        phase: room.phase,
        mode: room.mode || null,
        coopStats: room.coopStats || null,
        playerOrder: room.playerOrder,
        hotSeatIndex: room.hotSeatIndex,
        currentRoundNumber: room.currentRoundNumber,
        totalRounds: room.totalRounds,
        settings: room.settings,
        pendingSettings: room.pendingSettings || null,
        timerEndAt: room.timerEndAt,
        isPaused: !!room.pausedAt,
        serverNow: Date.now(), // lets each device correct for its own clock being off
        gameHistory: room.gameHistory || [],
        // Whether a bonus round comes after this round's last spotlight
        bonusNext: room.phase === 'reveal' && hasBonusRound(room),
        suddenDeathNext: isSuddenDeathNext(room),
        waitingFor: waitingFor(room), // who still has to tap Next
        suddenDeath: room.phase === 'sudden_death' ? filterSuddenDeath(room, socketId) : null,
        tiebreakWinnerId: Object.values(room.players).find((p) => p.wonTiebreak)?.id || null,
        usesTeams: room.phase === 'lobby' ? usesTeams(room) : !!room.teamGame,
        teamGame: room.teamGame || null,
        defaultRounds: defaultRounds(room),
        teamNextUp: teamNextUp(room),
        maxPlayers: MAX_PLAYERS,
        hotSeat: null,
        players: {},
    };

    // Filter players: strip sensitive data from other players
    for (const [id, player] of Object.entries(room.players)) {
        if (id === socketId) {
            // Current player sees their own full data (minus sessionToken in nested, include at top)
            filtered.players[id] = {
                id: player.id,
                name: player.name,
                score: player.score,
                scoreBefore: player.scoreBefore || 0,
                assignment: player.assignment,
                cards: player.cards,
                ranking: player.ranking,
                hasRanked: player.hasRanked,
                currentGuess: player.currentGuess,
                // What they had on screen, in case the page reloads
                draftRanking: player.draftRanking || null,
                draftGuess: player.draftGuess || null,
                hasGuessed: player.hasGuessed,
                connected: player.connected,
                team: player.team,
                sessionToken: player.sessionToken,
                guesserOnly: player.guesserOnly || false,
                pendingMidGameChoice: player.pendingMidGameChoice || false,
            };

            // If pending mid-game choice, include joinOptions
            if (player.pendingMidGameChoice) {
                const disconnectedPlayers = Object.values(room.players)
                    .filter((p) => !p.connected && !p.pendingMidGameChoice)
                    .map((p) => ({ id: p.id, name: p.name }));
                filtered.players[id].joinOptions = {
                    disconnectedPlayers,
                    canJoinAsGuesser: room.mode !== 'coop',
                };
            }
        } else {
            // Other players: strip ranking, guess, assignment details, cards, sessionToken
            filtered.players[id] = {
                id: player.id,
                name: player.name,
                score: player.score,
                scoreBefore: player.scoreBefore || 0,
                hasRanked: player.hasRanked,
                hasGuessed: player.hasGuessed,
                connected: player.connected,
                team: player.team,
                guesserOnly: player.guesserOnly || false,
                pendingMidGameChoice: player.pendingMidGameChoice || false, // nobody waits for them
            };
        }
    }

    // During guessing/reveal/scores: include hot seat info
    if (room.hotSeat && (room.phase === 'guessing' || room.phase === 'reveal' || room.phase === 'scores')) {
        const isCoop = room.mode === 'coop';
        // In a team game, everyone sees their own team's player until the reveal
        const hotSeatPlayer = (room.teamGame && room.phase === 'guessing' && guessTarget(room, room.players[socketId]))
            || room.players[room.hotSeat.playerId];

        if (room.hotSeat.isBonus) {
            const { assignment, cards, ranking } = room.bonus;
            filtered.hotSeat = {
                ...room.hotSeat,
                assignment,
                cards,
                // Only the spots revealed so far
                revealedRanking: Object.fromEntries(room.hotSeat.revealedPositions.map((pos) => [pos, ranking[pos]])),
                myGuess: room.players[socketId]?.currentGuess || null,
            };
        } else if (isCoop) {
            const isSecondReveal = room.hotSeat.coopPhase === 'reveal_second';
            // During guessing: each player guesses the OTHER player's ranking
            // During reveal: show whose ranking is being revealed
            const revealPlayerId = isSecondReveal ? room.hotSeat.coopSecondId : room.hotSeat.playerId;
            const revealPlayer = room.players[revealPlayerId];
            const guesserId = isSecondReveal ? room.hotSeat.playerId : room.hotSeat.coopSecondId;

            if (room.phase === 'guessing') {
                // Each player sees the OTHER player's cards (shuffled) and assignment
                const otherId = socketId === room.hotSeat.playerId
                    ? room.hotSeat.coopSecondId
                    : room.hotSeat.playerId;
                const otherPlayer = room.players[otherId];
                // Use the pre-shuffled cards for this player's target
                const otherShuffledCards = otherId === room.hotSeat.playerId
                    ? room.hotSeat.shuffledCards
                    : room.hotSeat.coopSecondShuffledCards;

                filtered.hotSeat = {
                    playerId: room.hotSeat.playerId,
                    coopSecondId: room.hotSeat.coopSecondId,
                    coopPhase: room.hotSeat.coopPhase,
                    revealIndex: room.hotSeat.revealIndex,
                    revealedPositions: [],
                    roundScores: room.hotSeat.roundScores,
                    perfectGuessers: [],
                    readyPlayers: room.hotSeat.readyPlayers || [],
                    // Show the OTHER player's assignment and cards for guessing
                    assignment: otherPlayer.assignment,
                    cards: room.hotSeat.playerShuffles?.[socketId] || otherShuffledCards,
                    targetPlayerId: otherId,
                };
            } else {
                // reveal or scores phase
                filtered.hotSeat = {
                    playerId: room.hotSeat.playerId,
                    coopSecondId: room.hotSeat.coopSecondId,
                    coopPhase: room.hotSeat.coopPhase,
                    revealIndex: room.hotSeat.revealIndex,
                    revealedPositions: room.hotSeat.revealedPositions || [],
                    roundScores: room.hotSeat.roundScores,
                    perfectGuessers: room.hotSeat.perfectGuessers || [],
                    readyPlayers: room.hotSeat.readyPlayers || [],
                    assignment: revealPlayer.assignment,
                    cards: revealPlayerId === room.hotSeat.playerId
                        ? room.hotSeat.shuffledCards
                        : room.hotSeat.coopSecondShuffledCards,
                    targetPlayerId: revealPlayerId,
                };

                // Include revealed ranking
                const fullRanking = revealPlayer.ranking || [];
                const positions = room.hotSeat.revealedPositions || [];
                const revealed = {};
                for (const pos of positions) {
                    revealed[pos] = fullRanking[pos];
                }
                filtered.hotSeat.revealedRanking = revealed;

                // Include the guesser's guess
                const guesserPlayer = room.players[guesserId];
                if (guesserPlayer && guesserPlayer.currentGuess) {
                    filtered.hotSeat.myGuess = guesserPlayer.currentGuess;
                    filtered.hotSeat.guesserId = guesserId;
                }
            }
        } else if (hotSeatPlayer) {
            const baseCards = room.hotSeat.shuffledCards || room.hotSeat.teams?.[hotSeatPlayer.team]?.shuffledCards || hotSeatPlayer.cards;
            // Each guesser gets their stable per-player shuffle; non-guessing phases keep stable order
            const isGuesser = room.phase === 'guessing' && socketId !== hotSeatPlayer.id;
            filtered.hotSeat = {
                playerId: hotSeatPlayer.id,
                revealIndex: room.hotSeat.revealIndex,
                revealedPositions: room.hotSeat.revealedPositions || [],
                roundScores: room.hotSeat.roundScores,
                perfectGuessers: room.hotSeat.perfectGuessers || [],
                readyPlayers: room.hotSeat.readyPlayers || [],
                assignment: hotSeatPlayer.assignment,
                cards: isGuesser ? (room.hotSeat.playerShuffles?.[socketId] || baseCards) : baseCards,
            };

            if (room.teamGame) {
                const { isDuel, order, step, teams, winner, decidedBy, revealedPositions } = room.hotSeat;
                const { guess } = teams[hotSeatPlayer.team] || {};
                const shown = guess ? revealedPositions.map((pos) => hotSeatPlayer.ranking[pos]) : [];
                Object.assign(filtered.hotSeat, {
                    isDuel,
                    winner,
                    decidedBy,
                    team: hotSeatPlayer.team,
                    // Which teams are playing this turn, and which have started their reveal
                    playing: order,
                    revealing: room.phase === 'reveal' ? order.slice(0, step + 1) : [],
                    nextId: Object.values(room.players).find((p) => p.inSpotlight && p.team === order[step + 1])?.id || null,
                    teamPoints: teams.map((t) => t?.points || 0),
                    // Where the team put the cards revealed so far
                    teamSpots: Object.fromEntries(shown.map((id) => [id, guess.indexOf(id) + 1])),
                });
            }

            // During reveal: include revealed cards by position + player's own guess
            if (room.phase === 'reveal' || room.phase === 'scores') {
                const fullRanking = hotSeatPlayer.ranking || [];
                const positions = room.hotSeat.revealedPositions || [];
                // Build sparse revealed ranking: only include cards at revealed positions
                const revealed = {};
                for (const pos of positions) {
                    revealed[pos] = fullRanking[pos];
                }
                filtered.hotSeat.revealedRanking = revealed;

                // Include this player's guess so they can see their own accuracy
                const requestingPlayer = room.players[socketId];
                if (requestingPlayer && requestingPlayer.currentGuess && socketId !== room.hotSeat.playerId
                    && (!room.teamGame || requestingPlayer.team === hotSeatPlayer.team)) {
                    filtered.hotSeat.myGuess = requestingPlayer.currentGuess;
                }

                // Send all guesses to the hot seat player so they can see guesser positions
                if (socketId === room.hotSeat.playerId && !room.teamGame) {
                    const allGuesses = {};
                    for (const [id, player] of Object.entries(room.players)) {
                        if (id !== room.hotSeat.playerId && player.currentGuess) {
                            allGuesses[id] = player.currentGuess;
                        }
                    }
                    filtered.hotSeat.allGuesses = allGuesses;
                }
            }
        }
    }

    return filtered;
}

export function emitRoomUpdate(io, room) {
    recordIfOver(room);
    for (const socketId of Object.keys(room.players)) {
        const socket = io.sockets.sockets.get(socketId);
        if (socket) {
            const filtered = filterRoomForPlayer(room, socketId);
            socket.emit('room_updated', { room: filtered });
        }
    }
}
