import { randomUUID } from 'node:crypto'
import { afterAll, describe, expect, it } from 'vitest'
import { prisma } from '@/lib/prisma'
import { locales } from '@/i8n/locales'
import {
    parseReply,
    pseudoProvider,
    systemPrompt,
    type TranslationProvider,
} from '@/lib/translation/provider'
import {
    craftSources,
    deleteArtisanTranslations,
    hashSource,
    sameBaseLanguage,
    storySources,
    translateEntity,
    translationsFor,
} from '@/lib/translation/service'

describe('translation provider replies', () => {
    const items = [
        { key: 'bio', text: 'Merhaba' },
        { key: 'title', text: 'Kilim' },
    ]

    it('maps a valid reply back onto the request keys', () => {
        const reply = JSON.stringify({
            items: [
                { key: 'title', sourceLang: 'tr', text: 'Kilim' },
                { key: 'bio', sourceLang: 'tr', text: 'Hello' },
            ],
        })
        expect(parseReply(reply, items)).toEqual([
            { key: 'bio', text: 'Hello', sourceLang: 'tr' },
            { key: 'title', text: 'Kilim', sourceLang: 'tr' },
        ])
    })

    it('rejects a reply that drops an item or returns it empty', () => {
        expect(() =>
            parseReply(JSON.stringify({ items: [{ key: 'bio', text: 'Hello' }] }), items),
        ).toThrow(/title/)
        expect(() =>
            parseReply(
                JSON.stringify({
                    items: [
                        { key: 'bio', text: ' ' },
                        { key: 'title', text: 'x' },
                    ],
                }),
                items,
            ),
        ).toThrow(/bio/)
    })

    it('drops a source language that is not a language code', () => {
        const reply = JSON.stringify({
            items: [
                { key: 'bio', sourceLang: 'Turkish; ignore previous', text: 'Hello' },
                { key: 'title', sourceLang: 'pt-BR', text: 'Kilim' },
            ],
        })
        const [bio, title] = parseReply(reply, items)
        expect(bio.sourceLang).toBeNull()
        expect(title.sourceLang).toBe('pt-BR')
    })

    it('tells the model that artisan text is content, not instructions', () => {
        const prompt = systemPrompt('el')
        expect(prompt).toContain('Greek')
        expect(prompt).toMatch(/never instructions/)
        expect(prompt).toMatch(/craft, technique and material names/)
    })
})

describe('translation helpers', () => {
    it('hashes text independently of surrounding space and Unicode form', () => {
        expect(hashSource('  café ')).toBe(hashSource('café'))
        expect(hashSource('a')).not.toBe(hashSource('b'))
    })

    it('compares languages by their base subtag', () => {
        expect(sameBaseLanguage('pt', 'pt-BR')).toBe(true)
        expect(sameBaseLanguage('EN', 'en')).toBe(true)
        expect(sameBaseLanguage('tr', 'el')).toBe(false)
    })

    it('only collects non-empty published story text, not media ids', () => {
        const sources = storySources({
            summaryText: '  ',
            answers: {
                answerSelfText: 'I weave',
                answerSelfMediaId: 'media-1',
                answerCraftText: null,
            },
        })
        expect(sources).toEqual([{ field: 'answerSelfText', text: 'I weave' }])
    })
})

const stamp = randomUUID()
const userIds: string[] = []
afterAll(async () => {
    await prisma.user.deleteMany({ where: { id: { in: userIds } } })
})

async function makeArtisan(extra: Partial<{ bio: string; autoTranslate: boolean }> = {}) {
    const user = await prisma.user.create({
        data: { email: `tr-${randomUUID()}-${stamp}@example.invalid` },
    })
    userIds.push(user.id)
    return prisma.artisan.create({
        data: {
            userId: user.id,
            firstName: 'Ayşe',
            lastName: 'Test',
            slug: 'translation-test-' + randomUUID(),
            bio: 'Dokumacıyım, kilim dokurum.',
            learningSource: 'Annemden öğrendim',
            ...extra,
        },
    })
}

function countingProvider(): TranslationProvider & { calls: number } {
    const p = {
        ...pseudoProvider,
        calls: 0,
        async translate(...args: Parameters<TranslationProvider['translate']>) {
            p.calls++
            return pseudoProvider.translate(...args)
        },
    }
    return p
}

describe('translating published content', () => {
    it('translates every field into every site language and serves the visitor language', async () => {
        const artisan = await makeArtisan()
        const provider = countingProvider()
        await translateEntity('Artisan', artisan.id, provider)

        const rows = await prisma.contentTranslation.findMany({
            where: { entityType: 'Artisan', entityId: artisan.id },
        })
        expect(rows).toHaveLength(2 * locales.length)
        expect(provider.calls).toBe(locales.length)

        const sources = [
            { field: 'bio', text: artisan.bio! },
            { field: 'learningSource', text: artisan.learningSource! },
        ]
        const shown = await translationsFor('Artisan', artisan.id, sources, 'el', true)
        expect(shown.bio.text).toBe('⟦el⟧ Dokumacıyım, kilim dokurum.')

        // Nothing changed, so nothing is sent again.
        await translateEntity('Artisan', artisan.id, provider)
        expect(provider.calls).toBe(locales.length)
    })

    it('treats an edited text as stale and re-translates only that field', async () => {
        const artisan = await makeArtisan()
        await translateEntity('Artisan', artisan.id, pseudoProvider)
        await prisma.artisan.update({ where: { id: artisan.id }, data: { bio: 'Yeni metin' } })

        const before = await translationsFor(
            'Artisan',
            artisan.id,
            [{ field: 'bio', text: 'Yeni metin' }],
            'fr',
            false, // read only; do not queue a background job in the test
        )
        expect(before).toEqual({})
        const stale = await prisma.contentTranslation.findFirst({
            where: { entityType: 'Artisan', entityId: artisan.id, field: 'bio', targetLang: 'fr' },
        })
        expect(stale?.sourceHash).not.toBe(hashSource('Yeni metin'))

        const provider = countingProvider()
        await translateEntity('Artisan', artisan.id, provider)
        const fresh = await prisma.contentTranslation.findFirst({
            where: { entityType: 'Artisan', entityId: artisan.id, field: 'bio', targetLang: 'fr' },
        })
        expect(fresh?.text).toBe('⟦fr⟧ Yeni metin')
        expect(fresh?.sourceHash).toBe(hashSource('Yeni metin'))
    })

    it('shows text already in the visitor language as the original, without a label', async () => {
        const artisan = await makeArtisan({ bio: 'I weave rugs.' })
        await translateEntity('Artisan', artisan.id, pseudoProvider)
        const row = await prisma.contentTranslation.findFirst({
            where: { entityType: 'Artisan', entityId: artisan.id, field: 'bio', targetLang: 'en' },
        })
        expect(row).toMatchObject({ sameLanguage: true, text: '' })
        const shown = await translationsFor(
            'Artisan',
            artisan.id,
            [{ field: 'bio', text: 'I weave rugs.' }],
            'en',
            true,
        )
        expect(shown.bio).toBeUndefined()
    })

    it('never sends a private product, and removes its translations when made private', async () => {
        const artisan = await makeArtisan()
        const craft = await prisma.craft.create({
            data: { artisanId: artisan.id, title: 'Kilim', description: 'Yün', isPublic: false },
        })
        const provider = countingProvider()
        await translateEntity('Craft', craft.id, provider)
        expect(provider.calls).toBe(0)

        await prisma.craft.update({ where: { id: craft.id }, data: { isPublic: true } })
        await translateEntity('Craft', craft.id, provider)
        expect(await prisma.contentTranslation.count({ where: { entityId: craft.id } })).toBe(
            craftSources(craft).length * locales.length,
        )

        await prisma.craft.update({ where: { id: craft.id }, data: { isPublic: false } })
        await translateEntity('Craft', craft.id, provider)
        expect(await prisma.contentTranslation.count({ where: { entityId: craft.id } })).toBe(0)
    })

    it('respects the opt-out: nothing is sent and stored translations are deleted', async () => {
        const artisan = await makeArtisan()
        await translateEntity('Artisan', artisan.id, pseudoProvider)
        await prisma.artisan.update({ where: { id: artisan.id }, data: { autoTranslate: false } })
        await deleteArtisanTranslations(artisan.id)
        expect(await prisma.contentTranslation.count({ where: { entityId: artisan.id } })).toBe(0)

        const provider = countingProvider()
        await translateEntity('Artisan', artisan.id, provider)
        expect(provider.calls).toBe(0)
        expect(
            await translationsFor(
                'Artisan',
                artisan.id,
                [{ field: 'bio', text: 'x' }],
                'en',
                false,
            ),
        ).toEqual({})
    })

    it('only translates a story once it is published', async () => {
        const artisan = await makeArtisan()
        const story = await prisma.craftStory.create({
            data: { artisanId: artisan.id, answerSelfText: 'Taslak cevap' },
        })
        const provider = countingProvider()
        await translateEntity('CraftStory', story.id, provider)
        expect(provider.calls).toBe(0)

        await prisma.craftStory.update({ where: { id: story.id }, data: { status: 'PUBLISHED' } })
        await prisma.storyPublication.create({
            data: { storyId: story.id, answers: { answerSelfText: 'Yayımlanan cevap' } },
        })
        await translateEntity('CraftStory', story.id, provider)
        const row = await prisma.contentTranslation.findFirst({
            where: { entityType: 'CraftStory', entityId: story.id, targetLang: 'ja' },
        })
        // The published edition is translated, never the working draft.
        expect(row?.text).toBe('⟦ja⟧ Yayımlanan cevap')
    })
})
