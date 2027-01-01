// =============================================================
// PRONTUÁRIO PERMANENTE DO PACIENTE (por CPF)
// Dados que precisam sobreviver à internação e voltar na readmissão.
// Fase 1: alertas (subcoleção pacientes/{id}/alertas).
// =============================================================
import {
  collection, doc, getDoc, getDocs, query, where, onSnapshot,
  setDoc, updateDoc, serverTimestamp
} from 'firebase/firestore';
import { db } from '../config/firebase';

const COLECAO_PACIENTES = 'pacientes';
const SUB_ALERTAS = 'alertas';

// pacientes.cpf é gravado SÓ com dígitos; leitos_uti/fila usam CPF com máscara.
export const cpfDigitos = (v) => String(v ?? '').replace(/\D/g, '');

// Acha o documento permanente do paciente pelo CPF.
export const acharPacientePorCpf = async (cpf) => {
  const digitos = cpfDigitos(cpf);
  if (digitos.length !== 11) return null;
  const snap = await getDocs(
    query(collection(db, COLECAO_PACIENTES), where('cpf', '==', digitos))
  );
  if (snap.empty) return null;
  return { id: snap.docs[0].id, ...snap.docs[0].data() };
};

// Escuta os alertas ATIVOS do paciente em tempo real.
export const ouvirAlertasPaciente = (pacienteDocId, cb, onErro) => {
  if (!pacienteDocId) { cb([]); return () => {}; }
  const ref = collection(db, COLECAO_PACIENTES, pacienteDocId, SUB_ALERTAS);
  return onSnapshot(ref, (snap) => {
    const lista = [];
    snap.forEach(d => {
      const a = d.data();
      if (a?.ativo === false) return;     // resolvido fica no histórico
      lista.push({ id: d.id, ...a });
    });
    lista.sort((a, b) => (b.dataCriacao?.seconds || 0) - (a.dataCriacao?.seconds || 0));
    cb(lista);
  }, onErro);
};

// Cria um alerta novo (modal da UTI).
export const adicionarAlertaPaciente = async ({ pacienteDocId, texto, userProfile, origem }) => {
  const limpo = String(texto || '').trim();
  if (!pacienteDocId || !limpo) return null;
  const ref = doc(collection(db, COLECAO_PACIENTES, pacienteDocId, SUB_ALERTAS));
  await setDoc(ref, {
    texto: limpo,
    ativo: true,
    origem: origem || 'uti',
    criadoPor: userProfile?.nome || 'Usuário',
    perfil: userProfile?.perfil || '',
    dataCriacao: serverTimestamp()
  });
  return ref.id;
};

// Resolve (não apaga). Se for o alerta de alergias, limpa o espelho.
export const resolverAlertaPaciente = async (pacienteDocId, alertaId, userProfile) => {
  await updateDoc(doc(db, COLECAO_PACIENTES, pacienteDocId, SUB_ALERTAS, alertaId), {
    ativo: false,
    resolvidoPor: userProfile?.nome || 'Usuário',
    dataResolucao: serverTimestamp()
  });
  if (alertaId === 'alergias') {
    await setDoc(doc(db, COLECAO_PACIENTES, pacienteDocId), { alergias: '' }, { merge: true });
  }
};

// Campo "Alergias Relatadas" da recepção → alerta de id fixo 'alergias'.
// Texto preenchido = ativo true; em branco = ativo false.
export const sincronizarAlergiasPaciente = async ({ pacienteDocId, textoAlergias, userProfile }) => {
  const limpo = String(textoAlergias || '').trim();
  await setDoc(doc(db, COLECAO_PACIENTES, pacienteDocId), { alergias: limpo }, { merge: true });
  await setDoc(
    doc(db, COLECAO_PACIENTES, pacienteDocId, SUB_ALERTAS, 'alergias'),
    {
      texto: limpo,
      ativo: limpo !== '',
      origem: 'recepcao',
      criadoPor: userProfile?.nome || 'Usuário',
      perfil: userProfile?.perfil || '',
      dataCriacao: serverTimestamp()
    },
    { merge: true }
  );
};

// (opcional, rodar UMA vez) copia os alertas antigos de alertas_leito.
export const migrarAlertasLeitoLegado = async () => {
  const snap = await getDocs(collection(db, 'alertas_leito'));
  const cachePac = new Map();
  let migrados = 0, ignorados = 0;
  for (const d of snap.docs) {
    const a = d.data();
    const digitos = cpfDigitos(a.cpf);
    if (!digitos) { ignorados++; continue; }
    if (!cachePac.has(digitos)) cachePac.set(digitos, await acharPacientePorCpf(digitos));
    const pac = cachePac.get(digitos);
    if (!pac?.id) { ignorados++; continue; }
    const atuais = await getDocs(collection(db, COLECAO_PACIENTES, pac.id, SUB_ALERTAS));
    const normaliza = (t) => String(t || '').trim().toUpperCase();
    const jaExiste = atuais.docs.some(x => normaliza(x.data()?.texto) === normaliza(a.texto));
    if (jaExiste) { ignorados++; continue; }
    await setDoc(doc(collection(db, COLECAO_PACIENTES, pac.id, SUB_ALERTAS)), {
      texto: String(a.texto || '').trim(),
      ativo: a.ativo !== false,
      origem: 'uti',
      criadoPor: a.criadoPor || '',
      perfil: a.perfil || '',
      dataCriacao: a.dataCriacao || serverTimestamp(),
      migradoDe: d.id
    });
    migrados++;
  }
  console.log('[MIGRAÇÃO ALERTAS]', { migrados, ignorados, total: snap.size });
  return { migrados, ignorados };
};

// =============================================================
// FASE 2 — MUC (Medicamentos de Uso Habitual)
// Fonte única: pacientes/{docId}.medicamentosUsoHabitual
// =============================================================
export const lerMedicamentosUsoHabitual = async (pacienteDocId) => {
  if (!pacienteDocId) return '';
  const snap = await getDoc(doc(db, COLECAO_PACIENTES, pacienteDocId));
  return snap.exists() ? String(snap.data().medicamentosUsoHabitual || '') : '';
};

export const salvarMedicamentosUsoHabitual = async (pacienteDocId, texto, userProfile) => {
  if (!pacienteDocId) return false;
  await setDoc(
    doc(db, COLECAO_PACIENTES, pacienteDocId),
    {
      medicamentosUsoHabitual: String(texto || '').trim(),
      atualizadoPor: userProfile?.nome || 'Usuário',
      dataAtualizacao: serverTimestamp()
    },
    { merge: true }
  );
  return true;
};

// =============================================================
// FASE 3 — HPP / Comorbidades
// Fonte única: pacientes/{docId}.hppComorbidades
// =============================================================
export const lerHppComorbidades = async (pacienteDocId) => {
  if (!pacienteDocId) return '';
  const snap = await getDoc(doc(db, COLECAO_PACIENTES, pacienteDocId));
  return snap.exists() ? String(snap.data().hppComorbidades || '') : '';
};

export const salvarHppComorbidades = async (pacienteDocId, valor, usuarioAtual) => {
  if (!pacienteDocId) return;
  await setDoc(doc(db, COLECAO_PACIENTES, pacienteDocId), {
    hppComorbidades: String(valor || '').trim(),
    atualizadoPor: usuarioAtual?.nome || 'Usuário',
    dataAtualizacao: serverTimestamp()
  }, { merge: true });
};

export const ouvirHppPaciente = (pacienteDocId, callback) => {
  if (!pacienteDocId) return () => {};
  const ref = doc(db, COLECAO_PACIENTES, pacienteDocId);
  return onSnapshot(
    ref,
    (snap) => callback(snap.exists() ? String(snap.data().hppComorbidades || '') : ''),
    (err) => console.warn('[SYS4U] Falha ao ouvir HPP:', err)
  );
};

// =============================================================
// FASE 4 — MÉTRICAS ANTROPOMÉTRICAS (histórico datado)
// Fonte única: pacientes/{docId}.metricasAntropometricas
// Regra: 1 registro por dia (chave = snapshot.data "AAAA-MM-DD").
//        No mesmo dia, o último salvo vence.
// =============================================================
const normalizarMetricas = (arr) =>
  (Array.isArray(arr) ? arr : [])
    .filter((m) => m && typeof m === 'object' && m.data)
    .sort((a, b) => String(a.data).localeCompare(String(b.data)));

export const lerMetricasAntropometricas = async (pacienteDocId) => {
  if (!pacienteDocId) return [];
  const snap = await getDoc(doc(db, COLECAO_PACIENTES, pacienteDocId));
  return normalizarMetricas(snap.exists() ? snap.data().metricasAntropometricas : []);
};

export const ouvirMetricasAntropometricas = (pacienteDocId, callback) => {
  if (!pacienteDocId) return () => {};
  const ref = doc(db, COLECAO_PACIENTES, pacienteDocId);
  return onSnapshot(
    ref,
    (snap) => callback(normalizarMetricas(snap.exists() ? snap.data().metricasAntropometricas : [])),
    (err) => console.warn('[SYS4U] Falha ao ouvir métricas antropométricas:', err)
  );
};

// Upsert por `data` (último valor do dia vence). Devolve o array gravado.
export const salvarMetricaAntropometrica = async (pacienteDocId, snapshot, usuarioAtual) => {
  if (!pacienteDocId || !snapshot || !snapshot.data) return null;
  const ref = doc(db, COLECAO_PACIENTES, pacienteDocId);
  const snap = await getDoc(ref);
  const atual = normalizarMetricas(snap.exists() ? snap.data().metricasAntropometricas : []);

  const idx = atual.findIndex((m) => m.data === snapshot.data);
  const registro = {
    ...snapshot,
    // Preserva o id do registro do dia: sem isto o mesmo dia viraria dois itens.
    id: (idx >= 0 && atual[idx].id) || snapshot.id,
    registradoPor: usuarioAtual?.nome || snapshot.registradoPor || 'Usuário',
    registradoEm: snapshot.registradoEm || new Date().toISOString()
  };

  if (idx >= 0) atual[idx] = registro;
  else atual.push(registro);
  atual.sort((a, b) => String(a.data).localeCompare(String(b.data)));

  await setDoc(ref, { metricasAntropometricas: atual }, { merge: true });
  return atual;
};