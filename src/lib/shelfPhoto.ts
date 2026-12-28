// Foto da estante → livros sugeridos. A foto é lida no próprio aparelho; só o texto das
// lombadas sai daqui, como busca. O resultado é sempre sugestão, a confirmar pela pessoa.
import type { BookInput } from './api';
import { fromLibrary, fromGoogleBooks, displayTitle } from './books';
import { identify, neighbours, searchable, spines, spineText, type Judged, type Line, type Pixels } from './spines';
import type { ToPage } from './shelf.worker';

const MAX_SIDE = 3200;   // além disso só gasta memória do celular
const MAX_SPINES = 120;
const AT_ONCE = 4;

export type Step = { label: string; done?: number; total?: number };
export type ShelfResult = { books: Judged<BookInput>[]; read: string[] };
/** As fontes de livros não responderam: diferente de "não havia livro reconhecível". */
export class SourcesDown extends Error {}

async function pixels(file: File): Promise<Pixels> {
  const img = new Image();
  img.src = URL.createObjectURL(file);
  try {
    await img.decode();
    const k = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(img.naturalWidth * k); canvas.height = Math.round(img.naturalHeight * k);
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const { data, width, height } = ctx.getImageData(0, 0, canvas.width, canvas.height);
    return { data, width, height };
  } finally {
    URL.revokeObjectURL(img.src);
  }
}

function readLines(img: Pixels, say: (s: Step) => void, signal: AbortSignal): Promise<Line[]> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL('./shelf.worker.ts', import.meta.url), { type: 'module' });
    const end = (fn: () => void) => { worker.terminate(); signal.removeEventListener('abort', stop); fn(); };
    const stop = () => end(() => reject(signal.reason));
    signal.addEventListener('abort', stop);
    worker.onerror = (e) => end(() => reject(new Error(e.message)));
    worker.onmessage = ({ data }: MessageEvent<ToPage>) => {
      if (data.type === 'reading') say({ label: 'Lendo as lombadas', done: data.done, total: data.total });
      else if (data.type === 'done') end(() => resolve(data.lines));
      else end(() => reject(new Error(data.message)));
    };
    worker.postMessage(img, [img.data.buffer as ArrayBuffer]);
  });
}

export async function recognizeShelf(file: File, say: (s: Step) => void, signal: AbortSignal): Promise<ShelfResult> {
  say({ label: 'Preparando o leitor (na primeira vez, baixa cerca de 15 MB)' });
  const img = await pixels(file);
  signal.throwIfAborted();
  const all = spines(await readLines(img, say, signal));
  const queue = all.filter((s) => searchable(spineText(s))).slice(0, MAX_SPINES);

  let asked = 0, failed = 0, done = 0, next = 0;
  const safe = (search: (q: string) => Promise<BookInput[]>) => async (q: string) => {
    asked++;
    try { return await search(q); } catch { failed++; return []; }
  };
  const sources = { library: safe(fromLibrary), google: safe(fromGoogleBooks) };
  const hits: Judged<BookInput>[] = [];
  say({ label: 'Procurando os livros', done: 0, total: queue.length });
  await Promise.all(Array.from({ length: AT_ONCE }, async () => {
    while (next < queue.length) {
      signal.throwIfAborted();
      const spine = queue[next++];
      hits.push(...await identify(spine, neighbours(spine, all), sources));
      say({ label: 'Procurando os livros', done: ++done, total: queue.length });
    }
  }));
  signal.throwIfAborted();
  if (!hits.length && asked && failed >= asked / 2) throw new SourcesDown();

  // O mesmo livro pode vir de dois pedaços da lombada: fica o mais seguro.
  const seen = new Set<string>();
  const books = hits.sort((a, b) => Number(b.level === 'sure') - Number(a.level === 'sure') || b.score - a.score).map(shown).filter(({ book }) => {
    const key = `${displayTitle(book)}|${book.authors.split(',')[0]}`.normalize('NFD').replace(/[^a-zA-Z0-9|]/g, '').toLowerCase();
    return !seen.has(key) && !!seen.add(key);
  });
  return { books, read: queue.map(spineText) };
}

/** Se a lombada traz o título da obra, a edição sugerida (de outro idioma) não é a da foto. */
const shown = (hit: Judged<BookInput>): Judged<BookInput> => (hit.edition || !hit.book.edition_title ? hit : {
  ...hit,
  book: { ...hit.book, edition_title: null, edition_cover_url: null, ol_edition_key: null, isbn13: null, language: null, publisher: null },
});
