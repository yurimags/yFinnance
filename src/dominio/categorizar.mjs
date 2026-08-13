/**
 * categorizar.mjs — escolhe a categoria de um lançamento vindo do assistente.
 *
 * A ordem das quatro fontes é a coisa que mais importa neste arquivo, e ela
 * não é arbitrária: vai da mais específica e mais barata para a mais genérica.
 *
 *   1. o que EU já corrigi  (`categorizacao_aprendida`, casamento exato)
 *   2. o que EU já corrigi  (casamento por prefixo/contido)
 *   3. o meu próprio HISTÓRICO de lançamentos com descrição parecida
 *   4. a lista de palavras-chave deste arquivo
 *
 * As três primeiras são MINHAS: saem do meu banco, do meu jeito de gastar. A
 * quarta é um palpite genérico, e é a única que pode estar errada por motivo
 * cultural ("Padaria" é Alimentação aqui e poderia ser outra coisa noutro
 * plano de contas). Por isso ela é a última, e é a que devolve a menor
 * confiança.
 *
 * Nenhuma delas usa rede. A leitura por IA, quando ligada, entra ANTES disto
 * e só preenche o texto — a categoria continua saindo daqui, porque é aqui que
 * está o que eu já decidi antes.
 */
import { normalizar } from './interpretar.mjs';
import { agoraISO } from '../core/datas.mjs';

/**
 * Palavras-chave → nome da categoria no plano de contas.
 *
 * O alvo é o NOME, nunca o id: os ids saem do seed e mudam de instalação para
 * instalação. Se o nome não existir neste banco, a regra simplesmente não
 * casa — que é melhor do que apontar para um id de outra categoria.
 *
 * A lista é curta de propósito. Ela não tenta cobrir o mundo: cobre o que se
 * digita num app de mensagem correndo, e o resto o histórico resolve melhor.
 */
export const PALAVRAS = [
  [['uber', '99', '99pop', 'cabify', 'indriver', 'taxi'], 'Aplicativo de transporte'],
  [['ipiranga', 'shell', 'petrobras', 'gasolina', 'etanol', 'combustivel', 'posto'], 'Combustível'],
  [['estacionamento', 'zona azul', 'parking'], 'Estacionamento'],
  [['metro', 'onibus', 'bilhete unico', 'passagem', 'brt', 'trem'], 'Transporte público'],

  [['mercado', 'supermercado', 'carrefour', 'assai', 'atacadao', 'pao de acucar', 'extra', 'hortifruti', 'sacolao'], 'Mercado'],
  [['ifood', 'rappi', 'delivery', 'zedelivery'], 'Delivery'],
  [['padaria', 'panificadora', 'feira'], 'Padaria / Feira'],
  [['restaurante', 'almoco', 'jantar', 'churrascaria', 'pizzaria', 'burger', 'mc donalds', 'mcdonalds', 'subway', 'outback'], 'Restaurante'],
  [['cafe', 'starbucks', 'cafeteria', 'lanche', 'lanchonete'], 'Café / Lanche'],

  [['aluguel'], 'Aluguel'],
  [['condominio'], 'Condomínio'],
  [['energia', 'luz', 'enel', 'cemig', 'copel', 'light', 'cpfl'], 'Energia'],
  [['agua', 'sabesp', 'sanepar', 'cedae', 'copasa'], 'Água'],
  [['internet', 'vivo fibra', 'claro net', 'net virtua', 'oi fibra'], 'Internet'],
  [['gas', 'comgas', 'ultragaz'], 'Gás'],
  [['iptu'], 'IPTU'],

  [['farmacia', 'drogaria', 'droga raia', 'drogasil', 'pague menos', 'remedio'], 'Farmácia'],
  [['academia', 'smartfit', 'smart fit', 'gympass', 'crossfit'], 'Academia'],
  [['dentista', 'odonto'], 'Dentista'],
  [['consulta', 'exame', 'laboratorio', 'clinica', 'hospital'], 'Consulta / Exame'],
  [['terapia', 'psicologa', 'psicologo', 'psiquiatra'], 'Terapia'],
  [['unimed', 'amil', 'bradesco saude', 'sulamerica saude', 'plano de saude'], 'Plano de saúde'],

  [['netflix', 'spotify', 'disney', 'hbo', 'max', 'prime video', 'globoplay', 'deezer', 'youtube premium'], 'Streaming'],
  [['cinema', 'cinemark', 'show', 'ingresso', 'teatro'], 'Cinema / Show'],
  [['bar', 'boteco', 'cervejaria', 'pub'], 'Bar'],
  [['viagem', 'hotel', 'airbnb', 'booking', 'latam', 'gol', 'azul linhas', 'passagem aerea'], 'Viagem'],

  [['icloud', 'google one', 'dropbox', 'chatgpt', 'openai', 'claude', 'anthropic', 'github', 'notion', 'figma', 'adobe', 'microsoft 365', 'office 365', 'cursor'], 'Assinaturas e software'],

  [['amazon', 'mercado livre', 'mercadolivre', 'shopee', 'aliexpress', 'magalu', 'americanas', 'shein'], 'Compras online'],
  [['barbearia', 'cabeleireiro', 'salao', 'manicure', 'estetica'], 'Cuidados pessoais'],
  [['renner', 'zara', 'riachuelo', 'cea', 'nike', 'adidas', 'roupa', 'calcado'], 'Vestuário'],
  [['presente', 'aniversario'], 'Presentes'],

  [['petshop', 'pet shop', 'veterinario', 'racao'], 'Pets'],
  [['faculdade', 'curso', 'mensalidade escolar', 'escola', 'udemy', 'alura'], 'Educação'],

  [['tarifa', 'cesta de servicos', 'manutencao de conta'], 'Tarifa bancária'],
  [['juros', 'multa', 'mora'], 'Juros e multa'],
  [['anuidade'], 'Anuidade de cartão'],
  [['iof'], 'IOF'],

  [['salario', 'pagamento salario', 'holerite', 'folha'], 'Salário'],
  [['freela', 'freelance', 'nota fiscal', 'pj'], 'Freelance / PJ'],
  [['reembolso'], 'Reembolso'],
  [['rendimento', 'dividendo', 'juros sobre capital', 'cdb', 'tesouro'], 'Rendimentos'],
];

/** Categorias ativas, indexadas por nome normalizado. */
function porNome(db) {
  const mapa = new Map();
  for (const c of db.prepare('SELECT categoria_id, nome, tipo FROM categorias WHERE arquivada = 0').all()) {
    mapa.set(normalizar(c.nome), c);
  }
  return mapa;
}

/**
 * Categoria a partir do que eu já corrigi antes.
 *
 * O casamento por "contido" prefere o termo MAIS LONGO. Sem isso, um termo
 * curto aprendido cedo ("bar") sequestraria tudo o que o contém ("barbearia"),
 * e a memória ficaria pior quanto mais eu a usasse.
 */
function daMemoria(db, termo) {
  const exato = db.prepare('SELECT categoria_id FROM categorizacao_aprendida WHERE termo = ?').get(termo);
  if (exato) return { categoriaId: exato.categoria_id, motivo: 'aprendido', confianca: 95 };

  let melhor = null;
  for (const r of db.prepare('SELECT termo, categoria_id, acertos FROM categorizacao_aprendida').all()) {
    if (r.termo.length < 3 || !termo.includes(r.termo)) continue;
    if (!melhor || r.termo.length > melhor.termo.length) melhor = r;
  }
  return melhor ? { categoriaId: melhor.categoria_id, motivo: 'aprendido', confianca: 85 } : null;
}

/**
 * Categoria a partir do meu histórico.
 *
 * A consulta traz candidatos por LIKE na primeira palavra e o casamento fino é
 * feito em JS, com o mesmo `normalizar` do resto do assistente. Fazer o
 * casamento inteiro no SQL exigiria replicar a normalização em SQL — uma
 * segunda implementação da mesma regra, que é a forma clássica de as duas
 * divergirem depois.
 */
/**
 * Casa PALAVRA, não pedaço de palavra.
 *
 * ⚠️ Isto foi escrito depois de um erro observado em dado real: com
 * `alvo.includes('mercado')`, a mensagem "mercado 45,90" casava com o
 * histórico de `MERCADOLIVRE*4PRODUTO` e herdava *Compras online* — uma
 * categoria plausível, vinda de uma loja que não tem nada a ver com o
 * supermercado da esquina. Substring é generoso demais para casar
 * estabelecimento.
 *
 * A folga de dois caracteres cobre plural e flexão ("mercados", "padarias")
 * sem abrir espaço para outra palavra inteira grudada.
 */
function casaPalavra(alvo, termo) {
  for (const palavra of alvo.split(' ')) {
    if (palavra === termo) return true;
    if (palavra.startsWith(termo) && palavra.length - termo.length <= 2) return true;
  }
  return false;
}

function doHistorico(db, termo) {
  const primeira = termo.split(' ').find((p) => p.length >= 3);
  if (!primeira) return null;

  const candidatos = db.prepare(
    `SELECT categoria_id, descricao, descricao_original
       FROM transacoes
      WHERE categoria_id IS NOT NULL
        AND (lower(descricao) LIKE '%' || ? || '%' OR lower(descricao_original) LIKE '%' || ? || '%')
      ORDER BY data DESC
      LIMIT 200`,
  ).all(primeira, primeira);

  const contagem = new Map();
  for (const t of candidatos) {
    const alvo = `${normalizar(t.descricao)} ${normalizar(t.descricao_original)}`;
    if (!casaPalavra(alvo, primeira)) continue;
    contagem.set(t.categoria_id, (contagem.get(t.categoria_id) ?? 0) + 1);
  }
  if (contagem.size === 0) return null;

  const [categoriaId, n] = [...contagem.entries()].sort((a, b) => b[1] - a[1])[0];
  const total = [...contagem.values()].reduce((a, b) => a + b, 0);
  // Uma única ocorrência não é histórico, é coincidência: exige duas, ou que a
  // categoria domine o que se achou.
  if (n < 2 && total > 1) return null;
  return { categoriaId, motivo: 'historico', confianca: n >= 3 ? 80 : 70, amostra: n };
}

function dasPalavras(db, termo) {
  const nomes = porNome(db);
  let melhor = null;
  for (const [chaves, nomeCategoria] of PALAVRAS) {
    for (const chave of chaves) {
      if (!termo.includes(chave)) continue;
      if (melhor && chave.length <= melhor.chave.length) continue;
      const cat = nomes.get(normalizar(nomeCategoria));
      if (cat) melhor = { chave, categoriaId: cat.categoria_id };
    }
  }
  return melhor ? { categoriaId: melhor.categoriaId, motivo: 'palavra-chave', confianca: 60 } : null;
}

/**
 * Escolhe a categoria. Devolve `null` quando nenhuma fonte tem opinião — e
 * `null` aqui é resposta legítima: melhor "Sem categoria" na caixa de entrada,
 * que eu conserto em dois cliques, do que um palpite que entra no relatório
 * como se fosse decisão minha.
 */
export function categorizar(db, { termo, sentido = 'saida' } = {}) {
  const t = normalizar(termo);
  if (!t) return null;

  const escolha = daMemoria(db, t) ?? doHistorico(db, t) ?? dasPalavras(db, t);
  if (!escolha) return null;

  // Uma categoria de receita num lançamento de saída (ou o contrário) é sinal
  // de que a fonte casou pela palavra errada — "venda" está nas receitas e
  // aparece em "loja de conveniência". Recusar é mais barato que corrigir
  // depois num relatório.
  const cat = db.prepare('SELECT tipo FROM categorias WHERE categoria_id = ?').get(escolha.categoriaId);
  if (!cat) return null;
  const esperado = sentido === 'entrada' ? 'receita' : 'despesa';
  if (cat.tipo !== esperado && cat.tipo !== 'investimento') return null;

  return escolha;
}

/**
 * Grava a correção. É chamada quando eu confirmo um lançamento da caixa de
 * entrada com categoria — inclusive quando a categoria veio do palpite e eu
 * concordei, porque concordar também é informação.
 */
export function aprender(db, { termo, categoriaId }) {
  const t = normalizar(termo);
  if (!t || t.length < 3 || !Number.isInteger(Number(categoriaId))) return false;

  db.prepare(
    `INSERT INTO categorizacao_aprendida (termo, categoria_id, acertos, atualizado_em)
     VALUES (?, ?, 1, ?)
     ON CONFLICT (termo) DO UPDATE SET
       -- Trocar de categoria ZERA a contagem, em vez de somar: se eu mudei de
       -- ideia, o histórico de acertos da categoria antiga não é mérito da
       -- nova, e mantê-lo faria a decisão velha pesar contra a recente.
       acertos = CASE WHEN categoria_id = excluded.categoria_id THEN acertos + 1 ELSE 1 END,
       categoria_id = excluded.categoria_id,
       atualizado_em = excluded.atualizado_em`,
  ).run(t, Number(categoriaId), agoraISO());
  return true;
}

/** Tudo o que o assistente já aprendeu, para a tela de ajustes. */
export function listarAprendido(db) {
  return db.prepare(
    `SELECT a.termo, a.categoria_id, a.acertos, a.atualizado_em, c.nome AS categoria_nome
       FROM categorizacao_aprendida a
       JOIN categorias c ON c.categoria_id = a.categoria_id
      ORDER BY a.acertos DESC, a.termo`,
  ).all();
}

export function esquecer(db, termo) {
  const r = db.prepare('DELETE FROM categorizacao_aprendida WHERE termo = ?').run(normalizar(termo));
  return { removidos: Number(r.changes) };
}
