import { readZip } from '../archive/zip.js';
import {
  decodeXmlEntities,
  parseCsvRows,
  parseSpreadsheetMlSheets,
  parseXmlAttrs,
  type TextSpreadsheetRow,
  type TextSpreadsheetSheet,
} from './csv-and-xml-reader.js';

// خوانندهٔ مشترک فایل‌های صفحه‌گسترده (.xlsx واقعی، SpreadsheetML XML و CSV UTF-8) بی‌وابستگی خارجی.

export type SpreadsheetRow = TextSpreadsheetRow;
export type SpreadsheetSheet = TextSpreadsheetSheet;

export interface SpreadsheetWorkbook {
  readonly format: 'xlsx' | 'csv' | 'xml';
  readonly sheets: readonly SpreadsheetSheet[];
}

export class SpreadsheetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'SpreadsheetError';
  }
}

const OLE2_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const ZIP_MAGIC = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const MAX_CELLS_PER_WORKBOOK = 500_000;
const EXCEL_DATE_FMT_IDS = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 45, 46, 47]);

/** خواندن فایل اکسل (.xlsx) یا CSV به ساختار چندشیتی یکسان. */
export function readSpreadsheet(file: { readonly originalname: string; readonly buffer: Buffer }): SpreadsheetWorkbook {
  const { buffer, originalname } = file;
  if (buffer.length === 0) throw new SpreadsheetError('فایل خالی است. فایل معتبر انتخاب کنید.');
  if (buffer.length >= 8 && buffer.subarray(0, 8).equals(OLE2_MAGIC)) {
    throw new SpreadsheetError(
      'فایل با قالب قدیمی Excel 97–2003 (.xls) است. آن را در Excel باز کنید و با قالب «Excel Workbook (.xlsx)» ذخیره و دوباره بارگذاری کنید.',
    );
  }
  const isZip = buffer.length >= 4 && buffer.subarray(0, 4).equals(ZIP_MAGIC);
  if (isZip) return readXlsxWorkbook(buffer);
  if (/\.xlsx$/i.test(originalname)) {
    throw new SpreadsheetError('ساختار فایل .xlsx معتبر نیست یا آسیب دیده است. فایل را دوباره در Excel ذخیره کنید.');
  }
  const text = buffer.toString('utf8');
  if (/^\uFEFF?\s*<\?xml/i.test(text) && /<Workbook\b/i.test(text) && /<Worksheet\b/i.test(text)) {
    const sheets = parseSpreadsheetMlSheets(text);
    if (sheets.length === 0) throw new SpreadsheetError('فایل XML برگه‌ای ندارد.');
    return { format: 'xml', sheets };
  }
  if (/\.xls$/i.test(originalname)) {
    throw new SpreadsheetError(
      'فایل با قالب قدیمی Excel (.xls) است. آن را در Excel با قالب «Excel Workbook (.xlsx)» ذخیره و دوباره بارگذاری کنید.',
    );
  }
  return { format: 'csv', sheets: [{ name: 'CSV', rows: parseCsvRows(text) }] };
}

/** تبدیل برگهٔ نخست فایل به متن CSV استاندارد (برای سازگاری با پارسرهای CSV موجود). */
export function spreadsheetToCsvText(file: { readonly originalname: string; readonly buffer: Buffer }, sheetIndex = 0): string {
  const workbook = readSpreadsheet(file);
  const sheet = workbook.sheets[sheetIndex] ?? workbook.sheets[0];
  if (!sheet) return '';
  return sheet.rows
    .map((row) => row.cells.map((cell) => (/[",\r\n]/.test(cell) ? `"${cell.replace(/"/g, '""')}"` : cell)).join(','))
    .join('\n');
}

function readXlsxWorkbook(buffer: Buffer): SpreadsheetWorkbook {
  let rawFiles: Map<string, Buffer>;
  try {
    rawFiles = readZip(buffer);
  } catch {
    throw new SpreadsheetError('فایل .xlsx قابل خواندن نیست یا رمزگذاری شده است. فایل بدون رمز با قالب .xlsx ذخیره کنید.');
  }
  const files = new Map<string, Buffer>();
  for (const [key, value] of rawFiles) files.set(normalizeZipPath(key), value);
  if (!files.has('xl/workbook.xml') && ![...files.keys()].some((key) => key.startsWith('xl/worksheets/'))) {
    throw new SpreadsheetError('این فایل یک سند معتبر Excel (.xlsx) نیست.');
  }

  const sharedStrings = readSharedStrings(files.get('xl/sharedstrings.xml'));
  const dateStyleIndexes = readDateStyleIndexes(files.get('xl/styles.xml'));
  const workbookXml = files.get('xl/workbook.xml')?.toString('utf8') ?? '';
  const is1904 = /<workbookPr\b[^>]*\bdate1904="(?:1|true)"/i.test(workbookXml);
  const relsXml = files.get('xl/_rels/workbook.xml.rels')?.toString('utf8') ?? '';
  const sheetRefs = resolveSheets(workbookXml, relsXml, files);
  if (sheetRefs.length === 0) throw new SpreadsheetError('هیچ برگه‌ای (Sheet) در فایل Excel پیدا نشد.');

  let totalCells = 0;
  const countCell = () => {
    totalCells += 1;
    if (totalCells > MAX_CELLS_PER_WORKBOOK) {
      throw new SpreadsheetError('تعداد سلول‌های فایل Excel بسیار زیاد است. فایل را به بخش‌های کوچک‌تر تقسیم کنید.');
    }
  };
  const sheets: SpreadsheetSheet[] = [];
  for (const ref of sheetRefs) {
    const content = files.get(ref.path);
    if (!content) continue;
    sheets.push({ name: ref.name, rows: parseWorksheetXml(content.toString('utf8'), sharedStrings, dateStyleIndexes, is1904, countCell) });
  }
  if (sheets.length === 0) throw new SpreadsheetError('هیچ برگهٔ قابل خواندنی در فایل Excel پیدا نشد.');
  return { format: 'xlsx', sheets };
}

function normalizeZipPath(path: string): string {
  return path.replace(/\\/g, '/').replace(/^\/+/, '').toLowerCase();
}

function resolveSheets(workbookXml: string, relsXml: string, files: ReadonlyMap<string, Buffer>): { name: string; path: string }[] {
  const relTarget = new Map<string, string>();
  for (const match of relsXml.matchAll(/<Relationship\b([^>]*?)\/?>/gi)) {
    const attrs = parseXmlAttrs(match[1] ?? '');
    if (attrs['id'] && attrs['target']) relTarget.set(attrs['id'], attrs['target']);
  }

  const resolved: { name: string; path: string }[] = [];
  for (const match of workbookXml.matchAll(/<sheet\b([^>]*?)\/?>/gi)) {
    const attrs = parseXmlAttrs(match[1] ?? '');
    const name = decodeXmlEntities(attrs['name'] ?? '').trim() || `Sheet${resolved.length + 1}`;
    const target = relTarget.get(attrs['r:id'] ?? attrs['id'] ?? '');
    if (!target) continue;
    const cleaned = target.replace(/\\/g, '/');
    const path = normalizeZipPath(cleaned.startsWith('/') ? cleaned.slice(1) : cleaned.startsWith('xl/') ? cleaned : `xl/${cleaned.replace(/^\.\//, '')}`);
    if (files.has(path)) resolved.push({ name, path });
  }
  if (resolved.length > 0) return resolved;

  return [...files.keys()]
    .filter((key) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(key))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
    .map((path, index) => ({ name: `Sheet${index + 1}`, path }));
}

function readSharedStrings(buffer: Buffer | undefined): string[] {
  if (!buffer) return [];
  const xml = buffer.toString('utf8');
  const out: string[] = [];
  for (const match of xml.matchAll(/<si\b[^>]*>([\s\S]*?)<\/si>/gi)) out.push(extractTextRuns(match[1] ?? ''));
  return out;
}

function readDateStyleIndexes(buffer: Buffer | undefined): ReadonlySet<number> {
  if (!buffer) return new Set();
  const xml = buffer.toString('utf8');
  const customDateIds = new Set<number>();
  for (const match of xml.matchAll(/<numFmt\b([^>]*?)\/?>/gi)) {
    const attrs = parseXmlAttrs(match[1] ?? '');
    const id = Number(attrs['numfmtid']);
    const code = decodeXmlEntities(attrs['formatcode'] ?? '')
      .replace(/"[^"]*"/g, '')
      .replace(/\[[^\]]*\]/g, '');
    if (Number.isFinite(id) && /[ymd]/i.test(code) && !/[#0]\.[#0]/.test(code)) customDateIds.add(id);
  }
  const cellXfsMatch = /<cellXfs\b[^>]*>([\s\S]*?)<\/cellXfs>/i.exec(xml);
  if (!cellXfsMatch) return new Set();
  const dateStyles = new Set<number>();
  let idx = 0;
  for (const match of (cellXfsMatch[1] ?? '').matchAll(/<xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/xf>)/gi)) {
    const fmtId = Number(parseXmlAttrs(match[1] ?? '')['numfmtid']);
    if (Number.isFinite(fmtId) && (EXCEL_DATE_FMT_IDS.has(fmtId) || customDateIds.has(fmtId))) dateStyles.add(idx);
    idx += 1;
  }
  return dateStyles;
}

function parseWorksheetXml(
  xml: string,
  sharedStrings: readonly string[],
  dateStyles: ReadonlySet<number>,
  is1904: boolean,
  onCell: () => void,
): SpreadsheetRow[] {
  const rows: SpreadsheetRow[] = [];
  let seqRow = 0;
  for (const rowMatch of xml.matchAll(/<row\b([^>]*)>([\s\S]*?)<\/row>/gi)) {
    const parsedRowNum = Number(parseXmlAttrs(rowMatch[1] ?? '')['r']);
    seqRow = Number.isInteger(parsedRowNum) && parsedRowNum > 0 ? parsedRowNum : seqRow + 1;
    const cells = parseRowCells(rowMatch[2] ?? '', sharedStrings, dateStyles, is1904, onCell);
    if (cells.some((cell) => cell.trim() !== '')) rows.push({ rowNumber: seqRow, cells });
  }
  return rows;
}

function parseRowCells(
  body: string,
  sharedStrings: readonly string[],
  dateStyles: ReadonlySet<number>,
  is1904: boolean,
  onCell: () => void,
): string[] {
  const cells: string[] = [];
  let seqCol = 0;
  for (const cellMatch of body.matchAll(/<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/gi)) {
    onCell();
    const attrs = parseXmlAttrs(cellMatch[1] ?? '');
    const col = attrs['r'] ? colRefToIndex(attrs['r']) : seqCol;
    seqCol = col + 1;
    const value = extractCellValue(attrs, cellMatch[2] ?? '', sharedStrings, dateStyles, is1904);
    while (cells.length <= col) cells.push('');
    cells[col] = value;
  }
  while (cells.length > 0 && cells[cells.length - 1] === '') cells.pop();
  return cells;
}

function extractCellValue(
  attrs: Record<string, string>,
  inner: string,
  sharedStrings: readonly string[],
  dateStyles: ReadonlySet<number>,
  is1904: boolean,
): string {
  const type = attrs['t'] ?? '';
  if (type === 'inlineStr') {
    const isMatch = /<is\b[^>]*>([\s\S]*?)<\/is>/i.exec(inner);
    return isMatch ? extractTextRuns(isMatch[1] ?? '') : '';
  }
  const vMatch = /<v\b[^>]*>([\s\S]*?)<\/v>/i.exec(inner);
  if (!vMatch) return '';
  const raw = decodeXmlEntities(vMatch[1] ?? '').trim();
  if (!raw) return '';
  if (type === 's') {
    const idx = Number(raw);
    return Number.isInteger(idx) && idx >= 0 && idx < sharedStrings.length ? (sharedStrings[idx] ?? '') : '';
  }
  if (type === 'str' || type === 'e') return raw;
  if (type === 'b') return raw === '1' ? 'true' : 'false';
  const styleIdx = attrs['s'] !== undefined ? Number(attrs['s']) : -1;
  const num = Number(raw);
  if (Number.isFinite(num) && dateStyles.has(styleIdx) && num >= 1 && num <= 2958465) return excelSerialToIsoDate(num, is1904);
  return normalizeExcelNumber(raw);
}

function normalizeExcelNumber(raw: string): string {
  if (!/^[+-]?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/.test(raw)) return raw;
  if (/[eE]/.test(raw)) {
    const expanded = expandScientific(raw);
    if (expanded !== null) return expanded;
  }
  return raw.includes('.') ? trimFloatNoise(raw) : raw;
}

function trimFloatNoise(raw: string): string {
  const num = Number(raw);
  if (!Number.isFinite(num)) return raw;
  const rounded = Number(num.toPrecision(15));
  const diff = Math.abs(num - rounded);
  if (diff > Number.EPSILON * Math.max(1, Math.abs(num)) * 8) return raw;
  const text = String(rounded);
  return /[eE]/.test(text) ? raw : text;
}

function expandScientific(raw: string): string | null {
  const match = /^([+-]?)(\d+)(?:\.(\d+))?[eE]([+-]?\d+)$/.exec(raw);
  if (!match) return null;
  const sign = match[1] === '-' ? '-' : '';
  const intPart = match[2] ?? '';
  const fracPart = match[3] ?? '';
  const exp = Number(match[4]);
  if (!Number.isInteger(exp) || Math.abs(exp) > 30) return null;
  const digits = (intPart + fracPart).replace(/^0+(?=\d)/, '');
  const point = intPart.length + exp;
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`.replace(/\.?0+$/, '') || '0';
  if (point >= digits.length) return `${sign}${digits}${'0'.repeat(point - digits.length)}`;
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`.replace(/\.?0+$/, '');
}

function excelSerialToIsoDate(serial: number, is1904: boolean): string {
  const baseMs = is1904 ? Date.UTC(1904, 0, 1) : Date.UTC(1899, 11, 30);
  const date = new Date(baseMs + Math.floor(serial) * 86_400_000);
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function colRefToIndex(ref: string): number {
  const letters = /^[A-Za-z]+/.exec(ref)?.[0]?.toUpperCase() ?? '';
  let index = 0;
  for (let i = 0; i < letters.length; i += 1) index = index * 26 + (letters.charCodeAt(i) - 64);
  return Math.max(0, index - 1);
}

function extractTextRuns(xml: string): string {
  const parts: string[] = [];
  for (const match of xml.matchAll(/<t\b[^>]*>([\s\S]*?)<\/t>/gi)) parts.push(decodeXmlEntities(match[1] ?? ''));
  return parts.join('');
}
