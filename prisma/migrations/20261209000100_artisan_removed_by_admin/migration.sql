-- Records whether a removed profile was taken down by a site admin, so an
-- artisan who hid their own profile can show it again.
ALTER TABLE "Artisan" ADD COLUMN "removedByAdmin" BOOLEAN NOT NULL DEFAULT false;

-- Profiles already removed keep today's rule (only an admin restores them),
-- because nothing recorded whether the artisan or an admin removed them.
UPDATE "Artisan" SET "removedByAdmin" = true WHERE "deletedAt" IS NOT NULL;
