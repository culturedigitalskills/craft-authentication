// Pure WebVTT helpers — no I/O, no heavy imports, so they're cheap to unit test
// and safe to load in any route.

// One caption cue, timed in seconds against the original audio/video.
export interface TranscriptSegment {
    start: number
    end: number
    text: string
}

export function validCues(value: unknown): TranscriptSegment[] {
    if (!Array.isArray(value)) return []
    return value.filter((s): s is TranscriptSegment => s && typeof s.text === 'string' && s.text.trim()
        && Number.isFinite(s.start) && Number.isFinite(s.end) && s.start >= 0 && s.end > s.start)
}

// HH:MM:SS.mmm — the WebVTT cue timestamp format.
export function vttTimestamp(seconds: number): string {
    const totalMs = Math.max(0, Math.round(seconds * 1000))
    const ms = totalMs % 1000
    const totalSec = Math.floor(totalMs / 1000)
    const s = totalSec % 60
    const m = Math.floor(totalSec / 60) % 60
    const h = Math.floor(totalSec / 3600)
    const pad = (n: number, width = 2) => String(n).padStart(width, '0')
    return `${pad(h)}:${pad(m)}:${pad(s)}.${pad(ms, 3)}`
}

// VTT cue text is parsed for markup tags, so raw <, > and & from a transcript
// would be swallowed or misrendered by the player.
function escapeVttText(text: string): string {
    return text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
}

// Build a WebVTT document from timed segments. Empty cues are dropped.
export function segmentsToVtt(segments: TranscriptSegment[]): string {
    const cues = segments
        .filter(seg => seg && typeof seg.text === 'string' && seg.text.trim().length > 0)
        .map(seg => {
            const text = escapeVttText(seg.text.trim().replace(/\r?\n/g, ' '))
            return `${vttTimestamp(seg.start)} --> ${vttTimestamp(seg.end)}\n${text}`
        })
    return `WEBVTT\n\n${cues.join('\n\n')}\n`
}

// Whisper names the detected language in English ("turkish"); captions store
// BCP 47 codes. These are Whisper's own names for the languages it detects.
// prettier-ignore
const WHISPER_LANGUAGES: Record<string, string> = {
    english: 'en', chinese: 'zh', german: 'de', spanish: 'es', russian: 'ru', korean: 'ko',
    french: 'fr', japanese: 'ja', portuguese: 'pt', turkish: 'tr', polish: 'pl', catalan: 'ca',
    dutch: 'nl', arabic: 'ar', swedish: 'sv', italian: 'it', indonesian: 'id', hindi: 'hi',
    finnish: 'fi', vietnamese: 'vi', hebrew: 'he', ukrainian: 'uk', greek: 'el', malay: 'ms',
    czech: 'cs', romanian: 'ro', danish: 'da', hungarian: 'hu', tamil: 'ta', norwegian: 'no',
    thai: 'th', urdu: 'ur', croatian: 'hr', bulgarian: 'bg', lithuanian: 'lt', latin: 'la',
    maori: 'mi', malayalam: 'ml', welsh: 'cy', slovak: 'sk', telugu: 'te', persian: 'fa',
    latvian: 'lv', bengali: 'bn', serbian: 'sr', azerbaijani: 'az', slovenian: 'sl',
    kannada: 'kn', estonian: 'et', macedonian: 'mk', breton: 'br', basque: 'eu',
    icelandic: 'is', armenian: 'hy', nepali: 'ne', mongolian: 'mn', bosnian: 'bs',
    kazakh: 'kk', albanian: 'sq', swahili: 'sw', galician: 'gl', marathi: 'mr', punjabi: 'pa',
    sinhala: 'si', khmer: 'km', shona: 'sn', yoruba: 'yo', somali: 'so', afrikaans: 'af',
    occitan: 'oc', georgian: 'ka', belarusian: 'be', tajik: 'tg', sindhi: 'sd', gujarati: 'gu',
    amharic: 'am', yiddish: 'yi', lao: 'lo', uzbek: 'uz', faroese: 'fo',
    'haitian creole': 'ht', pashto: 'ps', turkmen: 'tk', nynorsk: 'nn', maltese: 'mt',
    sanskrit: 'sa', luxembourgish: 'lb', myanmar: 'my', tibetan: 'bo', tagalog: 'tl',
    malagasy: 'mg', assamese: 'as', tatar: 'tt', hawaiian: 'haw', lingala: 'ln', hausa: 'ha',
    bashkir: 'ba', javanese: 'jw', sundanese: 'su', cantonese: 'yue',
}

/** Whisper's language name or code as a BCP 47 code, or null if unknown. */
export function whisperLanguageCode(value: unknown): string | null {
    if (typeof value !== 'string') return null
    const v = value.trim().toLowerCase()
    if (WHISPER_LANGUAGES[v]) return WHISPER_LANGUAGES[v]
    return Object.values(WHISPER_LANGUAGES).includes(v) ? v : null
}
