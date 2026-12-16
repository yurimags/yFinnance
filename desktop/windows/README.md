# yFinnance Windows

O aplicativo x64 abre o yFinnance em janela Windows própria com WebView2 Evergreen. A instalação é por usuário e inclui atalho no Menu Iniciar e desinstalação.

## Compilar no Windows

```powershell
& .\desktop\windows\build.ps1 -Ambiente HML
& .\desktop\windows\build.ps1 -Ambiente PRD
```

O script exige PowerShell 7, compilador .NET Framework x64 e `curl.exe`. Ele verifica os hashes das versões fixadas do SDK WebView2 e do NSIS e gera o aplicativo, o instalador e um arquivo `.sha256`. A saída de HML fica em `%LOCALAPPDATA%\yFinnance\desktop-hml-prototype\builds` e a de PRD em `%LOCALAPPDATA%\yFinnance\desktop-prd-candidate\builds`. O WebView2 Evergreen é um pré-requisito de execução.

## Dados locais e permissões

A desinstalação interativa oferece apagar a sessão e o perfil WebView2 do ambiente instalado. A opção padrão preserva os dados locais e também se aplica à desinstalação silenciosa. Caso algum arquivo do perfil esteja em uso, feche a janela do yFinnance e tente de novo. A opção de limpeza atua somente no perfil local do Windows. Os dados da conta continuam disponíveis no site.

A janela bloqueia navegação de subframes e pedidos especiais de permissão do WebView2, como câmera, microfone, localização e leitura da área de transferência. A escrita na área de transferência iniciada por clique, a exportação de arquivos e a abertura das integrações no navegador seguem disponíveis.

Teste a rotina de perfil com o aplicativo de cada compilação. O teste usa pastas temporárias e verifica isolamento entre HML e PRD, retorno ao encontrar arquivos abertos e recusa a redirecionamento da raiz do perfil.

## Homologação e distribuição

Cada compilação fixa o domínio do ambiente e usa perfil do WebView2, diretório de instalação, registro de desinstalação e atalho próprios. O login Google da janela usa o navegador padrão e o retorno local de uso único. Esse fluxo depende do backend com a migração 019. O cadastro comercial, a vinculação Google, Checkout e Portal abrem no navegador do sistema.

O instalador de teste é gerado sem assinatura digital. A página de entrada de HML oferece o executável aprovado e o site publica o SHA-256. [Baixar para Windows x64](https://yfinnance-hml.ytech.app.br/downloads/yFinnance-HML-Setup-x64.exe) · [Checksum](https://yfinnance-hml.ytech.app.br/downloads/yFinnance-HML-Setup-x64.exe.sha256) · [Aceite em HML](../../docs/evidencias/windows-installer-2026-12-16/validacao.md)

A configuração PRD gera um candidato local para `yfinnance.ytech.app.br`. A distribuição pública depende da preparação de PRD, da decisão de assinatura e do aceite do instalador de produção. A compilação não instala o aplicativo nem publica o arquivo.
