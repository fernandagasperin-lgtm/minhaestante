// Testa a foto da estante sem rede nem modelos: juntar pedaços da lombada e conferir o livro.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const out = path.join(os.tmpdir(), `estante-lombadas-${Date.now()}.mjs`);
await build({ entryPoints: ['src/lib/spines.ts'], bundle: true, format: 'esm', outfile: out, logLevel: 'silent' });
const { detect, judge, minRect, pick, pieces, searchable, spines, spineText } = await import(pathToFileURL(out));

let passed = 0, failed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? passed++ : failed++;
  console.log(`  ${ok ? 'ok  ' : 'FALHOU'} ${name}${ok ? '' : ' → ' + JSON.stringify(got)}`);
};
const line = (text, x, y, w, h = 20, angle = 0) => ({ text, x, y, w, h, angle, score: 0.95 });

console.log('\nFoto da estante: lombadas');
const down = Math.PI / 2;
eq('título e autor na mesma lombada em pé viram um texto', spines([
  line('Simon Sinek', 100, 60, 90, 20, down), line('COMECE PELO PORQUÊ', 101, 220, 180, 20, down)]).map(spineText), ['Simon Sinek COMECE PELO PORQUÊ']);
eq('lombada de baixo para cima é lida na ordem certa', spines([
  line('Matt Ridley', 100, 60, 90, 20, -down), line('O otimista racional', 100, 220, 180, 20, -down)]).map(spineText), ['O otimista racional Matt Ridley']);
eq('livros vizinhos não se misturam', spines([
  line('Outliers', 100, 100, 160, 20, down), line('Misbehaving', 126, 100, 160, 20, down)]).length, 2);
eq('livros empilhados não se misturam', spines([line('A coragem da verdade', 200, 100, 220), line('O governo de si', 200, 124, 220)]).length, 2);
eq('leitura insegura é descartada', spines([{ ...line('XQZ KLM', 0, 0, 90), score: 0.3 }]).length, 0);
eq('pedaço curto não vira busca', [searchable('BK'), searchable('DO'), searchable('Outliers')], [false, false, true]);
eq('pilhas encostadas podem ser separadas', pieces([line('GUGA', 0, 0, 50), line('Inverting the Pyramid', 0, 0, 200)]), ['Inverting the Pyramid']);

console.log('\nFoto da estante: conferência');
const level = (book, spine, beside) => judge(book, spine, beside).level;
eq('título e autor conferem', level({ title: 'O gigante enterrado', authors: 'Kazuo Ishiguro' }, 'O GIGANTE ENTERRODO KAZUO ISHIGURO'), 'sure');
eq('autor na lombada ao lado', level({ title: 'The Signal and the Noise', authors: 'Nate Silver' }, 'the signal and the noise', 'nate silver'), 'sure');
eq('só o título: fica para conferir', level({ title: 'Playing to win', authors: 'A. G. Lafley' }, 'PLAYING TO WIN'), 'maybe');
eq('título em português da edição', judge({ title: 'The Power of Habit', edition_title: 'O poder do hábito', authors: 'Charles Duhigg' }, 'CHARLES DUHIGG O PODER DO HÁBITO').edition, true);
eq('livro que só cita as palavras é recusado', level({ title: 'Foucault', authors: 'Frédéric Gros' }, 'Michel Foucault A CORAGEM DA VERDADE'), 'no');
eq('outro livro do mesmo autor é recusado', level({ title: 'O avesso da vida', authors: 'Philip Roth' }, 'PHILIP ROTH Casei com um comunista'), 'no');
eq('coletânea só pelo nome do autor é recusada', pick([{ title: 'Box George Orwell', authors: 'George Orwell' }], 'GEORGE ORWELL', ''), null);
eq('nome de autor não vira a biografia dele', pick([
  { title: 'Roger Scruton', authors: 'Mark Dooley' }, { title: 'Beleza', authors: 'Roger Scruton' }], 'ROGER SCRUTON', ''), null);
eq('título e autor certos ganham do que só tem o título', pick([
  { title: 'Scrum', authors: 'Outra Pessoa' }, { title: 'Scrum', authors: 'Jeff Sutherland' }], 'JEFF SUTHERLAND SCRUM', '').book.authors, 'Jeff Sutherland');

console.log('\nFoto da estante: geometria');
const c = Math.cos(0.3), s = Math.sin(0.3);
const r = minRect([[-50, -10], [50, -10], [50, 10], [-50, 10]].map(([x, y]) => [200 + x * c - y * s, 100 + x * s + y * c]));
eq('retângulo inclinado', [Math.round(r.x), Math.round(r.y), Math.round(r.w), Math.round(r.h), r.angle.toFixed(2)], [200, 100, 101, 21, '0.30']);
const photo = { width: 320, height: 160, data: new Uint8Array(320 * 160 * 4) };
const boxes = await detect(photo, async ({ dims: [, , H, W] }) => {
  const data = new Float32Array(W * H);
  for (let y = 40; y < 60; y++) for (let x = 100; x < 300; x++) data[y * W + x] = 0.9;
  return { data, dims: [1, 1, H, W] };
}, 640);
eq('faixa detectada volta às medidas da foto', boxes.map((b) => [Math.round(b.x), Math.round(b.y)]), [[100, 25]]);

console.log(`\n${passed} passaram, ${failed} falharam`);
process.exit(failed ? 1 : 0);
