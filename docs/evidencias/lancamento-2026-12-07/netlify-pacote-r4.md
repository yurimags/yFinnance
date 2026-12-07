# Pacote Linux atualizado para a revisão4

Executado com Node22.23.5 portátil:
`node infra/provar-pacote-netlify-local.mjs --tudo`, exit0. Ferramentas oficiais
Netlify fixadas nas mesmas versões da prova anterior; bundler none preservado.

O pacote leva o módulo de riscos em `src/dominio`, preserva as nove migrations
de tenant, inclui as dez do registro e quatro de bootstrap. Nenhum segredo,
backup, `.env` ou chave privada no pacote/CDN. A importação usa os módulos
originais; sem configuração de servidor, a resposta503 genérica é a recusa
esperada, e não uma prova de saúde hospedada.

Em Docker Node22, rede desabilitada, os PNG/PDF digitalizado sintéticos deram
“PADARIA TESTE” e28,70:855ms e1.313ms respectivamente. Não houve IA externa.
O teste também verificou a localização real das migrations no ZIP extraído.

Hashes, inventário, tamanhos e configuração completa estão em
`netlify-pacote-r4.json`; saída em `netlify-pacote-r4.log`. Esta é a prova do
artefato e do OCR Linux offline; o deploy e os testes remotos desta revisão
ainda precisam ser conferidos separadamente.
