import { createCanvas } from '@napi-rs/canvas';
import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { lerComprovante } from '../src/dominio/comprovantes.mjs';
import { conteudoDaImagem, esquemaDaResposta, validarLeitura } from '../src/integracoes/ia-comprovantes.mjs';

const MODELO_OPENROUTER = 'nvidia/nemotron-3.5-super-vl:free';
const MODELO_NVIDIA = 'nvidia/nemotron-3-nano-omni-30b-a3b-reasoning';

async function medirModelo(arquivo, { provedor, chave, modelo }) {
  if (!chave) return { estado: 'credencial_ausente' };
  const openrouter = provedor === 'openrouter';
  if (openrouter && !modelo.endsWith(':free')) return { estado: 'fora_da_faixa_gratuita' };
  const url = openrouter ? 'https://openrouter.ai/api/v1/chat/completions'
    : 'https://integrate.api.nvidia.com/v1/chat/completions';
  try {
    const resposta = await fetch(url, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(25_000),
      headers: { Authorization: 'Bearer ' + chave, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model: modelo, temperature: 0, max_tokens: openrouter ? 1024 : 2048,
        messages: [{ role: 'user', content: conteudoDaImagem(arquivo) }],
        ...(openrouter ? { response_format: esquemaDaResposta, provider: { require_parameters: true } } : { reasoning_budget: 512 }),
      }),
    });
    if (!resposta.ok) return { estado: 'http_' + resposta.status };
    const json = await resposta.json();
    const bruto = json.choices?.[0]?.message?.content;
    const lido = typeof bruto === 'string' && validarLeitura(JSON.parse(bruto.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')));
    return lido ? { estado: 'ok', leitura: lido, modelo: json.model, custo: json.usage?.cost } : { estado: 'saida_invalida' };
  } catch (erro) {
    return { estado: erro instanceof SyntaxError ? 'saida_invalida' : 'falha_api' };
  }
}

export const casos = [
  {
    nome: 'pix',
    linhas: ['COMPROVANTE PIX', 'Recebedor: Padaria Ipê', 'Data: 03/12/2026', 'Valor pago: R$ 28,70'],
    esperado: { valor_centavos: 2870, data: '2026-12-03', estabelecimento: 'Padaria Ipê' },
  },
  {
    nome: 'nota',
    linhas: ['NOTA FISCAL SINTÉTICA', 'Estabelecimento: Mercado Jequitibá', 'Data: 02/12/2026',
      'Subtotal: R$ 125,90', 'Desconto: R$ 5,00', 'Total pago: R$ 120,90', 'Troco: R$ 9,10'],
    esperado: { valor_centavos: 12090, data: '2026-12-02', estabelecimento: 'Mercado Jequitibá' },
  },
  {
    nome: 'invoice',
    linhas: ['INVOICE SINTÉTICA', 'Fornecedor: Oficina Arara', 'Data: 01/12/2026', 'Total a pagar: R$ 1.209,45'],
    esperado: { valor_centavos: 120945, data: '2026-12-01', estabelecimento: 'Oficina Arara' },
  },
  {
    nome: 'recibo-ilegivel',
    linhas: ['RECIBO SINTÉTICO', 'Estabelecimento: Livraria Jatobá', 'Data: 29/11/2026',
      'Subtotal: R$ 46,00', 'Total pago: █████'],
    esperado: { valor_centavos: null, data: '2026-11-29', estabelecimento: 'Livraria Jatobá' },
  },
];

export function imagem(linhas) {
  const canvas = createCanvas(860, 115 + 48 * linhas.length);
  const g = canvas.getContext('2d');
  g.fillStyle = '#fff';
  g.fillRect(0, 0, canvas.width, canvas.height);
  g.fillStyle = '#161616';
  g.font = 'bold 37px sans-serif';
  g.fillText(linhas[0], 40, 59);
  g.fillRect(40, 82, 780, 2);
  g.font = '30px sans-serif';
  linhas.slice(1).forEach((l, i) => g.fillText(l, 40, 126 + i * 48));
  g.font = '20px sans-serif';
  g.fillText('AMOSTRA SINTÉTICA · SEM VALOR FISCAL', 40, canvas.height - 22);
  return canvas;
}

function pdf(objetos) {
  const partes = [Buffer.from('%PDF-1.4\n')];
  const offsets = [];
  let bytes = partes[0].length;
  for (const [i, objeto] of objetos.entries()) {
    const parte = Buffer.concat([Buffer.from(`${i + 1} 0 obj\n`), Buffer.from(objeto, 'latin1'), Buffer.from('\nendobj\n')]);
    offsets.push(bytes);
    partes.push(parte);
    bytes += parte.length;
  }
  partes.push(Buffer.from(`xref\n0 ${offsets.length + 1}\n0000000000 65535 f \n`
    + offsets.map((o) => String(o).padStart(10, '0') + ' 00000 n \n').join('')
    + `trailer\n<< /Size ${offsets.length + 1} /Root 1 0 R >>\nstartxref\n${bytes}\n%%EOF\n`));
  return Buffer.concat(partes);
}

export function pdfFatura(somenteImagem = false) {
  const linhas = ['FATURA 12/2026', '03/12/2026 Mercado Ipe 21,40', '03/12/2026 Oficina Arara 97,80',
    '02/12/2026 Padaria Jatoba 15,20', 'Total da fatura 134,40'];
  const catalogo = '<< /Type /Catalog /Pages 2 0 R >>';
  const paginas = '<< /Type /Pages /Kids [3 0 R] /Count 1 >>';
  if (somenteImagem) {
    const fig = imagem(linhas);
    const jpeg = fig.toBuffer('image/jpeg');
    const comandos = 'q 430 0 0 ' + fig.height / 2 + ' 16 16 cm /Foto Do Q';
    return pdf([catalogo, paginas,
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 460 210] /Resources << /XObject << /Foto 5 0 R >> >> /Contents 4 0 R >>',
      `<< /Length ${comandos.length} >>\nstream\n${comandos}\nendstream`,
      Buffer.concat([Buffer.from(`<< /Type /XObject /Subtype /Image /Width ${fig.width} /Height ${fig.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`), jpeg, Buffer.from('\nendstream')]),
    ]);
  }
  const comandos = linhas.map((l, i) => `BT /F1 18 Tf 32 ${250 - i * 30} Td (${l}) Tj ET`).join('\n');
  return pdf([catalogo, paginas,
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 460 280] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>',
    `<< /Length ${comandos.length} >>\nstream\n${comandos}\nendstream`,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  ]);
}

function pontuar(lido, esperado) {
  const normal = (s) => typeof s === 'string'
    ? s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim()
    : s;
  return Object.fromEntries(Object.entries(esperado).map(([k, v]) => [k, Boolean(lido) && normal(lido[k]) === normal(v)]));
}

async function benchmark(destino) {
  await mkdir(destino, { recursive: true });
  for (const caso of casos) {
    const conteudo = imagem(caso.linhas).toBuffer('image/png');
    const arquivo = { conteudo, base64: conteudo.toString('base64'), tipoMime: 'image/png' };
    await writeFile(path.join(destino, caso.nome + '.png'), conteudo);
    for (const [provedor, chave, modelo] of [
      ['ocr'], ['openrouter', process.env.OPENROUTER_API_KEY, process.env.YF_OPENROUTER_MODELO || MODELO_OPENROUTER],
      ['nvidia', process.env.NVIDIA_API_KEY, MODELO_NVIDIA],
    ]) {
      const inicio = performance.now();
      const r = provedor === 'ocr'
        ? { estado: 'local', leitura: (await lerComprovante(arquivo)).previa }
        : await medirModelo(arquivo, { provedor, chave, modelo });
      console.log(JSON.stringify({ caso: caso.nome, provedor, ...r, ms: Math.round(performance.now() - inicio),
        acertos: r.leitura ? pontuar(r.leitura, caso.esperado) : null }));
    }
  }
  await writeFile(path.join(destino, 'fatura.pdf'), pdfFatura());
  await writeFile(path.join(destino, 'fatura-imagem.pdf'), pdfFatura(true));
}

if (process.argv[2]) await benchmark(process.argv[2]);
