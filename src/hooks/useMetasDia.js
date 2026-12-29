import { useState, useRef, useEffect } from 'react';
import { doc, setDoc } from 'firebase/firestore';
import { db } from '../config/firebase';
import {
  determinarCategoriaAutor,
  podeConfirmarMeta as podeConfirmarMetaUtil,
  podeManipularMeta as podeManipularMetaUtil,
  nomeLegivelMeta
} from '../utils/metasAcoes';
import { gravarMetasDia } from '../utils/metasBridge';
import { useSugestoesAutoMetas } from './useSugestoesAutoMetas';

export const useMetasDia = ({ currentPatient, updateP, atualizarMetasPaciente, userProfile, calcularDiurese12hMlKgH }) => {
  const [novaMeta, setNovaMeta] = useState({ descricao: '' });
  const [modalCancelamento, setModalCancelamento] = useState(null);

  const dataISO = new Date().toLocaleDateString('sv-SE');
  const dataOntem = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toLocaleDateString('sv-SE');
  })();
  const ontemBR = dataOntem.split('-').reverse().join('/');

  const metas = currentPatient?.visita?.[dataISO]?.metas || [];
  const metasOntem = currentPatient?.visita?.[dataOntem]?.metas || [];

  const cumpridasOntem = metasOntem.filter(m => m.status === 'realizado');
  const canceladasOntem = metasOntem.filter(m => m.status === 'cancelado' || m.status === 'rejeitada');
  const naoCumpridasOntem = metasOntem.filter(m => m.status === 'pendente' || m.status === 'aguardando');

  // Espelho síncrono da lista: dois cliques seguidos nunca partem do mesmo ponto.
  const metasRef = useRef(currentPatient?.visita?.[dataISO]?.metas || []);
  useEffect(() => { metasRef.current = metas || []; }, [metas]);

  // Autocura: rejeições feitas antes desta blindagem passam a constar em
  // visita[dia].metasRejeitadas, para o motor de sugestão não recriá-las.
  useEffect(() => {
    const id = currentPatient?.id;
    if (!id || !db) return;
    const lista = currentPatient?.visita?.[dataISO]?.metas || [];
    const atuais = currentPatient?.visita?.[dataISO]?.metasRejeitadas || {};
    const faltam = {};
    lista.forEach(m => {
      if (m?.status === 'rejeitada' && m.origem && !atuais[m.origem]) faltam[m.origem] = dataISO;
    });
    if (!Object.keys(faltam).length) return;
console.log('[METAS-ID]', {
  idRecebido: id,                 // ou pacienteId, conforme a variável da linha
  docId: `bed_${String(id).replace(/bed_/g, '')}`,
  temCurrentPatient: !!currentPatient,
  idPaciente: currentPatient?.id,
  leito: currentPatient?.leito,
  stack: new Error().stack.split('\n').slice(1, 4).join(' | ')
});
    setDoc(
      doc(db, 'leitos_uti', `bed_${String(id).replace(/bed_/g, '')}`),
      { visita: { [dataISO]: { metasRejeitadas: faltam } } },
      { merge: true }
    ).catch(e => console.error('[SYS4U] Falha ao registrar rejeição antiga:', e));
  }, [currentPatient?.id, dataISO, metas]);

  // Gravação dedicada: só visita[dataISO].metas. Não passa pelo save() nem
  // pelo handleBlurSave — eram eles que regravavam a visita antiga inteira.
  const gravarMetasNoFirestore = (lista) => {
    const id = currentPatient?.id;
    if (!db || !id) return;
console.log('[METAS-ID]', {
  idRecebido: id,                 // ou pacienteId, conforme a variável da linha
  docId: `bed_${String(id).replace(/bed_/g, '')}`,
  temCurrentPatient: !!currentPatient,
  idPaciente: currentPatient?.id,
  leito: currentPatient?.leito,
  stack: new Error().stack.split('\n').slice(1, 4).join(' | ')
});
    setDoc(
      doc(db, 'leitos_uti', `bed_${String(id).replace(/bed_/g, '')}`),
      { visita: { [dataISO]: { metas: lista } } },
      { merge: true }
    ).catch(e => console.error('[SYS4U] Falha ao gravar metas (hook):', e));
  };

  const atualizarMetas = (updater) => {
    const atuais = metasRef.current || [];
    const novas = typeof updater === 'function' ? updater(atuais) : updater;
    metasRef.current = novas;

    // Caminho preferencial: o ModuloUTI atualiza o estado por id E grava,
    // com a trava anti-eco do listener. Um único escritor para as metas.
    if (typeof atualizarMetasPaciente === 'function') {
      atualizarMetasPaciente(currentPatient?.id, novas);
      return;
    }

    // Fallback autônomo (hook usado fora do ModuloUTI, ou prop não injetada):
    // estado via updateP + gravação dedicada. Nunca chama handleBlurSave.
    const visita = currentPatient?.visita || {};
    updateP('visita', { ...visita, [dataISO]: { ...(visita[dataISO] || {}), metas: novas } });
    gravarMetasNoFirestore(novas);
  };

  // BH de ontem — usado pelas sugestões automáticas (diarreia/vômito/evacuação).
  const bhAnterior =
    (Array.isArray(currentPatient?.historico_bh)
      ? currentPatient.historico_bh.find(h => h && h.date === dataOntem) || null
      : null)
    || currentPatient?.bh_previous
    || null;

  // Sugestões automáticas passam a rodar aqui — ou seja, sempre que o
  // painel de metas é montado, e não só quando a Visita Multi é aberta.
  useSugestoesAutoMetas({
    currentPatient,
    atualizarMetas,
    dataISO,
    bhAnterior,
    calcularDiurese12hMlKgH,
  });

  const adicionarMetaManual = (tipo, descricao) => {
    if (!descricao.trim()) return;
    atualizarMetas(lista => [...lista, {
      id: `meta_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      descricao: tipo && tipo !== 'Outro' ? `${tipo} — ${descricao}` : descricao,
      origem: 'manual', status: 'pendente', criadoEm: dataISO,
      adicionadoPor: determinarCategoriaAutor(userProfile, null),
      confirmadoPor: null, dataConfirmacao: null, dataRealizado: null,
      marcadoPor: null, marcadoEm: null,
      dataCancelamento: null, canceladoPor: null, justificativaCancelamento: null
    }]);
  };

  const confirmarMeta = (id) => {
    atualizarMetas(lista => lista.map(m => m.id === id
      ? { ...m, status: 'pendente', confirmadoPor: userProfile?.nome || userProfile?.perfil, dataConfirmacao: dataISO }
      : m));
  };

  const rejeitarMeta = (id, justificativa) => {
    atualizarMetas(lista => lista.map(m => {
      if (m.id !== id) return m;
      const ehAutomatica = (m.origem || '').startsWith('auto_');
      return {
        ...m,
        status: ehAutomatica ? 'rejeitada' : 'cancelado',
        canceladoPor: userProfile?.nome || userProfile?.perfil,
        dataCancelamento: dataISO,
        justificativaCancelamento: justificativa
          || (ehAutomatica ? 'Rejeitada (meta automática)' : 'Rejeitada')
      };
    }));
  };

  const marcarRealizado = (id) => {
    atualizarMetas(lista => lista.map(m => m.id === id
      ? { ...m, status: 'realizado', dataRealizado: dataISO,
          marcadoPor: userProfile?.nome || userProfile?.perfil,
          marcadoEm: new Date().toISOString() }
      : m));
  };

  const cancelarMeta = (id, justificativa) => {
    atualizarMetas(lista => lista.map(m => m.id === id
      ? { ...m, status: 'cancelado', dataCancelamento: dataISO,
          canceladoPor: userProfile?.nome || userProfile?.perfil,
          justificativaCancelamento: justificativa || '' }
      : m));
  };

  // Cancela uma meta de ONTEM. Precisa de dia explícito: `cancelarMeta` só
  // conhece a lista de hoje e não encontraria o id.
  const cancelarMetaOntem = (id, justificativa) => {
    const pacienteId = currentPatient?.id;
    if (!pacienteId || !dataOntem) {
      console.error('[SYS4U] cancelarMetaOntem sem paciente/data:', { pacienteId, dataOntem });
      return;
    }

    const aplicar = (lista) => (lista || []).map(m => m.id === id
      ? {
          ...m,
          status: 'cancelado',
          dataCancelamento: dataISO,
          canceladoPor: userProfile?.nome || userProfile?.perfil || 'Equipe',
          justificativaCancelamento: justificativa || 'Cancelada sem justificativa'
        }
      : m);

    // Caminho preferencial: canal direto com o ModuloUTI (atualiza estado e
    // grava somente visita[dataOntem].metas).
    if (gravarMetasDia(pacienteId, dataOntem, aplicar)) return;

    // Fallback: grava só o dia de ontem, sem regravar o documento inteiro.
    const metasDeOntem = currentPatient?.visita?.[dataOntem]?.metas || [];
console.log('[METAS-ID]', {
  idRecebido: id,                 // ou pacienteId, conforme a variável da linha
  docId: `bed_${String(id).replace(/bed_/g, '')}`,
  temCurrentPatient: !!currentPatient,
  idPaciente: currentPatient?.id,
  leito: currentPatient?.leito,
  stack: new Error().stack.split('\n').slice(1, 4).join(' | ')
});
    setDoc(
      doc(db, 'leitos_uti', `bed_${String(pacienteId).replace(/bed_/g, '')}`),
      { visita: { [dataOntem]: { metas: aplicar(metasDeOntem) } } },
      { merge: true }
    ).catch(e => console.error('[SYS4U] Falha ao cancelar meta de ontem:', e));
  };
  
  const manterMetaOntem = (meta) => {
    atualizarMetas(lista => {
      if (lista.some(m => m.descricao === meta.descricao)) return lista;
      return [...lista, {
        ...meta,
        id: `meta_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        status: 'pendente', criadoEm: dataISO,
        dataRealizado: null, dataConfirmacao: null, dataCancelamento: null,
        confirmadoPor: null, canceladoPor: null, justificativaCancelamento: null
      }];
    });
  };

  const metaJaMantidaHoje = (meta) => (metas || []).some(m => m.descricao === meta.descricao);

  return {
    metas, metasOntem, cumpridasOntem, canceladasOntem, naoCumpridasOntem,
    ontemBR, novaMeta, setNovaMeta, modalCancelamento, setModalCancelamento,
    adicionarMetaManual, confirmarMeta, rejeitarMeta, marcarRealizado,
    cancelarMeta, cancelarMetaOntem, manterMetaOntem, metaJaMantidaHoje,
    atualizarMetas, dataISO,
    podeConfirmarMeta: (m) => podeConfirmarMetaUtil(m, userProfile),
    podeManipularMeta: (m) => podeManipularMetaUtil(m, userProfile),
    nomeLegivelMeta
  };
};