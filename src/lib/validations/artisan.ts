import { normalizeHashtag, isValidHashtag } from './hashtag'
import { z } from 'zod'

const nameField = (label: string) =>
    z
        .string()
        .min(1, `${label} is required`)
        .max(100)
        .regex(/\D/, `${label} must contain at least one letter`)

const handleField = z.string().trim().max(100).optional()

// The server requires a full URL — auto-prefix https:// so "yoursite.com"
// passes websiteField. Used by the client forms before submitting.
export function normalizeWebsite(value: string): string {
    const trimmed = value.trim()
    if (!trimmed) return ''
    return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`
}
const websiteField = z.union([z.string().url().max(255), z.literal('')]).optional()
const hashtagsField = z
    .array(z.string().transform(normalizeHashtag).refine(isValidHashtag))
    .max(20)
    .optional()

const socialFields = {
    socialInstagram: handleField,
    socialFacebook: handleField,
    socialTwitter: handleField,
    socialTiktok: handleField,
    socialYoutube: handleField,
    website: websiteField,
    hashtags: hashtagsField,
}

export const CreateArtisanSchema = z.object({
    firstName: nameField('First name'),
    lastName: nameField('Last name'),
    bio: z.string().max(1000).optional(),
    yearsOfExperience: z.number().int().min(0).max(100).optional(),
    learningSource: z.string().max(255).optional(),
    country: z.string().max(100).optional(),
    region: z.string().max(100).optional(),
    ...socialFields,
})

// On update, null clears a stored value and an absent key leaves it alone.
// Without null an artisan could change a field but never empty it.
const clearableHandle = z.string().trim().max(100).nullish()

export const UpdateArtisanSchema = z.object({
    firstName: nameField('First name').optional(),
    lastName: nameField('Last name').optional(),
    bio: z.string().max(1000).nullish(),
    yearsOfExperience: z.number().int().min(0).max(100).nullish(),
    learningSource: z.string().max(255).nullish(),
    country: z.string().max(100).nullish(),
    region: z.string().max(100).nullish(),
    // Machine translation of what the artisan publishes; on by default.
    autoTranslate: z.boolean().optional(),
    socialInstagram: clearableHandle,
    socialFacebook: clearableHandle,
    socialTwitter: clearableHandle,
    socialTiktok: clearableHandle,
    socialYoutube: clearableHandle,
    website: z.union([z.string().url().max(255), z.literal('')]).nullish(),
    hashtags: hashtagsField,
})

// DELETE /api/artisans/:id — removes a profile, or puts a removed one back.
// Restoring rides the same verb because it is the same decision reversed, and
// the body is optional so a plain DELETE still means "remove".
export const DeleteArtisanSchema = z.object({
    restore: z.boolean().optional().default(false),
})

export type CreateArtisan = z.infer<typeof CreateArtisanSchema>
export type UpdateArtisan = z.infer<typeof UpdateArtisanSchema>
export type DeleteArtisan = z.infer<typeof DeleteArtisanSchema>
