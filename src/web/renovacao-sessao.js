// Uma rotação de cookie por vez: chamadas concorrentes não reutilizam o refresh anterior.
export function criarRenovacao(executar, { locks = null, nome = '', esperaMs = 15_000 } = {}) {
  let emVoo = null;
  const exclusivo = async () => {
    if (!locks?.request) return executar();
    const controle = new AbortController();
    const limite = setTimeout(() => controle.abort(Object.assign(
      new Error('Outra aba está renovando sua sessão. Tente novamente; se necessário, feche a aba antiga.'),
      { status: 0, codigo: 'espera_sessao' },
    )), esperaMs);
    try {
      return await locks.request(nome, { signal: controle.signal }, () => {
        // O signal cancela só a espera. Uma vez concedido, a operação mantém
        // exclusividade até concluir/abortar sua própria requisição HTTP.
        clearTimeout(limite);
        return executar();
      });
    } catch (erro) {
      if (controle.signal.aborted) throw controle.signal.reason;
      throw erro;
    } finally { clearTimeout(limite); }
  };
  return function renovar() {
    if (!emVoo) emVoo = Promise.resolve().then(exclusivo).finally(() => { emVoo = null; });
    return emVoo;
  };
}
