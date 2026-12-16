import { NextRequest, NextResponse } from 'next/server'
import { prisma } from '@/lib/prisma'
import { BUCKET_NAME, initGarage } from '@/lib/object-store'
import { storeNewMedia } from '@/lib/store-new-media'
import { randomUUID } from 'crypto'
import { fileUploadSchema, resolveMimeType } from '@/lib/validations/media'
import { handleValidationError, errorResponse } from '@/lib/validations/types'
import { z, ZodError } from 'zod'
import { requireActiveArtisan } from '@/lib/auth-guard'

import { C2PAService } from '@/lib/c2pa-service'

const galleryUploadSchema = z.object({
    artisanId: z.uuid(),
    displayOrder: z.coerce.number().int().min(0).max(2147483647),
})

export async function POST(request: NextRequest) {
    const { session, unauthorized } = await requireActiveArtisan()
    if (unauthorized) return unauthorized

    try {
        const formData = await request.formData()
        const file = formData.get('file') as File

        if (!file) {
            return errorResponse('No file uploaded', 400)
        }

        // Validate file with Zod
        const validation = fileUploadSchema.safeParse({ file })
        if (!validation.success) {
            return handleValidationError(validation.error)
        }

        let managedFor: { userId: string; id: string } | null = null
        let gallery: { id: string; artisanId: string; displayOrder: number } | undefined
        if (formData.has('galleryArtisanId') || formData.has('galleryDisplayOrder')) {
            const target = galleryUploadSchema.parse({
                artisanId: formData.get('galleryArtisanId'),
                displayOrder: formData.get('galleryDisplayOrder') ?? undefined,
            })
            const artisan = await prisma.artisan.findUnique({
                where: { id: target.artisanId },
                select: { id: true, userId: true },
            })
            if (!artisan || (artisan.userId !== session!.user.id && session!.user.role !== 'ADMIN')) {
                return errorResponse('Forbidden', 403)
            }
            if (artisan.userId !== session!.user.id) managedFor = artisan
            gallery = { id: randomUUID(), ...target }
        }

        if (formData.has('managedArtisanId')) {
            if (gallery) return errorResponse('Conflicting upload targets', 400)
            const id = z.uuid().parse(formData.get('managedArtisanId'))
            const maker = await prisma.artisan.findUnique({ where: { id }, select: { id: true, userId: true } })
            if (!maker || (maker.userId !== session!.user.id && session!.user.role !== 'ADMIN')) {
                return errorResponse('Forbidden', 403)
            }
            if (maker.userId !== session!.user.id) managedFor = maker
        }
        await initGarage()
        const fileId = randomUUID()
        const fileExtension = `.${file.name.split('.').pop()}`
        const objectKey = `${fileId}${fileExtension}`
        // Falls back to the extension when the browser reported no usable type,
        // so the stored row is never classified as an image by default.
        const mimeType = resolveMimeType(file.name, file.type)

        let uploadBuffer = Buffer.from(await file.arrayBuffer()) as Buffer
        let fileSize = file.size

        if (mimeType.startsWith('image/')) {
            try {
                const manifestResult = await C2PAService.inspectManifest(uploadBuffer)
                if (manifestResult.hasManifest) {
                    if (!manifestResult.authentic) {
                        return errorResponse(
                            "This image contains invalid or tampered content credentials and cannot be accepted.",
                            403
                        )
                    }
                    if (manifestResult.creatorUserId !== session!.user.id &&
                        !(managedFor && manifestResult.creatorUserId === managedFor.userId)) {
                        return errorResponse(
                            "This image contains content credentials from a different creator. To respect authorship and prevent copying, we cannot accept uploads of other creators' works.",
                            403
                        )
                    }
                } else if (!managedFor) {
                    // Check if C2PA is set up for the user
                    const userSecretsCount = await prisma.userSecrets.count({
                        where: { userId: session!.user.id, type: { in: ['C2PA_PRIV', 'C2PA_PUB'] } }
                    })
                    if (userSecretsCount === 2) {
                        const signedBuffer = await C2PAService.initializeManifest(
                            session!.user.id,
                            uploadBuffer,
                            mimeType
                        )
                        uploadBuffer = signedBuffer
                        fileSize = signedBuffer.byteLength
                    }
                }
            } catch (err: any) {
                console.error('C2PA processing error:', err)
                if (err.message && err.message.includes('creator')) {
                    return errorResponse(err.message, 403)
                }
                return errorResponse(err.message || 'C2PA processing failed', 500)
            }
        }

        const mediaFile = await storeNewMedia({
            id: fileId, filename: objectKey, originalName: file.name, mimeType,
            size: fileSize, bucket: BUCKET_NAME, objectKey, uploaderId: session!.user.id, managedForUserId: managedFor?.userId,
        }, uploadBuffer, { 'original-name': file.name }, gallery)

        return NextResponse.json(
            gallery ? { ...mediaFile, attachmentId: gallery.id } : mediaFile,
            { status: 201 },
        )
    } catch (error) {
        if (error instanceof ZodError) {
            return handleValidationError(error)
        }
        console.error('Error uploading file:', error)
        return errorResponse('Failed to upload file', 500)
    }
}
