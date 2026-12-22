// Drawings for the Awards Night cards: a playing card with a face acting out each award.
// All share one 120 x 64 canvas so they line up in the card headers.

const INK = '#1C1C1E';
const PAPER = '#FFFFFF';
const PEACH = '#FFDDB3';
const BLUSH = '#F0A58F';
const GLOW = '#FFE9A8';

const line = { fill: 'none', stroke: INK, strokeWidth: 2.6, strokeLinecap: 'round', strokeLinejoin: 'round' };
const glow = { ...line, stroke: GLOW, strokeWidth: 2.4 };

function Hand({ x, y, fill = PAPER }) {
    return <circle cx={x} cy={y} r="3.4" fill={fill} stroke={INK} strokeWidth="2.2" />;
}

// The upright card, centered on x = 0 with its feet at y = 60
function Body({ fill = PAPER }) {
    return (
        <>
            <path d="M-7 50 V59 H-11 M7 50 V59 H11" {...line} />
            <rect x="-16" y="9" width="32" height="42" rx="6" fill={fill} stroke={INK} strokeWidth="2.6" />
        </>
    );
}

function Cheeks({ y = 33 }) {
    return (
        <>
            <ellipse cx="-10" cy={y} rx="2.8" ry="1.9" fill={BLUSH} />
            <ellipse cx="10" cy={y} rx="2.8" ry="1.9" fill={BLUSH} />
        </>
    );
}

function MindReader() {
    return (
        <>
            {/* Thought waves */}
            <path d="M29 12 Q23 21 29 30 M20 7 Q11 21 20 35 M91 12 Q97 21 91 30 M100 7 Q109 21 100 35" {...glow} />
            <g transform="translate(60 0)">
                <Body />
                <path d="M-9 27 Q-6 30 -3 27 M3 27 Q6 30 9 27" {...line} strokeWidth="2.3" />
                <path d="M-9 21 L-4 22.5 M9 21 L4 22.5" {...line} strokeWidth="2" />
                <path d="M-3 37 Q0 39 3 37" {...line} strokeWidth="2.3" />
                <Cheeks />
                <path d="M-16 40 Q-27 37 -18 21 M16 40 Q27 37 18 21" {...line} />
                <Hand x={-16.5} y={19} />
                <Hand x={16.5} y={19} />
            </g>
        </>
    );
}

function BestPair() {
    return (
        <>
            {/* Clap */}
            <path d="M60 7 V2 M51 9 L47.5 5 M69 9 L72.5 5" {...glow} />
            <g transform="translate(31 0) rotate(-5 0 60)">
                <Body />
                <circle cx="-5" cy="26" r="2" fill={INK} />
                <circle cx="6" cy="26" r="2" fill={INK} />
                <path d="M-4 32 Q0.5 39 5 32 Z" fill={INK} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
                <Cheeks y={31} />
                <path d="M-16 34 Q-24 38 -23 46" {...line} />
                <Hand x={-23} y={46} />
            </g>
            <g transform="translate(89 0) rotate(5 0 60)">
                <Body fill={PEACH} />
                <path d="M-8 27 Q-5.5 23 -3 27 M3 27 Q5.5 23 8 27" {...line} strokeWidth="2.3" />
                <path d="M-5 32 Q-0.5 39 4 32 Z" fill={INK} stroke={INK} strokeWidth="2" strokeLinejoin="round" />
                <Cheeks y={31} />
                <path d="M16 34 Q24 38 23 46" {...line} />
                <Hand x={23} y={46} fill={PEACH} />
            </g>
            <path d="M46 33 Q53 28 56.5 18 M74 33 Q67 28 63.5 18" {...line} />
            <Hand x={57} y={16} />
            <Hand x={63} y={16} fill={PEACH} />
        </>
    );
}

function PlotTwist() {
    return (
        <>
            {/* Arrows spinning around it */}
            <path d="M33 47 Q17 34 27 15 M20.5 18 L27.5 14 L31 21 M87 13 Q103 26 93 45 M99.5 42 L92.5 46 L89 39" {...glow} />
            <g transform="translate(60 0) rotate(-7 0 60)">
                <Body />
                <path d="M-10 15.5 L-5 14 M10 15.5 L5 14" {...line} strokeWidth="2" />
                <circle cx="-6.5" cy="22" r="3.8" fill={PAPER} stroke={INK} strokeWidth="2" />
                <circle cx="6.5" cy="22" r="3.8" fill={PAPER} stroke={INK} strokeWidth="2" />
                <circle cx="-6.5" cy="22" r="1.4" fill={INK} />
                <circle cx="6.5" cy="22" r="1.4" fill={INK} />
                <ellipse cx="0" cy="36.5" rx="4.2" ry="6.2" fill={INK} />
                <ellipse cx="0" cy="40" rx="2.4" ry="1.9" fill={BLUSH} />
                <path d="M-16 43 Q-26 43 -15 34 M16 43 Q26 43 15 34" {...line} />
                <Hand x={-12.5} y={32.5} />
                <Hand x={12.5} y={32.5} />
            </g>
        </>
    );
}

const ART = {
    'Mind Reader': MindReader,
    'Best Pair': BestPair,
    'Plot Twist': PlotTwist,
};

export default function AwardArt({ label, className = '' }) {
    const Drawing = ART[label];
    if (!Drawing) return null;
    return (
        <svg viewBox="0 0 120 64" className={className} aria-hidden="true">
            <Drawing />
        </svg>
    );
}
