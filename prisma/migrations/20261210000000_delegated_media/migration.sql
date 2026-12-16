-- Only explicit staff uploads get a beneficiary. Old attachments do not establish ownership.
ALTER TABLE "MediaFile" ADD COLUMN "managedForUserId" TEXT;
ALTER TABLE "MediaFile" ADD CONSTRAINT "MediaFile_managedForUserId_fkey"
    FOREIGN KEY ("managedForUserId") REFERENCES "User"("id") ON DELETE SET NULL ON UPDATE CASCADE;
CREATE INDEX "MediaFile_managedForUserId_idx" ON "MediaFile"("managedForUserId");
