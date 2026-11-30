'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Link } from '@/i8n/navigation'
import {
    ArrowRight,
    BookOpen,
    Camera,
    CheckCircle2,
    Circle,
    Clock,
    Eye,
    Image as ImageIcon,
    MapPin,
    Package,
    Pencil,
    QrCode,
    Sparkles,
    Type,
    X,
    type LucideIcon,
} from 'lucide-react'
import type { ArtisanProgress, ProgressStep, ProgressStepKey } from '@/lib/artisan-progress'
import { ArtisanQRCard } from '@/components/profile/ArtisanQRCard'

const STEP_ICON: Record<ProgressStepKey, LucideIcon> = {
    story: BookOpen,
    craft: Package,
    photo: Camera,
    bio: Type,
    location: MapPin,
    experience: Clock,
    cover: ImageIcon,
}

type Translate = ReturnType<typeof useTranslations<'ownerPage'>>

/** The story has three states; the other steps are simply done or not. */
function stepCopy(t: Translate, step: ProgressStep, progress: ArtisanProgress) {
    if (step.key === 'story' && progress.story.state === 'draft') {
        return {
            title: t('steps.storyDraft.title'),
            body: t('steps.storyDraft.body', {
                step: progress.story.step,
                total: progress.story.totalSteps,
            }),
            cta: t('steps.storyDraft.cta'),
        }
    }
    return {
        title: t(`steps.${step.key}.title`),
        body: t(`steps.${step.key}.body`),
        cta: t(`steps.${step.key}.cta`),
    }
}

/**
 * Shown above an artisan's own public page, to them alone. It says what the
 * page still lacks and links each gap to the exact place it is filled. After
 * sign-in (welcome) it opens with the full list; on later visits it stays
 * compact so the page itself is what they look at.
 */
export function OwnerPanel({
    progress,
    firstName,
    slug,
    profileUrl,
    welcome,
}: {
    progress: ArtisanProgress
    firstName: string
    slug: string
    profileUrl: string
    welcome: boolean
}) {
    const t = useTranslations('ownerPage')
    const [showQr, setShowQr] = useState(false)
    const [listOpen, setListOpen] = useState(welcome && !progress.complete)
    const percent = Math.round((progress.doneCount / progress.total) * 100)
    const next = progress.next
    const nextCopy = next ? stepCopy(t, next, progress) : null
    const NextIcon = next ? STEP_ICON[next.key] : Sparkles

    const heading = welcome
        ? t('welcomeBack', { name: firstName })
        : t(progress.complete ? 'completeTitle' : 'title')

    return (
        <section aria-labelledby="owner-panel-title" className="sc-container pt-6">
            <div
                className="sc-card p-5 sm:p-6"
                style={{ borderColor: 'color-mix(in srgb, var(--sc-accent) 35%, transparent)' }}
            >
                {/* Header: who this is for, and the page-level tools */}
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0">
                        <p className="sc-eyebrow">{t('eyebrow')}</p>
                        <h2
                            id="owner-panel-title"
                            className="mt-1 text-xl font-semibold tracking-tight sm:text-2xl"
                            style={{ color: 'var(--sc-ink)', fontFamily: 'var(--sc-font-display)' }}
                        >
                            {heading}
                        </h2>
                        <p className="mt-1 text-sm" style={{ color: 'var(--sc-text-soft)' }}>
                            {progress.complete ? t('completeBody') : t('onlyYou')}
                        </p>
                    </div>
                    <div className="flex flex-wrap gap-2">
                        <Link
                            href="/profile/edit"
                            className="sc-btn sc-btn--ghost inline-flex items-center gap-1.5 !px-3 !py-2 text-sm"
                        >
                            <Pencil className="h-4 w-4" />
                            {t('editProfile')}
                        </Link>
                        <Link
                            href={`/artisans/${slug}?preview=1`}
                            className="sc-btn sc-btn--ghost inline-flex items-center gap-1.5 !px-3 !py-2 text-sm"
                        >
                            <Eye className="h-4 w-4" />
                            {t('preview')}
                        </Link>
                        <button
                            type="button"
                            onClick={() => setShowQr((v) => !v)}
                            aria-expanded={showQr}
                            className="sc-btn sc-btn--ghost inline-flex items-center gap-1.5 !px-3 !py-2 text-sm"
                        >
                            <QrCode className="h-4 w-4" />
                            {showQr ? t('hideQr') : t('showQr')}
                        </button>
                    </div>
                </div>

                {/* Progress */}
                <div className="mt-5">
                    <div
                        className="flex items-center justify-between text-xs font-semibold"
                        style={{ color: 'var(--sc-text-soft)' }}
                    >
                        <span>
                            {t('progress', { done: progress.doneCount, total: progress.total })}
                        </span>
                        <span>{percent}%</span>
                    </div>
                    <div
                        className="mt-1.5 h-2 overflow-hidden rounded-full"
                        style={{ background: 'var(--sc-border)' }}
                        role="progressbar"
                        aria-valuemin={0}
                        aria-valuemax={progress.total}
                        aria-valuenow={progress.doneCount}
                        aria-label={t('progress', {
                            done: progress.doneCount,
                            total: progress.total,
                        })}
                    >
                        <div
                            className="h-full rounded-full transition-all"
                            style={{ width: `${percent}%`, background: 'var(--sc-accent)' }}
                        />
                    </div>
                </div>

                {/* The one thing to do next, as a single clear action */}
                {next && nextCopy && (
                    <div
                        className="mt-5 flex flex-col gap-4 rounded-xl p-4 sm:flex-row sm:items-center sm:justify-between"
                        style={{
                            background: 'color-mix(in srgb, var(--sc-accent) 8%, transparent)',
                        }}
                    >
                        <div className="flex items-start gap-3">
                            <span
                                className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                                style={{
                                    background:
                                        'color-mix(in srgb, var(--sc-accent) 16%, transparent)',
                                    color: 'var(--sc-accent)',
                                }}
                            >
                                <NextIcon className="h-5 w-5" />
                            </span>
                            <div>
                                <p
                                    className="text-xs font-bold uppercase tracking-wider"
                                    style={{ color: 'var(--sc-accent)' }}
                                >
                                    {t('nextUp')}
                                </p>
                                <p className="font-semibold" style={{ color: 'var(--sc-ink)' }}>
                                    {nextCopy.title}
                                </p>
                                <p className="text-sm" style={{ color: 'var(--sc-text-soft)' }}>
                                    {nextCopy.body}
                                </p>
                            </div>
                        </div>
                        <Link
                            href={next.href}
                            className="sc-btn sc-btn--primary inline-flex shrink-0 items-center justify-center gap-1.5 !px-4 !py-2.5 text-sm"
                        >
                            {nextCopy.cta}
                            <ArrowRight className="h-4 w-4 rtl:rotate-180" />
                        </Link>
                    </div>
                )}

                {/* Every step, each with its own action */}
                {!progress.complete && (
                    <div className="mt-4">
                        <button
                            type="button"
                            onClick={() => setListOpen((v) => !v)}
                            aria-expanded={listOpen}
                            aria-controls="owner-panel-steps"
                            className="text-sm font-medium underline-offset-4 hover:underline"
                            style={{ color: 'var(--sc-accent)' }}
                        >
                            {listOpen ? t('hideSteps') : t('showSteps')}
                        </button>
                        {listOpen && (
                            <ul
                                id="owner-panel-steps"
                                className="mt-3 divide-y"
                                style={{ borderColor: 'var(--sc-border)' }}
                            >
                                {progress.steps.map((step) => {
                                    const copy = stepCopy(t, step, progress)
                                    const Icon = STEP_ICON[step.key]
                                    return (
                                        <li
                                            key={step.key}
                                            className="flex flex-wrap items-center justify-between gap-3 py-3"
                                            style={{ borderColor: 'var(--sc-border)' }}
                                        >
                                            <div className="flex min-w-0 items-center gap-3">
                                                {step.done ? (
                                                    <CheckCircle2
                                                        className="h-5 w-5 shrink-0"
                                                        style={{ color: 'var(--sc-teal)' }}
                                                        aria-hidden
                                                    />
                                                ) : (
                                                    <Circle
                                                        className="h-5 w-5 shrink-0"
                                                        style={{ color: 'var(--sc-text-muted)' }}
                                                        aria-hidden
                                                    />
                                                )}
                                                <Icon
                                                    className="h-4 w-4 shrink-0"
                                                    style={{ color: 'var(--sc-text-muted)' }}
                                                />
                                                <span
                                                    className={`text-sm ${step.done ? 'line-through' : 'font-medium'}`}
                                                    style={{
                                                        color: step.done
                                                            ? 'var(--sc-text-muted)'
                                                            : 'var(--sc-text)',
                                                    }}
                                                >
                                                    {copy.title}
                                                    {step.done && (
                                                        <span className="sr-only">
                                                            {' '}
                                                            — {t('done')}
                                                        </span>
                                                    )}
                                                </span>
                                            </div>
                                            {!step.done && (
                                                <Link
                                                    href={step.href}
                                                    className="sc-btn sc-btn--ghost inline-flex items-center gap-1 !px-3 !py-1.5 text-sm"
                                                >
                                                    {copy.cta}
                                                    <ArrowRight className="h-3.5 w-3.5 rtl:rotate-180" />
                                                </Link>
                                            )}
                                        </li>
                                    )
                                })}
                            </ul>
                        )}
                    </div>
                )}

                {showQr && (
                    <div className="relative mt-5">
                        <button
                            type="button"
                            onClick={() => setShowQr(false)}
                            aria-label={t('hideQr')}
                            className="absolute end-3 top-3 z-10 rounded-md p-1.5 hover:bg-black/5"
                        >
                            <X className="h-4 w-4" />
                        </button>
                        <ArtisanQRCard profileUrl={profileUrl} privateNote />
                    </div>
                )}
            </div>
        </section>
    )
}

/**
 * Stands in, for the owner only, where a missing section would be on their
 * page: the gap is shown in place, with the button that fills it.
 */
export function OwnerGapPrompt({
    stepKey,
    progress,
}: {
    stepKey: ProgressStepKey
    progress: ArtisanProgress
}) {
    const t = useTranslations('ownerPage')
    const step = progress.steps.find((s) => s.key === stepKey)
    if (!step || step.done) return null
    const Icon = STEP_ICON[stepKey]
    const copy = stepCopy(t, step, progress)

    return (
        <div
            className="flex flex-col gap-4 rounded-2xl border-2 border-dashed p-5 sm:flex-row sm:items-center sm:justify-between"
            style={{ borderColor: 'color-mix(in srgb, var(--sc-accent) 35%, transparent)' }}
        >
            <div className="flex items-start gap-3">
                <span
                    className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full"
                    style={{
                        background: 'color-mix(in srgb, var(--sc-accent) 12%, transparent)',
                        color: 'var(--sc-accent)',
                    }}
                >
                    <Icon className="h-5 w-5" />
                </span>
                <div>
                    <p className="font-semibold" style={{ color: 'var(--sc-ink)' }}>
                        {copy.title}
                    </p>
                    <p className="text-sm" style={{ color: 'var(--sc-text-soft)' }}>
                        {copy.body}
                    </p>
                    <p className="mt-1 text-xs" style={{ color: 'var(--sc-text-muted)' }}>
                        {t('onlyYouSeeThis')}
                    </p>
                </div>
            </div>
            <Link
                href={step.href}
                className="sc-btn sc-btn--primary inline-flex shrink-0 items-center justify-center gap-1.5 !px-4 !py-2.5 text-sm"
            >
                {copy.cta}
                <ArrowRight className="h-4 w-4 rtl:rotate-180" />
            </Link>
        </div>
    )
}

/** Above the page while its owner previews it, the way back to their tools. */
export function OwnerPreviewBar({ slug }: { slug: string }) {
    const t = useTranslations('ownerPage')
    return (
        <div
            className="sticky top-0 z-30 border-b"
            style={{ background: 'var(--sc-ink)', borderColor: 'var(--sc-border-on-dark)' }}
        >
            <div className="sc-container flex flex-wrap items-center justify-between gap-2 py-2.5">
                <p
                    className="flex items-center gap-2 text-sm"
                    style={{ color: 'var(--sc-text-on-dark)' }}
                >
                    <Eye className="h-4 w-4 shrink-0" />
                    {t('previewing')}
                </p>
                <Link
                    href={`/artisans/${slug}`}
                    className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm font-medium"
                    style={{ background: 'var(--sc-accent)', color: '#fff' }}
                >
                    <Pencil className="h-4 w-4" />
                    {t('backToPage')}
                </Link>
            </div>
        </div>
    )
}
