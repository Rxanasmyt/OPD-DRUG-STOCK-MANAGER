import { sheetOf, type FileKind } from './data';

/** The practice file as a real spreadsheet, made in the browser. */
export async function practiceFile(kind: FileKind, now = Date.now()): Promise<File> {
  const XLSX = await import('xlsx'), { name, rows } = sheetOf(kind, now);
  const book = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(book, XLSX.utils.aoa_to_sheet(rows), 'Sheet1');
  return new File([XLSX.write(book, { type: 'array', bookType: 'xlsx' }) as ArrayBuffer], name, { type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', lastModified: now });
}
export function saveFile(f: File): void {
  const url = URL.createObjectURL(f), a = document.createElement('a');
  a.href = url; a.download = f.name; a.click();
  window.setTimeout(() => URL.revokeObjectURL(url), 30000);
}
