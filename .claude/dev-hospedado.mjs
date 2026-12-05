/**
 * dev-hospedado.mjs: sobe o app hospedado em localhost para conferência manual.
 *
 * Ferramenta de desenvolvimento, fora de `src/`. Usa o banco de DEV do `.env`
 * e um assinante único de teste. Os valores do Stripe são FALSOS de propósito:
 * só satisfazem a checagem de forma do `configHospedado`, e nenhuma chamada ao
 * Stripe funciona com eles.
 *
 * O segredo de provisionamento é gerado a cada subida e gravado em
 * `<tmp>/yfinnance-dev-segredo.txt` (ou em `YF_DEV_ARQUIVO_SEGREDO`), fora do
 * repositório. Nunca é logado.
 */
import { randomBytes } from 'node:crypto';
import { writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import process from 'node:process';

const padrao = (nome, valor) => {
  if (!process.env[nome]) process.env[nome] = valor;
};

padrao('YF_MODO', 'hospedado');
padrao('PORT', '8734');
padrao('YF_HOSTS', 'localhost,localhost:8734,127.0.0.1,127.0.0.1:8734');
// O assinante `dev-conferencia-local` continua no banco, mas a senha do dono
// dele se perdeu. Este é o de login pelo navegador, criado em 01/12/2026.
padrao('YF_ASSINANTE', 'dev-login-local');
// Login pelo navegador em http://localhost (ver `configHospedado`). Só dev.
padrao('YF_DEV_LOOPBACK_HTTP', '1');
padrao('YF_SEGREDO_PROVISIONAMENTO', randomBytes(32).toString('hex'));
padrao('STRIPE_SECRET_KEY', 'sk_test_FALSO_apenas_para_subir_em_dev');
padrao('STRIPE_WEBHOOK_SECRET', 'whsec_FALSO_apenas_para_subir_em_dev');
padrao('STRIPE_PRICE_ID', 'price_FALSO_apenas_para_subir_em_dev');

const arquivoSegredo = process.env.YF_DEV_ARQUIVO_SEGREDO
  || path.join(tmpdir(), 'yfinnance-dev-segredo.txt');
writeFileSync(arquivoSegredo, process.env.YF_SEGREDO_PROVISIONAMENTO, { mode: 0o600 });

await import('../servidor-hospedado.mjs');
