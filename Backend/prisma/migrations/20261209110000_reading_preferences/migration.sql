ALTER TABLE "UserPreferences" ADD COLUMN "narratorHighlight" BOOLEAN NOT NULL DEFAULT true;
ALTER TABLE "UserPreferences" ADD COLUMN "fontFamily" TEXT NOT NULL DEFAULT 'system';
ALTER TABLE "UserPreferences" ADD COLUMN "lineSpacing" REAL NOT NULL DEFAULT 1.65;
ALTER TABLE "UserPreferences" ADD COLUMN "letterSpacing" REAL NOT NULL DEFAULT 0;
ALTER TABLE "UserPreferences" ADD COLUMN "dyslexiaFriendly" BOOLEAN NOT NULL DEFAULT false;
