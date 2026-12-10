import { createHash } from 'node:crypto'
import { prisma } from '@/lib/prisma'
import { locales } from '@/i8n/locales'
import { editionAnswers } from '@/lib/story-publication'
import { ANSWER_TEXT_FIELDS } from '@/lib/validations/craftStory'
import { getTranslationProvider, type TranslationProvider } from './provider'

/**
 * Machine translation of what artisans publish. The original is always the
 * record; a translation is stored per field and target language, tied by hash
 * to the exact text it came from, and only ever made from published content.
 */

export type TranslatableEntity = 'Artisan' | 'Craft' | 'CraftStory'

export interface SourceField {
    field: string
    text: string
}

export interface DisplayTranslation {
    text: string
    sourceLang: string | null
}

// Above this an item is left untranslated rather than sent; artisan fields are
// short, so this only stops pathological input.
const MAX_FIELD_CHARS = 8000
// After a failure, wait before trying the same entity again from a page view.
const RETRY_AFTER_MS = 10 * 60 * 1000

export function hashSource(text: string): string {
    return createHash('sha256').update(text.normalize('NFC').trim()).digest('hex')
}

/** Site locale and BCP 47 code name the same language (pt-BR ≈ pt). */
export function sameBaseLanguage(a: string, b: string): boolean {
    return a.split('-')[0].toLowerCase() === b.split('-')[0].toLowerCase()
}

function present(fields: { field: string; text: string | null | undefined }[]): SourceField[] {
    return fields
        .map((f) => ({ field: f.field, text: (f.text ?? '').trim() }))
        .filter((f) => f.text.length > 0 && f.text.length <= MAX_FIELD_CHARS)
}

export function artisanSources(a: { bio: string | null; learningSource: string | null }) {
    return present([
        { field: 'bio', text: a.bio },
        { field: 'learningSource', text: a.learningSource },
    ])
}

export const CRAFT_FIELDS = [
    'title',
    'description',
    'materials',
    'technique',
    'inspiration',
    'careInstructions',
] as const

export function craftSources(c: Partial<Record<(typeof CRAFT_FIELDS)[number], string | null>>) {
    return present(CRAFT_FIELDS.map((field) => ({ field, text: c[field] })))
}

export function storySources(edition: { summaryText: string | null; answers: unknown }) {
    if (edition.summaryText?.trim()) return present([{ field: 'summaryText', text: edition.summaryText }])
    const answers = editionAnswers((edition.answers ?? {}) as Parameters<typeof editionAnswers>[0])
    return present([
        { field: 'summaryText', text: edition.summaryText },
        ...ANSWER_TEXT_FIELDS.map((field) => ({ field, text: answers[field] })),
    ])
}

/**
 * What may be translated right now, read fresh from the database: only public,
 * published content of an active artisan who has not opted out. Returns null
 * when nothing may be sent, in which case stored translations are removed.
 */
async function publishedSources(
    type: TranslatableEntity,
    id: string,
): Promise<SourceField[] | null> {
    if (type === 'Artisan') {
        const a = await prisma.artisan.findUnique({
            where: { id },
            select: { bio: true, learningSource: true, deletedAt: true, autoTranslate: true },
        })
        if (!a || a.deletedAt || !a.autoTranslate) return null
        return artisanSources(a)
    }
    if (type === 'Craft') {
        const c = await prisma.craft.findUnique({
            where: { id },
            select: {
                title: true,
                description: true,
                materials: true,
                technique: true,
                inspiration: true,
                careInstructions: true,
                isPublic: true,
                deletedAt: true,
                artisan: { select: { deletedAt: true, autoTranslate: true } },
            },
        })
        if (!c || !c.isPublic || c.deletedAt || c.artisan.deletedAt || !c.artisan.autoTranslate)
            return null
        return craftSources(c)
    }
    const s = await prisma.craftStory.findUnique({
        where: { id },
        select: {
            status: true,
            publication: { select: { summaryText: true, answers: true } },
            artisan: { select: { deletedAt: true, autoTranslate: true } },
        },
    })
    if (!s || s.status !== 'PUBLISHED' || !s.publication) return null
    if (s.artisan.deletedAt || !s.artisan.autoTranslate) return null
    return storySources(s.publication)
}

/** Translates whatever is missing or stale for one entity, in every language. */
export async function translateEntity(
    type: TranslatableEntity,
    id: string,
    provider: TranslationProvider | null = getTranslationProvider(),
): Promise<void> {
    const sources = await publishedSources(type, id)
    if (!sources || sources.length === 0) {
        await prisma.contentTranslation.deleteMany({ where: { entityType: type, entityId: id } })
        return
    }
    // Rows for fields that are now empty or gone.
    await prisma.contentTranslation.deleteMany({
        where: { entityType: type, entityId: id, field: { notIn: sources.map((s) => s.field) } },
    })
    if (!provider) return

    const existing = await prisma.contentTranslation.findMany({
        where: { entityType: type, entityId: id },
        select: { field: true, targetLang: true, sourceHash: true },
    })
    const fresh = new Set(
        existing.map((r) => `${r.field}\u0000${r.targetLang}\u0000${r.sourceHash}`),
    )

    for (const target of locales) {
        const stale = sources.filter(
            (s) => !fresh.has(`${s.field}\u0000${target}\u0000${hashSource(s.text)}`),
        )
        if (stale.length === 0) continue
        const results = await provider.translate(
            stale.map((s) => ({ key: s.field, text: s.text })),
            target,
        )
        for (const r of results) {
            const source = stale.find((s) => s.field === r.key)!
            const sameLanguage =
                (r.sourceLang !== null && sameBaseLanguage(r.sourceLang, target)) ||
                r.text.trim() === source.text
            const data = {
                sourceHash: hashSource(source.text),
                sourceLang: r.sourceLang,
                sameLanguage,
                // A same-language row keeps no copy of the text; the original is shown.
                text: sameLanguage ? '' : r.text,
                provider: provider.name,
                model: provider.model,
            }
            await prisma.contentTranslation.upsert({
                where: {
                    entityType_entityId_field_targetLang: {
                        entityType: type,
                        entityId: id,
                        field: source.field,
                        targetLang: target,
                    },
                },
                create: {
                    entityType: type,
                    entityId: id,
                    field: source.field,
                    targetLang: target,
                    ...data,
                },
                update: data,
            })
        }
    }
}

// One job at a time per server, like transcription: volume is small and this
// keeps provider rate limits and memory predictable.
let chain: Promise<void> = Promise.resolve()
const queued = new Set<string>()
const failedAt = new Map<string, number>()

/**
 * Runs translation work one job at a time, de-duplicated by key, recording
 * failures so page views do not retry a failing job on every request.
 */
export function enqueueTranslationJob(key: string, job: () => Promise<void>): void {
    if (queued.has(key)) return
    queued.add(key)
    chain = chain
        .then(async () => {
            queued.delete(key)
            try {
                await job()
                failedAt.delete(key)
            } catch (err) {
                failedAt.set(key, Date.now())
                console.error(`Translation failed for ${key}:`, err)
            }
        })
        .catch(() => {})
}

/** Whether a page view may queue this job now (not soon after a failure). */
export function mayRetry(key: string): boolean {
    const last = failedAt.get(key)
    return !(last && Date.now() - last < RETRY_AFTER_MS)
}

/** Queue a background translation; returns immediately. */
export function scheduleTranslation(type: TranslatableEntity, id: string): void {
    enqueueTranslationJob(`${type}:${id}`, () => translateEntity(type, id))
}

/**
 * The translations a page should show for the visitor's language. Fields with
 * no fresh translation are simply absent (the page shows the original), and a
 * background job is queued to fill them in for the next visit.
 */
export async function translationsFor(
    type: TranslatableEntity,
    id: string,
    sources: SourceField[],
    locale: string,
    enabled: boolean,
): Promise<Record<string, DisplayTranslation>> {
    if (!enabled || sources.length === 0) return {}
    const rows = await prisma.contentTranslation.findMany({
        where: { entityType: type, entityId: id, targetLang: locale },
        select: { field: true, sourceHash: true, sourceLang: true, sameLanguage: true, text: true },
    })
    const byField = new Map(rows.map((r) => [r.field, r]))
    const out: Record<string, DisplayTranslation> = {}
    let missing = false
    for (const s of sources) {
        const row = byField.get(s.field)
        if (!row || row.sourceHash !== hashSource(s.text)) {
            missing = true
            continue
        }
        if (!row.sameLanguage && row.text)
            out[s.field] = { text: row.text, sourceLang: row.sourceLang }
    }
    if (missing && getTranslationProvider() && mayRetry(`${type}:${id}`))
        scheduleTranslation(type, id)
    return out
}

/** Removes every stored translation of an artisan's content. */
export async function deleteArtisanTranslations(artisanId: string): Promise<void> {
    const [crafts, story] = await Promise.all([
        prisma.craft.findMany({ where: { artisanId }, select: { id: true } }),
        prisma.craftStory.findUnique({ where: { artisanId }, select: { id: true } }),
    ])
    await prisma.contentTranslation.deleteMany({
        where: {
            OR: [
                { entityType: 'Artisan', entityId: artisanId },
                { entityType: 'Craft', entityId: { in: crafts.map((c) => c.id) } },
                ...(story ? [{ entityType: 'CraftStory', entityId: story.id }] : []),
            ],
        },
    })
}

/** Queue translation of everything an artisan has published. */
export async function scheduleArtisanContent(artisanId: string): Promise<void> {
    const [crafts, story] = await Promise.all([
        prisma.craft.findMany({
            where: { artisanId, isPublic: true, deletedAt: null },
            select: { id: true },
        }),
        prisma.craftStory.findUnique({ where: { artisanId }, select: { id: true } }),
    ])
    scheduleTranslation('Artisan', artisanId)
    for (const c of crafts) scheduleTranslation('Craft', c.id)
    if (story) scheduleTranslation('CraftStory', story.id)
}
