// Uma rotação de cookie por vez: chamadas concorrentes não reutilizam o refresh anterior.
export function criarRenovacao(executar) {
  let emVoo = null;
  return function renovar() {
    if (!emVoo) emVoo = Promise.resolve().then(executar).finally(() => { emVoo = null; });
    return emVoo;
  };
}
