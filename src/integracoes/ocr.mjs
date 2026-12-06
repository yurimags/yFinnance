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

async function abrirPdf(bytes) {
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  return getDocument({
    data: Uint8Array.from(bytes), useSystemFonts: true, isEvalSupported: false,
    maxImageSize: 16_000_000, disableFontFace: true, useWasm: false,
  });
}

export async function lerTextoPdf(bytes) {
  const tarefa = await abrirPdf(bytes);
  try {
    const pdf = await tarefa.promise;
    if (pdf.numPages > 60) return { limite: true, paginas: [] };
    const paginas = [];
    for (let numero = 1; numero <= pdf.numPages; numero += 1) {
      const pagina = await pdf.getPage(numero);
      const { items } = await pagina.getTextContent();
      const linhas = [];
      let linha = [];
      let altura;
      for (const item of items) {
        if (!('str' in item)) continue;
        const y = item.transform[5];
        if (linha.length && Math.abs(altura - y) > 2) {
          linhas.push(linha.join(' ').trim());
          linha = [];
        }
        if (item.str.trim()) linha.push(item.str.trim());
        altura = y;
        if (item.hasEOL && linha.length) {
          linhas.push(linha.join(' ').trim());
          linha = [];
        }
      }
      if (linha.length) linhas.push(linha.join(' ').trim());
      paginas.push({ numero, linhas });
      pagina.cleanup();
    }
    return { paginas };
  } finally {
    await tarefa.destroy();
  }
}

async function pdfEmTexto(bytes, worker, somentePaginas) {
  const tarefa = await abrirPdf(bytes);
  try {
    const pdf = await tarefa.promise;
    const numeros = somentePaginas ?? Array.from({ length: pdf.numPages }, (_, i) => i + 1);
    if (numeros.length > MAX_PAGINAS) return { texto: '', limite: true };
    const textos = [];
    for (const n of numeros) {
      const pagina = await pdf.getPage(n);
      const natural = pagina.getViewport({ scale: 1 });
      const viewport = pagina.getViewport({
        scale: Math.min(2.5, Math.sqrt(MAX_PIXELS / (natural.width * natural.height))),
      });
      const { canvas, context } = pdf.canvasFactory.create(Math.ceil(viewport.width), Math.ceil(viewport.height));
      try {
        await pagina.render({ canvas, canvasContext: context, viewport }).promise;
        textos.push({ numero: n, texto: await reconhecer(canvas.toBuffer('image/png'), worker) });
      } finally {
        pdf.canvasFactory.destroy({ canvas, context });
        pagina.cleanup();
      }
    }
    return { texto: textos.map((p) => p.texto).join('\n'), paginas: textos };
  } finally {
    await tarefa.destroy();
  }
}

export async function lerOCR(bytes, { pdf = false, somentePaginas = null } = {}) {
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
        return pdf ? pdfEmTexto(bytes, worker, somentePaginas) : { texto: await reconhecer(bytes, worker) };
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
