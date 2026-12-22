import { Router } from 'express';
import { createHash, timingSafeEqual } from 'crypto';
import { getDailyStats, isPersistent, timezone } from './stats.js';

const ALLOWED_RANGES = [7, 30, 90];
const digest = (value) => createHash('sha256').update(value).digest();

function requireAdmin(req, res, next) {
    const password = process.env.ADMIN_PASSWORD;
    if (!password) {
        return res.status(503).json({ error: 'Admin page is disabled. Set ADMIN_PASSWORD on the server.' });
    }
    const given = (req.get('authorization') || '').replace(/^Bearer /, '');
    if (!timingSafeEqual(digest(given), digest(password))) {
        return res.status(401).json({ error: 'Wrong password' });
    }
    next();
}

const router = Router();

router.get('/stats', requireAdmin, async (req, res) => {
    const requested = Number(req.query.days);
    const numDays = ALLOWED_RANGES.includes(requested) ? requested : 30;
    res.set('Cache-Control', 'no-store');
    try {
        res.json({ days: await getDailyStats(numDays), timezone, persistent: isPersistent });
    } catch (err) {
        console.error('Failed to load stats:', err.message);
        res.status(502).json({ error: 'Could not reach the stats database' });
    }
});

export default router;
