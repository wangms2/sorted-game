import { useState, useEffect } from 'react';
import { MAX_NAME } from '@shared/socketEvents.js';
import useGameState from '../../hooks/useGameState.js';
import PageLayout from '../ui/PageLayout.jsx';
import Card from '../ui/Card.jsx';
import Button from '../ui/Button.jsx';
import SortedTitle from '../ui/SortedTitle.jsx';

function getRoomFromURL() {
    const params = new URLSearchParams(window.location.search);
    const code = params.get('room');
    return code ? code.toUpperCase().slice(0, 4) : '';
}

export default function LandingScreen() {
    const { createRoom, joinRoom, error, clearError } = useGameState();
    const [name, setName] = useState('');
    const urlRoom = getRoomFromURL();
    const [roomCode, setRoomCode] = useState(urlRoom);
    const [mode, setMode] = useState(urlRoom.length === 4 ? 'join' : null);
    const [loading, setLoading] = useState(false);

    useEffect(() => {
        if (error) setLoading(false);
    }, [error]);

    const handleCreate = () => {
        const trimmed = name.trim();
        if (trimmed.length < 1 || trimmed.length > MAX_NAME) return;
        setLoading(true);
        createRoom(trimmed);
    };

    const handleJoin = (e) => {
        e.preventDefault();
        const trimmed = name.trim();
        const code = roomCode.trim().toUpperCase();
        if (trimmed.length < 1 || trimmed.length > MAX_NAME) return;
        if (code.length !== 4) return;
        clearError(); // so the same error twice in a row still ends the loading state
        setLoading(true);
        joinRoom(code, trimmed);
    };

    return (
        <PageLayout>
            <Card className="w-full max-w-md animate-fade-in">
                <SortedTitle />
                <p className="text-center text-charcoal/65 mb-8 font-medium">
                    How well do you know your friends?
                </p>

                {!mode && (
                    <div className="space-y-4">
                        <input
                            type="text"
                            placeholder="Your name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            maxLength={MAX_NAME}
                            className="w-full px-4 py-3 rounded-xl bg-surface text-charcoal placeholder-charcoal/50 outline-none focus:ring-2 focus:ring-brand text-lg"
                        />
                        <Button
                            onClick={handleCreate}
                            disabled={!name.trim()}
                            loading={loading}
                        >
                            {loading ? 'Creating…' : 'Create Room'}
                        </Button>
                        <Button
                            onClick={() => name.trim() && setMode('join')}
                            disabled={!name.trim()}
                            variant="secondary"
                        >
                            Join Room
                        </Button>
                    </div>
                )}

                {mode === 'join' && (
                    <form onSubmit={handleJoin} className="space-y-4">
                        <p className="text-charcoal text-lg">
                            Joining as <span className="font-semibold">{name.trim() || '…'}</span>
                        </p>
                        <input
                            type="text"
                            placeholder="Your name"
                            value={name}
                            onChange={(e) => setName(e.target.value)}
                            maxLength={MAX_NAME}
                            className="w-full px-4 py-3 rounded-xl bg-surface text-charcoal placeholder-charcoal/50 outline-none focus:ring-2 focus:ring-brand text-lg"
                        />
                        <input
                            type="text"
                            placeholder="Room code (4 letters)"
                            value={roomCode}
                            onChange={(e) => setRoomCode(e.target.value.toUpperCase().slice(0, 4))}
                            maxLength={4}
                            className="w-full px-4 py-3 rounded-xl bg-surface text-charcoal placeholder-charcoal/50 outline-none focus:ring-2 focus:ring-brand text-lg tracking-widest text-center"
                            autoFocus
                        />
                        <Button
                            type="submit"
                            disabled={roomCode.trim().length !== 4 || !name.trim()}
                            loading={loading}
                        >
                            {loading ? 'Joining…' : 'Join Room'}
                        </Button>
                        <Button
                            variant="ghost"
                            onClick={() => { setMode(null); setLoading(false); }}
                            disabled={loading}
                        >
                            Back
                        </Button>
                    </form>
                )}

                <a
                    href="https://peanutbuilds.com"
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-4 -mb-2 py-2 block text-center text-sm text-charcoal/65 hover:text-charcoal transition-colors"
                >
                    more from peanut builds
                </a>
            </Card>
        </PageLayout>
    );
}
