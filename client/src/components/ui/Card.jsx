export default function Card({ children, className = '', padded = true }) {
    return (
        <div
            className={`bg-card border-3 border-charcoal rounded-2xl shadow-chunky ${padded ? 'p-6 short:p-4' : ''} ${className}`}
        >
            {children}
        </div>
    );
}
