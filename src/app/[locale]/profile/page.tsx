import { getLocale } from 'next-intl/server'
import { auth } from '@/lib/auth'
import { prisma } from '@/lib/prisma'
import { redirect } from '@/i8n/navigation'

/**
 * "My page": a stable address for the signed-in artisan's own page, so the
 * navbar, emails and old bookmarks never need to know the current slug. The
 * page itself is the public one, which shows its owner their editing tools.
 */
export default async function ProfilePage() {
    const session = await auth()
    const locale = await getLocale()
    if (!session?.user) return redirect({ href: '/login', locale })

    const artisan = await prisma.artisan.findUnique({
        where: { userId: session.user.id },
        select: { slug: true, deletedAt: true },
    })

    if (!artisan) return redirect({ href: '/onboarding/artisan', locale })
    // A hidden or removed page is not shown publicly, the owner included; the
    // account settings are where hiding is explained and undone.
    if (artisan.deletedAt) return redirect({ href: '/account', locale })
    return redirect({ href: `/artisans/${artisan.slug}`, locale })
}
