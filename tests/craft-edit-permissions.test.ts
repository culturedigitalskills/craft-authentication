import { randomUUID } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { NextRequest } from 'next/server'
import { prisma } from '@/lib/prisma'
import { PUT } from '@/app/api/crafts/[id]/route'
import { deleteCraftVC, findUnownedMedia } from '@/lib/craft'

// Editing a craft resends its whole photo list. These pin down who may save
// that list: a maker whose photos predate uploader tracking, and a site admin
// acting for a maker, were both refused before.

const makerId = randomUUID(),
    adminId = randomUUID(),
    strangerId = randomUUID(),
    artisanId = randomUUID(),
    craftId = randomUUID(),
    legacyPhoto = randomUUID(),
    adminPhoto = randomUUID(),
    strangerPhoto = randomUUID(),
    galleryPhoto = randomUUID()
const files = [legacyPhoto, adminPhoto, strangerPhoto, galleryPhoto]
const caller = { id: makerId, role: 'ARTISAN' }

vi.mock('@/lib/auth-guard', () => ({
    requireActiveArtisan: async () => ({
        session: { user: { id: caller.id, role: caller.role, email: caller.id + '@example.test' } },
        artisan: null,
        unauthorized: null,
    }),
}))

const edit = (body: object) =>
    PUT(
        new NextRequest('http://localhost/api/crafts/' + craftId, {
            method: 'PUT',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(body),
        }),
        { params: Promise.resolve({ id: craftId }) },
    )

beforeAll(async () => {
    if (new URL(process.env.DATABASE_URL_APP!).pathname !== '/crafts_test')
        throw Error('Isolated crafts_test database required')
    for (const id of [makerId, adminId, strangerId])
        await prisma.user.create({ data: { id, email: id + '@example.test' } })
    await prisma.artisan.create({
        data: { id: artisanId, userId: makerId, firstName: 'Fixture', lastName: 'Maker', slug: artisanId },
    })
    for (const [id, uploaderId] of [
        [legacyPhoto, null],
        [adminPhoto, adminId],
        [strangerPhoto, strangerId],
        [galleryPhoto, adminId],
    ] as const) {
        await prisma.mediaFile.create({
            data: {
                id,
                uploaderId,
                mimeType: 'image/png',
                filename: id,
                originalName: id,
                size: 1,
                objectKey: id,
                bucket: 'test-craft-edit',
            },
        })
    }
    // An admin added this to the maker's gallery on their behalf.
    await prisma.mediaAttachment.create({
        data: { mediaId: galleryPhoto, entityType: 'Artisan', entityId: artisanId, attachmentType: 'GALLERY' },
    })
})

beforeEach(async () => {
    caller.id = makerId
    caller.role = 'ARTISAN'
    await prisma.mediaAttachment.deleteMany({ where: { entityType: 'Craft', entityId: craftId } })
    await prisma.craft.deleteMany({ where: { id: craftId } })
    await prisma.craft.create({
        data: { id: craftId, artisanId, title: 'Scarf', materials: 'Silk' },
    })
    // Attached before uploaders were recorded, so it has none.
    await prisma.mediaAttachment.create({
        data: { mediaId: legacyPhoto, entityType: 'Craft', entityId: craftId, attachmentType: 'HERO', isPrimary: true },
    })
})

afterAll(async () => {
    await prisma.adminAuditLog.deleteMany({ where: { actorUserId: adminId } })
    await prisma.mediaAttachment.deleteMany({ where: { mediaId: { in: files } } })
    await deleteCraftVC(craftId).catch(() => {})
    await prisma.craft.deleteMany({ where: { id: craftId } })
    await prisma.artisan.deleteMany({ where: { id: artisanId } })
    await prisma.mediaFile.deleteMany({ where: { id: { in: files } } })
    await prisma.user.deleteMany({ where: { id: { in: [makerId, adminId, strangerId] } } })
})

it('lets a maker save a craft whose existing photo has no recorded uploader', async () => {
    const response = await edit({ title: 'Silk scarf', mediaIds: [legacyPhoto] })
    expect(response.status).toBe(200)
    expect((await prisma.craft.findUnique({ where: { id: craftId } }))?.title).toBe('Silk scarf')
})

it('still refuses a newly added file that belongs to somebody else', async () => {
    const response = await edit({ mediaIds: [legacyPhoto, strangerPhoto] })
    expect(response.status).toBe(403)
})

it('lets a maker use a photo an admin put in their gallery', async () => {
    const response = await edit({ mediaIds: [legacyPhoto, galleryPhoto] })
    expect(response.status).toBe(200)
})

it('clears an emptied field', async () => {
    const response = await edit({ materials: null })
    expect(response.status).toBe(200)
    expect((await prisma.craft.findUnique({ where: { id: craftId } }))?.materials).toBeNull()
})

it('lets a site admin edit a maker’s craft, add their own upload, and records it', async () => {
    caller.id = adminId
    caller.role = 'ADMIN'
    const response = await edit({ title: 'Corrected title', mediaIds: [legacyPhoto, adminPhoto] })
    expect(response.status).toBe(200)
    expect(
        await prisma.adminAuditLog.count({
            where: { actorUserId: adminId, action: 'craft.update', entityId: artisanId },
        }),
    ).toBe(1)
})

it('accepts files from any of the listed users, and the artisan’s gallery when given', async () => {
    expect(await findUnownedMedia([adminPhoto, strangerPhoto], [makerId, adminId])).toEqual([
        strangerPhoto,
    ])
    expect(await findUnownedMedia([galleryPhoto], makerId)).toEqual([galleryPhoto])
    expect(await findUnownedMedia([galleryPhoto], makerId, artisanId)).toEqual([])
    expect(await findUnownedMedia([legacyPhoto], makerId)).toEqual([legacyPhoto])
})
