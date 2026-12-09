'use client'

import { normalizeHashtag, isValidHashtag } from '@/lib/validations/hashtag'

import { useState } from 'react'
import { useRouter } from '@/i8n/navigation'
import { useTranslations } from 'next-intl'
import { Link } from '@/i8n/navigation'
import { Input } from '@/components/ui/input'
import { Textarea } from '@/components/ui/textarea'
import { Label } from '@/components/ui/label'
import { Button } from '@/components/ui/button'
import { Card, CardContent } from '@/components/ui/card'
import { ProfilePhotoUpload } from './ProfilePhotoUpload'
import { CoverPhotoUpload } from './CoverPhotoUpload'
import { LocationSelect } from './LocationSelect'
import {
    ArrowLeft,
    ExternalLink,
    Users,
    Shield,
    LogOut,
    Loader2,
    Globe,
    Hash,
    X,
} from 'lucide-react'
import { FaInstagram, FaFacebook, FaXTwitter, FaYoutube, FaTiktok } from 'react-icons/fa6'
import { normalizeWebsite } from '@/lib/validations/artisan'

interface Artisan {
    id: string
    firstName: string
    lastName: string
    slug: string
    bio: string | null
    yearsOfExperience: number | null
    learningSource: string | null
    country: string | null
    region: string | null
    socialInstagram: string | null
    socialFacebook: string | null
    socialTwitter: string | null
    socialTiktok: string | null
    socialYoutube: string | null
    website: string | null
    hashtags: string[]
}

interface MyGroup {
    membershipId: string
    role: string
    group: { id: string; name: string; slug: string }
}

interface ArtisanProfileFormProps {
    artisan: Artisan
    photoUrl: string | null
    coverUrl: string | null
    photoAttachmentId?: string | null
    coverAttachmentId?: string | null
    myGroups?: MyGroup[]
    /**
     * Set when a site admin is editing somebody else's profile. The form then
     * speaks about the maker rather than to them; group membership stays the
     * maker's own business and is not offered.
     */
    adminEditingName?: string
}

// Sections carry ids so the owner's page can send an artisan straight to the
// field they are missing (/profile/edit#about) instead of the top of the form.
const sectionClass = 'scroll-mt-24 rounded-lg border border-border bg-card p-6'

/**
 * The artisan's profile editor. Creating a profile happens in onboarding, and
 * viewing it happens on the public page itself, which the owner sees with
 * their own controls; this is only where the fields are changed.
 */
export function ArtisanProfileForm({
    artisan,
    photoUrl,
    coverUrl,
    photoAttachmentId = null,
    coverAttachmentId = null,
    myGroups = [],
    adminEditingName,
}: ArtisanProfileFormProps) {
    const t = useTranslations('profile')
    const tOwner = useTranslations('ownerPage')
    const tAdmin = useTranslations('admin')
    const isAdminEdit = adminEditingName !== undefined
    const router = useRouter()
    const publicHref = `/artisans/${artisan.slug}`
    const [isSubmitting, setIsSubmitting] = useState(false)
    const [message, setMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null)

    const [firstName, setFirstName] = useState(artisan.firstName)
    const [lastName, setLastName] = useState(artisan.lastName)
    const [bio, setBio] = useState(artisan.bio ?? '')
    const [yearsOfExperience, setYearsOfExperience] = useState(
        artisan.yearsOfExperience?.toString() ?? '',
    )
    const [learningSource, setLearningSource] = useState(artisan.learningSource ?? '')
    const [country, setCountry] = useState<string | null>(artisan.country)
    const [region, setRegion] = useState<string | null>(artisan.region)
    const [groups, setGroups] = useState(myGroups)
    const [confirmLeave, setConfirmLeave] = useState<string | null>(null)
    const [leaveError, setLeaveError] = useState('')
    const [socialInstagram, setSocialInstagram] = useState(artisan.socialInstagram ?? '')
    const [socialFacebook, setSocialFacebook] = useState(artisan.socialFacebook ?? '')
    const [socialTwitter, setSocialTwitter] = useState(artisan.socialTwitter ?? '')
    const [socialTiktok, setSocialTiktok] = useState(artisan.socialTiktok ?? '')
    const [socialYoutube, setSocialYoutube] = useState(artisan.socialYoutube ?? '')
    const [website, setWebsite] = useState(artisan.website ?? '')
    const [hashtags, setHashtags] = useState<string[]>(artisan.hashtags)
    const [hashtagInput, setHashtagInput] = useState('')

    async function handleSubmit(e: React.FormEvent) {
        e.preventDefault()
        setIsSubmitting(true)
        setMessage(null)

        // The server requires a full URL for the website field.
        const normalizedWebsite = normalizeWebsite(website)
        if (normalizedWebsite) {
            try {
                new URL(normalizedWebsite)
            } catch {
                setMessage({ text: t('invalidWebsite'), type: 'error' })
                setIsSubmitting(false)
                return
            }
        }

        // Every field is sent, with null for one the artisan emptied. Leaving
        // an empty field out told the server to keep the old value, so a bio,
        // website or social link could be changed but never removed.
        const handle = (value: string) => value.trim().replace(/^@/, '') || null
        const data: Record<string, unknown> = {
            firstName,
            lastName,
            bio: bio.trim() ? bio : null,
            yearsOfExperience: yearsOfExperience ? parseInt(yearsOfExperience, 10) : null,
            learningSource: learningSource.trim() ? learningSource : null,
            country: country || null,
            region: region || null,
            socialInstagram: handle(socialInstagram),
            socialFacebook: handle(socialFacebook),
            socialTwitter: handle(socialTwitter),
            socialTiktok: handle(socialTiktok),
            socialYoutube: handle(socialYoutube),
            website: normalizedWebsite || null,
            hashtags,
        }

        try {
            const res = await fetch(`/api/artisans/${artisan.id}`, {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(data),
            })

            if (!res.ok) throw new Error('Request failed')

            // The public page redirects a retired slug to the current one, so a
            // rename still lands on the right page from the old address.
            // Keep the button disabled on success — router.push doesn't unmount the
            // form immediately, and re-enabling here allowed duplicate submissions.
            router.push(publicHref)
            router.refresh()
        } catch {
            setMessage({ text: t('updateFailed'), type: 'error' })
            setIsSubmitting(false)
        }
    }

    function addHashtag() {
        const tag = normalizeHashtag(hashtagInput)
        if (tag && isValidHashtag(tag) && !hashtags.includes(tag) && hashtags.length < 20) {
            setHashtags((prev) => [...prev, tag])
        }
        setHashtagInput('')
    }

    async function handleLeaveGroup(membershipId: string, groupId: string) {
        setLeaveError('')
        try {
            const res = await fetch(`/api/groups/${groupId}/members/${membershipId}`, {
                method: 'DELETE',
            })
            if (!res.ok) throw new Error('Failed to leave group')
            setGroups((prev) => prev.filter((g) => g.membershipId !== membershipId))
            setConfirmLeave(null)
        } catch {
            setLeaveError(t('leaveGroupFailed'))
        }
    }

    return (
        <div className="container mx-auto max-w-4xl px-4 py-10">
            <Card className="overflow-hidden rounded-2xl shadow-lg">
                {/* Colour banner header */}
                <div className="bg-primary px-6 py-6">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                        <div className="flex items-center gap-3">
                            <Link
                                href={publicHref}
                                aria-label={isAdminEdit ? tAdmin('backToProfile') : tOwner('backToPage')}
                                className="rounded-md p-2 text-primary-foreground/70 transition-colors hover:bg-white/10 hover:text-primary-foreground"
                            >
                                <ArrowLeft className="h-5 w-5" />
                            </Link>
                            <div>
                                <h1 className="text-start text-2xl font-bold tracking-tight text-primary-foreground">
                                    {isAdminEdit
                                        ? tAdmin('editProfileOf', { name: adminEditingName })
                                        : t('editTitle')}
                                </h1>
                                <p className="text-start text-sm text-primary-foreground/70">
                                    {isAdminEdit ? tAdmin('editProfileHint') : t('editHelper')}
                                </p>
                            </div>
                        </div>
                        <Link
                            href={publicHref}
                            className="inline-flex items-center gap-1.5 rounded-md bg-white/10 px-3 py-2 text-sm font-medium text-primary-foreground transition-colors hover:bg-white/20"
                        >
                            <ExternalLink className="h-4 w-4" />
                            {isAdminEdit ? tAdmin('viewProfile') : tOwner('viewMyPage')}
                        </Link>
                    </div>
                </div>

                <CardContent className="space-y-8 p-6">
                    {message && (
                        <div
                            className={`rounded-lg p-3 text-sm ${
                                message.type === 'success'
                                    ? 'bg-green-50 text-green-800 dark:bg-green-950 dark:text-green-200'
                                    : 'bg-red-50 text-red-800 dark:bg-red-950 dark:text-red-200'
                            }`}
                        >
                            {message.text}
                        </div>
                    )}

                    <form onSubmit={handleSubmit} className="space-y-8">
                        {/* Photos section */}
                        <div id="photos" className={sectionClass}>
                            <h2 className="mb-4 text-lg font-semibold">{t('coverPhoto')}</h2>
                            <div className="space-y-5">
                                {/* With an artisan id, both uploads attach immediately. */}
                                <CoverPhotoUpload
                                    artisanId={artisan.id}
                                    currentCoverUrl={coverUrl}
                                    currentAttachmentId={coverAttachmentId}
                                    onCoverUploaded={() => router.refresh()}
                                    onCoverRemoved={() => router.refresh()}
                                />
                                <ProfilePhotoUpload
                                    artisanId={artisan.id}
                                    currentPhotoUrl={photoUrl}
                                    currentAttachmentId={photoAttachmentId}
                                    onPhotoUploaded={() => router.refresh()}
                                    onPhotoRemoved={() => router.refresh()}
                                />
                            </div>
                        </div>

                        {/* Personal info section */}
                        <div id="about" className={sectionClass}>
                            <h2 className="mb-4 text-lg font-semibold">{t('personalInfo')}</h2>
                            <div className="space-y-5">
                                <div className="grid grid-cols-2 gap-4">
                                    <div>
                                        <Label
                                            htmlFor="firstName"
                                            className="mb-1.5 block text-sm font-medium"
                                        >
                                            {t('firstName')}
                                        </Label>
                                        <Input
                                            id="firstName"
                                            value={firstName}
                                            onChange={(e) => setFirstName(e.target.value)}
                                            pattern=".*\D.*"
                                            required
                                        />
                                    </div>
                                    <div>
                                        <Label
                                            htmlFor="lastName"
                                            className="mb-1.5 block text-sm font-medium"
                                        >
                                            {t('lastName')}
                                        </Label>
                                        <Input
                                            id="lastName"
                                            value={lastName}
                                            onChange={(e) => setLastName(e.target.value)}
                                            pattern=".*\D.*"
                                            required
                                        />
                                    </div>
                                </div>
                                <div>
                                    <Label
                                        htmlFor="bio"
                                        className="mb-1.5 block text-sm font-medium"
                                    >
                                        {t('bio')}
                                    </Label>
                                    <Textarea
                                        id="bio"
                                        value={bio}
                                        onChange={(e) => setBio(e.target.value)}
                                        placeholder={t('bioPlaceholder')}
                                        rows={4}
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Craft experience section */}
                        <div id="experience" className={sectionClass}>
                            <h2 className="mb-4 text-lg font-semibold">{t('craftExperience')}</h2>
                            <div className="space-y-5">
                                <div>
                                    <Label
                                        htmlFor="yearsOfExperience"
                                        className="mb-1.5 block text-sm font-medium"
                                    >
                                        {t('yearsOfExperience')}
                                    </Label>
                                    <Input
                                        id="yearsOfExperience"
                                        type="number"
                                        min="0"
                                        max="100"
                                        value={yearsOfExperience}
                                        onChange={(e) => setYearsOfExperience(e.target.value)}
                                    />
                                </div>
                                <div>
                                    <Label
                                        htmlFor="learningSource"
                                        className="mb-1.5 block text-sm font-medium"
                                    >
                                        {t('learningSource')}
                                    </Label>
                                    <Input
                                        id="learningSource"
                                        value={learningSource}
                                        onChange={(e) => setLearningSource(e.target.value)}
                                        placeholder={t('learningSourcePlaceholder')}
                                    />
                                </div>
                            </div>
                        </div>

                        {/* Location section */}
                        <div id="location" className={sectionClass}>
                            <h2 className="mb-4 text-lg font-semibold">{t('location')}</h2>
                            <LocationSelect
                                initialCountry={artisan.country ?? undefined}
                                initialRegion={artisan.region ?? undefined}
                                onLocationChange={(c, r) => {
                                    setCountry(c)
                                    setRegion(r)
                                }}
                            />
                        </div>

                        {/* Social & Hashtags section */}
                        <div id="social" className={sectionClass}>
                            <h2 className="mb-4 text-lg font-semibold">{t('socialAndHashtags')}</h2>
                            <div className="space-y-4">
                                <div className="grid gap-4 sm:grid-cols-2">
                                    {[
                                        {
                                            id: 'socialInstagram',
                                            label: t('socialInstagram'),
                                            icon: FaInstagram,
                                            value: socialInstagram,
                                            setter: setSocialInstagram,
                                            placeholder: 'yourhandle',
                                        },
                                        {
                                            id: 'socialFacebook',
                                            label: t('socialFacebook'),
                                            icon: FaFacebook,
                                            value: socialFacebook,
                                            setter: setSocialFacebook,
                                            placeholder: 'yourhandle',
                                        },
                                        {
                                            id: 'socialTwitter',
                                            label: t('socialTwitter'),
                                            icon: FaXTwitter,
                                            value: socialTwitter,
                                            setter: setSocialTwitter,
                                            placeholder: 'yourhandle',
                                        },
                                        {
                                            id: 'socialTiktok',
                                            label: t('socialTiktok'),
                                            icon: FaTiktok,
                                            value: socialTiktok,
                                            setter: setSocialTiktok,
                                            placeholder: 'yourhandle',
                                        },
                                        {
                                            id: 'socialYoutube',
                                            label: t('socialYoutube'),
                                            icon: FaYoutube,
                                            value: socialYoutube,
                                            setter: setSocialYoutube,
                                            placeholder: 'yourchannel',
                                        },
                                        {
                                            id: 'website',
                                            label: t('socialWebsite'),
                                            icon: Globe,
                                            value: website,
                                            setter: setWebsite,
                                            placeholder: 'www.yoursite.com',
                                        },
                                    ].map(
                                        ({ id, label, icon: Icon, value, setter, placeholder }) => (
                                            <div key={id}>
                                                <Label
                                                    htmlFor={id}
                                                    className="mb-1.5 flex items-center gap-1.5 text-sm font-medium"
                                                >
                                                    <Icon className="h-4 w-4 text-muted-foreground" />
                                                    {label}
                                                </Label>
                                                <Input
                                                    id={id}
                                                    value={value}
                                                    onChange={(e) => setter(e.target.value)}
                                                    onBlur={
                                                        id === 'website'
                                                            ? () =>
                                                                  setWebsite(
                                                                      normalizeWebsite(website),
                                                                  )
                                                            : undefined
                                                    }
                                                    placeholder={placeholder}
                                                />
                                            </div>
                                        ),
                                    )}
                                </div>

                                <div>
                                    <Label className="mb-1.5 flex items-center gap-1.5 text-sm font-medium">
                                        <Hash className="h-4 w-4 text-muted-foreground" />
                                        {t('hashtags')}
                                    </Label>
                                    <div className="flex gap-2">
                                        <Input
                                            value={hashtagInput}
                                            onChange={(e) => setHashtagInput(e.target.value)}
                                            onKeyDown={(e) => {
                                                if (e.key === 'Enter') {
                                                    e.preventDefault()
                                                    addHashtag()
                                                }
                                            }}
                                            placeholder={t('addHashtag')}
                                            className="flex-1"
                                        />
                                        <Button
                                            type="button"
                                            variant="outline"
                                            onClick={addHashtag}
                                        >
                                            +
                                        </Button>
                                    </div>
                                    {hashtags.length > 0 && (
                                        <div className="mt-2 flex flex-wrap gap-1.5">
                                            {hashtags.map((tag) => (
                                                <span
                                                    key={tag}
                                                    className="inline-flex items-center gap-1 rounded-full bg-primary/10 px-2.5 py-1 text-xs font-medium text-primary"
                                                >
                                                    #{tag}
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            setHashtags((prev) =>
                                                                prev.filter((t) => t !== tag),
                                                            )
                                                        }
                                                    >
                                                        <X className="h-3 w-3" />
                                                    </button>
                                                </span>
                                            ))}
                                        </div>
                                    )}
                                </div>
                            </div>
                        </div>

                        {/* Action buttons */}
                        <div className="flex justify-end gap-3">
                            <Button type="button" variant="outline" asChild>
                                <Link href={publicHref}>{t('cancelEdit')}</Link>
                            </Button>
                            <Button type="submit" disabled={isSubmitting}>
                                {isSubmitting && (
                                    <Loader2 className="me-1.5 h-4 w-4 animate-spin" />
                                )}
                                {isSubmitting ? t('updating') : t('update')}
                            </Button>
                        </div>
                    </form>
                </CardContent>
            </Card>

            {/* ── My groups: leaving a group is an account action, kept with the editor ── */}
            {groups.length > 0 && !isAdminEdit && (
                <section id="groups" className="mt-8 scroll-mt-24">
                    <h2 className="mb-4 text-xs font-semibold uppercase tracking-widest text-warm">
                        {t('myGroups')}
                    </h2>
                    {leaveError && <p className="mb-3 text-sm text-destructive">{leaveError}</p>}
                    <div className="space-y-2">
                        {groups.map((g) => (
                            <div
                                key={g.membershipId}
                                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-card p-4"
                            >
                                <div className="flex items-center gap-3">
                                    <div className="flex h-9 w-9 items-center justify-center rounded-full bg-muted">
                                        {g.role === 'ADMIN' ? (
                                            <Shield className="h-4 w-4 text-warm" />
                                        ) : (
                                            <Users className="h-4 w-4 text-muted-foreground" />
                                        )}
                                    </div>
                                    <div>
                                        <Link
                                            href={`/groups/${g.group.slug}`}
                                            className="text-sm font-medium hover:text-warm"
                                        >
                                            {g.group.name}
                                        </Link>
                                        <p className="text-xs text-muted-foreground">
                                            {g.role === 'ADMIN'
                                                ? t('groupAdmin')
                                                : t('groupMember')}
                                        </p>
                                    </div>
                                </div>

                                {confirmLeave === g.membershipId ? (
                                    <div className="flex items-center gap-1">
                                        <Button
                                            variant="destructive"
                                            size="sm"
                                            onClick={() =>
                                                handleLeaveGroup(g.membershipId, g.group.id)
                                            }
                                        >
                                            {t('confirmLeave')}
                                        </Button>
                                        <Button
                                            variant="ghost"
                                            size="sm"
                                            onClick={() => setConfirmLeave(null)}
                                        >
                                            {t('cancel')}
                                        </Button>
                                    </div>
                                ) : (
                                    <Button
                                        variant="ghost"
                                        size="sm"
                                        onClick={() => setConfirmLeave(g.membershipId)}
                                        className="text-muted-foreground hover:text-destructive"
                                    >
                                        <LogOut className="me-1.5 h-4 w-4" />
                                        {t('leaveGroup')}
                                    </Button>
                                )}
                            </div>
                        ))}
                    </div>
                </section>
            )}
        </div>
    )
}
