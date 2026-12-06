import { describe, expect, it } from 'vitest';
import { memorySink, ZipWriter } from '../archive/zip.js';
import { buildXlsx, readSpreadsheet, SpreadsheetError, spreadsheetToCsvText } from './index.js';

describe('platform/spreadsheet', () => {
  it('writes and reads a multi-sheet RTL .xlsx workbook accurately', async () => {
    const buffer = await buildXlsx([
      {
        name: 'اقلام CBS',
        columns: [
          { header: 'کد', width: 14 },
          { header: 'عنوان', width: 28 },
          { header: 'مقدار', width: 12 },
          { header: 'نرخ واحد', width: 18 },
        ],
        rows: [
          ['C.1', 'مصالح ساختمانی', null, null],
          ['C.1.1', 'بتن آماده & افزودنی', 120.5, 45000000],
        ],
      },
      {
        name: 'اتصالات WBS-CBS',
        columns: [{ header: 'کد WBS' }, { header: 'کد CBS' }, { header: 'مقدار' }],
        rows: [['1.1', 'C.1.1', 60.25]],
      },
    ]);

    const wb = readSpreadsheet({ originalname: 'test.xlsx', buffer });
    expect(wb.format).toBe('xlsx');
    expect(wb.sheets).toHaveLength(2);
    expect(wb.sheets[0]?.name).toBe('اقلام CBS');
    expect(wb.sheets[0]?.rows[0]?.cells).toEqual(['کد', 'عنوان', 'مقدار', 'نرخ واحد']);
    expect(wb.sheets[0]?.rows[1]).toEqual({ rowNumber: 2, cells: ['C.1', 'مصالح ساختمانی'] });
    expect(wb.sheets[0]?.rows[2]).toEqual({ rowNumber: 3, cells: ['C.1.1', 'بتن آماده & افزودنی', '120.5', '45000000'] });
    expect(wb.sheets[1]?.name).toBe('اتصالات WBS-CBS');
    expect(wb.sheets[1]?.rows[1]?.cells).toEqual(['1.1', 'C.1.1', '60.25']);

    const csv = spreadsheetToCsvText({ originalname: 'test.xlsx', buffer });
    expect(csv).toContain('C.1.1,بتن آماده & افزودنی,120.5,45000000');
  });

  it('parses sharedStrings (including rich text), sparse cells, scientific numbers, and Excel serial dates', async () => {
    const sink = memorySink();
    const zip = new ZipWriter(sink, new Date('2026-01-01T00:00:00Z'));
    await zip.add(
      'xl/workbook.xml',
      Buffer.from(
        '<workbook xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="داده" sheetId="1" r:id="rId1"/></sheets></workbook>',
      ),
    );
    await zip.add(
      'xl/_rels/workbook.xml.rels',
      Buffer.from(
        '<Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>',
      ),
    );
    await zip.add(
      'xl/sharedStrings.xml',
      Buffer.from('<sst><si><t>بتن</t></si><si><r><t>آرماتور </t></r><r><t>A3</t></r></si></sst>'),
    );
    await zip.add(
      'xl/styles.xml',
      Buffer.from('<styleSheet><cellXfs count="2"><xf numFmtId="0"/><xf numFmtId="14"/></cellXfs></styleSheet>'),
    );
    await zip.add(
      'xl/worksheets/sheet1.xml',
      Buffer.from(
        '<worksheet><sheetData>' +
          '<row r="2"><c r="A2" t="s"><v>0</v></c><c r="C2"><v>1.25E+10</v></c><c r="D2" s="1"><v>46023</v></c></row>' +
          '<row r="4"><c r="A4" t="s"><v>1</v></c><c r="B4"><v>12.300000000000001</v></c></row>' +
          '</sheetData></worksheet>',
      ),
    );
    await zip.finish();

    const wb = readSpreadsheet({ originalname: 'rich.xlsx', buffer: sink.buffer() });
    expect(wb.sheets[0]?.rows).toEqual([
      { rowNumber: 2, cells: ['بتن', '', '12500000000', '2026-01-01'] },
      { rowNumber: 4, cells: ['آرماتور A3', '12.3'] },
    ]);
  });

  it('supports CSV with UTF-8 BOM and semicolon delimiter', () => {
    const buffer = Buffer.from('\uFEFFکد;عنوان;نرخ\nC.1;بتن;1000\n', 'utf8');
    const wb = readSpreadsheet({ originalname: 'semi.csv', buffer });
    expect(wb.format).toBe('csv');
    expect(wb.sheets[0]?.rows[0]?.cells).toEqual(['کد', 'عنوان', 'نرخ']);
    expect(wb.sheets[0]?.rows[1]?.cells).toEqual(['C.1', 'بتن', '1000']);
  });

  it('rejects legacy OLE2 .xls files with a clear Persian guidance message', () => {
    const ole2 = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1, 0x00, 0x00]);
    expect(() => readSpreadsheet({ originalname: 'old.xls', buffer: ole2 })).toThrow(SpreadsheetError);
    expect(() => readSpreadsheet({ originalname: 'old.xls', buffer: ole2 })).toThrow(/\.xlsx/);
  });
});
