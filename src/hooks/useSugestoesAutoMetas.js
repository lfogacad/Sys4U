import { useEffect, useRef } from 'react';
// ⚠️ Copie a linha do topo da VisitaMultiTab que já traz estes utilitários
import {
  gerarResumoSSVV,
  obterSexoPaciente,
  temPerdaNoBH,
  diasDesde,
  safeNum,
} from '../utils/core';

// Critérios de TRE — fonte única. A VisitaMultiTab deve importar daqui
// em vez de manter a cópia local.
export const CRITERIOS_TRE = [
  { id: 'causaIpraEmResolucao', label: 'Causa da IRpA em resolução' },
  { id: 'pao2Fio2Adequado', label: 'PaO2/FiO2 ≥ 150-200 (PEEP ≤ 5-8)' },
  { id: 'semVasopressorOuBaixaDose', label: 'Sem vasopressor ou dose baixa' },
  { id: 'semSedacaoContinua', label: 'Sem sedação contínua' },
  { id: 'esforcoInspiratorioPresente', label: 'Esforço inspiratório presente' },
  { id: 'semAcidoseRespiratoria', label: 'Sem acidose respiratória' },
  { id: 'semSecrecoesExcessivas', label: 'Sem secreções excessivas' },
  { id: 'semInstabilidadeNeurologica', label: 'Sem instabilidade neurológica' }
];

/**
 * Motor de sugestões automáticas de metas do dia.
 *
 * Antes vivia dentro da VisitaMultiTab (5 useEffects). Como ela só monta
 * quando a aba é aberta, as sugestões não existiam até o usuário entrar
 * na aba. Agora roda no useMetasDia, montado com o paciente aberto.
 *
 * Idempotente: sugerirMeta ignora se já existe meta com a mesma descrição
 * ou origem.
 */
export const useSugestoesAutoMetas = ({
  currentPatient,
  atualizarMetas,
  dataISO,
  bhAnterior,
  calcularDiurese12hMlKgH,
}) => {
  const jaGeradasRef = useRef(false);

  const sugerirMeta = (descricao, origem, statusInicial = 'aguardando') => {
    if (typeof atualizarMetas !== 'function') return;
    atualizarMetas(lista => {
      const base = Array.isArray(lista) ? lista : [];
      if (base.some(m => m.descricao === descricao || m.origem === origem)) return lista;
      return [...base, {
        id: `meta_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        descricao, origem, status: statusInicial, criadoEm: dataISO,
        confirmadoPor: null, dataConfirmacao: null, dataRealizado: null,
        marcadoPor: null, marcadoEm: null, dataCancelamento: null,
        canceladoPor: null, justificativaCancelamento: null
      }];
    });
  };

  // ---------- ANÁLISE CLÍNICA (mesma da VisitaMultiTab) ----------
  const calcularAnalise = () => {
    const sexo = obterSexoPaciente(currentPatient);
    const isFem = sexo === 'F' || sexo === 'FEM' || sexo === 'FEMININO';
    const resumo = gerarResumoSSVV(currentPatient, isFem, bhAnterior);

    const diurese12h = typeof calcularDiurese12hMlKgH === 'function'
      ? calcularDiurese12hMlKgH(currentPatient) : '---';
    const diureseNum = parseFloat(String(diurese12h).replace(',', '.'));
    const diureseBaixa = !isNaN(diureseNum) && diureseNum < 0.5;

    const diarreiaHoje = temPerdaNoBH(currentPatient?.bh, 'Diarreia');
    const diarreiaOntem = temPerdaNoBH(bhAnterior, 'Diarreia');
    const diarreiaText = diarreiaHoje && diarreiaOntem ? 'Hoje e Ontem'
      : diarreiaHoje ? 'Hoje' : diarreiaOntem ? 'Ontem' : '';

    const vomitoHoje = temPerdaNoBH(currentPatient?.bh, 'Vômitos') || temPerdaNoBH(currentPatient?.bh, 'Vômito');
    const vomitoOntem = temPerdaNoBH(bhAnterior, 'Vômitos') || temPerdaNoBH(bhAnterior, 'Vômito');
    const vomitoText = vomitoHoje && vomitoOntem ? 'Hoje e Ontem'
      : vomitoHoje ? 'Hoje' : vomitoOntem ? 'Ontem' : '';

    const evacHojeBH = temPerdaNoBH(currentPatient?.bh, 'Evacuação')
      || temPerdaNoBH(currentPatient?.bh, 'Evacuacao')
      || temPerdaNoBH(currentPatient?.bh, 'Fezes');
    const evacOntemBH = temPerdaNoBH(bhAnterior, 'Evacuação')
      || temPerdaNoBH(bhAnterior, 'Evacuacao')
      || temPerdaNoBH(bhAnterior, 'Fezes');
    let evacResult = '';
    let isConstipado = false;
    if (evacHojeBH || diarreiaHoje) evacResult = 'Hoje';
    else if (evacOntemBH || diarreiaOntem) evacResult = 'Ontem';
    else {
      const dias = diasDesde(currentPatient?.gastro?.dataUltimaEvacuacao);
      if (dias === null) evacResult = 'Não registrado';
      else if (dias <= 0) evacResult = 'Hoje';
      else if (dias === 1) evacResult = 'Ontem';
      else { evacResult = `Há ${dias} dias`; if (dias > 2) isConstipado = true; }
    }

    return { resumo, diurese12h, diureseNum, diureseBaixa, diarreiaText, vomitoText, evacResult, isConstipado };
  };

  // ---------- NUTRI: metas calóricas/proteicas não atingidas ----------
  const calNaoAtingida =
    (currentPatient?.nutri?.metaCalDiaria && !currentPatient?.nutri?.metaCalDiariaAtingida) ||
    (currentPatient?.nutri?.metaCalTotal && !currentPatient?.nutri?.metaCalTotalAtingida);
  const protNaoAtingida =
    (currentPatient?.nutri?.metaProtDiaria && !currentPatient?.nutri?.metaProtDiariaAtingida) ||
    (currentPatient?.nutri?.metaProtTotal && !currentPatient?.nutri?.metaProtTotalAtingida);

  // ---------- FISIO: gasometria de ontem com P/F < 150 ----------
  const ontemISO = (() => {
    const d = new Date();
    d.setDate(d.getDate() - 1);
    return d.toLocaleDateString('sv-SE');
  })();
  const _ddOntem = ontemISO.slice(8, 10);
  const _mmOntem = ontemISO.slice(5, 7);

  const pfBaixoDetectado = Object.entries(currentPatient?.gasometriaHistory || {})
    .filter(([chave, dados]) => {
      const dataRegistro = dados?._data;
      if (dataRegistro) return dataRegistro === ontemISO;
      return chave.startsWith(`${_ddOntem}/${_mmOntem} `)
          || chave.startsWith(`${_ddOntem}/${_mmOntem}-`)
          || chave.startsWith(`${_ddOntem}/${_mmOntem}/`);
    })
    .some(([, dados]) => {
      const pf = parseFloat(String(dados?.['P/F'] || '').replace(',', '.'));
      return !isNaN(pf) && pf < 150;
    });

  // ---------- FISIO: critérios de TRE e sincronismo ----------
  const treCriterios = currentPatient?.visita?.[dataISO]?.fisioterapeutaPlantonista?.tre || {};
  const treTodosOk = CRITERIOS_TRE.length > 0 && CRITERIOS_TRE.every(c => treCriterios[c.id] === true);
  const sincronismoRuim = currentPatient?.visita?.[dataISO]?.fisioterapeutaPlantonista?.sincronismo === 'Ruim';

  // ---------- DISPAROS ----------

  // 1) Pacote inicial — uma vez ao montar
  useEffect(() => {
    if (jaGeradasRef.current) return;
    jaGeradasRef.current = true;
    const a = calcularAnalise();
    if (a.resumo.epHipertensao > 0) sugerirMeta('Controle pressório', 'auto_ssvv_hipertensao');
    if (a.diureseBaixa) sugerirMeta('Estimular diurese', 'auto_diurese_baixa');
    if (a.isConstipado) sugerirMeta('Medidas laxativas', 'auto_evacuacao_atrasada');
    if (a.diarreiaText) sugerirMeta('Medidas constipantes', 'auto_diarreia');
    if (a.vomitoText) sugerirMeta('Estimular esvaziamento gástrico', 'auto_vomitos');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // 2) Nutri
  useEffect(() => {
    if (calNaoAtingida) sugerirMeta('Aumentar aporte calórico', 'auto_aumentar_calorico');
    if (protNaoAtingida) sugerirMeta('Aumentar aporte proteico', 'auto_aumentar_proteico');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [calNaoAtingida, protNaoAtingida]);

  // 3) Fisio: sincronismo ruim
  useEffect(() => {
    if (sincronismoRuim) sugerirMeta('Corrigir Assincronias', 'auto_corrigir_assincronias');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sincronismoRuim]);

  // 4) Fisio: P/F < 150 ontem
  useEffect(() => {
    if (pfBaixoDetectado) sugerirMeta('Otimizar oxigenação / revisar suporte', 'auto_otimizar_oxigenacao', 'aguardando');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pfBaixoDetectado]);

  // 5) Fisio: TRE
  useEffect(() => {
    if (treTodosOk) sugerirMeta('Tentativa de TRE', 'auto_tre');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [treTodosOk]);
};

export default useSugestoesAutoMetas;