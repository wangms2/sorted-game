// Name tag colors, by player order. All readable with white text, and none are
// green, so a guess badge is never mistaken for the jade rank badge.
const PLAYER_COLORS = [
    '#C2570C', '#4F46E5', '#DB2777', '#0369A1', '#7C3AED',
    '#DC2626', '#A16207', '#475569', '#A21CAF', '#7C4A2D',
];

export function playerColor(index) {
    return PLAYER_COLORS[index % PLAYER_COLORS.length];
}
