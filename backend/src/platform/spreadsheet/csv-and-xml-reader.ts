// پارسرهای کمکی CSV (با تشخیص جداکنندهٔ , / ; / Tab) و SpreadsheetML XML برای platform/spreadsheet.

export interface TextSpreadsheetRow {
  readonly rowNumber: number;
  readonly cells: readonly string[];
}

export interface TextSpreadsheetSheet {
  readonly name: string;
  readonly rows: readonly TextSpreadsheetRow[];
}

export function parseXmlAttrs(raw: string): Record<string, string> {
  const attrs: Record<string, string> = {};
  for (const match of raw.matchAll(/([A-Za-z_][\w:.-]*)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) {
    const key = (match[1] ?? '').toLowerCase();
    attrs[key] = match[2] ?? match[3] ?? '';
  }
  return attrs;
}

export function decodeXmlEntities(value: string): string {
  return value.replace(/&(#x[0-9a-f]+|#\d+|amp|lt|gt|quot|apos);/gi, (full, entity: string) => {
    const lower = entity.toLowerCase();
    if (lower === 'amp') return '&';
    if (lower === 'lt') return '<';
    if (lower === 'gt') return '>';
    if (lower === 'quot') return '"';
    if (lower === 'apos') return "'";
    if (lower.startsWith('#x')) {
      const code = Number.parseInt(lower.slice(2), 16);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    if (lower.startsWith('#')) {
      const code = Number.parseInt(lower.slice(1), 10);
      return Number.isFinite(code) ? String.fromCodePoint(code) : full;
    }
    return full;
  });
}

export function parseSpreadsheetMlSheets(xml: string): TextSpreadsheetSheet[] {
  const sheets: TextSpreadsheetSheet[] = [];
  for (const wsMatch of xml.matchAll(/<Worksheet\b([^>]*)>([\s\S]*?)<\/Worksheet>/gi)) {
    const attrs = parseXmlAttrs(wsMatch[1] ?? '');
    const name = decodeXmlEntities(attrs['ss:name'] ?? attrs['name'] ?? '').trim() || `Sheet${sheets.length + 1}`;
    const rows = parseMlWorksheetRows(wsMatch[2] ?? '');
    sheets.push({ name, rows });
  }
  return sheets;
}

function parseMlWorksheetRows(body: string): TextSpreadsheetRow[] {
  const rows: TextSpreadsheetRow[] = [];
  let rowNumber = 0;
  for (const rowMatch of body.matchAll(/<Row\b([^>]*)>([\s\S]*?)<\/Row>/gi)) {
    const rowAttrs = parseXmlAttrs(rowMatch[1] ?? '');
    const explicitRow = Number(rowAttrs['ss:index']);
    rowNumber = Number.isInteger(explicitRow) && explicitRow > 0 ? explicitRow : rowNumber + 1;
    const cells = parseMlCells(rowMatch[2] ?? '');
    if (cells.some((cell) => cell.trim() !== '')) rows.push({ rowNumber, cells });
  }
  return rows;
}

function parseMlCells(rowBody: string): string[] {
  const cells: string[] = [];
  let col = 0;
  for (const cellMatch of rowBody.matchAll(/<Cell\b([^>]*?)(?:\/>|>([\s\S]*?)<\/Cell>)/gi)) {
    const cellAttrs = parseXmlAttrs(cellMatch[1] ?? '');
    const explicitCol = Number(cellAttrs['ss:index']);
    if (Number.isInteger(explicitCol) && explicitCol > 0) col = explicitCol - 1;
    const dataMatch = /<Data\b[^>]*>([\s\S]*?)<\/Data>/i.exec(cellMatch[2] ?? '');
    const value = dataMatch ? decodeXmlEntities(dataMatch[1] ?? '') : '';
    while (cells.length <= col) cells.push('');
    cells[col] = value;
    col += 1;
  }
  return cells;
}

function detectCsvDelimiter(text: string): string {
  const firstLine = text.replace(/^\uFEFF/, '').split(/\r?\n/).find((line) => line.trim() !== '') ?? '';
  let commas = 0;
  let semis = 0;
  let tabs = 0;
  let quoted = false;
  for (const ch of firstLine) {
    if (ch === '"') {
      quoted = !quoted;
      continue;
    }
    if (quoted) continue;
    if (ch === ',') commas += 1;
    else if (ch === ';') semis += 1;
    else if (ch === '\t') tabs += 1;
  }
  if (semis > commas && semis >= tabs) return ';';
  if (tabs > commas && tabs > semis) return '\t';
  return ',';
}

export function parseCsvRows(input: string): TextSpreadsheetRow[] {
  const clean = input.replace(/^\uFEFF/, '');
  const delimiter = detectCsvDelimiter(clean);
  const rows: TextSpreadsheetRow[] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  let rowNumber = 1;
  let lineAtRowStart = 1;

  for (let i = 0; i < clean.length; i += 1) {
    const ch = clean[i] as string;
    if (quoted) {
      if (ch === '"' && clean[i + 1] === '"') {
        cell += '"';
        i += 1;
        continue;
      }
      if (ch === '"') {
        quoted = false;
        continue;
      }
      rowNumber += ch === '\n' ? 1 : 0;
      cell += ch;
      continue;
    }
    if (ch === '"') {
      quoted = true;
      continue;
    }
    if (ch === delimiter) {
      row.push(cell);
      cell = '';
      continue;
    }
    if (ch === '\r') continue;
    if (ch === '\n') {
      row.push(cell);
      if (row.some((value) => value.trim() !== '')) rows.push({ rowNumber: lineAtRowStart, cells: row });
      row = [];
      cell = '';
      rowNumber += 1;
      lineAtRowStart = rowNumber;
      continue;
    }
    cell += ch;
  }
  if (cell.length > 0 || row.length > 0) {
    row.push(cell);
    if (row.some((value) => value.trim() !== '')) rows.push({ rowNumber: lineAtRowStart, cells: row });
  }
  return rows;
}
