/**
 * A resposta e os erros do provedor não são impressos, pois podem conter
 * o destinatário ou partes da mensagem.
 */
export function criarTransporteDeCadastro({ remetente, chave } = {}, { buscar = globalThis.fetch } = {}) {
  if (!remetente || !chave) return null;
  return async function enviar({ email, url, idioma, idempotencia }) {
    const ingles = idioma === 'en-US';
    const assunto = ingles ? 'Confirm your yFinnance email' : 'Confirme seu e-mail no yFinnance';
    const texto = ingles
      ? 'Open the link below and select Confirm email to continue. The link expires in 30 minutes. If you did not request this email, ignore it.'
      : 'Abra o link abaixo e selecione Confirmar e-mail para continuar. O link expira em 30 minutos. Se você não solicitou este e-mail, ignore a mensagem.';
    const resposta = await buscar('https://api.resend.com/emails', {
      method: 'POST',
      redirect: 'error',
      headers: {
        Authorization: 'Bearer ' + chave,
        'Content-Type': 'application/json',
        'Idempotency-Key': idempotencia,
      },
      body: JSON.stringify({ from: remetente, to: [email], subject: assunto, text: texto + '\n\n' + url }),
      signal: AbortSignal.timeout(8000),
    });
    await resposta.body?.cancel();
    if (!resposta.ok) {
      throw Object.assign(new Error('O provedor de e-mail recusou o envio.'), {
        entregaRecusada: resposta.status >= 400 && resposta.status < 500,
      });
    }
  };
}
