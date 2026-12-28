// Executa os modelos fora da tela, para o site continuar respondendo enquanto lê a foto.
import * as ort from 'onnxruntime-web/wasm';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import detUrl from '../ocr/achar.onnx?url';
import recUrl from '../ocr/ler.onnx?url';
import chars from '../ocr/letras.json';
import { detect, read, type Line, type Pixels, type Run } from './spines';

export type ToPage = { type: 'reading'; done: number; total: number } | { type: 'done'; lines: Line[] } | { type: 'failed'; message: string };

ort.env.wasm.wasmPaths = { wasm };
ort.env.wasm.numThreads = 1; // mais de uma exigiria cabeçalhos que o GitHub Pages não envia

const load = async (url: string): Promise<Run> => {
  const s = await ort.InferenceSession.create(url, { executionProviders: ['wasm'], logSeverityLevel: 3 });
  return async (t) => {
    const out = (await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', t.data, t.dims) }))[s.outputNames[0]];
    return { data: out.data as Float32Array, dims: out.dims };
  };
};
const say = (m: ToPage) => postMessage(m);

onmessage = async (e: MessageEvent<Pixels>) => {
  try {
    const img = e.data;
    const [det, rec] = await Promise.all([load(detUrl), load(recUrl)]);
    const boxes = (await detect(img, det, 2240)).filter((b) => b.w / b.h > 1.2);
    const lines: Line[] = [];
    for (const [i, box] of boxes.entries()) {
      if (i % 5 === 0) say({ type: 'reading', done: i, total: boxes.length });
      lines.push(await read(img, box, rec, chars));
    }
    say({ type: 'done', lines });
  } catch (err) {
    say({ type: 'failed', message: String(err) });
  }
};
