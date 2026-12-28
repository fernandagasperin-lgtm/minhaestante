// Testa a leitura de CSV (Goodreads e planilha genérica em português) e os ISBNs.
import { build } from 'esbuild';
import { pathToFileURL } from 'node:url';
import path from 'node:path';
import os from 'node:os';

const out = path.join(os.tmpdir(), `estante-csv-${Date.now()}.mjs`);
await build({ entryPoints: ['src/lib/csv.ts'], bundle: true, format: 'esm', outfile: out, logLevel: 'silent',
  define: { 'import.meta.env.VITE_GOOGLE_BOOKS_KEY': '""' } });
const { parseCsv, guessMapping, isGoodreads, toRows } = await import(pathToFileURL(out));

let passed = 0, failed = 0;
const eq = (name, got, want) => {
  const ok = JSON.stringify(got) === JSON.stringify(want);
  ok ? passed++ : failed++;
  console.log(`  ${ok ? 'ok  ' : 'FALHOU'} ${name}${ok ? '' : ' → ' + JSON.stringify(got)}`);
};

console.log('\nCSV do Goodreads');
const goodreads = `Book Id,Title,Author,Author l-f,Additional Authors,ISBN,ISBN13,My Rating,Average Rating,Publisher,Binding,Number of Pages,Year Published,Original Publication Year,Date Read,Date Added,Bookshelves,Bookshelves with positions,Exclusive Shelf,My Review,Spoiler,Private Notes,Read Count,Owned Copies
1,"1984","George Orwell","Orwell, George",,="8535914846",="9788535914849",5,4.19,Companhia das Letras,Paperback,416,2009,1949,2024/03/15,2024/01/02,,,read,,,,1,1
2,"Torto Arado, um romance","Itamar Vieira Junior","Vieira Junior, Itamar",,="",="",0,4.6,Todavia,Paperback,264,2019,2019,,2025/05/01,to-read,to-read (#1),to-read,,,,0,0
3,"A ""Hora"" da Estrela","Clarice Lispector","Lispector, Clarice",,="8535914846",="",0,4.1,Rocco,Paperback,88,1998,1977,,2025/06/01,currently-reading,currently-reading (#1),currently-reading,,,,0,1`;
let t = parseCsv(goodreads);
eq('reconhece o formato', isGoodreads(t[0]), true);
let rows = toRows(t.slice(1), guessMapping(t[0]), t[0]);
eq('lê as 3 linhas', rows.length, 3);
eq('lido, com data, ISBN e posse', rows[0], { title: '1984', authors: 'George Orwell', isbn: '9788535914849', status: 'read', finished_on: '2024-03-15', owned: true });
eq('quero ler, sem ISBN, vírgula no título', [rows[1].title, rows[1].status, rows[1].isbn, rows[1].owned], ['Torto Arado, um romance', 'want', null, false]);
eq('lendo, aspas no título, ISBN-10 convertido', [rows[2].title, rows[2].status, rows[2].isbn], ['A "Hora" da Estrela', 'reading', '9788535914849']);

console.log('\nPlanilha genérica em português (ponto e vírgula)');
const planilha = `\uFEFFTítulo;Autor;ISBN;Situação;Data de leitura;Tenho\r\nDom Casmurro;Machado de Assis;978-85-359-1066-7;Lido;10/02/2023;Sim\r\nGrande Sertão: Veredas;João Guimarães Rosa;;Quero ler;;não\r\n;;;;;\r\nO Avesso da Pele;Jeferson Tenório;;Lendo;;x\r\n`;
t = parseCsv(planilha);
const map = guessMapping(t[0]);
eq('adivinha as colunas', map, { title: 0, authors: 1, isbn: 2, status: 3, finished_on: 4, owned: 5 });
rows = toRows(t.slice(1), map);
eq('ignora linha vazia', rows.length, 3);
eq('data brasileira e ISBN com hífens', rows[0], { title: 'Dom Casmurro', authors: 'Machado de Assis', isbn: '9788535910667', status: 'read', finished_on: '2023-02-10', owned: true });
eq('"não" não vira posse', [rows[1].status, rows[1].owned], ['want', false]);
eq('"x" vira posse', [rows[2].status, rows[2].owned], ['reading', true]);

console.log('\nArquivo só com títulos');
t = parseCsv('livro\nO Processo\nA Metamorfose');
rows = toRows(t.slice(1), guessMapping(t[0]));
eq('ISBN com dígito verificador errado é descartado', toRows([['X', '9788535910663']], { title: 0, authors: -1, isbn: 1, status: -1, finished_on: -1, owned: -1 })[0].isbn, null);
eq('uma coluna basta', rows.map((r) => [r.title, r.status]), [['O Processo', null], ['A Metamorfose', null]]);

console.log(`\n${passed} verificações passaram, ${failed} falharam.`);
process.exit(failed ? 1 : 0);
