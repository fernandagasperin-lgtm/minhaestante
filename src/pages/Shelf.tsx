import { useState } from 'react';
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
      const out: Candidate[] = [];
      const works = new Set<string>();
      for (const [i, line] of lines.entries()) {
        setStatus(`Procurando os livros… ${i + 1} de ${lines.length}`);
        const found = await guessBook(line).catch(() => null);
        if (found?.ol_work_key && !works.has(found.ol_work_key)) {
          works.add(found.ol_work_key);
          out.push({ typed: line, found, fallback: null, patch: {}, include: false });
        }
        await sleep(1000);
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
