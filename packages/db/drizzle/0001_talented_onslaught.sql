-- Ranks became fractional strings (packages/domain/src/rank.ts). Old numbers
-- are read back in order and replaced with string ranks on the next save.
ALTER TABLE "issues" ALTER COLUMN "rank" SET DATA TYPE text;