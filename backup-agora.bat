@echo off
REM ===========================================================================
REM  backup-agora.bat - backup manual sob demanda.
REM  Funciona com o app aberto ou fechado.
REM
REM  Passe /json para gerar tambem a exportacao JSON legivel (secao 4.4:
REM  garantia contra lock-in no formato SQLite).
REM ===========================================================================
setlocal
cd /d "%~dp0"
chcp 65001 >nul 2>&1

echo.
echo   Financas - backup manual
echo   ------------------------------------------------------------------
echo.

where node >nul 2>nul
if errorlevel 1 (
    echo   [ERRO] O Node.js nao foi encontrado. Instale em:
    echo   https://nodejs.org/pt-br/download
    echo.
    pause
    exit /b 1
)

set "EXTRA="
if /i "%~1"=="/json" set "EXTRA=--json"
if /i "%~1"=="--json" set "EXTRA=--json"

node --disable-warning=ExperimentalWarning src/ferramentas/backup-agora.mjs %EXTRA%
set CODIGO=%errorlevel%

echo.
if "%CODIGO%"=="0" (
    echo   Backup concluido. Arquivos em dados\backups\
) else (
    echo   Backup FALHOU com codigo %CODIGO%. Leia a mensagem acima.
)
echo.
pause
endlocal
