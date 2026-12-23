import { useState, useEffect, useCallback } from 'react';
import useGameState from '../../hooks/useGameState.js';
import PageLayout from '../ui/PageLayout.jsx';
import Card from '../ui/Card.jsx';
import TimerSlider from '../ui/TimerSlider.jsx';
import Button from '../ui/Button.jsx';
import ConfirmButton from '../ui/ConfirmButton.jsx';
import CountPicker from '../ui/CountPicker.jsx';
import { TEAMS } from '../../utils/teams.js';

const TIMER_OPTIONS = [
    { val: 30, label: '30s' },
    { val: 45, label: '45s' },
    { val: 60, label: '60s' },
    { val: 90, label: '90s' },
    { val: 120, label: '120s' },
    { val: 0, label: '∞' },
];

const ROUND_OPTIONS = [1, 2, 3].map((n) => ({ val: n, label: n }));

// Spotlight turns per team
const LENGTH_OPTIONS = [
    { val: 3, label: 'Short' },
    { val: 5, label: 'Medium' },
    { val: 7, label: 'Long' },
];

const MOOD_OPTIONS = [
    { val: 'new_friends', label: 'New Friends', hint: 'More casual, more lighthearted' },
    { val: 'mix', label: 'Mix', hint: 'A bit of everything' },
    { val: 'close_friends', label: 'Close Friends', hint: 'More insightful, more fun' },
];

function estimateMinutes(playerCount, rounds, timerSeconds, mood) {
    const timerDuration = timerSeconds || 60; // assume ~60s pace if no timer
    const revealDiscussion = 135; // ~2 min reveal + 15s scores
    const bonusRound = playerCount >= 5 && mood !== 'new_friends' ? timerDuration + revealDiscussion : 0;
    const perRound = timerDuration + playerCount * (timerDuration + revealDiscussion) + bonusRound;
    return Math.round((perRound * rounds) / 60);
}

// Everyone ranks once, then each turn is one guess and two reveals
function estimateTeamMinutes(turns, timerSeconds) {
    const timerDuration = timerSeconds || 60;
    return Math.round((timerDuration + turns * (timerDuration + 2 * 135)) / 60);
}

// A name in the lobby. Team columns have no room for a "Host" tag, so the host's name is orange there.
// The host can remove people, and with onMove, tap a name to switch its team.
function PlayerTag({ player, isSmall, onMove }) {
    const { room, isHost, kickPlayer } = useGameState();
    const canRemove = isHost && player.id !== room.hostId;
    const isRoomHost = player.id === room.hostId;
    const isOrange = isRoomHost && room.usesTeams;
    const Name = onMove ? 'button' : 'span';
    return (
        <li
            className={`flex items-center gap-1.5 max-w-full rounded-xl ${isOrange ? 'bg-brand' : 'bg-surface'} ${isSmall ? 'h-8 text-sm' : 'h-9'} ${canRemove ? '' : isOrange ? 'pr-2.5' : 'pr-3'} ${!player.connected ? 'opacity-40' : ''}`}
        >
            <Name
                onClick={onMove}
                aria-label={onMove ? `Move ${player.name} to the other team` : undefined}
                className={`h-full flex items-center min-w-0 text-charcoal font-medium ${isSmall ? 'pl-2.5' : 'pl-3'} ${onMove ? 'cursor-pointer active:scale-95 transition-transform' : ''}`}
            >
                <span className={`truncate ${isSmall ? 'max-w-28' : ''}`}>{player.name}</span>
            </Name>
            {!player.connected && <span className="text-xs text-charcoal/65 font-medium">offline</span>}
            {isRoomHost && (
                <span className={isOrange ? 'sr-only' : 'text-xs bg-brand text-charcoal px-2 py-0.5 rounded-lg font-medium'}>Host</span>
            )}
            {canRemove && (
                <ConfirmButton
                    onConfirm={() => kickPlayer(player.id)}
                    question="Remove?"
                    className={`h-full flex-shrink-0 ${isSmall ? 'pl-2 pr-3' : 'pl-2.5 pr-3.5'} text-charcoal/65 hover:text-red-500 transition cursor-pointer text-xs font-medium`}
                    aria-label={`Remove ${player.name}`}
                >
                    &#x2715;
                </ConfirmButton>
            )}
        </li>
    );
}

export default function LobbyScreen() {
    const { room, isHost, players, playerCount, startGame, updateSettings, leaveRoom, setTeam, shuffleTeams } = useGameState();
    const pending = room?.pendingSettings || { totalRounds: 1, timerSeconds: 60, mood: 'mix', teams: false, turnsPerTeam: 5 };
    const [totalRounds, setTotalRounds] = useState(pending.totalRounds);
    const [teams, setTeams] = useState(pending.teams);
    const [turnsPerTeam, setTurnsPerTeam] = useState(pending.turnsPerTeam);
    const [timerSeconds, setTimerSeconds] = useState(pending.timerSeconds);
    const [mood, setMood] = useState(pending.mood || 'mix');
    const [rulesOpen, setRulesOpen] = useState(false);
    const [copyState, setCopyState] = useState('idle'); // 'idle' | 'copied' | 'failed'

    useEffect(() => {
        if (copyState !== 'copied') return;
        const id = setTimeout(() => setCopyState('idle'), 2000);
        return () => clearTimeout(id);
    }, [copyState]);

    // Everyone else follows the host's settings, so they carry over if one of them becomes host
    useEffect(() => {
        if (isHost) return;
        setTotalRounds(pending.totalRounds);
        setTeams(pending.teams);
        setTurnsPerTeam(pending.turnsPerTeam);
        setTimerSeconds(pending.timerSeconds);
        setMood(pending.mood);
    }, [isHost, pending.totalRounds, pending.teams, pending.turnsPerTeam, pending.timerSeconds, pending.mood]);

    // Host: broadcast settings changes to server
    useEffect(() => {
        if (isHost) {
            updateSettings({ totalRounds, timerSeconds, mood, teams, turnsPerTeam });
        }
    }, [isHost, totalRounds, timerSeconds, mood, teams, turnsPerTeam, updateSettings]);

    // The host sees their own taps right away
    const active = isHost ? { totalRounds, timerSeconds, mood, teams, turnsPerTeam } : pending;
    const activeMood = active.mood;

    const isCrowded = playerCount >= 7; // smaller name tags, so Start Game stays on screen

    if (!room) return null;

    const usesTeams = room.usesTeams;
    const teamSizes = TEAMS.map((_, i) => players.filter((p) => p.team === i).length);
    const smallestTeam = Math.min(...teamSizes);
    const turns = Math.max(active.turnsPerTeam, ...teamSizes); // long enough for everyone to have one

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
                    <button
                        onClick={copyInvite}
                        aria-label={`Room code ${room.code}. Copy invite link`}
                        className={`font-display text-3xl tracking-widest text-charcoal px-4 py-1 rounded-xl font-normal cursor-pointer transition active:scale-95
                            ${copyState === 'copied' ? 'bg-brand' : 'bg-surface'}`}
                    >
                        {room.code}
                    </button>
                </div>
                <div className="mb-6 short:mb-3">
                    <button
                        onClick={copyInvite}
                        aria-live="polite"
                        className="text-xs text-brand-dark hover:text-brand-dark/80 transition cursor-pointer font-medium px-2 py-2.5 -mx-2 -my-2.5"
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
                        className="w-full flex items-center justify-between py-2.5 -my-2.5 text-charcoal/65 text-sm uppercase tracking-wide font-medium cursor-pointer hover:text-charcoal/70 transition"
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
                            {usesTeams ? (
                                <p className="mt-3">
                                    Each turn, one player per team is in the Spotlight and their teammates guess their ranking. Everyone guesses on their own phone, and the team&apos;s guesses are averaged into one.{' '}
                                    <span className="font-semibold text-brand-dark">+2</span> for a card in the right spot,{' '}
                                    <span className="font-semibold text-brand-dark">+1</span> if it&apos;s one spot off. Everyone gets at least one turn, and the highest score wins.
                                </p>
                            ) : (
                                <>
                                    <p className="mt-3">
                                        <span className="font-semibold text-brand-dark">+2</span> for a card in the right spot,{' '}
                                        <span className="font-semibold text-brand-dark">+1</span> if you&apos;re one spot off. When it&apos;s your ranking, you get{' '}
                                        <span className="font-semibold text-brand-dark">+1</span> every time someone puts a card in the right spot. Highest score wins.
                                    </p>
                                    <p className="mt-3">With 5 or more players, Mix and Close Friends add a bonus round where everyone ranks the same five friends.</p>
                                    <p className="mt-3">With 2 players, you share one score that shows how well you know each other.</p>
                                </>
                            )}
                            <p className="mt-3">Teams are optional with 4 to 10 players, and always on with 11 or more.</p>
                        </div>
                    )}
                </div>

                <div className="mb-6 short:mb-3">
                    <div className="flex items-center justify-between gap-2 mb-2">
                        <h3 className="text-charcoal/65 text-sm uppercase tracking-wide font-medium">
                            Players ({playerCount}/{room.maxPlayers})
                        </h3>
                        {playerCount >= 4 && playerCount < 11 && (
                            <div className="flex bg-surface rounded-xl">
                                {[[false, 'Solo'], [true, 'Teams']].map(([val, label]) => (
                                    <button
                                        key={label}
                                        onClick={() => setTeams(val)}
                                        disabled={!isHost}
                                        aria-pressed={active.teams === val}
                                        className={`px-4 py-1.5 rounded-xl text-sm font-semibold transition ${isHost ? 'cursor-pointer' : 'cursor-default'}
                                            ${active.teams === val ? 'bg-brand text-charcoal' : 'text-charcoal/65'}`}
                                    >
                                        {label}
                                    </button>
                                ))}
                            </div>
                        )}
                        {playerCount >= 11 && <span className="text-charcoal/65 text-xs font-medium">Always teams with 11+</span>}
                    </div>
                    {usesTeams ? (
                        <>
                            <div className="grid grid-cols-2 gap-2">
                                {TEAMS.map((team, i) => (
                                    <div key={team.name} className="min-w-0">
                                        <p className="font-display text-white text-center rounded-lg py-0.5 mb-1.5" style={{ backgroundColor: team.color }}>{team.name}</p>
                                        <ul className="flex flex-wrap gap-1.5">
                                            {players.filter((p) => p.team === i).map((p) => (
                                                <PlayerTag key={p.id} player={p} isSmall onMove={isHost ? () => setTeam(p.id, 1 - i) : undefined} />
                                            ))}
                                        </ul>
                                    </div>
                                ))}
                            </div>
                            {isHost && (
                                <p className="text-charcoal/65 text-xs text-center mt-2 font-medium">
                                    Tap a name to switch teams, or{' '}
                                    <button onClick={shuffleTeams} className="text-brand-dark underline cursor-pointer py-1">shuffle</button>
                                </p>
                            )}
                        </>
                    ) : (
                        <ul className={`flex flex-wrap ${isCrowded ? 'gap-1.5' : 'gap-2'}`}>
                            {players.map((p) => <PlayerTag key={p.id} player={p} isSmall={isCrowded} />)}
                        </ul>
                    )}
                </div>

                {/* Settings — interactive for host, read-only for others */}
                <div className="space-y-4 short:space-y-2.5">
                    {/* Rounds */}
                    <div>
                        <label className="text-charcoal/65 text-sm block mb-1 font-medium">{usesTeams ? 'Length' : 'Rounds'}</label>
                        {usesTeams ? (
                            <CountPicker key="turns" label="number of turns per team" options={LENGTH_OPTIONS.map((o) => ({ ...o, isOff: o.val < Math.max(...teamSizes) }))} value={turns} onChange={isHost ? setTurnsPerTeam : undefined} />
                        ) : (
                            <CountPicker key="rounds" label="number of rounds" options={ROUND_OPTIONS} value={active.totalRounds} onChange={isHost ? setTotalRounds : undefined} />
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
                        <TimerSlider
                            options={TIMER_OPTIONS}
                            value={active.timerSeconds}
                            onChange={isHost ? setTimerSeconds : undefined}
                        />
                    </div>

                    {/* Time estimate */}
                    {playerCount >= 2 && (
                        <p className="text-charcoal/65 text-xs text-center font-medium">
                            {usesTeams ? (
                                `~${estimateTeamMinutes(turns, active.timerSeconds)} min · ${turns} Spotlight turns per team`
                            ) : (
                                <>
                                    ~{estimateMinutes(playerCount, active.totalRounds, active.timerSeconds, activeMood)} min
                                    {active.totalRounds > 1 ? ` · ~${estimateMinutes(playerCount, 1, active.timerSeconds, activeMood)} min/round` : ''}
                                </>
                            )}
                        </p>
                    )}

                    {isHost ? (
                        <Button
                            onClick={() => startGame(totalRounds, timerSeconds)}
                            disabled={playerCount < 2 || (usesTeams && smallestTeam < 2)}
                        >
                            {playerCount < 2
                                ? 'Need 1 more player'
                                : usesTeams && smallestTeam < 2 ? 'Each team needs 2 players' : 'Start Game'}
                        </Button>
                    ) : (
                        <p className="text-charcoal/65 text-center font-medium py-2">
                            Waiting for host to start the game...
                        </p>
                    )}
                </div>

                <button
                    onClick={leaveRoom}
                    className="w-full mt-4 py-2 short:mt-1 short:py-2 short:-mb-1 text-charcoal/65 hover:text-charcoal transition text-sm cursor-pointer"
                >
                    Leave Room
                </button>
            </Card>
        </PageLayout>
    );
}
