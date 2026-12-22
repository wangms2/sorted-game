import { useState, useEffect, useCallback } from 'react';
import useGameState from '../../hooks/useGameState.js';
import PageLayout from '../ui/PageLayout.jsx';
import Card from '../ui/Card.jsx';
import Button from '../ui/Button.jsx';

const TIMER_OPTIONS = [
    { val: 30, label: '30s' },
    { val: 45, label: '45s' },
    { val: 60, label: '60s' },
    { val: 90, label: '90s' },
    { val: 120, label: '120s' },
    { val: 0, label: '∞' },
];

const MOOD_OPTIONS = [
    { val: 'new_friends', label: 'New Friends', hint: 'More casual, more lighthearted' },
    { val: 'mix', label: 'Mix', hint: 'A bit of everything' },
    { val: 'close_friends', label: 'Close Friends', hint: 'More insightful, more fun' },
];

function estimateMinutes(playerCount, rounds, timerSeconds, mood) {
    const timerDuration = timerSeconds || 60; // assume ~60s pace if no timer
    const revealDiscussion = 135; // ~2 min reveal + 15s scores
    const bonusRound = playerCount >= 6 && mood !== 'new_friends' ? timerDuration + revealDiscussion : 0;
    const perRound = timerDuration + playerCount * (timerDuration + revealDiscussion) + bonusRound;
    return Math.round((perRound * rounds) / 60);
}

export default function LobbyScreen() {
    const { room, isHost, players, playerCount, startGame, updateSettings, leaveRoom, kickPlayer } = useGameState();
    const pending = room?.pendingSettings || { totalRounds: 1, timerSeconds: 60, mood: 'mix' };
    const [totalRounds, setTotalRounds] = useState(pending.totalRounds);
    const [customRounds, setCustomRounds] = useState(null); // text being typed into the # button, null when not typing
    const [timerSeconds, setTimerSeconds] = useState(pending.timerSeconds);
    const [mood, setMood] = useState(pending.mood || 'mix');
    const [rulesOpen, setRulesOpen] = useState(false);
    const [copyState, setCopyState] = useState('idle'); // 'idle' | 'copied' | 'failed'

    useEffect(() => {
        if (copyState !== 'copied') return;
        const id = setTimeout(() => setCopyState('idle'), 2000);
        return () => clearTimeout(id);
    }, [copyState]);

    // Host: broadcast settings changes to server
    useEffect(() => {
        if (isHost) {
            updateSettings(totalRounds, timerSeconds, mood);
        }
    }, [isHost, totalRounds, timerSeconds, mood, updateSettings]);

    const timerIndex = TIMER_OPTIONS.findIndex((o) => o.val === timerSeconds);

    const activeMood = isHost ? mood : (pending.mood || 'mix');

    if (!room) return null;

    const shareURL = `${window.location.origin}${window.location.pathname}?room=${room.code}`;

    const copyInvite = async () => {
        try {
            await navigator.clipboard.writeText(shareURL);
            setCopyState('copied');
        } catch {
            setCopyState('failed');
        }
    };

    return (
        <PageLayout>
            <Card className="w-full max-w-md animate-fade-in">
                <div className="flex items-center gap-3 mb-2 short:mb-1">
                    <span className="text-charcoal/65">Room Code:</span>
                    <span className="font-display text-3xl tracking-widest text-charcoal bg-surface px-4 py-1 rounded-xl select-all font-normal">
                        {room.code}
                    </span>
                </div>
                <div className="mb-6 short:mb-3">
                    <button
                        onClick={copyInvite}
                        aria-live="polite"
                        className="text-xs text-brand-dark hover:text-brand-dark/80 transition cursor-pointer font-medium"
                    >
                        {copyState === 'copied' ? '✓ Link copied!' : 'Copy invite link'}
                    </button>
                    {copyState === 'failed' && (
                        <p role="alert" className="text-xs text-charcoal/65 mt-1">
                            Couldn&apos;t copy. Share this link instead:{' '}
                            <span className="select-all break-all text-charcoal font-medium">{shareURL}</span>
                        </p>
                    )}
                </div>

                {/* Collapsible How to Play */}
                <div className="mb-6 short:mb-3">
                    <button
                        onClick={() => setRulesOpen(!rulesOpen)}
                        className="w-full flex items-center justify-between text-charcoal/65 text-sm uppercase tracking-wide font-medium cursor-pointer hover:text-charcoal/70 transition"
                    >
                        <span>How to Play</span>
                        <span className={`transition-transform ${rulesOpen ? 'rotate-180' : ''}`}>&#x25BC;</span>
                    </button>
                    {rulesOpen && (
                        <div className="mt-2 bg-surface rounded-xl p-4 text-charcoal/75 text-sm">
                            <ol className="space-y-1.5 list-decimal pl-5">
                                <li>Everyone gets a question and 5 cards. Secretly rank yours from most to least.</li>
                                <li>Guess how each other ranked their cards.</li>
                                <li>Take turns revealing your ranking and explaining your picks.</li>
                            </ol>
                            <p className="mt-3">
                                <span className="font-semibold text-brand-dark">+2</span> for a card in the right spot,{' '}
                                <span className="font-semibold text-brand-dark">+1</span> if you&apos;re one spot off. When it&apos;s your ranking, you get{' '}
                                <span className="font-semibold text-brand-dark">+1</span> every time someone puts a card in the right spot. Highest score wins.
                            </p>
                            <p className="mt-3">With 6 or more players, Mix and Close Friends add a bonus round where everyone ranks the same five friends.</p>
                            <p className="mt-3">With 2 players, you share one score that shows how well you know each other.</p>
                        </div>
                    )}
                </div>

                <div className="mb-6 short:mb-3">
                    <h3 className="text-charcoal/65 text-sm mb-2 uppercase tracking-wide font-medium">
                        Players ({playerCount}/10)
                    </h3>
                    <ul className="flex flex-wrap gap-2">
                        {players.map((p) => (
                            <li
                                key={p.id}
                                className={`flex items-center gap-1.5 max-w-full bg-surface rounded-xl pl-3 h-9 ${isHost && p.id !== room.hostId ? '' : 'pr-3'} ${!p.connected ? 'opacity-40' : ''}`}
                            >
                                <span className="text-charcoal font-medium truncate">{p.name}</span>
                                {!p.connected && (
                                    <span className="text-xs text-charcoal/65 font-medium">offline</span>
                                )}
                                {p.id === room.hostId && (
                                    <span className="text-xs bg-brand text-charcoal px-2 py-0.5 rounded-lg font-medium">
                                        Host
                                    </span>
                                )}
                                {isHost && p.id !== room.hostId && (
                                    <button
                                        onClick={() => kickPlayer(p.id)}
                                        className="h-full pl-1.5 pr-3 text-charcoal/65 hover:text-red-500 transition cursor-pointer text-xs font-medium"
                                        aria-label={`Remove ${p.name}`}
                                        title="Kick player"
                                    >
                                        &#x2715;
                                    </button>
                                )}
                            </li>
                        ))}
                    </ul>
                </div>

                {/* Settings — interactive for host, read-only for others */}
                <div className="space-y-4 short:space-y-2.5">
                    {/* Rounds */}
                    <div>
                        <label className="text-charcoal/65 text-sm block mb-1 font-medium">Rounds</label>
                        {isHost ? (
                            <div className="flex gap-2">
                                {[1, 2, 3].map((n) => (
                                    <button
                                        key={n}
                                        onClick={() => setTotalRounds(n)}
                                        className={`flex-1 min-w-0 py-2 rounded-xl font-semibold transition cursor-pointer ${customRounds === null && totalRounds === n
                                            ? 'bg-brand text-charcoal'
                                            : 'bg-surface text-charcoal hover:bg-surface/70'
                                            }`}
                                    >
                                        {n}
                                    </button>
                                ))}
                                {customRounds === null ? (
                                    <button
                                        onClick={() => setCustomRounds('')}
                                        aria-label="Choose another number of rounds"
                                        className={`flex-1 min-w-0 py-2 rounded-xl font-semibold transition cursor-pointer ${totalRounds > 3
                                            ? 'bg-brand text-charcoal'
                                            : 'bg-surface text-charcoal hover:bg-surface/70'
                                            }`}
                                    >
                                        {totalRounds > 3 ? totalRounds : '#'}
                                    </button>
                                ) : (
                                    <input
                                        type="text"
                                        inputMode="numeric"
                                        autoFocus
                                        aria-label="Number of rounds, 1 to 10"
                                        placeholder="1–10"
                                        value={customRounds}
                                        onChange={(e) => {
                                            const digits = e.target.value.replace(/\D/g, '');
                                            const n = Math.min(10, parseInt(digits, 10) || 0);
                                            setCustomRounds(n ? String(n) : '');
                                            if (n) setTotalRounds(n);
                                        }}
                                        onBlur={() => setCustomRounds(null)}
                                        onKeyDown={(e) => { if (e.key === 'Enter') e.target.blur(); }}
                                        className="flex-1 min-w-0 w-0 py-2 rounded-xl bg-brand text-charcoal text-center font-semibold outline-none placeholder:text-charcoal/60"
                                    />
                                )}
                            </div>
                        ) : (
                            <div className="flex gap-2">
                                {[1, 2, 3].map((n) => (
                                    <div
                                        key={n}
                                        className={`flex-1 py-2 rounded-xl font-semibold text-center ${pending.totalRounds === n
                                            ? 'bg-brand text-charcoal'
                                            : 'bg-surface text-charcoal/65'
                                            }`}
                                    >
                                        {n}
                                    </div>
                                ))}
                                {pending.totalRounds > 3 && (
                                    <div className="flex-1 py-2 rounded-xl font-semibold text-center bg-brand text-charcoal">
                                        {pending.totalRounds}
                                    </div>
                                )}
                            </div>
                        )}
                    </div>

                    {/* Mood */}
                    <div>
                        <label className="text-charcoal/65 text-sm block mb-1 font-medium">Mood</label>
                        <div className="flex gap-2">
                            {MOOD_OPTIONS.map(({ val, label }) => (
                                <button
                                    key={val}
                                    onClick={() => setMood(val)}
                                    disabled={!isHost}
                                    aria-pressed={activeMood === val}
                                    className={`flex-1 py-2 rounded-xl text-sm font-semibold transition ${isHost ? 'cursor-pointer' : 'cursor-default'} ${activeMood === val
                                        ? 'bg-brand text-charcoal'
                                        : isHost
                                            ? 'bg-surface text-charcoal hover:bg-surface/70'
                                            : 'bg-surface text-charcoal/65'
                                        }`}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>
                        <p className="text-charcoal/65 text-xs text-center mt-1 font-medium">
                            {MOOD_OPTIONS.find((o) => o.val === activeMood)?.hint}
                        </p>
                    </div>

                    {/* Timer */}
                    <div>
                        <label className="text-charcoal/65 text-sm block mb-2 font-medium">Timer</label>
                        <div className="relative px-2">
                            {/* Track */}
                            <div className="absolute top-[9px] left-2 right-2 h-1 bg-surface rounded-full" />
                            <div
                                className="absolute top-[9px] left-2 h-1 bg-brand rounded-full transition-all"
                                style={{ width: `${((isHost ? timerIndex : TIMER_OPTIONS.findIndex((o) => o.val === pending.timerSeconds)) / (TIMER_OPTIONS.length - 1)) * 100}%` }}
                            />
                            {/* Tick marks + labels */}
                            <div className="relative flex justify-between">
                                {TIMER_OPTIONS.map((opt, i) => {
                                    const activeIndex = isHost ? timerIndex : TIMER_OPTIONS.findIndex((o) => o.val === pending.timerSeconds);
                                    const activeVal = isHost ? timerSeconds : pending.timerSeconds;
                                    return (
                                        <button
                                            key={opt.val}
                                            onClick={isHost ? () => setTimerSeconds(opt.val) : undefined}
                                            className={`flex flex-col items-center ${isHost ? 'cursor-pointer group' : 'cursor-default'}`}
                                            disabled={!isHost}
                                        >
                                            <div
                                                className={`w-5 h-5 rounded-full border-2 transition ${i <= activeIndex
                                                    ? 'bg-brand border-brand'
                                                    : isHost
                                                        ? 'bg-white border-surface group-hover:border-brand/50'
                                                        : 'bg-white border-surface'
                                                    }`}
                                            />
                                            <span className={`text-xs mt-1 font-medium transition ${activeVal === opt.val
                                                ? 'text-brand-dark'
                                                : 'text-charcoal/65'
                                                }`}>
                                                {opt.label}
                                            </span>
                                        </button>
                                    );
                                })}
                            </div>
                        </div>
                    </div>

                    {/* Time estimate */}
                    {playerCount >= 2 && (
                        <p className="text-charcoal/65 text-xs text-center font-medium">
                            ~{estimateMinutes(playerCount, isHost ? totalRounds : pending.totalRounds, isHost ? timerSeconds : pending.timerSeconds, activeMood)} min
                            {(isHost ? totalRounds : pending.totalRounds) > 1 ? ` · ~${estimateMinutes(playerCount, 1, isHost ? timerSeconds : pending.timerSeconds, activeMood)} min/round` : ''}
                        </p>
                    )}

                    {isHost ? (
                        <Button
                            onClick={() => startGame(totalRounds, timerSeconds)}
                            disabled={playerCount < 2}
                        >
                            {playerCount < 2
                                ? 'Need 1 more player'
                                : 'Start Game'}
                        </Button>
                    ) : (
                        <p className="text-charcoal/65 text-center font-medium py-2">
                            Waiting for host to start the game...
                        </p>
                    )}
                </div>

                <button
                    onClick={leaveRoom}
                    className="w-full mt-4 py-2 short:mt-2 short:py-1 text-charcoal/65 hover:text-charcoal transition text-sm cursor-pointer"
                >
                    Leave Room
                </button>
            </Card>
        </PageLayout>
    );
}
