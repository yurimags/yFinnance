import { createRequire } from 'node:module';
import path from 'node:path';
import { createWorker } from 'tesseract.js';
import por from '@tesseract.js-data/por';

const require = createRequire(import.meta.url);
const MAX_PAGINAS = 8;
const MAX_PIXELS = 3_000_000;
const TEMPO_MS = 40_000;

async function reconhecer(entrada, worker) {
  const { data } = await worker.recognize(entrada);
  return data.text;
}

async function pdfEmTexto(bytes, worker) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const tarefa = getDocument({
    data: Uint8Array.from(bytes), useSystemFonts: true, isEvalSupported: false,
    maxImageSize: 16_000_000, disableFontFace: true, useWasm: false,
  });

  try {
    const pdf = await tarefa.promise;
    if (pdf.numPages > MAX_PAGINAS) return { texto: '', limite: true };
    const textos = [];
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const pagina = await pdf.getPage(n);
      const natural = pagina.getViewport({ scale: 1 });
      const viewport = pagina.getViewport({
        scale: Math.min(2.5, Math.sqrt(MAX_PIXELS / (natural.width * natural.height))),
      });
      const { canvas, context } = pdf.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
      try {
        await pagina.render({ canvas, canvasContext: context, viewport }).promise;
        textos.push(await reconhecer(canvas.toBuffer('image/png'), worker));
      } finally {
        pdf.canvasFactory.destroy({ canvas, context });
        pagina.cleanup();
      }
    }
    return { texto: textos.join('\n') };
  } finally {
    await tarefa.destroy();
  }
}

export async function lerOCR(bytes, { pdf = false } = {}) {
  let worker;
  let alarme;
  let expirou = false;
  try {
    return await Promise.race([
      (async () => {
        worker = await createWorker('por', 1, {
          langPath: path.join(por.langPath, '..', '4.0.0_best_int'),
          workerPath: require.resolve('tesseract.js/src/worker-script/node/index.js'),
          corePath: path.dirname(require.resolve('tesseract.js-core/package.json')),
          cacheMethod: 'none',
          errorHandler: () => {},
        });
        if (expirou) {
          await worker.terminate();
          return { texto: '' };
        }
        return pdf ? pdfEmTexto(bytes, worker) : { texto: await reconhecer(bytes, worker) };
      })(),
      new Promise((resolve) => {
        alarme = setTimeout(() => {
          expirou = true;
          resolve({ texto: '' });
        }, TEMPO_MS);
      }),
    ]);
  } catch {
    return { texto: '' };
  } finally {
    clearTimeout(alarme);
    await worker?.terminate();
  }
}
