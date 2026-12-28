import { useState } from 'react';
import type { BookInput } from '../lib/api';
import { guessBook, sleep } from '../lib/books';
import { Header } from '../components/ui';
import { Review, type Candidate } from './Import';

// PROVA DE CONCEITO — foto de estante.
// O reconhecimento de texto roda no próprio aparelho (Tesseract.js); a foto não é
// enviada a nenhum servidor. Cada trecho lido vira uma busca na Open Library e o
// resultado é só uma SUGESTÃO: nada entra na biblioteca sem confirmação, e o padrão
// é "Tenho" — estar na estante não quer dizer que foi lido.

const MAX_SIDE = 1800;
const MAX_QUERIES = 20;

function draw(img: HTMLImageElement, turns: 0 | 1 | 3): HTMLCanvasElement {
  const scale = Math.min(1, MAX_SIDE / Math.max(img.naturalWidth, img.naturalHeight));
  const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale);
  const canvas = document.createElement('canvas');
  canvas.width = turns ? h : w;
  canvas.height = turns ? w : h;
  const ctx = canvas.getContext('2d')!;
  ctx.translate(canvas.width / 2, canvas.height / 2);
  ctx.rotate((turns * Math.PI) / 2);
  ctx.drawImage(img, -w / 2, -h / 2, w, h);
  return canvas;
}

/** Linhas com cara de título/autor: letras de verdade, ao menos duas palavras. */
export function usefulLines(text: string): string[] {
  const seen = new Set<string>();
  return text.split('\n')
    .map((l) => l.replace(/[^\p{L}\p{N}' -]+/gu, ' ').replace(/\s+/g, ' ').trim())
    .filter((l) => {
      const words = l.split(' ').filter((w) => /^\p{L}{3,}$/u.test(w));
      const letters = (l.match(/\p{L}/gu) ?? []).length;
      const key = l.toLowerCase();
      if (words.length < 2 || l.length < 8 || l.length > 80 || letters / l.length < 0.7 || seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

const words = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
const shares = (a: string, b: string) => { const set = new Set(words(a)); return words(b).some((w) => set.has(w)); };
const titleMatches = (b: BookInput, text: string) => shares(`${b.title} ${b.edition_title ?? ''}`, text);
const authorMatches = (b: BookInput, text: string) => shares(b.authors, text);

export default function Shelf() {
  const [status, setStatus] = useState('');
  const [error, setError] = useState('');
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [read, setRead] = useState<string[]>([]);

  async function run(file: File) {
    setError(''); setCandidates(null);
    try {
      setStatus('Preparando o leitor de texto (na primeira vez, baixa cerca de 15 MB)…');
      const img = new Image();
      img.src = URL.createObjectURL(file);
      await img.decode();
      const { createWorker } = await import('tesseract.js');
      const worker = await createWorker(['por', 'eng']);
      // Lombadas costumam estar de lado: lê a foto como veio e girada nos dois sentidos.
      let text = '';
      for (const [i, turns] of ([0, 1, 3] as const).entries()) {
        setStatus(`Lendo as lombadas… passo ${i + 1} de 3`);
        text += '\n' + (await worker.recognize(draw(img, turns))).data.text;
      }
      await worker.terminate();
      URL.revokeObjectURL(img.src);

      const lines = usefulLines(text).slice(0, MAX_QUERIES);
      setRead(lines);
      // Numa lombada, título e autor costumam sair em linhas vizinhas. Tenta primeiro as duas
      // juntas; só aceita um palpite se o TÍTULO encontrado tiver a ver com o texto lido —
      // uma linha só com o nome do autor não vira sugestão de um livro qualquer dele.
      const out: Candidate[] = [];
      const works = new Set<string>();
      const accept = (found: BookInput | null, typed: string) => {
        if (!found?.ol_work_key || works.has(found.ol_work_key)) return;
        works.add(found.ol_work_key);
        out.push({ typed, found, fallback: null, patch: {}, include: false });
      };
      for (let i = 0; i < lines.length; i++) {
        setStatus(`Procurando os livros… ${i + 1} de ${lines.length}`);
        const line = lines[i], next = lines[i + 1];
        if (next) {
          const both = await guessBook(`${line} ${next}`).catch(() => null);
          await sleep(1000);
          if (both && titleMatches(both, line) !== titleMatches(both, next) && authorMatches(both, titleMatches(both, line) ? next : line)) {
            accept(both, `${line} · ${next}`);
            i++;
            continue;
          }
        }
        const alone = await guessBook(line).catch(() => null);
        await sleep(1000);
        if (alone && titleMatches(alone, line)) accept(alone, line);
      }
      setCandidates(out);
    } catch {
      setError('Não foi possível ler essa foto. Tente outra, mais próxima e bem iluminada.');
    } finally {
      setStatus('');
    }
  }

  return (
    <>
      <Header back title="Foto da estante" />
      {status ? <p className="muted center pad" role="status">{status}</p> : candidates ? (
        candidates.length === 0 ? (
          <div className="pad stack">
            <p>Não consegui reconhecer livros nessa foto{read.length ? `, embora tenha lido ${read.length} trechos de texto` : ''}.</p>
            <p className="muted">Funciona melhor com poucas lombadas por foto, de perto, com letras grandes e boa luz.</p>
            <button className="btn" onClick={() => setCandidates(null)}>Tentar outra foto</button>
          </div>
        ) : (
          <Review candidates={candidates} defaultMark="owned"
            note="São palpites a partir do texto lido na foto. Marque apenas os livros que estão certos." />
        )
      ) : (
        <div className="pad stack">
          <p><strong>Experimental.</strong> Fotografe um trecho da estante de perto. O texto das lombadas é lido no seu próprio aparelho e você confirma livro por livro antes de adicionar.</p>
          <input type="file" accept="image/*" aria-label="Foto da estante"
            onChange={(e) => e.target.files?.[0] && run(e.target.files[0])} />
          {error && <p className="error">{error}</p>}
          <p className="muted small">A foto não sai do aparelho. Só os trechos de texto reconhecidos são usados para procurar os livros.</p>
        </div>
      )}
    </>
  );
}
