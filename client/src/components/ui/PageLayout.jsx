export default function PageLayout({ children, className = '' }) {
    return (
        <div className={`min-h-dvh bg-page flex items-center justify-center p-4 short:py-3 ${className}`}>
            {children}
        </div>
    );
}
