import { usesTeams } from './teams.js';

// [up to this many players, rounds]: about 20 to 50 minutes with a 60-second timer
const SOLO = [[3, 3], [6, 2], [Infinity, 1]];
const TEAMS = [[4, 3], [8, 2], [Infinity, 1]];

// How many rounds to suggest. The host can pick another number.
export function defaultRounds(room) {
    const count = Object.values(room.players).filter((p) => p.connected && !p.pendingMidGameChoice).length;
    return (usesTeams(room) ? TEAMS : SOLO).find(([upTo]) => count <= upTo)[1];
}
