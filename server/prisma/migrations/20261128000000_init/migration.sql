-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "UserStatus" AS ENUM ('ACTIVE', 'DISABLED');

-- CreateEnum
CREATE TYPE "InventoryTxnType" AS ENUM ('OPENING', 'INWARD', 'CONSUMPTION', 'ADJUSTMENT', 'TRANSFER_OUT', 'TRANSFER_IN', 'REVERSAL');

-- CreateEnum
CREATE TYPE "RecordStatus" AS ENUM ('ACTIVE', 'REVERSED');

-- CreateEnum
CREATE TYPE "ApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('UNPAID', 'PARTIAL', 'PAID');

-- CreateEnum
CREATE TYPE "QcStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'PARTIAL');

-- CreateEnum
CREATE TYPE "PurchaseRequestStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'ORDERED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PurchaseOrderStatus" AS ENUM ('DRAFT', 'APPROVED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CLOSED', 'CANCELLED');

-- CreateEnum
CREATE TYPE "PoLineState" AS ENUM ('ACTIVE', 'ON_HOLD', 'CANCELLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "CustomerPoState" AS ENUM ('ACTIVE', 'ON_HOLD', 'CANCELLED', 'CLOSED');

-- CreateEnum
CREATE TYPE "MouldingType" AS ENUM ('HM', 'MM');

-- CreateEnum
CREATE TYPE "Priority" AS ENUM ('HIGH', 'MEDIUM', 'LOW');

-- CreateEnum
CREATE TYPE "FgTxnType" AS ENUM ('PRODUCTION', 'REJECTION', 'DISPATCH', 'ADJUSTMENT', 'OPENING', 'REVERSAL');

-- CreateEnum
CREATE TYPE "DeliveryStatus" AS ENUM ('DISPATCHED', 'IN_TRANSIT', 'DELIVERED', 'RETURNED');

-- CreateEnum
CREATE TYPE "AttendanceStatus" AS ENUM ('PRESENT', 'ABSENT', 'HALF_DAY', 'LEAVE', 'HOLIDAY', 'WEEKLY_OFF');

-- CreateEnum
CREATE TYPE "EmployeeStatus" AS ENUM ('ACTIVE', 'RESIGNED', 'TERMINATED', 'ON_LEAVE');

-- CreateEnum
CREATE TYPE "SafetyIncidentType" AS ENUM ('ACCIDENT', 'INCIDENT', 'NEAR_MISS');

-- CreateEnum
CREATE TYPE "Severity" AS ENUM ('INFO', 'LOW', 'MEDIUM', 'HIGH', 'CRITICAL');

-- CreateEnum
CREATE TYPE "AlertStatus" AS ENUM ('OPEN', 'ACKNOWLEDGED', 'RESOLVED');

-- CreateEnum
CREATE TYPE "ImportStatus" AS ENUM ('PREVIEWED', 'COMMITTED', 'PARTIAL', 'FAILED', 'ROLLED_BACK');

-- CreateEnum
CREATE TYPE "AssetStatus" AS ENUM ('ACTIVE', 'IN_REPAIR', 'SPARE', 'RETIRED');

-- CreateEnum
CREATE TYPE "ServiceStatus" AS ENUM ('UP', 'DOWN', 'DEGRADED', 'UNKNOWN');

-- CreateEnum
CREATE TYPE "BackupStatus" AS ENUM ('SUCCESS', 'FAILED', 'RUNNING');

-- CreateTable
CREATE TABLE "departments" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "departments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "roles" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(50) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "description" TEXT,
    "is_system" BOOLEAN NOT NULL DEFAULT false,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "roles_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "permissions" (
    "id" SERIAL NOT NULL,
    "key" VARCHAR(100) NOT NULL,
    "module" VARCHAR(50) NOT NULL,
    "description" TEXT NOT NULL,

    CONSTRAINT "permissions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "role_permissions" (
    "role_id" INTEGER NOT NULL,
    "permission_id" INTEGER NOT NULL,

    CONSTRAINT "role_permissions_pkey" PRIMARY KEY ("role_id","permission_id")
);

-- CreateTable
CREATE TABLE "users" (
    "id" SERIAL NOT NULL,
    "username" VARCHAR(50) NOT NULL,
    "full_name" VARCHAR(120) NOT NULL,
    "email" VARCHAR(150),
    "password_hash" TEXT NOT NULL,
    "role_id" INTEGER NOT NULL,
    "department_id" INTEGER,
    "status" "UserStatus" NOT NULL DEFAULT 'ACTIVE',
    "must_change_password" BOOLEAN NOT NULL DEFAULT false,
    "last_login_at" TIMESTAMP(3),
    "password_changed_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "user_sessions" (
    "id" UUID NOT NULL,
    "user_id" INTEGER NOT NULL,
    "user_agent" TEXT,
    "ip_address" VARCHAR(64),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "revoked_at" TIMESTAMP(3),

    CONSTRAINT "user_sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_logs" (
    "id" BIGSERIAL NOT NULL,
    "user_id" INTEGER,
    "action" VARCHAR(50) NOT NULL,
    "entity" VARCHAR(80) NOT NULL,
    "entity_id" VARCHAR(80),
    "module" VARCHAR(50),
    "before" JSONB,
    "after" JSONB,
    "reason" TEXT,
    "ip_address" VARCHAR(64),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "document_sequences" (
    "key" VARCHAR(40) NOT NULL,
    "value" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "document_sequences_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "system_settings" (
    "key" VARCHAR(100) NOT NULL,
    "value" JSONB NOT NULL,
    "description" TEXT,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "updated_by_id" INTEGER,

    CONSTRAINT "system_settings_pkey" PRIMARY KEY ("key")
);

-- CreateTable
CREATE TABLE "units_of_measure" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(10) NOT NULL,
    "name" VARCHAR(50) NOT NULL,
    "aliases" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "units_of_measure_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customers" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "name_key" VARCHAR(150) NOT NULL,
    "gstin" VARCHAR(20),
    "contact_person" VARCHAR(100),
    "phone" VARCHAR(30),
    "email" VARCHAR(150),
    "address" TEXT,
    "city" VARCHAR(80),
    "state" VARCHAR(80),
    "active" BOOLEAN NOT NULL DEFAULT true,
    "import_batch_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "customers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "vendors" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "name_key" VARCHAR(150) NOT NULL,
    "gstin" VARCHAR(20),
    "contact_person" VARCHAR(100),
    "phone" VARCHAR(30),
    "email" VARCHAR(150),
    "address" TEXT,
    "city" VARCHAR(80),
    "payment_terms_days" INTEGER,
    "rating" INTEGER,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "import_batch_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "vendors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "materials" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "name_key" VARCHAR(150) NOT NULL,
    "category" VARCHAR(40) NOT NULL DEFAULT 'RAW_MATERIAL',
    "uom_id" INTEGER NOT NULL,
    "min_stock" DECIMAL(14,3),
    "moderate_factor" DECIMAL(6,3),
    "reorder_target" DECIMAL(14,3),
    "urgency" VARCHAR(20),
    "gst_pct" DECIMAL(5,2),
    "hsn_code" VARCHAR(20),
    "default_vendor_id" INTEGER,
    "remarks" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "import_batch_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "materials_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_locations" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "is_default" BOOLEAN NOT NULL DEFAULT false,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_locations_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "items" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(60) NOT NULL,
    "name" VARCHAR(150) NOT NULL,
    "name_key" VARCHAR(150) NOT NULL,
    "customer_id" INTEGER,
    "unit_weight" DECIMAL(14,3) NOT NULL,
    "qty_per_box" INTEGER NOT NULL DEFAULT 1,
    "rr_weight" DECIMAL(14,3),
    "uom_id" INTEGER NOT NULL,
    "mold_type" VARCHAR(40),
    "core_required" BOOLEAN NOT NULL DEFAULT false,
    "core_type" VARCHAR(40),
    "moulding_type" "MouldingType" NOT NULL DEFAULT 'HM',
    "machining" BOOLEAN NOT NULL DEFAULT false,
    "machining_notes" TEXT,
    "parent_item_id" INTEGER,
    "drawing_no" VARCHAR(60),
    "material" VARCHAR(60),
    "remarks" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "import_batch_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "item_core_weights" (
    "id" SERIAL NOT NULL,
    "item_id" INTEGER NOT NULL,
    "core_name" VARCHAR(80) NOT NULL,
    "core_type" VARCHAR(40),
    "core_weight" DECIMAL(14,3) NOT NULL,
    "cores_per_casting" INTEGER NOT NULL DEFAULT 1,
    "remarks" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "item_core_weights_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "defects" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "category" VARCHAR(50),
    "description" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "defects_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "machines" (
    "id" SERIAL NOT NULL,
    "code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "type" VARCHAR(50),
    "department_id" INTEGER,
    "capacity_kg_per_day" DECIMAL(14,3),
    "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    "remarks" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "machines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "heats" (
    "id" SERIAL NOT NULL,
    "heat_no" VARCHAR(40) NOT NULL,
    "heat_date" DATE NOT NULL,
    "furnace_id" INTEGER,
    "shift" VARCHAR(10),
    "tap_temperature" DECIMAL(8,2),
    "liquid_metal_kg" DECIMAL(14,3),
    "grade" VARCHAR(40),
    "remarks" TEXT,
    "import_batch_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "heats_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "inventory_transactions" (
    "id" BIGSERIAL NOT NULL,
    "material_id" INTEGER NOT NULL,
    "location_id" INTEGER NOT NULL,
    "txn_date" DATE NOT NULL,
    "type" "InventoryTxnType" NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "unit_rate" DECIMAL(14,4),
    "value" DECIMAL(16,2),
    "ref_type" VARCHAR(40),
    "ref_id" INTEGER,
    "heat_id" INTEGER,
    "remarks" TEXT,
    "reversal_of_id" BIGINT,
    "import_batch_id" INTEGER,
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material_inwards" (
    "id" SERIAL NOT NULL,
    "inward_no" VARCHAR(30) NOT NULL,
    "inward_date" DATE NOT NULL,
    "bill_no" VARCHAR(60),
    "bill_date" DATE,
    "vendor_id" INTEGER,
    "material_id" INTEGER NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "unit_rate" DECIMAL(14,4),
    "taxable_amount" DECIMAL(16,2),
    "gst_pct" DECIMAL(5,2),
    "gst_amount" DECIMAL(16,2),
    "freight" DECIMAL(16,2),
    "other_charges" DECIMAL(16,2),
    "total_amount" DECIMAL(16,2),
    "landed_unit_cost" DECIMAL(14,4),
    "purchase_order_line_id" INTEGER,
    "payment_status" "PaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "qc_status" "QcStatus" NOT NULL DEFAULT 'PENDING',
    "qc_remarks" TEXT,
    "vehicle_no" VARCHAR(30),
    "remarks" TEXT,
    "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "import_batch_id" INTEGER,
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "material_inwards_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material_consumptions" (
    "id" SERIAL NOT NULL,
    "consumption_date" DATE NOT NULL,
    "material_id" INTEGER NOT NULL,
    "heat_id" INTEGER,
    "qty" DECIMAL(14,3) NOT NULL,
    "purpose" VARCHAR(60),
    "remarks" TEXT,
    "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "import_batch_id" INTEGER,
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "material_consumptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_adjustments" (
    "id" SERIAL NOT NULL,
    "adjustment_date" DATE NOT NULL,
    "material_id" INTEGER NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "source_type" VARCHAR(40),
    "source_id" INTEGER,
    "created_by_id" INTEGER,
    "approved_by_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_transfers" (
    "id" SERIAL NOT NULL,
    "transfer_date" DATE NOT NULL,
    "material_id" INTEGER NOT NULL,
    "from_location_id" INTEGER NOT NULL,
    "to_location_id" INTEGER NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "remarks" TEXT,
    "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_verifications" (
    "id" SERIAL NOT NULL,
    "verification_no" VARCHAR(30) NOT NULL,
    "verification_date" DATE NOT NULL,
    "remarks" TEXT,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "post_adjustments" BOOLEAN NOT NULL DEFAULT true,
    "created_by_id" INTEGER,
    "approved_by_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_verifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_verification_lines" (
    "id" SERIAL NOT NULL,
    "verification_id" INTEGER NOT NULL,
    "material_id" INTEGER NOT NULL,
    "book_qty" DECIMAL(14,3) NOT NULL,
    "physical_qty" DECIMAL(14,3) NOT NULL,
    "variance" DECIMAL(14,3) NOT NULL,
    "remarks" TEXT,

    CONSTRAINT "stock_verification_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "stock_snapshots" (
    "id" SERIAL NOT NULL,
    "snapshot_date" DATE NOT NULL,
    "material_id" INTEGER NOT NULL,
    "book_qty" DECIMAL(14,3) NOT NULL,
    "valuation_rate" DECIMAL(14,4),
    "value" DECIMAL(16,2),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "stock_snapshots_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "material_price_history" (
    "id" SERIAL NOT NULL,
    "material_id" INTEGER NOT NULL,
    "vendor_id" INTEGER,
    "price_date" DATE NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "unit_rate" DECIMAL(14,4) NOT NULL,
    "gst_pct" DECIMAL(5,2),
    "landed_cost" DECIMAL(14,4),
    "previous_rate" DECIMAL(14,4),
    "change_pct" DECIMAL(9,3),
    "inward_id" INTEGER,
    "invoice_no" VARCHAR(60),
    "source" VARCHAR(20) NOT NULL DEFAULT 'PURCHASE',
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "material_price_history_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_requests" (
    "id" SERIAL NOT NULL,
    "pr_no" VARCHAR(30) NOT NULL,
    "request_date" DATE NOT NULL,
    "department_id" INTEGER,
    "requested_by_id" INTEGER,
    "status" "PurchaseRequestStatus" NOT NULL DEFAULT 'SUBMITTED',
    "remarks" TEXT,
    "approved_by_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_requests_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_request_lines" (
    "id" SERIAL NOT NULL,
    "request_id" INTEGER NOT NULL,
    "material_id" INTEGER NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "required_by" DATE,
    "remarks" TEXT,

    CONSTRAINT "purchase_request_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_orders" (
    "id" SERIAL NOT NULL,
    "po_no" VARCHAR(30) NOT NULL,
    "vendor_id" INTEGER NOT NULL,
    "po_date" DATE NOT NULL,
    "expected_date" DATE,
    "status" "PurchaseOrderStatus" NOT NULL DEFAULT 'DRAFT',
    "payment_status" "PaymentStatus" NOT NULL DEFAULT 'UNPAID',
    "request_id" INTEGER,
    "remarks" TEXT,
    "created_by_id" INTEGER,
    "approved_by_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "purchase_orders_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "purchase_order_lines" (
    "id" SERIAL NOT NULL,
    "order_id" INTEGER NOT NULL,
    "material_id" INTEGER NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "unit_rate" DECIMAL(14,4) NOT NULL,
    "gst_pct" DECIMAL(5,2),
    "expected_date" DATE,
    "remarks" TEXT,

    CONSTRAINT "purchase_order_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_pos" (
    "id" SERIAL NOT NULL,
    "po_number" VARCHAR(60) NOT NULL,
    "customer_id" INTEGER NOT NULL,
    "po_date" DATE NOT NULL,
    "state" "CustomerPoState" NOT NULL DEFAULT 'ACTIVE',
    "reference_pending" BOOLEAN NOT NULL DEFAULT false,
    "remarks" TEXT,
    "closed_at" TIMESTAMP(3),
    "closed_by_id" INTEGER,
    "close_reason" TEXT,
    "short_closed" BOOLEAN NOT NULL DEFAULT false,
    "import_batch_id" INTEGER,
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_pos_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "customer_po_lines" (
    "id" SERIAL NOT NULL,
    "po_id" INTEGER NOT NULL,
    "line_no" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "order_qty" DECIMAL(14,3) NOT NULL,
    "unit_weight" DECIMAL(14,3) NOT NULL,
    "qty_per_box" INTEGER NOT NULL DEFAULT 1,
    "core_type" VARCHAR(40),
    "moulding_type" "MouldingType" NOT NULL DEFAULT 'HM',
    "po_price" DECIMAL(14,4),
    "committed_date" DATE,
    "priority" "Priority",
    "state" "PoLineState" NOT NULL DEFAULT 'ACTIVE',
    "hold_reason" TEXT,
    "closed_at" TIMESTAMP(3),
    "remarks" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "customer_po_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "po_qty_adjustments" (
    "id" SERIAL NOT NULL,
    "po_line_id" INTEGER NOT NULL,
    "field" VARCHAR(20) NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "reason" TEXT NOT NULL,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "created_by_id" INTEGER,
    "approved_by_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "po_qty_adjustments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_plans" (
    "id" SERIAL NOT NULL,
    "month" VARCHAR(7) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "status" VARCHAR(20) NOT NULL DEFAULT 'ACTIVE',
    "remarks" TEXT,
    "import_batch_id" INTEGER,
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "production_plans_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_plan_lines" (
    "id" SERIAL NOT NULL,
    "plan_id" INTEGER NOT NULL,
    "item_id" INTEGER NOT NULL,
    "customer_id" INTEGER,
    "po_line_id" INTEGER,
    "planned_qty" DECIMAL(14,3) NOT NULL,
    "unit_weight" DECIMAL(14,3) NOT NULL,
    "priority" "Priority" NOT NULL DEFAULT 'MEDIUM',
    "moulding_type" "MouldingType" NOT NULL DEFAULT 'HM',
    "remarks" TEXT,

    CONSTRAINT "production_plan_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_targets" (
    "id" SERIAL NOT NULL,
    "period_type" VARCHAR(10) NOT NULL,
    "period_start" DATE NOT NULL,
    "moulding_type" "MouldingType",
    "target_weight" DECIMAL(14,3),
    "target_qty" DECIMAL(14,3),
    "remarks" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "production_targets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "production_entries" (
    "id" SERIAL NOT NULL,
    "entry_no" VARCHAR(30) NOT NULL,
    "entry_date" DATE NOT NULL,
    "shift" VARCHAR(10),
    "heat_id" INTEGER,
    "item_id" INTEGER NOT NULL,
    "po_line_id" INTEGER,
    "machine_id" INTEGER,
    "qty" DECIMAL(14,3) NOT NULL,
    "unit_weight" DECIMAL(14,3) NOT NULL,
    "weight" DECIMAL(14,3) NOT NULL,
    "moulding_type" "MouldingType" NOT NULL,
    "boxes" INTEGER,
    "status" "ApprovalStatus" NOT NULL DEFAULT 'APPROVED',
    "record_status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "remarks" TEXT,
    "import_batch_id" INTEGER,
    "created_by_id" INTEGER,
    "approved_by_id" INTEGER,
    "approved_at" TIMESTAMP(3),
    "reversed_at" TIMESTAMP(3),
    "reversal_reason" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "production_entries_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "fg_transactions" (
    "id" BIGSERIAL NOT NULL,
    "item_id" INTEGER NOT NULL,
    "txn_date" DATE NOT NULL,
    "type" "FgTxnType" NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "ref_type" VARCHAR(40),
    "ref_id" INTEGER,
    "remarks" TEXT,
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "fg_transactions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "quality_inspections" (
    "id" SERIAL NOT NULL,
    "inspection_no" VARCHAR(30) NOT NULL,
    "inspection_date" DATE NOT NULL,
    "production_entry_id" INTEGER,
    "item_id" INTEGER NOT NULL,
    "heat_id" INTEGER,
    "stage" VARCHAR(30) NOT NULL DEFAULT 'FINAL',
    "inspected_qty" DECIMAL(14,3) NOT NULL,
    "accepted_qty" DECIMAL(14,3) NOT NULL,
    "rejected_qty" DECIMAL(14,3) NOT NULL,
    "unit_weight" DECIMAL(14,3) NOT NULL,
    "rejected_weight" DECIMAL(14,3) NOT NULL,
    "material_quality" VARCHAR(30),
    "inspector_name" VARCHAR(100),
    "remarks" TEXT,
    "record_status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "quality_inspections_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rejection_records" (
    "id" SERIAL NOT NULL,
    "inspection_id" INTEGER NOT NULL,
    "defect_id" INTEGER NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "weight" DECIMAL(14,3) NOT NULL,
    "reason" TEXT,
    "root_cause" TEXT,
    "corrective_action" TEXT,

    CONSTRAINT "rejection_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispatches" (
    "id" SERIAL NOT NULL,
    "dispatch_no" VARCHAR(30) NOT NULL,
    "dispatch_date" DATE NOT NULL,
    "customer_id" INTEGER NOT NULL,
    "vehicle_no" VARCHAR(30),
    "driver_name" VARCHAR(100),
    "driver_phone" VARCHAR(30),
    "transporter" VARCHAR(100),
    "lr_no" VARCHAR(60),
    "invoice_no" VARCHAR(60),
    "challan_no" VARCHAR(60),
    "delivery_address" TEXT,
    "expected_delivery_date" DATE,
    "delivered_at" DATE,
    "delivery_status" "DeliveryStatus" NOT NULL DEFAULT 'DISPATCHED',
    "remarks" TEXT,
    "status" "RecordStatus" NOT NULL DEFAULT 'ACTIVE',
    "reversed_at" TIMESTAMP(3),
    "reversal_reason" TEXT,
    "import_batch_id" INTEGER,
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "dispatches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispatch_lines" (
    "id" SERIAL NOT NULL,
    "dispatch_id" INTEGER NOT NULL,
    "po_line_id" INTEGER NOT NULL,
    "qty" DECIMAL(14,3) NOT NULL,
    "unit_weight" DECIMAL(14,3) NOT NULL,
    "weight" DECIMAL(14,3) NOT NULL,
    "boxes" INTEGER,
    "override_reason" TEXT,
    "remarks" TEXT,

    CONSTRAINT "dispatch_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "dispatch_documents" (
    "id" SERIAL NOT NULL,
    "dispatch_id" INTEGER NOT NULL,
    "doc_type" VARCHAR(30) NOT NULL,
    "file_name" TEXT NOT NULL,
    "stored_name" TEXT NOT NULL,
    "mime_type" VARCHAR(100) NOT NULL,
    "size_bytes" INTEGER NOT NULL,
    "uploaded_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "dispatch_documents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "employees" (
    "id" SERIAL NOT NULL,
    "employee_code" VARCHAR(20) NOT NULL,
    "name" VARCHAR(120) NOT NULL,
    "name_key" VARCHAR(120) NOT NULL,
    "designation" VARCHAR(80),
    "department_id" INTEGER,
    "report_type" VARCHAR(30),
    "salary_type" VARCHAR(20),
    "status" "EmployeeStatus" NOT NULL DEFAULT 'ACTIVE',
    "joining_date" DATE,
    "leaving_date" DATE,
    "phone" VARCHAR(30),
    "address" TEXT,
    "pf_applicable" BOOLEAN NOT NULL DEFAULT false,
    "esi_applicable" BOOLEAN NOT NULL DEFAULT false,
    "pf_number" VARCHAR(40),
    "esi_number" VARCHAR(40),
    "remarks" TEXT,
    "import_batch_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "employees_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "salary_structures" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "effective_from" DATE NOT NULL,
    "salary_rate" DECIMAL(14,4) NOT NULL,
    "rate_unit" VARCHAR(20) NOT NULL DEFAULT 'PER_DAY',
    "working_hours" DECIMAL(5,2),
    "ot_type" VARCHAR(20),
    "ot_rate" DECIMAL(14,4),
    "transport_allowance" DECIMAL(14,2),
    "remarks" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "salary_structures_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "attendance" (
    "id" SERIAL NOT NULL,
    "employee_id" INTEGER NOT NULL,
    "date" DATE NOT NULL,
    "status" "AttendanceStatus" NOT NULL,
    "hours_worked" DECIMAL(5,2),
    "ot_hours" DECIMAL(5,2),
    "output_qty" DECIMAL(14,3),
    "remarks" TEXT,
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "attendance_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "safety_incidents" (
    "id" SERIAL NOT NULL,
    "incident_date" DATE NOT NULL,
    "type" "SafetyIncidentType" NOT NULL,
    "severity" "Severity" NOT NULL DEFAULT 'LOW',
    "location" VARCHAR(100),
    "description" TEXT NOT NULL,
    "persons_involved" TEXT,
    "action_taken" TEXT,
    "reported_by" VARCHAR(100),
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "safety_incidents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "management_kpis" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "period_start" DATE NOT NULL,
    "period_end" DATE NOT NULL,
    "value" DECIMAL(16,3) NOT NULL,
    "target" DECIMAL(16,3),
    "unit" VARCHAR(20),
    "higher_is_better" BOOLEAN NOT NULL DEFAULT true,
    "notes" TEXT,
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "management_kpis_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "it_assets" (
    "id" SERIAL NOT NULL,
    "asset_tag" VARCHAR(30) NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "category" VARCHAR(30) NOT NULL,
    "hostname" VARCHAR(100),
    "ip_address" VARCHAR(45),
    "mac_address" VARCHAR(20),
    "os" VARCHAR(80),
    "cpu" VARCHAR(80),
    "ram_gb" INTEGER,
    "storage_gb" INTEGER,
    "disk_used_pct" DECIMAL(5,2),
    "location" VARCHAR(80),
    "manufacturer" VARCHAR(80),
    "model" VARCHAR(80),
    "serial_no" VARCHAR(80),
    "status" "AssetStatus" NOT NULL DEFAULT 'ACTIVE',
    "purchase_date" DATE,
    "warranty_until" DATE,
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    "deleted_at" TIMESTAMP(3),

    CONSTRAINT "it_assets_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "app_services" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "host_asset_id" INTEGER,
    "service_type" VARCHAR(30) NOT NULL,
    "url" TEXT,
    "port" INTEGER,
    "version" VARCHAR(40),
    "monitor" BOOLEAN NOT NULL DEFAULT false,
    "status" "ServiceStatus" NOT NULL DEFAULT 'UNKNOWN',
    "last_checked_at" TIMESTAMP(3),
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "app_services_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "uptime_checks" (
    "id" BIGSERIAL NOT NULL,
    "service_id" INTEGER NOT NULL,
    "checked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "up" BOOLEAN NOT NULL,
    "latency_ms" INTEGER,
    "message" TEXT,

    CONSTRAINT "uptime_checks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "software_licenses" (
    "id" SERIAL NOT NULL,
    "name" VARCHAR(100) NOT NULL,
    "vendor" VARCHAR(100),
    "license_type" VARCHAR(40),
    "seats" INTEGER,
    "seats_used" INTEGER,
    "reference" VARCHAR(100),
    "purchased_on" DATE,
    "expires_on" DATE,
    "cost" DECIMAL(14,2),
    "notes" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "software_licenses_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "backup_records" (
    "id" SERIAL NOT NULL,
    "started_at" TIMESTAMP(3) NOT NULL,
    "finished_at" TIMESTAMP(3),
    "status" "BackupStatus" NOT NULL,
    "backup_type" VARCHAR(20) NOT NULL DEFAULT 'FULL',
    "size_bytes" BIGINT,
    "location" TEXT,
    "message" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "backup_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "maintenance_records" (
    "id" SERIAL NOT NULL,
    "asset_id" INTEGER,
    "maintenance_date" DATE NOT NULL,
    "type" VARCHAR(30) NOT NULL,
    "description" TEXT NOT NULL,
    "performed_by" VARCHAR(100),
    "cost" DECIMAL(14,2),
    "next_due_date" DATE,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "maintenance_records_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "alerts" (
    "id" SERIAL NOT NULL,
    "dedupe_key" VARCHAR(160) NOT NULL,
    "type" VARCHAR(50) NOT NULL,
    "category" VARCHAR(30) NOT NULL,
    "severity" "Severity" NOT NULL,
    "status" "AlertStatus" NOT NULL DEFAULT 'OPEN',
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "entity_type" VARCHAR(50),
    "entity_id" VARCHAR(50),
    "department_code" VARCHAR(20),
    "link" TEXT,
    "data" JSONB,
    "occurrences" INTEGER NOT NULL DEFAULT 1,
    "first_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "acknowledged_at" TIMESTAMP(3),
    "acknowledged_by_id" INTEGER,
    "resolved_at" TIMESTAMP(3),
    "resolved_by_id" INTEGER,
    "resolution_note" TEXT,

    CONSTRAINT "alerts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notifications" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "alert_id" INTEGER,
    "category" VARCHAR(30) NOT NULL,
    "severity" "Severity" NOT NULL,
    "title" TEXT NOT NULL,
    "message" TEXT NOT NULL,
    "link" TEXT,
    "read_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "notifications_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification_preferences" (
    "id" SERIAL NOT NULL,
    "user_id" INTEGER NOT NULL,
    "category" VARCHAR(30) NOT NULL,
    "muted" BOOLEAN NOT NULL DEFAULT false,
    "min_severity" "Severity" NOT NULL DEFAULT 'LOW',
    "in_app" BOOLEAN NOT NULL DEFAULT true,
    "email" BOOLEAN NOT NULL DEFAULT false,

    CONSTRAINT "notification_preferences_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_batches" (
    "id" SERIAL NOT NULL,
    "file_name" TEXT NOT NULL,
    "sheet_name" TEXT NOT NULL,
    "target" VARCHAR(40) NOT NULL,
    "status" "ImportStatus" NOT NULL DEFAULT 'PREVIEWED',
    "total_rows" INTEGER NOT NULL DEFAULT 0,
    "success_rows" INTEGER NOT NULL DEFAULT 0,
    "failed_rows" INTEGER NOT NULL DEFAULT 0,
    "skipped_rows" INTEGER NOT NULL DEFAULT 0,
    "mapping" JSONB,
    "options" JSONB,
    "summary" JSONB,
    "created_by_id" INTEGER,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "committed_at" TIMESTAMP(3),
    "rolled_back_at" TIMESTAMP(3),
    "rolled_back_by_id" INTEGER,

    CONSTRAINT "import_batches_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_errors" (
    "id" SERIAL NOT NULL,
    "batch_id" INTEGER NOT NULL,
    "row_number" INTEGER NOT NULL,
    "column" VARCHAR(100),
    "severity" VARCHAR(10) NOT NULL DEFAULT 'ERROR',
    "message" TEXT NOT NULL,
    "raw_data" JSONB,

    CONSTRAINT "import_errors_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "import_batch_records" (
    "id" SERIAL NOT NULL,
    "batch_id" INTEGER NOT NULL,
    "entity" VARCHAR(50) NOT NULL,
    "entity_id" VARCHAR(50) NOT NULL,
    "action" VARCHAR(10) NOT NULL,
    "before" JSONB,

    CONSTRAINT "import_batch_records_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "departments_code_key" ON "departments"("code");

-- CreateIndex
CREATE UNIQUE INDEX "roles_code_key" ON "roles"("code");

-- CreateIndex
CREATE UNIQUE INDEX "permissions_key_key" ON "permissions"("key");

-- CreateIndex
CREATE UNIQUE INDEX "users_username_key" ON "users"("username");

-- CreateIndex
CREATE UNIQUE INDEX "users_email_key" ON "users"("email");

-- CreateIndex
CREATE INDEX "users_role_id_idx" ON "users"("role_id");

-- CreateIndex
CREATE INDEX "users_department_id_idx" ON "users"("department_id");

-- CreateIndex
CREATE INDEX "user_sessions_user_id_idx" ON "user_sessions"("user_id");

-- CreateIndex
CREATE INDEX "audit_logs_entity_entity_id_idx" ON "audit_logs"("entity", "entity_id");

-- CreateIndex
CREATE INDEX "audit_logs_user_id_idx" ON "audit_logs"("user_id");

-- CreateIndex
CREATE INDEX "audit_logs_created_at_idx" ON "audit_logs"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "units_of_measure_code_key" ON "units_of_measure"("code");

-- CreateIndex
CREATE UNIQUE INDEX "customers_code_key" ON "customers"("code");

-- CreateIndex
CREATE UNIQUE INDEX "customers_name_key_key" ON "customers"("name_key");

-- CreateIndex
CREATE UNIQUE INDEX "vendors_code_key" ON "vendors"("code");

-- CreateIndex
CREATE UNIQUE INDEX "vendors_name_key_key" ON "vendors"("name_key");

-- CreateIndex
CREATE UNIQUE INDEX "materials_code_key" ON "materials"("code");

-- CreateIndex
CREATE UNIQUE INDEX "materials_name_key_key" ON "materials"("name_key");

-- CreateIndex
CREATE INDEX "materials_uom_id_idx" ON "materials"("uom_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_locations_code_key" ON "stock_locations"("code");

-- CreateIndex
CREATE UNIQUE INDEX "items_code_key" ON "items"("code");

-- CreateIndex
CREATE UNIQUE INDEX "items_name_key_key" ON "items"("name_key");

-- CreateIndex
CREATE INDEX "items_customer_id_idx" ON "items"("customer_id");

-- CreateIndex
CREATE INDEX "item_core_weights_item_id_idx" ON "item_core_weights"("item_id");

-- CreateIndex
CREATE UNIQUE INDEX "defects_code_key" ON "defects"("code");

-- CreateIndex
CREATE UNIQUE INDEX "machines_code_key" ON "machines"("code");

-- CreateIndex
CREATE UNIQUE INDEX "heats_heat_no_key" ON "heats"("heat_no");

-- CreateIndex
CREATE INDEX "heats_heat_date_idx" ON "heats"("heat_date");

-- CreateIndex
CREATE UNIQUE INDEX "inventory_transactions_reversal_of_id_key" ON "inventory_transactions"("reversal_of_id");

-- CreateIndex
CREATE INDEX "inventory_transactions_material_id_txn_date_idx" ON "inventory_transactions"("material_id", "txn_date");

-- CreateIndex
CREATE INDEX "inventory_transactions_ref_type_ref_id_idx" ON "inventory_transactions"("ref_type", "ref_id");

-- CreateIndex
CREATE INDEX "inventory_transactions_txn_date_idx" ON "inventory_transactions"("txn_date");

-- CreateIndex
CREATE UNIQUE INDEX "material_inwards_inward_no_key" ON "material_inwards"("inward_no");

-- CreateIndex
CREATE INDEX "material_inwards_material_id_inward_date_idx" ON "material_inwards"("material_id", "inward_date");

-- CreateIndex
CREATE INDEX "material_inwards_vendor_id_idx" ON "material_inwards"("vendor_id");

-- CreateIndex
CREATE INDEX "material_inwards_purchase_order_line_id_idx" ON "material_inwards"("purchase_order_line_id");

-- CreateIndex
CREATE INDEX "material_consumptions_material_id_consumption_date_idx" ON "material_consumptions"("material_id", "consumption_date");

-- CreateIndex
CREATE INDEX "material_consumptions_heat_id_idx" ON "material_consumptions"("heat_id");

-- CreateIndex
CREATE INDEX "stock_adjustments_material_id_idx" ON "stock_adjustments"("material_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_verifications_verification_no_key" ON "stock_verifications"("verification_no");

-- CreateIndex
CREATE UNIQUE INDEX "stock_verification_lines_verification_id_material_id_key" ON "stock_verification_lines"("verification_id", "material_id");

-- CreateIndex
CREATE UNIQUE INDEX "stock_snapshots_snapshot_date_material_id_key" ON "stock_snapshots"("snapshot_date", "material_id");

-- CreateIndex
CREATE INDEX "material_price_history_material_id_price_date_idx" ON "material_price_history"("material_id", "price_date");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_requests_pr_no_key" ON "purchase_requests"("pr_no");

-- CreateIndex
CREATE UNIQUE INDEX "purchase_orders_po_no_key" ON "purchase_orders"("po_no");

-- CreateIndex
CREATE INDEX "purchase_orders_vendor_id_idx" ON "purchase_orders"("vendor_id");

-- CreateIndex
CREATE INDEX "purchase_order_lines_order_id_idx" ON "purchase_order_lines"("order_id");

-- CreateIndex
CREATE INDEX "purchase_order_lines_material_id_idx" ON "purchase_order_lines"("material_id");

-- CreateIndex
CREATE INDEX "customer_pos_po_date_idx" ON "customer_pos"("po_date");

-- CreateIndex
CREATE UNIQUE INDEX "customer_pos_customer_id_po_number_key" ON "customer_pos"("customer_id", "po_number");

-- CreateIndex
CREATE INDEX "customer_po_lines_item_id_idx" ON "customer_po_lines"("item_id");

-- CreateIndex
CREATE INDEX "customer_po_lines_committed_date_idx" ON "customer_po_lines"("committed_date");

-- CreateIndex
CREATE UNIQUE INDEX "customer_po_lines_po_id_line_no_key" ON "customer_po_lines"("po_id", "line_no");

-- CreateIndex
CREATE INDEX "po_qty_adjustments_po_line_id_idx" ON "po_qty_adjustments"("po_line_id");

-- CreateIndex
CREATE UNIQUE INDEX "production_plans_month_name_key" ON "production_plans"("month", "name");

-- CreateIndex
CREATE INDEX "production_plan_lines_plan_id_idx" ON "production_plan_lines"("plan_id");

-- CreateIndex
CREATE UNIQUE INDEX "production_targets_period_type_period_start_moulding_type_key" ON "production_targets"("period_type", "period_start", "moulding_type");

-- CreateIndex
CREATE UNIQUE INDEX "production_entries_entry_no_key" ON "production_entries"("entry_no");

-- CreateIndex
CREATE INDEX "production_entries_entry_date_idx" ON "production_entries"("entry_date");

-- CreateIndex
CREATE INDEX "production_entries_item_id_entry_date_idx" ON "production_entries"("item_id", "entry_date");

-- CreateIndex
CREATE INDEX "production_entries_po_line_id_idx" ON "production_entries"("po_line_id");

-- CreateIndex
CREATE INDEX "fg_transactions_item_id_txn_date_idx" ON "fg_transactions"("item_id", "txn_date");

-- CreateIndex
CREATE INDEX "fg_transactions_ref_type_ref_id_idx" ON "fg_transactions"("ref_type", "ref_id");

-- CreateIndex
CREATE UNIQUE INDEX "quality_inspections_inspection_no_key" ON "quality_inspections"("inspection_no");

-- CreateIndex
CREATE INDEX "quality_inspections_inspection_date_idx" ON "quality_inspections"("inspection_date");

-- CreateIndex
CREATE INDEX "quality_inspections_item_id_idx" ON "quality_inspections"("item_id");

-- CreateIndex
CREATE INDEX "quality_inspections_production_entry_id_idx" ON "quality_inspections"("production_entry_id");

-- CreateIndex
CREATE INDEX "rejection_records_inspection_id_idx" ON "rejection_records"("inspection_id");

-- CreateIndex
CREATE INDEX "rejection_records_defect_id_idx" ON "rejection_records"("defect_id");

-- CreateIndex
CREATE UNIQUE INDEX "dispatches_dispatch_no_key" ON "dispatches"("dispatch_no");

-- CreateIndex
CREATE INDEX "dispatches_dispatch_date_idx" ON "dispatches"("dispatch_date");

-- CreateIndex
CREATE INDEX "dispatches_customer_id_idx" ON "dispatches"("customer_id");

-- CreateIndex
CREATE INDEX "dispatch_lines_po_line_id_idx" ON "dispatch_lines"("po_line_id");

-- CreateIndex
CREATE INDEX "dispatch_lines_dispatch_id_idx" ON "dispatch_lines"("dispatch_id");

-- CreateIndex
CREATE UNIQUE INDEX "employees_employee_code_key" ON "employees"("employee_code");

-- CreateIndex
CREATE INDEX "employees_department_id_idx" ON "employees"("department_id");

-- CreateIndex
CREATE INDEX "employees_name_key_idx" ON "employees"("name_key");

-- CreateIndex
CREATE INDEX "salary_structures_employee_id_effective_from_idx" ON "salary_structures"("employee_id", "effective_from");

-- CreateIndex
CREATE INDEX "attendance_date_idx" ON "attendance"("date");

-- CreateIndex
CREATE UNIQUE INDEX "attendance_employee_id_date_key" ON "attendance"("employee_id", "date");

-- CreateIndex
CREATE INDEX "safety_incidents_incident_date_idx" ON "safety_incidents"("incident_date");

-- CreateIndex
CREATE INDEX "management_kpis_period_start_idx" ON "management_kpis"("period_start");

-- CreateIndex
CREATE UNIQUE INDEX "it_assets_asset_tag_key" ON "it_assets"("asset_tag");

-- CreateIndex
CREATE INDEX "uptime_checks_service_id_checked_at_idx" ON "uptime_checks"("service_id", "checked_at");

-- CreateIndex
CREATE INDEX "backup_records_started_at_idx" ON "backup_records"("started_at");

-- CreateIndex
CREATE INDEX "alerts_status_category_idx" ON "alerts"("status", "category");

-- CreateIndex
CREATE INDEX "alerts_dedupe_key_idx" ON "alerts"("dedupe_key");

-- CreateIndex
CREATE INDEX "notifications_user_id_read_at_idx" ON "notifications"("user_id", "read_at");

-- CreateIndex
CREATE INDEX "notifications_created_at_idx" ON "notifications"("created_at");

-- CreateIndex
CREATE UNIQUE INDEX "notification_preferences_user_id_category_key" ON "notification_preferences"("user_id", "category");

-- CreateIndex
CREATE INDEX "import_batches_created_at_idx" ON "import_batches"("created_at");

-- CreateIndex
CREATE INDEX "import_errors_batch_id_idx" ON "import_errors"("batch_id");

-- CreateIndex
CREATE INDEX "import_batch_records_batch_id_idx" ON "import_batch_records"("batch_id");

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "role_permissions" ADD CONSTRAINT "role_permissions_permission_id_fkey" FOREIGN KEY ("permission_id") REFERENCES "permissions"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_role_id_fkey" FOREIGN KEY ("role_id") REFERENCES "roles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "users" ADD CONSTRAINT "users_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "user_sessions" ADD CONSTRAINT "user_sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "audit_logs" ADD CONSTRAINT "audit_logs_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "materials" ADD CONSTRAINT "materials_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "units_of_measure"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "materials" ADD CONSTRAINT "materials_default_vendor_id_fkey" FOREIGN KEY ("default_vendor_id") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_uom_id_fkey" FOREIGN KEY ("uom_id") REFERENCES "units_of_measure"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "items" ADD CONSTRAINT "items_parent_item_id_fkey" FOREIGN KEY ("parent_item_id") REFERENCES "items"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "item_core_weights" ADD CONSTRAINT "item_core_weights_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "machines" ADD CONSTRAINT "machines_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "heats" ADD CONSTRAINT "heats_furnace_id_fkey" FOREIGN KEY ("furnace_id") REFERENCES "machines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_transactions" ADD CONSTRAINT "inventory_transactions_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_transactions" ADD CONSTRAINT "inventory_transactions_location_id_fkey" FOREIGN KEY ("location_id") REFERENCES "stock_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_transactions" ADD CONSTRAINT "inventory_transactions_heat_id_fkey" FOREIGN KEY ("heat_id") REFERENCES "heats"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "inventory_transactions" ADD CONSTRAINT "inventory_transactions_reversal_of_id_fkey" FOREIGN KEY ("reversal_of_id") REFERENCES "inventory_transactions"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_inwards" ADD CONSTRAINT "material_inwards_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_inwards" ADD CONSTRAINT "material_inwards_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_inwards" ADD CONSTRAINT "material_inwards_purchase_order_line_id_fkey" FOREIGN KEY ("purchase_order_line_id") REFERENCES "purchase_order_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_consumptions" ADD CONSTRAINT "material_consumptions_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_consumptions" ADD CONSTRAINT "material_consumptions_heat_id_fkey" FOREIGN KEY ("heat_id") REFERENCES "heats"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_adjustments" ADD CONSTRAINT "stock_adjustments_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_from_location_id_fkey" FOREIGN KEY ("from_location_id") REFERENCES "stock_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_transfers" ADD CONSTRAINT "stock_transfers_to_location_id_fkey" FOREIGN KEY ("to_location_id") REFERENCES "stock_locations"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_verification_lines" ADD CONSTRAINT "stock_verification_lines_verification_id_fkey" FOREIGN KEY ("verification_id") REFERENCES "stock_verifications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_verification_lines" ADD CONSTRAINT "stock_verification_lines_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "stock_snapshots" ADD CONSTRAINT "stock_snapshots_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_price_history" ADD CONSTRAINT "material_price_history_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_price_history" ADD CONSTRAINT "material_price_history_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "material_price_history" ADD CONSTRAINT "material_price_history_inward_id_fkey" FOREIGN KEY ("inward_id") REFERENCES "material_inwards"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_requests" ADD CONSTRAINT "purchase_requests_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_request_lines" ADD CONSTRAINT "purchase_request_lines_request_id_fkey" FOREIGN KEY ("request_id") REFERENCES "purchase_requests"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_request_lines" ADD CONSTRAINT "purchase_request_lines_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_orders" ADD CONSTRAINT "purchase_orders_vendor_id_fkey" FOREIGN KEY ("vendor_id") REFERENCES "vendors"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_order_id_fkey" FOREIGN KEY ("order_id") REFERENCES "purchase_orders"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "purchase_order_lines" ADD CONSTRAINT "purchase_order_lines_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_pos" ADD CONSTRAINT "customer_pos_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_po_lines" ADD CONSTRAINT "customer_po_lines_po_id_fkey" FOREIGN KEY ("po_id") REFERENCES "customer_pos"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "customer_po_lines" ADD CONSTRAINT "customer_po_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "po_qty_adjustments" ADD CONSTRAINT "po_qty_adjustments_po_line_id_fkey" FOREIGN KEY ("po_line_id") REFERENCES "customer_po_lines"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_plan_lines" ADD CONSTRAINT "production_plan_lines_plan_id_fkey" FOREIGN KEY ("plan_id") REFERENCES "production_plans"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_plan_lines" ADD CONSTRAINT "production_plan_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_plan_lines" ADD CONSTRAINT "production_plan_lines_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_plan_lines" ADD CONSTRAINT "production_plan_lines_po_line_id_fkey" FOREIGN KEY ("po_line_id") REFERENCES "customer_po_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_entries" ADD CONSTRAINT "production_entries_heat_id_fkey" FOREIGN KEY ("heat_id") REFERENCES "heats"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_entries" ADD CONSTRAINT "production_entries_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_entries" ADD CONSTRAINT "production_entries_po_line_id_fkey" FOREIGN KEY ("po_line_id") REFERENCES "customer_po_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "production_entries" ADD CONSTRAINT "production_entries_machine_id_fkey" FOREIGN KEY ("machine_id") REFERENCES "machines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "fg_transactions" ADD CONSTRAINT "fg_transactions_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_production_entry_id_fkey" FOREIGN KEY ("production_entry_id") REFERENCES "production_entries"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "quality_inspections" ADD CONSTRAINT "quality_inspections_heat_id_fkey" FOREIGN KEY ("heat_id") REFERENCES "heats"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rejection_records" ADD CONSTRAINT "rejection_records_inspection_id_fkey" FOREIGN KEY ("inspection_id") REFERENCES "quality_inspections"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rejection_records" ADD CONSTRAINT "rejection_records_defect_id_fkey" FOREIGN KEY ("defect_id") REFERENCES "defects"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatches" ADD CONSTRAINT "dispatches_customer_id_fkey" FOREIGN KEY ("customer_id") REFERENCES "customers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_lines" ADD CONSTRAINT "dispatch_lines_dispatch_id_fkey" FOREIGN KEY ("dispatch_id") REFERENCES "dispatches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_lines" ADD CONSTRAINT "dispatch_lines_po_line_id_fkey" FOREIGN KEY ("po_line_id") REFERENCES "customer_po_lines"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "dispatch_documents" ADD CONSTRAINT "dispatch_documents_dispatch_id_fkey" FOREIGN KEY ("dispatch_id") REFERENCES "dispatches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "employees" ADD CONSTRAINT "employees_department_id_fkey" FOREIGN KEY ("department_id") REFERENCES "departments"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "salary_structures" ADD CONSTRAINT "salary_structures_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "attendance" ADD CONSTRAINT "attendance_employee_id_fkey" FOREIGN KEY ("employee_id") REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "app_services" ADD CONSTRAINT "app_services_host_asset_id_fkey" FOREIGN KEY ("host_asset_id") REFERENCES "it_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "uptime_checks" ADD CONSTRAINT "uptime_checks_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "app_services"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "maintenance_records" ADD CONSTRAINT "maintenance_records_asset_id_fkey" FOREIGN KEY ("asset_id") REFERENCES "it_assets"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notifications" ADD CONSTRAINT "notifications_alert_id_fkey" FOREIGN KEY ("alert_id") REFERENCES "alerts"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification_preferences" ADD CONSTRAINT "notification_preferences_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_errors" ADD CONSTRAINT "import_errors_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "import_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "import_batch_records" ADD CONSTRAINT "import_batch_records_batch_id_fkey" FOREIGN KEY ("batch_id") REFERENCES "import_batches"("id") ON DELETE CASCADE ON UPDATE CASCADE;

