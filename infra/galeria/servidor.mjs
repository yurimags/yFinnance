/** Galeria local: arquivos reais, dados inventados e nenhuma mutação. */
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const DIR = path.dirname(fileURLToPath(import.meta.url));
const WEB = path.resolve(DIR, '../../src/web');
const mime = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.svg': 'image/svg+xml', '.woff2': 'font/woff2', '.webmanifest': 'application/manifest+json', '.png': 'image/png' };
const rotas = {
  '/api/auth/estado': 'auth-estado', '/api/auth/eu': 'auth-eu', '/api/estado': 'estado', '/api/contas': 'contas', '/api/categorias': 'categorias', '/api/categorias/sugerir': 'categoria-sugerir',
  '/api/transacoes': 'transacoes', '/api/transacoes/totais': 'totais', '/api/orcamentos': 'orcamentos',
  '/api/orcamentos/alertas': 'alertas', '/api/assinaturas': 'assinaturas', '/api/assistente': 'assistente',
  '/api/entrada': 'entrada', '/api/entrada/resumo': 'entrada-resumo', '/api/fluxo': 'fluxo',
  '/api/relatorios/por_categoria': 'relatorio-categorias', '/api/relatorios/receita_para_categoria': 'relatorio-receita',
  '/api/relatorios/serie_temporal': 'relatorio-serie',
  '/api/relatorios/essencial_discricionario': 'relatorio-essencial', '/api/relatorios/comparativo': 'relatorio-comparativo',
  '/api/relatorios/contrapartes': 'relatorio-contrapartes', '/api/relatorios/dia_da_semana': 'relatorio-dias',
};
const vazios = {
  '/api/transacoes/meses': { meses: ['2026-11'] }, '/api/transacoes/sugestoes': { sugestoes: [] },
  '/api/assinaturas/projecao': { projecoes: [] }, '/api/assinaturas/nao-cadastradas': { candidatas: [] },
  '/api/parcelamentos': { parcelamentos: [] }, '/api/faturas': { faturas: [] },
  '/api/importar/arquivos': { arquivos: [] }, '/api/importar/lotes': { lotes: [] }, '/api/auditoria': { registros: [] },
};
function mapaArquivos() {
  const mapa = new Map();
  const ler = (dir, prefixo) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      if (e.isDirectory()) { if (['fontes','vendor'].includes(e.name)) ler(path.join(dir,e.name),`${prefixo}${e.name}/`); continue; }
      if (mime[path.extname(e.name)]) mapa.set(`${prefixo}${e.name}`, path.join(dir,e.name));
    }
  };
  ler(WEB, '/'); ler(DIR, '/galeria/');
  mapa.set('/', path.join(WEB,'index.html'));
  return mapa;
}
export async function criarGaleria({ porta = 8750 } = {}) {
  const arquivos = mapaArquivos();
  const servidor = http.createServer((req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1');
    const enviar = (status, dados) => { res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }); res.end(JSON.stringify(dados)); };
    if (!['GET','HEAD'].includes(req.method)) return enviar(405, { erro: 'A galeria é só de leitura. Nenhum dado foi alterado.' });
    if (url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/base') {
        const dados = (nome) => JSON.parse(fs.readFileSync(path.join(DIR, 'dados', `${nome}.json`), 'utf8'));
        const { configuracoes, banco, open_finance_disponivel = false } = dados('estado');
        const { contas, consolidado } = dados('contas');
        const { categorias, arvore } = dados('categorias');
        return enviar(200, {
          contas, consolidado, categorias, arvore, configuracoes, open_finance_disponivel,
          banco: { linhas: { transacoes: banco.linhas.transacoes } },
        });
      }
      let nome = rotas[url.pathname];
      if (url.pathname === '/api/auth/estado') {
        const modo = /(?:^|; )galeria-auth=(login|cadastro)(?:;|$)/.exec(req.headers.cookie ?? '')?.[1];
        if (modo) nome = `auth-estado-${modo}`;
      }
      if (nome) {
        const arquivo = path.join(DIR,'dados',`${nome}.json`);
        if (!fs.existsSync(arquivo)) return enviar(404, { erro: 'Exemplo ainda não disponível' });
        return enviar(200, JSON.parse(fs.readFileSync(arquivo,'utf8')));
      }
      if (Object.hasOwn(vazios,url.pathname)) return enviar(200,vazios[url.pathname]);
      return enviar(404, { erro: 'Esta leitura não tem exemplo na galeria' });
    }
    const arquivo = arquivos.get(url.pathname);
    if (!arquivo) return enviar(404, { erro: 'Arquivo não encontrado' });
    const cabecalhos = { 'Content-Type': mime[path.extname(arquivo)], 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'self'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self' data:; connect-src 'self'; object-src 'none'; base-uri 'self'" };
    if (['/','/index.html'].includes(url.pathname)) {
      const modo = url.searchParams.get('auth');
      cabecalhos['Set-Cookie'] = `galeria-auth=${['login','cadastro'].includes(modo) ? modo : ''}; Path=/; HttpOnly; SameSite=Strict`;
    }
    res.writeHead(200,cabecalhos);
    res.end(req.method === 'HEAD' ? undefined : fs.readFileSync(arquivo));
  });
  await new Promise((resolve, reject) => { servidor.once('error',reject); servidor.listen(porta, '127.0.0.1',resolve); });
  return { servidor, fechar: () => new Promise((resolve,reject) => servidor.close((e) => e ? reject(e) : resolve())) };
}
if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const g = await criarGaleria();
  console.log(`Galeria: http://127.0.0.1:${g.servidor.address().port}/galeria/pecas.html`);
}
