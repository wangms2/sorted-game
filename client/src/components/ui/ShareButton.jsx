import { useState, useEffect } from 'react';
import Button from './Button.jsx';
import { drawShareImage } from '../../utils/shareImage.js';

function download(file) {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = file.name;
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 10000);
}

// Opens the phone's share menu with an image of the results, or saves it where there is no share menu
export default function ShareButton({ details }) {
    const [file, setFile] = useState(null);
    const [saved, setSaved] = useState(false);
    const key = JSON.stringify(details); // so other room updates don't redraw it

    // Drawn ahead of time: iPhones only open the share menu straight after a tap
    useEffect(() => {
        let current = true;
        drawShareImage(JSON.parse(key)).then((drawn) => { if (current) setFile(drawn); }).catch(console.error);
        return () => { current = false; };
    }, [key]);

    useEffect(() => {
        if (!saved) return undefined;
        const timer = setTimeout(() => setSaved(false), 2000);
        return () => clearTimeout(timer);
    }, [saved]);

    const share = async () => {
        if (navigator.canShare?.({ files: [file] })) {
            try {
                await navigator.share({ files: [file] });
                return;
            } catch (err) {
                if (err.name === 'AbortError') return; // they closed the menu
            }
        }
        download(file);
        setSaved(true);
    };

    return (
        <Button variant="secondary" onClick={share} disabled={!file}>
            {saved ? 'Saved ✓' : 'Share'}
        </Button>
    );
}
