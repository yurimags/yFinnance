# Corrida entre atualização da base e novo modal

Data: 07/12/2026. Encontrada na prova de navegador do D7 após a gravação real
de duas compras iguais. O callback fechava a prévia antiga e aguardava
`atualizar()`. Durante a leitura da base, o titular abria outro formulário;
a chamada subsequente a `navegar()` fechava esse novo modal.

## Regressão determinística

`infra/validar-atualizacao-modal-local.mjs` usa a sessão sintética alfa existente
em HTTPS local. O teste aguarda a resposta real de `/api/t/teste-qa-alfa/estado`
e retém somente sua entrega ao app com uma Promise. Abre um modal do componente
real com texto e foco, libera a atualização e confere o resultado. Não cria
contas, não grava finanças e não substitui dados ou respostas do servidor.
A ordem dos eventos é controlada pelo portão, sem sleeps para provocar a corrida.

RED: exit 1, 4,1 s; o modal abriu com foco, mas desapareceu ao terminar a
atualização. [Resultado original](navegador-atualizacao-modal/red.json),
[captura](navegador-atualizacao-modal/red.png) e
[tela](navegador-atualizacao-modal/red-tela.txt).

O root corrigiu `src/web/app.js`: `navegar` aceita `preservarModal`, com padrão
falso, e a atualização automática usa verdadeiro. O redesenho da base continua;
fechamento de modal, foco de navegação e rolagem ficam restritos à navegação
explícita. O modal reside fora do conteúdo redesenhado e mantém os campos.

GREEN: exit 0, 5,7 s, cinco verificações passaram: abriu com foco, permaneceu
aberto, conservou o texto, conservou o foco e fechou na navegação explícita.
[Resultado final](navegador-atualizacao-modal/resultado.json).

```powershell
node infra/validar-atualizacao-modal-local.mjs --playwright=C:/Users/yuri_/AppData/Local/npm-cache/_npx/9833c18b2d85bc59/node_modules/playwright/index.mjs --chromium=C:/Users/yuri_/AppData/Local/ms-playwright/chromium-1234/chrome-win64/chrome.exe
```

Playwright e Chromium já estavam instalados. RED usou o Chrome instalado;
GREEN usou Chromium 1234. Nenhuma instalação, custo ou ambiente externo.
A regressão cobre esta intercalação específica; o circuito completo de D7 e a
suíte final permanecem sob a integração do root.
