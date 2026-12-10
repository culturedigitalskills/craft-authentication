import { getLocale } from 'next-intl/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { redirect } from '@/i8n/navigation'
import { ArtisanProfileForm } from '@/components/profile/ArtisanProfileForm'
import { PROFILE_FORM_SELECT, findProfileImages } from '@/lib/artisan-profile-form'

export default async function ProfileEditPage() {
    const session = await auth()
    const locale = await getLocale()
    if (!session?.user) return redirect({ href: '/login', locale })

    const artisan = await prisma.artisan.findUnique({
        where: { userId: session.user.id },
        select: PROFILE_FORM_SELECT,
    })

    // A profile is created in onboarding; this page only edits one.
    if (!artisan) return redirect({ href: '/onboarding/artisan', locale })
    // A removed profile can no longer be changed (requireActiveArtisan refuses
    // the save), so send its owner to where hiding is explained and undone.
    if (artisan.deletedAt) return redirect({ href: '/account', locale })

    const [images, groupMemberships] = await Promise.all([
        findProfileImages(artisan.id),
        // The signed-in artisan's own memberships, so they can leave a group.
        prisma.artisanGroupMembership.findMany({
            where: { artisanId: artisan.id, leftDate: null },
            include: { group: { select: { id: true, name: true, slug: true } } },
            orderBy: { joinedDate: 'asc' },
        }),
    ])

    return (
        <ArtisanProfileForm
            artisan={artisan}
            {...images}
            myGroups={groupMemberships.map((m) => ({
                membershipId: m.id,
                role: m.role,
                group: m.group,
            }))}
        />
    )
}
