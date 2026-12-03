'use client'

import { useState } from 'react'
import { useTranslations } from 'next-intl'
import { useRouter } from '@/i8n/navigation'

/**
 * The artisan's one switch for machine translation of what they publish. On by
 * default so visitors everywhere can read them; off stops sending text to the
 * translation service and removes the translations already made.
 */
export function AutoTranslateSetting({ id, enabled }: { id: string; enabled: boolean }) {
    const t = useTranslations('contentTranslation.setting')
    const router = useRouter()
    const [on, setOn] = useState(enabled)
    const [busy, setBusy] = useState(false)
    const [failed, setFailed] = useState(false)

    async function change(next: boolean) {
        // Show the choice at once; put it back if saving fails.
        setOn(next)
        setBusy(true)
        setFailed(false)
        try {
            const res = await fetch('/api/artisans/' + encodeURIComponent(id), {
                method: 'PUT',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ autoTranslate: next }),
            })
            if (!res.ok) throw new Error('Update failed')
            router.refresh()
        } catch {
            setOn(!next)
            setFailed(true)
        } finally {
            setBusy(false)
        }
    }

    return (
        <section className="space-y-3 rounded-xl border border-border p-6">
            <h2 className="text-xl font-semibold">{t('title')}</h2>
            <p>{t('body')}</p>
            <label className="flex items-start gap-3">
                <input
                    type="checkbox"
                    className="mt-1 h-4 w-4"
                    checked={on}
                    disabled={busy}
                    onChange={(e) => change(e.target.checked)}
                />
                <span>
                    <span className="font-medium">{t('label')}</span>
                    <span className="block text-sm text-muted-foreground">{t('offNote')}</span>
                </span>
            </label>
            {failed && (
                <p role="alert" className="text-sm text-destructive">
                    {t('failed')}
                </p>
            )}
        </section>
    )
}
