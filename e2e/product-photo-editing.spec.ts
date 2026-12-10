import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import { expect, test, type Page } from '@playwright/test'
import { PrismaPg } from '@prisma/adapter-pg'
import { PrismaClient } from '@prisma/client'
import { baseURL, isolatedEnvironment } from './isolated-environment.mjs'

const imagePath = 'public/test/test_cr_no_manifest.png'

async function saveTitle(page: Page, title: string) {
    await page.getByRole('button', { name: /Handcrafted product title/ }).click()
    await page.getByLabel('Handcrafted product title', { exact: true }).fill(title)
    await page.getByRole('button', { name: 'Back to review' }).click()
    const saved = page.waitForResponse(
        (response) => response.url().includes('/api/crafts/') && response.request().method() === 'PUT',
    )
    await page.getByRole('button', { name: 'Update', exact: true }).click()
    expect((await saved).ok()).toBe(true)
}

test('artisan and admin can reuse the maker’s photos, even after a lost upload response', async ({ browser, page: maker }) => {
    const prisma = new PrismaClient({
        adapter: new PrismaPg({ connectionString: isolatedEnvironment().DATABASE_URL_APP }),
    })
    const admin = await browser.newPage({ baseURL })
    const userIds: string[] = []
    const mediaIds: string[] = []
    let craftId: string | undefined
    let artisanId: string | undefined

    async function signUp(page: Page, role: 'ARTISAN' | 'ADMIN') {
        const response = await page.request.post('/api/auth/sign-up/email', {
            headers: { Origin: baseURL },
            data: {
                name: 'Product photo test',
                email: `product-photos-${randomUUID()}@example.invalid`,
                password: 'Local-test-' + randomUUID(),
            },
        })
        expect(response.ok()).toBe(true)
        const { user } = await response.json()
        userIds.push(user.id)
        await prisma.user.update({ where: { id: user.id }, data: { role } })
        return user.id as string
    }

    try {
        await maker.setViewportSize({ width: 390, height: 844 })
        const makerId = await signUp(maker, 'ARTISAN')
        const adminId = await signUp(admin, 'ADMIN')
        const artisan = await prisma.artisan.create({
            data: { userId: makerId, firstName: 'Product', lastName: 'Maker', slug: randomUUID() },
        })
        artisanId = artisan.id
        const craft = await prisma.craft.create({
            data: { artisanId, title: 'Woven scarf' },
        })
        craftId = craft.id
        const initialUpload = await maker.request.post('/api/media/upload', {
            multipart: {
                file: { name: 'legacy.png', mimeType: 'image/png', buffer: readFileSync(imagePath) },
            },
        })
        expect(initialUpload.ok()).toBe(true)
        const legacy: { id: string } = await initialUpload.json()
        mediaIds.push(legacy.id)
        await prisma.mediaFile.update({ where: { id: legacy.id }, data: { uploaderId: null } })
        await prisma.mediaAttachment.create({
            data: { mediaId: legacy.id, entityType: 'Craft', entityId: craftId, attachmentType: 'HERO' },
        })

        await maker.goto(`/crafts/create?id=${craftId}`)
        await saveTitle(maker, 'Maker updated scarf')
        expect((await prisma.craft.findUniqueOrThrow({ where: { id: craftId } })).title).toBe('Maker updated scarf')

        // Let the real upload reach Garage and Postgres, then lose the response
        // before the browser can issue any follow-up request.
        await admin.route('**/api/media/upload', async (route) => {
            const response = await route.fetch()
            expect(response.status()).toBe(201)
            const { id } = await response.json()
            mediaIds.push(id)
            await route.abort('connectionreset')
        }, { times: 1 })
        await admin.goto(`/admin/artisans/${artisanId}/media`)
        await admin.locator('input[type=file]').setInputFiles(imagePath)
        await expect.poll(() => mediaIds.length).toBe(2)
        const galleryId = mediaIds[1]
        expect(await prisma.mediaAttachment.count({
            where: { mediaId: galleryId, entityType: 'Artisan', entityId: artisanId, attachmentType: 'GALLERY' },
        })).toBe(1)

        await admin.goto(`/crafts/create?id=${craftId}`)
        await admin.getByRole('button', { name: /Photos and videos/ }).click()
        const stored = admin.waitForResponse(r => r.url().endsWith('/api/media/upload') && r.request().method() === 'POST')
        await admin.locator('input[type=file]').setInputFiles('public/test/test_cr_no_manifest.png')
        const staffPhoto = await (await stored).json()
        expect(staffPhoto).toMatchObject({ uploaderId: adminId, managedForUserId: makerId })
        mediaIds.push(staffPhoto.id)
        await admin.getByRole('button', { name: 'From gallery', exact: true }).click()
        await admin.locator('button').filter({
            has: admin.locator(`img[src="/api/media/${galleryId}"]`),
        }).click()
        await admin.getByRole('button', { name: 'Back to review' }).click()
        await saveTitle(admin, 'Admin updated scarf')
        const pictures = await prisma.mediaAttachment.findMany({
            where: { entityType: 'Craft', entityId: craftId },
            select: { mediaId: true },
        })
        expect(pictures.map(({ mediaId }) => mediaId).sort()).toEqual([legacy.id, galleryId, staffPhoto.id].sort())
        expect(await prisma.adminAuditLog.count({
            where: { actorUserId: adminId, action: 'craft.update', entityId: artisanId },
        })).toBe(1)
        await admin.goto('/admin/artisans/' + artisanId + '/edit')
        const photoInputs = admin.locator('#photos input[type=file]')
        await expect(photoInputs).toHaveCount(2)
        for (const [index, attachmentType] of (['COVER', 'HERO'] as const).entries()) {
            const attached = admin.waitForResponse(r => r.url().endsWith('/api/media/attachments') && r.request().method() === 'POST')
            await photoInputs.nth(index).setInputFiles('public/test/test_cr_no_manifest.png')
            const response = await attached
            expect(response.status()).toBe(201)
            const item = await response.json()
            expect(item).toMatchObject({ entityId: artisanId, attachmentType })
            mediaIds.push(item.mediaId)
            expect(await prisma.mediaFile.findUnique({ where: { id: item.mediaId } })).toMatchObject({
                uploaderId: adminId, managedForUserId: makerId,
            })
        }
    } finally {
        for (const id of mediaIds) await admin.request.delete(`/api/media/${id}`)
        if (craftId) await admin.request.delete(`/api/crafts/${craftId}`)
        await prisma.adminAuditLog.deleteMany({ where: { actorUserId: { in: userIds } } })
        await prisma.user.deleteMany({ where: { id: { in: userIds } } })
        await prisma.$disconnect()
        await admin.close()
    }
})
