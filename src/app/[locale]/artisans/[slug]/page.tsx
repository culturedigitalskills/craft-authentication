import { formatLocation } from '@/data/locations'
import { LocalizedCount } from '@/components/shared/LocalizedCount'

import { getTranslations as getInterfaceTranslations } from 'next-intl/server'
import { publicMetadata } from '@/i8n/seo'
import { getLocale } from 'next-intl/server'
import { prisma } from '@/lib/prisma'
import { auth } from '@/lib/auth'
import { notFound } from 'next/navigation'
import { redirect } from '@/i8n/navigation'
import { Link } from '@/i8n/navigation'
import { MapPin, Clock, GraduationCap, Users, Globe } from 'lucide-react'
import { FaInstagram, FaFacebook, FaXTwitter, FaYoutube, FaTiktok } from 'react-icons/fa6'
import { GalleryGrid } from '@/components/shared/GalleryGrid'
import { getTranslations } from 'next-intl/server'
import type { Metadata } from 'next'
import { ANSWER_KEYS } from '@/lib/validations/craftStory'
import { editionAnswers } from '@/lib/story-publication'
import { captionTracksFor, type CaptionTracks } from '@/lib/translation/captions'
import { readChapterMarks } from '@/lib/film/markers'
import { StoryFilmHero } from '@/components/artisan/StoryFilmHero'
import { AdminArtisanActions } from '@/components/artisan/AdminArtisanActions'
import { getCraftPrimaryImageMap } from '@/lib/craft'
import { ScMedia } from '@/components/sc/ScMedia'
import { PortraitFallback, IndigoDotsCover } from '@/components/sc/fallbacks'
import { SectionHeader } from '@/components/sc/SectionHeader'
import { OwnerPanel, OwnerGapPrompt, OwnerPreviewBar } from '@/components/artisan/OwnerPanel'
import { loadArtisanProgress } from '@/lib/artisan-progress'
import { siteBaseUrl } from '@/lib/site-url'
import {
    TranslatedText,
    TranslationScope,
    TranslationToggle,
} from '@/components/shared/TranslatedText'
import {
    artisanSources,
    storySources,
    translationsFor,
    type DisplayTranslation,
} from '@/lib/translation/service'

interface PageProps {
    params: Promise<{ slug: string }>
    // Owner-only: preview=1 shows the page exactly as visitors see it, and
    // welcome=1 (set by the sign-in redirect) opens the owner's checklist.
    searchParams?: Promise<{ preview?: string; welcome?: string }>
}

export async function generateMetadata({ params }: PageProps): Promise<Metadata> {
    const { slug } = await params
    const artisan = await prisma.artisan.findFirst({
        where: { OR: [{ slug }, { previousSlugs: { has: slug } }], deletedAt: null },
        select: { id: true, slug: true, firstName: true, lastName: true, bio: true },
    })
    if (!artisan) return { robots: { index: false, follow: false } }

    const title = artisan.firstName + ' ' + artisan.lastName
    const description = artisan.bio?.slice(0, 160) || undefined
    const base = publicMetadata('/artisans/' + artisan.slug, 'en', title, description)

    // Use profile photo as OG image if available
    const photoAttachment = await prisma.mediaAttachment.findFirst({
        where: {
            entityType: 'Artisan',
            entityId: artisan.id,
            attachmentType: 'HERO',
            isPrimary: true,
        },
        select: { mediaId: true },
    })
    const ogImage = photoAttachment ? `/api/media/${photoAttachment.mediaId}` : undefined

    return {
        ...base,
        openGraph: {
            ...base.openGraph,
            title,
            description,
            type: 'profile',
            ...(ogImage && { images: [{ url: ogImage, alt: title }] }),
        },
        twitter: {
            card: ogImage ? 'summary_large_image' : 'summary',
            title,
            description,
            ...(ogImage && { images: [ogImage] }),
        },
    }
}

export default async function ArtisanPublicProfilePage({ params, searchParams }: PageProps) {
    const tStory = await getInterfaceTranslations('craftStory')
    const tui = await getInterfaceTranslations('interface')

    const { slug } = await params
    const t = await getTranslations('artisanProfile')

    // Read before the profile is loaded, because an admin is allowed to see a
    // removed one. Removal is reversible, and this page is where it is undone,
    // so hiding it from an admin too would leave nothing able to restore it.
    const session = await auth()
    const isAdmin = session?.user?.role === 'ADMIN'

    const artisan = await prisma.artisan.findFirst({
        where: {
            OR: [{ slug }, { previousSlugs: { has: slug } }],
            ...(isAdmin ? {} : { deletedAt: null }),
        },
        select: {
            id: true,
            userId: true,
            slug: true,
            deletedAt: true,
            firstName: true,
            lastName: true,
            bio: true,
            autoTranslate: true,
            yearsOfExperience: true,
            learningSource: true,
            country: true,
            region: true,
            socialInstagram: true,
            socialFacebook: true,
            socialTwitter: true,
            socialTiktok: true,
            socialYoutube: true,
            website: true,
            hashtags: true,
            user: { select: { email: true } },
            memberships: {
                where: { leftDate: null },
                select: {
                    role: true,
                    group: {
                        select: {
                            name: true,
                            slug: true,
                        },
                    },
                },
            },
        },
    })

    if (!artisan) notFound()

    const query = (await searchParams) ?? {}

    // Requested via a retired slug — send to the current canonical URL.
    if (artisan.slug !== slug) {
        // Keep the owner's mode across a rename, so saving a new name from the
        // editor (which links to the old slug) still lands on their own view.
        const keep = new URLSearchParams()
        if (query.preview === '1') keep.set('preview', '1')
        if (query.welcome === '1') keep.set('welcome', '1')
        const suffix = keep.size ? `?${keep}` : ''
        return redirect({ href: `/artisans/${artisan.slug}${suffix}`, locale: await getLocale() })
    }

    // The owner sees the same page as everyone, plus their own tools and the
    // gaps still to fill, unless they asked to preview it as a visitor. Nothing
    // owner-only is read for anyone else, so it cannot reach the public HTML.
    const isOwner = session?.user?.id === artisan.userId
    const ownerView = isOwner && query.preview !== '1'
    const progress = ownerView ? await loadArtisanProgress(artisan) : null

    // Fetch the artisan's public crafts
    const craftRecords = await prisma.craft.findMany({
        where: { artisanId: artisan.id, isPublic: true, deletedAt: null },
        select: { id: true, title: true },
        orderBy: { createdAt: 'desc' },
        take: 6,
    })

    const craftImageMap = await getCraftPrimaryImageMap(craftRecords.map((c) => c.id))
    const crafts = craftRecords.map((record) => ({
        id: record.id,
        name: record.title,
        imageUrl: craftImageMap.has(record.id)
            ? `/api/media/${craftImageMap.get(record.id)}`
            : null,
    }))

    const photoAttachment = await prisma.mediaAttachment.findFirst({
        where: {
            entityType: 'Artisan',
            entityId: artisan.id,
            attachmentType: 'HERO',
            isPrimary: true,
        },
        select: { mediaId: true },
    })

    const photoUrl = photoAttachment ? `/api/media/${photoAttachment.mediaId}` : null

    const coverAttachment = await prisma.mediaAttachment.findFirst({
        where: {
            entityType: 'Artisan',
            entityId: artisan.id,
            attachmentType: 'COVER',
            isPrimary: true,
        },
        select: { mediaId: true },
    })

    const coverUrl = coverAttachment ? `/api/media/${coverAttachment.mediaId}` : null

    const galleryAttachments = await prisma.mediaAttachment.findMany({
        where: {
            entityType: 'Artisan',
            entityId: artisan.id,
            attachmentType: 'GALLERY',
            isPublic: true,
        },
        select: { id: true, mediaId: true, media: { select: { mimeType: true } } },
        orderBy: { displayOrder: 'asc' },
    })

    const galleryImages = galleryAttachments.map((a) => ({
        id: a.id,
        mediaId: a.mediaId,
        url: `/api/media/${a.mediaId}`,
        mimeType: a.media.mimeType,
    }))

    // A removed artisan is visible to admins alone, and their media is served
    // to admins alone too. Next's optimizer refetches without cookies, so it
    // cannot load any of it: these have to be direct, credentialed requests or
    // the page an admin restores from renders with every image broken.
    const mediaNeedsCredentials = Boolean(artisan.deletedAt)

    const edition = await prisma.storyPublication.findFirst({
        where: { story: { artisanId: artisan.id, status: 'PUBLISHED' } },
    })
    const story = edition ? editionAnswers(edition.answers as Parameters<typeof editionAnswers>[0]) : null
    const publicFilmId = edition?.filmMediaId ?? null
    const hasPublicStory = publicFilmId || edition?.summaryText?.trim() ||
        (story && ANSWER_KEYS.some(key => story[`answer${key}Text`]?.trim()))
    const locale = await getLocale()
    const locationText = formatLocation(artisan.country, artisan.region, locale) || null

    // What the artisan wrote, in the visitor's language when a machine
    // translation exists; missing ones are queued and the original is shown.
    const translate = artisan.autoTranslate && !artisan.deletedAt
    const profileText = await translationsFor(
        'Artisan',
        artisan.id,
        artisanSources(artisan),
        locale,
        translate,
    )
    let storyText: Record<string, DisplayTranslation> = {}
    if (edition)
        storyText = await translationsFor(
            'CraftStory',
            edition.storyId,
            storySources(edition),
            locale,
            translate,
        )
    // Captions as spoken, plus the visitor's language once it is translated.
    let captionTracks: Record<string, CaptionTracks> = {}
    if (publicFilmId)
        captionTracks = await captionTracksFor(
            [publicFilmId],
            locale,
            translate,
        )
    const firstSource = (t: Record<string, DisplayTranslation>) =>
        Object.values(t)[0]?.sourceLang ?? null

    const socials = [
        artisan.socialInstagram && {
            Icon: FaInstagram,
            label: `@${artisan.socialInstagram}`,
            href: `https://instagram.com/${artisan.socialInstagram}`,
        },
        artisan.socialFacebook && {
            Icon: FaFacebook,
            label: artisan.socialFacebook,
            href: `https://facebook.com/${artisan.socialFacebook}`,
        },
        artisan.socialTwitter && {
            Icon: FaXTwitter,
            label: `@${artisan.socialTwitter}`,
            href: `https://x.com/${artisan.socialTwitter}`,
        },
        artisan.socialTiktok && {
            Icon: FaTiktok,
            label: `@${artisan.socialTiktok}`,
            href: `https://tiktok.com/@${artisan.socialTiktok}`,
        },
        artisan.socialYoutube && {
            Icon: FaYoutube,
            label: artisan.socialYoutube,
            href: `https://youtube.com/@${artisan.socialYoutube}`,
        },
        artisan.website && {
            Icon: Globe,
            label: artisan.website.replace(/^https?:\/\//, ''),
            href: artisan.website,
        },
    ].filter(Boolean) as {
        Icon: React.ComponentType<{ className?: string }>
        label: string
        href: string
    }[]

    return (
        <TranslationScope>
            {/* Admin moderation sits above the profile rather than in a separate
                console, so acting on an artisan happens where the admin found
                them. Nobody else can see this, and for a removed artisan this
                page is admin-only and the restore here is the only way back. */}
            {isAdmin && (
                <div className="sc-container pt-6">
                    <AdminArtisanActions
                        artisanId={artisan.id}
                        artisanName={`${artisan.firstName} ${artisan.lastName}`.trim()}
                        isRemoved={Boolean(artisan.deletedAt)}
                    />
                </div>
            )}

            {isOwner && !ownerView && <OwnerPreviewBar slug={artisan.slug} />}

            {progress && (
                <OwnerPanel
                    progress={progress}
                    firstName={artisan.firstName}
                    slug={artisan.slug}
                    profileUrl={`${siteBaseUrl()}/artisans/${artisan.slug}`}
                    welcome={query.welcome === '1'}
                />
            )}

            {/* ── Hero: cover band + overlapping portrait ── */}
            <section className="relative">
                <div className="relative h-56 w-full overflow-hidden sm:h-72">
                    <ScMedia
                        src={coverUrl}
                        alt={tui('cover')}
                        fallback={<IndigoDotsCover />}
                        sizes="100vw"
                        priority
                        unoptimized={mediaNeedsCredentials}
                    />
                </div>

                <div className="sc-container">
                    <div className="-mt-16 flex flex-col items-start gap-4 sm:-mt-20 sm:flex-row sm:items-start">
                        <div
                            className="relative h-32 w-32 shrink-0 overflow-hidden rounded-full sm:h-40 sm:w-40"
                            style={{
                                border: '4px solid var(--sc-surface)',
                                boxShadow: 'var(--sc-shadow-hero)',
                            }}
                        >
                            <ScMedia
                                src={photoUrl}
                                alt={`${artisan.firstName} ${artisan.lastName}`}
                                fallback={
                                    <PortraitFallback
                                        name={`${artisan.firstName} ${artisan.lastName}`}
                                    />
                                }
                                sizes="160px"
                                priority
                                unoptimized={mediaNeedsCredentials}
                            />
                        </div>
                        <div className="sm:pt-24">
                            <p className="sc-eyebrow">{t('about')}</p>
                            <h1 className="sc-h1 mt-1" style={{ fontSize: '44px' }}>
                                {artisan.firstName} {artisan.lastName}
                            </h1>
                            {/* Stat chips */}
                            <div
                                className="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm"
                                style={{ color: 'var(--sc-text-soft)' }}
                            >
                                {artisan.yearsOfExperience !== null && (
                                    <span className="flex items-center gap-1.5">
                                        <Clock
                                            className="h-4 w-4"
                                            style={{ color: 'var(--sc-accent)' }}
                                        />
                                        <LocalizedCount
                                            kind="experienceYears"
                                            count={artisan.yearsOfExperience}
                                        />
                                    </span>
                                )}
                                {artisan.learningSource && (
                                    <span className="flex items-center gap-1.5">
                                        <GraduationCap
                                            className="h-4 w-4"
                                            style={{ color: 'var(--sc-accent)' }}
                                        />
                                        <TranslatedText
                                            original={artisan.learningSource}
                                            translation={profileText.learningSource}
                                        />
                                    </span>
                                )}
                                {locationText && (
                                    <span className="flex items-center gap-1.5">
                                        <MapPin
                                            className="h-4 w-4"
                                            style={{ color: 'var(--sc-accent)' }}
                                        />
                                        {locationText}
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            </section>

            {/* ── Story column + rail ── */}
            <div className="sc-container py-12">
                <div className="sc-split">
                    {/* Main story column */}
                    <div className="flex flex-col gap-12">
                        {artisan.bio ? (
                            <TranslatedText
                                as="p"
                                className="sc-lead whitespace-pre-line"
                                original={artisan.bio}
                                translation={profileText.bio}
                            />
                        ) : (
                            progress && <OwnerGapPrompt stepKey="bio" progress={progress} />
                        )}

                        {edition && !hasPublicStory && (ownerView || isAdmin) && (
                            <p className="rounded border border-border p-3">
                                {tStory('studio.legacyStory')}{' '}
                                <Link className="underline" href={ownerView ? '/onboarding/story' : '/admin/artisans/' + artisan.id + '/story'}>
                                    {tStory('studio.review')}
                                </Link>
                            </p>
                        )}
                        {!edition && progress && (
                            <OwnerGapPrompt stepKey="story" progress={progress} />
                        )}
                        <TranslationToggle
                            className="-mt-9"
                            active={Object.keys(profileText).length > 0}
                            sourceLang={firstSource(profileText)}
                        />

                        {hasPublicStory && story && edition && (
                            <section id="craft-story" className="scroll-mt-24 space-y-7">
                                <div>
                                    <p className="sc-eyebrow mb-2">{tStory('publicHeading')}</p>
                                    <h2 className="sc-h2">{tStory('publicTitle')}</h2>
                                </div>
                                <TranslationToggle
                                    active={Object.keys(storyText).length > 0}
                                    sourceLang={firstSource(storyText)}
                                />
                                {publicFilmId && <StoryFilmHero outputMediaId={publicFilmId}
                                    captions={captionTracks[publicFilmId]}
                                    chapters={readChapterMarks(edition.filmChapters)} />}
                                {edition.summaryText?.trim() ? (
                                    <TranslatedText as="p" className="sc-lead whitespace-pre-line"
                                        original={edition.summaryText} translation={storyText.summaryText} />
                                ) : ANSWER_KEYS.map(key => {
                                    const field = `answer${key}Text` as const
                                    const text = story[field]
                                    return text?.trim() ? <TranslatedText key={key} as="p"
                                        className="whitespace-pre-line" original={text} translation={storyText[field]} /> : null
                                })}
                            </section>
                        )}

                        {/* Crafts */}
                        {crafts.length === 0 && progress && (
                            <OwnerGapPrompt stepKey="craft" progress={progress} />
                        )}
                        {crafts.length > 0 && (
                            <div>
                                <SectionHeader title={t('crafts')} className="mb-6" />
                                <div className="grid gap-[var(--sc-grid-gap)] sm:grid-cols-2 md:grid-cols-3">
                                    {crafts.map((craft) => (
                                        <Link
                                            key={craft.id}
                                            href={`/crafts/${craft.id}`}
                                            className="sc-card group block"
                                        >
                                            <div className="relative aspect-square overflow-hidden">
                                                <ScMedia
                                                    src={craft.imageUrl}
                                                    alt={craft.name}
                                                    fallback={<IndigoDotsCover />}
                                                    sizes="(max-width: 768px) 50vw, 33vw"
                                                    unoptimized={mediaNeedsCredentials}
                                                    className="transition-transform duration-300 group-hover:scale-105"
                                                />
                                            </div>
                                            <p
                                                className="line-clamp-1 p-3 text-sm font-medium transition-colors group-hover:text-[color:var(--sc-accent)]"
                                                style={{ color: 'var(--sc-text)' }}
                                            >
                                                {craft.name}
                                            </p>
                                        </Link>
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Gallery (masonry) */}
                        {galleryImages.length > 0 && (
                            <div>
                                {/* Point the owner at the page where they can actually
                                    remove or hide an item. */}
                                <SectionHeader
                                    title={t('gallery')}
                                    className="mb-6"
                                    action={
                                        ownerView ? (
                                            <Link
                                                href="/media-gallery"
                                                className="text-sm font-medium"
                                                style={{ color: 'var(--sc-accent)' }}
                                            >
                                                {t('manageGallery')}
                                            </Link>
                                        ) : undefined
                                    }
                                />
                                <GalleryGrid
                                    images={galleryImages}
                                    artisanUserId={artisan.userId}
                                    unoptimized={mediaNeedsCredentials}
                                />
                            </div>
                        )}
                    </div>

                    {/* Rail: Connect + Communities + hashtags. The owner's printable
                        QR lives in their panel above, so it is never shown twice
                        and drops out with the rest of their tools in preview. */}
                    <aside className="sc-sticky flex flex-col gap-6">
                        {socials.length > 0 && (
                            <div className="sc-card p-5">
                                <p className="sc-eyebrow mb-3">{t('connectWith')}</p>
                                <div className="flex flex-col gap-2">
                                    {socials.map((s, i) => (
                                        <a
                                            key={i}
                                            href={s.href}
                                            target="_blank"
                                            rel="noopener noreferrer"
                                            className="flex items-center gap-2.5 text-sm transition-colors hover:text-[color:var(--sc-accent)]"
                                            style={{ color: 'var(--sc-text-soft)' }}
                                        >
                                            <s.Icon className="h-4 w-4 shrink-0" />
                                            <span className="truncate">{s.label}</span>
                                        </a>
                                    ))}
                                </div>
                            </div>
                        )}

                        {artisan.memberships.length > 0 && (
                            <div className="sc-card p-5">
                                <p className="sc-eyebrow mb-3 flex items-center gap-1.5">
                                    <Users className="h-3.5 w-3.5" />
                                    {t('groups')}
                                </p>
                                <div className="flex flex-col gap-2">
                                    {artisan.memberships.map((m) => (
                                        <Link
                                            key={m.group.slug}
                                            href={`/groups/${m.group.slug}`}
                                            className="flex items-center justify-between gap-2 text-sm transition-colors hover:text-[color:var(--sc-accent)]"
                                            style={{ color: 'var(--sc-text-soft)' }}
                                        >
                                            <span className="truncate">{m.group.name}</span>
                                            {m.role === 'ADMIN' && (
                                                <span
                                                    className="sc-badge shrink-0"
                                                    style={{ ['--t' as string]: 'var(--sc-teal)' }}
                                                >
                                                    {tui('admin')}
                                                </span>
                                            )}
                                        </Link>
                                    ))}
                                </div>
                            </div>
                        )}

                        {artisan.hashtags.length > 0 && (
                            <div className="flex flex-wrap gap-1.5">
                                {artisan.hashtags.map((tag) => (
                                    <span
                                        key={tag}
                                        className="sc-chip"
                                        style={{ cursor: 'default' }}
                                    >
                                        #{tag}
                                    </span>
                                ))}
                            </div>
                        )}
                    </aside>
                </div>
            </div>
        </TranslationScope>
    )
}
