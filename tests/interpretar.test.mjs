/**
 * interpretar.test.mjs — o parser do assistente.
 *
 * O módulo é puro e recebe `hoje` por parâmetro, então todo caso aqui é
 * determinístico: nenhum teste depende da hora em que a suíte roda. Um teste
 * de "ontem" que usa o relógio da máquina passa o dia inteiro e falha à
 * meia-noite, e essa é a pior forma de teste instável — a que só reprova
 * quando ninguém está olhando.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretar, normalizar } from '../src/dominio/interpretar.mjs';

const HOJE = '2026-08-12';
const ler = (frase) => interpretar(frase, { hoje: HOJE });

// ---------------------------------------------------------------------------
// Valor
// ---------------------------------------------------------------------------

test('lê as formas de escrever dinheiro que se usa num chat', () => {
  assert.equal(ler('Uber R$23').valorCentavos, -2300);
  assert.equal(ler('uber 23').valorCentavos, -2300);
  assert.equal(ler('mercado 145,90').valorCentavos, -14590);
  assert.equal(ler('mercado 145.90').valorCentavos, -14590);
  assert.equal(ler('aluguel 1.250,00').valorCentavos, -125000);
  assert.equal(ler('almoço 32 reais').valorCentavos, -3200);
  assert.equal(ler('R$ 1.234,56 conserto').valorCentavos, -123456);
});

test('N-3: decimal de uma casa não perde centavos, com e sem símbolo/unidade', () => {
  for(const frase of ['ifood 23.5','ifood 23.5 reais','ifood R$ 23.5','ifood 23,5'])assert.equal(ler(frase).valorCentavos,-2350,frase);
  assert.equal(ler('água 0.5').valorCentavos,-50);
  assert.equal(ler('aluguel 1.234,5').valorCentavos,-123450);
});

test('número monetário inválido não é cortado em um fragmento com confiança de dinheiro', () => {
  for(const numero of ['1,500','1,2345','23.4567','0.500','1.234,5678']) {
    for(const prefixo of ['', 'R$ '])assert.equal(ler(`mercado ${prefixo}${numero}`).valorCentavos,null,numero);
  }
});

/**
 * AUD-002 (A5-01, A11-02). Com "R$" na frente e sem ponto de milhar, a
 * primeira alternativa da regex casava só os três primeiros dígitos:
 * "R$ 1234,56" virava R$ 123,00, e "R$ 25000,00" virava R$ 250,00, com a
 * mesma confiança de uma leitura certa. É a forma que a IA devolve e a que
 * as pessoas digitam.
 */
test('AUD-002: "R$" sem ponto de milhar lê o número inteiro, e não os três primeiros dígitos', () => {
  assert.equal(ler('R$ 1234,56 mercado').valorCentavos, -123456);
  assert.equal(ler('R$ 25000,00 carro').valorCentavos, -2500000);
  assert.equal(ler('R$1000 aluguel').valorCentavos, -100000);
  assert.equal(ler('R$ 1234 conserto').valorCentavos, -123400);
  // Mesma causa, outra face: o ponto decimal depois de "R$" era cortado.
  assert.equal(ler('R$ 23.90 lanche').valorCentavos, -2390);
});

/**
 * Achado ao sondar os vizinhos da AUD-002, em 16/11/2026 (N-3 da triagem).
 * Milhar com ponto e SEM centavos não tinha padrão nenhum: "aluguel 1.250"
 * caía no último recurso e virava R$ 1,00, e "R$ 1.234" virava R$ 1,23.
 * Em português, ponto seguido de exatamente três dígitos é milhar.
 */
test('AUD-002: milhar com ponto e sem centavos é milhar, com ou sem "R$"', () => {
  assert.equal(ler('aluguel 1.250').valorCentavos, -125000);
  assert.equal(ler('R$ 1.234 conserto').valorCentavos, -123400);
  assert.equal(ler('carro 25.000').valorCentavos, -2500000);
  assert.equal(ler('apartamento 1.250.000').valorCentavos, -125000000);
  // Com um valor em vírgula na frase, é ele o dinheiro, e não o número pontuado.
  assert.equal(ler('pizza 40,00 tel 11.999.888').valorCentavos, -4000);
  // Dois dígitos depois do ponto continuam sendo centavos.
  assert.equal(ler('mercado 145.90').valorCentavos, -14590);
});

test('AUD-002: as formas com "R$" que já eram lidas certo continuam iguais', () => {
  assert.equal(ler('R$ 1.234,56 conserto').valorCentavos, -123456);
  assert.equal(ler('R$ 23 uber').valorCentavos, -2300);
  assert.equal(ler('R$ 23,90 lanche').valorCentavos, -2390);
  assert.equal(ler('R$ 999,99 celular').valorCentavos, -99999);
  assert.equal(ler('R$20 gasolina').valorCentavos, -2000);
  assert.equal(ler('20 gasolina').valorCentavos, -2000);
});

test('sem número reconhecível, o valor é NULO — nunca zero', () => {
  const r = ler('lembrar de pagar o condomínio');
  assert.equal(r.valorCentavos, null);
  assert.equal(r.confianca, 0);
});

test('"23.90" é vinte e três e noventa, não vinte e três mil', () => {
  // O ponto só é separador de milhar quando existe vírgula decimal junto.
  // Errar isto multiplica a despesa por mil e o erro passa despercebido.
  assert.equal(ler('padaria 23.90').valorCentavos, -2390);
  assert.equal(ler('carro 23.900,00').valorCentavos, -2390000);
});

test('o número da parcela não é confundido com o valor', () => {
  const r = ler('Mercado 120 em 3x');
  assert.equal(r.valorCentavos, -12000);
  assert.equal(r.parcelas, 3);
});

test('o número da data não é confundido com o valor', () => {
  const r = ler('05/08 aluguel 1.250,00');
  assert.equal(r.valorCentavos, -125000);
  assert.equal(r.data, '2026-08-05');
});

// ---------------------------------------------------------------------------
// Sentido
// ---------------------------------------------------------------------------

test('saída é o padrão; palavra de recebimento inverte o sinal', () => {
  assert.equal(ler('mercado 50').valorCentavos, -5000);
  assert.equal(ler('recebi 3000 de salário').valorCentavos, 300000);
  assert.equal(ler('reembolso 120').valorCentavos, 12000);
  assert.equal(ler('recebi 3000 de salário').sentido, 'entrada');
});

// ---------------------------------------------------------------------------
// Data
// ---------------------------------------------------------------------------

test('resolve data relativa contra o `hoje` recebido', () => {
  assert.equal(ler('ontem 30 padaria').data, '2026-08-11');
  assert.equal(ler('anteontem 30 padaria').data, '2026-08-10');
  assert.equal(ler('hoje 30 padaria').data, '2026-08-12');
  assert.equal(ler('amanhã 30 padaria').data, '2026-08-13');
});

test('sem data na mensagem, assume hoje E DIZ que assumiu', () => {
  const r = ler('café 8');
  assert.equal(r.data, HOJE);
  assert.equal(r.dataAssumida, true, 'a tela precisa poder marcar o campo como suposto');
  assert.equal(ler('ontem café 8').dataAssumida, false);
});

test('data absoluta com e sem ano', () => {
  assert.equal(ler('05/08 mercado 30').data, '2026-08-05');
  assert.equal(ler('05/08/2025 mercado 30').data, '2025-08-05');
  assert.equal(ler('dia 3 mercado 30').data, '2026-08-03');
  assert.equal(ler('dia 3 de janeiro mercado 30').data, '2026-01-03');
});

test('data impossível não derruba nem inventa: cai no padrão', () => {
  const r = ler('31/02 mercado 30');
  assert.equal(r.data, HOJE);
  assert.equal(r.valorCentavos, -3000);
});

// ---------------------------------------------------------------------------
// Método, parcelas e descrição
// ---------------------------------------------------------------------------

test('reconhece a forma de pagamento', () => {
  assert.equal(ler('pix 50 fulano').metodo, 'pix');
  assert.equal(ler('50 mercado no crédito').metodo, 'credito');
  assert.equal(ler('50 mercado no débito').metodo, 'debito');
  assert.equal(ler('50 em dinheiro').metodo, 'dinheiro');
  assert.equal(ler('boleto 50').metodo, 'boleto');
  assert.equal(ler('50 mercado').metodo, null);
});

test('parcelas só entre 2 e 60', () => {
  assert.equal(ler('tv 3000 em 12x').parcelas, 12);
  assert.equal(ler('tv 3000 em 1x').parcelas, 1, '1x é à vista, não parcelamento');
  assert.equal(ler('tv 3000 em 99x').parcelas, 1, 'fora da faixa, ignora em vez de aceitar absurdo');
});

test('a descrição é o que sobra, sem os campos já extraídos', () => {
  assert.equal(ler('gastei 45 no mercado').descricao, 'Mercado');
  assert.equal(ler('paguei 120 de energia ontem').descricao, 'Energia');
  assert.equal(ler('Uber R$23').descricao, 'Uber');
});

test('mensagem que vira só campos ainda tem descrição', () => {
  // Sem isto, `transacoes.criar` recusaria por descrição vazia e a mensagem
  // morreria como erro em vez de virar pendência editável.
  const r = ler('30');
  assert.ok(r.descricao.length > 0);
});

// ---------------------------------------------------------------------------
// Normalização
// ---------------------------------------------------------------------------

test('normalizar junta as grafias que o extrato usa para a mesma coisa', () => {
  assert.equal(normalizar('UBER   *TRIP 4471'), 'uber trip');
  assert.equal(normalizar('Uber* Trip'), 'uber trip');
  assert.equal(normalizar('açúcar'), 'acucar');
  assert.equal(normalizar('PADARIA SÃO JOÃO 12'), 'padaria sao joao');
});

test('a confiança sobe com o que foi LIDO, não com o tamanho da frase', () => {
  assert.equal(ler('bla bla bla bla bla').confianca, 0, 'texto longo sem valor não é confiança');
  assert.ok(ler('Uber 23').confianca >= 55, 'valor sozinho já vale a maior parte');
  assert.ok(ler('ontem 23,90 uber no crédito').confianca > ler('uber 23').confianca);
});

/**
 * Revisão final da AUD-002 (achado C1). O padrão de milhar sem centavos, posto
 * para ler "aluguel 1.250", passou a vencer o valor certo quando a frase traz
 * OUTRO número pontuado que não é dinheiro: quilometragem, agência, CEP, peso,
 * ano. Eram entradas que funcionavam antes.
 */
test('AUD-002: número pontuado que não é dinheiro não vence o valor da frase', () => {
  assert.equal(ler('pix 200 gasolina km 45.300').valorCentavos, -20000);
  assert.equal(ler('pix 300 deposito agencia 1.234').valorCentavos, -30000);
  assert.equal(ler('debito frete 25 cep 01.310-100').valorCentavos, -2500);
  assert.equal(ler('carne 80 2.500kg').valorCentavos, -8000);
  assert.equal(ler('ipva 900 de 2.026').valorCentavos, -90000);
});

test('AUD-002: com dois números candidatos a valor, a leitura NÃO é confiante o bastante para lançar sozinha', () => {
  // 80 é o piso do lançamento automático (`entrada.mjs`). Abaixo dele vira
  // pendência, e a pessoa confere o valor antes de gravar.
  for (const frase of ['pix 200 gasolina km 45.300', 'pix 300 deposito agencia 1.234', 'ipva 900 de 2.026']) {
    assert.ok(ler(frase).confianca < 80, `"${frase}" saiu com confiança ${ler(frase).confianca}`);
  }
  // Um número só continua confiante como antes.
  assert.ok(ler('pix aluguel 1.250').confianca >= 80);
  assert.ok(ler('pix 200 gasolina').confianca >= 80);
});

test('AUD-002: o milhar exige grupos de exatamente três dígitos', () => {
  // "1.0000" não é mil: é um número malformado, e não pode virar R$ 1.000,00.
  assert.notEqual(ler('teste 1.0000').valorCentavos, -100000);
  assert.equal(ler('apartamento 1.250.000').valorCentavos, -125000000);
});
