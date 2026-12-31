-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserRole" AS ENUM ('ADMIN', 'QA', 'AUTHOR', 'APPROVER', 'AUDITOR_READONLY');

-- CreateEnum
CREATE TYPE "ItemType" AS ENUM ('USER_NEED', 'DESIGN_INPUT', 'DESIGN_OUTPUT', 'RISK_ITEM', 'RISK_CONTROL', 'VERIFICATION_TEST', 'VALIDATION_TEST', 'SUPPLIER', 'SUPPLIER_AUDIT', 'CAPA', 'NONCONFORMANCE', 'COMPLAINT', 'INTERNAL_AUDIT', 'MANAGEMENT_REVIEW', 'TRAINING_RECORD', 'EQUIPMENT');

-- CreateEnum
CREATE TYPE "ItemStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'APPROVED', 'EFFECTIVE', 'REJECTED', 'RETIRED', 'OBSOLETE');

-- CreateEnum
CREATE TYPE "LinkType" AS ENUM ('DERIVED_FROM', 'SATISFIES', 'VERIFIES', 'VALIDATES', 'MITIGATES', 'IMPLEMENTS', 'REFERENCES', 'RESULTED_FROM', 'ADDRESSES', 'SUPPLIED_BY', 'TRAINED_ON', 'USED_EQUIPMENT');

-- CreateEnum
CREATE TYPE "LinkStatus" AS ENUM ('ACTIVE', 'REMOVED');

-- CreateEnum
CREATE TYPE "RiskControlType" AS ENUM ('DESIGN', 'PROTECTIVE', 'INFORMATION');

-- CreateEnum
CREATE TYPE "SupplierApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'CONDITIONAL', 'DISQUALIFIED');

-- CreateEnum
CREATE TYPE "SupplierAuditType" AS ENUM ('ONSITE', 'REMOTE', 'DOCUMENT_REVIEW');

-- CreateEnum
CREATE TYPE "CapaType" AS ENUM ('CORRECTIVE', 'PREVENTIVE');

-- CreateEnum
CREATE TYPE "NonconformanceDisposition" AS ENUM ('USE_AS_IS', 'REWORK', 'SCRAP', 'RETURN_TO_SUPPLIER');

-- CreateEnum
CREATE TYPE "TestOutcome" AS ENUM ('PASS', 'FAIL', 'BLOCKED');

-- CreateEnum
CREATE TYPE "SignatureMeaning" AS ENUM ('AUTHORED', 'REVIEWED', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "AuditAction" AS ENUM ('CREATE', 'UPDATE', 'STATUS_CHANGE', 'LINK_ADD', 'LINK_REMOVE', 'ATTACHMENT_ADD', 'ATTACHMENT_REMOVE', 'CUSTOM_FIELD_ADD', 'CUSTOM_FIELD_REMOVE', 'SIGNATURE', 'SIGNATURE_FAILED', 'SUBMIT', 'REVIEW_DECISION', 'APPROVAL', 'WITHDRAW', 'REVISE', 'RESTORE', 'COMMENT', 'LOGIN', 'LOGIN_FAILED', 'LOGOUT', 'PASSWORD_CHANGE', 'EXPORT', 'USER_ROLE_CHANGE', 'DELETE');

-- CreateEnum
CREATE TYPE "DocumentStatus" AS ENUM ('DRAFT', 'IN_REVIEW', 'PENDING_APPROVAL', 'APPROVED', 'OBSOLETE');

-- CreateEnum
CREATE TYPE "RoundOutcome" AS ENUM ('PENDING', 'APPROVED', 'CHANGES_REQUESTED', 'REJECTED', 'WITHDRAWN');

-- CreateEnum
CREATE TYPE "ReviewVerdict" AS ENUM ('APPROVED', 'CHANGES_REQUESTED');

-- CreateTable
CREATE TABLE "users" (
    "id" TEXT NOT NULL,
    "username" TEXT NOT NULL,
    "fullName" TEXT NOT NULL,
    "email" TEXT NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role" "UserRole" NOT NULL,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "forcePasswordReset" BOOLEAN NOT NULL DEFAULT false,
    "failedLoginCount" INTEGER NOT NULL DEFAULT 0,
    "lockedUntil" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "lastActivityAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "ipAddress" TEXT,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "products" (
    "id" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "description" TEXT,
    "deviceClass" TEXT,
    "hasHardware" BOOLEAN NOT NULL DEFAULT true,
    "hasElectrical" BOOLEAN NOT NULL DEFAULT false,
    "hasSoftware" BOOLEAN NOT NULL DEFAULT false,
    "hasPatientContact" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "products_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trace_items" (
    "id" TEXT NOT NULL,
    "itemType" "ItemType" NOT NULL,
    "humanCode" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "status" "ItemStatus" NOT NULL DEFAULT 'DRAFT',
    "currentVersionNo" INTEGER NOT NULL DEFAULT 1,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "folderId" TEXT,
    "productId" TEXT,

    CONSTRAINT "trace_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "folders" (
    "id" TEXT NOT NULL,
    "itemType" "ItemType" NOT NULL,
    "name" TEXT NOT NULL,
    "parentFolderId" TEXT,
    "status" "LinkStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "productId" TEXT,

    CONSTRAINT "folders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_need_versions" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "needText" TEXT NOT NULL,
    "rationale" TEXT,
    "category" TEXT,
    "source" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "user_need_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "design_input_versions" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "requirementText" TEXT NOT NULL,
    "acceptanceCriteria" TEXT,
    "category" TEXT,
    "verificationMethod" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "design_input_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "design_output_versions" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "specText" TEXT NOT NULL,
    "implementationRef" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "design_output_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "risk_item_versions" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "hazard" TEXT NOT NULL,
    "hazardousSituation" TEXT NOT NULL,
    "harm" TEXT NOT NULL,
    "severityInitial" INTEGER NOT NULL,
    "probabilityInitial" INTEGER NOT NULL,
    "rpnInitial" INTEGER NOT NULL,
    "severityResidual" INTEGER,
    "probabilityResidual" INTEGER,
    "rpnResidual" INTEGER,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "risk_item_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "risk_control_versions" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "controlType" "RiskControlType" NOT NULL,
    "description" TEXT NOT NULL,
    "effectivenessVerified" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "risk_control_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "verification_test_versions" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "procedure" TEXT NOT NULL,
    "acceptanceCriteria" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "verification_test_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "validation_test_versions" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "procedure" TEXT NOT NULL,
    "acceptanceCriteria" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "validation_test_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_versions" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "name" TEXT NOT NULL,
    "category" TEXT,
    "contactName" TEXT,
    "contactEmail" TEXT,
    "approvalStatus" "SupplierApprovalStatus" NOT NULL,
    "qualificationDate" TIMESTAMP(3),
    "requalificationDueDate" TIMESTAMP(3),
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "supplier_audit_versions" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "auditDate" TIMESTAMP(3) NOT NULL,
    "auditType" "SupplierAuditType" NOT NULL,
    "findingsSummary" TEXT NOT NULL,
    "score" INTEGER,
    "correctiveActionRequired" BOOLEAN NOT NULL DEFAULT false,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "supplier_audit_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "capa_versions" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "capaType" "CapaType" NOT NULL,
    "description" TEXT NOT NULL,
    "rootCause" TEXT,
    "actionPlan" TEXT,
    "dueDate" TIMESTAMP(3),
    "effectivenessCheckDate" TIMESTAMP(3),
    "effectivenessResult" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "capa_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "nonconformance_versions" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "description" TEXT NOT NULL,
    "detectedDate" TIMESTAMP(3) NOT NULL,
    "dispositionType" "NonconformanceDisposition",
    "disposition" TEXT,
    "severity" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "nonconformance_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "complaint_versions" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "receivedDate" TIMESTAMP(3) NOT NULL,
    "description" TEXT NOT NULL,
    "isReportable" BOOLEAN NOT NULL DEFAULT false,
    "investigationSummary" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "complaint_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "internal_audit_versions" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "auditDate" TIMESTAMP(3) NOT NULL,
    "scope" TEXT NOT NULL,
    "auditorName" TEXT NOT NULL,
    "findingsSummary" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "internal_audit_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "management_review_versions" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "reviewDate" TIMESTAMP(3) NOT NULL,
    "attendees" TEXT,
    "summary" TEXT NOT NULL,
    "actionItems" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "management_review_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "training_record_versions" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "traineeName" TEXT NOT NULL,
    "trainingTitle" TEXT NOT NULL,
    "completedDate" TIMESTAMP(3) NOT NULL,
    "expiresDate" TIMESTAMP(3),
    "method" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "training_record_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "equipment_versions" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumber" INTEGER NOT NULL,
    "equipmentName" TEXT NOT NULL,
    "assetTag" TEXT,
    "calibrationDate" TIMESTAMP(3),
    "calibrationDueDate" TIMESTAMP(3),
    "calibratedBy" TEXT,
    "certificateRef" TEXT,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "equipment_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_sequences" (
    "itemType" "ItemType" NOT NULL,
    "lastNumber" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "item_sequences_pkey" PRIMARY KEY ("itemType")
);

-- CreateTable
CREATE TABLE "category_sequences" (
    "itemType" "ItemType" NOT NULL,
    "categoryName" TEXT NOT NULL,
    "categoryNumber" INTEGER NOT NULL,

    CONSTRAINT "category_sequences_pkey" PRIMARY KEY ("itemType","categoryName")
);

-- CreateTable
CREATE TABLE "design_input_code_slots" (
    "categoryNumber" INTEGER NOT NULL,
    "itemNumber" INTEGER NOT NULL,
    "traceItemId" TEXT NOT NULL,

    CONSTRAINT "design_input_code_slots_pkey" PRIMARY KEY ("categoryNumber","itemNumber")
);

-- CreateTable
CREATE TABLE "test_results" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "versionNumberTested" INTEGER NOT NULL,
    "executedById" TEXT NOT NULL,
    "executedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "result" "TestOutcome" NOT NULL,
    "actualResults" TEXT,
    "attachmentUrl" TEXT,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),

    CONSTRAINT "test_results_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "trace_links" (
    "id" TEXT NOT NULL,
    "sourceItemId" TEXT NOT NULL,
    "targetItemId" TEXT NOT NULL,
    "linkType" "LinkType" NOT NULL,
    "status" "LinkStatus" NOT NULL DEFAULT 'ACTIVE',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedById" TEXT,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "trace_links_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attachments" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "url" TEXT NOT NULL,
    "status" "LinkStatus" NOT NULL DEFAULT 'ACTIVE',
    "addedById" TEXT NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedById" TEXT,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "attachments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "custom_fields" (
    "id" TEXT NOT NULL,
    "traceItemId" TEXT NOT NULL,
    "label" TEXT NOT NULL,
    "value" TEXT NOT NULL,
    "status" "LinkStatus" NOT NULL DEFAULT 'ACTIVE',
    "addedById" TEXT NOT NULL,
    "addedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "removedById" TEXT,
    "removedAt" TIMESTAMP(3),

    CONSTRAINT "custom_fields_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" BIGSERIAL NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "action" "AuditAction" NOT NULL,
    "actorUserId" TEXT,
    "actorUsernameSnapshot" TEXT NOT NULL,
    "timestamp" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "beforeState" JSONB,
    "afterState" JSONB,
    "reasonForChange" TEXT,
    "ipAddress" TEXT,
    "requestId" TEXT,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "e_signatures" (
    "id" TEXT NOT NULL,
    "entityType" TEXT NOT NULL,
    "entityId" TEXT NOT NULL,
    "signerId" TEXT NOT NULL,
    "meaning" "SignatureMeaning" NOT NULL,
    "signedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "attestationTextSnapshot" TEXT NOT NULL,
    "contentHash" TEXT NOT NULL,
    "ipAddress" TEXT,

    CONSTRAINT "e_signatures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "documents" (
    "id" TEXT NOT NULL,
    "code" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "catalogKey" TEXT NOT NULL,
    "productId" TEXT,
    "traceItemId" TEXT,
    "status" "DocumentStatus" NOT NULL DEFAULT 'DRAFT',
    "revisionNumber" INTEGER NOT NULL DEFAULT 0,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_updates" (
    "id" BIGSERIAL NOT NULL,
    "documentId" TEXT NOT NULL,
    "userId" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_updates_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_checkpoints" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "updateId" BIGINT NOT NULL,
    "name" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "document_checkpoints_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_rounds" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "revisionNumber" INTEGER NOT NULL,
    "title" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "contentHash" TEXT NOT NULL,
    "changeSummary" TEXT NOT NULL,
    "submittedById" TEXT NOT NULL,
    "submittedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "approverId" TEXT NOT NULL,
    "outcome" "RoundOutcome" NOT NULL DEFAULT 'PENDING',
    "closingComment" TEXT,
    "closedAt" TIMESTAMP(3),

    CONSTRAINT "review_rounds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "review_assignments" (
    "id" TEXT NOT NULL,
    "roundId" TEXT NOT NULL,
    "reviewerId" TEXT NOT NULL,
    "function" TEXT NOT NULL,
    "verdict" "ReviewVerdict",
    "comment" TEXT,
    "decidedAt" TIMESTAMP(3),

    CONSTRAINT "review_assignments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "comments" (
    "id" TEXT NOT NULL,
    "documentId" TEXT NOT NULL,
    "parentId" TEXT,
    "authorId" TEXT NOT NULL,
    "body" TEXT NOT NULL,
    "anchorFrom" JSONB,
    "anchorTo" JSONB,
    "quote" TEXT,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "resolvedById" TEXT,
    "resolvedAt" TIMESTAMP(3),

    CONSTRAINT "comments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "template_versions" (
    "id" TEXT NOT NULL,
    "catalogKey" TEXT NOT NULL,
    "content" JSONB NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "template_versions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "assets" (
    "id" TEXT NOT NULL,
    "filename" TEXT NOT NULL,
    "mimeType" TEXT NOT NULL,
    "size" INTEGER NOT NULL,
    "sha256" TEXT NOT NULL,
    "data" BYTEA NOT NULL,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "applicability" (
    "productId" TEXT NOT NULL,
    "catalogKey" TEXT NOT NULL,
    "applicable" BOOLEAN NOT NULL,
    "justification" TEXT NOT NULL,
    "setById" TEXT NOT NULL,
    "setAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "applicability_pkey" PRIMARY KEY ("productId","catalogKey")
);

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "sessions_userId_idx" ON "sessions"("userId");

-- CreateIndex
CREATE UNIQUE INDEX "products_name_key" ON "products"("name");

-- CreateIndex
CREATE UNIQUE INDEX "products_code_key" ON "products"("code");

-- CreateIndex
CREATE UNIQUE INDEX "trace_items_humanCode_key" ON "trace_items"("humanCode");

-- CreateIndex
CREATE INDEX "trace_items_itemType_idx" ON "trace_items"("itemType");

-- CreateIndex
CREATE INDEX "trace_items_status_idx" ON "trace_items"("status");

-- CreateIndex
CREATE INDEX "trace_items_folderId_idx" ON "trace_items"("folderId");

-- CreateIndex
CREATE INDEX "trace_items_productId_idx" ON "trace_items"("productId");

-- CreateIndex
CREATE INDEX "folders_itemType_idx" ON "folders"("itemType");

-- CreateIndex
CREATE INDEX "folders_parentFolderId_idx" ON "folders"("parentFolderId");

-- CreateIndex
CREATE INDEX "folders_productId_idx" ON "folders"("productId");

-- CreateIndex
CREATE UNIQUE INDEX "user_need_versions_traceItemId_versionNumber_key" ON "user_need_versions"("traceItemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "design_input_versions_traceItemId_versionNumber_key" ON "design_input_versions"("traceItemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "design_output_versions_traceItemId_versionNumber_key" ON "design_output_versions"("traceItemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "risk_item_versions_traceItemId_versionNumber_key" ON "risk_item_versions"("traceItemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "risk_control_versions_traceItemId_versionNumber_key" ON "risk_control_versions"("traceItemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "verification_test_versions_traceItemId_versionNumber_key" ON "verification_test_versions"("traceItemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "validation_test_versions_traceItemId_versionNumber_key" ON "validation_test_versions"("traceItemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_versions_traceItemId_versionNumber_key" ON "supplier_versions"("traceItemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "supplier_audit_versions_traceItemId_versionNumber_key" ON "supplier_audit_versions"("traceItemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "capa_versions_traceItemId_versionNumber_key" ON "capa_versions"("traceItemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "nonconformance_versions_traceItemId_versionNumber_key" ON "nonconformance_versions"("traceItemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "complaint_versions_traceItemId_versionNumber_key" ON "complaint_versions"("traceItemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "internal_audit_versions_traceItemId_versionNumber_key" ON "internal_audit_versions"("traceItemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "management_review_versions_traceItemId_versionNumber_key" ON "management_review_versions"("traceItemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "training_record_versions_traceItemId_versionNumber_key" ON "training_record_versions"("traceItemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "equipment_versions_traceItemId_versionNumber_key" ON "equipment_versions"("traceItemId", "versionNumber");

-- CreateIndex
CREATE UNIQUE INDEX "category_sequences_itemType_categoryNumber_key" ON "category_sequences"("itemType", "categoryNumber");

-- CreateIndex
CREATE UNIQUE INDEX "design_input_code_slots_traceItemId_key" ON "design_input_code_slots"("traceItemId");

-- CreateIndex
CREATE INDEX "test_results_traceItemId_idx" ON "test_results"("traceItemId");

-- CreateIndex
CREATE INDEX "trace_links_sourceItemId_idx" ON "trace_links"("sourceItemId");

-- CreateIndex
CREATE INDEX "trace_links_targetItemId_idx" ON "trace_links"("targetItemId");

-- CreateIndex
CREATE INDEX "attachments_traceItemId_idx" ON "attachments"("traceItemId");

-- CreateIndex
CREATE INDEX "custom_fields_traceItemId_idx" ON "custom_fields"("traceItemId");

-- CreateIndex
CREATE INDEX "audit_log_entityType_entityId_idx" ON "audit_log"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "audit_log_actorUserId_idx" ON "audit_log"("actorUserId");

-- CreateIndex
CREATE INDEX "audit_log_timestamp_idx" ON "audit_log"("timestamp");

-- CreateIndex
CREATE INDEX "e_signatures_entityType_entityId_idx" ON "e_signatures"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "e_signatures_signerId_idx" ON "e_signatures"("signerId");

-- CreateIndex
CREATE UNIQUE INDEX "documents_code_key" ON "documents"("code");

-- CreateIndex
CREATE INDEX "documents_productId_catalogKey_idx" ON "documents"("productId", "catalogKey");

-- CreateIndex
CREATE INDEX "documents_status_idx" ON "documents"("status");

-- CreateIndex
CREATE INDEX "documents_traceItemId_idx" ON "documents"("traceItemId");

-- CreateIndex
CREATE INDEX "document_updates_documentId_id_idx" ON "document_updates"("documentId", "id");

-- CreateIndex
CREATE INDEX "document_checkpoints_documentId_idx" ON "document_checkpoints"("documentId");

-- CreateIndex
CREATE INDEX "review_rounds_documentId_idx" ON "review_rounds"("documentId");

-- CreateIndex
CREATE INDEX "review_rounds_approverId_outcome_idx" ON "review_rounds"("approverId", "outcome");

-- CreateIndex
CREATE INDEX "review_assignments_reviewerId_idx" ON "review_assignments"("reviewerId");

-- CreateIndex
CREATE UNIQUE INDEX "review_assignments_roundId_reviewerId_key" ON "review_assignments"("roundId", "reviewerId");

-- CreateIndex
CREATE INDEX "comments_documentId_idx" ON "comments"("documentId");

-- CreateIndex
CREATE INDEX "template_versions_catalogKey_createdAt_idx" ON "template_versions"("catalogKey", "createdAt");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trace_items" ADD CONSTRAINT "trace_items_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trace_items" ADD CONSTRAINT "trace_items_folderId_fkey" FOREIGN KEY ("folderId") REFERENCES "folders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trace_items" ADD CONSTRAINT "trace_items_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folders" ADD CONSTRAINT "folders_parentFolderId_fkey" FOREIGN KEY ("parentFolderId") REFERENCES "folders"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folders" ADD CONSTRAINT "folders_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "folders" ADD CONSTRAINT "folders_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_need_versions" ADD CONSTRAINT "user_need_versions_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_need_versions" ADD CONSTRAINT "user_need_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_input_versions" ADD CONSTRAINT "design_input_versions_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_input_versions" ADD CONSTRAINT "design_input_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_output_versions" ADD CONSTRAINT "design_output_versions_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "design_output_versions" ADD CONSTRAINT "design_output_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_item_versions" ADD CONSTRAINT "risk_item_versions_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_item_versions" ADD CONSTRAINT "risk_item_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_control_versions" ADD CONSTRAINT "risk_control_versions_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "risk_control_versions" ADD CONSTRAINT "risk_control_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_test_versions" ADD CONSTRAINT "verification_test_versions_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "verification_test_versions" ADD CONSTRAINT "verification_test_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "validation_test_versions" ADD CONSTRAINT "validation_test_versions_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "validation_test_versions" ADD CONSTRAINT "validation_test_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_versions" ADD CONSTRAINT "supplier_versions_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_versions" ADD CONSTRAINT "supplier_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_audit_versions" ADD CONSTRAINT "supplier_audit_versions_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "supplier_audit_versions" ADD CONSTRAINT "supplier_audit_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capa_versions" ADD CONSTRAINT "capa_versions_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "capa_versions" ADD CONSTRAINT "capa_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nonconformance_versions" ADD CONSTRAINT "nonconformance_versions_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "nonconformance_versions" ADD CONSTRAINT "nonconformance_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaint_versions" ADD CONSTRAINT "complaint_versions_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "complaint_versions" ADD CONSTRAINT "complaint_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "internal_audit_versions" ADD CONSTRAINT "internal_audit_versions_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "internal_audit_versions" ADD CONSTRAINT "internal_audit_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "management_review_versions" ADD CONSTRAINT "management_review_versions_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "management_review_versions" ADD CONSTRAINT "management_review_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_record_versions" ADD CONSTRAINT "training_record_versions_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "training_record_versions" ADD CONSTRAINT "training_record_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_versions" ADD CONSTRAINT "equipment_versions_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "equipment_versions" ADD CONSTRAINT "equipment_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_results" ADD CONSTRAINT "test_results_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_results" ADD CONSTRAINT "test_results_executedById_fkey" FOREIGN KEY ("executedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "test_results" ADD CONSTRAINT "test_results_reviewedById_fkey" FOREIGN KEY ("reviewedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trace_links" ADD CONSTRAINT "trace_links_sourceItemId_fkey" FOREIGN KEY ("sourceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trace_links" ADD CONSTRAINT "trace_links_targetItemId_fkey" FOREIGN KEY ("targetItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trace_links" ADD CONSTRAINT "trace_links_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "trace_links" ADD CONSTRAINT "trace_links_removedById_fkey" FOREIGN KEY ("removedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attachments" ADD CONSTRAINT "attachments_removedById_fkey" FOREIGN KEY ("removedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_fields" ADD CONSTRAINT "custom_fields_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_fields" ADD CONSTRAINT "custom_fields_addedById_fkey" FOREIGN KEY ("addedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "custom_fields" ADD CONSTRAINT "custom_fields_removedById_fkey" FOREIGN KEY ("removedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "e_signatures" ADD CONSTRAINT "e_signatures_signerId_fkey" FOREIGN KEY ("signerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_traceItemId_fkey" FOREIGN KEY ("traceItemId") REFERENCES "trace_items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "documents" ADD CONSTRAINT "documents_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_updates" ADD CONSTRAINT "document_updates_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_updates" ADD CONSTRAINT "document_updates_userId_fkey" FOREIGN KEY ("userId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_checkpoints" ADD CONSTRAINT "document_checkpoints_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "document_checkpoints" ADD CONSTRAINT "document_checkpoints_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_rounds" ADD CONSTRAINT "review_rounds_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_rounds" ADD CONSTRAINT "review_rounds_submittedById_fkey" FOREIGN KEY ("submittedById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_rounds" ADD CONSTRAINT "review_rounds_approverId_fkey" FOREIGN KEY ("approverId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_assignments" ADD CONSTRAINT "review_assignments_roundId_fkey" FOREIGN KEY ("roundId") REFERENCES "review_rounds"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "review_assignments" ADD CONSTRAINT "review_assignments_reviewerId_fkey" FOREIGN KEY ("reviewerId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_documentId_fkey" FOREIGN KEY ("documentId") REFERENCES "documents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_parentId_fkey" FOREIGN KEY ("parentId") REFERENCES "comments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_authorId_fkey" FOREIGN KEY ("authorId") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "comments" ADD CONSTRAINT "comments_resolvedById_fkey" FOREIGN KEY ("resolvedById") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "template_versions" ADD CONSTRAINT "template_versions_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "assets" ADD CONSTRAINT "assets_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applicability" ADD CONSTRAINT "applicability_productId_fkey" FOREIGN KEY ("productId") REFERENCES "products"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "applicability" ADD CONSTRAINT "applicability_setById_fkey" FOREIGN KEY ("setById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

