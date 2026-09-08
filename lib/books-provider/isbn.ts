/**
 * Normaliza para ISBN-13 sempre que possível, para que o mesmo livro achado via
 * Google Books (que costuma retornar ISBN-13) e via Open Library (que às vezes só
 * tem o ISBN-10 antigo) caia na mesma chave de deduplicação em `editions.isbn`.
 */
export function normalizeIsbn(raw: string | null | undefined): string | null {
  if (!raw) return null;
  const clean = raw.replace(/[^0-9Xx]/g, '').toUpperCase();

  if (clean.length === 13) return clean;
  if (clean.length === 10) return isbn10to13(clean);
  return clean.length > 0 ? clean : null;
}

function isbn10to13(isbn10: string): string {
  const core = '978' + isbn10.slice(0, 9);
  let sum = 0;
  for (let i = 0; i < 12; i++) {
    sum += Number(core[i]) * (i % 2 === 0 ? 1 : 3);
  }
  const checkDigit = (10 - (sum % 10)) % 10;
  return core + checkDigit;
}
