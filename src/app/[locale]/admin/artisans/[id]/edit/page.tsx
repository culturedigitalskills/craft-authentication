import { notFound } from 'next/navigation'
import { prisma } from '@/lib/prisma'
import { requireAdminSession } from '@/lib/auth-guard'
import { ArtisanProfileForm } from '@/components/profile/ArtisanProfileForm'
import { PROFILE_FORM_SELECT, findProfileImages } from '@/lib/artisan-profile-form'

interface PageProps {
    params: Promise<{ id: string }>
}

/**
 * An artisan's profile, edited by a site admin.
 *
 * The same form the artisan uses on their own profile, so correcting a typo,
 * a broken link or a photo on somebody's behalf needs no second editor. The
 * update endpoint already admits an admin and records the change in the admin
 * activity log.
 */
export default async function AdminArtisanEditPage({ params }: PageProps) {
    await requireAdminSession()
    const { id } = await params

    const artisan = await prisma.artisan.findUnique({
        where: { id },
        select: PROFILE_FORM_SELECT,
    })
    if (!artisan) notFound()

    const images = await findProfileImages(artisan.id)

    return (
        <ArtisanProfileForm
            artisan={artisan}
            {...images}
            adminEditingName={`${artisan.firstName} ${artisan.lastName}`.trim()}
        />
    )
}
