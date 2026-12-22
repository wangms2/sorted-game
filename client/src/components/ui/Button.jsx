export default function Button({
    children,
    onClick,
    disabled = false,
    variant = 'primary',
    type = 'button',
    className = '',
    loading = false,
}) {
    const base = 'w-full py-3 rounded-2xl text-xl font-display transition-all duration-150 cursor-pointer select-none';

    // Looks like a game piece and presses down when tapped
    const chunky =
        'border-3 border-charcoal shadow-chunky enabled:active:translate-y-1 enabled:active:shadow-none disabled:opacity-40 disabled:cursor-not-allowed';

    const variants = {
        primary:
            `bg-brand text-charcoal hover:brightness-105 ${chunky}`,
        secondary:
            `bg-card text-charcoal hover:bg-surface ${chunky}`,
        ghost:
            'bg-transparent text-charcoal/65 hover:text-charcoal active:scale-[0.97] disabled:opacity-40 disabled:cursor-not-allowed',
    };

    return (
        <button
            type={type}
            onClick={onClick}
            disabled={disabled || loading}
            className={`${base} ${variants[variant]} ${className}`}
        >
            {loading ? (
                <span className="inline-flex items-center gap-2">
                    <span className="w-4 h-4 border-2 border-charcoal/30 border-t-charcoal rounded-full animate-spin" />
                    {children}
                </span>
            ) : (
                children
            )}
        </button>
    );
}
