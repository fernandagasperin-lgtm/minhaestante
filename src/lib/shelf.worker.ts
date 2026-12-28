// Executa os modelos fora da tela, para o site continuar respondendo enquanto lê a foto.
// Um processo acha as faixas de texto; vários leem as faixas ao mesmo tempo.
import * as ort from 'onnxruntime-web/wasm';
import chars from '../ocr/letras.json';
import { detect, read, type Box, type Line, type Pixels, type Run } from './spines';

/** A página baixa os arquivos uma vez só e entrega a cada processo. */
type Start = { img: Pixels; wasm: ArrayBuffer; model: ArrayBuffer };
export type ToWorker = (Start & { side: number }) | Start | { box: Box };
export type ToPage = { boxes: Box[] } | { line: Line } | { ready: true } | { error: string };

ort.env.wasm.numThreads = 1; // mais de uma exigiria cabeçalhos que o GitHub Pages não envia

async function load({ wasm, model }: Start): Promise<Run> {
  ort.env.wasm.wasmBinary = wasm;
  const s = await ort.InferenceSession.create(model, { executionProviders: ['wasm'], logSeverityLevel: 3 });
  return async (t) => {
    const out = (await s.run({ [s.inputNames[0]]: new ort.Tensor('float32', t.data, t.dims) }))[s.outputNames[0]];
    return { data: out.data as Float32Array, dims: out.dims };
  };
}
const say = (m: ToPage) => postMessage(m);
let img: Pixels, rec: Run;

onmessage = async ({ data }: MessageEvent<ToWorker>) => {
  try {
    if ('side' in data) say({ boxes: (await detect(data.img, await load(data), data.side)).filter((b) => b.w / b.h > 1.2) });
    else if ('img' in data) { img = data.img; rec = await load(data); say({ ready: true }); }
    else say({ line: await read(img, data.box, rec, chars) });
  } catch (err) {
    say({ error: String(err) });
  }
};
