/** Uma chave por formulário; o corpo permanece o mesmo até resposta conclusiva. */
export function criarEnvioIdempotente(api, url, uuid = () => crypto.randomUUID()) {
  const chave = uuid();
  let emVoo = null;
  let pendente = null;
  return (montar) => {
    if (emVoo) return emVoo;
    pendente ??= structuredClone({ ...montar(), chave_idempotencia: chave });
    emVoo = api(url, { metodo: 'POST', corpo: pendente })
      .then((r) => { pendente = null; return r; })
      .catch((e) => {
        if ([400, 404, 409, 422].includes(e?.status)) pendente = null;
        else {
          throw Object.assign(new Error('Não deu para confirmar a gravação. Tente de novo neste formulário: o reenvio mantém os mesmos dados e não duplica.'),
            { status: e?.status, cause: e });
        }
        throw e;
      })
      .finally(() => { emVoo = null; });
    return emVoo;
  };
}
