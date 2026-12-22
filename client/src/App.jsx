import { useEffect } from 'react';
import useGameState from './hooks/useGameState.js';
import LandingScreen from './components/screens/LandingScreen.jsx';
import LobbyScreen from './components/screens/LobbyScreen.jsx';
import RankingScreen from './components/screens/RankingScreen.jsx';
import GuessingScreen from './components/screens/GuessingScreen.jsx';
import HotSeatWaitingScreen from './components/screens/HotSeatWaitingScreen.jsx';
import RevealScreen from './components/screens/RevealScreen.jsx';
import TeamRevealScreen from './components/screens/TeamRevealScreen.jsx';
import ScoresScreen from './components/screens/ScoresScreen.jsx';
import SuddenDeathScreen from './components/screens/SuddenDeathScreen.jsx';
import EndScreen from './components/screens/EndScreen.jsx';
import MidGameJoinScreen from './components/screens/MidGameJoinScreen.jsx';
import HostSidebar from './components/ui/HostSidebar.jsx';

export default function App() {
    const { room, currentPhase, isHotSeat, myPlayer, error, clearError } = useGameState();

    // Start every new screen at the top. A team turn has two reveals in a row.
    const revealingTeam = currentPhase === 'reveal' ? room.hotSeat?.team : null;
    useEffect(() => { window.scrollTo(0, 0); }, [currentPhase, revealingTeam]);

    const screen = (() => {
        if (!room) return <LandingScreen />;
        if (myPlayer?.pendingMidGameChoice) return <MidGameJoinScreen />;
        switch (currentPhase) {
            case 'lobby':
                return <LobbyScreen />;
            case 'ranking':
                return <RankingScreen />;
            case 'guessing':
                if (room.teamGame && isHotSeat && !myPlayer.hasRanked) return <RankingScreen key="new cards" />; // while their team guesses
                return (isHotSeat && room.mode !== 'coop') ? <HotSeatWaitingScreen /> : <GuessingScreen key={room.hotSeat?.playerId} />;
            case 'reveal':
                return room.teamGame ? <TeamRevealScreen key={room.hotSeat?.playerId} /> : <RevealScreen />;
            case 'scores':
                return <ScoresScreen />;
            case 'sudden_death':
                return <SuddenDeathScreen key={room.suddenDeath?.stage} />;
            case 'game_end':
                return <EndScreen />;
            default:
                return <LandingScreen />;
        }
    })();

    return (
        <>
            {screen}
            <HostSidebar />
            {error && (
                <div
                    onClick={clearError}
                    className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-card border-2 border-brand text-charcoal px-6 py-3 rounded-xl shadow-card cursor-pointer animate-slide-up z-50 font-medium"
                >
                    {error}
                </div>
            )}
        </>
    );
}
