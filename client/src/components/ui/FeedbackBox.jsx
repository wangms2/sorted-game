import { useState, useEffect, useRef } from 'react';
import useGameState from '../../hooks/useGameState.js';
import Button from './Button.jsx';
import { MAX_FEEDBACK } from '@shared/socketEvents.js';

// Opened from the final results. Kept outside that screen, because anyone can tap Play Again
// while someone else is still writing. Closing it keeps what was written.
export default function FeedbackBox({ isOpen, onClose }) {
    const { sendFeedback } = useGameState();
    const [message, setMessage] = useState('');
    const [status, setStatus] = useState('writing'); // writing, sending, failed or sent
    const dialog = useRef(null);
    const textBox = useRef(null);

    useEffect(() => {
        if (!isOpen) { dialog.current.close(); return; }
        dialog.current.showModal();
        textBox.current?.focus();
    }, [isOpen]);

    useEffect(() => {
        if (status !== 'sent') return;
        const id = setTimeout(onClose, 1800);
        return () => clearTimeout(id);
    }, [status, onClose]);

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (!message.trim() || status === 'sending') return;
        setStatus('sending');
        const isSaved = await sendFeedback(message.trim());
        if (isSaved) setMessage('');
        setStatus(isSaved ? 'sent' : 'failed');
    };

    return (
        <dialog
            ref={dialog}
            aria-labelledby="feedback-title"
            onClose={() => { onClose(); if (status === 'sent') setStatus('writing'); }}
            onClick={(e) => { if (e.target === dialog.current) onClose(); }}
            className="w-[calc(100%-2rem)] max-w-md mx-auto mt-[12vh] bg-card rounded-2xl border-3 border-charcoal shadow-chunky backdrop:bg-charcoal/30"
        >
            <div className="p-5">
                {status === 'sent' ? (
                    <p id="feedback-title" role="status" className="font-display text-2xl text-brand-dark text-center py-8">Thanks, we got it.</p>
                ) : (
                    <form onSubmit={handleSubmit}>
                        <div className="flex items-center justify-between mb-3">
                            <h2 id="feedback-title" className="font-display text-2xl font-normal text-charcoal">How was your game?</h2>
                            <button type="button" onClick={onClose} aria-label="Close" className="w-10 h-10 -mr-2 text-xl text-charcoal/65 cursor-pointer">
                                &#x2715;
                            </button>
                        </div>
                        <textarea
                            ref={textBox}
                            value={message}
                            onChange={(e) => setMessage(e.target.value)}
                            maxLength={MAX_FEEDBACK}
                            rows={4}
                            aria-labelledby="feedback-title"
                            placeholder="What did you like, or what should we change?"
                            className="w-full px-4 py-3 mb-3 rounded-xl bg-surface text-charcoal placeholder-charcoal/50 outline-none focus:ring-2 focus:ring-brand text-lg resize-none"
                        />
                        {status === 'failed' && (
                            <p role="alert" className="text-center text-charcoal/65 text-sm font-medium mb-3">That didn&apos;t send. Try again.</p>
                        )}
                        <Button type="submit" disabled={!message.trim()} loading={status === 'sending'}>
                            {status === 'sending' ? 'Sending\u2026' : 'Send'}
                        </Button>
                    </form>
                )}
            </div>
        </dialog>
    );
}
