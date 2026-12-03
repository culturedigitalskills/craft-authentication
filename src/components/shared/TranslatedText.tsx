'use client'

import { createContext, useContext, useState, type ReactNode } from 'react'
import { useLocale, useTranslations } from 'next-intl'
import { Languages } from 'lucide-react'
import type { DisplayTranslation } from '@/lib/translation/service'

/**
 * Artisan-written text shown in the visitor's language, with the original one
 * click away. Both versions are in the page, so switching is instant and the
 * artisan's own words are always present for readers and search engines.
 *
 * Wrap a page section in <TranslationScope> and place one <TranslationToggle>
 * in it: a single switch flips every translated field in that section.
 */

interface Scope {
    showOriginal: boolean
    setShowOriginal: (v: boolean) => void
}

const ScopeContext = createContext<Scope | null>(null)

export function TranslationScope({ children }: { children: ReactNode }) {
    const [showOriginal, setShowOriginal] = useState(false)
    return (
        <ScopeContext.Provider value={{ showOriginal, setShowOriginal }}>
            {children}
        </ScopeContext.Provider>
    )
}

type Tag = 'p' | 'span' | 'h1' | 'h2' | 'h3' | 'div'

export function TranslatedText({
    original,
    translation,
    as: Element = 'span',
    className,
    style,
}: {
    original: string
    translation?: DisplayTranslation | null
    as?: Tag
    className?: string
    style?: React.CSSProperties
}) {
    const locale = useLocale()
    const scope = useContext(ScopeContext)
    if (!translation) {
        return (
            <Element dir="auto" className={className} style={style}>
                {original}
            </Element>
        )
    }
    const showOriginal = scope?.showOriginal ?? false
    return (
        <>
            <Element
                lang={locale}
                dir="auto"
                className={className}
                style={style}
                hidden={showOriginal}
            >
                {translation.text}
            </Element>
            <Element
                lang={translation.sourceLang ?? undefined}
                dir="auto"
                className={className}
                style={style}
                hidden={!showOriginal}
            >
                {original}
            </Element>
        </>
    )
}

function languageName(code: string | null, locale: string): string | null {
    if (!code) return null
    try {
        return new Intl.DisplayNames([locale], { type: 'language' }).of(code) ?? null
    } catch {
        return null
    }
}

/**
 * The label and switch for a section with translated text. Renders nothing
 * when nothing in the section was translated.
 */
export function TranslationToggle({
    sourceLang,
    active,
    className,
}: {
    sourceLang: string | null
    active: boolean
    className?: string
}) {
    const t = useTranslations('contentTranslation')
    const locale = useLocale()
    const scope = useContext(ScopeContext)
    if (!active || !scope) return null
    const language = languageName(sourceLang, locale)
    let label: string
    if (scope.showOriginal) label = language ? t('originalIn', { language }) : t('original')
    else label = language ? t('translatedFrom', { language }) : t('translated')
    return (
        <p
            className={`flex flex-wrap items-center gap-x-1.5 gap-y-1 text-xs ${className ?? ''}`}
            style={{ color: 'var(--sc-text-muted)' }}
        >
            <Languages className="h-3.5 w-3.5 shrink-0" aria-hidden />
            <span>{label}</span>
            <span aria-hidden>·</span>
            <button
                type="button"
                onClick={() => scope.setShowOriginal(!scope.showOriginal)}
                className="font-medium underline-offset-2 hover:underline"
                style={{ color: 'var(--sc-accent)' }}
            >
                {scope.showOriginal ? t('showTranslation') : t('showOriginal')}
            </button>
        </p>
    )
}
