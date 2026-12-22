import { StrictMode, lazy, Suspense } from 'react';
import { createRoot } from 'react-dom/client';
import './index.css';
import App from './App.jsx';
import { GameProvider } from './context/GameContext.jsx';

const AdminPage = lazy(() => import('./components/admin/AdminPage.jsx'));
const isAdmin = window.location.pathname.replace(/\/+$/, '') === '/admin';

// Keep Render free-tier alive while tab is open
setInterval(() => { fetch('/health').catch(() => { }); }, 5 * 60 * 1000);

createRoot(document.getElementById('root')).render(
    <StrictMode>
        {isAdmin ? (
            <Suspense fallback={null}>
                <AdminPage />
            </Suspense>
        ) : (
            <GameProvider>
                <App />
            </GameProvider>
        )}
    </StrictMode>,
);
