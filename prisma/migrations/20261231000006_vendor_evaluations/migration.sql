CREATE TABLE "vendor_evaluations" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "data" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vendor_evaluations_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "vendor_evaluations_traceItemId_versionNumber_key" ON "vendor_evaluations"("traceItemId", "versionNumber");

ALTER TABLE "vendor_evaluations" ADD CONSTRAINT "vendor_evaluations_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vendor_evaluations" ADD CONSTRAINT "vendor_evaluations_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Each save is a new row, so an earlier assessment can always be shown.
CREATE TRIGGER vendor_evaluations_no_change BEFORE UPDATE OR DELETE ON "vendor_evaluations"
  FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER vendor_evaluations_no_truncate BEFORE TRUNCATE ON "vendor_evaluations"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_delete();

CREATE TABLE "vendor_contacts" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "date" DATE NOT NULL,
    "method" TEXT NOT NULL,
    "summary" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "vendor_contacts_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "vendor_contacts_traceItemId_idx" ON "vendor_contacts"("traceItemId");

ALTER TABLE "vendor_contacts" ADD CONSTRAINT "vendor_contacts_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "vendor_contacts" ADD CONSTRAINT "vendor_contacts_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

CREATE TRIGGER vendor_contacts_no_change BEFORE UPDATE OR DELETE ON "vendor_contacts"
  FOR EACH ROW EXECUTE FUNCTION prevent_delete();
CREATE TRIGGER vendor_contacts_no_truncate BEFORE TRUNCATE ON "vendor_contacts"
  FOR EACH STATEMENT EXECUTE FUNCTION prevent_delete();
