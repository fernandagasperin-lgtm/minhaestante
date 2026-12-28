// Foto da estante → livros sugeridos. A foto é lida no próprio aparelho; só o texto das
// lombadas sai daqui, como busca. O resultado é sempre sugestão, a confirmar pela pessoa.
import type { BookInput } from './api';
import { displayTitle, fromGoogleBooks, fromLibrary, fromWikidata } from './books';
import { neighbours, pick, pieces, searchable, spines, spineText, type Judged, type Line, type Pixels } from './spines';
import type { ToPage, ToWorker } from './shelf.worker';
import wasmUrl from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import detUrl from '../ocr/achar.onnx?url';
import recUrl from '../ocr/ler.onnx?url';

const MAX_SIDE = 3200;   // além disso só gasta memória do celular
const DETECT_SIDE = 2240; // tamanho em que as faixas de texto são procuradas
const MAX_SPINES = 120;
const AT_ONCE = 4;
const GOOGLE_PER_PHOTO = 40; // a cota gratuita é de 1.000 consultas por dia para o site inteiro

export type Step = { label: string; done?: number; total?: number };
export type ShelfResult = { books: Judged<BookInput>[]; read: string[] };
/** As fontes de livros não responderam: diferente de "não havia livro reconhecível". */
export class SourcesDown extends Error {}
/** O leitor não carregou (sem conexão, ou a página aberta é de antes de uma atualização): a foto não tem culpa. */
export class ReaderDown extends Error {}

const READER_BYTES = 24.7e6; // os três arquivos abertos
const READER_MB = 13;        // o que de fato passa pela rede, comprimido

/** Baixa o leitor uma vez, para todos os processos. Depois da primeira vez, vem do que ficou guardado. */
async function download(say: (s: Step) => void, signal: AbortSignal) {
  const start = performance.now();
  let got = 0;
  const get = async (url: string) => {
    const res = await fetch(url, { signal });
    if (!res.ok || !res.body) throw new Error(`${res.status}`);
    const parts: Uint8Array<ArrayBuffer>[] = [];
    const reader = res.body.getReader();
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      parts.push(r.value);
      got += r.value.length;
      if (performance.now() - start > 500) say({ label: 'Baixando o leitor, em MB (só na primeira vez)', done: Math.min(READER_MB, Math.round((got / READER_BYTES) * READER_MB)), total: READER_MB });
    }
    return new Blob(parts).arrayBuffer();
  };
  try {
    const [wasm, det, rec] = await Promise.all([wasmUrl, detUrl, recUrl].map(get));
    return { wasm, det, rec };
  } catch (e) {
    signal.throwIfAborted();
    throw new ReaderDown(String(e));
  }
}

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

/** Vários leitores em paralelo: num só, uma estante cheia levaria minutos. */
async function readLines(img: Pixels, say: (s: Step) => void, signal: AbortSignal): Promise<Line[]> {
  const { wasm, det, rec } = await download(say, signal);
  say({ label: 'Preparando o leitor' });
  const crew: Worker[] = [];
  const hire = () => { const w = new Worker(new URL('./shelf.worker.ts', import.meta.url), { type: 'module' }); crew.push(w); return w; };
  let quit = () => {};
  const aborted = new Promise<never>((_, reject) => { quit = () => reject(signal.reason); signal.addEventListener('abort', quit); });
  aborted.catch(() => {});
  const ask = (w: Worker, m: ToWorker) => Promise.race([aborted, new Promise<ToPage>((resolve, reject) => {
    w.onerror = (e) => reject(e.message ? new Error(e.message) : new ReaderDown('processo'));
    w.onmessage = ({ data }: MessageEvent<ToPage>) => ('error' in data ? reject(new Error(data.error)) : resolve(data));
    w.postMessage(m);
  })]);
  try {
    const cores = navigator.hardwareConcurrency || 4;
    const phone = window.matchMedia('(pointer: coarse)').matches; // no celular, a memória é o limite
    const readers = Array.from({ length: Math.max(1, Math.min(phone ? 3 : 6, cores - 1)) }, hire);
    const ready = Promise.all(readers.map((w) => ask(w, { img, wasm, model: rec })));
    ready.catch(() => {});
    const scout = hire();
    const found = await ask(scout, { img, wasm, model: det, side: DETECT_SIDE });
    scout.terminate();
    const boxes = 'boxes' in found ? found.boxes : [];
    await ready;
    const lines: Line[] = [];
    let next = 0;
    say({ label: 'Lendo as lombadas', done: 0, total: boxes.length });
    await Promise.all(readers.map(async (w) => {
      while (next < boxes.length) {
        const r = await ask(w, { box: boxes[next++] });
        if ('line' in r) lines.push(r.line);
        say({ label: 'Lendo as lombadas', done: lines.length, total: boxes.length });
      }
    }));
    return lines;
  } finally {
    signal.removeEventListener('abort', quit);
    crew.forEach((w) => w.terminate());
  }
}

export async function recognizeShelf(file: File, say: (s: Step) => void, signal: AbortSignal): Promise<ShelfResult> {
  say({ label: 'Preparando o leitor' });
  const img = await pixels(file);
  signal.throwIfAborted();
  const all = spines(await readLines(img, say, signal));
  return findBooks(all, say, signal);
}

/** Das lombadas lidas aos livros: primeiro as fontes sem cota, depois o Google só no que faltou. */
export async function findBooks(all: Line[][], say: (s: Step) => void, signal: AbortSignal): Promise<ShelfResult> {
  const queue = all.map((spine) => ({ spine, typed: spineText(spine), hits: [] as Judged<BookInput>[] }))
    .filter((q) => searchable(q.typed)).slice(0, MAX_SPINES);
  let asked = 0, failed = 0;
  const ask = async (search: (q: string) => Promise<BookInput[]>, q: string) => {
    asked++;
    try { return await search(q); } catch { failed++; return []; }
  };
  const settled = (q: (typeof queue)[number]) => q.hits.some((h) => h.level === 'sure' || h.score >= 1.9);
  // Um pedaço da faixa pode ser um livro inteiro; o resto dela e as vizinhas servem para conferir o autor.
  const add = (q: (typeof queue)[number], books: BookInput[], typed: string) => {
    const hit = pick(books, typed, `${typed === q.typed ? '' : q.typed} ${neighbours(q.spine, all)}`);
    if (hit) q.hits.push(hit);
  };
  const each = async (label: string, list: typeof queue, work: (q: (typeof queue)[number]) => Promise<void>) => {
    let next = 0, done = 0;
    if (list.length) say({ label, done: 0, total: list.length });
    await Promise.all(Array.from({ length: AT_ONCE }, async () => {
      while (next < list.length) {
        signal.throwIfAborted();
        await work(list[next++]);
        say({ label, done: ++done, total: list.length });
      }
    }));
    signal.throwIfAborted();
  };

  await each('Procurando os livros', queue, async (q) => {
    add(q, await ask(fromLibrary, q.typed), q.typed);
    if (settled(q)) return;
    for (const piece of pieces(q.spine).slice(0, 2)) add(q, await ask(fromLibrary, piece), piece);
  });
  const missing = queue.filter((q) => !settled(q)).sort((a, b) => b.typed.length - a.typed.length);
  let budget = GOOGLE_PER_PHOTO;
  await each('Conferindo os que faltam', missing, async (q) => {
    const piece = pieces(q.spine)[0] ?? q.typed;
    if (budget > 0) {
      budget--;
      try {
        const books = await fromGoogleBooks(q.spine.length > 1 ? `intitle:"${piece}"` : q.typed);
        add(q, books, q.spine.length > 1 ? piece : q.typed);
      } catch { budget = 0; } // cota do dia esgotada: segue sem ele
    }
    if (!settled(q)) add(q, await ask(fromWikidata, piece), piece);
  });
  const hits = queue.flatMap((q) => (q.hits.some((h) => h.level === 'sure') ? q.hits.filter((h) => h.level === 'sure')
    : q.hits.sort((a, b) => b.score - a.score).slice(0, 1)));
  if (!hits.length && asked && failed >= asked / 2) throw new SourcesDown();

  // O mesmo livro pode vir de dois pedaços da lombada: fica o mais seguro.
  const seen = new Set<string>();
  const books = hits.sort((a, b) => Number(b.level === 'sure') - Number(a.level === 'sure') || b.score - a.score).map(shown).filter(({ book }) => {
    const key = `${displayTitle(book)}|${book.authors.split(',')[0]}`.normalize('NFD').replace(/[^a-zA-Z0-9|]/g, '').toLowerCase();
    return !seen.has(key) && !!seen.add(key);
  });
  return { books, read: queue.map((q) => q.typed) };
}

/** Se a lombada traz o título da obra, a edição sugerida (de outro idioma) não é a da foto. */
const shown = (hit: Judged<BookInput>): Judged<BookInput> => (hit.edition || !hit.book.edition_title ? hit : {
  ...hit,
  book: { ...hit.book, edition_title: null, edition_cover_url: null, ol_edition_key: null, isbn13: null, language: null, publisher: null },
});
