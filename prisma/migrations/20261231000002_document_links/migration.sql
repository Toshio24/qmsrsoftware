-- CreateTable
CREATE TABLE "document_links" (
    "id" TEXT NOT NULL,
    "sourceId" TEXT NOT NULL,
    "targetId" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedById" TEXT,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "document_links_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "document_links_sourceId_idx" ON "document_links"("sourceId");

-- CreateIndex
CREATE INDEX "document_links_targetId_idx" ON "document_links"("targetId");

-- AddForeignKey
ALTER TABLE "document_links" ADD CONSTRAINT "document_links_sourceId_fkey" FOREIGN KEY ("sourceId") REFERENCES "documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_links" ADD CONSTRAINT "document_links_targetId_fkey" FOREIGN KEY ("targetId") REFERENCES "documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_links" ADD CONSTRAINT "document_links_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_links" ADD CONSTRAINT "document_links_removedById_fkey" FOREIGN KEY ("removedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- One live link between two documents, whichever way round.
CREATE UNIQUE INDEX "document_links_live_pair" ON "document_links"
  (LEAST("sourceId", "targetId"), GREATEST("sourceId", "targetId")) WHERE "removedAt" IS NULL;
ALTER TABLE "document_links" ADD CONSTRAINT "document_links_not_self" CHECK ("sourceId" <> "targetId");

-- Links are part of the traceability record: they can be removed (once, with a
-- name and time) but never rewritten or deleted.
CREATE FUNCTION protect_document_link() RETURNS trigger AS $$
BEGIN
  IF OLD."removedAt" IS NOT NULL
     OR (NEW."id", NEW."sourceId", NEW."targetId", NEW."createdById", NEW."createdAt")
        IS DISTINCT FROM (OLD."id", OLD."sourceId", OLD."targetId", OLD."createdById", OLD."createdAt") THEN
    RAISE EXCEPTION 'document links can only be marked as removed';
  END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER document_links_protect BEFORE UPDATE ON "document_links"
  FOR EACH ROW EXECUTE FUNCTION protect_document_link();
CREATE TRIGGER document_links_no_delete BEFORE DELETE ON "document_links"
  FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER document_links_no_truncate BEFORE TRUNCATE ON "document_links"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_delete();
