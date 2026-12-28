import { useEffect, useRef, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useQueryClient } from '@tanstack/react-query';
import { bookForApi, rpc, type BookInput, type Entry, type Patch, type Status } from '../lib/api';
import { cleanIsbn, displayCover, displayTitle, lookupIsbn } from '../lib/books';
import { Cover, Header } from '../components/ui';
import { SkeletonRows } from '../components/Dropzone';

type Detector = { detect: (source: HTMLVideoElement) => Promise<{ rawValue: string }[]> };
type Found = { isbn: string; book: BookInput | null; workId?: string };

/**
 * Leitura de ISBN pela câmera. Usa o leitor nativo do navegador quando existe
 * (Chrome/Android) e, onde não existe (iPhone), carrega o ZXing sob demanda.
 */
export default function Scan() {
  const navigate = useNavigate();
  const qc = useQueryClient();
  const video = useRef<HTMLVideoElement>(null);
  const seen = useRef(new Set<string>());
  const [error, setError] = useState('');
  const [typed, setTyped] = useState('');
  const [current, setCurrent] = useState<Found | null>(null);
  const [looking, setLooking] = useState(false);
  const [added, setAdded] = useState<Entry[]>([]);
  const paused = useRef(false);
  paused.current = !!current || looking;

  async function onIsbn(raw: string) {
    const isbn = cleanIsbn(raw);
    if (!isbn || paused.current || seen.current.has(isbn)) return;
    seen.current.add(isbn);
    navigator.vibrate?.(60);
    setLooking(true);
    try {
      const [match] = await rpc<({ work_id: string } | null)[]>('match_catalog', { p_items: [{ isbn13: isbn }] });
      if (match) setCurrent({ isbn, book: null, workId: match.work_id });
      else setCurrent({ isbn, book: await lookupIsbn(isbn) });
    } catch {
      setCurrent({ isbn, book: null });
    } finally {
      setLooking(false);
    }
  }

  useEffect(() => {
    let stop = () => {};
    let cancelled = false;
    (async () => {
      try {
        const Native = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
        if (Native) {
          const stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' } });
          if (cancelled) return stream.getTracks().forEach((t) => t.stop());
          video.current!.srcObject = stream;
          await video.current!.play();
          const detector = new Native({ formats: ['ean_13'] });
          const timer = setInterval(async () => {
            if (paused.current || !video.current || video.current.readyState < 2) return;
            const codes = await detector.detect(video.current).catch(() => []);
            if (codes[0]) onIsbn(codes[0].rawValue);
          }, 300);
          stop = () => { clearInterval(timer); stream.getTracks().forEach((t) => t.stop()); };
        } else {
          const { BrowserMultiFormatReader } = await import('@zxing/browser');
          const controls = await new BrowserMultiFormatReader().decodeFromConstraints(
            { video: { facingMode: 'environment' } }, video.current!, (result) => { if (result) onIsbn(result.getText()); });
          if (cancelled) return controls.stop();
          stop = () => controls.stop();
        }
      } catch {
        setError('Não foi possível abrir a câmera. Verifique a permissão do navegador ou digite o ISBN abaixo.');
      }
    })();
    return () => { cancelled = true; stop(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function add(patch: Patch) {
    if (!current) return;
    const book: BookInput | { work_id: string } | null = current.workId ? { work_id: current.workId } : current.book;
    if (!book) return;
    try {
      const entry = await rpc<Entry>('add_book', { p_book: 'title' in book ? bookForApi(book) : book, p_patch: patch });
      setAdded((a) => [entry, ...a]);
      qc.invalidateQueries();
    } catch { seen.current.delete(current.isbn); }
    setCurrent(null);
  }
  const skip = () => setCurrent(null);
  const mark = (s: Status) => add({ status: s });

  return (
    <>
      <Header back title="Código de barras" />
      <div className="scanner">
        <video ref={video} playsInline muted />
        <div className="scanner-frame" aria-hidden="true"><i /><i /><i /><i /></div>
        {!error && !current && !looking && <p className="scanner-tip">Aponte para o código de barras</p>}
      </div>
      {error && <p className="error" role="alert" style={{ maxWidth: 560, marginTop: 12 }}>{error}</p>}

      {looking && <div className="scan-result" role="status" aria-label="Procurando o livro"><SkeletonRows count={1} /></div>}
      {current && (
        <div className="scan-result">
          {current.book || current.workId ? (
            <>
              {current.book && (
                <div className="row">
                  <Cover title={displayTitle(current.book)} authors={current.book.authors} url={displayCover(current.book)} size="sm" />
                  <span className="row-text"><strong>{displayTitle(current.book)}</strong><small>{current.book.authors}</small></span>
                </div>
              )}
              {current.workId && <p>Este livro já está no catálogo.</p>}
              <div className="scan-actions">
                <button className="btn primary" onClick={() => add({ owned: true })}>Tenho</button>
                <button className="btn" onClick={() => mark('read')}>Já li</button>
                <button className="btn" onClick={() => mark('want')}>Quero ler</button>
                <button className="btn" onClick={skip}>Pular</button>
              </div>
            </>
          ) : (
            <>
              <p>ISBN {current.isbn} não foi encontrado nas fontes.</p>
              <div className="scan-actions">
                <button className="btn primary"
                  onClick={() => navigate('/livro', { state: { book: { title: '', authors: '', isbn13: current.isbn, source: 'manual' }, manual: true } })}>
                  Cadastrar manualmente
                </button>
                <button className="btn" onClick={skip}>Pular</button>
              </div>
            </>
          )}
        </div>
      )}

      {!current && !looking && (
        <form className="isbnform" onSubmit={(e) => { e.preventDefault(); onIsbn(typed); setTyped(''); }}>
          <label htmlFor="isbn">Sem câmera? Digite o ISBN</label>
          <input id="isbn" value={typed} onChange={(e) => setTyped(e.target.value)} inputMode="numeric" placeholder="978…" />
          <button className="btn small" disabled={!cleanIsbn(typed)}>Buscar</button>
        </form>
      )}

      {added.length > 0 && (
        <section className="block">
          <h3 className="section">Adicionados agora · {added.length}</h3>
          {added.map((e) => (
            <Link key={e.work.id} to={`/obra/${e.work.id}`} className="row book-row">
              <Cover title={e.work.title} authors={e.work.authors} url={e.work.cover_url} size="sm" />
              <span className="row-text"><strong>{e.work.title}</strong><small>{e.work.authors}</small></span>
            </Link>
          ))}
        </section>
      )}
    </>
  );
}
