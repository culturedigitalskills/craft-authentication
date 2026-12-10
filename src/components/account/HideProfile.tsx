'use client'
import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { Button } from '@/components/ui/button'
import { useRouter } from '@/i8n/navigation'

/**
 * Hide the maker profile, or show it again.
 *
 * A maker can undo hiding they did themselves. A profile a site admin removed
 * stays down until an admin restores it, so no button is offered for that.
 */
export function HideProfile({
    id,
    hidden,
    removedByAdmin = false,
}: {
    id: string
    hidden: boolean
    removedByAdmin?: boolean
}) {
    const t = useTranslations('accountDeletion')
    const [busy, setBusy] = useState(false)
    const [failed, setFailed] = useState(false)
    const router = useRouter()
    const canShowAgain = hidden && !removedByAdmin

    async function submit(restore: boolean) {
        setBusy(true)
        setFailed(false)
        try {
            const response = await fetch('/api/artisans/' + encodeURIComponent(id), {
                method: 'DELETE',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ restore }),
            })
            if (!response.ok) throw new Error(restore ? 'Show failed' : 'Hide failed')
            router.refresh()
        } catch {
            setFailed(true)
        } finally {
            setBusy(false)
        }
    }

    return (
        <section className="space-y-3 rounded-xl border border-border p-6">
            <h2 className="text-xl font-semibold">{t('hide')}</h2>
            <p>{t(canShowAgain ? 'hiddenBySelf' : hidden ? 'hidden' : 'hideHint')}</p>
            {!hidden && (
                <Button variant="outline" disabled={busy} onClick={() => void submit(false)}>
                    {t('hide')}
                </Button>
            )}
            {canShowAgain && (
                <Button variant="outline" disabled={busy} onClick={() => void submit(true)}>
                    {t('showAgain')}
                </Button>
            )}
            {failed && <p role="alert">{t('failed')}</p>}
        </section>
    )
}
