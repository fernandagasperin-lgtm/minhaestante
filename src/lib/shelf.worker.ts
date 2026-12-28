// Executa os modelos fora da tela, para o site continuar respondendo enquanto lê a foto.
// Um processo acha as faixas de texto; vários leem as faixas ao mesmo tempo.
import * as ort from 'onnxruntime-web/wasm';
import wasm from 'onnxruntime-web/ort-wasm-simd-threaded.wasm?url';
import detUrl from '../ocr/achar.onnx?url';
import recUrl from '../ocr/ler.onnx?url';
import chars from '../ocr/letras.json';
import { detect, read, type Box, type Line, type Pixels, type Run } from './spines';

export type ToWorker = { img: Pixels; side: number } | { img: Pixels } | { box: Box };
export type ToPage = { boxes: Box[] } | { line: Line } | { ready: true } | { error: string };

ort.env.wasm.wasmPaths = { wasm };
ort.env.wasm.numThreads = 1; // mais de uma exigiria cabeçalhos que o GitHub Pages não envia

async function load(url: string): Promise<Run> {
  const s = await ort.InferenceSession.create(url, { executionProviders: ['wasm'], logSeverityLevel: 3 });
  return async (t) => {
    const out = (await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', t.data, t.dims) }))[s.outputNames[0]];
    return { data: out.data as Float32Array, dims: out.dims };
  };
}
const say = (m: ToPage) => postMessage(m);
let img: Pixels, rec: Run;

onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if ('side' in data) say({ boxes: (await detect(data.img, await load(detUrl), data.side)).filter((b) => b.w / b.h > 1.2) });
    else if ('img' in data) { img = data.img; rec = await load(recUrl); say({ ready: true }); }
    else say({ line: await read(img, data.box, rec, chars) });
  } catch (err) {
    say({ error: String(err) });
  }
};
