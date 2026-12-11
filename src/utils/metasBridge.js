// Canal direto entre o ModuloUTI (dono do estado) e componentes que
// precisam alterar metas de um dia específico sem receber props.
// Registra-se UMA função; quem chama não precisa saber da árvore.
let gravadorMetas = null;

export const registrarGravadorMetas = (fn) => {
  gravadorMetas = typeof fn === 'function' ? fn : null;
};

export const temGravadorMetas = () => typeof gravadorMetas === 'function';

// Retorna true se o gravador tratou a operação; false se ninguém registrou
// (aí o chamador pode usar o caminho antigo como fallback).
export const gravarMetasDia = (pacienteId, dia, updater) => {
  if (!gravadorMetas || !pacienteId || !dia) return false;
  gravadorMetas(pacienteId, dia, updater);
  return true;
};