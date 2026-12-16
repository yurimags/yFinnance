# yFinnance Windows

Esta build x64 abre o yFinnance HML em janela Windows própria com WebView2 Evergreen. A instalação é por usuário e inclui atalho no Menu Iniciar e desinstalação.

## Compilar no Windows

```powershell
& .\desktop\windows\build-hml.ps1
```

O script exige PowerShell 7, compilador .NET Framework x64 e `curl.exe`. Ele verifica os hashes das versões fixadas do SDK WebView2 e do NSIS e gera o instalador e a pasta do aplicativo em `%LOCALAPPDATA%\yFinnance\desktop-hml-prototype\builds`. O WebView2 Evergreen é um pré-requisito de execução.

## Homologação e distribuição

O executável fixa `https://yfinnance-hml.ytech.app.br/` e mantém o perfil do WebView2 isolado. O login Google da janela usa o navegador padrão e o retorno local de uso único. Esse fluxo depende do backend com a migração 019. O cadastro comercial, a vinculação Google, Checkout e Portal abrem no navegador do sistema.

O instalador de teste é gerado sem assinatura digital. A página de entrada de HML oferece o executável aprovado e o site publica o SHA-256. [Baixar para Windows x64](https://yfinnance-hml.ytech.app.br/downloads/yFinnance-HML-Setup-x64.exe) · [Checksum](https://yfinnance-hml.ytech.app.br/downloads/yFinnance-HML-Setup-x64.exe.sha256) · [Aceite em HML](../../docs/evidencias/windows-installer-2026-12-16/validacao.md)
