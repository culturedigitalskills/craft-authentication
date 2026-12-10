import type { Prisma } from '@prisma/client'
import { prisma } from '@/lib/prisma'
import { locales } from '@/i8n/locales'
import { validCues, type TranscriptSegment } from '@/lib/vtt'
import { resolveMediaAccess } from '@/lib/media-visibility'
import { getTranslationProvider, type TranslationProvider } from './provider'
import { enqueueTranslationJob, hashSource, mayRetry, sameBaseLanguage } from './service'

/**
 * Caption tracks in every site language, made from the captions in the
 * language actually spoken. Each cue keeps its timing; only the words change.
 * Like the rest of artisan content, only published media of an artisan who has
 * not opted out is ever sent.
 */

// Cues per provider call: long films stay within a comfortable reply size.
const CHUNK = 50

export function captionHash(segments: TranscriptSegment[]): string {
    return hashSource(JSON.stringify(segments.map((s) => s.text.trim())))
}

async function mayTranslate(mediaId: string): Promise<boolean> {
    const media = await prisma.mediaFile.findUnique({
        where: { id: mediaId },
        select: { uploaderId: true, managedForUserId: true },
    })
    if (!media) return false
    const access = await resolveMediaAccess(mediaId, media.managedForUserId ?? media.uploaderId)
    if (!access.isPublic) return false
    const owner = access.ownerUserId ?? media.uploaderId
    if (!owner) return false
    const artisan = await prisma.artisan.findUnique({
        where: { userId: owner },
        select: { autoTranslate: true, deletedAt: true },
    })
    return Boolean(artisan?.autoTranslate && !artisan.deletedAt)
}

/** The most common detected language across a batch, if any. */
function majority(langs: (string | null)[]): string | null {
    const counts = new Map<string, number>()
    for (const l of langs) if (l) counts.set(l, (counts.get(l) ?? 0) + 1)
    let best: string | null = null
    for (const [l, n] of counts) if (!best || n > counts.get(best)!) best = l
    return best
}

/** Translates whatever caption tracks are missing or stale for one media file. */
export async function translateCaptions(
    mediaId: string,
    provider: TranslationProvider | null = getTranslationProvider(),
): Promise<void> {
    const transcript = await prisma.mediaTranscript.findUnique({
        where: { mediaId },
        select: { status: true, segments: true, language: true },
    })
    const cues = transcript?.status === 'READY' ? validCues(transcript.segments) : []
    if (cues.length === 0 || !(await mayTranslate(mediaId))) {
        await prisma.captionTranslation.deleteMany({ where: { mediaId } })
        return
    }
    if (!provider) return

    const hash = captionHash(cues)
    const existing = await prisma.captionTranslation.findMany({
        where: { mediaId },
        select: { targetLang: true, sourceHash: true },
    })
    const fresh = new Set(existing.filter((r) => r.sourceHash === hash).map((r) => r.targetLang))
    let language = transcript!.language

    for (const target of locales) {
        if (language && sameBaseLanguage(language, target)) continue
        if (fresh.has(target)) continue

        const translated: string[] = []
        const detected: (string | null)[] = []
        for (let i = 0; i < cues.length; i += CHUNK) {
            const chunk = cues.slice(i, i + CHUNK)
            const results = await provider.translate(
                chunk.map((c, j) => ({ key: String(i + j), text: c.text })),
                target,
            )
            for (const r of results) {
                translated[Number(r.key)] = r.text
                detected.push(r.sourceLang)
            }
        }

        // A track whose language was never recorded (a maker-written film
        // caption, say) learns it from the first translation pass.
        if (!language) {
            language = majority(detected)
            if (language) {
                await prisma.mediaTranscript.update({ where: { mediaId }, data: { language } })
                if (sameBaseLanguage(language, target)) continue
            }
        }

        const segments = cues.map((c, i) => ({ start: c.start, end: c.end, text: translated[i] }))
        const data = {
            sourceHash: hash,
            segments: segments as unknown as Prisma.InputJsonValue,
            provider: provider.name,
            model: provider.model,
        }
        await prisma.captionTranslation.upsert({
            where: { mediaId_targetLang: { mediaId, targetLang: target } },
            create: { mediaId, targetLang: target, ...data },
            update: data,
        })
    }

    // A track in the caption's own language is the original, not a translation.
    if (language) {
        const same = locales.filter((l) => sameBaseLanguage(language!, l))
        if (same.length)
            await prisma.captionTranslation.deleteMany({
                where: { mediaId, targetLang: { in: same } },
            })
    }
}

/** Queue caption translation for a media file; returns immediately. */
export function scheduleCaptionTranslation(mediaId: string): void {
    if (!getTranslationProvider()) return
    enqueueTranslationJob(`Captions:${mediaId}`, () => translateCaptions(mediaId))
}

/** Queue caption translation for everything in an artisan's published story. */
export async function scheduleStoryCaptions(artisanId: string): Promise<void> {
    const story = await prisma.craftStory.findUnique({
        where: { artisanId },
        select: { publication: { select: { filmMediaId: true } } },
    })
    const p = story?.publication
    if (p?.filmMediaId) scheduleCaptionTranslation(p.filmMediaId)
}

/** Removes caption translations of everything this user uploaded (opt-out). */
export async function deleteCaptionTranslationsOf(userId: string): Promise<void> {
    await prisma.captionTranslation.deleteMany({ where: { media: { OR: [{ uploaderId: userId, managedForUserId: null }, { managedForUserId: userId }] } } })
}

export interface CaptionTracks {
    // Language of the captions as spoken, when known.
    original: string | null
    // Set when a translation into the visitor's language is ready.
    translated: string | null
}

/**
 * Which caption tracks each media file can offer a visitor in `locale`. Queues
 * any missing translation for next time; the original is always offered.
 */
export async function captionTracksFor(
    mediaIds: string[],
    locale: string,
    enabled: boolean,
): Promise<Record<string, CaptionTracks>> {
    if (mediaIds.length === 0) return {}
    const transcripts = await prisma.mediaTranscript.findMany({
        where: { mediaId: { in: mediaIds }, status: 'READY' },
        select: { mediaId: true, segments: true, language: true },
    })
    let rows: { mediaId: string; sourceHash: string }[] = []
    if (enabled)
        rows = await prisma.captionTranslation.findMany({
            where: { mediaId: { in: mediaIds }, targetLang: locale },
            select: { mediaId: true, sourceHash: true },
        })
    const rowFor = new Map(rows.map((r) => [r.mediaId, r.sourceHash]))
    const out: Record<string, CaptionTracks> = {}
    for (const t of transcripts) {
        const cues = validCues(t.segments)
        if (cues.length === 0) continue
        const tracks: CaptionTracks = { original: t.language, translated: null }
        out[t.mediaId] = tracks
        if (!enabled || (t.language && sameBaseLanguage(t.language, locale))) continue
        if (rowFor.get(t.mediaId) === captionHash(cues)) tracks.translated = locale
        else if (mayRetry(`Captions:${t.mediaId}`)) scheduleCaptionTranslation(t.mediaId)
    }
    return out
}

/**
 * The cues to serve for `lang`: the original when it is in that language (or
 * no language was asked for), a fresh translation when one exists, else null.
 */
export async function captionCues(mediaId: string, lang: string | null) {
    const transcript = await prisma.mediaTranscript.findUnique({
        where: { mediaId },
        select: { status: true, segments: true, language: true },
    })
    if (!transcript || transcript.status !== 'READY') return null
    const cues = validCues(transcript.segments)
    if (cues.length === 0) return null
    if (!lang || lang === 'original') return cues
    if (transcript.language && sameBaseLanguage(transcript.language, lang)) return cues
    const row = await prisma.captionTranslation.findUnique({
        where: { mediaId_targetLang: { mediaId, targetLang: lang } },
        select: { sourceHash: true, segments: true },
    })
    if (!row || row.sourceHash !== captionHash(cues)) return null
    const translated = validCues(row.segments)
    return translated.length ? translated : null
}
