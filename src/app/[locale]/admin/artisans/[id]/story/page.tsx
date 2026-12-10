import { StoryEditor } from '@/components/onboarding/StoryEditor'

export default async function AdminStoryPage({ params }: { params: Promise<{ id: string }> }) {
    return <StoryEditor target={(await params).id} />
}
