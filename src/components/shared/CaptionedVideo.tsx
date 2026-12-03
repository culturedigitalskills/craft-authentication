'use client'

import { useEffect, useRef } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import type { CaptionTracks } from '@/lib/translation/captions'

interface CaptionedVideoProps {
    src: string
    /**
     * Caption tracks for a public video: the visitor's language when a
     * translation is ready (shown by default) plus the original words.
     */
    captions?: CaptionTracks & { mediaId: string }
    /** A single original-language track, for the maker's own previews. */
    captionsSrc?: string
    /** Pre-translated label for captionsSrc. */
    captionsLabel?: string
    className?: string
    preload?: 'none' | 'metadata' | 'auto'
}

interface Track {
    src: string
    srcLang?: string
    label: string
}

function languageName(code: string, locale: string): string {
    try {
        return new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? code
    } catch {
        return code
    }
}

export function CaptionedVideo({
    src,
    captions,
    captionsSrc,
    captionsLabel,
    className,
    preload,
}: CaptionedVideoProps) {
    const videoRef = useRef<HTMLVideoElement>(null)
    const t = useTranslations('contentTranslation.captionTrack')
    const locale = useLocale()

    // The first track is the one shown by default.
    const tracks: Track[] = []
    if (captions) {
        const base = `/api/media/${captions.mediaId}/subtitles`
        if (captions.translated)
            tracks.push({
                src: `${base}?lang=${encodeURIComponent(captions.translated)}`,
                srcLang: captions.translated,
                label: t('translated', { language: languageName(captions.translated, locale) }),
            })
        tracks.push({
            src: base,
            srcLang: captions.original ?? undefined,
            label: captions.original
                ? t('original', { language: languageName(captions.original, locale) })
                : t('originalUnknown'),
        })
    } else if (captionsSrc) {
        tracks.push({ src: captionsSrc, label: captionsLabel ?? t('originalUnknown') })
    }
    const firstSrc = tracks[0]?.src

    useEffect(() => {
        const video = videoRef.current
        if (!video || !firstSrc) return
        // Browsers only honor the track's `default` attribute at the media
        // element's initial load; a <track> inserted into an already-mounted
        // <video> (caption job finishing, client-side navigation) stays
        // mode="disabled" — so force it on. Setting the mode is also what
        // triggers the VTT fetch. Runs only when the default track changes, so
        // a user switching or turning captions off via the controls isn't overridden.
        const show = () => {
            const track = video.textTracks[0]
            if (track && track.mode !== 'showing') track.mode = 'showing'
        }
        show()
        // Safety net for engines that populate the TextTrackList asynchronously.
        video.textTracks.addEventListener('addtrack', show)
        return () => video.textTracks.removeEventListener('addtrack', show)
    }, [firstSrc])

    return (
        // playsInline is what keeps the film in the page on an iPhone. Without
        // it iOS hands playback to the fullscreen system player, which throws
        // away the layout the film sits in: the summary beside it, and the rest
        // of the story below.
        <video
            ref={videoRef}
            src={src}
            controls
            playsInline
            className={className}
            preload={preload}
        >
            {tracks.map((track, i) => (
                <track
                    key={track.src}
                    kind="captions"
                    srcLang={track.srcLang}
                    label={track.label}
                    src={track.src}
                    default={i === 0}
                />
            ))}
        </video>
    )
}
