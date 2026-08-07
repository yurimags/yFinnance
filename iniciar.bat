@echo off
REM ===========================================================================
REM  iniciar.bat - ponto de entrada do app. Duplo clique.
REM
REM  Mensagens deste arquivo sao ASCII de proposito: o console do Windows nem
REM  sempre esta em UTF-8 quando o .bat comeca, e acento quebrado atrapalha
REM  justamente na hora em que algo deu errado.
REM ===========================================================================
setlocal
cd /d "%~dp0"

REM UTF-8 no console, para o log do Node sair com acento correto.
chcp 65001 >nul 2>&1

echo.
echo   Financas - controle financeiro pessoal, 100%% local
echo   ------------------------------------------------------------------
echo.

REM --- 1. Node esta instalado? ----------------------------------------------
where node >nul 2>nul
if errorlevel 1 (
    echo   [ERRO] O Node.js nao foi encontrado.
    echo.
    echo   Este app precisa do Node.js 22 LTS ou superior.
    echo.
    echo   1. Baixe em:  https://nodejs.org/pt-br/download
    echo   2. Instale a versao "LTS".
    echo   3. FECHE esta janela e abra o iniciar.bat de novo.
    echo.
    echo   Obs: e preciso fechar e reabrir para o Windows enxergar o Node.
    echo.
    pause
    exit /b 1
)

REM --- 2. Versao minima 22 ---------------------------------------------------
node -e "process.exit(Number(process.versions.node.split('.')[0])>=22?0:1)" >nul 2>&1
if errorlevel 1 (
    echo   [ERRO] Node.js muito antigo.
    echo.
    echo   Necessario: v22.0.0 ou superior
    echo   Instalado:
    node -v
    echo.
    echo   O app usa o modulo nativo node:sqlite, que so existe a partir do
    echo   Node 22. Nao ha como contornar sem trocar o banco de dados.
    echo.
    echo   Baixe a versao LTS em: https://nodejs.org/pt-br/download
    echo.
    pause
    exit /b 1
)

REM --- 3. Dependencias -------------------------------------------------------
REM  Na Fase 0 o projeto tem ZERO dependencia de terceiro, entao este bloco
REM  nao roda. Ele existe para quando alguma for justificada no README.
node -e "const p=require('./package.json');const n=Object.keys(p.dependencies||{}).length+Object.keys(p.devDependencies||{}).length;process.exit(n>0?0:1)" >nul 2>&1
if not errorlevel 1 (
    if not exist "node_modules\" (
        echo   Instalando dependencias ^(unica etapa que precisa de internet^)...
        echo.
        call npm ci
        if errorlevel 1 (
            echo.
            echo   [ERRO] Falha ao instalar dependencias.
            echo   Verifique sua conexao e tente de novo.
            echo.
            pause
            exit /b 1
        )
        echo.
    )
)

REM --- 4. Sobe o servidor ----------------------------------------------------
REM  O servidor confere o proprio healthcheck e SO ENTAO abre o navegador.
REM  Fechar esta janela encerra o app.
REM  %* repassa argumentos: use "iniciar.bat --sem-navegador" para subir sem
REM  abrir o navegador (util para diagnosticar).
node --disable-warning=ExperimentalWarning servidor.mjs %*
set CODIGO=%errorlevel%

if not "%CODIGO%"=="0" (
    echo.
    echo   O app encerrou com codigo %CODIGO%.
    echo   A mensagem acima explica o motivo. Esta janela fica aberta para
    echo   voce conseguir ler.
    echo.
    pause
)

endlocal
