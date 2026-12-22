import { useState, useEffect, useCallback, useRef } from 'react';
import PageLayout from '../ui/PageLayout.jsx';
import Card from '../ui/Card.jsx';
import Button from '../ui/Button.jsx';
import DailyPlayersChart, { formatDay } from './DailyPlayersChart.jsx';

const PASSWORD_KEY = 'sorted_adminPassword';
const RANGES = [7, 30, 90];

function Stat({ label, value }) {
    return (
        <div className="bg-surface rounded-xl p-4">
            <div className="text-sm text-charcoal/70">{label}</div>
            <div className="text-3xl font-semibold">{value.toLocaleString()}</div>
        </div>
    );
}

export default function AdminPage() {
    const [password, setPassword] = useState(() => sessionStorage.getItem(PASSWORD_KEY) || '');
    const [range, setRange] = useState(30);
    const [stats, setStats] = useState(null);
    const [error, setError] = useState(null);
    const [loading, setLoading] = useState(false);
    const latestRequest = useRef(0);

    const load = useCallback(async (pw, days) => {
        const requestId = ++latestRequest.current;
        const isStale = () => requestId !== latestRequest.current;
        setLoading(true);
        setError(null);
        try {
            const res = await fetch(`/api/admin/stats?days=${days}`, {
                headers: { Authorization: `Bearer ${pw}` },
            });
            const body = await res.json();
            if (isStale()) return;
            if (!res.ok) {
                if (res.status === 401) {
                    sessionStorage.removeItem(PASSWORD_KEY);
                    setStats(null);
                }
                setError(body.error);
                return;
            }
            sessionStorage.setItem(PASSWORD_KEY, pw);
            setStats(body);
            setRange(days);
        } catch {
            if (!isStale()) setError('Could not reach the server');
        } finally {
            if (!isStale()) setLoading(false);
        }
    }, []);

    // Stay logged in across refreshes within the same tab
    useEffect(() => {
        const saved = sessionStorage.getItem(PASSWORD_KEY);
        if (saved) load(saved, 30);
    }, [load]);

    const logOut = () => {
        latestRequest.current++;
        sessionStorage.removeItem(PASSWORD_KEY);
        setPassword('');
        setStats(null);
        setError(null);
        setLoading(false);
    };

    if (!stats) {
        return (
            <PageLayout>
                <Card className="w-full max-w-md">
                    <h1 className="font-display text-3xl font-bold mb-4">Sorted! admin</h1>
                    <form onSubmit={(e) => { e.preventDefault(); load(password, range); }} className="space-y-4">
                        <input
                            type="password"
                            aria-label="Password"
                            placeholder="Password"
                            autoComplete="current-password"
                            value={password}
                            onChange={(e) => setPassword(e.target.value)}
                            className="w-full px-4 py-3 rounded-xl bg-surface placeholder-charcoal/50 outline-none focus:ring-2 focus:ring-amber text-lg"
                            autoFocus
                        />
                        {error && <p role="alert">{error}</p>}
                        <Button type="submit" disabled={!password} loading={loading}>Log in</Button>
                    </form>
                </Card>
            </PageLayout>
        );
    }

    const { days, timezone, persistent } = stats;
    const today = days[days.length - 1];
    // Start at the first day with players so days before tracking existed don't drag it down
    const tracked = days.slice(Math.max(0, days.findIndex((d) => d.players > 0)));
    const average = tracked.reduce((sum, d) => sum + d.players, 0) / tracked.length;
    const games = days.reduce((sum, d) => sum + d.games, 0);

    return (
        <div className="min-h-screen bg-cream p-4 sm:p-8">
            <main className="max-w-3xl mx-auto space-y-6">
                <div className="flex items-center justify-between">
                    <h1 className="font-display text-3xl font-bold">Sorted! admin</h1>
                    <button type="button" onClick={logOut} className="text-charcoal/70 hover:text-charcoal cursor-pointer">
                        Log out
                    </button>
                </div>

                {!persistent && (
                    <p role="alert" className="border-2 border-amber rounded-xl p-4 bg-card">
                        No database is connected, so these counts reset whenever the server restarts.
                        Set CLOUDFLARE_ACCOUNT_ID, CLOUDFLARE_D1_DATABASE_ID and CLOUDFLARE_API_TOKEN to keep them.
                    </p>
                )}
                {error && <p role="alert" className="border-2 border-amber rounded-xl p-4 bg-card">{error}</p>}

                <div className="flex gap-2">
                    {RANGES.map((n) => (
                        <button
                            key={n}
                            type="button"
                            aria-pressed={n === range}
                            onClick={() => load(password, n)}
                            className={`px-4 py-2 rounded-xl font-medium cursor-pointer ${n === range ? 'bg-charcoal text-white' : 'bg-surface hover:bg-charcoal/10'}`}
                        >
                            {n} days
                        </button>
                    ))}
                </div>

                <div className={`space-y-6 transition-opacity ${loading ? 'opacity-50' : ''}`}>
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                        <Stat label="Players today" value={today.players} />
                        <Stat label={`Average per day, last ${tracked.length} days`} value={Math.round(average * 10) / 10} />
                        <Stat label={`Games started, last ${days.length} days`} value={games} />
                    </div>

                    <Card>
                        <h2 className="text-lg font-semibold">Daily players</h2>
                        <p className="text-sm text-charcoal/70 mb-4">
                            Unique browsers that played a game each day ({timezone})
                        </p>
                        <DailyPlayersChart days={days} />
                    </Card>

                    <Card>
                        <table className="w-full text-left tabular-nums">
                            <thead className="text-sm text-charcoal/70">
                                <tr>
                                    <th className="pb-2 font-medium">Date</th>
                                    <th className="pb-2 font-medium text-right">Players</th>
                                    <th className="pb-2 font-medium text-right">Games</th>
                                </tr>
                            </thead>
                            <tbody>
                                {[...days].reverse().map((d) => (
                                    <tr key={d.date} className="border-t border-surface">
                                        <td className="py-2">{formatDay(d.date)}</td>
                                        <td className="py-2 text-right">{d.players.toLocaleString()}</td>
                                        <td className="py-2 text-right">{d.games.toLocaleString()}</td>
                                    </tr>
                                ))}
                            </tbody>
                        </table>
                    </Card>
                </div>
            </main>
        </div>
    );
}
