-- Machine translations of artisan-written content, and the artisan's opt-out.
ALTER TABLE "Artisan" ADD COLUMN "autoTranslate" BOOLEAN NOT NULL DEFAULT true;

CREATE TABLE "ContentTranslation" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "field" TEXT NOT NULL,
    "targetLang" TEXT NOT NULL,
    "sourceHash" TEXT NOT NULL,
    "sourceLang" TEXT,
    "sameLanguage" BOOLEAN NOT NULL DEFAULT false,
    "text" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "model" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "ContentTranslation_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ContentTranslation_entityType_entityId_field_targetLang_key"
    ON "ContentTranslation"("entityType", "entityId", "field", "targetLang");
CREATE INDEX "ContentTranslation_entityType_entityId_idx"
    ON "ContentTranslation"("entityType", "entityId");
