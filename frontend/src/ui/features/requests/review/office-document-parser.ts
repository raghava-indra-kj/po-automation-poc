import type { CSSProperties } from 'react';
import { format } from 'ssf';

export type PreviewCell = { text: string; colSpan: number; rowSpan: number; style: CSSProperties };
export type PreviewSheet = { name: string; widths: number[]; rows: { height?: number; cells: PreviewCell[] }[] };

const MAX_ROWS = 5000;
const MAX_COLUMNS = 200;
const MAX_CELLS = 50_000;

function color(argb: string | undefined): string | undefined {
    return argb && /^(?:[\da-f]{2})?[\da-f]{6}$/i.test(argb) ? `#${argb.slice(-6)}` : undefined;
}

function address(value: string): [number, number] {
    const match = /^([A-Z]+)(\d+)$/.exec(value);
    if (!match) throw new Error('Invalid cell range');
    const column = [...match[1]].reduce((sum, char) => sum * 26 + char.charCodeAt(0) - 64, 0);
    return [Number(match[2]), column];
}

/** Read cached cell values and formatting; never calculate formulas or follow workbook links. */
export async function readExcelPreview(bytes: ArrayBuffer): Promise<PreviewSheet[]> {
    const { Workbook } = await import('exceljs');
    const book = new Workbook();
    await book.xlsx.load(bytes);
    if (book.worksheets.length > 30) throw new Error('Workbook exceeds preview limits');
    let totalCells = 0;
    return book.worksheets
        .filter((sheet) => sheet.state === 'visible')
        .map((sheet) => {
            if (sheet.rowCount > MAX_ROWS || sheet.columnCount > MAX_COLUMNS)
                throw new Error('Worksheet exceeds preview limits');
            totalCells += sheet.rowCount * sheet.columnCount;
            if (totalCells > MAX_CELLS) throw new Error('Workbook exceeds preview limits');
            const spans = new Map<string, [number, number]>();
            for (const range of sheet.model.merges) {
                const [start, end = start] = range.split(':');
                const [r1, c1] = address(start);
                const [r2, c2] = address(end);
                if (r2 > MAX_ROWS || c2 > MAX_COLUMNS) throw new Error('Cell range exceeds preview limits');
                spans.set(start, [r2 - r1 + 1, c2 - c1 + 1]);
            }
            const rows: PreviewSheet['rows'] = [];
            for (let r = 1; r <= sheet.rowCount; r++) {
                const row = sheet.getRow(r);
                if (row.hidden) continue;
                const cells: PreviewCell[] = [];
                for (let c = 1; c <= sheet.columnCount; c++) {
                    const cell = row.getCell(c);
                    if (cell.isMerged && cell.master.address !== cell.address) continue;
                    const [rowSpan = 1, colSpan = 1] = spans.get(cell.address) ?? [];
                    const fill = cell.fill;
                    const horizontal = cell.alignment?.horizontal;
                    const value = cell.formula ? cell.result : cell.value;
                    let text =
                        value instanceof Date
                            ? new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC' }).format(value)
                            : cell.formula && cell.result === undefined
                              ? `=${cell.formula}`
                              : cell.text;
                    if (cell.numFmt && (typeof value === 'number' || value instanceof Date)) {
                        try {
                            text = format(cell.numFmt, value, { date1904: book.properties.date1904 });
                        } catch {
                            /* Keep the readable cell value if a custom format is unsupported. */
                        }
                    }
                    cells.push({
                        text,
                        rowSpan,
                        colSpan,
                        style: {
                            fontWeight: cell.font?.bold ? 600 : 400,
                            fontStyle: cell.font?.italic ? 'italic' : undefined,
                            fontSize: cell.font?.size ? `${Math.min(36, Math.max(9, cell.font.size))}pt` : undefined,
                            color: color(cell.font?.color?.argb),
                            backgroundColor: fill?.type === 'pattern' ? color(fill.fgColor?.argb) : undefined,
                            textAlign:
                                horizontal === 'center' || horizontal === 'right' || horizontal === 'justify'
                                    ? horizontal
                                    : 'left',
                            whiteSpace: cell.alignment?.wrapText ? 'pre-wrap' : 'pre',
                            verticalAlign: cell.alignment?.vertical === 'middle' ? 'middle' : 'top',
                        },
                    });
                }
                rows.push({ height: row.height ? Math.min(250, row.height * 1.34) : undefined, cells });
            }
            return {
                name: sheet.name,
                widths: Array.from({ length: sheet.columnCount }, (_, index) =>
                    Math.min(500, Math.max(40, (sheet.getColumn(index + 1).width ?? 12) * 7 + 10)),
                ),
                rows,
            };
        });
}

/** Render into an isolated, script-free frame so document HTML and styles cannot affect the application. */
export async function readWordPreview(bytes: ArrayBuffer): Promise<string> {
    const { renderAsync } = await import('docx-preview');
    const host = document.createElement('div');
    await renderAsync(bytes, host, undefined, {
        renderAltChunks: false,
        ignoreWidth: true,
        useBase64URL: true,
        breakPages: true,
        renderHeaders: true,
        renderFooters: true,
    });
    return `<!doctype html><html><head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; font-src data: blob:; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><style>body{margin:0;background:#edf0f4} .docx-wrapper{display:block!important;padding:12px!important} .docx-wrapper>section.docx{width:100%!important;min-width:0!important;box-sizing:border-box!important;padding:32px!important;margin:0 0 12px!important;overflow:auto}</style></head><body>${host.innerHTML}</body></html>`;
}
