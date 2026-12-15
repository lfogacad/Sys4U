import React, { useState, useEffect, useRef } from 'react';
import { X, Activity, ShieldAlert, Syringe, BrainCircuit, AlertCircle, CheckCircle } from 'lucide-react';
import { collection, addDoc, doc, setDoc, updateDoc } from 'firebase/firestore';
import { db } from '../../config/firebase'; 

// Opções com as strings EXATAS do seu banco de dados
const BRADEN_OPTS = {
  percepcaoSensorial: [{v:1, l:"1 - Totalmente limitado"}, {v:2, l:"2 - Muito limitado"}, {v:3, l:"3 - Levemente limitado"}, {v:4, l:"4 - Nenhuma limitação"}],
  umidade: [{v:1, l:"1 - Completamente molhado"}, {v:2, l:"2 - Muito molhado"}, {v:3, l:"3 - Ocasionalmente molhado"}, {v:4, l:"4 - Raramente molhado"}],
  atividade: [{v:1, l:"1 - Acamado"}, {v:2, l:"2 - Confinado à cadeira"}, {v:3, l:"3 - Anda ocasionalmente"}, {v:4, l:"4 - Anda frequentemente"}],
  mobilidade: [{v:1, l:"1 - Totalmente imóvel"}, {v:2, l:"2 - Muito limitado"}, {v:3, l:"3 - Levemente limitado"}, {v:4, l:"4 - Nenhuma limitação"}],
  nutricao: [{v:1, l:"1 - Muito pobre"}, {v:2, l:"2 - Provavelmente inadequada"}, {v:3, l:"3 - Adequada"}, {v:4, l:"4 - Excelente"}],
  friccaoCisalhamento: [{v:1, l:"1 - Problema"}, {v:2, l:"2 - Problema potencial"}, {v:3, l:"3 - Nenhum problema aparente"}]
};

const BRADEN_LABELS = {
  percepcaoSensorial: "Percepção Sensorial", umidade: "Umidade", atividade: "Atividade", 
  mobilidade: "Mobilidade", nutricao: "Nutrição", friccaoCisalhamento: "Fricção / Cisalhamento"
};

const MORSE_OPTS = {
  historicoDeQuedas: [{v:0, l:"0 - Não"}, {v:25, l:"25 - Sim"}],
  diagnosticoSecundario: [{v:0, l:"0 - Não"}, {v:15, l:"15 - Sim"}],
  auxilioNaMarcha: [{v:0, l:"0 - Nenhum / Acamado / Auxiliado por profissional"}, {v:15, l:"15 - Muleta / Bengala / Andador"}, {v:30, l:"30 - Apoia-se nos móveis"}],
  terapiaEndovenosa: [{v:0, l:"0 - Não"}, {v:20, l:"20 - Sim"}],
  marcha: [{v:0, l:"0 - Normal / Acamado / Cadeira de rodas"}, {v:10, l:"10 - Fraca"}, {v:20, l:"20 - Comprometida / Cambaleante"}],
  estadoMental: [{v:0, l:"0 - Orientado / Capaz"}, {v:15, l:"15 - Superestima cap. / Esquece limites"}]
};

const MORSE_LABELS = {
  historicoDeQuedas: "Histórico de Quedas", diagnosticoSecundario: "Diagnóstico Secundário", auxilioNaMarcha: "Auxílio na Marcha", 
  terapiaEndovenosa: "Terapia Endovenosa", marcha: "Marcha", estadoMental: "Estado Mental"
};

const ModalChecklistEnfermagem = ({ isOpen, onClose, currentPatient, updateNested, handleBlurSave, onGenerateAI }) => {
  // Data local (America/Manaus) — evita o deslocamento de toISOString() (UTC)
  const _hoje = new Date();
  const today = `${_hoje.getFullYear()}-${String(_hoje.getMonth() + 1).padStart(2, '0')}-${String(_hoje.getDate()).padStart(2, '0')}`;

  // Estados Braden e Morse mapeados com as chaves exatas do Firebase
  const [bradenData, setBradenData] = useState({ percepcaoSensorial: '', umidade: '', atividade: '', mobilidade: '', nutricao: '', friccaoCisalhamento: '' });
  const [morseData, setMorseData] = useState({ historicoDeQuedas: '', diagnosticoSecundario: '', auxilioNaMarcha: '', terapiaEndovenosa: '', marcha: '', estadoMental: '' });

  const escalaPacienteRef = useRef(null);
  const modalAberturaRef = useRef(false); // false = modal estava fechado
  const jaHidratouRef = useRef(false);    // true = já hidratou nesta abertura

  // Estados Dispositivos
  const [cvcActive, setCvcActive] = useState(false);
  const [shileyActive, setShileyActive] = useState(false);
  const [svdActive, setSvdActive] = useState(false);
  const [initialCvc, setInitialCvc] = useState(false);
  const [initialShiley, setInitialShiley] = useState(false);
  const [initialSvd, setInitialSvd] = useState(false);
  const [cvcLocal, setCvcLocal] = useState('');
  const [shileyLocal, setShileyLocal] = useState('');
  const [intercorrencias, setIntercorrencias] = useState(currentPatient?.enfermagem?.intercorrencias || '');
  const [condutas, setCondutas] = useState(currentPatient?.enfermagem?.condutas || '');

  // Hemodiálise
  const [hemodialise, setHemodialise] = useState(false);
  const [acessoHemodialise, setAcessoHemodialise] = useState('');

  // Avaliação Física
  const [pulsos, setPulsos] = useState('');
  const [enchimentoCapilar, setEnchimentoCapilar] = useState('');
  const [suporteO2, setSuporteO2] = useState('');
  const [esforcoRespiratorio, setEsforcoRespiratorio] = useState('');
  const [coloracaoPele, setColoracaoPele] = useState('');
  const [cianose, setCianose] = useState('');
  const [ictericia, setIctericia] = useState('');
  const [diurese, setDiurese] = useState('');
  const [diureseCaracteristica, setDiureseCaracteristica] = useState('');
  const [acessoVenosoStatus, setAcessoVenosoStatus] = useState('');
  const [sinaisFlogisticos, setSinaisFlogisticos] = useState(false);
  const [abdome, setAbdome] = useState('');

  // Cuidados de Enfermagem
  const [cuidadosEnfermagem, setCuidadosEnfermagem] = useState('');

  // ── Fecha: reseta refs para a próxima abertura ────────────────
  useEffect(() => {
    if (!isOpen) {
      modalAberturaRef.current = false;
      jaHidratouRef.current = false;
      baselineRef.current = null;   // nada foi enviado nesta sessão
      setPronto(false);             // autosave bloqueado até hidratar
    }
  }, [isOpen]);

  // Hidrata SOMENTE quando o modal abre (fechado → aberto).
  // Não reage a mudanças do currentPatient durante a digitação.
  useEffect(() => {
    if (!isOpen || !currentPatient) return;
    if (jaHidratouRef.current) return;
    jaHidratouRef.current = true;

    escalaPacienteRef.current =
      currentPatient.id || currentPatient.leito || currentPatient.nome || 'chave-desconhecida';

    const enf = currentPatient.enfermagem || {};

    // ── Escalas: SEMPRE zeradas a cada abertura ────────────────────
    // Regra do serviço: Braden e Morse são reavaliados todo dia, mesmo
    // depois de confirmados. Cada abertura começa em branco e exige
    // preenchimento completo de novo (o que também mantém a validação
    // de completude do handleConfirmAndGenerate funcionando).
    // O registro já confirmado continua salvo em
    // enfermagem.escalas_diarias[today] e é ele que alimenta a IA.
    setBradenData({
      percepcaoSensorial: '',
      umidade: '',
      atividade: '',
      mobilidade: '',
      nutricao: '',
      friccaoCisalhamento: '',
    });
    setMorseData({
      historicoDeQuedas: '',
      diagnosticoSecundario: '',
      auxilioNaMarcha: '',
      terapiaEndovenosa: '',
      marcha: '',
      estadoMental: '',
    });

    // ── Dispositivos ──────────────────────────────────────────────
    const hasActiveCvc = !!enf.cvcData && !enf.cvcRetiradaData;
    const hasActiveShiley = !!enf.shileyData && !enf.shileyRetiradaData;
    const hasActiveSvd = !!enf.svdData && !enf.svdRetiradaData;
    setCvcActive(hasActiveCvc);
    setShileyActive(hasActiveShiley);
    setSvdActive(hasActiveSvd);
    setInitialCvc(hasActiveCvc);
    setInitialShiley(hasActiveShiley);
    setInitialSvd(hasActiveSvd);
    setCvcLocal(enf.cvcLocal || '');
    setShileyLocal(enf.shileyLocal || '');

    // ── Hemodiálise ──────────────────────────────────────────────
    setHemodialise(enf.hemodialise || false);
    setAcessoHemodialise(enf.acessoHemodialise || '');

    // ── Avaliação Física ─────────────────────────────────────────
    setPulsos(enf.pulsos || '');
    setEnchimentoCapilar(enf.enchimentoCapilar || '');
    setSuporteO2(enf.suporteO2 || '');
    setEsforcoRespiratorio(enf.esforcoRespiratorio || '');
    setColoracaoPele(enf.coloracaoPele || '');
    setCianose(enf.cianose || '');
    setIctericia(enf.ictericia || '');
    setDiurese(enf.diurese || '');
    setDiureseCaracteristica(enf.diureseCaracteristica || '');
    setAcessoVenosoStatus(enf.acessoVenosoStatus || '');
    setSinaisFlogisticos(enf.sinaisFlogisticos || false);
    setAbdome(enf.abdome || 'Flácido, indolor à palpação, ruídos hidroaéreos presentes');

    // ── Textos longos ────────────────────────────────────────────
    setIntercorrencias(enf.intercorrencias || '');
    setCondutas(enf.condutas || '');
    setCuidadosEnfermagem(enf.cuidadosEnfermagem || '');

    // ── Baseline do autosave: exatamente o que acabou de ser exibido ──
    // Só o que mudar daqui para frente é considerado edição.
    baselineRef.current = {
      intercorrencias: enf.intercorrencias || '',
      condutas: enf.condutas || '',
      cuidadosEnfermagem: enf.cuidadosEnfermagem || '',
      pulsos: enf.pulsos || '',
      enchimentoCapilar: enf.enchimentoCapilar || '',
      suporteO2: enf.suporteO2 || '',
      esforcoRespiratorio: enf.esforcoRespiratorio || '',
      coloracaoPele: enf.coloracaoPele || '',
      cianose: enf.cianose || '',
      ictericia: enf.ictericia || '',
      diurese: enf.diurese || '',
      diureseCaracteristica: enf.diureseCaracteristica || '',
      acessoVenosoStatus: enf.acessoVenosoStatus || '',
      sinaisFlogisticos: enf.sinaisFlogisticos || false,
      abdome: enf.abdome || 'Flácido, indolor à palpação, ruídos hidroaéreos presentes',
      hemodialise: enf.hemodialise || false,
      acessoHemodialise: enf.acessoHemodialise || '',
    };
    setPronto(true);
  }, [isOpen, currentPatient]);

  // Cálculos Braden
  const bradenScore = Object.values(bradenData).reduce((a, b) => a + Number(b || 0), 0);
  const getBradenRisk = (score) => {
    if (Object.values(bradenData).some(v => v === '')) return "Incompleto";
    if (score <= 9) return "Altíssimo";
    if (score <= 12) return "Alto";
    if (score <= 14) return "Moderado";
    if (score <= 18) return "Baixo";
    return "Sem Risco";
  };
  const bradenRisk = getBradenRisk(bradenScore);

  // Cálculos Morse
  const morseScore = Object.values(morseData).reduce((a, b) => a + Number(b || 0), 0);
  const getMorseRisk = (score) => {
    if (Object.values(morseData).some(v => v === '')) return "Incompleto";
    if (score === 0) return "Sem Risco";
    if (score <= 24) return "Baixo";
    if (score <= 44) return "Médio";
    return "Alto";
  };
  const morseRisk = getMorseRisk(morseScore);

  const handleConfirmAndGenerate = async () => {
    const bradenIncompleto = Object.values(bradenData).some(v => v === '');
    const morseIncompleto = Object.values(morseData).some(v => v === '');

    if (bradenIncompleto || morseIncompleto) {
      alert("⚠️ Atenção: É obrigatório preencher todos os campos das Escalas de Braden e Morse para gerar a evolução.");
      return;
    }

    let auditMessages = [];

    // 1. Salva na coleção externa "indicadores_performance" (Dashboard de Gestão)
    //
    // ⚠️ setDoc com id DETERMINÍSTICO, não addDoc.
    // Antes, cada clique em "Confirmar e Gerar IA" inseria 2 documentos novos.
    // Reconfirmar no mesmo dia (corrigir um escore, refazer o plantão) criava
    // registros duplicados e distorcia as médias de Braden/Morse no painel.
    // Com id fixo por paciente + tipo + dia, reconfirmar ATUALIZA o registro.
    try {
      const basePayload = {
        cpf: currentPatient.cpf || "",
        dataRegistro: new Date(), // O Firebase converte automaticamente para Timestamp
        idInternacao: currentPatient.idInternacao || currentPatient.id || "",
        nomePaciente: currentPatient.nome || ""
      };

      // Chave estável do paciente: idInternacao > id > cpf > nome.
      // Sanitizada para virar id de documento válido (Firestore não aceita "/").
      const chavePaciente = String(
        currentPatient.idInternacao ||
        currentPatient.id ||
        currentPatient.cpf ||
        currentPatient.nome ||
        'sem-id'
      ).replace(/[^A-Za-z0-9_-]/g, '-');

      const bradenCompleto = !Object.values(bradenData).some(v => v === '');
      const morseCompleto  = !Object.values(morseData).some(v => v === '');

      if (bradenCompleto) {
        const bradenPayload = {
          ...basePayload,
          risco: bradenRisk,
          tipo: "BRADEN",
          valor: bradenScore,
          respostas: {
            atividade: BRADEN_OPTS.atividade.find(o => o.v == bradenData.atividade)?.l || "",
            friccaoCisalhamento: BRADEN_OPTS.friccaoCisalhamento.find(o => o.v == bradenData.friccaoCisalhamento)?.l || "",
            mobilidade: BRADEN_OPTS.mobilidade.find(o => o.v == bradenData.mobilidade)?.l || "",
            nutricao: BRADEN_OPTS.nutricao.find(o => o.v == bradenData.nutricao)?.l || "",
            percepcaoSensorial: BRADEN_OPTS.percepcaoSensorial.find(o => o.v == bradenData.percepcaoSensorial)?.l || "",
            umidade: BRADEN_OPTS.umidade.find(o => o.v == bradenData.umidade)?.l || ""
          }
        };
        await setDoc(
          doc(db, "indicadores_performance", `braden_${chavePaciente}_${today}`),
          bradenPayload,
          { merge: true }
        );
        auditMessages.push(`Braden salvo (${bradenScore})`);
      }

      if (morseCompleto) {
        const morsePayload = {
          ...basePayload,
          risco: morseRisk,
          tipo: "MORSE",
          valor: morseScore,
          respostas: {
            auxilioNaMarcha: MORSE_OPTS.auxilioNaMarcha.find(o => o.v == morseData.auxilioNaMarcha)?.l || "",
            diagnosticoSecundario: MORSE_OPTS.diagnosticoSecundario.find(o => o.v == morseData.diagnosticoSecundario)?.l || "",
            estadoMental: MORSE_OPTS.estadoMental.find(o => o.v == morseData.estadoMental)?.l || "",
            historicoDeQuedas: MORSE_OPTS.historicoDeQuedas.find(o => o.v == morseData.historicoDeQuedas)?.l || "",
            marcha: MORSE_OPTS.marcha.find(o => o.v == morseData.marcha)?.l || "",
            terapiaEndovenosa: MORSE_OPTS.terapiaEndovenosa.find(o => o.v == morseData.terapiaEndovenosa)?.l || ""
          }
        };
        await setDoc(
          doc(db, "indicadores_performance", `morse_${chavePaciente}_${today}`),
          morsePayload,
          { merge: true }
        );
        auditMessages.push(`Morse salvo (${morseScore})`);
      }
    } catch (error) {
      console.error("Erro ao salvar indicadores_performance:", error);
      alert("Aviso: Erro ao salvar as escalas no dashboard de gestão. Verifique a conexão.");
    }

    // 2. Salva localmente no paciente para manter a memória do modal
    const escalasDiarias = currentPatient.enfermagem?.escalas_diarias || {};
    const escalasHojePayload = {
      braden: { score: bradenScore, risco: bradenRisk, detalhes: bradenData },
      morse: { score: morseScore, risco: morseRisk, detalhes: morseData }
    };
    updateNested("enfermagem", "escalas_diarias", { 
      ...escalasDiarias, 
      [today]: escalasHojePayload
    });

    // Salva resultado consolidado do Braden e Morse no documento do paciente
    updateNested("enfermagem", "bradenResult", bradenScore);
    updateNested("enfermagem", "bradenRisk", bradenRisk);
    updateNested("enfermagem", "morseResult", morseScore);
    updateNested("enfermagem", "morseRisk", morseRisk);

    // 🔑 MUTAÇÃO DIRETA no currentPatient (mesmo padrão dos dispositivos)
    // Garante que o gerador de evolução (onGenerateAI) enxergue as escalas de hoje na MESMA chamada
    if (!currentPatient.enfermagem) currentPatient.enfermagem = {};
    if (!currentPatient.enfermagem.escalas_diarias) currentPatient.enfermagem.escalas_diarias = {};
    currentPatient.enfermagem.escalas_diarias[today] = escalasHojePayload;
    currentPatient.enfermagem.bradenResult = bradenScore;
    currentPatient.enfermagem.bradenRisk = bradenRisk;
    currentPatient.enfermagem.morseResult = morseScore;
    currentPatient.enfermagem.morseRisk = morseRisk;

    // 3. Lógica Bidirecional de Dispositivos (Corrigido para salvar em "enfermagem")
    if (!initialCvc && cvcActive) {
      updateNested("enfermagem", "cvcData", today);
      updateNested("enfermagem", "cvcLocal", cvcLocal);
      updateNested("enfermagem", "cvcRetiradaData", "");
      auditMessages.push("CVC instalado");
    } else if (initialCvc && !cvcActive) {
      updateNested("enfermagem", "cvcRetiradaData", today);
      // Mutação direta no currentPatient para o buildNursingAIPrompt enxergar
      currentPatient.enfermagem.cvcRetiradaData = today;
      auditMessages.push("CVC retirado");
    }

    if (!initialShiley && shileyActive) {
      updateNested("enfermagem", "shileyData", today);
      updateNested("enfermagem", "shileyLocal", shileyLocal)
      updateNested("enfermagem", "shileyRetiradaData", "");
      auditMessages.push("Shiley instalado");
    } else if (initialShiley && !shileyActive) {
      updateNested("enfermagem", "shileyRetiradaData", today);
      // Mutação direta no currentPatient para o buildNursingAIPrompt enxergar
      currentPatient.enfermagem.shileyRetiradaData = today;
      auditMessages.push("Shiley retirado");
    }

    if (!initialSvd && svdActive) {
      updateNested("enfermagem", "svdData", today);
      updateNested("enfermagem", "svdLocal", "");
      updateNested("enfermagem", "svdRetiradaData", "");
      auditMessages.push("SVD instalada");
    } else if (initialSvd && !svdActive) {
      updateNested("enfermagem", "svdRetiradaData", today);
      // Mutação direta no currentPatient para o buildNursingAIPrompt enxergar
      currentPatient.enfermagem.svdRetiradaData = today;
      auditMessages.push("SVD retirada");
    }

    if (auditMessages.length > 0) {
      handleBlurSave(`Enfermagem: Checklist Diário (${auditMessages.join(', ')})`);
    }

    // 4. Salva intercorrências e condutas primeiro
    if (intercorrencias) {
      updateNested("enfermagem", "intercorrencias", intercorrencias);
    }
    if (condutas) {
      updateNested("enfermagem", "condutas", condutas);
    }

    // Salva dados de Hemodiálise
    updateNested("enfermagem", "hemodialise", hemodialise);
    updateNested("enfermagem", "acessoHemodialise", acessoHemodialise);

    // Salva dados da Avaliação Física
    updateNested("enfermagem", "pulsos", pulsos);
    updateNested("enfermagem", "enchimentoCapilar", enchimentoCapilar);
    updateNested("enfermagem", "suporteO2", suporteO2);
    updateNested("enfermagem", "esforcoRespiratorio", esforcoRespiratorio);
    updateNested("enfermagem", "coloracaoPele", coloracaoPele);
    updateNested("enfermagem", "cianose", cianose);
    updateNested("enfermagem", "ictericia", ictericia);
    updateNested("enfermagem", "diurese", diurese);
    updateNested("enfermagem", "diureseCaracteristica", diureseCaracteristica);
    updateNested("enfermagem", "acessoVenosoStatus", acessoVenosoStatus);
    updateNested("enfermagem", "sinaisFlogisticos", sinaisFlogisticos);
    updateNested("enfermagem", "abdome", abdome);

    // Salva Cuidados de Enfermagem
    if (cuidadosEnfermagem) {
      updateNested("enfermagem", "cuidadosEnfermagem", cuidadosEnfermagem);
    }

    // 🔑 MUTAÇÃO DIRETA no currentPatient (mesmo padrão dos dispositivos)
    // Garante que o buildNursingAIPrompt enxergue os 3 campos na MESMA chamada
    if (!currentPatient.enfermagem) currentPatient.enfermagem = {};
    if (intercorrencias) currentPatient.enfermagem.intercorrencias = intercorrencias;
    if (condutas) currentPatient.enfermagem.condutas = condutas;
    if (cuidadosEnfermagem) currentPatient.enfermagem.cuidadosEnfermagem = cuidadosEnfermagem;

    // 5. Gera evolução passando os valores diretamente (sem depender do state)
    // Flush do autosave antes de fechar: o que foi alterado dentro da janela
    // de debounce (últimos 900 ms) ainda não foi para o Firestore.
    // Antes, handleConfirmAndGenerate chamava onClose() direto e o timer
    // morria no desmonte.
    onGenerateAI(intercorrencias, condutas, cuidadosEnfermagem);
    fecharModal();
  };

  // ════════════════════════════════════════════════════════════════
  // AUTOSAVE DA EVOLUÇÃO DIÁRIA  (BRADEN e MORSE ficam de fora)
  // ----------------------------------------------------------------
  // ESTE BLOCO PRECISA VIR ANTES DO `return null`.
  // hooks (useState/useRef/useEffect) não podem ser chamados depois
  // de um return condicional — o React acusa "Rendered more hooks
  // than during the previous render" ao abrir/fechar o modal.
  // ════════════════════════════════════════════════════════════════
  const [pronto, setPronto] = useState(false);   // hidratação já aplicada?
  const baselineRef = useRef(null);              // último valor já enviado
  const timerAutosaveRef = useRef(null);

  const camposAutosave = {
    intercorrencias,
    condutas,
    cuidadosEnfermagem,
    pulsos,
    enchimentoCapilar,
    suporteO2,
    esforcoRespiratorio,
    coloracaoPele,
    cianose,
    ictericia,
    diurese,
    diureseCaracteristica,
    acessoVenosoStatus,
    sinaisFlogisticos,
    abdome,
    hemodialise,
    acessoHemodialise,
  };

  const assinaturaCampos = JSON.stringify(camposAutosave);

  const gravarEvolucaoAgora = () => {
    if (timerAutosaveRef.current) {
      clearTimeout(timerAutosaveRef.current);
      timerAutosaveRef.current = null;
    }
    if (!db || !currentPatient) return;

    let num = String(
      currentPatient.id !== undefined ? currentPatient.id : currentPatient.leito
    ).replace(/bed_/g, '');
    if (num === '0') num = '1';
    if (!/^\d+$/.test(num)) {
      console.error('[SYS4U] Autosave: id de leito inválido', {
        id: currentPatient.id, leito: currentPatient.leito,
      });
      return;
    }

    // updateDoc com dot-path: grava SÓ os campos da evolução.
    // Não envia o documento inteiro, então não apaga lesoes,
    // escalas_diarias, historicos nem anotacoes.
    const payload = {};
    Object.entries(camposAutosave).forEach(([campo, valor]) => {
      payload[`enfermagem.${campo}`] = valor === undefined || valor === null ? '' : valor;
    });

    updateDoc(doc(db, 'leitos_uti', `bed_${num}`), payload)
      .catch((e) => console.error('[SYS4U] Autosave da evolução falhou:', e));
  };

  useEffect(() => {
    // Só age depois que a hidratação definiu o baseline.
    if (!isOpen || !pronto || !baselineRef.current) return;

    const alterados = Object.entries(camposAutosave)
      .filter(([campo, valor]) => baselineRef.current[campo] !== valor);

    if (alterados.length === 0) return;   // nada mudou → nenhuma escrita

    // (1) Estado do pai em sincronia, para o save() de finalização
    //     não regravar os valores anteriores.
    alterados.forEach(([campo, valor]) => {
      updateNested('enfermagem', campo, valor);
      baselineRef.current[campo] = valor;
    });

    // (2) Firestore com debounce de 900 ms.
    timerAutosaveRef.current = setTimeout(gravarEvolucaoAgora, 900);

    return () => {
      if (timerAutosaveRef.current) clearTimeout(timerAutosaveRef.current);
    };
  }, [assinaturaCampos, isOpen, pronto]);

  // Flush ao fechar: não perde o que foi alterado nos últimos 900 ms.
  const fecharModal = () => {
    gravarEvolucaoAgora();
    onClose();
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
      <div className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] animate-fade-in">
        
        <div className="bg-blue-600 p-4 flex justify-between items-center text-white">
          <div className="flex items-center gap-2">
            <Activity size={24} />
            <h2 className="text-lg font-black tracking-wide">Evolução Diária da Enfermagem</h2>
          </div>
          <button onClick={fecharModal} className="p-1 hover:bg-white/20 rounded-lg transition-colors"><X size={24} /></button>
        </div>

        <div className="p-6 overflow-y-auto bg-slate-50 space-y-6">
          
          {/* BRADEN */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <div className="flex justify-between items-center mb-4 border-b pb-2">
              <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <ShieldAlert size={18} className="text-amber-500" /> Escala de Braden (Risco de LPP)
              </h3>
              <div className="text-right">
                <span className="text-2xl font-black text-blue-600">{bradenScore > 0 ? bradenScore : '-'}</span>
                <span className="text-xs font-bold text-slate-500 ml-2 uppercase">{bradenRisk}</span>
              </div>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {Object.keys(BRADEN_OPTS).map(key => (
                <div key={key}>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">{BRADEN_LABELS[key]}</label>
                  <select 
                    className="w-full p-2 border border-slate-300 rounded-lg outline-none focus:border-blue-500 text-sm font-medium text-slate-700 bg-slate-50"
                    value={bradenData[key]} 
                    onChange={(e) => setBradenData({...bradenData, [key]: e.target.value})}
                  >
                    <option value="">Selecione...</option>
                    {BRADEN_OPTS[key].map(opt => <option key={opt.v} value={opt.v}>{opt.l}</option>)}
                  </select>
                </div>
              ))}
            </div>
          </div>

          {/* MORSE */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <div className="flex justify-between items-center mb-4 border-b pb-2">
              <h3 className="text-sm font-bold text-slate-800 flex items-center gap-2">
                <ShieldAlert size={18} className="text-amber-500" /> Escala de Morse (Risco de Queda)
              </h3>
              <div className="text-right">
                <span className="text-2xl font-black text-blue-600">{morseScore > 0 || Object.values(morseData).some(v=>v!=="") ? morseScore : '-'}</span>
                <span className="text-xs font-bold text-slate-500 ml-2 uppercase">{morseRisk}</span>
              </div>
            </div>
            
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              {Object.keys(MORSE_OPTS).map(key => (
                <div key={key}>
                  <label className="block text-xs font-bold text-slate-500 uppercase mb-1">{MORSE_LABELS[key]}</label>
                  <select 
                    className="w-full p-2 border border-slate-300 rounded-lg outline-none focus:border-blue-500 text-sm font-medium text-slate-700 bg-slate-50"
                    value={morseData[key]} 
                    onChange={(e) => setMorseData({...morseData, [key]: e.target.value})}
                  >
                    <option value="">Selecione...</option>
                    {MORSE_OPTS[key].map(opt => <option key={opt.v} value={opt.v}>{opt.l}</option>)}
                  </select>
                </div>
              ))}
            </div>
          </div>

          {/* DISPOSITIVOS */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <h3 className="text-sm font-bold text-slate-800 mb-4 flex items-center gap-2 border-b pb-2">
              <Syringe size={18} className="text-blue-500" /> Checagem de Dispositivos Invasivos
            </h3>
            
            <p className="text-xs text-slate-500 mb-4">
              Marque se o paciente iniciou o uso hoje, ou desmarque caso o dispositivo tenha sido sacado.
            </p>

            <div className="space-y-3">
              <div className={`p-3 rounded-lg border transition-colors ${cvcActive ? 'bg-blue-50 border-blue-200' : 'bg-slate-50 border-slate-200'}`}>
                <label className="flex items-center justify-between cursor-pointer">
                  <div className="flex items-center gap-3">
                    <input type="checkbox" checked={cvcActive} onChange={(e) => setCvcActive(e.target.checked)} className="w-5 h-5 text-blue-600 rounded" />
                    <span className="text-sm font-bold text-slate-700">Cateter Venoso Central (CVC)</span>
                  </div>
                  {!initialCvc && cvcActive && <span className="text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded">Será instalado hoje</span>}
                  {initialCvc && !cvcActive && <span className="text-xs font-bold text-red-500 bg-red-50 px-2 py-1 rounded">Será baixado hoje</span>}
                </label>
                {/* 🔥 Select do local aparece apenas quando marcado */}
                {cvcActive && (
                  <div className="mt-2 ml-8">
                    <select
                      value={cvcLocal}
                      onChange={(e) => setCvcLocal(e.target.value)}
                      className="w-full p-2 border border-blue-200 rounded-lg outline-none focus:border-blue-500 text-sm font-medium text-slate-700 bg-white"
                    >
                      <option value="">Selecione o local...</option>
                      <option disabled className="font-bold text-slate-400">─── Acesso Central (CVC) ───</option>
                      <option value="Subclávia D">Subclávia D</option>
                      <option value="Subclávia E">Subclávia E</option>
                      <option value="Jugular Interna D">Jugular Interna D</option>
                      <option value="Jugular Interna E">Jugular Interna E</option>
                      <option value="Femoral D">Femoral D</option>
                      <option value="Femoral E">Femoral E</option>
                      <option disabled className="font-bold text-slate-400">─── PICC ───</option>
                      <option value="PICC MSD">PICC MSD</option>
                      <option value="PICC MSE">PICC MSE</option>
                    </select>
                  </div>
                )}
              </div>

              <div className={`p-3 rounded-lg border transition-colors ${shileyActive ? 'bg-blue-50 border-blue-200' : 'bg-slate-50 border-slate-200'}`}>
                <label className="flex items-center justify-between cursor-pointer">
                  <div className="flex items-center gap-3">
                    <input type="checkbox" checked={shileyActive} onChange={(e) => setShileyActive(e.target.checked)} className="w-5 h-5 text-blue-600 rounded" />
                    <span className="text-sm font-bold text-slate-700">Cateter de Hemodiálise (Shiley)</span>
                  </div>
                  {!initialShiley && shileyActive && <span className="text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded">Será instalado hoje</span>}
                  {initialShiley && !shileyActive && <span className="text-xs font-bold text-red-500 bg-red-50 px-2 py-1 rounded">Será baixado hoje</span>}
                </label>
                {/* 🔥 Select do local aparece apenas quando marcado */}
                {shileyActive && (
                  <div className="mt-2 ml-8">
                    <select
                      value={shileyLocal}
                      onChange={(e) => setShileyLocal(e.target.value)}
                      className="w-full p-2 border border-blue-200 rounded-lg outline-none focus:border-blue-500 text-sm font-medium text-slate-700 bg-white"
                    >
                      <option value="">Local...</option>
                      <option value="VJID">VJID</option>
                      <option value="VJIE">VJIE</option>
                      <option value="VSCD">VSCD</option>
                      <option value="VSCE">VSCE</option>
                      <option value="VFID">VFID</option>
                      <option value="VFIE">VFIE</option>
                    </select>
                  </div>
                )}
              </div>

              <div className={`p-3 rounded-lg border transition-colors ${svdActive ? 'bg-blue-50 border-blue-200' : 'bg-slate-50 border-slate-200'}`}>
                <label className="flex items-center justify-between cursor-pointer">
                  <div className="flex items-center gap-3">
                    <input type="checkbox" checked={svdActive} onChange={(e) => setSvdActive(e.target.checked)} className="w-5 h-5 text-blue-600 rounded" />
                    <span className="text-sm font-bold text-slate-700">Sonda Vesical de Demora (SVD)</span>
                  </div>
                  {!initialSvd && svdActive && <span className="text-xs font-bold text-emerald-600 bg-emerald-50 px-2 py-1 rounded">Será instalada hoje</span>}
                  {initialSvd && !svdActive && <span className="text-xs font-bold text-red-500 bg-red-50 px-2 py-1 rounded">Será baixada hoje</span>}
                </label>
                {svdActive && (
                  <div className="mt-2 ml-8">
                    <input 
                      type="date" 
                      className="w-full p-2 border border-blue-200 rounded-lg outline-none focus:border-blue-500 text-sm bg-white"
                      value={currentPatient.enfermagem?.svdData || today}
                      disabled
                    />
                    <p className="text-[10px] text-slate-400 mt-1">Data de inserção registrada na admissão</p>
                  </div>
                )}
              </div>

              {/* HEMODIÁLISE */}
              <div className={`p-3 rounded-lg border transition-colors ${hemodialise ? 'bg-blue-50 border-blue-200' : 'bg-slate-50 border-slate-200'}`}>
                <label className="flex items-center justify-between cursor-pointer">
                  <div className="flex items-center gap-3">
                    <input type="checkbox" checked={hemodialise} onChange={(e) => setHemodialise(e.target.checked)} className="w-5 h-5 text-blue-600 rounded" />
                    <span className="text-sm font-bold text-slate-700">Hemodiálise</span>
                  </div>
                </label>
                {hemodialise && (
                  <div className="mt-2 ml-8">
                    <select
                      value={acessoHemodialise}
                      onChange={(e) => setAcessoHemodialise(e.target.value)}
                      className="w-full p-2 border border-blue-200 rounded-lg outline-none focus:border-blue-500 text-sm font-medium text-slate-700 bg-white"
                    >
                      <option value="">Tipo de Acesso...</option>
                      <option value="Permcath">Permcath</option>
                      <option value="FAV">Fístula Arteriovenosa (FAV)</option>
                    </select>
                  </div>
                )}
              </div>
            </div>
          </div>

          {/* AVALIAÇÃO FÍSICA */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <h3 className="text-sm font-bold text-slate-800 mb-4 flex items-center gap-2 border-b pb-2">
              <Activity size={18} className="text-blue-500" /> Avaliação Física
            </h3>
            <div className="grid md:grid-cols-2 lg:grid-cols-3 gap-4">
              {/* Pulsos Periféricos */}
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Pulsos Periféricos</label>
                <select className="w-full p-2 border border-slate-300 rounded-lg outline-none focus:border-blue-500 text-sm bg-slate-50" value={pulsos} onChange={(e) => setPulsos(e.target.value)}>
                  <option value="">Selecione...</option>
                  <option value="Cheios e simétricos">Cheios e simétricos</option>
                  <option value="Cheios e assimétricos">Cheios e assimétricos</option>
                  <option value="Fracos">Fracos</option>
                  <option value="Ausentes">Ausentes</option>
                </select>
              </div>
              {/* Enchimento Capilar */}
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Enchimento Capilar</label>
                <select className="w-full p-2 border border-slate-300 rounded-lg outline-none focus:border-blue-500 text-sm bg-slate-50" value={enchimentoCapilar} onChange={(e) => setEnchimentoCapilar(e.target.value)}>
                  <option value="">Selecione...</option>
                  <option value="< 3 segundos">&lt; 3 segundos</option>
                  <option value="≥ 3 segundos">≥ 3 segundos</option>
                </select>
              </div>
              {/* Suporte de O2 */}
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Suporte de O₂</label>
                <select className="w-full p-2 border border-slate-300 rounded-lg outline-none focus:border-blue-500 text-sm bg-slate-50" value={suporteO2} onChange={(e) => setSuporteO2(e.target.value)}>
                  <option value="">Selecione...</option>
                  <option value="Ar Ambiente">Ar Ambiente</option>
                  <option value="Cateter Nasal">Cateter Nasal</option>
                  <option value="Máscara de Venturi">Máscara de Venturi</option>
                  <option value="Máscara não Reinalante">Máscara não Reinalante</option>
                  <option value="VM (Ventilação Mecânica)">VM (Ventilação Mecânica)</option>
                  <option value="VNI">VNI</option>
                  <option value="TQT">Macronebulização por TQT</option>
                </select>
              </div>
              {/* Esforço Respiratório */}
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Esforço Respiratório</label>
                <select className="w-full p-2 border border-slate-300 rounded-lg outline-none focus:border-blue-500 text-sm bg-slate-50" value={esforcoRespiratorio} onChange={(e) => setEsforcoRespiratorio(e.target.value)}>
                  <option value="">Selecione...</option>
                  <option value="Leve">Leve</option>
                  <option value="Moderado">Moderado</option>
                  <option value="Severo">Severo</option>
                  <option value="Sem esforço">Sem esforço</option>
                </select>
              </div>
              {/* Coloração da Pele */}
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Coloração da Pele</label>
                <select className="w-full p-2 border border-slate-300 rounded-lg outline-none focus:border-blue-500 text-sm bg-slate-50" value={coloracaoPele} onChange={(e) => setColoracaoPele(e.target.value)}>
                  <option value="">Selecione...</option>
                  <option value="Normocorado">Normocorado</option>
                  <option value="Hipocorado +/4">Hipocorado +/4</option>
                  <option value="Hipocorado ++/4">Hipocorado ++/4</option>
                  <option value="Hipocorado +++/4">Hipocorado +++/4</option>
                  <option value="Hipocorado ++++/4">Hipocorado ++++/4</option>
                </select>
              </div>
              {/* Cianose */}
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Cianose</label>
                <select className="w-full p-2 border border-slate-300 rounded-lg outline-none focus:border-blue-500 text-sm bg-slate-50" value={cianose} onChange={(e) => setCianose(e.target.value)}>
                  <option value="">Selecione...</option>
                  <option value="Acianótico">Acianótico</option>
                  <option value="Cianótico">Cianótico</option>
                </select>
              </div>
              {/* Icterícia */}
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Icterícia</label>
                <select className="w-full p-2 border border-slate-300 rounded-lg outline-none focus:border-blue-500 text-sm bg-slate-50" value={ictericia} onChange={(e) => setIctericia(e.target.value)}>
                  <option value="">Selecione...</option>
                  <option value="Anictérico">Anictérico</option>
                  <option value="Ictérico +/4">Ictérico +/4</option>
                  <option value="Ictérico ++/4">Ictérico ++/4</option>
                  <option value="Ictérico +++/4">Ictérico +++/4</option>
                  <option value="Ictérico ++++/4">Ictérico ++++/4</option>
                </select>
              </div>
              {/* Diurese */}
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Diurese</label>
                <select className="w-full p-2 border border-slate-300 rounded-lg outline-none focus:border-blue-500 text-sm bg-slate-50" value={diurese} onChange={(e) => setDiurese(e.target.value)}>
                  <option value="">Selecione...</option>
                  <option value="Presente">Presente</option>
                  <option value="Ausente">Ausente</option>
                </select>
              </div>
              {/* Característica da Diurese */}
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Característica da Diurese</label>
                <select className="w-full p-2 border border-slate-300 rounded-lg outline-none focus:border-blue-500 text-sm bg-slate-50" value={diureseCaracteristica} onChange={(e) => setDiureseCaracteristica(e.target.value)}>
                  <option value="">Selecione...</option>
                  <option value="Clara">Clara</option>
                  <option value="Turva">Turva</option>
                  <option value="Concentrada">Concentrada</option>
                  <option value="Hematúrica">Hematúrica</option>
                  <option value="Sanguinolenta">Sanguinolenta</option>
                </select>
              </div>
              {/* Acesso Venoso */}
              <div>
                <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Acesso Venoso</label>
                <select className="w-full p-2 border border-slate-300 rounded-lg outline-none focus:border-blue-500 text-sm bg-slate-50" value={acessoVenosoStatus} onChange={(e) => setAcessoVenosoStatus(e.target.value)}>
                  <option value="">Selecione...</option>
                  <option value="Pérvio">Pérvio</option>
                  <option value="Obstruído">Obstruído</option>
                </select>
              </div>
              {/* Sinais Flogísticos */}
              <div className="flex items-center">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input type="checkbox" className="w-3.5 h-3.5 rounded" checked={sinaisFlogisticos} onChange={(e) => setSinaisFlogisticos(e.target.checked)} />
                  Sinais Flogísticos
                </label>
              </div>
            </div>
            {/* Avaliação do Abdome */}
            <div className="mt-4">
              <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Avaliação do Abdome</label>
              <textarea
                className="w-full p-3 border border-slate-300 rounded-lg outline-none focus:border-blue-500 text-sm bg-slate-50 resize-y h-16"
                value={abdome}
                onChange={(e) => setAbdome(e.target.value)}
              />
            </div>
          </div>

          {/* INTERCORRÊNCIAS E CONDUTAS */}
          <div className="grid md:grid-cols-2 gap-4">
            <div className="p-4 bg-white border rounded-xl shadow-sm">
              <h4 className="font-bold text-slate-700 mb-2 text-sm flex items-center gap-2"><AlertCircle size={16} className="text-orange-500" /> Intercorrências</h4>
              <textarea 
                className="w-full p-3 border rounded-lg h-24 text-sm outline-none focus:ring-2 focus:ring-orange-100 bg-slate-50 focus:bg-white transition-colors whitespace-pre-wrap" 
                placeholder="Relate as intercorrências do plantão aqui..." 
                value={intercorrencias}
                onChange={(e) => setIntercorrencias(e.target.value)}
              />
            </div>
            <div className="p-4 bg-white border rounded-xl shadow-sm">
              <h4 className="font-bold text-slate-700 mb-2 text-sm flex items-center gap-2"><CheckCircle size={16} className="text-green-500" /> Condutas</h4>
              <textarea 
                className="w-full p-3 border rounded-lg h-24 text-sm outline-none focus:ring-2 focus:ring-green-100 bg-slate-50 focus:bg-white transition-colors whitespace-pre-wrap" 
                placeholder="Plano de cuidados e condutas tomadas..." 
                value={condutas}
                onChange={(e) => setCondutas(e.target.value)}
              />
            </div>
          </div>

          {/* CUIDADOS DE ENFERMAGEM */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm">
            <h3 className="text-sm font-bold text-slate-800 mb-4 flex items-center gap-2 border-b pb-2">
              <CheckCircle size={18} className="text-green-500" /> Cuidados de Enfermagem
            </h3>
            <textarea
              className="w-full p-3 border border-slate-300 rounded-lg outline-none focus:border-green-500 text-sm bg-slate-50 resize-y h-28 leading-relaxed"
              value={cuidadosEnfermagem}
              onChange={(e) => setCuidadosEnfermagem(e.target.value)}
              placeholder="Instalação em leito, identificação e orientações ao paciente/acompanhante..."
            />
          </div>

        </div>

        <div className="bg-white border-t border-slate-200 p-4 flex justify-end gap-3">
          <button onClick={fecharModal} className="px-5 py-2.5 rounded-xl font-bold text-slate-500 hover:bg-slate-100 transition-colors">Cancelar</button>
          <button onClick={handleConfirmAndGenerate} className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 text-white font-bold rounded-xl shadow-md transition-colors flex items-center gap-2">
            <BrainCircuit size={18} /> Confirmar e Gerar IA
          </button>
        </div>

      </div>
    </div>
  );
};

export default ModalChecklistEnfermagem;