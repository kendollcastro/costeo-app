/** Voz del propio navegador (iPad: Safari). Sin librerías ni costo por uso. */
export type Heard =
    | { type: 'text'; text: string; alternatives: string[] }
    | { type: 'silence' }
    /** El micrófono no respondió: falla conocida de iPadOS después de hablar. */
    | { type: 'dead' }
    | { type: 'error'; code: 'permission' | 'network' | 'unsupported' }
    | { type: 'cancelled' };

export interface VoiceIO {
    supported: boolean;
    speak: (text: string) => Promise<void>;
    listen: (onPartial: (text: string) => void) => Promise<Heard>;
    cancel: () => void;
}

interface RecognitionResult { isFinal: boolean; length: number; [index: number]: { transcript: string } }
interface Recognition {
    lang: string; continuous: boolean; interimResults: boolean; maxAlternatives: number;
    onresult: ((event: { results: { length: number; [index: number]: RecognitionResult } }) => void) | null;
    onerror: ((event: { error: string }) => void) | null;
    onend: (() => void) | null;
    start: () => void; stop: () => void; abort: () => void;
}
type VoiceWindow = Window & { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

const SILENCE_AFTER_TEXT = 1100;
const NO_ANSWER = 9000;
const NO_REPLY = 12000;

export const createVoiceIO = (): VoiceIO => {
    const view = window as VoiceWindow;
    const Recognizer = view.SpeechRecognition ?? view.webkitSpeechRecognition;
    const synth = window.speechSynthesis as SpeechSynthesis | undefined;
    let lang = 'es-CR';
    let stopCurrent: (() => void) | null = null;

    const speak = (text: string) => new Promise<void>(resolve => {
        if (!synth || !text) { resolve(); return; }
        const utterance = new SpeechSynthesisUtterance(text);
        const voices = synth.getVoices().filter(voice => voice.lang.replace('_', '-').startsWith('es'));
        const voice = ['es-CR', 'es-MX', 'es-US'].map(code => voices.find(item => item.lang.replace('_', '-') === code)).find(Boolean) ?? voices[0];
        if (voice) utterance.voice = voice;
        utterance.lang = voice?.lang ?? 'es-MX';
        utterance.rate = 1.1;
        let done = false;
        const finish = () => {
            if (done) return;
            done = true;
            window.clearTimeout(timer);
            stopCurrent = null;
            resolve();
        };
        // A veces el navegador no avisa que terminó de hablar.
        const timer = window.setTimeout(finish, 2500 + text.length * 110);
        utterance.onend = finish;
        utterance.onerror = finish;
        stopCurrent = () => { synth.cancel(); finish(); };
        synth.cancel();
        synth.speak(utterance);
    });

    const listen = (onPartial: (text: string) => void) => new Promise<Heard>(resolve => {
        if (!Recognizer) { resolve({ type: 'error', code: 'unsupported' }); return; }
        // Siempre un reconocedor nuevo: en iPad reutilizarlo lo deja mudo.
        const recognition = new Recognizer();
        recognition.lang = lang;
        recognition.continuous = false;
        recognition.interimResults = true;
        recognition.maxAlternatives = 4;
        let best = '';
        let alternatives: string[] = [];
        let done = false;
        let quiet = 0;
        const finish = (heard: Heard) => {
            if (done) return;
            done = true;
            [quiet, noAnswer, noReply].forEach(timer => window.clearTimeout(timer));
            stopCurrent = null;
            recognition.onresult = null; recognition.onerror = null; recognition.onend = null;
            try { recognition.abort(); } catch { /* ya estaba detenido */ }
            resolve(heard);
        };
        const settle = () => finish(best ? { type: 'text', text: best, alternatives } : { type: 'silence' });
        const noAnswer = window.setTimeout(() => { if (!best) { try { recognition.stop(); } catch { settle(); } } }, NO_ANSWER);
        const noReply = window.setTimeout(() => finish(best ? { type: 'text', text: best, alternatives } : { type: 'dead' }), NO_REPLY);

        recognition.onresult = event => {
            const parts: RecognitionResult[] = Array.from({ length: event.results.length }, (_, index) => event.results[index]);
            best = parts.map(part => part[0].transcript).join(' ').trim();
            const last = parts[parts.length - 1];
            alternatives = parts.length === 1 && last ? Array.from({ length: last.length }, (_, index) => last[index].transcript) : [best];
            onPartial(best);
            window.clearTimeout(quiet);
            if (last?.isFinal) settle();
            else if (best) quiet = window.setTimeout(settle, SILENCE_AFTER_TEXT);
        };
        recognition.onerror = event => {
            if (event.error === 'not-allowed' || event.error === 'service-not-allowed') finish({ type: 'error', code: 'permission' });
            else if (event.error === 'network') finish({ type: 'error', code: 'network' });
            else if (event.error === 'language-not-supported' && lang !== 'es-MX') { lang = 'es-MX'; finish({ type: 'silence' }); }
            else if (event.error === 'audio-capture') finish({ type: 'dead' });
            else settle();
        };
        recognition.onend = settle;
        stopCurrent = () => finish({ type: 'cancelled' });
        try { recognition.start(); } catch { finish({ type: 'dead' }); }
    });

    return { supported: Boolean(Recognizer), speak, listen, cancel: () => stopCurrent?.() };
};
