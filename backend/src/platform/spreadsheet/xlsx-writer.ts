import { memorySink, ZipWriter } from '../archive/zip.js';

// سازندهٔ استاندارد فایل Excel واقعی (.xlsx / OOXML) بی‌وابستگی خارجی روی ZipWriter.
// برای قالب‌های دانلودی (CBS، اتصالات WBS–CBS و ...) با پشتیبانی کامل RTL فارسی، سرستون ثابت و چند برگه.

export interface XlsxColumnSpec {
  readonly header: string;
  readonly width?: number;
}

export interface XlsxSheetSpec {
  readonly name: string;
  readonly columns: readonly XlsxColumnSpec[];
  readonly rows: readonly (readonly (string | number | null | undefined)[])[];
  /** راست‌به‌چپ (پیش‌فرض true برای برگه‌های فارسی). */
  readonly rtl?: boolean;
}

export async function buildXlsx(sheets: readonly XlsxSheetSpec[], now = new Date()): Promise<Buffer> {
  if (sheets.length === 0) throw new Error('حداقل یک برگه برای ساخت فایل اکسل لازم است.');
  const normalized = sheets.map((sheet, index) => ({
    ...sheet,
    safeName: sanitizeSheetName(sheet.name, index),
  }));

  const sink = memorySink();
  const zip = new ZipWriter(sink, now);

  await zip.add('[Content_Types].xml', Buffer.from(contentTypesXml(normalized.length), 'utf8'));
  await zip.add('_rels/.rels', Buffer.from(ROOT_RELS_XML, 'utf8'));
  await zip.add('xl/workbook.xml', Buffer.from(workbookXml(normalized), 'utf8'));
  await zip.add('xl/_rels/workbook.xml.rels', Buffer.from(workbookRelsXml(normalized.length), 'utf8'));
  await zip.add('xl/styles.xml', Buffer.from(STYLES_XML, 'utf8'));

  for (let i = 0; i < normalized.length; i += 1) {
    const sheet = normalized[i] as (typeof normalized)[number];
    await zip.add(`xl/worksheets/sheet${i + 1}.xml`, Buffer.from(worksheetXml(sheet), 'utf8'));
  }

  await zip.finish();
  return sink.buffer();
}

function sanitizeSheetName(name: string, index: number): string {
  const cleaned = name
    .replace(/[:\\/?*[\]]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 31);
  return cleaned || `Sheet${index + 1}`;
}

function escapeXml(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
}

function colIndexToLetters(index: number): string {
  let n = index + 1;
  let out = '';
  while (n > 0) {
    const rem = (n - 1) % 26;
    out = String.fromCharCode(65 + rem) + out;
    n = Math.floor((n - 1) / 26);
  }
  return out;
}

function contentTypesXml(sheetCount: number): string {
  const overrides = Array.from(
    { length: sheetCount },
    (_, i) => `  <Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`,
  ).join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '  <Default Extension="xml" ContentType="application/xml"/>',
    '  <Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '  <Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    overrides,
    '</Types>',
  ].join('\n');
}

const ROOT_RELS_XML = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
  '  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>',
  '</Relationships>',
].join('\n');

function workbookXml(sheets: readonly { safeName: string }[]): string {
  const tags = sheets
    .map((sheet, index) => `    <sheet name="${escapeXml(sheet.safeName)}" sheetId="${index + 1}" r:id="rId${index + 1}"/>`)
    .join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    '  <sheets>',
    tags,
    '  </sheets>',
    '</workbook>',
  ].join('\n');
}

function workbookRelsXml(sheetCount: number): string {
  const sheetRels = Array.from(
    { length: sheetCount },
    (_, i) =>
      `  <Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`,
  ).join('\n');
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    sheetRels,
    `  <Relationship Id="rId${sheetCount + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>`,
    '</Relationships>',
  ].join('\n');
}

const STYLES_XML = [
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
  '  <fonts count="2">',
  '    <font><sz val="11"/><name val="Tahoma"/></font>',
  '    <font><b/><sz val="11"/><color rgb="FF0F172A"/><name val="Tahoma"/></font>',
  '  </fonts>',
  '  <fills count="3">',
  '    <fill><patternFill patternType="none"/></fill>',
  '    <fill><patternFill patternType="gray125"/></fill>',
  '    <fill><patternFill patternType="solid"><fgColor rgb="FFE2E8F0"/><bgColor indexed="64"/></patternFill></fill>',
  '  </fills>',
  '  <borders count="2">',
  '    <border><left/><right/><top/><bottom/><diagonal/></border>',
  '    <border>',
  '      <left style="thin"><color rgb="FFCBD5E1"/></left>',
  '      <right style="thin"><color rgb="FFCBD5E1"/></right>',
  '      <top style="thin"><color rgb="FFCBD5E1"/></top>',
  '      <bottom style="thin"><color rgb="FF94A3B8"/></bottom>',
  '      <diagonal/>',
  '    </border>',
  '  </borders>',
  '  <cellStyleXfs count="1"><xf numFmtId="0" fontId="0" fillId="0" borderId="0"/></cellStyleXfs>',
  '  <cellXfs count="2">',
  '    <xf numFmtId="0" fontId="0" fillId="0" borderId="0" xfId="0"/>',
  '    <xf numFmtId="0" fontId="1" fillId="2" borderId="1" xfId="0" applyFont="1" applyFill="1" applyBorder="1" applyAlignment="1"><alignment vertical="center" wrapText="1"/></xf>',
  '  </cellXfs>',
  '</styleSheet>',
].join('\n');

function worksheetXml(sheet: XlsxSheetSpec): string {
  const rtl = sheet.rtl !== false ? '1' : '0';
  const cols = sheet.columns
    .map((col, idx) => `    <col min="${idx + 1}" max="${idx + 1}" width="${col.width ?? 18}" customWidth="1"/>`)
    .join('\n');
  const headerCells = sheet.columns
    .map((col, idx) => `<c r="${colIndexToLetters(idx)}1" t="inlineStr" s="1"><is><t xml:space="preserve">${escapeXml(col.header)}</t></is></c>`)
    .join('');
  const bodyRows = sheet.rows.map((cells, rowIdx) => {
    const r = rowIdx + 2;
    const cellXml = cells
      .map((val, colIdx) => {
        if (val === null || val === undefined || val === '') return '';
        const ref = `${colIndexToLetters(colIdx)}${r}`;
        if (typeof val === 'number' && Number.isFinite(val)) {
          return `<c r="${ref}"><v>${val}</v></c>`;
        }
        return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${escapeXml(String(val))}</t></is></c>`;
      })
      .filter(Boolean)
      .join('');
    return `    <row r="${r}">${cellXml}</row>`;
  });
  return [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">',
    `  <sheetViews><sheetView workbookViewId="0" rightToLeft="${rtl}"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews>`,
    '  <cols>',
    cols,
    '  </cols>',
    '  <sheetData>',
    `    <row r="1" ht="24" customHeight="1">${headerCells}</row>`,
    ...bodyRows,
    '  </sheetData>',
    '</worksheet>',
  ].join('\n');
}
