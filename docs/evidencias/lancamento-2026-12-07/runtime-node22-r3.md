# Runtime fixado para homologação e corte

O build Vercel avisou que `engines.node >=22.0.0` escolhe automaticamente versões
maiores futuras. `package.json` e o campo correspondente do lock passaram a
`>=22.0.0 <23.0.0`, preservando o piso de22 e a série já configurada no build
Netlify e no runtime Lambda. Isso torna a versão principal previsível entre
republicações. Referência: [versões Node na Vercel](https://vercel.com/docs/functions/runtimes/node-js/node-js-versions).

O Node padrão deste computador é24.19.0. As suítes anteriores executadas por
`node` devem ser entendidas nesse runtime, salvo evidência explícita Docker22;
a validação do pacote Linux/OCR já havia usado Node22. Não atribuir a essas
suítes locais anteriores uma prova integral Windows22 que não foi realizada.

Para a suíte integral atual foi preparado executável portátil oficial
**Node22.23.5 Windowsx64**, sem trocar a instalação do titular. ZIP35.630.346bytes,
SHA256 `4a191082e9706866830379d577d2cc8a50c776fcd9436a8d061b063ed0d9a0e3`,
conferido com `https://nodejs.org/dist/latest-v22.x/SHASUMS256.txt` antes de
extrair/executar. O executável informou `v22.23.5`. Quatro verificações do
adaptador/pacote passaram nesse executável. A série22 segue LTS na consulta à
[tabela oficial de releases](https://nodejs.org/en/about/previous-releases).

Arquivos do binário e manifesto de download permanecem em `.vercel/node22`,
ignorados no Git e fora dos pacotes publicados. Não há dependência operacional
desse caminho Windows: a implantação instala suas dependências no próprio
runtime Linux. A suíte integral nova e seu resultado serão registrados no
registro único após conclusão; esta nota não a declara aprovada antecipadamente.
