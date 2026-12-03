-- Captions keep the words actually spoken; translations are separate tracks.
ALTER TABLE "MediaTranscript" ADD COLUMN "language" TEXT;

-- Every caption made before this release is English: machine-translated to
-- English by the old job, or English text the maker entered for their film.
UPDATE "MediaTranscript" SET "language" = 'en' WHERE "status" = 'READY';

CREATE TABLE "CaptionTranslation" (
    "id" TEXT NOT NULL,
    "mediaId" TEXT NOT NULL,
    "targetLang" TEXT NOT NULL,
    "sourceHash" TEXT NOT NULL,
    "segments" JSONB NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "CaptionTranslation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "CaptionTranslation_mediaId_targetLang_key"
    ON "CaptionTranslation"("mediaId", "targetLang");

ALTER TABLE "CaptionTranslation" ADD CONSTRAINT "CaptionTranslation_mediaId_fkey"
    FOREIGN KEY ("mediaId") REFERENCES "MediaFile"("id") ON DELETE CASCADE ON UPDATE CASCADE;
