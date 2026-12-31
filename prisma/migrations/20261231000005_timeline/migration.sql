
-- CreateTable
CREATE TABLE "timeline_events" (
    "id" TEXT NOT NULL,
    "productId" TEXT,
    "lane" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "notes" TEXT NOT NULL DEFAULT '',
    "startDate" DATE NOT NULL,
    "endDate" DATE NOT NULL,
    "milestone" BOOLEAN NOT NULL DEFAULT false,
    "progress" INTEGER NOT NULL DEFAULT 0,
    "ownerId" TEXT,
    "documentId" TEXT,
    "traceItemId" TEXT,
    "baselineStart" DATE,
    "baselineEnd" DATE,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "timeline_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "timeline_dependencies" (
    "id" TEXT NOT NULL,
    "fromId" TEXT NOT NULL,
    "toId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "timeline_dependencies_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "timeline_events_productId_idx" ON "timeline_events"("productId");

-- CreateIndex
CREATE INDEX "timeline_dependencies_fromId_idx" ON "timeline_dependencies"("fromId");

-- CreateIndex
CREATE INDEX "timeline_dependencies_toId_idx" ON "timeline_dependencies"("toId");

-- AddForeignKey
ALTER TABLE "timeline_events" ADD CONSTRAINT "timeline_events_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timeline_events" ADD CONSTRAINT "timeline_events_ownerId_fkey" FOREIGN KEY ("ownerId") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timeline_events" ADD CONSTRAINT "timeline_events_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timeline_events" ADD CONSTRAINT "timeline_events_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timeline_dependencies" ADD CONSTRAINT "timeline_dependencies_fromId_fkey" FOREIGN KEY ("fromId") REFERENCES "timeline_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "timeline_dependencies" ADD CONSTRAINT "timeline_dependencies_toId_fkey" FOREIGN KEY ("toId") REFERENCES "timeline_events"("id") ON DELETE RESTRICT ON UPDATE CASCADE;


-- Removed events are hidden, so their history survives.
CREATE TRIGGER timeline_events_no_delete BEFORE DELETE ON "timeline_events"
  FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER timeline_events_no_truncate BEFORE TRUNCATE ON "timeline_events"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER timeline_dependencies_no_delete BEFORE DELETE ON "timeline_dependencies"
  FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER timeline_dependencies_no_truncate BEFORE TRUNCATE ON "timeline_dependencies"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_delete();
