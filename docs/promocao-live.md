# Promoção para LIVE — o checklist humano

## Operação atual na Netlify

Desde 15/12/2026, [produção](https://yfinnance.ytech.app.br) e [homologação](https://yfinnance-hml.ytech.app.br) usam projetos separados na Netlify. O registro vigente da revisão, dos artefatos, dos webhooks, das evidências e da reversão está na [estabilização de 15/12](ESTABILIZACAO-2026-12-15.md). Os procedimentos Vercel abaixo documentam a publicação anterior.

## Histórico de publicação com cadastro na Vercel

O cadastro do ADR-0068 usa Stripe Checkout e o mesmo domínio para todos
os assinantes. Para este fluxo, configure `YF_URL_CADASTRO` nos dois ambientes.
Em 03/12/2026, foi confirmado que Preview e produção acessavam o mesmo
registro. A migration 002 aplicada durante a configuração do Preview fez
o deploy antigo de produção recusar a inicialização. A publicação da
versão compatível restaurou a saúde e o painel do domínio oficial.
Antes de habilitar o Checkout live, vincule Production ao banco próprio e
confirme que uma conta sintética do Preview fica fora desse registro.

A origem do Preview do Stripe é `https://yfinnance-stripe-preview.vercel.app`.
O Vercel exige um plano que permita uso comercial antes de ativar a oferta
em produção.

1. Confirme os bancos e as chaves restritas de cada ambiente. Configure
   `STRIPE_PRICE_ID` e `STRIPE_WEBHOOK_SECRET` próprios de teste e de live.
2. Faça o resguardo do registro de produção e aplique a migration
   `002-cortesia-de-licenca.sql` pelo executor normal. Verifique o operador
   em `/admin` com credenciais próprias de produção.
3. Aponte o webhook live para `/api/stripe/webhook` na origem de produção.
   Inscreva os tipos em `TIPOS_TRATADOS` de `src/integracoes/stripe.mjs` e
   valide uma entrega assinada e o catálogo. O fluxo usa Checkout hospedado
   com teste de 14 dias sem cartão e portal de cobrança do Stripe.
4. Ative `STRIPE_AUTOMATIC_TAX` após a habilitação no Stripe e a confirmação
   dos registros aplicáveis. A decisão temporária é manter o cálculo desligado.

Valide o cadastro completo no sandbox e confira o ambiente live com
consultas de leitura e evento sem efeito. Mantenha a produção comercial
desativada até esses requisitos estarem confirmados.


> **Este documento é o entregável final do projeto.** Depois da Fase L não há
> outro prompt para carregá-lo adiante: **é aqui que ele vive.**
>
> Nada aqui é executável por um agente. Cada item exige conta real, cartão real,
> DNS real ou uma máquina que este repositório não tem — e vários deles gastam
> dinheiro de verdade ou destroem dado de verdade se feitos fora de ordem.
>
> Consolida a §8.3 do `PROMPT-SAAS-FASE-H.md` mais o que as Fases I, J, K e L
> acrescentaram, e mais os itens da §4.C e §4.D do `PROMPT-SAAS-FASE-L.md` — que
> não somem só porque nenhum agente os alcança.

---

## 0. Antes de qualquer coisa: as regras que não mudam em produção

⛔ **São QUATRO as operações capazes de destruir dado de cliente sem volta.**
Elas aparecem várias vezes neste checklist, e em produção não há desfazer:

| operação | alcance | proteção |
|---|---|---|
| `restaurarTenant` | um assinante | confere, **depois** copia — nunca invertido |
| `varrerRetencao(…, { aplicar: true })` | **N** assinantes numa chamada | modo seco é o default |
| `DELETE /api/assinante` | o assinante da requisição | exige confirmação por texto |
| `npm run assinante:excluir` | **um** assinante nomeado, ignorando a retenção | seco por default, exige `--confirmar` |

⚠️ **Use sempre `--` antes de `--aplicar`.** Sem ele o npm engole a flag em
silêncio e o comando cai em modo seco **sem avisar** — medido na Fase H,
`ADR-0050 §3`. O perigo não é o comando destruir demais; é você achar que
aplicou quando não aplicou.

⚠️ **Rode sempre o modo seco primeiro, e guarde a saída.** Para
`assinante:excluir`, a saída em seco **é** o registro do chamado: não sobra
registro nenhum dentro do app depois da exclusão (`ADR-0048 §3`).

⛔ **O conector Stripe desta máquina está em LIVE, e só** (medido na Fase D:
uma conta, `acct_1U5DPo2MxD6YAe57`, `livemode: true`). Criar produto, preço e
Payment Link de **teste** é passo humano no Dashboard. Nenhum agente escreve na
conta.

---

## 1. Stripe e a venda

- [ ] tudo do repositório verde em **test mode** antes de tocar em live
- [ ] chaves live **em ambiente**, nunca versionadas
- [ ] endpoint de webhook live registrado, com **secret próprio**
- [ ] **Payment Link** criado no painel, em modo assinatura — a venda não sai do
      app (`ADR-0045 §2`). O e-mail que ele coleta é o que o cliente vai usar
      para criar a conta
- [ ] `STRIPE_PRICE_ID` e o preço vêm do **ambiente**; não entram no código
- [ ] uma assinatura real de ponta a ponta, com **cartão do próprio dono**,
      cancelada em seguida. É o único passo que prova que o `whsec_` está certo
- [ ] abrir o **portal de cobrança** por `POST /api/cobranca/portal` com a conta
      real, e conferir que ele abre **também com a assinatura vencida**
- [ ] uma rotação de segredo de webhook ensaiada em test mode: os quatro passos
      do `.env.example`, com o passo 4 efetivamente concluído
- [ ] ⚠️ **não confie no redirect do checkout como prova de pagamento.** Quem
      decide é o webhook

## 2. Rede, DNS e domínio

- [ ] `YF_DOMINIO_ASSINANTES` declarada **e presente em `YF_HOSTS`**
- [ ] **DNS curinga e certificado curinga** para o subdomínio por assinante
- [ ] conferir que o assinante consegue **criar a conta** no subdomínio dele com
      o e-mail da assinatura, e que **outro e-mail leva 403**
- [ ] conferir que a lista de saídas de rede em produção continua sendo **três**
      (`api.anthropic.com`, `api.stripe.com`, `api.telegram.org`). Uma quarta
      exige ADR

## 3. Deploy, migração e a frota

- [ ] `npm run migrar:frota` executado num deploy real, com a **saída guardada**
- [ ] ⚠️ **a migration 014 (remoção da Pluggy) precisa alcançar todo assinante.**
      É a razão de `migrar:frota` ser obrigatório no próximo deploy hospedado,
      e não apenas recomendado (`ADR-0054`)
- [ ] `npm run assinantes:contar` rodado, e `diretoriosOrfaos` conferido **vazio**
- [ ] ⛔ conferir que `migrar:frota`, `retencao:varrer` e `assinante:excluir`
      **não** estão no entrypoint do container
- [ ] ⛔ **um processo por volume.** Duas réplicas servindo o mesmo volume
      corrompem o banco, e é invariante do produto, não limitação temporária —
      `ADR-0056 §1` lista os quatro lugares que quebram

## 4. Backup e restauração

- [ ] **restauração de backup testada depois de haver cliente real**, com o
      serviço **parado**, e o `pre-restauracao-*.db` conferido
- [ ] ⛔ nunca inverter a ordem de `restaurarTenant`: confere, **depois** copia

## 5. Retenção e os 90 dias

- [ ] exportação de retenção testada com uma conta **cancelada de verdade**
- [ ] `npm run retencao:varrer` rodado em **SECO** num deploy real, com a saída
      guardada, ANTES de qualquer `--aplicar`
- [ ] **o cron do host configurado** para `retencao:varrer -- --aplicar`, e a
      primeira execução conferida à mão
- [ ] ⚠️ **volte a conferir esse cron periodicamente.** Nada no app avisa se ele
      nunca foi criado, e isso é **decisão**, não lacuna: um alarme de verdade é
      um agendador com outro nome, e agendador dentro do processo está proibido
      (`ADR-0047 §1`, `ADR-0056 §3`). Este item do checklist **é** o controle
- [ ] `DELETE /api/assinante` exercitado numa conta de teste real, e conferido
      que o diretório **sumiu do volume**
- [ ] `npm run assinante:excluir` rodado em **SECO** contra um tenant de teste
      real, com a saída guardada. Conferir que a saída **não traz e-mail** e que
      ela basta sozinha para virar registro de chamado

## 6. Vazamento de informação — conferir no deploy, não só na suíte

Tudo abaixo tem portão automatizado neste repositório. O que o portão **não**
tem é o seu volume, o seu proxy reverso e o seu `NODE_ENV`.

- [ ] **`GET /api/estado` conferido num deploy hospedado real**, e os dois campos
      de caminho (`banco.caminho`, `backups.diretorio`) confirmados **`null`**
- [ ] ⚠️ e conferir que `ambiente.node` / `ambiente.plataforma` **continuam
      saindo** — é a única rota que pode expor infraestrutura, é deliberado, e
      está cravado em `EXPOEM_INFRAESTRUTURA` (`ADR-0055 §1`). Se você decidir
      que a versão do Node não deve ir para o assinante, **mude a política e o
      portão juntos**; não a esconda só na resposta
- [ ] **provocar um erro de disco numa rota**, num deploy real, e conferir que o
      corpo da resposta NÃO traz caminho — **e que o log do servidor traz**. A
      correção move a informação; se ela sumir dos dois lados, a operação ficou
      cega e ninguém percebe até precisar
- [ ] **provocar erro de disco na RESOLUÇÃO DE TENANT** — desmontar o volume, ou
      tirar permissão do diretório de um assinante — e conferir que a resposta é
      **500** e não 404, e que o log sai como `ERRO` e não como `AVISO`. Um 404
      ali é ruído normal do serviço, e é assim que falha de infraestrutura some
      do painel (`ADR-0049 §2`)
- [ ] conferir que nenhum log de produção traz **e-mail de cliente** nem PII

## 7. Dimensionamento — o que nunca foi medido em Linux

⛔ **Cinco fases seguidas sem ambiente.** `docker ps` nesta máquina responde
*"failed to connect to the docker API at npipe:…"*, e o número de descritores
que existe hoje é de **Windows**, que não serve para dimensionar container.

- [ ] **`node infra/medir-frota.mjs 50` rodado no CONTAINER**, em Linux, e o
      `por assinante aberto (descritor)` comparado ao `ulimit -n` de lá
      (`ADR-0049 §5`)
- [ ] só **depois** desse número, decidir a política de despejo de assinante
      ocioso. ⛔ **Não crie a política sem o número de Linux** — o cache de
      bancos abertos é por processo, e um limite chutado ou derruba cliente ativo
      ou não protege nada
- [ ] `docker build` feito e o container de pé, com o **entrypoint conferido**.
      `tests/deploy.test.mjs` lê o texto do arquivo; ele não constrói imagem, e
      não pode (`ADR-0055` e §4.A item A4 do prompt da Fase L)

## 8. As três validações que dependem de dado real do Nubank

Nenhum agente fecha estas — exigem um extrato ou uma fatura real, conferidos por
uma pessoa. Estão marcadas com `TODO(validar)` no código e listadas no README.

- [ ] **o centavo residual do parcelamento** vai na primeira ou na última
      parcela? O app assume a última. Impacto: 1 centavo numa parcela; a soma
      total já é exata (`money.mjs`, `ADR-0004`)
- [ ] **o PDF de fatura omite o ano** nos lançamentos? Em que casos? Mitigado: o
      ano é derivado do mês de referência e a tela avisa quando derivou
      (`pdf-fatura.mjs`)
- [ ] ⚠️ **a descrição traz identificador que muda entre exportações** do mesmo
      período — id de transação, hora, sufixo de terminal? **É o de maior
      impacto dos três**: se trouxer e não estiver na lista de sufixos voláteis,
      a mesma compra vira duas (`dedupe.mjs`). Ficou quatro fases sem linha no
      README; entrou na Fase L
- [ ] o **layout do CSV** de extrato e de fatura: não tem marcador porque o app
      não adivinha — ele pergunta e salva como perfil. Confira o perfil que você
      salvou depois da primeira importação real

## 9. Rollback

- [ ] **plano de rollback escrito**: como desligar a venda (o Payment Link) sem
      derrubar quem já pagou
- [ ] conferir que desligar a venda **não** cancela assinatura existente nem
      bloqueia o acesso de quem está em dia

---

## O que este checklist deliberadamente NÃO manda fazer

- **não instale dependência NPM** — `dependencies` e `devDependencies` vazios são
  Definition of Done, e valem em produção;
- **não implemente agendador dentro do processo**, nem para o alarme de retenção
  (`ADR-0056 §3`);
- **não crie política de despejo sem o número de Linux** (§7);
- **não normalize identificador de tenant** — recuse. Não vale para o header
  `Host`, insensível a caixa por especificação;
- **não escreva na conta Stripe live** a partir de ferramenta automatizada, nem
  Payment Link.
