import { playerColor } from './playerColors.js';

// Two of the muted player colors
export const TEAMS = [
    { name: 'Blue Team', color: '#56699B' },
    { name: 'Red Team', color: '#A04F4B' },
];

// A player's own color, or their team's in a team game
export function nameColor(room, id) {
    if (room?.usesTeams) return TEAMS[room.players[id]?.team ?? 0].color;
    return playerColor(Math.max(0, (room?.playerOrder || []).indexOf(id)));
}

// 0 or 1, or null if the teams are level
export function winningTeam({ winner, scores }) {
    return winner ?? (scores[0] === scores[1] ? null : scores[0] > scores[1] ? 0 : 1);
}
