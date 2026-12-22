-- DropForeignKey
ALTER TABLE "dispatch_lines" DROP CONSTRAINT "dispatch_lines_po_line_id_fkey";

-- DropIndex
DROP INDEX "dispatch_lines_item_id_idx";

-- CreateTable
CREATE TABLE "closing_stocks" (
    "id" SERIAL NOT NULL,
    "closing_no" VARCHAR(30) NOT NULL,
    "as_on" DATE NOT NULL,
    "casting_rate_per_kg" DECIMAL(12,2) NOT NULL DEFAULT 105,
    "status" VARCHAR(10) NOT NULL DEFAULT 'DRAFT',
    "remarks" TEXT,
    "verification_id" INTEGER,
    "created_by_id" INTEGER,
    "updated_by_id" INTEGER,
    "finalized_by_id" INTEGER,
    "finalized_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "closing_stocks_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "closing_stock_rm_lines" (
    "id" SERIAL NOT NULL,
    "closing_id" INTEGER NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "material_id" INTEGER,
    "name" VARCHAR(150) NOT NULL,
    "opening_qty" DECIMAL(14,3),
    "inward_qty" DECIMAL(14,3),
    "used_qty" DECIMAL(14,3),
    "physical_qty" DECIMAL(14,3),
    "rate" DECIMAL(14,4),
    "remarks" TEXT,

    CONSTRAINT "closing_stock_rm_lines_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "closing_stock_casting_lines" (
    "id" SERIAL NOT NULL,
    "closing_id" INTEGER NOT NULL,
    "sort_order" INTEGER NOT NULL DEFAULT 0,
    "item_id" INTEGER,
    "name" VARCHAR(150) NOT NULL,
    "customer" VARCHAR(150),
    "qty" DECIMAL(14,3),
    "unit_weight" DECIMAL(12,3),
    "remarks" TEXT,

    CONSTRAINT "closing_stock_casting_lines_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "closing_stocks_closing_no_key" ON "closing_stocks"("closing_no");

-- CreateIndex
CREATE UNIQUE INDEX "closing_stocks_as_on_key" ON "closing_stocks"("as_on");

-- CreateIndex
CREATE INDEX "closing_stock_rm_lines_closing_id_idx" ON "closing_stock_rm_lines"("closing_id");

-- CreateIndex
CREATE INDEX "closing_stock_casting_lines_closing_id_idx" ON "closing_stock_casting_lines"("closing_id");

-- AddForeignKey
ALTER TABLE "dispatch_lines" ADD CONSTRAINT "dispatch_lines_po_line_id_fkey" FOREIGN KEY ("po_line_id") REFERENCES "customer_po_lines"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "closing_stock_rm_lines" ADD CONSTRAINT "closing_stock_rm_lines_closing_id_fkey" FOREIGN KEY ("closing_id") REFERENCES "closing_stocks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "closing_stock_rm_lines" ADD CONSTRAINT "closing_stock_rm_lines_material_id_fkey" FOREIGN KEY ("material_id") REFERENCES "materials"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "closing_stock_casting_lines" ADD CONSTRAINT "closing_stock_casting_lines_closing_id_fkey" FOREIGN KEY ("closing_id") REFERENCES "closing_stocks"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "closing_stock_casting_lines" ADD CONSTRAINT "closing_stock_casting_lines_item_id_fkey" FOREIGN KEY ("item_id") REFERENCES "items"("id") ON DELETE SET NULL ON UPDATE CASCADE;
