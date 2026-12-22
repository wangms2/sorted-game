// Points for one card: 2 for the right spot, 1 for one spot off
export function scoreGuesserPosition(actualRanking, guesserGuess, positionIndex) {
    const guessedIndex = guesserGuess.indexOf(actualRanking[positionIndex]);
    const diff = Math.abs(positionIndex - guessedIndex);
    if (diff === 0) return 2;
    if (diff === 1) return 1;
    return 0;
}

// How one ranking did against the answer. Pass spots to count only some of them.
export function tally(actualRanking, guess, spots = actualRanking.map((_, i) => i)) {
    const points = spots.map((i) => scoreGuesserPosition(actualRanking, guess, i));
    const count = (n) => points.filter((p) => p === n).length;
    return { points: count(2) * 2 + count(1), exact: count(2), offByOne: count(1), missed: count(0) };
}
