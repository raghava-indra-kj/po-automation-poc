import { describe, expect, it } from 'vitest';
import { readExcelPreview } from './office-document-parser';

describe('read-only Excel preview', () => {
    it('keeps sheets, merged cells, styles and cached values without following links or calculating formulas', async () => {
        const { Workbook } = await import('exceljs');
        const workbook = new Workbook();
        const order = workbook.addWorksheet('Purchase order');
        order.mergeCells('A1:C1');
        order.getCell('A1').value = 'Purchase order';
        order.getCell('A1').font = { bold: true };
        order.getCell('A2').value = { text: '<img src=x>', hyperlink: 'https://example.com' };
        order.getCell('B2').value = { formula: '10*2', result: 20 };
        order.getCell('B2').numFmt = '#,##0.00';
        order.getCell('C2').value = 0.18;
        order.getCell('C2').numFmt = '0%';
        workbook.addWorksheet('Delivery').getCell('A1').value = 'Deliver Monday';
        const bytes = await workbook.xlsx.writeBuffer();
        const sheets = await readExcelPreview(bytes as ArrayBuffer);
        expect(sheets.map((sheet) => sheet.name)).toEqual(['Purchase order', 'Delivery']);
        expect(sheets[0].rows[0].cells[0]).toMatchObject({
            text: 'Purchase order',
            colSpan: 3,
            style: { fontWeight: 600 },
        });
        expect(sheets[0].rows[0].cells).toHaveLength(1);
        expect(sheets[0].rows[1].cells[0].text).toBe('<img src=x>');
        expect(sheets[0].rows[1].cells[1].text).toBe('20.00');
        expect(sheets[0].rows[1].cells[2].text).toBe('18%');
    });
});
