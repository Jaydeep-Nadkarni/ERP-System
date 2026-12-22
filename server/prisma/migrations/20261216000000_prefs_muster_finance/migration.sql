-- Per-user display preferences (customisation saved on the account, not just the device)
ALTER TABLE "users" ADD COLUMN "preferences" JSONB;

-- Office staff (white collar) monthly salary components
ALTER TABLE "salary_structures" ADD COLUMN "hra" DECIMAL(14,2), ADD COLUMN "conveyance" DECIMAL(14,2), ADD COLUMN "other_allowance" DECIMAL(14,2);

-- Monthly muster: days worked / OT / output per employee per month → labour cost
CREATE TABLE "monthly_musters" (
  "id" SERIAL PRIMARY KEY,
  "employee_id" INTEGER NOT NULL REFERENCES "employees"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "month" DATE NOT NULL,
  "days_worked" DECIMAL(6,2),
  "ot_hours" DECIMAL(8,2),
  "output_qty" DECIMAL(14,3),
  "incentive" DECIMAL(14,2),
  "remarks" TEXT,
  "updated_by_id" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL
);
CREATE UNIQUE INDEX "monthly_musters_employee_id_month_key" ON "monthly_musters"("employee_id", "month");
CREATE INDEX "monthly_musters_month_idx" ON "monthly_musters"("month");

-- Revenue / expenditure / margin is management information: new permission for Super Admin and Management
INSERT INTO "permissions" ("key", "module", "description")
VALUES ('finance.view', 'finance', 'View revenue, expenditure, labour cost totals and margin')
ON CONFLICT ("key") DO NOTHING;
INSERT INTO "role_permissions" ("role_id", "permission_id")
SELECT r.id, p.id FROM "roles" r CROSS JOIN "permissions" p
WHERE r.code IN ('SUPER_ADMIN', 'MANAGEMENT') AND p.key = 'finance.view'
ON CONFLICT DO NOTHING;
