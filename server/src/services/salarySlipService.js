'use strict';
/**
 * Monthly salary slips (PDF, A4, one page per employee) built from the same figures as Labour cost:
 * salary structure + monthly muster / attendance. Employee deductions (PF, ESI, professional tax) follow HR settings.
 * Slips based on assumed days or missing output are watermarked DRAFT so they are not issued by mistake.
 */
const path = require('path');
const fs = require('fs');
const PDFDocument = require('pdfkit');
const dayjs = require('dayjs');
const { prisma } = require('../config/prisma');
const settings = require('./settingsService');
const hr = require('./hrService');
const { badRequest } = require('../utils/errors');

const LOGO = path.join(__dirname, '..', '..', 'assets', 'logo.png');
const OLIVE = '#36371B';
const LIME = '#B5C91F';
const GREY = '#6B7280';
const LINE = '#D9DBD0';

const r2 = (v) => Math.round((Number(v) || 0) * 100) / 100;
const money = (v) => `Rs. ${r2(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
const amt = (v) => r2(v).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

// ── amount in words (Indian numbering: thousand, lakh, crore) ──
const ONES = ['', 'One', 'Two', 'Three', 'Four', 'Five', 'Six', 'Seven', 'Eight', 'Nine', 'Ten', 'Eleven', 'Twelve', 'Thirteen', 'Fourteen', 'Fifteen', 'Sixteen', 'Seventeen', 'Eighteen', 'Nineteen'];
const TENS = ['', '', 'Twenty', 'Thirty', 'Forty', 'Fifty', 'Sixty', 'Seventy', 'Eighty', 'Ninety'];
function two(n) { return n < 20 ? ONES[n] : `${TENS[Math.floor(n / 10)]}${n % 10 ? ` ${ONES[n % 10]}` : ''}`; }
function three(n) { const h = Math.floor(n / 100); const r = n % 100; return [h ? `${ONES[h]} Hundred` : '', r ? two(r) : ''].filter(Boolean).join(' '); }
function words(num) {
  let n = Math.floor(num);
  if (n === 0) return 'Zero';
  const parts = [];
  const crore = Math.floor(n / 1e7); n %= 1e7;
  const lakh = Math.floor(n / 1e5); n %= 1e5;
  const thousand = Math.floor(n / 1e3); n %= 1e3;
  if (crore) parts.push(`${words(crore)} Crore`);
  if (lakh) parts.push(`${two(lakh)} Lakh`);
  if (thousand) parts.push(`${two(thousand)} Thousand`);
  if (n) parts.push(three(n));
  return parts.join(' ');
}
function rupeesInWords(v) {
  const rupees = Math.floor(r2(v));
  const paise = Math.round((r2(v) - rupees) * 100);
  return `Rupees ${words(rupees)}${paise ? ` and ${two(paise)} Paise` : ''} Only`;
}

/** Slip figures for a month (optionally some employees / one category). */
async function slipData(month, { employeeIds, category } = {}) {
  if (!/^\d{4}-\d{2}$/.test(String(month || ''))) throw badRequest('Choose a month (YYYY-MM)');
  const lc = await hr.labourCost(month);
  const ids = employeeIds?.length ? new Set(employeeIds.map(Number)) : null;
  const rows = lc.rows.filter((r) => (!ids || ids.has(r.employeeId)) && (!category || r.category === category));
  const [pfEmpPct, pfCeil, esiEmpPct, esiLimit, pt, company, address] = await Promise.all(
    ['hr.pfEmployeePct', 'hr.pfWageCeiling', 'hr.esiEmployeePct', 'hr.esiGrossLimit', 'hr.professionalTax', 'company.name', 'company.address'].map((k) => settings.get(k)),
  );
  const emps = await prisma.employee.findMany({
    where: { id: { in: rows.map((r) => r.employeeId) } },
    select: { id: true, joiningDate: true, pfApplicable: true, esiApplicable: true, pfNumber: true, esiNumber: true, department: { select: { name: true } } },
  });
  const byId = new Map(emps.map((e) => [e.id, e]));
  const m = dayjs(`${month}-01`);
  const slips = rows.map((r) => {
    const e = byId.get(r.employeeId) || {};
    const earnings = [
      ['Basic', r.basic],
      ...(r.hra ? [['House rent allowance (HRA)', r.hra]] : []),
      ...(r.conveyance ? [['Conveyance', r.conveyance]] : []),
      ...(r.otherAllowance ? [['Other allowance', r.otherAllowance]] : []),
      ...(!r.hra && !r.conveyance && !r.otherAllowance && r.allowances ? [['Allowances', r.allowances]] : []),
      ...(r.overtime ? [[`Overtime (${r.otHours} h)`, r.overtime]] : []),
      ...(r.transport ? [['Transport allowance', r.transport]] : []),
      ...(r.incentive ? [['Incentive', r.incentive]] : []),
    ];
    const gross = r2(r.gross);
    const pf = e.pfApplicable ? r2((Math.min(r.basic, Number(pfCeil)) * Number(pfEmpPct)) / 100) : 0;
    const esi = e.esiApplicable && gross <= Number(esiLimit) ? r2((gross * Number(esiEmpPct)) / 100) : 0;
    const ptax = Number(pt) > 0 && gross > 0 ? r2(pt) : 0;
    const deductions = [
      ...(pf ? [['Provident fund (employee)', pf]] : []),
      ...(esi ? [['ESI (employee)', esi]] : []),
      ...(ptax ? [['Professional tax', ptax]] : []),
    ];
    const totalDed = r2(deductions.reduce((a, d) => a + d[1], 0));
    const draft = !!r.flag || r.basis === 'assumed' || r.basis === 'missing';
    return {
      employeeId: r.employeeId, employeeCode: r.employeeCode, name: r.name, designation: r.designation, department: e.department?.name || r.department || null,
      category: r.categoryLabel, joiningDate: e.joiningDate, pfNumber: e.pfNumber, esiNumber: e.esiNumber,
      month, monthLabel: m.format('MMMM YYYY'), daysInMonth: m.daysInMonth(), daysPaid: r.days, otHours: r.otHours, output: r.output,
      rate: r.rate, rateUnit: r.rateUnit, basis: r.basis, flag: r.flag, draft,
      earnings, deductions, gross, totalDeductions: totalDed, net: r2(gross - totalDed), netInWords: rupeesInWords(gross - totalDed),
      employer: { pf: r.employerPf, esi: r.employerEsi, ctc: r.cost },
    };
  });
  return { month, monthLabel: m.format('MMMM YYYY'), company: String(company || 'Mangesh Alloys'), address: String(address || ''), slips };
}

function drawSlip(doc, s, company, address) {
  const L = 40; const R = doc.page.width - 40; const W = R - L;
  if (s.draft) {
    doc.save().rotate(-30, { origin: [doc.page.width / 2, doc.page.height / 2] }).fontSize(90).fillColor('#E11D48').opacity(0.07)
      .text('DRAFT', 0, doc.page.height / 2 - 60, { width: doc.page.width, align: 'center' }).restore().opacity(1);
  }
  // header band
  doc.rect(0, 0, doc.page.width, 6).fill(LIME);
  if (fs.existsSync(LOGO)) doc.image(LOGO, L, 22, { height: 52 });
  doc.fillColor(OLIVE).font('Helvetica-Bold').fontSize(18).text(company.toUpperCase(), L + 130, 28, { width: W - 130, align: 'right' });
  doc.font('Helvetica').fontSize(9).fillColor(GREY).text(address || 'Manufacturing — Foundry', L + 130, 50, { width: W - 130, align: 'right' });
  doc.moveTo(L, 86).lineTo(R, 86).lineWidth(1).strokeColor(OLIVE).stroke();
  doc.font('Helvetica-Bold').fontSize(13).fillColor(OLIVE).text(`SALARY SLIP — ${s.monthLabel.toUpperCase()}`, L, 96, { width: W, align: 'center' });

  // employee details
  let y = 122;
  const info = [
    ['Employee name', s.name], ['Employee code', s.employeeCode],
    ['Designation', s.designation || '—'], ['Department', s.department || '—'],
    ['Category', s.category || '—'], ['Date of joining', s.joiningDate ? dayjs(s.joiningDate).format('DD MMM YYYY') : '—'],
    ['PF number', s.pfNumber || '—'], ['ESI number', s.esiNumber || '—'],
    ['Days in month', String(s.daysInMonth)], ['Days paid', s.daysPaid === null || s.daysPaid === undefined ? '—' : String(s.daysPaid)],
    ...(s.otHours ? [['Overtime hours', String(s.otHours)]] : []),
    ...(s.output !== null && s.output !== undefined && s.rateUnit && !['PER_MONTH', 'PER_DAY'].includes(s.rateUnit) ? [['Output', `${s.output} ${s.rateUnit === 'PER_KG' ? 'kg' : 'pcs'}`]] : []),
  ];
  doc.roundedRect(L, y, W, Math.ceil(info.length / 2) * 18 + 14, 6).fillColor('#F6F6EC').fill();
  y += 8;
  info.forEach(([k, v], i) => {
    const x = i % 2 === 0 ? L + 12 : L + W / 2 + 6;
    const yy = y + Math.floor(i / 2) * 18;
    doc.font('Helvetica').fontSize(9).fillColor(GREY).text(k, x, yy, { width: 95 });
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#111827').text(v, x + 98, yy, { width: W / 2 - 120 });
  });
  y += Math.ceil(info.length / 2) * 18 + 20;

  // earnings | deductions
  const colW = W / 2;
  const head = (x, t1, t2) => {
    doc.rect(x, y, colW, 20).fill(OLIVE);
    doc.font('Helvetica-Bold').fontSize(9.5).fillColor('#FFFFFF').text(t1, x + 10, y + 6, { width: colW - 110 });
    doc.text(t2, x + colW - 100, y + 6, { width: 90, align: 'right' });
  };
  head(L, 'EARNINGS', 'AMOUNT (Rs.)');
  head(L + colW, 'DEDUCTIONS', 'AMOUNT (Rs.)');
  y += 20;
  const n = Math.max(s.earnings.length, s.deductions.length, 3);
  for (let i = 0; i < n; i += 1) {
    const yy = y + i * 20;
    if (i % 2 === 1) doc.rect(L, yy, W, 20).fill('#FAFAF7');
    const e = s.earnings[i]; const d = s.deductions[i];
    doc.font('Helvetica').fontSize(9.5).fillColor('#111827');
    if (e) { doc.text(e[0], L + 10, yy + 6, { width: colW - 110 }); doc.text(amt(e[1]), L + colW - 100, yy + 6, { width: 90, align: 'right' }); }
    if (d) { doc.text(d[0], L + colW + 10, yy + 6, { width: colW - 110 }); doc.text(amt(d[1]), R - 100, yy + 6, { width: 90, align: 'right' }); }
    if (!d && i === 0 && !s.deductions.length) doc.fillColor(GREY).text('No deductions', L + colW + 10, yy + 6);
  }
  y += n * 20;
  doc.rect(L, y, W, 22).fill('#EBEBD3');
  doc.font('Helvetica-Bold').fontSize(10).fillColor(OLIVE);
  doc.text('Gross earnings', L + 10, y + 7); doc.text(amt(s.gross), L + colW - 100, y + 7, { width: 90, align: 'right' });
  doc.text('Total deductions', L + colW + 10, y + 7); doc.text(amt(s.totalDeductions), R - 100, y + 7, { width: 90, align: 'right' });
  doc.rect(L, y - n * 20 - 20, W, n * 20 + 42).lineWidth(0.8).strokeColor(LINE).stroke();
  doc.moveTo(L + colW, y - n * 20 - 20).lineTo(L + colW, y + 22).strokeColor(LINE).stroke();
  y += 38;

  // net pay
  doc.roundedRect(L, y, W, 54, 8).fill(OLIVE);
  doc.rect(L, y, 6, 54).fill(LIME);
  doc.font('Helvetica').fontSize(9).fillColor('#D7D8A9').text('NET PAY (take home)', L + 18, y + 9);
  doc.font('Helvetica-Bold').fontSize(20).fillColor('#FFFFFF').text(money(s.net), L + 18, y + 22);
  doc.font('Helvetica-Oblique').fontSize(9).fillColor('#EBEBD3').text(s.netInWords, L + W / 2 - 20, y + 14, { width: W / 2 + 6, align: 'right' });
  y += 70;

  // employer contribution + notes
  doc.font('Helvetica').fontSize(8.5).fillColor(GREY)
    .text(`Employer contributions (not part of take-home): PF ${money(s.employer.pf)} · ESI ${money(s.employer.esi)} · Cost to company ${money(s.employer.ctc)}`, L, y, { width: W });
  y += 16;
  if (s.draft) {
    doc.font('Helvetica-Bold').fontSize(9).fillColor('#E11D48').text(`DRAFT — ${s.flag || 'days or output not entered in the monthly muster'}. Complete the muster before issuing this slip.`, L, y, { width: W });
    y += 16;
  }
  const by = Math.max(y + 40, doc.page.height - 130);
  doc.moveTo(L, by).lineTo(L + 170, by).strokeColor('#9CA3AF').lineWidth(0.6).stroke();
  doc.moveTo(R - 170, by).lineTo(R, by).stroke();
  doc.font('Helvetica').fontSize(8.5).fillColor(GREY).text('Employee signature', L, by + 4, { width: 170, align: 'center' });
  doc.text(`For ${company}`, R - 170, by + 4, { width: 170, align: 'center' });
  doc.fontSize(7.5).text(`This is a computer-generated salary slip. Generated ${dayjs().format('DD MMM YYYY, HH:mm')}.`, L, doc.page.height - 60, { width: W, align: 'center' });
  doc.rect(0, doc.page.height - 6, doc.page.width, 6).fill(LIME);
}

/** Streams a PDF with one page per slip. */
async function slipsPdf(month, opts, res) {
  const data = await slipData(month, opts);
  if (!data.slips.length) throw badRequest('No employees with pay for this selection');
  const doc = new PDFDocument({ size: 'A4', margin: 40, info: { Title: `Salary slips ${data.monthLabel}`, Author: data.company } });
  const file = data.slips.length === 1 ? `Salary slip ${data.slips[0].employeeCode} ${month}.pdf` : `Salary slips ${month}.pdf`;
  res.setHeader('Content-Type', 'application/pdf');
  res.setHeader('Content-Disposition', `inline; filename="${file}"`);
  doc.pipe(res);
  data.slips.forEach((s, i) => { if (i) doc.addPage(); drawSlip(doc, s, data.company, data.address); });
  doc.end();
}

module.exports = { slipData, slipsPdf, rupeesInWords };
