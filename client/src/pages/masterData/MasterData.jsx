import { Navigate, Route, Routes } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { Box, Building2, Cog, Database, Flame, Layers, MapPin, Package, Ruler, ShieldAlert, Truck, Users2 } from 'lucide-react';
import { get } from '../../services/api';
import { PageHeader, NavTabs } from '../../components/ui/Layout';
import { ResourcePage } from '../../components/data/ResourcePage';


function useUomOptions() {
  const q = useQuery({ queryKey: ['lookup', 'uoms-all'], queryFn: () => get('/lookups/options/uoms', { limit: 50 }), staleTime: 600000 });
  return (q.data || []).map((o) => ({ value: o.value, label: o.label }));
}

export const MATERIAL_COLUMNS = (uoms) => [
  { key: 'code', header: 'Code', width: 100 },
  { key: 'name', header: 'Material (ITEM)', required: true, width: 200 },
  { key: 'category', header: 'Category', type: 'select', width: 130, options: ['RAW_MATERIAL', 'RETURNS', 'ADDITIVE', 'MOULDING', 'CORE_MAKING', 'CONSUMABLE', 'SPARES'].map((v) => ({ value: v, label: v.replace(/_/g, ' ') })) },
  { key: 'uomId', header: 'Units', type: 'select', required: true, width: 90, options: uoms, },
  { key: 'minStock', header: 'MSQ (min stock)', type: 'number', width: 120 },
  { key: 'moderateFactor', header: 'Moderate ×', type: 'number', width: 100 },
  { key: 'reorderTarget', header: 'Reorder target', type: 'number', width: 120 },
  { key: 'urgency', header: 'Urgency', type: 'select', width: 110, options: [{ value: 'CRITICAL', label: 'CRITICAL' }, { value: 'NORMAL', label: 'NORMAL' }] },
  { key: 'gstPct', header: 'GST %', type: 'number', width: 80 },
  { key: 'hsnCode', header: 'HSN', width: 90 },
  { key: 'defaultVendorId', header: 'Default vendor', type: 'lookup', source: 'vendors', display: (r) => r.defaultVendor?.name, width: 190 },
  { key: 'active', header: 'Active', type: 'bool', width: 70 },
];

export const ITEM_COLUMNS = (uoms) => [
  { key: 'code', header: 'Code', width: 100 },
  { key: 'name', header: 'ITEM', required: true, width: 220 },
  { key: 'customerId', header: 'CUSTOMER', type: 'lookup', source: 'customers', display: (r) => r.customer?.name, width: 200 },
  { key: 'unitWeight', header: 'UNIT_WEIGHT (kg)', type: 'number', required: true, width: 120 },
  { key: 'qtyPerBox', header: 'QTY_PER_BOX', type: 'number', width: 100 },
  { key: 'boxWeight', header: 'Box weight', type: 'computed', get: (r) => r.boxWeight, width: 100 },
  { key: 'rrWeight', header: 'RR_WEIGHT', type: 'number', width: 100 },
  { key: 'pouringWeight', header: 'Pouring wt', type: 'computed', get: (r) => r.pouringWeight, width: 100 },
  { key: 'uomId', header: 'UOM', type: 'select', options: uoms, width: 80 },
  { key: 'moldType', header: 'MOLD_TYPE', type: 'select', width: 120, options: ['Green sand', 'CO2', 'Shell', 'No bake'].map((v) => ({ value: v, label: v })) },
  { key: 'coreRequired', header: 'CORE', type: 'bool', width: 70 },
  { key: 'coreType', header: 'CORE_TYPE', type: 'select', width: 110, options: ['No bake', 'Shell', 'CO2'].map((v) => ({ value: v, label: v })) },
  { key: 'coreWeightTotal', header: 'CORE WEIGHT', type: 'computed', get: (r) => (r.coreWeights?.length ? r.coreWeightTotal : null), width: 110 },
  { key: 'mouldingType', header: 'MM/HM', type: 'select', width: 80, options: [{ value: 'HM', label: 'HM' }, { value: 'MM', label: 'MM' }] },
  { key: 'machining', header: 'MACHINING', type: 'bool', width: 90 },
  { key: 'parentItemId', header: 'Variant of', type: 'lookup', source: 'items', display: (r) => r.parentItem?.name, width: 180 },
  { key: 'drawingNo', header: 'Drawing no.', width: 110 },
  { key: 'active', header: 'Active', type: 'bool', width: 70 },
];

const CUSTOMER_COLUMNS = [
  { key: 'code', header: 'Code', width: 100 }, { key: 'name', header: 'CUSTOMER', required: true, width: 240 }, { key: 'gstin', header: 'GSTIN', width: 150 },
  { key: 'contactPerson', header: 'Contact person', width: 150 }, { key: 'phone', header: 'Phone', width: 130 }, { key: 'email', header: 'Email', width: 180 },
  { key: 'city', header: 'City', width: 110 }, { key: 'state', header: 'State', width: 110 }, { key: 'address', header: 'Address', width: 220 },
  { key: 'items', header: 'Items', type: 'computed', get: (r) => r._count?.items, width: 70 }, { key: 'pos', header: 'POs', type: 'computed', get: (r) => r._count?.pos, width: 70 },
  { key: 'active', header: 'Active', type: 'bool', width: 70 },
];
const VENDOR_COLUMNS = [
  { key: 'code', header: 'Code', width: 100 }, { key: 'name', header: 'VENDOR', required: true, width: 240 }, { key: 'gstin', header: 'GSTIN', width: 150 },
  { key: 'contactPerson', header: 'Contact', width: 140 }, { key: 'phone', header: 'Phone', width: 130 }, { key: 'email', header: 'Email', width: 180 },
  { key: 'city', header: 'City', width: 110 }, { key: 'paymentTermsDays', header: 'Credit days', type: 'number', width: 100 }, { key: 'rating', header: 'Rating (1–5)', type: 'number', width: 100 },
  { key: 'inwards', header: 'Receipts', type: 'computed', get: (r) => r._count?.inwards, width: 80 }, { key: 'active', header: 'Active', type: 'bool', width: 70 },
];
const CORE_COLUMNS = [
  { key: 'itemId', header: 'Item', type: 'lookup', source: 'items', display: (r) => r.item?.name, required: true, width: 240 },
  { key: 'coreName', header: 'Core name', required: true, width: 150 },
  { key: 'coreType', header: 'Core type', type: 'select', options: ['No bake', 'Shell', 'CO2'].map((v) => ({ value: v, label: v })), width: 110 },
  { key: 'coreWeight', header: 'Weight per core (kg)', type: 'number', required: true, width: 150 },
  { key: 'coresPerCasting', header: 'Cores / casting', type: 'number', width: 120 },
  { key: 'totalCoreWeight', header: 'Core wt / casting', type: 'computed', get: (r) => r.totalCoreWeight, width: 140 },
  { key: 'remarks', header: 'Remarks', width: 200 },
];
const DEFECT_COLUMNS = [{ key: 'code', header: 'Code', width: 90 }, { key: 'name', header: 'Defect', required: true, width: 200 }, { key: 'category', header: 'Category', width: 140 }, { key: 'description', header: 'Description', width: 300 }, { key: 'active', header: 'Active', type: 'bool', width: 70 }];
const HEAT_COLUMNS = [
  { key: 'heatNo', header: 'HEAT NUMBER', required: true, width: 140 }, { key: 'heatDate', header: 'Date', type: 'date', required: true, width: 120 },
  { key: 'furnaceId', header: 'Furnace', type: 'lookup', source: 'machines', display: (r) => r.furnace?.name, width: 200 }, { key: 'shift', header: 'Shift', width: 70 },
  { key: 'grade', header: 'Grade', width: 100 }, { key: 'tapTemperature', header: 'Tap temp (°C)', type: 'number', width: 110 }, { key: 'liquidMetalKg', header: 'Liquid metal (kg)', type: 'number', width: 130 },
  { key: 'consumptions', header: 'RM lines', type: 'computed', get: (r) => r._count?.consumptions, width: 80 }, { key: 'production', header: 'Prod. entries', type: 'computed', get: (r) => r._count?.productionEntries, width: 100 },
  { key: 'remarks', header: 'Remarks', width: 200 },
];
const MACHINE_COLUMNS = [
  { key: 'code', header: 'Code', width: 90 }, { key: 'name', header: 'Machine', required: true, width: 220 },
  { key: 'type', header: 'Type', type: 'select', options: ['FURNACE', 'MOULDING', 'CORE', 'FETTLING', 'MACHINING', 'OTHER'].map((v) => ({ value: v, label: v })), width: 120 },
  { key: 'departmentId', header: 'Department', type: 'lookup', source: 'departments', display: (r) => r.department?.name, width: 150 },
  { key: 'capacityKgPerDay', header: 'Capacity (kg/day)', type: 'number', width: 140 },
  { key: 'status', header: 'Status', type: 'select', options: ['ACTIVE', 'UNDER_MAINTENANCE', 'IDLE', 'RETIRED'].map((v) => ({ value: v, label: v.replace(/_/g, ' ') })), width: 150 },
  { key: 'remarks', header: 'Remarks', width: 200 },
];
const UOM_COLUMNS = [{ key: 'code', header: 'Code', required: true, width: 90 }, { key: 'name', header: 'Name', required: true, width: 180 }, { key: 'aliasText', header: 'Workbook aliases', type: 'computed', get: (r) => (r.aliases || []).join(', '), width: 220 }];
const DEPT_COLUMNS = [{ key: 'code', header: 'Code', required: true, width: 100 }, { key: 'name', header: 'Department', required: true, width: 200 }, { key: 'description', header: 'Description', width: 300 }, { key: 'active', header: 'Active', type: 'bool', width: 70 }];
const LOC_COLUMNS = [{ key: 'code', header: 'Code', required: true, width: 100 }, { key: 'name', header: 'Location', required: true, width: 220 }, { key: 'isDefault', header: 'Default', type: 'bool', width: 80 }, { key: 'active', header: 'Active', type: 'bool', width: 70 }];

export default function MasterData() {
  const uoms = useUomOptions();
  const kgId = uoms.find((u) => u.label === 'KG')?.value;
  return (
    <>
      <PageHeader title="Master data" subtitle="Shared reference data used by every department. Edit like a spreadsheet — the server validates and audits every change." icon={Database} />
      <NavTabs items={[
        { to: 'materials', label: 'Materials', icon: Package }, { to: 'items', label: 'Items', icon: Box }, { to: 'core-weights', label: 'Core weights', icon: Layers },
        { to: 'customers', label: 'Customers', icon: Building2 }, { to: 'vendors', label: 'Vendors', icon: Truck }, { to: 'defects', label: 'Defects', icon: ShieldAlert },
        { to: 'heats', label: 'Heats', icon: Flame }, { to: 'machines', label: 'Machines', icon: Cog }, { to: 'uoms', label: 'Units', icon: Ruler },
        { to: 'departments', label: 'Departments', icon: Users2 }, { to: 'locations', label: 'Stock locations', icon: MapPin },
      ]} />
      <Routes>
        <Route index element={<Navigate to="materials" replace />} />
        <Route path="materials" element={<ResourcePage resource="materials" rowLabel="material" columns={MATERIAL_COLUMNS(uoms)} newRowDefaults={{ category: 'RAW_MATERIAL', uomId: kgId, active: true }} />} />
        <Route path="items" element={<ResourcePage resource="items" rowLabel="item" columns={ITEM_COLUMNS(uoms)} newRowDefaults={{ uomId: kgId, qtyPerBox: 1, mouldingType: 'HM', active: true }} />} />
        <Route path="core-weights" element={<ResourcePage resource="item-core-weights" rowLabel="core" columns={CORE_COLUMNS} newRowDefaults={{ coresPerCasting: 1 }} />} />
        <Route path="customers" element={<ResourcePage resource="customers" rowLabel="customer" columns={CUSTOMER_COLUMNS} newRowDefaults={{ active: true }} />} />
        <Route path="vendors" element={<ResourcePage resource="vendors" rowLabel="vendor" columns={VENDOR_COLUMNS} newRowDefaults={{ active: true }} />} />
        <Route path="defects" element={<ResourcePage resource="defects" rowLabel="defect" columns={DEFECT_COLUMNS} newRowDefaults={{ active: true }} />} />
        <Route path="heats" element={<ResourcePage resource="heats" rowLabel="heat" columns={HEAT_COLUMNS} pageSize={200} />} />
        <Route path="machines" element={<ResourcePage resource="machines" rowLabel="machine" columns={MACHINE_COLUMNS} newRowDefaults={{ status: 'ACTIVE' }} />} />
        <Route path="uoms" element={<ResourcePage resource="uoms" rowLabel="unit" columns={UOM_COLUMNS} />} />
        <Route path="departments" element={<ResourcePage resource="departments" rowLabel="department" columns={DEPT_COLUMNS} newRowDefaults={{ active: true }} />} />
        <Route path="locations" element={<ResourcePage resource="stock-locations" rowLabel="location" columns={LOC_COLUMNS} newRowDefaults={{ active: true }} />} />
      </Routes>
    </>
  );
}
