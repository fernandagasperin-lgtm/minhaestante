/**
 * Importação de biblioteca via CSV no formato do Goodreads.
 * Colunas esperadas (case-insensitive, ordem não importa):
 *   Title, Author, ISBN, ISBN13, My Rating, Average Rating,
 *   Publisher, Binding, Number of Pages, Year Published,
 *   Original Publication Year, Date Read, Date Added,
 *   Bookshelves, Exclusive Shelf, My Review, Spoiler, Private Notes,
 *   Read Count, Recommended For, Recommended By, Owned Copies,
 *   Original Purchase Date, Original Purchase Location, Condition,
 *   Condition Description, BCID
 *
 * Campos que usamos: Title, Author, ISBN13 (ou ISBN), Exclusive Shelf,
 *   Number of Pages, Publisher, Year Published, Date Read, Date Added
 */

export interface CsvRow {
  title: string;
  author: string;
  isbn: string | null;
  status: 'reading' | 'want_to_read' | 'read';
  pageCount: number | null;
  publisher: string | null;
  publishedYear: string | null;
  finishedAt: string | null;
  addedAt: string | null;
}

function parseShelf(shelf: string): CsvRow['status'] {
  const s = shelf.toLowerCase().trim();
  if (s === 'read') return 'read';
  if (s === 'currently-reading') return 'reading';
  return 'want_to_read';
}

function cleanIsbn(raw: string): string | null {
  const cleaned = raw.replace(/[^0-9X]/gi, '');
  return cleaned.length >= 10 ? cleaned : null;
}

function parseDate(raw: string): string | null {
  if (!raw || raw.trim() === '') return null;
  try {
    const d = new Date(raw.trim());
    if (isNaN(d.getTime())) return null;
    return d.toISOString();
  } catch {
    return null;
  }
}

export function parseCsv(text: string): CsvRow[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim());
  if (lines.length < 2) return [];

  // Parse header row, handle quoted fields
  const headers = splitCsvLine(lines[0]).map((h) => h.toLowerCase().trim().replace(/"/g, ''));

  function col(row: string[], name: string): string {
    const idx = headers.indexOf(name);
    if (idx === -1) return '';
    return (row[idx] ?? '').replace(/^"|"$/g, '').trim();
  }

  const rows: CsvRow[] = [];
  for (let i = 1; i < lines.length; i++) {
    const fields = splitCsvLine(lines[i]);
    if (fields.length < 2) continue;

    const isbn13 = cleanIsbn(col(fields, 'isbn13'));
    const isbn10 = cleanIsbn(col(fields, 'isbn'));
    const isbn = isbn13 ?? isbn10;

    const pageCountRaw = parseInt(col(fields, 'number of pages'), 10);
    const title = col(fields, 'title');
    if (!title) continue;

    rows.push({
      title,
      author: col(fields, 'author'),
      isbn,
      status: parseShelf(col(fields, 'exclusive shelf')),
      pageCount: isNaN(pageCountRaw) ? null : pageCountRaw,
      publisher: col(fields, 'publisher') || null,
      publishedYear: col(fields, 'year published') || col(fields, 'original publication year') || null,
      finishedAt: parseDate(col(fields, 'date read')),
      addedAt: parseDate(col(fields, 'date added')),
    });
  }

  return rows;
}

// Splits a CSV line handling quoted fields with commas inside
function splitCsvLine(line: string): string[] {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { current += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === ',' && !inQuotes) {
      result.push(current);
      current = '';
    } else {
      current += ch;
    }
  }
  result.push(current);
  return result;
}
