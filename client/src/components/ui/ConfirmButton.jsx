import { useState, useEffect } from 'react';

const DOUBLE_TAP_MS = 400;

// Asks first: the label changes to a question, and a second tap within a few seconds does it
export default function ConfirmButton({ onConfirm, question, children, ...props }) {
    const [askedAt, setAskedAt] = useState(null);

    useEffect(() => {
        if (!askedAt) return;
        const id = setTimeout(() => setAskedAt(null), 4000);
        return () => clearTimeout(id);
    }, [askedAt]);

    function handleTap() {
        if (!askedAt) setAskedAt(Date.now());
        else if (Date.now() - askedAt > DOUBLE_TAP_MS) onConfirm();
    }

    return (
        <button {...props} onClick={handleTap} aria-label={askedAt ? question : props['aria-label']}>
            {askedAt ? <span className="font-semibold text-brand-dark">{question}</span> : children}
        </button>
    );
}
