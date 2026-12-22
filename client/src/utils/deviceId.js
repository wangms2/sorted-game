const KEY = 'rankit_deviceId';

// Random anonymous ID so the server can count one browser once per day.
// Returns undefined when storage is blocked; the server then counts the session.
export function getDeviceId() {
    try {
        let id = localStorage.getItem(KEY);
        if (!id) {
            const bytes = crypto.getRandomValues(new Uint8Array(16));
            id = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
            localStorage.setItem(KEY, id);
        }
        return id;
    } catch {
        return undefined;
    }
}
