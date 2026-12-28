import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { recognizeShelf, SourcesDown, ReaderDown } from '../lib/shelfPhoto';
import { Header, toast } from '../components/ui';
import { Dropzone, FileCard, Progress, SkeletonRows } from '../components/Dropzone';
import { Review, type Candidate, type Job } from './Import';

// Foto de estante. O texto é lido no próprio aparelho (lib/shelfPhoto.ts); a foto não é enviada
// a nenhum servidor. Nada entra na biblioteca sem confirmação, e o padrão é "Tenho" — estar na
// estante não quer dizer que foi lido.

export default function Shelf() {
  const navigate = useNavigate();
  const [file, setFile] = useState<File | null>(null);
  const [job, setJob] = useState<Job | null>(null);
  const [error, setError] = useState('');
  const [stale, setStale] = useState(false);
  const [candidates, setCandidates] = useState<Candidate[] | null>(null);
  const [read, setRead] = useState<string[]>([]);
  const ctl = useRef<AbortController | null>(null);
  useEffect(() => () => ctl.current?.abort(), []);

  async function run(file: File) {
    const mine = (ctl.current = new AbortController());
    setError(''); setStale(false); setCandidates(null);
    try {
      const { books, read } = await recognizeShelf(file, (j) => { if (!mine.signal.aborted) setJob(j); }, mine.signal);
      setRead(read);
      // Título e autor conferem com a lombada: já vem marcado. Só o título: fica para a pessoa conferir.
      setCandidates(books.map(({ book, typed, level }) => ({ typed, found: book, fallback: null, patch: {}, include: level === 'sure', guess: level !== 'sure' })));
    } catch (e) {
      if (mine.signal.aborted) return;
      setStale(e instanceof ReaderDown);
      setError(e instanceof ReaderDown
        ? 'O leitor de fotos não carregou; o problema não é a sua foto. Verifique a conexão, recarregue a página e tente de novo.'
        : e instanceof SourcesDown
        ? 'Li as lombadas, mas os catálogos de livros não responderam. Tente de novo em alguns minutos.'
        : 'Não foi possível ler essa foto. Tente outra, mais próxima e bem iluminada.');
      toast('A leitura da foto não terminou');
    } finally {
      if (ctl.current === mine) setJob(null);
    }
  }
  const cancel = () => { ctl.current?.abort(); setJob(null); };
  const reset = () => { cancel(); setFile(null); setCandidates(null); setError(''); setStale(false); };
  const choose = (f: File) => {
    if (!f.type.startsWith('image/')) return setError('Escolha um arquivo de imagem.');
    setError(''); setCandidates(null); setFile(f);
  };
  const found = candidates && candidates.length > 0;

  return (
    <>
      <Header back onBack={() => (file ? reset() : navigate(-1))} title={found ? 'Confira os livros' : 'Foto da estante'} />
      {found ? (
        <Review candidates={candidates} defaultMark="owned" onRestart={reset}
          note="Sugestões a partir do texto das lombadas. Confira antes de adicionar." />
      ) : (
        <div className="importstep">
          {!file ? (
            <Dropzone accept="image/*" icon="image" camera title="Fotografe as lombadas dos livros de perto." hint="Arraste a foto para cá ou escolha uma." onFile={choose} />
          ) : (
            <FileCard file={file} image onClear={reset} busy={!!job}>{(file.size / 1048576).toFixed(1).replace('.', ',')} MB</FileCard>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          {file && job && <><Progress {...job} onCancel={cancel} /><SkeletonRows count={3} /></>}
          {file && !job && candidates && candidates.length === 0 && (
            <p className="notice">Não reconheci livros nessa foto{read.length ? `, embora tenha lido ${read.length} trechos de texto` : ''}. Funciona melhor com poucas lombadas, de perto e com boa luz.</p>
          )}
          {file && !job && (
            <button className="btn primary block" onClick={() => (stale ? location.reload() : run(file))}>{stale ? 'Recarregar a página' : candidates || error ? 'Tentar de novo' : 'Reconhecer os livros'}</button>
          )}
          <p className="fine"><b>Experimental.</b> A foto não sai do seu aparelho: só o texto lido nas lombadas é usado para procurar os livros.</p>
        </div>
      )}
    </>
  );
}
