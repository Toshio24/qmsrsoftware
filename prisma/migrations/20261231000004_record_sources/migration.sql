CREATE TABLE "record_sources" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "rowKey" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "linkIds" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "record_sources_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "record_sources_documentId_rowKey_key" ON "record_sources"("documentId", "rowKey");
CREATE INDEX "record_sources_traceItemId_idx" ON "record_sources"("traceItemId");
ALTER TABLE "record_sources" ADD CONSTRAINT "record_sources_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "record_sources" ADD CONSTRAINT "record_sources_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Where a record came from is part of the traceability record.
CREATE TRIGGER record_sources_no_delete BEFORE DELETE ON "record_sources"
  FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER record_sources_no_truncate BEFORE TRUNCATE ON "record_sources"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_delete();
