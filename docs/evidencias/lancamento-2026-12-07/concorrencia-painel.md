# Navegação concorrente do operador — vermelho/verde real

A repetição do navegador falhou após71verificações/16capturas, ao clicar Novo
operador: o nó existiu, foi removido e a operação expirou. Investigação confirmou
defeito: depois do login, a lista inicial e a navegação escolhida pelo operador
corriam em paralelo. A resposta mais lenta podia sobrescrever a tela mais nova.

Reprodução determinística em `infra/validar-concorrencia-painel-local.mjs`:
login e duas consultas reais ao PostgreSQL sintético pelo servidor HTTPS. O
ensaio segura apenas a entrega da resposta real200 da lista inicial, abre
Operadores e então libera essa resposta. Nenhum JSON/status foi simulado.
Antes do corretivo, a asserção falhou: zero títulos Operadores após a resposta
tardia. A falha geral permanece em `navegador/rodada-corrida-operador.json`.

Correção: cada navegação tem geração e só a geração atual com sessão pode
desenhar lista, operadores, direitos, ficha ou trilha. Retorno à entrada invalida
leituras pendentes. O ensaio repetido passou e abriu o modal Novo operador após
liberar a resposta antiga. Não foi aumentado timeout nem introduzida espera
arbitrária para esconder a corrida.

Reprodução: com `infra/servidor-qa-local.mjs` e o operador sintético preparado,
execute `node infra/validar-concorrencia-painel-local.mjs --playwright=<index.mjs>
--chromium=<executavel>`. Só acessa `https://localhost:3187`. A opção que aceita o
certificado de teste vale somente para esse navegador do laboratório; não muda
CA/verificação de produção. O teste não cria ou remove operador.
