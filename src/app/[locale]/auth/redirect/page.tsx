import { getLocale } from 'next-intl/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { redirect } from '@/i8n/navigation'
import { loadArtisanProgress } from '@/lib/artisan-progress'

/**
 * Where every sign-in lands (password and Google alike) before going on.
 *
 * An artisan goes to their own page. If it still lacks something (their story,
 * a first craft, a photo...) it opens with the welcome checklist, so each
 * sign-in says plainly what to do next and links straight to it.
 */
export default async function AuthRedirectPage() {
    const session = await auth()
    const locale = await getLocale()
    if (!session?.user) return redirect({ href: '/login', locale })

    const artisan = await prisma.artisan.findUnique({
        where: { userId: session.user.id },
        select: {
            id: true,
            slug: true,
            deletedAt: true,
            bio: true,
            country: true,
            yearsOfExperience: true,
            learningSource: true,
        },
    })

    if (!artisan) return redirect({ href: '/onboarding', locale })
    // A hidden or removed page is not shown, its owner included.
    if (artisan.deletedAt) return redirect({ href: '/crafts', locale })

    const progress = await loadArtisanProgress(artisan)
    const href = progress.complete
        ? `/artisans/${artisan.slug}`
        : `/artisans/${artisan.slug}?welcome=1`
    return redirect({ href, locale })
}
