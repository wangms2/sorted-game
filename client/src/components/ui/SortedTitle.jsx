import { useLayoutEffect, useRef } from 'react';

const LETTERS = [...'Sorted!'];
// Where each letter starts: "tdoSre!"
const START_SLOT = [3, 2, 4, 0, 5, 1, 6];
const TILT = [-10, 8, -6, 12, -8, 10, 0];

// The title starts scrambled, then the letters hop into order
export default function SortedTitle() {
    const ref = useRef(null);

    useLayoutEffect(() => {
        if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
        const letters = [...ref.current.children];
        const show = (visible) => letters.forEach((el) => { el.style.opacity = visible ? '' : '0'; });
        const animations = [];
        let cancelled = false;

        const play = () => {
            if (cancelled) return;
            const centers = letters.map((el) => el.offsetLeft + el.offsetWidth / 2);
            letters.forEach((el, i) => {
                const dx = centers[START_SLOT[i]] - centers[i];
                const start = `translateX(${dx}px) rotate(${TILT[i]}deg)`;
                const hop = { duration: 450, delay: 700 + i * 110, easing: 'ease-in-out', fill: 'backwards' };
                animations.push(el.animate([
                    { transform: start },
                    { transform: `translate(${dx / 2}px, -0.45em) rotate(${TILT[i] / 2}deg)`, offset: 0.5 },
                    { transform: 'translateY(0) scale(1.08, 0.9)', offset: 0.85 },
                    { transform: 'none' },
                ], hop));
            });
            show(true);
        };

        // Measure once the heading font is in, but don't wait long for it
        show(false);
        Promise.race([
            document.fonts.load('60px Jua').catch(() => {}),
            new Promise((resolve) => setTimeout(resolve, 800)),
        ]).then(play);

        return () => {
            cancelled = true;
            animations.forEach((a) => a.cancel());
            show(true);
        };
    }, []);

    return (
        <h1 ref={ref} aria-label="Sorted!" className="relative font-display text-6xl text-center text-charcoal mb-1">
            {LETTERS.map((letter, i) => (
                <span key={i} aria-hidden="true" className="inline-block">{letter}</span>
            ))}
        </h1>
    );
}
