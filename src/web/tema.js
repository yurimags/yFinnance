export const TEMAS = ['claro', 'escuro', 'sistema'];
export const CHAVE = 'financas.tema';
export function lerPreferencia(guardado) {
  if (guardado === 'auto') return 'sistema';
  return TEMAS.includes(guardado) ? guardado : 'claro';
}
export function aplicar(tema, raiz = document.documentElement) {
  raiz.setAttribute('data-tema', lerPreferencia(tema));
}
