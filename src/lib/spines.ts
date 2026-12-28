// Leitura de texto em fotos: modelos PP-OCR (PaddlePaddle, Apache-2.0) rodando no aparelho.
// Aqui fica só a matemática — achar as faixas de texto, endireitar cada uma e decodificar.
// Quem executa os modelos é passado de fora (`run`), para o mesmo código valer no navegador e nos testes.

export type Pixels = { data: Uint8ClampedArray | Uint8Array; width: number; height: number };
export type Tensor = { data: Float32Array; dims: readonly number[] };
export type Run = (input: Tensor) => Promise<Tensor>;
/** Faixa de texto: centro, comprimento, altura e ângulo do eixo maior (radianos). */
export type Box = { x: number; y: number; w: number; h: number; angle: number };
export type Line = Box & { text: string; score: number };

/** Cor num ponto fracionário (bilinear), escrita em `out` como R, G, B. */
function sample(img: Pixels, x: number, y: number, out: number[]) {
  const { data, width, height } = img;
  x = Math.max(0, Math.min(width - 1, x)); y = Math.max(0, Math.min(height - 1, y));
  const x0 = Math.floor(x), y0 = Math.floor(y), x1 = Math.min(width - 1, x0 + 1), y1 = Math.min(height - 1, y0 + 1);
  const fx = x - x0, fy = y - y0;
  const a = (y0 * width + x0) * 4, b = (y0 * width + x1) * 4, c = (y1 * width + x0) * 4, d = (y1 * width + x1) * 4;
  for (let k = 0; k < 3; k++) {
    out[k] += (data[a + k] * (1 - fx) + data[b + k] * fx) * (1 - fy) + (data[c + k] * (1 - fx) + data[d + k] * fx) * fy;
  }
}

// ---------- achar as faixas ----------
const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];

export async function detect(img: Pixels, run: Run, side: number): Promise<Box[]> {
  const scale = side / Math.max(img.width, img.height);
  const W = Math.max(32, Math.round((img.width * scale) / 32) * 32), H = Math.max(32, Math.round((img.height * scale) / 32) * 32);
  const sx = img.width / W, sy = img.height / H, size = W * H;
  const input = new Float32Array(3 * size);
  const n = Math.max(1, Math.round(Math.max(sx, sy)));
  for (let y = 0, p = 0; y < H; y++) for (let x = 0; x < W; x++, p++) {
    const rgb = [0, 0, 0];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) sample(img, (x + (i + 0.5) / n) * sx - 0.5, (y + (j + 0.5) / n) * sy - 0.5, rgb);
    for (let k = 0; k < 3; k++) input[k * size + p] = (rgb[2 - k] / (n * n) / 255 - MEAN[k]) / STD[k]; // BGR
  }
  const prob = (await run({ data: input, dims: [1, 3, H, W] })).data;
  return regions(prob, W, H).map(({ x, y, w, h, angle }) => {
    // As escalas em x e y diferem por frações de pixel (múltiplos de 32); a média basta para o tamanho.
    const s = (sx + sy) / 2;
    return { x: x * sx, y: y * sy, w: w * s, h: h * s, angle };
  });
}

/** Manchas de texto do mapa de probabilidade, cada uma com seu retângulo inclinado. */
function regions(prob: Float32Array, W: number, H: number): Box[] {
  const seen = new Uint8Array(W * H), out: Box[] = [], stack: number[] = [];
  for (let s = 0; s < W * H; s++) {
    if (seen[s] || prob[s] < 0.2) continue;
    seen[s] = 1; stack.push(s);
    const pts: [number, number][] = [];
    let sum = 0, count = 0;
    while (stack.length) {
      const p = stack.pop()!, x = p % W, y = (p - x) / W;
      sum += prob[p]; count++;
      let edge = false;
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) {
        const nx = x + dx, ny = y + dy;
        if (nx < 0 || ny < 0 || nx >= W || ny >= H) { edge = true; continue; }
        const q = ny * W + nx;
        if (prob[q] < 0.2) { edge = true; continue; }
        if (!seen[q]) { seen[q] = 1; stack.push(q); }
      }
      if (edge) pts.push([x, y]);
    }
    if (count < 12 || sum / count < 0.45) continue;
    const r = minRect(pts);
    if (r.h < 3) continue;
    const grow = (r.w * r.h * 1.5) / (2 * (r.w + r.h)); // o modelo marca só o miolo do texto
    out.push({ ...r, w: r.w + 2 * grow, h: r.h + 2 * grow });
  }
  return out;
}

/** Menor retângulo que contém os pontos; `w` é sempre o lado maior. */
export function minRect(points: [number, number][]): Box {
  const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const cross = (o: number[], a: number[], b: number[]) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
  const half = (list: [number, number][]) => {
    const h: [number, number][] = [];
    for (const p of list) { while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], p) <= 0) h.pop(); h.push(p); }
    h.pop();
    return h;
  };
  const hull = [...half(pts), ...half([...pts].reverse())];
  if (hull.length < 2) return { x: pts[0][0], y: pts[0][1], w: 1, h: 1, angle: 0 };
  let best: Box | null = null;
  for (let i = 0; i < hull.length; i++) {
    const a = hull[i], b = hull[(i + 1) % hull.length], t = Math.atan2(b[1] - a[1], b[0] - a[0]);
    const c = Math.cos(t), s = Math.sin(t);
    let u0 = Infinity, u1 = -Infinity, v0 = Infinity, v1 = -Infinity;
    for (const [x, y] of hull) {
      const u = x * c + y * s, v = -x * s + y * c;
      u0 = Math.min(u0, u); u1 = Math.max(u1, u); v0 = Math.min(v0, v); v1 = Math.max(v1, v);
    }
    const w = u1 - u0 + 1, h = v1 - v0 + 1;
    if (best && w * h >= best.w * best.h) continue;
    const u = (u0 + u1) / 2, v = (v0 + v1) / 2, x = u * c - v * s, y = u * s + v * c;
    best = w >= h ? { x, y, w, h, angle: t } : { x, y, w: h, h: w, angle: t + Math.PI / 2 };
  }
  return best!;
}

// ---------- ler cada faixa ----------
const ROW = 48;

/** Recorta a faixa já endireitada, com 48 px de altura, no formato que o leitor espera. */
function strip(img: Pixels, box: Box, flip: boolean): Tensor {
  const W = Math.max(48, Math.min(1600, Math.round((box.w / box.h) * ROW))), size = W * ROW;
  const t = box.angle + (flip ? Math.PI : 0), c = Math.cos(t), s = Math.sin(t);
  const out = new Float32Array(3 * size), step = box.h / ROW, n = Math.min(4, Math.max(1, Math.round(step)));
  for (let y = 0, p = 0; y < ROW; y++) for (let x = 0; x < W; x++, p++) {
    const rgb = [0, 0, 0];
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) {
      const u = ((x + (i + 0.5) / n) / W - 0.5) * box.w, v = ((y + (j + 0.5) / n) / ROW - 0.5) * box.h;
      sample(img, box.x + u * c - v * s, box.y + u * s + v * c, rgb);
    }
    for (let k = 0; k < 3; k++) out[k * size + p] = rgb[2 - k] / (n * n) / 127.5 - 1;
  }
  return { data: out, dims: [1, 3, ROW, W] };
}

function decode({ data, dims }: Tensor, chars: string[]): { text: string; score: number } {
  const T = dims[1], C = dims[2];
  let text = '', sum = 0, n = 0, last = 0;
  for (let t = 0; t < T; t++) {
    let k = 0;
    for (let c = 1; c < C; c++) if (data[t * C + c] > data[t * C + k]) k = c;
    if (k && k !== last) { text += chars[k - 1] ?? ' '; sum += data[t * C + k]; n++; }
    last = k;
  }
  return { text: text.trim(), score: n ? sum / n : 0 };
}

/** Lê a faixa nos dois sentidos (a lombada pode estar virada) e fica com o mais seguro. */
export async function read(img: Pixels, box: Box, run: Run, chars: string[]): Promise<Line> {
  let best = { text: '', score: 0 }, angle = box.angle;
  // Começa pelo sentido natural: texto deitado para a direita ou lombada de cima para baixo.
  const natural = Math.cos(box.angle) > 0.5 || (Math.abs(Math.cos(box.angle)) <= 0.5 && Math.sin(box.angle) > 0);
  for (const flip of [!natural, natural]) {
    const r = decode(await run(strip(img, box, flip)), chars);
    if (r.text && r.score > best.score) { best = r; angle = box.angle + (flip ? Math.PI : 0); }
    if (best.score > 0.93 && best.text.length > 5) break;
  }
  return { ...box, angle, ...best };
}

// ---------- juntar os pedaços de cada lombada ----------
/** Pedaços alinhados na mesma lombada (título, autor) viram um texto só, na ordem de leitura. */
export function spines(lines: Line[]): Line[][] {
  const good = lines.filter((l) => l.score >= 0.6 && (l.text.match(/\p{L}/gu) ?? []).length >= 2);
  const groups: Line[][] = [];
  const left = new Set(good.sort((a, b) => b.w - a.w));
  for (const seed of left) {
    left.delete(seed);
    const group = [seed];
    for (let grew = true; grew;) {
      grew = false;
      for (const l of left) if (group.some((g) => aligned(g, l))) { left.delete(l); group.push(l); grew = true; }
    }
    const c = Math.cos(seed.angle), s = Math.sin(seed.angle);
    groups.push(group.sort((a, b) => (a.x - b.x) * c + (a.y - b.y) * s));
  }
  return groups;
}
function aligned(a: Line, b: Line) {
  // Palavras curtas têm ângulo pouco confiável: vale o da faixa mais comprida.
  const [m, n] = a.w / a.h >= b.w / b.h ? [a, b] : [b, a];
  const c = Math.cos(m.angle), s = Math.sin(m.angle);
  const turn = Math.abs(Math.sin(m.angle - n.angle));
  if (turn > (n.w / n.h > 3 ? 0.17 : 0.4)) return false;
  const along = Math.abs((n.x - m.x) * c + (n.y - m.y) * s) - (m.w + n.w) / 2;
  const across = Math.abs(-(n.x - m.x) * s + (n.y - m.y) * c);
  const tall = Math.max(m.h, n.h);
  return across < tall * 0.45 && along < tall * 4 && along > -tall;
}

// ---------- conferir um livro encontrado contra o que está escrito na lombada ----------
type Bookish = { title: string; edition_title?: string | null; authors: string };
const plain = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim();
const STOP = new Set(['a', 'o', 'e', 'as', 'os', 'um', 'uma', 'de', 'da', 'do', 'das', 'dos', 'em', 'no', 'na', 'que', 'com', 'por', 'para', 'the', 'an', 'and', 'of', 'to', 'in', 'is', 'el', 'la', 'il', 'le', 'y']);
const keywords = (t: string) => plain(t).split(' ').filter((w) => w && !STOP.has(w));

/** Diferença de até uma letra (duas nas palavras longas): o leitor troca uma ou outra. */
function close(a: string, b: string) {
  if (a === b) return true;
  const max = Math.min(a.length, b.length) >= 8 ? 2 : Math.min(a.length, b.length) >= 4 ? 1 : 0;
  if (!max || Math.abs(a.length - b.length) > max) return false;
  let row = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) next[j] = Math.min(row[j] + 1, next[j - 1] + 1, row[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
    row = next;
  }
  return row[b.length] <= max;
}
const weight = (words: string[]) => words.reduce((n, w) => n + w.length, 0);
function has(word: string, words: string[], glued: string) {
  return words.some((w) => close(w, word)) || (word.length >= 5 && glued.includes(word));
}

/** O texto da lombada, limpo para virar busca. */
export const spineText = (lines: { text: string }[]) =>
  lines.map((l) => l.text.replace(/[^\p{L}\p{N}' ]+/gu, ' ')).join(' ').replace(/\s+/g, ' ').trim();
/** Vale uma busca? Pedaços como "BK" ou "DO" não identificam livro nenhum. */
export const searchable = (text: string) => { const k = keywords(text).filter((w) => /[a-z]{3}/.test(w)); return weight(k) >= 7; };

/**
 * `sure`: o título está na lombada e o autor também (nela ou logo ao lado).
 * `maybe`: só o título confere. Fora disso, não é sugestão.
 */
export function judge(book: Bookish, spine: string, beside = ''): { level: 'sure' | 'maybe' | 'no'; score: number; edition: boolean } {
  const words = keywords(spine), glued = plain(spine).replace(/ /g, '');
  const near = keywords(beside), nearGlued = plain(beside).replace(/ /g, '');
  // Sobrenome: a última palavra do nome de cada autor.
  const names = book.authors.split(',').map((n) => keywords(n).filter((w) => w.length >= 3)).filter((n) => n.length);
  const inSpine = names.some((n) => has(n[n.length - 1], words, glued));
  const author = inSpine || names.some((n) => n.length > 1 && has(n[n.length - 1], near, nearGlued) && n.slice(0, -1).some((w) => has(w, near, nearGlued)));
  let best = { level: 'no' as 'sure' | 'maybe' | 'no', score: 0, edition: false };
  for (const [i, full] of [book.title, book.edition_title].entries()) {
    if (!full) continue;
    const all = keywords(full), main = keywords(full.split(/[:(]| [-–—] /)[0]);
    const key = main.length ? main : all;
    if (!key.length) continue;
    const cover = weight(key.filter((w) => has(w, words, glued))) / weight(key);
    const people = names.flat();
    const known = [...all, ...people], knownGlued = known.join('');
    const explained = weight(words.filter((w) => has(w, known, knownGlued))) / Math.max(1, weight(words));
    // Livro cujo título é o próprio autor da lombada ("Resumo de…", biografias) não conta.
    const own = weight(key.filter((w) => !people.some((p) => close(p, w)) && has(w, words, glued)));
    const extra = weight(all.filter((w) => !has(w, words, glued))) / weight(all);
    const score = cover + explained + (author ? 0.6 : 0) - extra * 0.4;
    let level: 'sure' | 'maybe' | 'no' = 'no';
    if (cover >= 0.75 && own >= 3) {
      if (author && explained >= 0.5) level = 'sure';
      else if (explained >= 0.6 && weight(key) >= 7) level = 'maybe';
    } else if (cover >= 0.5 && inSpine && explained >= 0.7) level = 'maybe'; // autor certo, título lido pela metade
    const rank = { no: 0, maybe: 1, sure: 2 };
    if (rank[level] > rank[best.level] || (level === best.level && score > best.score)) best = { level, score, edition: i === 1 };
  }
  return best;
}

export type Judged<B> = { book: B; level: 'sure' | 'maybe'; score: number; edition: boolean; typed: string };
export type Sources<B> = { library: (q: string) => Promise<B[]>; google: (q: string) => Promise<B[]> };

/** O melhor resultado para o que está escrito, se algum conferir. */
function pick<B extends Bookish>(books: B[], typed: string, beside: string): Judged<B> | null {
  const words = keywords(typed);
  // Só o nome de um autor ("Roger Scruton") traria a biografia dele, não um livro da estante.
  const onlyName = books.some((b) => b.authors.split(',').some((n) => { const k = keywords(n); return k.length > 1 && words.every((w) => k.some((x) => close(x, w))); }));
  let best: Judged<B> | null = null;
  for (const book of books) {
    const j = judge(book, typed, beside);
    if (j.level === 'no' || (onlyName && j.level === 'maybe')) continue;
    if (!best || (j.level === 'sure' && best.level === 'maybe') || (j.level === best.level && j.score > best.score)) best = { book, ...j, level: j.level, typed };
  }
  return best;
}

/** Procura os livros de uma lombada: a biblioteca aberta primeiro, o Google só no que ela não resolver. */
export async function identify<B extends Bookish>(spine: Line[], beside: string, from: Sources<B>): Promise<Judged<B>[]> {
  const typed = spineText(spine);
  let best = pick(await from.library(typed), typed, beside);
  if (best?.level === 'sure' || (best && best.score >= 1.9)) return [best];
  // Pilhas encostadas saem numa faixa só: procura cada pedaço, com o resto servindo para conferir o autor.
  const parts = spine.length > 1 ? spine.map((l) => spineText([l])).filter(searchable).sort((a, b) => b.length - a.length).slice(0, 2) : [];
  const found: Judged<B>[] = [];
  for (const part of parts) {
    const hit = pick(await from.google(`intitle:"${part}"`), part, `${typed} ${beside}`);
    if (hit) found.push(hit);
  }
  if (found.some((f) => f.level === 'sure')) return found.filter((f) => f.level === 'sure');
  const loose = pick(await from.google(typed), typed, beside);
  if (loose && (!best || loose.level === 'sure' || loose.score > best.score)) best = loose;
  if (!best && !parts.length) best = pick(await from.google(`intitle:"${typed}"`), typed, beside);
  return best ? [best] : found;
}

/** Texto das lombadas vizinhas, para conferir o autor que ficou em outra faixa. */
export function neighbours(spine: Line[], all: Line[][]): string {
  return all.filter((other) => other !== spine && other.some((a) => spine.some((b) => {
    const c = Math.cos(b.angle), s = Math.sin(b.angle), dx = a.x - b.x, dy = a.y - b.y;
    return Math.abs(-dx * s + dy * c) < Math.max(a.h, b.h) * 1.6 && Math.abs(dx * c + dy * s) < (a.w + b.w) / 2;
  }))).map(spineText).join(' ');
}
