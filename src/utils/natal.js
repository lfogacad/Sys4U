// Decoração ativa de 01/12 a 31/12. Para desligar, use no console:
// localStorage.setItem('sys4u:natal','off')  e recarregue.
// Para religar: localStorage.removeItem('sys4u:natal')
export const natalLigado = () => {
  try {
    if (typeof localStorage !== 'undefined' && localStorage.getItem('sys4u:natal') === 'off') return false;
  } catch { /* modo privado */ }

  const agora = new Date();
  const inicio = new Date(agora.getFullYear(), 11, 1, 0, 0, 0);
  const fim = new Date(agora.getFullYear(), 11, 31, 23, 59, 59);
  return agora >= inicio && agora <= fim;
};