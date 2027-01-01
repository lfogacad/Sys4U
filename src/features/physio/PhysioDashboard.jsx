import React, { useEffect, useState, useRef } from 'react';
import { UserPlus, Calendar, X, Wind, Activity, Move, FileText, Shield, ClipboardCheck, ClipboardSignature, CheckCircle2, Trash2, 
         Target, Printer, PlusCircle, Lock, AlertTriangle, Edit3, History, RefreshCw, ChevronDown, ChevronRight,
         Gauge, Timer, ArrowUpCircle, ClipboardList, BicepsFlexed, Map, ChartLine, TestTube, Stethoscope } from 'lucide-react';
import { SUPORTE_RESP_OPTS, MODOS_VM, ASPECTO_SECRECAO, COLORACAO_SECRECAO, QTD_SECRECAO, 
         MOBILIZACAO, ICU_MOBILITY_SCALE, GASOMETRIA_PARAMS } from '../../constants/clinicalLists';
import { formatDateDDMM } from '../../utils/core';
import { LineChart, Line, XAxis, YAxis, CartesianGrid, Tooltip, Legend, ResponsiveContainer } from 'recharts';
import PhysioEvoModal from '../../components/modals/PhysioEvoModal';
import { ModalPortal } from '../../components/ModuloUTI';
import { collection, query, where, getDocs, doc, updateDoc, deleteField } from 'firebase/firestore';
import { db } from '../../config/firebase';

const PhysioDashboard = ({ currentPatient, userProfile, isEditable, uniqueGasoCols, patients, activeTab, setPatients, save, handlePhysioAdmission, handleViewPhysioAdmission, clearDate, updateP, updateNested, handleBlurSave, setShowVmFlowsheet, handleSuporteChange, toggleArrayItem, calculateExchangeDate, isDeviceExpired, handlePrintGasometria, handleGeneratePhysioEvo, getTempoVMText, isOverviewEditable, localEditRef }) => {
  
  // 🔥 NOVO: Estado para controlar as sub-abas da Fisioterapia
  const [activePhysioTab, setActivePhysioTab] = useState('suporte');

  const [editingHora, setEditingHora] = useState({}); // { "23/06 (Adm)": "10:00", ... }

  const [showAcoesFisio, setShowAcoesFisio] = useState(false);

  const [listaMedicos, setListaMedicos] = useState([]);

  const [gasoDraft, setGasoDraft] = useState({});
  const [gasoModalOpen, setGasoModalOpen] = useState(false);
  const [gasoNovaData, setGasoNovaData] = useState("");
  const [gasoNovaHora, setGasoNovaHora] = useState("");
  const [gasoNovoTipo, setGasoNovoTipo] = useState("arterial");
  
  const [showRegistrosFisio, setShowRegistrosFisio] = useState(false);
  const [showEvolucaoModal, setShowEvolucaoModal] = useState(false);
  const [evolucaoData, setEvolucaoData] = useState({
    estadoGeral: "",
    sistemaNervoso: "",
    sistemaRespiratorio: "",
    sistemaCardiovascular: "",
    sistemaDigestivo: "",
    sistemaMusculoesqueletico: "",
    intercorrencias: "",
    condutas: "",
    planoMetas: "",
    // Mobilização como array (para os checkboxes)
    mobilizacao: [],
    // Escalas
    mrcScore: "",
    ims: ""
  });

  const [modalAspiracaoFisio, setModalAspiracaoFisio] = useState({
  isOpen: false,
  horario: "08:00", // Inicializa com um horário padrão fluido
  sistema: "",      // Aberto / Fechado
  viaAerea: "",      // TOT / TQT / VAS
  quantidade: "",    // Pequena / Moderada / Grande / Abundante
  caracteristica: "",// Fluida / Espessa / Mucoide...
  coloracao: "",     // Transparente / Esbranquiçada...
  oxigenacaoPre: "",
  intercorrencias: ""
});

  const [modalVNI, setModalVNI] = useState({
  isOpen: false,
  horario: "08:00",
  modo: "",       // BIPAP, CPAP, PSV
  ipap: "",
  epap: "",
  peep: "",
  ps: "",
  o2: "",         // Serve para O2 (L/min) ou FiO2 (%) dependendo do modo
  tempo: "",
  unidadeTempo: "minutos",
  fr: "",
  spo2: ""
});

const [modalIOT, setModalIOT] = useState(null);

const [modalTRE, setModalTRE] = useState({
  isOpen: false,
  step: 1,               // NOVO: Controla a tela (1 = Checklist, 2 = Parâmetros)
  checklist: {},         // NOVO: Armazena as respostas do checklist
  horario: "08:00",
  cuffLeakFeito: false,
  cuffLeakResultado: "", // Positivo, Negativo
  modo: "",              // Tubo T, PSV, CPAP
  o2: "",                // Para Tubo T
  ps: "",                // Para PSV
  peep: "",              // Para PSV e CPAP
  fio2: "",              // Para PSV e CPAP
  duracao: "",           // em minutos
  irrs: "",              // Índice de Respiração Rápida e Superficial (Tobin)
  desfecho: ""           // Sucesso, Falha
});

  const [alertaTRE, setAlertaTRE] = useState({ isOpen: false, naoCumpridos: [] });

  const [modalMobilizacao, setModalMobilizacao] = useState({
  isOpen: false,
  horario: "08:00",
  tipoExercicio: "", // Ativo, Ativo-Assistido, Passivo
  alongamentoFeito: false,
  alongamentoSeries: "3",
  alongamentoReps: "10",
  selecionados: [], // Armazena apenas as strings dos exercícios marcados
  parametros: {},   // Armazena { "Nome Exercicio": { series: "3", reps: "10", carga: "Livre" } }
  outrosTronco: ""
});

// Função para marcar/desmarcar exercícios e inicializar seus parâmetros
const toggleExercicio = (nome, isParametrizado = false) => {
  setModalMobilizacao(prev => {
    const jaSelecionado = prev.selecionados.includes(nome);
    const novosSelecionados = jaSelecionado
      ? prev.selecionados.filter(i => i !== nome)
      : [...prev.selecionados, nome];

    let novosParametros = { ...prev.parametros };
    if (!jaSelecionado && isParametrizado) {
      novosParametros[nome] = { series: "3", reps: "10", carga: "Livre" };
    } else if (jaSelecionado && isParametrizado) {
      delete novosParametros[nome];
    }

    return { ...prev, selecionados: novosSelecionados, parametros: novosParametros };
  });
};

const updateParamExercicio = (nome, campo, valor) => {
  setModalMobilizacao(prev => ({
    ...prev,
    parametros: {
      ...prev.parametros,
      [nome]: { ...prev.parametros[nome], [campo]: valor }
    }
  }));
};

// Listas estáticas baseadas no seu protocolo
const LISTAS_MOBILIZACAO = {
  mmss: ['Flexão e extensão de ombros', 'Abdução e adução de ombros', 'Flexão e extensão de cotovelos', 'Preensão palmar e abertura das mãos'],
  mmiiParam: ['Flexão de quadril', 'Extensão de joelhos', 'Flexão de joelhos', 'Flexão plantar e dorsiflexão de tornozelos'],
  mmiiSimples: ['Panturrilhas em pé', 'Senta-levanta', 'Miniagachamentos'],
  tronco: ['Controle postural em sedestação', 'Deslocamentos laterais e ântero-posteriores', 'Alcance funcional', 'Rotação de tronco'],
  condicionamento: ['Transferência leito-poltrona', 'Sedestação em poltrona', 'Ortostatismo assistido', 'Marcha estacionária', 'Deambulação assistida', 'Deambulação independente', 'Passeio externo']
};

  const [modalExtubacao, setModalExtubacao] = useState({
  isOpen: false,
  horario: "08:00",
  // 1. Drive e Proteção
  nivelConscienciaOk: false, // Paciente cooperativo / obedece comandos
  tosseEficaz: false,       // Força de tosse adequada
  secrecaoControlada: false, // Pouca/moderada aspiração nas últimash
  // 2. Critérios do TRE e Balanço
  treSucesso: false,         // Passou no TRE anterior
  cuffLeakNegativo: false,   // Sem edema de glote detectado
  balancoHidricoOk: false,   // Estável ou negativo nas últimas 24h
  // 3. Preditivos Mecânicos
  fio2Adequada: false,       // FiO2 <= 40% antes de desmamar
  peepAdequada: false,       // PEEP <= 5-8 cmH2O
  // 4. Desfecho Final
  procedimentoRealizado: "", // "Extubado com sucesso", "Falha imediata / Reintubado", "Adiado por critérios de segurança"
  dispositivoPosExtubacao: ""// Cateter de O2, Máscara de Venturi, VNI Profilática, VNI Terapêutica, Cateter de Alto Fluxo (CNAF)
});

  // =========================================================================
  // ESTADOS E FUNÇÕES DO MODAL DE TROCA DE VIA AÉREA
  // =========================================================================
  const [modalTrocaVA, setModalTrocaVA] = useState({ isOpen: false, tipo: "", data: "" });

  const [modalTrocaTOT, setModalTrocaTOT] = useState({
    isOpen: false,
    data: '',
    horario: '',
    tipo: '',            // 'TOT' ou 'TQT'
    numeroCannula: '',
    motivo: '',
    motivoOutro: '',
    intercorrencias: [], // lista de intercorrências marcadas
    observacao: ''
  });  

  const [modalTitularPeep, setModalTitularPeep] = useState({
    isOpen: false,
    etapa: 1, // 1=Parâmetros prévios, 2=PEEP inicial pós-recrutamento, 3=Tabela de titulação, 4=PEEP utilizada + parâmetros após
    data: '',
    pre: { hora: '', spo2: '', pa: '', fc: '', fio2: '', peep: '', vc: '', fr: '', pinsp: '' },
    peepInicialPos: '',
    linhas: [], // tabela dinâmica gerada a partir da PEEP inicial
    peepUtilizada: '',
    pos: { hora: '', spo2: '', pa: '', fc: '', fio2: '', peep: '', vc: '', fr: '', pinsp: '' }
  });  

  const salvarTrocaVA = () => {
    // Define qual campo será salvo na base de dados (TOT ou TQT)
    const campo = modalTrocaVA.tipo === 'TOT' ? 'dataUltimaTrocaTOT' : 'dataUltimaTrocaTQT';
    
    updateP(campo, modalTrocaVA.data);
    handleBlurSave(`Fisioterapia: Editou Última Troca de ${modalTrocaVA.tipo}`);
    
    if (typeof registrarLogAuditoria === "function") {
      registrarLogAuditoria(`VIA AÉREA: TROCA ${modalTrocaVA.tipo}`, `Data alterada para: ${modalTrocaVA.data || "Vazio"}`, currentPatient.id, currentPatient.nome);
    }
    
    setModalTrocaVA({ isOpen: false, tipo: "", data: "" });
  };

  const salvarTrocaTOT = () => {
    if (!modalTrocaTOT.horario || !modalTrocaTOT.tipo) return;

    const now = new Date();
    let dataRegistro = modalTrocaTOT.data || `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
    // Converte o formato do input date (AAAA-MM-DD) para DD/MM/AAAA
    if (/^\d{4}-\d{2}-\d{2}$/.test(dataRegistro)) {
      const [a, m, d] = dataRegistro.split('-');
      dataRegistro = `${d}/${m}/${a}`;
    }

    const motivoFinal = modalTrocaTOT.motivo === 'Infecção local / outro'
      ? (modalTrocaTOT.motivoOutro || 'Infecção local / outro')
      : modalTrocaTOT.motivo;

    // Monta o texto descritivo que irá para o histórico/visualização
    const intercorrenciasTexto = (modalTrocaTOT.intercorrencias || []).length > 0
      ? ` Intercorrências: ${modalTrocaTOT.intercorrencias.join(', ')}.`
      : ' Sem intercorrências.';
    const textoProcedimento = `Realizada troca de ${modalTrocaTOT.tipo} (cânula nº ${modalTrocaTOT.numeroCannula || 'N/I'}). Motivo: ${motivoFinal || 'N/I'}.${intercorrenciasTexto}${modalTrocaTOT.observacao ? ` Observação: ${modalTrocaTOT.observacao}` : ''}`;
   
    const registro = {
      id: `troca_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      data: dataRegistro,
      horario: modalTrocaTOT.horario,
      tipo: modalTrocaTOT.tipo,
      numeroCannula: modalTrocaTOT.numeroCannula || '',
      motivo: motivoFinal || '',
      intercorrencias: modalTrocaTOT.intercorrencias || [],
      observacao: modalTrocaTOT.observacao || '',
      textoFormatado: textoProcedimento
    };

    const historico = Array.isArray(currentPatient?.physio?.historicoTrocaVA) ? currentPatient.physio.historicoTrocaVA : [];
    updateNested("physio", "historicoTrocaVA", [...historico, registro]);

    // Atualiza também o "mais recente" para exibição rápida (opcional)
    updateNested("physio", "dataUltimaTroca" + modalTrocaTOT.tipo, dataRegistro);

    handleBlurSave(`Fisioterapia: Troca de ${modalTrocaTOT.tipo} registrada às ${modalTrocaTOT.horario} (${motivoFinal || 'N/I'})`);
    setModalTrocaTOT({ ...modalTrocaTOT, isOpen: false });
  };

  const excluirTrocaVA = (id) => {
    if (!window.confirm("Excluir este registro de troca de via aérea?")) return;
    const historico = Array.isArray(currentPatient?.physio?.historicoTrocaVA) ? currentPatient.physio.historicoTrocaVA : [];
    const novoHistorico = historico.filter(t => t.id !== id);
    updateNested("physio", "historicoTrocaVA", novoHistorico);
    handleBlurSave("Fisioterapia: Excluiu registro de troca de via aérea");
  };

  // Exclusão de Titulação de PEEP — usa updateP (mesmo caminho da gravação)
  const excluirTitulacaoPeep = (id) => {
    if (!window.confirm("Excluir este registro de titulação de PEEP?")) return;
    const historico = Array.isArray(currentPatient?.physio?.historicoTitulacaoPeep)
      ? currentPatient.physio.historicoTitulacaoPeep
      : [];
    const novoHistorico = historico.filter(t => t.id !== id);
    updateP('physio', {
      ...(currentPatient.physio || {}),
      historicoTitulacaoPeep: novoHistorico
    });
    handleBlurSave("Fisioterapia: Excluiu registro de Titulação de PEEP");
  };

  // Exclusão genérica dos procedimentos diários (usa id; fallback por índice para legado)
  const excluirProcedimentoDiario = (id, indiceFallback) => {
    if (!window.confirm("Excluir este registro do dia?\n\nEsta ação não pode ser desfeita.")) return;
    const lista = Array.isArray(currentPatient?.physio?.procedimentosDiarios)
      ? currentPatient.physio.procedimentosDiarios
      : [];
    const nova = id
      ? lista.filter(r => r.id !== id)
      : lista.filter((_, i) => i !== indiceFallback);
    updateNested("physio", "procedimentosDiarios", nova);
    handleBlurSave("Fisioterapia: Excluiu registro de procedimento diário");
  };

  // Exclusão de Checklist IOT — usa save() porque o salvarIOT grava assim
  const excluirIOT = (id) => {
    if (!window.confirm("Excluir este Checklist de IOT?")) return;
    const lista = Array.isArray(currentPatient?.physio?.historicoIOT)
      ? currentPatient.physio.historicoIOT
      : [];
    const nova = lista.filter(r => r.id !== id);

    const atualizado = JSON.parse(JSON.stringify(currentPatient));
    if (!atualizado.physio) atualizado.physio = {};
    atualizado.physio.historicoIOT = nova;
    // Mantém o último registro coerente (se o excluído era o último)
    atualizado.physio.ultimoIOT = nova.length > 0 ? nova[nova.length - 1] : null;

    setPatients(prev => {
      const novos = [...prev];
      novos[activeTab] = atualizado;
      return novos;
    });
    save(atualizado, "Fisioterapia: Excluiu Checklist de IOT");
  };

  // Gera a tabela dinâmica: desce de 2 em 2 até 6 (PEEP par) ou 5 (PEEP ímpar)
  const gerarLinhasTitulacao = (peepInicial) => {
    const inicio = parseInt(peepInicial, 10);
    if (isNaN(inicio) || inicio < 5) return [];
    const linhas = [];
    for (let v = inicio; v >= 5; v -= 2) {
      linhas.push({ peep: v, pplato: '', ppico: '', vc: '', spo2: '' });
    }
    return linhas;
  };

  // Calcula DP e Complacência de uma linha (auto, a partir de Pplatô, PEEP e VC)
  const calcularLinhaTitulacao = (linha) => {
    const pplato = parseFloat(String(linha.pplato).replace(',', '.'));
    const vc = parseFloat(String(linha.vc).replace(',', '.'));
    const dp = (!isNaN(pplato) && pplato >= linha.peep) ? +(pplato - linha.peep).toFixed(1) : '';
    const complacencia = (!isNaN(vc) && dp !== '') ? +(vc / dp).toFixed(1) : '';
    return { ...linha, dp, complacencia };
  };

  // Atualiza um campo de uma linha da tabela
  const atualizarLinhaTitulacao = (idx, campo, valor) => {
    setModalTitularPeep(p => {
      const linhas = p.linhas.map((l, i) => (i === idx ? { ...l, [campo]: valor } : l));
      return { ...p, linhas };
    });
  };

  const salvarTitulacaoPeep = () => {
    if (!modalTitularPeep.peepUtilizada) return;

    // Data no formato DD-MM-AAAA (sua preferência)
    let dataBr = modalTitularPeep.data || new Date().toISOString().split('T')[0];
    if (/^\d{4}-\d{2}-\d{2}$/.test(dataBr)) {
      const [a, m, d] = dataBr.split('-');
      dataBr = `${d}-${m}-${a}`;
    }

    const tabelaCompleta = modalTitularPeep.linhas.map(calcularLinhaTitulacao);

    // Monta o texto descritivo que irá para o histórico/visualização
    const textoProcedimento = `Titulação de PEEP — PEEP inicial pós-recrutamento: ${modalTitularPeep.peepInicialPos || 'N/I'} cmH₂O. PEEP utilizada: ${modalTitularPeep.peepUtilizada} cmH₂O. SpO₂ pré: ${modalTitularPeep.pre.spo2 || 'N/I'}% → SpO₂ pós: ${modalTitularPeep.pos.spo2 || 'N/I'}%. FiO₂ pré: ${modalTitularPeep.pre.fio2 || 'N/I'}% → FiO₂ pós: ${modalTitularPeep.pos.fio2 || 'N/I'}%.`;

    const registro = {
      id: `peep_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      tipo: 'TitulacaoPEEP',
      data: dataBr,
      horario: modalTitularPeep.pos.hora || modalTitularPeep.pre.hora || '',
      pre: modalTitularPeep.pre,
      peepInicialPos: modalTitularPeep.peepInicialPos,
      tabela: tabelaCompleta,
      peepUtilizada: modalTitularPeep.peepUtilizada,
      pos: modalTitularPeep.pos,
      registradoEm: new Date().toISOString(),
      textoFormatado: textoProcedimento
    };

    const historico = Array.isArray(currentPatient?.physio?.historicoTitulacaoPeep)
      ? currentPatient.physio.historicoTitulacaoPeep
      : [];
    updateP('physio', {
      ...(currentPatient.physio || {}),
      historicoTitulacaoPeep: [...historico, registro]
    });

    handleBlurSave(`Fisioterapia: Registrou Titulação de PEEP (PEEP utilizada: ${modalTitularPeep.peepUtilizada})`);

    if (typeof registrarLogAuditoria === "function") {
      registrarLogAuditoria(
        'VENTILAÇÃO: TITULAÇÃO DE PEEP',
        `PEEP inicial pós-recrutamento: ${modalTitularPeep.peepInicialPos} — PEEP utilizada: ${modalTitularPeep.peepUtilizada} — SpO₂ final: ${modalTitularPeep.pos.spo2 || 'N/I'}`,
        currentPatient.id,
        currentPatient.nome
      );
    }

    setModalTitularPeep({
      isOpen: false, etapa: 1, data: '',
      pre: { hora: '', spo2: '', pa: '', fc: '', fio2: '', peep: '', vc: '', fr: '', pinsp: '' },
      peepInicialPos: '', linhas: [], peepUtilizada: '',
      pos: { hora: '', spo2: '', pa: '', fc: '', fio2: '', peep: '', vc: '', fr: '', pinsp: '' }
    });
  };

  // Estado para controlar o modal do gráfico de O2
  const [showO2History, setShowO2History] = useState(false);

  // === FORMATADORES DE DATA CURTA ===
  const formatShort = (iso) => {
    if (!iso) return "DD/MM/AA";
    const [y, m, d] = iso.split('-');
    if (!y || !m || !d) return iso;
    return `${d}/${m}/${y.slice(-2)}`;
  };

  const getTrocaShort = (iso, hours) => {
    if (!iso) return "";
    const d = new Date(iso + 'T12:00:00');
    d.setHours(d.getHours() + hours);
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yy = String(d.getFullYear()).slice(-2);
    return `${dd}/${mm}/${yy}`;
  };

    // Lista de trocas para o modal (todas, ou filtradas pelo tipo quando informado)
  const historicoTrocasVA = Array.isArray(currentPatient?.physio?.historicoTrocaVA)
    ? currentPatient.physio.historicoTrocaVA
    : [];
  const trocasOrdenadasVA = [...historicoTrocasVA].sort(
    (a, b) => (b.dataISO || '').localeCompare(a.dataISO || '') || (b.horario || '').localeCompare(a.horario || '')
  );
  const trocasExibidasVA = modalTrocaVA?.tipo
    ? trocasOrdenadasVA.filter(t => t.tipo === modalTrocaVA.tipo)
    : trocasOrdenadasVA;

  // ==============================================================
  // EXORCISMO DE DADOS ANTIGOS: ZERA O CUFF AO VIRAR O DIA
  // ==============================================================
  useEffect(() => {
    const checkAndResetCuff = () => {
      if (!currentPatient) return;
      const now = new Date();
      const today = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
      const lastReset = currentPatient.physio?.lastCuffResetDate;

      if (lastReset !== today) {
        if (now.getHours() === 0 && now.getMinutes() === 0) return;
        updateNested("physio", "cuffM", "");
        updateNested("physio", "cuffT", "");
        updateNested("physio", "cuffN", "");
        updateNested("physio", "lastCuffResetDate", today);
      }
    };

    checkAndResetCuff();
    const interval = setInterval(checkAndResetCuff, 60000);
    return () => clearInterval(interval);
  }, [currentPatient?.id]);

  // BUSCA A EQUIPE DE MÉDICOS NO FIREBASE
  useEffect(() => {
    const carregarEquipeMedica = async () => {
      try {
        const profRef = collection(db, "profissionais");
        const q = query(profRef, where("categoria", "==", "Médico")); 
        
        const querySnapshot = await getDocs(q);
        const medicosTemp = [];
        
        querySnapshot.forEach((doc) => {
          medicosTemp.push({ id: doc.id, ...doc.data() });
        });

        medicosTemp.sort((a, b) => (a.nome || "").localeCompare(b.nome || ""));
        
        setListaMedicos(medicosTemp);
      } catch (error) {
        console.error("Erro ao carregar a lista de médicos:", error);
      }
    };

    carregarEquipeMedica();
  }, []);  

  // 🛡️ Preserva rascunhos em andamento quando o listener traz dados do servidor.
  // Sem isso, um snapshot do Firestore apaga o que ainda não foi commitado.
  useEffect(() => {
    setGasoDraft(prev => {
      const chaves = Object.keys(prev);
      if (chaves.length === 0) return prev;   // nada pendente → não mexe
      // Mantém intacto o que está em edição; o servidor não vence o rascunho.
      return prev;
    });
  }, [currentPatient?.id]);

  const onSuporteChange = (novoSuporte) => {
    updateNested("physio", "suporte", novoSuporte);
    updateNested("physio", "parametro", "");
    updateNested("physio", "fiO2", "");
    updateNested("physio", "peep", "");
    updateNested("physio", "volCorrente", "");
    updateNested("physio", "pressaoControlada", "");
    updateNested("physio", "pressaoSuporte", "");
    if (typeof handleSuporteChange === 'function') handleSuporteChange(novoSuporte);
  };

  const handleModoVMChange = (novoModo) => {
    // Aplica os 4 campos. O PhysioDashboard não tem acesso aos refs de trava
    // do ModuloUTI, então delega ao updateNested do pai, que já cuida disso.
    // Salvamos ao final, uma única vez, com o estado já consolidado.
    updateNested("physio", "parametro", novoModo);
    updateNested("physio", "volCorrente", "");
    updateNested("physio", "pressaoControlada", "");
    updateNested("physio", "pressaoSuporte", "");

    // Um único save consolidado, agendado para depois dos setPatients
    setTimeout(() => {
      if (typeof handleBlurSave === "function") {
        handleBlurSave("Fisioterapia: Alterou Modo VM");
      }
    }, 0);
  };

  const handleAcaoFisio = (acao) => console.log("Abrir modal de:", acao);

  // ==============================================================
  // MOTOR DE ORDENAÇÃO DE GASOMETRIA
  // Reconhece a data em: "AAAA-MM-DD", "DD/MM/AAAA", "DD-MM-AAAA",
  // "DD/MM/AA", "DD/MM" (sem ano) — com ou sem sufixo de hora
  // (" - HH:MM", "HH:MM", "HH:MM:SS", ISO "T09:30").
  // Devolve timestamp em ms (compatível com new Date(parseDateForSort(k))).
  // ==============================================================
  const parseDateForSort = (str) => {
    if (!str) return 0;
    const chave = String(str).replace(/[–—]/g, "-").trim();

    let ano, mes, dia;

    // 1) ISO — AAAA-MM-DD, em qualquer posição da chave
    let m = chave.match(/(\d{4})-(\d{2})-(\d{2})/);
    if (m) {
      ano = parseInt(m[1], 10);
      mes = parseInt(m[2], 10);
      dia = parseInt(m[3], 10);
    }

    // 2) DD/MM/AAAA, DD-MM-AAAA, DD/MM/AA ou DD/MM (sem ano)
    if (ano === undefined) {
      m = chave.match(/(\d{1,2})[\/\-](\d{1,2})(?:[\/\-](\d{2,4}))?/);
      if (!m) return 0;
      dia = parseInt(m[1], 10);
      mes = parseInt(m[2], 10);
      if (m[3]) {
        ano = parseInt(m[3], 10);
        if (ano < 100) ano += 2000;
      } else {
        // 🔑 Sem ano na chave: assume o ano corrente e, se a data cair no
        // futuro, recua um ano. É isto que faz "31/12" = 31/12/2026 e
        // "01/01" = 01/01/2027 na virada de ano.
        const hoje = new Date();
        ano = hoje.getFullYear();
        const fimDeHoje = new Date(ano, hoje.getMonth(), hoje.getDate() + 1, 0, 0, 0).getTime();
        if (new Date(ano, mes - 1, dia, 0, 0, 0).getTime() > fimDeHoje) ano -= 1;
      }
    }

    if (!mes || mes < 1 || mes > 12 || !dia || dia < 1 || dia > 31) return 0;

    // 3) Hora (opcional) — serve de desempate para coletas no mesmo dia
    let hora = 0, minuto = 0;
    const hm = chave.match(/(\d{1,2})[:h](\d{2})/);
    if (hm) {
      hora = parseInt(hm[1], 10);
      minuto = parseInt(hm[2], 10);
    }

    return new Date(ano, mes - 1, dia, hora, minuto, 0, 0).getTime();
  };

  // Timestamp de uma coluna de gasometria: usa o `_data` (ISO, com ano) do
  // próprio registro; só cai no parse da chave quando o registro não tem `_data`.
  const tsGasoCol = (col) => {
    const reg = currentPatient?.gasometriaHistory?.[col] || {};
    const iso = reg._data;
    if (iso && /^\d{4}-\d{2}-\d{2}$/.test(iso)) {
      const [y, mm, dd] = iso.split("-").map(Number);
      const hm = String(reg._hora || col.split(" - ")[1] || "").match(/(\d{1,2})[:h](\d{2})?/);
      return new Date(y, mm - 1, dd, hm ? parseInt(hm[1], 10) : 0, hm && hm[2] ? parseInt(hm[2], 10) : 0, 0, 0).getTime();
    }
    return parseDateForSort(col);
  };

  const sortedGasoCols = [...(uniqueGasoCols || [])].sort((a, b) => {
    const diff = tsGasoCol(b) - tsGasoCol(a);
    if (diff !== 0) return diff;

    // Desempate pelo campo _hora (se existir)
    const horaA = currentPatient.gasometriaHistory?.[a]?.["_hora"] || "";
    const horaB = currentPatient.gasometriaHistory?.[b]?.["_hora"] || "";

    if (horaA && horaB) {
      return horaB.localeCompare(horaA); // Mais recente primeiro
    }

    return horaB ? 1 : horaA ? -1 : 0;
  });

  const handleCustomPrintGasometria = () => {
    const printWindow = window.open("", "_blank");
    let html = `<html><head><title>Gasometria - ${currentPatient.nome || 'Paciente'}</title>
    <style>
      @page { size: A4 landscape; margin: 10mm; }
      body { font-family: Arial, sans-serif; font-size: 9px; margin: 0; padding: 0; color: #000; }
      .title-center { text-align: center; font-size: 16px; margin-bottom: 5px; font-weight: bold; text-transform: uppercase; }
      .header { display: flex; justify-content: space-between; border-bottom: 2px solid black; padding-bottom: 4px; margin-bottom: 12px; font-weight: bold; font-size: 11px; text-transform: uppercase; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 20px; table-layout: fixed; }
      th, td { border: 1px solid #000; padding: 3px 1px; text-align: center; overflow: hidden; white-space: nowrap; font-size: 8px; }
      th { background-color: #334155; color: white; font-weight: bold; line-height: 1.15; }
      .col-item { width: 9.6%; text-align: left; padding-left: 2px; font-weight: bold; background-color: #f1f5f9; color: #000; white-space: normal; line-height: 1.1; }
      .col-data { width: 5%; }
      .page-break { page-break-after: always; }
    </style></head><body>`;

    const chunkSize = 18;
    const totalChunks = Math.ceil(sortedGasoCols.length / chunkSize) || 1;

    for (let i = 0; i < totalChunks; i++) {
      const chunk = sortedGasoCols.slice(i * chunkSize, (i + 1) * chunkSize);
      if (i > 0) html += `<div class="page-break"></div>`;

      html += `<div class="title-center">Histórico de Gasometria</div>`;
      html += `<div class="header"><span>PACIENTE: ${currentPatient.nome || "___________________"}</span><span>LEITO: ${currentPatient.leito || "___"}</span><span>PÁGINA ${i + 1} DE ${totalChunks}</span></div>`;
      html += `<table><thead><tr><th class="col-item" style="color: white; background-color: #334155;">PARÂMETRO</th>`;

      chunk.forEach(col => {
        const displayName = col.match(/^\d{4}-\d{2}-\d{2}$/) ? formatDateDDMM(col) : col;
        const tipo = currentPatient.gasometriaHistory?.[col]?.["_tipo"] || "";
        const sigla = tipo === "venosaCentral" ? "VEN" : tipo === "arterial" ? "ART" : "";
        const bg = tipo === "venosaCentral" ? "#4c1d95" : "#334155";
        html += `<th class="col-data" style="background-color:${bg}">${displayName}${sigla ? `<br><span style="font-size:7px;opacity:.85">${sigla}</span>` : ""}</th>`;
      });
      for (let j = chunk.length; j < chunkSize; j++) html += `<th class="col-data">-</th>`;
      html += `</tr></thead><tbody>`;

      GASOMETRIA_PARAMS.forEach(param => {
        html += `<tr><td class="col-item">${param}</td>`;
        chunk.forEach(col => {
          const val = currentPatient.gasometriaHistory?.[col]?.[param] || "-";
          html += `<td>${val}</td>`;
        });
        for (let j = chunk.length; j < chunkSize; j++) html += `<td></td>`;
        html += `</tr>`;
      });
      html += `</tbody></table>`;
    }
    html += `</body></html>`;
    printWindow.document.write(html);
    printWindow.document.close();
    setTimeout(() => {
      printWindow.focus();
      printWindow.print();
    }, 250);
  };

  const handleGasoKeyDown = (e, rowIndex, colIndex) => {
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter"].includes(e.key)) return;
    e.preventDefault();
    let nextRow = rowIndex;
    let nextCol = colIndex;
    const maxRow = GASOMETRIA_PARAMS.length - 1;
    const maxCol = sortedGasoCols.length - 1;

    if (e.key === "ArrowUp") nextRow = Math.max(0, rowIndex - 1);
    if (e.key === "ArrowDown" || e.key === "Enter") nextRow = Math.min(maxRow, rowIndex + 1);
    if (e.key === "ArrowLeft") nextCol = Math.max(0, colIndex - 1);
    if (e.key === "ArrowRight") nextCol = Math.min(maxCol, colIndex + 1);

    const nextInput = document.querySelector(`input[data-gaso-row="${nextRow}"][data-gaso-col="${nextCol}"]`);
    if (nextInput) {
      nextInput.focus();
      setTimeout(() => nextInput.select(), 10);
    }
  };

const handleFluxoO2Change = (novoFluxo, suporteAtual) => {
    updateNested("physio", "fluxo", novoFluxo); // 👈 TROCADO DE parametro PARA fluxo
    const fluxo = parseFloat(novoFluxo);
    if (!isNaN(fluxo)) {
      let fio2Calculada = "";
      if (suporteAtual === "Cateter Nasal" || suporteAtual === "Macronebulização por TQT") {
        fio2Calculada = Math.min(100, Math.round(21 + (4 * fluxo)));
      } else if (suporteAtual === "Máscara não reinalante") {
        if (fluxo >= 10) {
          fio2Calculada = "Aprox. 85%";
        } else {
          fio2Calculada = "Fluxo insuficiente";
        }
      }
      updateNested("physio", "fiO2", fio2Calculada);
    } else {
      updateNested("physio", "fiO2", "");
    }
  };

  const salvarAspiracaoFisio = () => {
    const textoProcedimento = `Realizada aspiração traqueal por sistema ${modalAspiracaoFisio.sistema?.toLowerCase()} via ${modalAspiracaoFisio.viaAerea}. Secreção em ${modalAspiracaoFisio.quantidade?.toLowerCase()} quantidade, aspecto ${modalAspiracaoFisio.caracteristica?.toLowerCase()} e coloração ${modalAspiracaoFisio.coloracao?.toLowerCase()}.${modalAspiracaoFisio.oxigenacaoPre ? ` SatO2 pré-procedimento: ${modalAspiracaoFisio.oxigenacaoPre}%.` : ''}${modalAspiracaoFisio.intercorrencias ? ` Intercorrências: ${modalAspiracaoFisio.intercorrencias}` : ' Sem intercorrências.'}`;

    // Timestamp no fuso LOCAL. toISOString() devolve UTC: após 20h em Manaus
    // ele grava a data de amanhã e o procedimento "muda de dia" na lista.
    const agora = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const isoLocal = `${agora.getFullYear()}-${pad(agora.getMonth() + 1)}-${pad(agora.getDate())}T${pad(agora.getHours())}:${pad(agora.getMinutes())}:00`;

    const novoRegistro = {
      id: `aspiracao_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      tipo: "Aspiração Traqueal",
      data: isoLocal,
      horario: modalAspiracaoFisio.horario || '',
      registradoPor: userProfile?.nome || 'Não identificado',
      detalhes: modalAspiracaoFisio,
      textoFormatado: textoProcedimento,
    };

    // Payload montado FORA de qualquer setState: `updateNested` só AGENDA a
    // atualização, então ler `currentPatient` depois dele devolveria o physio
    // antigo — e o merge raso do Firestore substituiria o objeto no servidor.
    const base = JSON.parse(JSON.stringify(currentPatient || {}));
    const physioAtual = base.physio || {};
    const listaAtual = Array.isArray(physioAtual.procedimentosDiarios)
      ? physioAtual.procedimentosDiarios
      : [];

    // União por id: não perde procedimento registrado por outra aba/aparelho.
    // ⚠️ Não usar `new Map()` aqui: o lucide-react exporta um ÍCONE chamado `Map`,
    // que neste arquivo sombreia o Map nativo e causa "Map is not a constructor".
    // Um objeto simples resolve e não depende de nomes globais.
    const porId = {};
    [...listaAtual, novoRegistro].forEach((p) => {
      if (p && p.id) porId[p.id] = p;
    });
    const atualizado = Object.values(porId).sort((a, b) =>
      String(a.data || '').localeCompare(String(b.data || ''))
    );

    base.physio = {
      ...physioAtual,
      secrecao: true,
      secrecaoAspecto: modalAspiracaoFisio.caracteristica || '',
      secrecaoColoracao: modalAspiracaoFisio.coloracao || '',
      secrecaoQtd: modalAspiracaoFisio.quantidade || '',
      procedimentosDiarios: atualizado,
    };

    // Tela
    updateNested("physio", "secrecao", true);
    updateNested("physio", "secrecaoAspecto", modalAspiracaoFisio.caracteristica || '');
    updateNested("physio", "secrecaoColoracao", modalAspiracaoFisio.coloracao || '');
    updateNested("physio", "secrecaoQtd", modalAspiracaoFisio.quantidade || '');
    updateNested("physio", "procedimentosDiarios", atualizado);

    // Persistência: `save` já vem por props do ModuloUTI.
    if (typeof save === "function") {
      save(base, `Fisioterapia: Registrou Aspiração Traqueal às ${modalAspiracaoFisio.horario}`);
    } else {
      console.error("[SYS4U] Prop `save` não chegou ao PhysioDashboard — aspiração NÃO persistida.");
    }

    setModalAspiracaoFisio((prev) => ({ ...prev, isOpen: false }));
  };

  const salvarVNI = () => {
  let paramText = "";
  if (modalVNI.modo === "BIPAP") {
    paramText = `IPAP: ${modalVNI.ipap || "-"} | EPAP: ${modalVNI.epap || "-"} | O2: ${modalVNI.o2 || "-"}`;
  } else if (modalVNI.modo === "CPAP") {
    paramText = `PEEP: ${modalVNI.peep || "-"} | O2: ${modalVNI.o2 || "-"}`;
  } else if (modalVNI.modo === "PSV") {
    paramText = `PS: ${modalVNI.ps || "-"} | PEEP: ${modalVNI.peep || "-"} | FiO2: ${modalVNI.o2 || "-"}%`;
  }

  const textoProcedimento = `Sessão de VNI em modo ${modalVNI.modo} (${paramText}). Tempo de utilização: ${modalVNI.tempo} ${modalVNI.unidadeTempo}. Durante a terapia: FR ${modalVNI.fr} irpm e SpO2 ${modalVNI.spo2}%.`;

  const novoRegistro = {
    id: `vni_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    tipo: "Sessão de VNI",
    data: new Date().toISOString(),
    horario: modalVNI.horario,
    detalhes: modalVNI,
    textoFormatado: textoProcedimento
  };

  const historicoAtual = currentPatient.physio?.procedimentosDiarios || [];
  const atualizado = [...historicoAtual, novoRegistro];

  updateNested("physio", "procedimentosDiarios", atualizado);
  
  if (typeof handleBlurSave === "function") {
    handleBlurSave(`Fisioterapia: Registrou Sessão de VNI às ${modalVNI.horario}`);
  }

  setModalVNI(prev => ({ ...prev, isOpen: false }));
};

const IOT_ITENS_LABELS = {
  material: 'Selecionou e conferiu o material?',
  identificacao: 'Conferiu a identificação do paciente?',
  semAdornos: 'Equipe sem adornos?',
  higieneMaos: 'Foi realizado higiene das mãos com a técnica correta?',
  gorro: 'Foi utilizado gorro?',
  mascara: 'Uso de Máscara por todos os envolvidos?',
  avental: 'Uso de Avental?',
  luvaEsteril: 'Uso de Luva Estéril?',
  xylocaina: 'Uso de Xylocaína?',
  inducao: 'Realizou indução medicamentosa?',
  oportunidadeUnica: 'Inserção em oportunidade única?',
  aspiradoVAS: 'Aspirado VAS antes do procedimento?',
  ausculta: 'Feito ausculta pulmonar para fixação do TOT?',
  fixado: 'Fixado TOT corretamente?',
  sedacao: 'Instalou sedação conforme prescrição médica?',
  cuff: 'Ajustou pressão do Cuff entre 20 e 30 cmH2O?'
};

const salvarIOT = async () => {
  if (!modalIOT.horario || !modalIOT.tentativa || !modalIOT.condicao || !modalIOT.localInserção) return;

  // 🔑 Calcular PRIMEIRO os totais de conformidade (antes de usar no registro)
  const valores = Object.values(modalIOT.conformidade || {});
  const conformes = valores.filter(v => v === 'Sim').length;
  const naoConformes = valores.filter(v => v === 'Não').length;
  const depoisLembrado = valores.filter(v => v === 'Sim, depois de lembrado').length;

  const textoProcedimento = `Checklist de IOT (${modalIOT.localInserção}) - Tentativa: ${modalIOT.tentativa}. Condição: ${modalIOT.condicao}. Tubo nº ${modalIOT.numeroTubo || '-'} (Rima ${modalIOT.rima || '-'}). Conformidade: ${conformes} itens conformes, ${naoConformes} não conformes, ${depoisLembrado} depois de lembrado. Reintubação <48h: ${modalIOT.reintubacao48h ? 'Sim' : 'Não'}. Uso de VNI realizado ou considerado: ${modalIOT.vni ? 'Sim' : 'Não'}.`;

  const hoje = new Date();
  const dataISO = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;

  const registro = {
    id: `iot_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    tipo: 'Checklist IOT',
    data: dataISO,
    horario: modalIOT.horario,
    tentativa: modalIOT.tentativa,
    condicao: modalIOT.condicao,
    numeroTubo: modalIOT.numeroTubo || '',
    rima: modalIOT.rima || '',
    indicacao: modalIOT.indicacao,
    indicacaoOutros: modalIOT.indicacao === 'Outros' ? modalIOT.indicacaoOutros : '',
    localInserção: modalIOT.localInserção,
    medicoResponsavel: modalIOT.medicoResponsavel || '',
    auditor: modalIOT.auditor || '',
    conformidade: modalIOT.conformidade,
    totais: { conformes, naoConformes, depoisLembrado },
    barreiras: {
      itens: Object.entries(modalIOT.conformidade).map(([key, valor]) => ({
        key,
        label: IOT_ITENS_LABELS[key] || key,
        cumprida: valor === 'Sim'
      })),
      total: Object.keys(modalIOT.conformidade).length,
      cumpridas: conformes,
      todasCumpridas: conformes > 0 && naoConformes === 0 && depoisLembrado === 0,
      resumo: `${conformes}/${Object.keys(modalIOT.conformidade).length}`
    },    
    informacoesAdicionais: modalIOT.informacoesAdicionais || '',
    reintubacao48h: modalIOT.reintubacao48h || false,
    vni: modalIOT.vni || false,
    textoFormatado: textoProcedimento
  };

  // Salva no histórico do fisio
  const historico = [...(currentPatient.physio?.historicoIOT || []), registro];

  // Monta o paciente com TODAS as alterações em um único objeto:
  // checklist IOT + data de intubação + tubo + rima
  const pacienteAtualizado = JSON.parse(JSON.stringify(currentPatient));
  if (!pacienteAtualizado.physio) pacienteAtualizado.physio = {};
  pacienteAtualizado.physio.historicoIOT = historico;
  pacienteAtualizado.physio.ultimoIOT = registro;
  pacienteAtualizado.dataIntubacao = dataISO;
  if (modalIOT.numeroTubo) {
    pacienteAtualizado.physio.totNumero = modalIOT.numeroTubo;
  }
  if (modalIOT.rima) {
    pacienteAtualizado.physio.totRima = modalIOT.rima;
  }

  // Atualiza o estado de uma vez só
  setPatients(prev => {
    const novos = [...prev];
    novos[activeTab] = pacienteAtualizado;
    return novos;
  });

  // Persiste no Firebase UMA única vez (com o paciente completo)
  save(pacienteAtualizado, `Fisioterapia: Checklist de IOT registrado (${modalIOT.localInserção}) - Conformes: ${conformes}, Não conformes: ${naoConformes}, Depois de lembrado: ${depoisLembrado}${modalIOT.reintubacao48h ? ' | REINTUBAÇÃO <48h' : ''}`);

  setModalIOT(null);
};

  const salvarTRE = () => {
  let paramText = "";
  if (modalTRE.modo === "Tubo T") {
    paramText = `O2: ${modalTRE.o2 || "-"}`;
  } else if (modalTRE.modo === "PSV") {
    paramText = `PS: ${modalTRE.ps || "-"} | PEEP: ${modalTRE.peep || "-"} | FiO2: ${modalTRE.fio2 || "-"}%`;
  } else if (modalTRE.modo === "CPAP") {
    paramText = `PEEP: ${modalTRE.peep || "-"} | FiO2: ${modalTRE.fio2 || "-"}%`;
  }

  let cuffText = "";
  if (modalTRE.cuffLeakFeito) {
    cuffText = ` | Cuff Leak Test: ${modalTRE.cuffLeakResultado || "Não informado"}`;
  }

  const textoProcedimento = `Teste de Respiração Espontânea (TRE) em modo ${modalTRE.modo} (${paramText}). Duração: ${modalTRE.duracao} minutos. Índice de Tobin (IRRS): ${modalTRE.irrs || "-"}. Desfecho: ${modalTRE.desfecho.toUpperCase()}${cuffText}.`;

  const novoRegistro = {
    id: `tre_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    tipo: "TRE",
    data: new Date().toISOString(),
    horario: modalTRE.horario,
    detalhes: modalTRE,
    textoFormatado: textoProcedimento
  };

  const historicoAtual = currentPatient.physio?.procedimentosDiarios || [];
  const atualizado = [...historicoAtual, novoRegistro];

  updateNested("physio", "procedimentosDiarios", atualizado);
  
  if (typeof handleBlurSave === "function") {
    handleBlurSave(`Fisioterapia: Registrou TRE às ${modalTRE.horario} - Desfecho: ${modalTRE.desfecho}`);
  }

  setModalTRE(prev => ({ ...prev, isOpen: false }));
};

  // Registra a suspensão do TRE quando o checklist não é cumprido
  const suspenderTRE = () => {
    const naoCumpridos = alertaTRE.naoCumpridos || [];

    const horario = modalTRE.horario || "";
    const listaCriterios = naoCumpridos
      .map(id => TRE_CHECKLIST.find(c => c.id === id)?.label)
      .filter(Boolean)
      .join("; ");

    const textoProcedimento =
      `Teste de Respiração Espontânea (TRE) SUSPENSO — critérios de segurança não cumpridos. ` +
      `Itens não atendidos (${naoCumpridos.length}): ${listaCriterios || "não informado"}. ` +
      `Conduta: extubação suspensa e reavaliação em 24h.`;

    const novoRegistro = {
      id: `tre_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      tipo: "TRE",
      data: new Date().toISOString(),
      horario,
      detalhes: {
        ...modalTRE,
        checklistNaoCumprido: naoCumpridos,
        suspenso: true
      },
      textoFormatado: textoProcedimento
    };

    const historicoAtual = currentPatient.physio?.procedimentosDiarios || [];
    updateNested("physio", "procedimentosDiarios", [...historicoAtual, novoRegistro]);

    if (typeof handleBlurSave === "function") {
      handleBlurSave(`Fisioterapia: TRE SUSPENSO às ${horario || "-"} — ${naoCumpridos.length} critério(s) não cumprido(s)`);
    }

    // Fecha o diálogo e o modal de TRE, resetando o estado
    setAlertaTRE({ isOpen: false, naoCumpridos: [] });
    setModalTRE(prev => ({ ...prev, isOpen: false, step: 1, checklist: {} }));
  };

const TRE_CHECKLIST = [
  { id: 'causa', label: 'Causa da falência respiratória controlada' },
  { id: 'pao2', label: 'PaO2 ≥ 60mmHg com FiO2 ≤ 0,4' },
  { id: 'peep_ps', label: 'PEEP ≤ 8 e PS ≤ 12' },
  { id: 'fc', label: 'FC ≥ 60 e ≤ 120' },
  { id: 'fr', label: 'FR ≥ 12 e ≤ 22' },
  { id: 'spo2', label: 'SpO2 ≥ 90% ou adequada para quadro clínico' },
  { id: 'neuro', label: 'Glasgow ≥ 10 ou RASS de -2 a +1' },
  { id: 'secrecao', label: 'Capacidade de mobilização de secreção' },
  { id: 'dva', label: 'Dose estável de vasopressor ou em queda' },
  { id: 'ph', label: 'pH maior que 7,30' }
];

  const salvarMobilizacao = () => {
  const m = modalMobilizacao;
  const selecionados = m.selecionados;
  
  let textoBlocos = [];

  if (m.alongamentoFeito) {
    textoBlocos.push(`Alongamentos (${m.alongamentoSeries} séries de ${m.alongamentoReps} repetições)`);
  }

  // Helper para formatar os selecionados em texto legível
  const formatarGrupo = (listaBase, isParam = false) => {
    const filtrados = selecionados.filter(item => listaBase.includes(item));
    if (filtrados.length === 0) return null;
    return filtrados.map(item => {
      if (isParam && m.parametros[item]) {
        const p = m.parametros[item];
        return `${item} (${p.series}x${p.reps}, Carga: ${p.carga})`;
      }
      return item;
    }).join("; ");
  };

  const strMMSS = formatarGrupo(LISTAS_MOBILIZACAO.mmss, true);
  if (strMMSS) textoBlocos.push(`MMSS: ${strMMSS}`);

  const strMMII = [formatarGrupo(LISTAS_MOBILIZACAO.mmiiParam, true), formatarGrupo(LISTAS_MOBILIZACAO.mmiiSimples, false)].filter(Boolean).join("; ");
  if (strMMII) textoBlocos.push(`MMII: ${strMMII}`);

  let strTronco = formatarGrupo(LISTAS_MOBILIZACAO.tronco, false);
  if (m.outrosTronco) strTronco = strTronco ? `${strTronco}; Outros: ${m.outrosTronco}` : `Outros: ${m.outrosTronco}`;
  if (strTronco) textoBlocos.push(`Tronco: ${strTronco}`);

  const strCond = formatarGrupo(LISTAS_MOBILIZACAO.condicionamento, false);
  if (strCond) textoBlocos.push(`Condicionamento: ${strCond}`);

  const textoProcedimento = `Mobilização Precoce (${m.tipoExercicio || "Tipo não especificado"}). ` + (textoBlocos.length > 0 ? textoBlocos.join(". ") + "." : "Nenhum exercício detalhado.");

  const novoRegistro = {
    id: `mobilizacao_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    tipo: "Mobilização",
    data: new Date().toISOString(),
    horario: m.horario,
    detalhes: m,
    textoFormatado: textoProcedimento
  };

  const historicoAtual = currentPatient.physio?.procedimentosDiarios || [];
  updateNested("physio", "procedimentosDiarios", [...historicoAtual, novoRegistro]);
  
  if (typeof handleBlurSave === "function") {
    handleBlurSave(`Fisioterapia: Registrou Mobilização Precoce às ${m.horario}`);
  }

  setModalMobilizacao(prev => ({ ...prev, isOpen: false }));
};

  const salvarExtubacao = () => {
  const ex = modalExtubacao;
  
  let textoChecklist = [];
  if (ex.nivelConscienciaOk) textoChecklist.push("Nível de consciência adequado");
  if (ex.tosseEficaz) textoChecklist.push("Tosse eficaz");
  if (ex.secrecaoControlada) textoChecklist.push("Secreção controlada");
  if (ex.treSucesso) textoChecklist.push("Sucesso no TRE");
  if (ex.cuffLeakNegativo) textoChecklist.push("Cuff Leak Test negativo (sem estridor)");
  if (ex.balancoHidricoOk) textoChecklist.push("Balanço hídrico compensado");
  if (ex.fio2Adequada) textoChecklist.push("FiO2 <= 40%");
  if (ex.peepAdequada) textoChecklist.push("PEEP estável");

  let textoProcedimento = "";
  if (ex.procedimentoRealizado === "Adiado") {
    textoProcedimento = `Protocolo de Extubação avaliado às ${ex.horario}. Procedimento ADIADO por critérios de segurança hospitalar.`;
  } else {
    textoProcedimento = `Executado Protocolo de Extubação às ${ex.horario}. Checklist de segurança prévio contemplou: ${textoChecklist.join(", ")}. Conduta: Paciente submetido ao procedimento de extubação com desfecho: ${ex.procedimentoRealizado}. Instalado suporte de oxigenoterapia pós-extubação via ${ex.dispositivoPosExtubacao || "não especificado"}.`;
  }

  const novoRegistro = {
    id: `extubacao_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
    tipo: "Protocolo de Extubação",
    data: new Date().toISOString(),
    horario: ex.horario,
    detalhes: ex,
    textoFormatado: textoProcedimento
  };

  const historicoAtual = currentPatient.physio?.procedimentosDiarios || [];
  updateNested("physio", "procedimentosDiarios", [...historicoAtual, novoRegistro]);
  
  if (typeof handleBlurSave === "function") {
    handleBlurSave(`Fisioterapia: Registrou desfecho do Protocolo de Extubação - ${ex.procedimentoRealizado}`);
  }

  setModalExtubacao(prev => ({ ...prev, isOpen: false }));
};

  // Função auxiliar com nome diferente para não dar conflito com a do gerador de texto
  const parseDateForChart = (str) => {
    if (!str) return 0;
    if (/^\d{4}-\d{2}-\d{2}$/.test(str)) {
      const [y, m, d] = str.split('-');
      return new Date(y, m - 1, d, 0, 0).getTime();
    }
    const dMatch = str.match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
    if (dMatch) {
      const day = parseInt(dMatch[1], 10);
      const month = parseInt(dMatch[2], 10) - 1;
      let year = dMatch[3] ? (dMatch[3].length === 2 ? 2000 + parseInt(dMatch[3], 10) : parseInt(dMatch[3], 10)) : new Date().getFullYear();
      let hour = 0, min = 0;
      const tMatch = str.match(/(?:-|\s|às)\s*(\d{1,2})(?:[hH:](\d{2})?)?/i);
      if (tMatch) { hour = parseInt(tMatch[1], 10); min = tMatch[2] ? parseInt(tMatch[2], 10) : 0; }
      return new Date(year, month, day, hour, min).getTime();
    }
    return 0;
  };

  // Monta os dados mesclando Gasometria e Physiodashboard
  const getChartData = () => {
    if (!currentPatient) return [];
    
    const gasoHistory = currentPatient.gasometriaHistory || {};
    const vmFlowsheet = currentPatient.physio?.vmFlowsheet || [];
    
    // Usando um objeto simples para evitar conflito com o ícone <Map /> do lucide-react
    const timeMap = {};
    
    // 1. Processa o Mapa de Suporte (Physio) para FiO2 e Suporte
    vmFlowsheet.forEach(entry => {
      const ts = parseDateForChart(entry.dataHora);
      if (ts === 0) return;
      
      timeMap[ts] = {
        timestamp: ts,
        PaO2: null, 
        PF: null,   
        FiO2: parseFloat(entry.fio2?.toString().replace(',', '.')) || null,
        suporte: entry.suporte || "-",
        isInterpolated: false
      };
    });

    // 2. Processa as Gasometrias
    Object.keys(gasoHistory).forEach(key => {
      const ts = parseDateForChart(key);
      if (ts === 0) return;
      
      const g = gasoHistory[key];
      const pao2 = parseFloat(g.PaO2?.toString().replace(',', '.')) || null;
      const fio2 = parseFloat(g.FiO2?.toString().replace(',', '.')) || null;
      const pf = parseFloat(g['P/F']?.toString().replace(',', '.')) || null;

      if (timeMap[ts]) {
        const existing = timeMap[ts];
        if (pao2 !== null) existing.PaO2 = pao2;
        if (pf !== null) existing.PF = pf;
        if (fio2 !== null) existing.FiO2 = fio2; // Gaso tem prioridade na FiO2
        existing.isInterpolated = false;
      } else {
        timeMap[ts] = {
          timestamp: ts,
          PaO2: pao2,
          FiO2: fio2,
          PF: pf,
          suporte: "-",
          isInterpolated: false
        };
      }
    });
    
    // 3. Ordena cronologicamente
    const sorted = Object.values(timeMap).sort((a, b) => a.timestamp - b.timestamp);
    
    // 4. Herda o suporte ventilatório para os pontos que vieram só da gaso
    let lastSuporte = "-";
    sorted.forEach(item => {
      if (item.suporte !== "-") {
        lastSuporte = item.suporte;
      } else {
        item.suporte = lastSuporte;
      }
    });

    // 5. INTERPOLAÇÃO INTELIGENTE para conectar PaO2 e P/F
    const gasos = sorted.filter(item => item.PaO2 !== null || item.PF !== null);
    
    sorted.forEach(item => {
      if (item.PaO2 === null && item.PF === null) {
        // Encontra a gasometria anterior e a próxima
        const prevGaso = [...gasos].reverse().find(g => g.timestamp < item.timestamp);
        const nextGaso = gasos.find(g => g.timestamp > item.timestamp);
        
        if (prevGaso && nextGaso) {
          const dayPrev = new Date(prevGaso.timestamp).setHours(0,0,0,0);
          const dayNext = new Date(nextGaso.timestamp).setHours(0,0,0,0);
          const diffDays = Math.round((dayNext - dayPrev) / 86400000);
          
          // Se a diferença for <= 1 dia, significa que não pulou nenhum dia inteiro sem gasometria
          if (diffDays <= 1) {
            const ratio = (item.timestamp - prevGaso.timestamp) / (nextGaso.timestamp - prevGaso.timestamp);
            if (prevGaso.PaO2 !== null && nextGaso.PaO2 !== null) {
              item.PaO2 = prevGaso.PaO2 + (nextGaso.PaO2 - prevGaso.PaO2) * ratio;
            }
            if (prevGaso.PF !== null && nextGaso.PF !== null) {
              item.PF = prevGaso.PF + (nextGaso.PF - prevGaso.PF) * ratio;
            }
            item.isInterpolated = true; // Flag para esconder no tooltip e não desenhar a bolinha
          }
        }
      }
    });

    // 6. Formata os labels para o eixo X
    return sorted.map(item => {
      const dateObj = new Date(item.timestamp);
      const dd = String(dateObj.getDate()).padStart(2, '0');
      const mm = String(dateObj.getMonth() + 1).padStart(2, '0');
      const hh = String(dateObj.getHours()).padStart(2, '0');
      const min = String(dateObj.getMinutes()).padStart(2, '0');
      
      return {
        ...item,
        label: `${dd}/${mm} ${hh}:${min}`,
      };
    });
  };

  const chartData = getChartData();

  // Componente customizado para o Eixo X (Data em cima, Suporte embaixo)
  const CustomXAxisTick = ({ x, y, payload }) => {
    const item = chartData.find(d => d.label === payload.value);
    const suporte = item?.suporte || "";
    
    return (
      <g transform={`translate(${x},${y})`}>
        <text x={0} y={0} dy={10} textAnchor="end" fill="#64748b" fontSize={10} fontWeight="bold" transform="rotate(-35)">
          {payload.value}
        </text>
        <text x={0} y={12} dy={10} textAnchor="end" fill="#0ea5e9" fontSize={9} transform="rotate(-35)">
          {suporte}
        </text>
      </g>
    );
  };

  // Componente customizado para o Tooltip (Hover do mouse)
  const CustomTooltip = ({ active, payload }) => {
    if (active && payload && payload.length) {
      const data = payload[0].payload;
      return (
        <div className="bg-white p-3 border border-slate-200 shadow-lg rounded-lg text-xs">
          <p className="font-bold text-slate-800 border-b pb-1 mb-2">{data.label}</p>
          <p className="text-slate-600 font-bold mb-2">Suporte: <span className="text-cyan-700">{data.suporte}</span></p>
          {payload.map((entry, index) => {
            // Se for PaO2 ou P/F e for um ponto interpolado, NÃO mostra no tooltip!
            if ((entry.dataKey === 'PaO2' || entry.dataKey === 'PF') && data.isInterpolated) {
              return null;
            }
            return (
              <p key={index} style={{ color: entry.color }} className="font-bold">
                {entry.name}: {entry.value !== null ? Number(entry.value).toFixed(1).replace('.0', '') : '-'}
              </p>
            );
          })}
        </div>
      );
    }
    return null;
  };

  // ==============================================================
  // 🔐 TELAS DE BLOQUEIO (PADRONIZADAS)
  // ==============================================================
  if (!currentPatient?.nome) {
    return (
      <div className="flex flex-col items-center justify-center min-h-[400px] mt-4 border-2 border-dashed border-slate-200 rounded-2xl bg-white p-12">
        <div className="bg-slate-50 w-24 h-24 rounded-full shadow-inner mb-6 border border-slate-100 flex items-center justify-center">
          <Lock size={40} className="text-slate-300 stroke-[1.5]" />
        </div>
        <h3 className="text-xl font-black text-slate-400 uppercase tracking-[0.2em]">Leito Disponível</h3>
      </div>
    );
  }

    const temAdmissaoFisio = !!(
    currentPatient.physio?.admitido ||
    currentPatient.admissaoFisioterapia?.dataRegistroAdmissao ||
    currentPatient.physio?.auscultaPulmonar ||
    currentPatient.physio?.condutas
  );

  if (!temAdmissaoFisio && !currentPatient.physio?.suporte) {
    return (
      <div className="flex flex-col items-center justify-center p-12 bg-white border-2 border-dashed border-cyan-200 rounded-2xl animate-fadeIn mt-4">
        <div className="w-20 h-20 bg-cyan-50 text-cyan-500 rounded-full flex items-center justify-center mb-4 shadow-inner">
          <AlertTriangle size={40} className="stroke-[1.5]" />
        </div>
        <h3 className="text-xl font-black text-slate-700 mb-2 text-center">Admissão de Fisioterapia Pendente</h3>
        <p className="text-slate-500 text-center max-w-md mb-6">
          O paciente já foi alocado no leito, mas a avaliação inicial de fisioterapia ainda não foi realizada.
        </p>
        <button
          onClick={(e) => { e.preventDefault(); handlePhysioAdmission(); }}
          disabled={!isEditable}
          className="flex items-center justify-center gap-2 px-8 py-3 bg-[#10b981] hover:bg-[#059669] text-white font-bold rounded-lg shadow-md transition-all disabled:opacity-50"
        >
          <UserPlus size={20} /> Iniciar Admissão de Fisioterapia
        </button>
      </div>
    );
  }

  // ==============================================================
  // 3️⃣ DASHBOARD PRINCIPAL DA FISIO
  // ==============================================================
  return (
    <fieldset disabled={!isEditable} className="space-y-6 animate-fadeIn min-w-0 border-0 p-0 m-0">
      
      {/* === CABEÇALHO E BOTÃO DE ADMISSÃO === */}
      <div className="flex justify-between items-center mb-2 print:hidden">
        <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
          <Wind className="text-cyan-600" /> Fisioterapia
        </h3>
        <div className="flex items-center gap-2">
          <button
            onClick={(e) => { e.preventDefault(); setShowRegistrosFisio(true); }}
            className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 hover:bg-cyan-50 hover:border-cyan-300 rounded-lg text-sm font-bold shadow-sm transition-colors"
          >
            <ClipboardList size={16} /> Ver Registros do Dia
          </button>
          <button
            onClick={(e) => { e.preventDefault(); handleViewPhysioAdmission(); }}
            className="flex items-center gap-2 px-4 py-2 bg-white border border-slate-200 text-slate-700 hover:bg-slate-50 rounded-lg text-sm font-bold shadow-sm transition-colors"
          >
            <ClipboardSignature size={16} /> Ver Admissão Fisioterapêutica
          </button>
        </div>
      </div>

      {/* ======================================================== */}
      {/* 1º BLOCO: REGISTROS DIÁRIOS (AGORA NO TOPO)             */}
      {/* ======================================================== */}
      <div className="mb-4 p-4 bg-white border border-slate-200 rounded-xl print:hidden shadow-sm">
        
        {/* BOTÃO QUE ABRE/FECHA A SEÇÃO */}
        <button 
          onClick={(e) => { e.preventDefault(); setShowAcoesFisio(!showAcoesFisio); }} 
          className="flex items-center gap-2 font-bold text-slate-700 w-full text-left"
        >
          {showAcoesFisio ? <ChevronDown size={20} className="text-cyan-600" /> : <ChevronRight size={20} className="text-slate-400" />} 
          <ClipboardList className={showAcoesFisio ? "text-cyan-600" : "text-slate-400"} size={18} />
          Registros e Procedimentos Diários
        </button>

        {showAcoesFisio && (
          <div className="mt-4 pt-4 border-t border-slate-100 animate-fadeIn">
            <div className="grid grid-cols-3 md:grid-cols-5 gap-3">

              <button 
                onClick={(e) => { 
                  e.preventDefault(); 
                  // Abre o modal pegando a hora atual do sistema arredondada para os minutos disponíveis
                  const agora = new Date();
                  const horaStr = String(agora.getHours()).padStart(2, '0');
                  setModalAspiracaoFisio({
                    isOpen: true,
                    horario: `${horaStr}:00`,
                    sistema: "", viaAerea: "", quantidade: "", caracteristica: "", coloracao: "",
                    oxigenacaoPre: "", intercorrencias: ""
                  });
                }} 
                className="flex flex-col items-center justify-center gap-1.5 p-3 bg-white border border-slate-200 rounded-xl hover:bg-cyan-50 hover:border-cyan-300 transition-all group"
              >
                <Wind size={22} className="text-slate-400 group-hover:text-cyan-600 transition-colors" />
                <span className="text-[10px] font-bold text-slate-500 group-hover:text-cyan-700 uppercase leading-tight text-center transition-colors">Aspiração<br/>Vias Aéreas</span>
              </button>

              <button 
                type="button"
                onClick={(e) => { 
                  e.preventDefault(); 
                  const agora = new Date();
                  const horaStr = String(agora.getHours()).padStart(2, '0');
                  setModalVNI({
                    isOpen: true,
                    horario: `${horaStr}:00`,
                    modo: "", ipap: "", epap: "", peep: "", ps: "", o2: "",
                    tempo: "", unidadeTempo: "minutos", fr: "", spo2: ""
                  });
                }} 
                className="flex flex-col items-center justify-center gap-1.5 p-3 bg-white border border-slate-200 rounded-xl hover:bg-cyan-50 hover:border-cyan-300 transition-all group"
              >
                <Gauge size={22} className="text-slate-400 group-hover:text-cyan-600 transition-colors" />
                <span className="text-[10px] font-bold text-slate-500 group-hover:text-cyan-700 uppercase leading-tight text-center transition-colors">Sessão<br/>de VNI</span>
              </button>

              <button 
                type="button"
                onClick={(e) => { 
                  e.preventDefault(); 
                  const agora = new Date();
                  const horaStr = String(agora.getHours()).padStart(2, '0');
                  setModalIOT({
                    isOpen: true,
                    horario: `${horaStr}:00`,
                    tentativa: "", condicao: "", numeroTubo: "", rima: "",
                    indicacao: "", indicacaoOutros: "", localInserção: "",
                    reintubacao48h: false,
                    // Checklist de conformidade (17 itens)
                    conformidade: {
                      material: "", identificacao: "", semAdornos: "", higieneMaos: "",
                      gorro: "", mascara: "", avental: "", luvaEsteril: "",
                      xylocaina: "", inducao: "", oportunidadeUnica: "", aspiradoVAS: "",
                      ausculta: "", fixado: "", sedacao: "", cuff: ""
                    },
                    medicoResponsavel: "", auditor: "", informacoesAdicionais: ""
                  });
                }} 
                className="flex flex-col items-center justify-center gap-1.5 p-3 bg-white border border-slate-200 rounded-xl hover:bg-cyan-50 hover:border-cyan-300 transition-all group"
              >
                <Stethoscope size={22} className="text-slate-400 group-hover:text-cyan-600 transition-colors" />
                <span className="text-[10px] font-bold text-slate-500 group-hover:text-cyan-700 uppercase leading-tight text-center transition-colors">Checklist<br/>de IOT</span>
              </button>

              <button 
                type="button"
                onClick={(e) => { 
                  e.preventDefault(); 
                  const agora = new Date();
                  const horaStr = String(agora.getHours()).padStart(2, '0');
                  const minArred = String(Math.floor(agora.getMinutes() / 15) * 15).padStart(2, '0');
                  setModalTRE({
                    isOpen: true,
                    step: 1,
                    checklist: {},
                    horario: `${horaStr}:${minArred}`,
                    cuffLeakFeito: false, cuffLeakResultado: "",
                    modo: "", o2: "", ps: "", peep: "", fio2: "",
                    duracao: "", irrs: "", desfecho: ""
                  });
                }} 
                className="flex flex-col items-center justify-center gap-1.5 p-3 bg-white border border-slate-200 rounded-xl hover:bg-cyan-50 hover:border-cyan-300 transition-all group"
              >
                <Timer size={22} className="text-slate-400 group-hover:text-cyan-600 transition-colors" />
                <span className="text-[10px] font-bold text-slate-500 group-hover:text-cyan-700 uppercase leading-tight text-center transition-colors">Teste de<br/>Resp. Espontânea</span>
              </button>

              <button 
                type="button"
                onClick={(e) => { 
                  e.preventDefault(); 
                  const agora = new Date();
                  const horaStr = String(agora.getHours()).padStart(2, '0');
                  setModalExtubacao({
                    isOpen: true,
                    horario: `${horaStr}:00`,
                    nivelConscienciaOk: false, tosseEficaz: false, secrecaoControlada: false,
                    treSucesso: false, cuffLeakNegativo: false, balancoHidricoOk: false,
                    fio2Adequada: false, peepAdequada: false,
                    procedimentoRealizado: "", dispositivoPosExtubacao: ""
                  });
                }} 
                className="flex flex-col items-center justify-center gap-1.5 p-3 bg-white border border-slate-200 rounded-xl hover:bg-cyan-50 hover:border-cyan-300 transition-all group"
              >
                <ArrowUpCircle size={22} className="text-slate-400 group-hover:text-cyan-600 transition-colors" />
                <span className="text-[10px] font-bold text-slate-500 group-hover:text-cyan-700 uppercase leading-tight text-center transition-colors">Protocolo de<br/>Extubação</span>
              </button>

              <button 
                type="button"
                onClick={(e) => { 
                  e.preventDefault(); 
                  const agora = new Date();
                  const horaStr = String(agora.getHours()).padStart(2, '0');
                  setModalMobilizacao({
                    isOpen: true, horario: `${horaStr}:00`, tipoExercicio: "",
                    alongamentoFeito: false, alongamentoSeries: "3", alongamentoReps: "10",
                    selecionados: [], parametros: {}, outrosTronco: ""
                  });
                }} 
                className="flex flex-col items-center justify-center gap-1.5 p-3 bg-white border border-slate-200 rounded-xl hover:bg-cyan-50 hover:border-cyan-300 transition-all group"
              >
                <BicepsFlexed size={22} className="text-slate-400 group-hover:text-cyan-600 transition-colors" />
                <span className="text-[10px] font-bold text-slate-500 group-hover:text-cyan-700 uppercase leading-tight text-center transition-colors">Mobilização<br/>Precoce</span>
              </button>
              
              <button 
                onClick={(e) => { 
                  e.preventDefault(); 
                  const hoje = new Date().toISOString().split('T')[0];
                  setModalTrocaTOT({
                    isOpen: true, data: hoje, horario: '', tipo: '', numeroCannula: '',
                    motivo: '', motivoOutro: '', intercorrencias: [], observacao: ''
                  });
                }} 
                className="flex flex-col items-center justify-center gap-1.5 p-3 bg-white border border-slate-200 rounded-xl hover:bg-cyan-50 hover:border-cyan-300 transition-all group"
              >
                <RefreshCw size={22} className="text-slate-400 group-hover:text-cyan-600 transition-colors" />
                <span className="text-[10px] font-bold text-slate-500 group-hover:text-cyan-700 uppercase leading-tight text-center transition-colors">Troca<br/>TOT/TQT</span>
              </button>

              <button 
                onClick={(e) => { 
                  e.preventDefault(); 
                  setModalTitularPeep({
                    isOpen: true,
                    etapa: 1,
                    data: new Date().toISOString().split('T')[0],
                    pre: { hora: '', spo2: '', pa: '', fc: '', fio2: '', peep: '', vc: '', fr: '', pinsp: '' },
                    peepInicialPos: '',
                    linhas: [],
                    peepUtilizada: '',
                    pos: { hora: '', spo2: '', pa: '', fc: '', fio2: '', peep: '', vc: '', fr: '', pinsp: '' }
                  });
                }} 
                className="flex flex-col items-center justify-center gap-1.5 p-3 bg-white border border-slate-200 rounded-xl hover:bg-cyan-50 hover:border-cyan-300 transition-all group"
              >
                <Gauge size={22} className="text-slate-400 group-hover:text-cyan-600 transition-colors" />
                <span className="text-[10px] font-bold text-slate-500 group-hover:text-cyan-700 uppercase leading-tight text-center transition-colors">Titular<br/>PEEP</span>
              </button>

            </div>
          </div>
        )}
      </div>

      {/* ======================================================== */}
      {/* 2º BLOCO: ANTROPOMETRIA (ABAIXO DOS REGISTROS)           */}
      {/* ======================================================== */}
      <div className="grid md:grid-cols-2 gap-4 bg-lime-50/40 p-4 rounded-xl border border-lime-100">
        <div>
          <label className="text-xs font-bold text-lime-700">Altura (m/cm)</label>
          <input
            type="number"
            step="0.01"
            className="w-full p-2 border rounded bg-white outline-none focus:ring-2 focus:ring-lime-300"
            value={currentPatient.nutri?.altura || ""}
            onChange={(e) => {
              const val = e.target.value;
              updateNested("nutri", "altura", val);
              if (val) {
                let h = parseFloat(val.replace(',', '.'));
                if (h > 0) {
                  if (h < 3) h = h * 100;
                  const sexo = currentPatient.sexo?.charAt(0).toUpperCase();
                  let predito = 0;
                  if (sexo === 'M') {
                    predito = 50 + 0.91 * (h - 152.4);
                  } else if (sexo === 'F') {
                    predito = 45.5 + 0.91 * (h - 152.4);
                  }
                  if (predito > 0) {
                    updateNested("nutri", "pesoPredito", predito.toFixed(1));
                  }
                }
              }
            }}
            onBlur={() => handleBlurSave("Fisioterapia: Editou Altura e calculou Peso Predito")}
          />
          {!currentPatient.sexo && <p className="text-[9px] text-red-500 mt-1 font-bold">*Preencha o Sexo no cadastro para o cálculo automático.</p>}
        </div>
        <div>
          <label className="text-xs font-bold text-lime-700">Peso Predito (kg)</label>
          <input
            type="number"
            className="w-full p-2 border rounded bg-white font-bold text-slate-700 outline-none focus:ring-2 focus:ring-lime-300"
            value={currentPatient.nutri?.pesoPredito || ""}
            onChange={(e) => updateNested("nutri", "pesoPredito", e.target.value)}
            onBlur={() => handleBlurSave("Fisioterapia: Editou Peso Predito")}
            title="Calculado automaticamente pela fórmula ARDSNet"
          />
        </div>
      </div>

          {/* DATAS DE VIA AÉREA */}
          <div className="grid md:grid-cols-4 gap-4 bg-cyan-50 p-4 rounded-xl border border-cyan-100">
             {/* INTUBAÇÃO */}
            <div>
              <label className="text-xs font-bold text-cyan-700 flex justify-between items-center mb-1">
                <span className="flex items-center gap-2">
                  Data Intubação
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      setModalTrocaVA({ isOpen: true, tipo: 'TOT', data: currentPatient.dataUltimaTrocaTOT || "" });
                    }}
                    className="text-cyan-500 hover:text-cyan-800 transition-colors"
                    title="Última troca"
                  >
                    <RefreshCw size={14} />
                  </button>
                </span>
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    clearDate("dataIntubacao");
                    if (typeof registrarLogAuditoria === "function") {
                      registrarLogAuditoria("VIA AÉREA: INTUBAÇÃO", "Data apagada pelo utilizador", currentPatient.id, currentPatient.nome);
                    }
                  }}
                  className={`${!isEditable ? "hidden" : ""}`}
                >
                  <X size={12} />
                </button>
              </label>
              <input
                type="date"
                className="w-full p-2 border rounded bg-white"
                value={currentPatient.dataIntubacao || ""}
                onChange={(e) => updateP("dataIntubacao", e.target.value)}
                onBlur={(e) => {
                  handleBlurSave("Fisioterapia: Editou Data Intubação");
                  if (typeof registrarLogAuditoria === "function") {
                    registrarLogAuditoria("VIA AÉREA: INTUBAÇÃO", `Data alterada para: ${e.target.value || "Vazio"}`, currentPatient.id, currentPatient.nome);
                  }
                }}
              />
              {/* Exibe a data da última troca se existir */}
              {currentPatient.dataUltimaTrocaTOT && (
                <div className="text-[10px] font-semibold text-cyan-600 mt-1 animate-fadeIn">
                  Última troca: {new Date(currentPatient.dataUltimaTrocaTOT).toLocaleDateString('pt-BR', {timeZone: 'UTC'})}
                </div>
              )}
            </div>
            {/* EXTUBAÇÃO */}
            <div>
              <label className="text-xs font-bold text-cyan-700 flex justify-between">
                Data Extubação
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    clearDate("dataExtubacao");
                    if (typeof registrarLogAuditoria === "function") {
                      registrarLogAuditoria("VIA AÉREA: EXTUBAÇÃO", "Data apagada pelo utilizador", currentPatient.id, currentPatient.nome);
                    }
                  }}
                  className={`${!isEditable ? "hidden" : ""}`}
                >
                  <X size={12} />
                </button>
              </label>
              <input
                type="date"
                className="w-full p-2 border rounded bg-white"
                value={currentPatient.dataExtubacao || ""}
                onChange={(e) => updateP("dataExtubacao", e.target.value)}
                onBlur={(e) => {
                  handleBlurSave("Fisioterapia: Editou Data Extubação");
                  if (typeof registrarLogAuditoria === "function") {
                    registrarLogAuditoria("VIA AÉREA: EXTUBAÇÃO", `Data alterada para: ${e.target.value || "Vazio"}`, currentPatient.id, currentPatient.nome);
                  }
                }}
              />
            </div>
             {/* TQT */}
            <div>
              <label className="text-xs font-bold text-cyan-700 flex justify-between items-center mb-1">
                <span className="flex items-center gap-2">
                  Data TQT
                  <button
                    onClick={(e) => {
                      e.preventDefault();
                      setModalTrocaVA({ isOpen: true, tipo: 'TQT', data: currentPatient.dataUltimaTrocaTQT || "" });
                    }}
                    className="text-cyan-500 hover:text-cyan-800 transition-colors"
                    title="Última troca"
                  >
                    <RefreshCw size={14} />
                  </button>
                </span>
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    clearDate("dataTQT");
                    if (typeof registrarLogAuditoria === "function") {
                      registrarLogAuditoria("VIA AÉREA: TQT", "Data apagada pelo utilizador", currentPatient.id, currentPatient.nome);
                    }
                  }}
                  className={`${!isEditable ? "hidden" : ""}`}
                >
                  <X size={12} />
                </button>
              </label>
              <input
                type="date"
                className="w-full p-2 border rounded bg-white"
                value={currentPatient.dataTQT || ""}
                onChange={(e) => updateP("dataTQT", e.target.value)}
                onBlur={(e) => {
                  handleBlurSave("Fisioterapia: Editou Data TQT");
                  if (typeof registrarLogAuditoria === "function") {
                    registrarLogAuditoria("VIA AÉREA: TQT", `Data alterada para: ${e.target.value || "Vazio"}`, currentPatient.id, currentPatient.nome);
                  }
                }}
              />
              {/* Exibe a data da última troca se existir */}
              {currentPatient.dataUltimaTrocaTQT && (
                <div className="text-[10px] font-semibold text-cyan-600 mt-1 animate-fadeIn">
                  Última troca: {new Date(currentPatient.dataUltimaTrocaTQT).toLocaleDateString('pt-BR', {timeZone: 'UTC'})}
                </div>
              )}
            </div>
            {/* DECANULAÇÃO */}
            <div>
              <label className="text-xs font-bold text-cyan-700 flex justify-between">
                Data Decanulação
                <button
                  onClick={(e) => {
                    e.preventDefault();
                    clearDate("dataDecanulacao");
                    if (typeof registrarLogAuditoria === "function") {
                      registrarLogAuditoria("VIA AÉREA: DECANULAÇÃO", "Data apagada pelo utilizador", currentPatient.id, currentPatient.nome);
                    }
                  }}
                  className={`${!isEditable ? "hidden" : ""}`}
                >
                  <X size={12} />
                </button>
              </label>
              <input
                type="date"
                className="w-full p-2 border rounded bg-white"
                value={currentPatient.dataDecanulacao || ""}
                onChange={(e) => updateP("dataDecanulacao", e.target.value)}
                onBlur={(e) => {
                  handleBlurSave("Fisioterapia: Editou Data Decanulação");
                  if (typeof registrarLogAuditoria === "function") {
                    registrarLogAuditoria("VIA AÉREA: DECANULAÇÃO", `Data alterada para: ${e.target.value || "Vazio"}`, currentPatient.id, currentPatient.nome);
                  }
                }}
              />
            </div>
          </div>

          {/* SUPORTE VENTILATÓRIO */}
          <div className="p-4 border rounded-xl bg-white">
            <div className="flex flex-col md:flex-row justify-between items-start md:items-end gap-3 mb-4">
              <h4 className="font-bold text-cyan-800 flex items-center gap-2 shrink-0">
                <Wind size={16} /> Suporte Ventilatório
                {(() => {
                  if (!currentPatient?.dataNascimento) return null;
                  const birthDate = new Date(currentPatient.dataNascimento);
                  const today = new Date();
                  let idade = today.getFullYear() - birthDate.getFullYear();
                  const m = today.getMonth() - birthDate.getMonth();
                  if (m < 0 || (m === 0 && today.getDate() < birthDate.getDate())) idade--;
                  const pO2Ideal = Math.round(109 - (0.43 * idade));
                  return <span className="ml-2 px-2 py-0.5 bg-cyan-100/80 text-cyan-800 text-[10px] font-black tracking-wide rounded-full border border-cyan-300 shadow-sm cursor-help" title={`Calculado para ${idade} anos | Fórmula (Supino): 109 - (0.43 x Idade)`}>PaO2 Ideal: {pO2Ideal}</span>;
                })()}
              </h4>
              <div className="flex flex-row items-center gap-3 bg-slate-50 border border-slate-200 px-3 py-2 rounded-lg text-xs w-full md:w-auto">
                <div className="flex flex-col flex-1">
                  <label className="text-[10px] md:text-xs font-semibold text-gray-700 mb-1 leading-tight truncate">Dias Prévios:</label>
                  <input
                    type="number"
                    className="w-full p-1 border border-cyan-300 rounded text-center font-bold text-cyan-700 outline-none focus:ring-2 focus:ring-cyan-500"
                    value={currentPatient.physio?.diasAcumuladosVM || ""}
                    onChange={(e) => updateNested("physio", "diasAcumuladosVM", parseInt(e.target.value) || 0)}
                    onBlur={() => handleBlurSave("Fisioterapia: Editou Dias Prévios de VM")}
                    placeholder="Ex: 5"
                  />
                </div>
                <div className="flex flex-col flex-1">
                  <label className="text-[10px] md:text-xs font-semibold text-gray-700 mb-1 leading-tight truncate">Tempo Total de VM:</label>
                  <input
                    type="text"
                    readOnly
                    className="w-full p-1 border border-gray-300 bg-gray-200 text-center font-bold text-red-600 rounded cursor-not-allowed"
                    value={getTempoVMText(currentPatient)}
                    title="Soma automática dos dias prévios com a intubação atual"
                  />
                </div>
              </div>
            </div>

            <button
              onClick={() => setShowVmFlowsheet(true)}
              className="w-full mt-3 mb-4 p-2 bg-cyan-600 text-white font-bold rounded-lg shadow flex justify-center items-center gap-2 hover:bg-cyan-500 transition-colors uppercase text-xs"
            >
              <Map size={16} className="text-cyan-200"/> Abrir Mapa de Suporte Ventilatório
            </button>

            <select
              className="w-full p-2 border rounded mb-4 font-bold"
              value={currentPatient.physio?.suporte ?? ""}
              onChange={(e) => onSuporteChange(e.target.value)}
              onBlur={() => handleBlurSave("Fisioterapia: Alterou Suporte Ventilatório")}
            >
              <option value="">Selecione o suporte...</option>
              {SUPORTE_RESP_OPTS.map((o) => <option key={o}>{o}</option>)}
            </select>

            {/* PARÂMETROS CONDICIONAIS */}
            
            {/* CATETER NASAL / MÁSCARA NÃO REINALANTE / MACRONEBULIZAÇÃO TQT */}
            {(currentPatient.physio?.suporte === "Cateter Nasal" || currentPatient.physio?.suporte === "Máscara não reinalante" || currentPatient.physio?.suporte === "Macronebulização por TQT") && (
              <div className="grid grid-cols-2 gap-4 mb-2 animate-fadeIn">
                <div>
                  <label className="text-xs font-bold text-slate-700">Fluxo (L/min)</label>
                  <input
                    type="number"
                    className={`w-full p-2 border rounded outline-none transition-colors ${
                      currentPatient.physio?.suporte === "Cateter Nasal" && Number(currentPatient.physio?.fluxo) > 6 ? 'border-red-500 bg-red-50 text-red-700 focus:border-red-600' : 'border-slate-300 focus:border-cyan-500'
                    }`}
                    placeholder="Ex: 5"
                    value={currentPatient.physio?.fluxo ?? ""}
                    onChange={(e) => handleFluxoO2Change(e.target.value, currentPatient.physio?.suporte)}
                    onBlur={() => handleBlurSave("Fisioterapia: Editou Fluxo de O2")}
                  />
                  {currentPatient.physio?.suporte === "Cateter Nasal" && Number(currentPatient.physio?.fluxo) > 6 && (
                    <span className="text-[9px] text-red-600 font-bold mt-1 block">* Cateter Nasal idealmente até 6 L/min</span>
                  )}
                </div>
                <div>
                  <label className="text-xs font-bold text-cyan-800">FiO2 Estimada (%)</label>
                  <input
                    type="text"
                    className={`w-full p-2 border font-bold rounded outline-none transition-colors ${
                      currentPatient.physio?.fiO2 === "Fluxo insuficiente" ? 'border-red-400 bg-red-50 text-red-700 focus:border-red-500' : 'border-cyan-200 bg-cyan-50 text-cyan-900 focus:border-cyan-500'
                    }`}
                    value={currentPatient.physio?.fiO2 ?? ""}
                    onChange={(e) => updateNested("physio", "fiO2", e.target.value)}
                    onBlur={() => handleBlurSave("Fisioterapia: Ajustou FiO2 manualmente")}
                  />
                </div>
              </div>
            )}

            {/* VENTURI */}
            {currentPatient.physio?.suporte === "Venturi" && (
              <div className="grid grid-cols-2 gap-4 mb-2 animate-fadeIn">
                <div>
                  <label className="text-xs font-bold text-slate-700">Fluxo (L/min)</label>
                  <input
                    type="number"
                    className="w-full p-2 border rounded outline-none focus:border-cyan-500"
                    placeholder="Ex: 5"
                    value={currentPatient.physio?.fluxo ?? ""}
                    onChange={(e) => updateNested("physio", "fluxo", e.target.value)}
                    onBlur={() => handleBlurSave("Fisioterapia: Editou Fluxo Venturi")}
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-cyan-800">FiO2 (%)</label>
                  <input
                    type="number"
                    className="w-full p-2 border border-cyan-200 rounded outline-none focus:border-cyan-500 bg-cyan-50 text-cyan-900 font-bold"
                    placeholder="%"
                    value={currentPatient.physio?.fiO2 ?? ""}
                    onChange={(e) => updateNested("physio", "fiO2", e.target.value)}
                    onBlur={() => handleBlurSave("Fisioterapia: Editou FiO2 Venturi")}
                  />
                </div>
              </div>
            )}

            {/* VNI */}
            {currentPatient.physio?.suporte === "VNI" && (
              <div className="grid grid-cols-2 gap-4 mb-2 animate-fadeIn">
                <div>
                  <label className="text-xs font-bold text-slate-700">Modo</label>
                  <select
                    className="w-full p-2 border rounded"
                    value={currentPatient.physio?.parametro ?? ""}
                    onChange={(e) => updateNested("physio", "parametro", e.target.value)}
                    onBlur={() => handleBlurSave("Fisioterapia: Alterou Modo VNI")}
                  >
                    <option value="">Selecione...</option>
                    <option value="CPAP">CPAP</option>
                    <option value="BIPAP">BIPAP</option>
                  </select>
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700">FiO2 (%)</label>
                  <input
                    type="number"
                    className="w-full p-2 border rounded"
                    value={currentPatient.physio?.fiO2 ?? ""}
                    onChange={(e) => updateNested("physio", "fiO2", e.target.value)}
                    onBlur={() => handleBlurSave("Fisioterapia: Editou FiO2 VNI")}
                  />
                </div>
              </div>
            )}

            {/* VM */}
            {currentPatient.physio?.suporte === "VM" && (
              <div className="animate-fadeIn">
                <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-2">
                  <div>
                    <label className="text-[10px] font-bold text-slate-700 uppercase">Modo</label>
                      <select
                        className="w-full p-2 border rounded outline-none focus:ring-2 focus:ring-cyan-200 text-xs"
                        value={currentPatient.physio?.parametro ?? ""}
                        onChange={(e) => handleModoVMChange(e.target.value)}
                      >
                        <option value="">...</option>
                        {MODOS_VM && MODOS_VM.map((m) => <option key={m} value={m}>{m}</option>)}
                      </select>
                  </div>
                  
                  {currentPatient.physio?.parametro === "VCV" ? (
                    <div className="animate-fadeIn">
                      <label className="text-[10px] font-bold text-blue-700 uppercase">Vt (ml)</label>
                      <input type="number" className="w-full p-2 border border-blue-200 rounded bg-blue-50/30 outline-none focus:ring-2 focus:ring-blue-400 text-xs font-bold" value={currentPatient.physio?.volCorrente ?? ""} onChange={(e) => updateNested("physio", "volCorrente", e.target.value)} />
                    </div>
                  ) : currentPatient.physio?.parametro === "PCV" ? (
                    <div className="animate-fadeIn">
                      <label className="text-[10px] font-bold text-emerald-700 uppercase">PC (cmH2O)</label>
                      <input type="number" className="w-full p-2 border border-emerald-200 rounded bg-emerald-50/30 outline-none focus:ring-2 focus:ring-emerald-400 text-xs font-bold" value={currentPatient.physio?.pressaoControlada ?? ""} onChange={(e) => updateNested("physio", "pressaoControlada", e.target.value)} />
                    </div>
                  ) : currentPatient.physio?.parametro === "PSV" ? (
                    <div className="animate-fadeIn">
                      <label className="text-[10px] font-bold text-purple-700 uppercase">PS (cmH2O)</label>
                      <input type="number" className="w-full p-2 border border-purple-200 rounded bg-purple-50/30 outline-none focus:ring-2 focus:ring-purple-400 text-xs font-bold" value={currentPatient.physio?.pressaoSuporte ?? ""} onChange={(e) => updateNested("physio", "pressaoSuporte", e.target.value)} />
                    </div>
                  ) : (
                    <div className="opacity-60">
                      <label className="text-[10px] font-bold text-slate-400 uppercase">Alvo</label>
                      <input type="text" disabled className="w-full p-2 border border-slate-200 rounded bg-slate-50 text-xs" />
                    </div>
                  )}
                  
                  <div>
                    <label className="text-[10px] font-bold text-slate-700 uppercase">PEEP</label>
                    <input type="number" className="w-full p-2 border rounded outline-none focus:ring-2 focus:ring-cyan-200 text-xs" value={currentPatient.physio?.peep ?? ""} onChange={(e) => updateNested("physio", "peep", e.target.value)} />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-700 uppercase">FiO2 (%)</label>
                    <input type="number" className="w-full p-2 border rounded outline-none focus:ring-2 focus:ring-cyan-200 text-xs" value={currentPatient.physio?.fiO2 ?? ""} onChange={(e) => updateNested("physio", "fiO2", e.target.value)} />
                  </div>
                </div>

                {currentPatient.nutri?.pesoPredito ? (
                  <div className="p-2 bg-gradient-to-r from-cyan-50 to-blue-50 rounded-xl border border-cyan-200 shadow-sm mb-4">
                    <div className="flex items-center justify-between mb-2">
                      <span className="text-[10px] font-bold text-cyan-700 uppercase tracking-wide">Meta VC (mL/kg)</span>
                      <span className="text-[10px] text-slate-500 font-semibold">Peso Predito: <span className="text-cyan-700">{currentPatient.nutri.pesoPredito} kg</span></span>
                    </div>
                    <div className="grid grid-cols-5 gap-1">
                      {[4, 5, 6, 7, 8].map((ratio) => {
                        const vc = Math.round(currentPatient.nutri.pesoPredito * ratio);
                        const isSelected = ratio === 6;
                        return (
                          <div key={ratio} className={`flex flex-col items-center py-0.5 rounded-lg border transition-all ${isSelected ? 'bg-cyan-600 border-cyan-600 shadow-md shadow-cyan-200' : 'bg-white border-slate-200 hover:border-cyan-300'}`}>
                            <span className={`text-[8px] font-bold ${isSelected ? 'text-cyan-200' : 'text-slate-400'}`}>{ratio} mL</span>
                            <span className={`text-[11px] font-black ${isSelected ? 'text-white' : 'text-slate-700'}`}>{vc}</span>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                ) : (
                  <p className="text-[9px] text-orange-500 font-bold italic mb-4">* Defina Altura para ver metas de Vt.</p>
                )}
              </div>
            )}
          </div>

          {/* VIA AÉREA, DISPOSITIVOS E SECREÇÃO */}
          <div className="p-4 border border-slate-200 rounded-xl bg-white shadow-sm flex flex-col">
            <h4 className="font-bold text-slate-700 text-xs uppercase mb-4 flex items-center gap-2 shrink-0">Via Aérea, Dispositivos e Secreção</h4>
            
            {/* LINHA 1: COMPACTA (TOT, Rima, Cuff) */}
            <div className="grid grid-cols-4 gap-3 mb-4">
              <div className="col-span-1"><label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block truncate">TOT/TQT nº</label><input type="number" step="0.5" placeholder="8.0" className="w-full p-1.5 border rounded text-xs text-center text-slate-700 outline-none focus:ring-2 focus:ring-cyan-200" value={currentPatient.physio?.totNumero || ""} onChange={(e) => updateNested("physio", "totNumero", e.target.value)} onBlur={() => handleBlurSave("Fisioterapia: Editou TOT/TQT nº")} /></div>
              <div className="col-span-1"><label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block truncate">Rima (cm)</label><input type="number" placeholder="22" className="w-full p-1.5 border rounded text-xs text-center text-slate-700 outline-none focus:ring-2 focus:ring-cyan-200" value={currentPatient.physio?.totRima || ""} onChange={(e) => updateNested("physio", "totRima", e.target.value)} onBlur={() => handleBlurSave("Fisioterapia: Editou Rima TOT")} /></div>
              
              <div className="col-span-2 flex flex-col">
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block text-center truncate" title="Pressão do Cuff: Manhã / Tarde / Noite">Pressão do Cuff (M|T|N)</label>
                <div className="flex gap-1 justify-center w-full">
                  <input type="number" placeholder="M" title="Manhã" className="flex-1 min-w-0 p-1.5 border rounded text-[10px] text-center text-slate-700 outline-none focus:ring-2 focus:ring-cyan-200" value={currentPatient.physio?.cuffM || ""} onChange={(e) => { const val = e.target.value; updateNested("physio", "cuffM", val); const flowsheet = currentPatient.physio?.vmFlowsheet; if (flowsheet && flowsheet.length > 0) { const updated = [...flowsheet]; updated[updated.length - 1] = { ...updated[updated.length - 1], cuffM: val }; updateNested("physio", "vmFlowsheet", updated); } }} onBlur={() => handleBlurSave("Fisioterapia: Editou Cuff (M)")} />
                  <input type="number" placeholder="T" title="Tarde" className="flex-1 min-w-0 p-1.5 border rounded text-[10px] text-center text-slate-700 outline-none focus:ring-2 focus:ring-cyan-200" value={currentPatient.physio?.cuffT || ""} onChange={(e) => { const val = e.target.value; updateNested("physio", "cuffT", val); const flowsheet = currentPatient.physio?.vmFlowsheet; if (flowsheet && flowsheet.length > 0) { const updated = [...flowsheet]; updated[updated.length - 1] = { ...updated[updated.length - 1], cuffT: val }; updateNested("physio", "vmFlowsheet", updated); } }} onBlur={() => handleBlurSave("Fisioterapia: Editou Cuff (T)")} />
                  <input type="number" placeholder="N" title="Noite" className="flex-1 min-w-0 p-1.5 border rounded text-[10px] text-center text-slate-700 outline-none focus:ring-2 focus:ring-cyan-200" value={currentPatient.physio?.cuffN || ""} onChange={(e) => { const val = e.target.value; updateNested("physio", "cuffN", val); const flowsheet = currentPatient.physio?.vmFlowsheet; if (flowsheet && flowsheet.length > 0) { const updated = [...flowsheet]; updated[updated.length - 1] = { ...updated[updated.length - 1], cuffN: val }; updateNested("physio", "vmFlowsheet", updated); } }} onBlur={() => handleBlurSave("Fisioterapia: Editou Cuff (N)")} />
                </div>
              </div>
            </div>
            
            {/* LINHA 2: Filtros */}
            <div className="grid grid-cols-2 gap-4 mb-4">
              <div className="bg-slate-50 p-2 rounded-lg border border-slate-200">
                <div className="flex justify-between items-center mb-1"><label className="text-[10px] font-bold text-slate-700">Filtro HMEF</label><button onClick={(e) => { e.preventDefault(); clearDate("dataHMEF", "physio"); }} className="text-slate-400 hover:text-red-500"><X size={12} /></button></div>
                <div className="relative w-full"><div className="w-full p-1.5 border border-slate-300 rounded text-xs bg-white flex justify-between items-center text-slate-800 font-bold"><span>{formatShort(currentPatient.physio?.dataHMEF)}</span><Calendar size={14} className="text-cyan-600" /></div><input type="date" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" value={currentPatient.physio?.dataHMEF || ""} onChange={(e) => updateNested("physio", "dataHMEF", e.target.value)} onBlur={() => handleBlurSave("Fisioterapia: Editou Data HMEF")} /></div>
                <div className="mt-1 text-[10px] font-bold text-center">{currentPatient.physio?.dataHMEF ? ( <span className={isDeviceExpired(currentPatient.physio?.dataHMEF, 168) ? "text-red-600" : "text-green-600"}>Trocar: {getTrocaShort(currentPatient.physio?.dataHMEF, 168)}</span> ) : <span className="text-slate-400">Sem data</span>}</div>
              </div>
              <div className="bg-slate-50 p-2 rounded-lg border border-slate-200">
                <div className="flex justify-between items-center mb-1"><label className="text-[10px] font-bold text-slate-700">Traqueia SFA</label><button onClick={(e) => { e.preventDefault(); clearDate("dataSFA", "physio"); }} className="text-slate-400 hover:text-red-500"><X size={12} /></button></div>
                <div className="relative w-full"><div className="w-full p-1.5 border border-slate-300 rounded text-xs bg-white flex justify-between items-center text-slate-800 font-bold"><span>{formatShort(currentPatient.physio?.dataSFA)}</span><Calendar size={14} className="text-cyan-600" /></div><input type="date" className="absolute inset-0 w-full h-full opacity-0 cursor-pointer" value={currentPatient.physio?.dataSFA || ""} onChange={(e) => updateNested("physio", "dataSFA", e.target.value)} onBlur={() => handleBlurSave("Fisioterapia: Editou Data SFA")} /></div>
                <div className="mt-1 text-[10px] font-bold text-center">{currentPatient.physio?.dataSFA ? ( <span className={isDeviceExpired(currentPatient.physio?.dataSFA, 168) ? "text-red-600" : "text-green-600"}>Trocar: {getTrocaShort(currentPatient.physio?.dataSFA, 168)}</span> ) : <span className="text-slate-400">Sem data</span>}</div>
              </div>
            </div>

            {/* LINHA 3: SECREÇÃO */}
            <div className="pt-3 border-t border-slate-100 mt-auto shrink-0">
              <h4 className="font-bold text-slate-700 text-[11px] uppercase mb-2">Secreção</h4>
              <label className="flex items-center gap-2 mb-2 text-xs font-bold text-slate-600">
                <input type="checkbox" className="w-4 h-4 text-cyan-600 rounded focus:ring-cyan-500" checked={currentPatient.physio?.secrecao || false} onChange={(e) => updateNested("physio", "secrecao", e.target.checked)} onBlur={() => handleBlurSave("Fisioterapia: Alterou Status Secreção")} /> 
                Apresentou Secreção?
              </label>
              {currentPatient.physio?.secrecao && (
                <div className="grid grid-cols-3 gap-2 animate-fadeIn">
                  <select className="p-1.5 border rounded text-[11px] outline-none focus:ring-2 focus:ring-cyan-200" value={currentPatient.physio?.secrecaoAspecto || ""} onChange={(e) => updateNested("physio", "secrecaoAspecto", e.target.value)} onBlur={() => handleBlurSave("Fisioterapia: Avaliou Aspecto Secreção")}><option value="">Aspecto...</option>{ASPECTO_SECRECAO.map((a) => <option key={a}>{a}</option>)}</select>
                  <select className="p-1.5 border rounded text-[11px] outline-none focus:ring-2 focus:ring-cyan-200" value={currentPatient.physio?.secrecaoColoracao || ""} onChange={(e) => updateNested("physio", "secrecaoColoracao", e.target.value)} onBlur={() => handleBlurSave("Fisioterapia: Avaliou Coloração Secreção")}><option value="">Coloração...</option>{COLORACAO_SECRECAO.map((c) => <option key={c}>{c}</option>)}</select>
                  <select className="p-1.5 border rounded text-[11px] outline-none focus:ring-2 focus:ring-cyan-200" value={currentPatient.physio?.secrecaoQtd || ""} onChange={(e) => updateNested("physio", "secrecaoQtd", e.target.value)} onBlur={() => handleBlurSave("Fisioterapia: Avaliou Qtd Secreção")}><option value="">Qtd...</option>{QTD_SECRECAO.map((q) => <option key={q}>{q}</option>)}</select>
                </div>
              )}
            </div>
          </div>

          {/* GASOMETRIA ARTERIAL */}
          <div className="p-4 bg-slate-50 border rounded-xl border-slate-200">
            <div className="flex justify-between items-center mb-3">
              <div className="flex items-center gap-2">
                <h4 className="font-bold text-slate-700 flex items-center gap-2"><TestTube size={16} /> Gasometria</h4>
                <button 
                  onClick={(e) => { e.preventDefault(); setShowO2History(true); }}
                  className="p-1 bg-cyan-100 text-cyan-700 hover:bg-cyan-600 hover:text-white rounded-lg transition-colors shadow-sm"
                  title="Gráfico Evolutivo de O2"
                >
                  <ChartLine size={16} />
                </button>
              </div>
              <button onClick={handleCustomPrintGasometria} className="bg-slate-700 hover:bg-slate-800 text-white px-3 py-1 rounded-lg text-xs font-bold flex items-center gap-1 print:hidden shadow transition-colors"><Printer size={14} /> Imprimir Relatório</button>
            </div>
            <fieldset disabled={!isEditable} className="overflow-x-auto rounded-lg border border-slate-200 min-w-0 border-0 p-0 m-0">
              <table className="w-full text-xs text-center border-collapse">
                <thead>
                  <tr className="bg-slate-200 text-slate-700">
                    <th className="p-2 text-left sticky left-0 bg-slate-200 border-r border-slate-300 z-10 shadow-[1px_0_0_0_#cbd5e1]">PARÂMETRO</th>
                    {isEditable && (
                      <th className="p-0 border-r border-slate-300 bg-blue-100 min-w-[40px]">
                        <button
                          onClick={(e) => {
                            e.preventDefault();
                            setGasoNovaData("");
                            setGasoNovaHora("");
                            setGasoNovoTipo("arterial");
                            setGasoModalOpen(true);
                          }}
                          className="text-blue-600 hover:text-blue-800 w-full h-full flex items-center justify-center p-2 transition-colors"
                          title="Adicionar Gasometria"
                        >
                          <PlusCircle size={18} />
                        </button>
                      </th>
                    )}
                    {sortedGasoCols.map((col) => {
                      const [dataCol, horaCol] = col.split(" - ");
                      const tipoCol = currentPatient.gasometriaHistory?.[col]?.["_tipo"] || "arterial";
                      return (
                        <th key={col} className="p-2 border-l border-slate-300 min-w-[84px] align-top">
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] leading-tight text-center w-full">
                              {dataCol.match(/^\d{4}-\d{2}-\d{2}$/) ? formatDateDDMM(dataCol) : dataCol}
                            </span>
                            {currentPatient.customGasometriaCols?.includes(col) && isEditable && (
                              <button
                                onClick={async (e) => {
                                  e.preventDefault();
                                  if (!window.confirm(`Excluir a coluna "${col}"?`)) return;
                                  if (localEditRef) localEditRef.current = true;
                                  const up = [...patients];
                                  up[activeTab].customGasometriaCols = (up[activeTab].customGasometriaCols || []).filter((c) => c !== col);
                                  if (up[activeTab].gasometriaHistory) delete up[activeTab].gasometriaHistory[col];
                                  setPatients(up);
                                  // Apaga a chave NO SERVIDOR: setDoc(merge) ignora chaves
                                  // ausentes e manteria o valor antigo no Firestore.
                                  try {
                                    const idBruto = up[activeTab].id !== undefined ? up[activeTab].id : up[activeTab].leito;
                                    const numeroFinal = String(idBruto).replace(/bed_/g, "") || "1";
                                    await updateDoc(doc(db, "leitos_uti", `bed_${numeroFinal}`), {
                                      [`gasometriaHistory.${col}`]: deleteField()
                                    });
                                  } catch (err) {
                                    console.error("[SYS4U] Falha ao remover coluna de gasometria:", err);
                                  }
                                  save(up[activeTab], `Fisioterapia: Excluiu coluna de Gasometria (${col})`);
                                  setTimeout(() => {
                                    if (localEditRef) localEditRef.current = false;
                                  }, 3000);
                                }}
                                className="text-slate-400 hover:text-red-500 transition-colors shrink-0" title="Excluir Coluna"
                              >
                                <X size={10} />
                              </button>
                            )}
                          </div>
                          {isEditable ? (
                            <input
                              type="time"
                              value={editingHora[col] ?? currentPatient.gasometriaHistory?.[col]?.["_hora"] ?? ""}
                              onClick={(e) => e.stopPropagation()}
                              onChange={(e) => {
                                setEditingHora(prev => ({ ...prev, [col]: e.target.value }));
                              }}
                              onBlur={(e) => {
                                const val = e.target.value;
                                if (val !== (currentPatient.gasometriaHistory?.[col]?.["_hora"] || "")) {
                                  const up = [...patients];
                                  if (!up[activeTab].gasometriaHistory) up[activeTab].gasometriaHistory = {};
                                  if (!up[activeTab].gasometriaHistory[col]) up[activeTab].gasometriaHistory[col] = {};
                                  up[activeTab].gasometriaHistory[col]["_hora"] = val;
                                  setPatients(up);
                                  save(up[activeTab], `Fisioterapia: Horário definido para ${col}`);
                                }
                                setEditingHora(prev => {
                                  const next = { ...prev };
                                  delete next[col];
                                  return next;
                                });
                              }}
                              className="w-full text-[10px] p-0.5 text-center border border-slate-200 rounded bg-white mt-1"
                            />
                          ) : (
                            currentPatient.gasometriaHistory?.[col]?.["_hora"] && (
                              <div className="text-[10px] font-bold text-slate-500 mt-1">
                                🕐 {currentPatient.gasometriaHistory[col]["_hora"]}
                              </div>
                            )
                          )}
                          <div
                            className={`mt-1 text-[9px] font-black uppercase tracking-wide rounded px-1 py-0.5 ${
                              tipoCol === "venosaCentral"
                                ? "bg-indigo-100 text-indigo-700"
                                : "bg-rose-100 text-rose-700"
                            }`}
                            title={tipoCol === "venosaCentral" ? "Amostra venosa central" : "Amostra arterial"}
                          >
                            {tipoCol === "venosaCentral" ? "VEN C" : "ART"}
                          </div>
                        </th>
                      );
                    })}
                  </tr>
                </thead>
                <tbody>
                  {GASOMETRIA_PARAMS.map((param, rowIndex) => (
                    <tr key={param} className="border-b last:border-0 hover:bg-slate-100 bg-white transition-colors">
                      <td className="p-2 text-left font-bold text-slate-600 sticky left-0 bg-white border-r border-slate-200 z-10 shadow-[1px_0_0_0_#e2e8f0]">{param}</td>
                      {isEditable && <td className="bg-slate-50 border-r border-slate-200"></td>}
                      {sortedGasoCols.map((col, colIndex) => (
                        <td key={col} className="p-0 border-l border-slate-200">
                          <input
                            type="text"
                            data-gaso-row={rowIndex}
                            data-gaso-col={colIndex}
                            className="w-full h-full text-center outline-none bg-transparent focus:bg-blue-50 p-1.5 transition-colors"
                            value={gasoDraft[col]?.[param] ?? currentPatient.gasometriaHistory?.[col]?.[param] ?? ""}
                            onChange={(e) => {
                              // SÓ atualiza o rascunho local — o input fica estável e nada apaga durante a digitação
                              const val = e.target.value;
                              setGasoDraft(prev => ({
                                ...prev,
                                [col]: { ...(prev[col] || {}), [param]: val }
                              }));
                            }}
                            onKeyDown={(e) => handleGasoKeyDown(e, rowIndex, colIndex)}
                            onBlur={() => {
                              const draftCell = gasoDraft[col]?.[param];
                              if (draftCell === undefined) return;

                              if (typeof localEditRef !== "undefined" && localEditRef) {
                                localEditRef.current = true;
                              }

                              // 1) Monta o payload FORA do updater.
                              // Efeito colateral dentro do setPatients NÃO é
                              // confiável: o React pode executar o updater só na
                              // fase de render, depois desta função terminar.
                              const atual = patients[activeTab] || {};
                              const p = JSON.parse(JSON.stringify(atual));
                              if (!p.gasometriaHistory) p.gasometriaHistory = {};
                              if (!p.gasometriaHistory[col]) p.gasometriaHistory[col] = {};

                              // 2) Célula editada
                              p.gasometriaHistory[col][param] = draftCell;

                              // 3) Aplica os demais rascunhos pendentes desta coluna
                              const draftsDaColuna = gasoDraft[col] || {};
                              Object.keys(draftsDaColuna).forEach((outroParam) => {
                                p.gasometriaHistory[col][outroParam] = draftsDaColuna[outroParam];
                              });

                              // 4) P/F com os valores já atualizados
                              const num = (v) => parseFloat(String(v ?? '').replace(',', '.'));
                              const pao2 = num(p.gasometriaHistory[col]["PaO2"]);
                              const fio2Raw = num(p.gasometriaHistory[col]["FiO2"]);
                              if (!isNaN(pao2) && !isNaN(fio2Raw) && fio2Raw > 0) {
                                const fio2Dec = fio2Raw >= 1 ? fio2Raw / 100 : fio2Raw;
                                p.gasometriaHistory[col]["P/F"] = (pao2 / fio2Dec).toFixed(0);
                              } else {
                                p.gasometriaHistory[col]["P/F"] = "";
                              }

                              // 5) Estado
                              setPatients((prev) => {
                                const up = [...prev];
                                up[activeTab] = p;
                                return up;
                              });

                              // 6) Persistência — agora com o payload garantido
                              save(p, `Gasometria: Editou ${param} (Ref: ${col})`);

                              // 7) Limpa o rascunho
                              setGasoDraft((prev) => {
                                const next = { ...prev, [col]: { ...(prev[col] || {}) } };
                                delete next[col][param];
                                if (!Object.keys(next[col]).length) delete next[col];
                                return next;
                              });
                            }}
                          />
                        </td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </fieldset>
          </div>

          {/* MODAL: NOVA GASOMETRIA */}
          {gasoModalOpen && (
            <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
              <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden">
                <div className="bg-slate-800 text-white p-3 flex justify-between items-center">
                  <h3 className="font-bold text-sm flex items-center gap-2"><TestTube size={16} /> Nova Gasometria</h3>
                  <button onClick={() => setGasoModalOpen(false)} className="hover:bg-white/20 p-1 rounded transition-colors">
                    <X size={18} />
                  </button>
                </div>
                <div className="p-4 space-y-3">
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Data</label>
                    <input
                      type="date"
                      value={gasoNovaData}
                      onChange={(e) => setGasoNovaData(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-sm bg-white outline-none focus:ring-2 focus:ring-blue-200"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Horário</label>
                    <input
                      type="time"
                      value={gasoNovaHora}
                      onChange={(e) => setGasoNovaHora(e.target.value)}
                      className="w-full p-2 border border-slate-300 rounded-lg text-sm bg-white outline-none focus:ring-2 focus:ring-blue-200"
                    />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Tipo de amostra</label>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => setGasoNovoTipo("arterial")}
                        className={`flex-1 py-2 rounded-lg border-2 font-bold text-xs transition-all ${
                          gasoNovoTipo === "arterial"
                            ? "bg-rose-50 border-rose-500 text-rose-700"
                            : "bg-white border-slate-200 text-slate-500 hover:border-rose-300"
                        }`}
                      >
                        Arterial
                      </button>
                      <button
                        type="button"
                        onClick={() => setGasoNovoTipo("venosaCentral")}
                        className={`flex-1 py-2 rounded-lg border-2 font-bold text-xs transition-all ${
                          gasoNovoTipo === "venosaCentral"
                            ? "bg-indigo-50 border-indigo-500 text-indigo-700"
                            : "bg-white border-slate-200 text-slate-500 hover:border-indigo-300"
                        }`}
                      >
                        Venosa Central
                      </button>
                    </div>
                  </div>
                </div>
                <div className="p-3 bg-slate-50 border-t flex justify-end gap-2">
                  <button
                    onClick={() => setGasoModalOpen(false)}
                    className="px-4 py-2 rounded-lg font-bold text-slate-500 hover:bg-slate-200 text-xs transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={() => {
                      if (!gasoNovaData || !gasoNovaHora) {
                        alert("Informe a data e o horário da gasometria.");
                        return;
                      }
                      const [a, m, dia] = gasoNovaData.split("-");
                      // 🔑 A chave carrega o ANO: "01/01/2027 - 08:00".
                      // Sem o ano, o sort não distingue 31/12 de 01/01.
                      const nomeColuna = `${dia}/${m}/${a} - ${gasoNovaHora}`;

                      // Duplicidade por data+hora real (cobre também as colunas
                      // antigas, cuja chave não tem ano).
                      const jaExiste = (currentPatient.customGasometriaCols || []).some((c) => {
                        const reg = currentPatient.gasometriaHistory?.[c] || {};
                        const dataC = reg._data || "";
                        const horaC = reg._hora || (c.split(" - ")[1] || "");
                        return dataC === gasoNovaData && horaC === gasoNovaHora;
                      });
                      if (jaExiste) {
                        alert("Já existe uma gasometria nesse dia e horário.");
                        return;
                      }

                      if (localEditRef) localEditRef.current = true;
                      const up = [...patients];
                      if (!up[activeTab].customGasometriaCols) up[activeTab].customGasometriaCols = [];
                      if (!up[activeTab].gasometriaHistory) up[activeTab].gasometriaHistory = {};
                      up[activeTab].customGasometriaCols.unshift(nomeColuna);
                      up[activeTab].gasometriaHistory[nomeColuna] = {
                        ...(up[activeTab].gasometriaHistory[nomeColuna] || {}),
                        _hora: gasoNovaHora,
                        _data: gasoNovaData,
                        _tipo: gasoNovoTipo
                      };
                      setPatients(up);
                      save(up[activeTab], `Fisioterapia: Adicionou gasometria em ${nomeColuna} (${gasoNovoTipo})`);
                      setGasoModalOpen(false);
                      setTimeout(() => {
                        if (localEditRef) localEditRef.current = false;
                      }, 3000);
                    }}
                    className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white rounded-lg font-bold text-xs shadow transition-colors"
                  >
                    Criar Coluna
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* GERAR EVOLUÇÃO */}
          <div className="mt-8 mb-6 border-t-2 border-slate-200 pt-6">
            <button onClick={(e) => {
              e.preventDefault();
              setEvolucaoData({
                estadoGeral: currentPatient.physio?.estadoGeral || "",
                sistemaNervoso: currentPatient.physio?.sistemaNervoso || "",
                sistemaRespiratorio: currentPatient.physio?.sistemaRespiratorio || "",
                sistemaCardiovascular: currentPatient.physio?.sistemaCardiovascular || "",
                sistemaDigestivo: currentPatient.physio?.sistemaDigestivo || "",
                sistemaMusculoesqueletico: currentPatient.physio?.sistemaMusculoesqueletico || "",
                intercorrencias: currentPatient.physio?.intercorrencias || "",
                condutas: currentPatient.physio?.condutas || currentPatient.physio?.admissao_condutas || "",
                planoMetas: currentPatient.physio?.planoMetas || "",
                mobilizacao: [],
                mrcScore: "",
                ims: ""
              });
              setShowEvolucaoModal(true);
            }} 
            className="w-full p-4 bg-gradient-to-r from-cyan-700 to-blue-800 text-white font-black rounded-xl shadow-lg hover:from-cyan-600 hover:to-blue-700 transition-all flex justify-center items-center gap-3 uppercase tracking-wider text-sm"><FileText size={20} className="text-cyan-200" /> Gerar Evolução Diária
            </button>
          </div>

          <PhysioEvoModal
            showPhysioEvoModal={showEvolucaoModal}
            setShowPhysioEvoModal={setShowEvolucaoModal}
            currentPatient={currentPatient}
            updateNested={updateNested}
            handleBlurSave={handleBlurSave}
            handleGeneratePhysioEvo={handleGeneratePhysioEvo}
          />

      {/* MODAL DE GRÁFICO EVOLUTIVO DE O2 (RECHARTS) */}
      {showO2History && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-5xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[90vh] animate-fade-in">
            <div className="bg-cyan-700 p-4 flex justify-between items-center text-white shrink-0">
              <div className="flex items-center gap-2">
                <Activity size={24} />
                <h2 className="text-lg font-black tracking-wide">Evolução de Oxigenação e Suporte</h2>
              </div>
              <button onClick={() => setShowO2History(false)} className="p-1 hover:bg-white/20 rounded-lg transition-colors">
                <X size={24} />
              </button>
            </div>
            
            <div className="p-6 overflow-y-auto bg-slate-50 flex-1">
              {chartData.length > 0 ? (
                <div className="h-[450px] w-full bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={chartData} margin={{ top: 20, right: 10, left: -20, bottom: 60 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      
                      <XAxis 
                        dataKey="label" 
                        tick={<CustomXAxisTick />} 
                        interval="preserveStartEnd"
                      />
                      
                      {/* Eixo Y Esquerdo (PaO2 e P/F) */}
                      <YAxis 
                        yAxisId="left" 
                        tick={{fontSize: 11, fill: '#64748b'}} 
                        axisLine={false} 
                        tickLine={false}
                      />
                      
                      {/* Eixo Y Direito (FiO2 em %) - Cor Laranja */}
                      <YAxis 
                        yAxisId="right" 
                        orientation="right" 
                        domain={[20, 100]} 
                        tick={{fontSize: 11, fill: '#ea580c', fontWeight: 'bold'}} 
                        axisLine={false} 
                        tickLine={false}
                      />
                      
                      <Tooltip content={<CustomTooltip />} />
                      <Legend verticalAlign="top" height={36} wrapperStyle={{ fontWeight: 'bold', fontSize: '12px' }}/>
                      
                      {/* 1º - FiO2: connectNulls={true}. Linha contínua sempre */}
                      <Line 
                        yAxisId="right" 
                        type="monotone" 
                        name="FiO2 (%)" 
                        dataKey="FiO2" 
                        stroke="#ea580c" 
                        strokeWidth={3} 
                        connectNulls={true} 
                        dot={{r: 4, strokeWidth: 2}} 
                        activeDot={{r: 6}} 
                      />

                      {/* 2º - PaO2: connectNulls={false}. As bolinhas somem nos pontos interpolados */}
                      <Line 
                        yAxisId="left" 
                        type="monotone" 
                        name="PaO2" 
                        dataKey="PaO2" 
                        stroke="#0284c7" 
                        strokeWidth={3} 
                        connectNulls={false} 
                        dot={(props) => props.payload.isInterpolated ? null : <circle cx={props.cx} cy={props.cy} r={4} stroke={props.stroke} strokeWidth={2} fill="#fff" />} 
                        activeDot={(props) => props.payload.isInterpolated ? null : <circle cx={props.cx} cy={props.cy} r={6} fill={props.stroke} stroke="#fff" strokeWidth={2} />} 
                      />
                      
                      {/* 3º - P/F: connectNulls={false}. As bolinhas somem nos pontos interpolados */}
                      <Line 
                        yAxisId="left" 
                        type="monotone" 
                        name="P/F" 
                        dataKey="PF" 
                        stroke="#16a34a" 
                        strokeWidth={3} 
                        connectNulls={false} 
                        dot={(props) => props.payload.isInterpolated ? null : <circle cx={props.cx} cy={props.cy} r={4} stroke={props.stroke} strokeWidth={2} fill="#fff" />} 
                        activeDot={(props) => props.payload.isInterpolated ? null : <circle cx={props.cx} cy={props.cy} r={6} fill={props.stroke} stroke="#fff" strokeWidth={2} />} 
                      />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              ) : (
                <div className="text-center p-8 bg-white rounded-xl border border-slate-200">
                  <div className="flex justify-center mb-4"><Activity size={40} className="text-slate-300" /></div>
                  <p className="text-slate-500 font-medium">Nenhum histórico de gasometria ou suporte registrado ainda.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: HISTÓRICO DE TROCAS DE VIA AÉREA                                  */}
      {/* ========================================================================= */}
      {modalTrocaVA?.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-cyan-500/20">
            
            <div className="bg-cyan-600 p-5 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><RefreshCw size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">
                  {modalTrocaVA.tipo ? `Histórico de Trocas (${modalTrocaVA.tipo})` : 'Histórico de Trocas de Via Aérea'}
                </h2>
              </div>
              <button onClick={() => setModalTrocaVA({ isOpen: false, tipo: "", data: "" })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors">
                <X size={24} />
              </button>
            </div>

            <div className="p-6 bg-slate-50 space-y-4 overflow-y-auto max-h-[75vh]">
              <p className="text-xs font-bold text-slate-500 text-center">
                Todas as trocas de TOT/TQT registradas
              </p>

              {trocasExibidasVA.length === 0 ? (
                <p className="text-sm text-slate-400 italic text-center py-6">
                  Nenhuma troca registrada. Use o botão "Troca TOT/TQT" para registrar.
                </p>
              ) : (
                <div className="space-y-3">
                  {trocasExibidasVA.map(t => (
                    <div key={t.id} className="bg-white border border-slate-200 rounded-xl p-3 flex justify-between items-start gap-2">
                      <div className="min-w-0">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span className="text-sm font-black text-slate-700">{t.tipo}</span>
                          <span className="text-xs font-bold text-cyan-700 bg-cyan-50 px-2 py-0.5 rounded-full">
                            {t.data}{t.horario ? ` às ${t.horario}` : ''}
                          </span>
                          {t.numeroCannula && <span className="text-xs font-bold text-slate-500">Cânula nº {t.numeroCannula}</span>}
                        </div>
                        {t.motivo && <p className="text-xs text-slate-500 mt-1">Motivo: {t.motivo}</p>}
                        {t.intercorrencias?.length > 0 && (
                          <p className="text-xs text-amber-600 mt-0.5">Intercorrências: {t.intercorrencias.join(', ')}</p>
                        )}
                        {t.observacao && <p className="text-xs text-slate-400 mt-0.5 italic">{t.observacao}</p>}
                      </div>
                      <button
                        onClick={() => { if (window.confirm('Excluir esta troca de via aérea?')) excluirTrocaVA(t.id); }}
                        className="p-1.5 rounded-lg text-red-500 hover:bg-red-50 transition-colors shrink-0"
                        title="Excluir"
                      >
                        <Trash2 size={16} />
                      </button>
                    </div>
                  ))}
                </div>
              )}

              <div className="flex gap-3 pt-4 border-t border-slate-200">
                <button onClick={() => setModalTrocaVA({ isOpen: false, tipo: "", data: "" })} className="flex-1 py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">
                  Fechar
                </button>
              </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* ========================================================================= */}
      {/* MODAL: TROCA DE TOT/TQT                                                  */}
      {/* ========================================================================= */}
      {modalTrocaTOT.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-cyan-500/20 my-auto">
            <div className="bg-cyan-600 p-5 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><RefreshCw size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">Troca de TOT/TQT</h2>
              </div>
              <button onClick={() => setModalTrocaTOT({ ...modalTrocaTOT, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>

            <div className="p-6 bg-slate-50 space-y-6 overflow-y-auto max-h-[70vh]">

              {/* DATA */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Data da Troca</label>
                <input 
                  type="date" 
                  value={modalTrocaTOT.data}
                  onChange={(e) => setModalTrocaTOT({ ...modalTrocaTOT, data: e.target.value })}
                  className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 font-bold text-center"
                />
              </div>

              {/* HORÁRIO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário da Troca</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  <select className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalTrocaTOT.horario ? modalTrocaTOT.horario.split(':')[0] : "00"} onChange={(e) => setModalTrocaTOT({ ...modalTrocaTOT, horario: `${e.target.value}:${modalTrocaTOT.horario ? modalTrocaTOT.horario.split(':')[1] : '00'}` })}>
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => <option key={h} value={h}>{h}h</option>)}
                  </select>
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  <select className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalTrocaTOT.horario ? modalTrocaTOT.horario.split(':')[1] : "00"} onChange={(e) => setModalTrocaTOT({ ...modalTrocaTOT, horario: `${modalTrocaTOT.horario ? modalTrocaTOT.horario.split(':')[0] : '00'}:${e.target.value}` })}>
                    {['00','15','30','45'].map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>

              {/* TIPO (TOT ou TQT) */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">Tipo de Via Aérea</label>
                <div className="grid grid-cols-2 gap-2">
                  {['TOT', 'TQT'].map(tipo => (
                    <button key={tipo} onClick={() => setModalTrocaTOT({ ...modalTrocaTOT, tipo })} className={`p-3 rounded-xl border-2 font-bold text-xs uppercase tracking-wide transition-all ${modalTrocaTOT.tipo === tipo ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-md scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200'}`}>{tipo}</button>
                  ))}
                </div>
              </div>

              {/* Nº DA CÂNULA */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Nº da Cânula</label>
                <div className="flex flex-wrap justify-center gap-2">
                  {['5', '6', '6.5', '7', '7.5', '8', '8.5', '9', '9.5'].map(num => (
                    <button key={num} onClick={() => setModalTrocaTOT({ ...modalTrocaTOT, numeroCannula: num })} className={`w-14 p-3 rounded-xl border-2 font-black text-lg transition-all ${modalTrocaTOT.numeroCannula === num ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-md scale-[1.05]' : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200'}`}>{num}</button>
                  ))}
                </div>
              </div>

              {/* MOTIVO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">Motivo da Troca</label>
                <div className="flex flex-wrap gap-2 justify-center">
                  {['Secreção/obstrução', 'Vazamento de balonete', 'Decanulação acidental', 'Troca programada', 'Infecção local / outro'].map(mot => (
                    <button key={mot} type="button" onClick={() => setModalTrocaTOT({ ...modalTrocaTOT, motivo: mot })} className={`p-2.5 rounded-xl border-2 font-bold text-[11px] uppercase tracking-wide transition-all ${modalTrocaTOT.motivo === mot ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-md' : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200'}`}>{mot}</button>
                  ))}
                </div>
                {modalTrocaTOT.motivo === 'Infecção local / outro' && (
                  <input 
                    type="text" 
                    value={modalTrocaTOT.motivoOutro}
                    onChange={(e) => setModalTrocaTOT({ ...modalTrocaTOT, motivoOutro: e.target.value })}
                    placeholder="Descreva o motivo"
                    className="w-full mt-2 p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 text-sm"
                  />
                )}
              </div>

              {/* INTERCORRÊNCIAS */}
              <div className="bg-white border border-slate-200 rounded-2xl p-4">
                <label className="text-xs font-bold text-slate-500 mb-2 block">Intercorrências (opcional)</label>
                <div className="flex flex-wrap gap-2">
                  {['Sangramento', 'Hipoxemia (SpO₂ < 90%)', 'Bradicardia', 'Taquicardia', 'Hipotensão', 'Falha na punção', 'Necessitou de O₂ suplementar'].map(inter => (
                    <button 
                      key={inter} 
                      type="button"
                      onClick={() => {
                        const jaTem = modalTrocaTOT.intercorrencias.includes(inter);
                        setModalTrocaTOT({ 
                          ...modalTrocaTOT, 
                          intercorrencias: jaTem 
                            ? modalTrocaTOT.intercorrencias.filter(i => i !== inter) 
                            : [...modalTrocaTOT.intercorrencias, inter] 
                        });
                      }}
                      className={`p-2 rounded-xl border-2 font-bold text-[11px] uppercase tracking-wide transition-all ${modalTrocaTOT.intercorrencias.includes(inter) ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-md' : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200'}`}
                    >
                      {inter}
                    </button>
                  ))}
                </div>
              </div>

              {/* OBSERVAÇÃO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Observação (opcional)</label>
                <textarea 
                  value={modalTrocaTOT.observacao}
                  onChange={(e) => setModalTrocaTOT({ ...modalTrocaTOT, observacao: e.target.value })}
                  placeholder="Ex: Aspecto, sangramento, posição da cânula..."
                  className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 text-sm resize-none h-20"
                />
              </div>

              <div className="flex gap-3 pt-4 border-t border-slate-200 shrink-0">
                <button onClick={() => setModalTrocaTOT({ ...modalTrocaTOT, isOpen: false })} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">Cancelar</button>
                <button disabled={!modalTrocaTOT.horario || !modalTrocaTOT.tipo} onClick={salvarTrocaTOT} className="flex-1 py-4 bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"><CheckCircle2 size={18} /> Salvar</button>
              </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* ======================================================== */}
      {/* MODAL: TITULAÇÃO DE PEEP                                  */}
      {/* ======================================================== */}
      {modalTitularPeep.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-cyan-500/20 my-auto">
            <div className="bg-cyan-600 p-5 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Gauge size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">Titulação de PEEP</h2>
              </div>
              <button onClick={() => setModalTitularPeep({ ...modalTitularPeep, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>

            {/* INDICADOR DE ETAPA */}
            <div className="px-6 pt-4 flex items-center justify-center gap-2">
              {['Parâmetros prévios', 'PEEP inicial', 'Titulação', 'Finalização'].map((nome, i) => (
                <div key={nome} className="flex items-center gap-1">
                  <div className={`w-6 h-6 rounded-full flex items-center justify-center text-[10px] font-black ${i + 1 === modalTitularPeep.etapa ? 'bg-cyan-600 text-white' : i + 1 < modalTitularPeep.etapa ? 'bg-cyan-200 text-cyan-700' : 'bg-slate-200 text-slate-400'}`}>{i + 1}</div>
                  <span className={`text-[9px] font-bold uppercase tracking-wide ${i + 1 === modalTitularPeep.etapa ? 'text-cyan-700' : 'text-slate-400'}`}>{nome}</span>
                  {i < 3 && <div className="w-4 h-px bg-slate-200"></div>}
                </div>
              ))}
            </div>

            <div className="p-6 bg-slate-50 space-y-6 overflow-y-auto max-h-[70vh]">

              {/* DATA */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Data do Procedimento</label>
                <input 
                  type="date" 
                  value={modalTitularPeep.data}
                  onChange={(e) => setModalTitularPeep({ ...modalTitularPeep, data: e.target.value })}
                  className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 font-bold text-center"
                />
              </div>

              {/* ============ ETAPA 1: PARÂMETROS PRÉVIOS ============ */}
              {modalTitularPeep.etapa === 1 && (
                <div className="space-y-4">
                  <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="bg-cyan-50 px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                      <h3 className="text-sm font-black text-cyan-800 uppercase tracking-wide">Parâmetros Antes</h3>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold text-slate-500">Hora:</span>
                        <input 
                          type="time" 
                          value={modalTitularPeep.pre.hora}
                          onChange={(e) => setModalTitularPeep({ ...modalTitularPeep, pre: { ...modalTitularPeep.pre, hora: e.target.value } })}
                          className="p-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 text-sm"
                        />
                      </div>
                    </div>
                    <div className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {[
                        { key: 'spo2', label: 'SpO₂', unit: '%', ph: '96' },
                        { key: 'pa', label: 'PA', unit: 'mmHg', ph: '120x80' },
                        { key: 'fc', label: 'FC', unit: 'bpm', ph: '80' },
                        { key: 'fio2', label: 'FiO₂', unit: '%', ph: '40' },
                        { key: 'peep', label: 'PEEP', unit: 'cmH₂O', ph: '8' },
                        { key: 'vc', label: 'VC', unit: 'mL', ph: '420' },
                        { key: 'fr', label: 'FR', unit: 'irpm', ph: '16' },
                        { key: 'pinsp', label: 'Pinsp', unit: 'cmH₂O', ph: '18' }
                      ].map(campo => (
                        <div key={campo.key}>
                          <label className="text-[10px] font-bold text-slate-500 mb-1 block">{campo.label} {campo.unit && <span className="text-slate-400">({campo.unit})</span>}</label>
                          <input 
                            type="text" 
                            inputMode="numeric"
                            placeholder={campo.ph}
                            value={modalTitularPeep.pre[campo.key]}
                            onChange={(e) => setModalTitularPeep({ ...modalTitularPeep, pre: { ...modalTitularPeep.pre, [campo.key]: e.target.value } })}
                            className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 text-sm font-bold text-center"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex gap-3 pt-2">
                    <button onClick={() => setModalTitularPeep({ ...modalTitularPeep, isOpen: false })} className="px-4 py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">Cancelar</button>
                    <button onClick={() => setModalTitularPeep({ ...modalTitularPeep, etapa: 2 })} className="flex-1 py-3 bg-cyan-600 hover:bg-cyan-700 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider">Avançar →</button>
                  </div>
                </div>
              )}

              {/* ============ ETAPA 2: PEEP INICIAL PÓS-RECRUTAMENTO ============ */}
              {modalTitularPeep.etapa === 2 && (
                <div className="space-y-4">
                  <div className="bg-white border border-slate-200 rounded-2xl p-4">
                    <label className="text-xs font-bold text-slate-600 mb-3 block text-center">PEEP inicial após recrutamento (cmH₂O)</label>
                    <input 
                      type="number" 
                      min="5" 
                      max="40"
                      value={modalTitularPeep.peepInicialPos}
                      onChange={(e) => setModalTitularPeep({ ...modalTitularPeep, peepInicialPos: e.target.value })}
                      placeholder="Ex: 20"
                      className="w-full p-4 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 text-2xl font-black text-center"
                    />
                    <p className="text-[11px] text-slate-400 text-center mt-3">
                      A tabela será montada descendo de 2 em 2 até {parseInt(modalTitularPeep.peepInicialPos) % 2 === 0 ? '6' : '5'} cmH₂O.
                    </p>
                  </div>

                  <div className="flex gap-3">
                    <button onClick={() => setModalTitularPeep({ ...modalTitularPeep, etapa: 1 })} className="px-4 py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">← Voltar</button>
                    <button 
                      disabled={!modalTitularPeep.peepInicialPos || parseInt(modalTitularPeep.peepInicialPos) < 5}
                      onClick={() => setModalTitularPeep(p => ({ ...p, linhas: gerarLinhasTitulacao(p.peepInicialPos), etapa: 3 }))}
                      className="flex-1 py-3 bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
                    >
                      Montar Tabela →
                    </button>
                  </div>
                </div>
              )}

              {/* ============ ETAPA 3: TABELA DE TITULAÇÃO ============ */}
              {modalTitularPeep.etapa === 3 && (
                <div className="space-y-4">
                  <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="bg-cyan-50 px-4 py-3 border-b border-slate-200">
                      <h3 className="text-sm font-black text-cyan-800 uppercase tracking-wide">Tabela de Titulação</h3>
                      <p className="text-[10px] text-slate-500 mt-0.5">DP = Pplatô − PEEP • Complacência = VC ÷ DP (calculadas automaticamente)</p>
                    </div>
                    <div className="overflow-x-auto">
                      <table className="w-full text-center text-xs">
                        <thead>
                          <tr className="bg-slate-100 text-slate-600">
                            <th className="p-2 font-black">PEEP (cmH₂O)</th>
                            <th className="p-2 font-black">Pplatô</th>
                            <th className="p-2 font-black">DP</th>
                            <th className="p-2 font-black">Ppico</th>
                            <th className="p-2 font-black">Complacência</th>
                            <th className="p-2 font-black">VCexp</th>
                            <th className="p-2 font-black">SpO₂</th>
                          </tr>
                        </thead>
                        <tbody>
                          {modalTitularPeep.linhas.map((linha, idx) => {
                            const calc = calcularLinhaTitulacao(linha);
                            return (
                              <tr key={linha.peep} className="border-t border-slate-100">
                                <td className="p-1.5 font-black text-cyan-700">{linha.peep}</td>
                                <td className="p-1.5"><input type="number" value={linha.pplato} onChange={(e) => atualizarLinhaTitulacao(idx, 'pplato', e.target.value)} className="w-14 p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300" /></td>
                                <td className="p-1.5 font-black text-slate-700">{calc.dp !== '' ? calc.dp : '—'}</td>
                                <td className="p-1.5"><input type="number" value={linha.ppico} onChange={(e) => atualizarLinhaTitulacao(idx, 'ppico', e.target.value)} className="w-14 p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300" /></td>
                                <td className="p-1.5 font-black text-slate-700">{calc.complacencia !== '' ? calc.complacencia : '—'}</td>
                                <td className="p-1.5"><input type="number" value={linha.vc} onChange={(e) => atualizarLinhaTitulacao(idx, 'vc', e.target.value)} className="w-16 p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300" /></td>
                                <td className="p-1.5"><input type="number" value={linha.spo2} onChange={(e) => atualizarLinhaTitulacao(idx, 'spo2', e.target.value)} className="w-14 p-1.5 bg-slate-50 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300" /></td>
                              </tr>
                            );
                          })}
                        </tbody>
                      </table>
                    </div>
                  </div>

                  <div className="flex gap-3">
                    <button onClick={() => setModalTitularPeep({ ...modalTitularPeep, etapa: 2 })} className="px-4 py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">← Voltar</button>
                    <button 
                      disabled={!modalTitularPeep.linhas.some(l => l.pplato !== '' )}
                      onClick={() => setModalTitularPeep({ ...modalTitularPeep, etapa: 4 })}
                      className="flex-1 py-3 bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
                    >
                      Finalizar Titulação →
                    </button>
                  </div>
                </div>
              )}

              {/* ============ ETAPA 4: PEEP UTILIZADA + PARÂMETROS APÓS ============ */}
              {modalTitularPeep.etapa === 4 && (
                <div className="space-y-4">
                  <div className="bg-white border border-slate-200 rounded-2xl p-4">
                    <label className="text-xs font-bold text-slate-600 mb-3 block text-center">PEEP utilizada após o procedimento (cmH₂O)</label>
                    <div className="flex flex-wrap justify-center gap-2">
                      {modalTitularPeep.linhas.map(linha => (
                        <button
                          key={linha.peep}
                          type="button"
                          onClick={() => {
                            const calc = calcularLinhaTitulacao(linha);
                            setModalTitularPeep(p => ({
                              ...p,
                              peepUtilizada: String(linha.peep),
                              pos: { ...p.pos, peep: String(linha.peep), spo2: p.pos.spo2 || linha.spo2 || '' }
                            }));
                          }}
                          className={`w-14 p-3 rounded-xl border-2 font-black text-lg transition-all ${modalTitularPeep.peepUtilizada === String(linha.peep) ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-md scale-[1.05]' : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200'}`}
                        >
                          {linha.peep}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                    <div className="bg-cyan-50 px-4 py-3 border-b border-slate-200 flex items-center justify-between">
                      <h3 className="text-sm font-black text-cyan-800 uppercase tracking-wide">Parâmetros Após</h3>
                      <div className="flex items-center gap-2">
                        <span className="text-[10px] font-bold text-slate-500">Hora:</span>
                        <input 
                          type="time" 
                          value={modalTitularPeep.pos.hora}
                          onChange={(e) => setModalTitularPeep({ ...modalTitularPeep, pos: { ...modalTitularPeep.pos, hora: e.target.value } })}
                          className="p-1.5 bg-white border border-slate-200 rounded-lg text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 text-sm"
                        />
                      </div>
                    </div>
                    <div className="p-4 grid grid-cols-2 sm:grid-cols-4 gap-3">
                      {[
                        { key: 'spo2', label: 'SpO₂', unit: '%', ph: '96' },
                        { key: 'pa', label: 'PA', unit: 'mmHg', ph: '120x80' },
                        { key: 'fc', label: 'FC', unit: 'bpm', ph: '80' },
                        { key: 'fio2', label: 'FiO₂', unit: '%', ph: '40' },
                        { key: 'peep', label: 'PEEP', unit: 'cmH₂O', ph: '' },
                        { key: 'vc', label: 'VC', unit: 'mL', ph: '420' },
                        { key: 'fr', label: 'FR', unit: 'irpm', ph: '16' },
                        { key: 'pinsp', label: 'Pinsp', unit: 'cmH₂O', ph: '18' }
                      ].map(campo => (
                        <div key={campo.key}>
                          <label className="text-[10px] font-bold text-slate-500 mb-1 block">{campo.label} {campo.unit && <span className="text-slate-400">({campo.unit})</span>}</label>
                          <input 
                            type="text" 
                            inputMode="numeric"
                            placeholder={campo.ph}
                            value={modalTitularPeep.pos[campo.key]}
                            onChange={(e) => setModalTitularPeep({ ...modalTitularPeep, pos: { ...modalTitularPeep.pos, [campo.key]: e.target.value } })}
                            className="w-full p-2.5 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 text-sm font-bold text-center"
                          />
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="flex gap-3 pt-2 border-t border-slate-200">
                    <button onClick={() => setModalTitularPeep({ ...modalTitularPeep, etapa: 3 })} className="px-4 py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">← Voltar</button>
                    <button 
                      disabled={!modalTitularPeep.peepUtilizada}
                      onClick={salvarTitulacaoPeep} 
                      className="flex-1 py-3 bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
                    >
                      <CheckCircle2 size={18} /> Salvar Titulação
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
        </ModalPortal>
      )}
      
      {/* ========================================================================= */}
      {/* MODAL EXCLUSIVO: ASPIRAÇÃO TRAQUEAL DA FISIOTERAPIA v2                     */}
      {/* ========================================================================= */}
      {modalAspiracaoFisio?.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-2 sm:p-4 text-left">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[95vh] animate-fade-in border-4 border-cyan-500/20">
            
            {/* CABEÇALHO FIXO */}
            <div className="bg-cyan-700 p-4 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Wind size={20} /></div>
                <h2 className="text-lg font-black tracking-wide">Aspiração Traqueal (Fisio)</h2>
              </div>
              <button onClick={() => setModalAspiracaoFisio({ ...modalAspiracaoFisio, isOpen: false })} className="p-1 hover:bg-white/20 rounded-xl transition-colors">
                <X size={24} />
              </button>
            </div>

            {/* CORPO ROLÁVEL */}
            <div className="p-5 bg-slate-50 space-y-6 overflow-y-auto">

              {/* HORÁRIO DA ASPIRAÇÃO */}
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Horário da Aspiração</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  <select className="w-24 p-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalAspiracaoFisio.horario ? modalAspiracaoFisio.horario.split(':')[0] : "08"} onChange={(e) => setModalAspiracaoFisio({ ...modalAspiracaoFisio, horario: `${e.target.value}:${modalAspiracaoFisio.horario ? modalAspiracaoFisio.horario.split(':')[1] : '00'}` })}>
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => <option key={h} value={h}>{h}h</option>)}
                  </select>
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  <select className="w-24 p-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalAspiracaoFisio.horario ? modalAspiracaoFisio.horario.split(':')[1] : "00"} onChange={(e) => setModalAspiracaoFisio({ ...modalAspiracaoFisio, horario: `${modalAspiracaoFisio.horario ? modalAspiracaoFisio.horario.split(':')[0] : '00'}:${e.target.value}` })}>
                    {['00','15','30','45'].map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>

              {/* SISTEMA E VIA AÉREA */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Sistema</label>
                  <div className="grid grid-cols-1 gap-2">
                    {['Aberto', 'Fechado'].map(sist => (
                      <button key={sist} type="button" onClick={() => setModalAspiracaoFisio({ ...modalAspiracaoFisio, sistema: sist })} className={`p-2.5 rounded-xl border-2 font-bold text-xs uppercase tracking-wide transition-all ${modalAspiracaoFisio.sistema === sist ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-sm scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200'}`}>{sist}</button>
                    ))}
                  </div>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Via Aérea</label>
                  <div className="grid grid-cols-1 gap-2">
                    {['TOT', 'TQT', 'VAS'].map(via => (
                      <button key={via} type="button" onClick={() => setModalAspiracaoFisio({ ...modalAspiracaoFisio, viaAerea: via })} className={`p-2.5 rounded-xl border-2 font-bold text-xs uppercase tracking-wide transition-all ${modalAspiracaoFisio.viaAerea === via ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-sm scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200'}`}>{via}</button>
                    ))}
                  </div>
                </div>
              </div>

              {/* QUANTIDADE DE SECREÇÃO */}
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Quantidade de Secreção</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {['Pequena', 'Moderada', 'Grande', 'Abundante'].map(qtd => (
                    <button key={qtd} type="button" onClick={() => setModalAspiracaoFisio({ ...modalAspiracaoFisio, quantidade: qtd })} className={`p-2 rounded-xl border-2 font-bold text-[10px] uppercase tracking-wide transition-all ${modalAspiracaoFisio.quantidade === qtd ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-sm scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200'}`}>{qtd}</button>
                  ))}
                </div>
              </div>

              {/* CARACTERÍSTICA */}
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Característica</label>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                  {['Fluida', 'Espessa', 'Mucoide', 'Mucopurul.', 'Hemoptoica', 'Hemática', 'Espumosa', 'Rolhas'].map(c => (
                    <button key={c} type="button" onClick={() => setModalAspiracaoFisio({ ...modalAspiracaoFisio, caracteristica: c })} className={`p-2 rounded-xl border-2 font-bold text-[10px] uppercase tracking-wide transition-all ${modalAspiracaoFisio.caracteristica === c ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-sm scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200'}`}>{c}</button>
                  ))}
                </div>
              </div>

              {/* COLORAÇÃO */}
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Coloração</label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {['Transparente', 'Esbranquiçada', 'Amarelada', 'Esverdeada', 'Acastanhada', 'Hemática'].map(cor => (
                    <button key={cor} type="button" onClick={() => setModalAspiracaoFisio({ ...modalAspiracaoFisio, coloracao: cor })} className={`p-2 rounded-xl border-2 font-bold text-[10px] uppercase tracking-wide transition-all ${modalAspiracaoFisio.coloracao === cor ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-sm scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200'}`}>{cor}</button>
                  ))}
                </div>
              </div>

              {/* OXIGENAÇÃO PRÉVIA */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Oximetria (SatO₂ Pré)</label>
                <div className="flex items-center justify-center gap-3">
                  <input type="number" min="0" max="100" value={modalAspiracaoFisio.oxigenacaoPre || ""} onChange={(e) => setModalAspiracaoFisio({ ...modalAspiracaoFisio, oxigenacaoPre: e.target.value })} placeholder="Ex: 95" className="w-32 p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 text-center text-lg font-bold" />
                  <span className="text-xs font-bold text-slate-400 uppercase">%</span>
                </div>
              </div>

              {/* INTERCORRÊNCIAS */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Intercorrências</label>
                <textarea value={modalAspiracaoFisio.intercorrencias || ""} onChange={(e) => setModalAspiracaoFisio({ ...modalAspiracaoFisio, intercorrencias: e.target.value })} placeholder="Tosse, desconforto, sangramento, etc." className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 text-sm resize-none h-16" />
              </div>
            </div>

            {/* RODAPÉ FIXO COM BOTÕES */}
            <div className="p-4 bg-white border-t border-slate-200 flex gap-3 shrink-0">
              <button type="button" onClick={() => setModalAspiracaoFisio({ ...modalAspiracaoFisio, isOpen: false })} className="px-4 py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">
                Cancelar
              </button>
              <button 
                type="button"
                disabled={!modalAspiracaoFisio.horario || !modalAspiracaoFisio.sistema || !modalAspiracaoFisio.viaAerea || !modalAspiracaoFisio.quantidade || !modalAspiracaoFisio.caracteristica || !modalAspiracaoFisio.coloracao} 
                onClick={salvarAspiracaoFisio} 
                className="flex-1 py-3 bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
              >
                Salvar
              </button>
            </div>

          </div>
        </div>
        </ModalPortal>
      )}

      {/* ========================================================================= */}
      {/* MODAL: SESSÃO DE VNI                                                      */}
      {/* ========================================================================= */}
      {modalVNI?.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-2 sm:p-4 text-left">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[95vh] animate-fade-in border-4 border-cyan-500/20">
            
            {/* CABEÇALHO FIXO */}
            <div className="bg-cyan-700 p-4 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Gauge size={20} /></div>
                <h2 className="text-lg font-black tracking-wide">Sessão de VNI</h2>
              </div>
              <button onClick={() => setModalVNI({ ...modalVNI, isOpen: false })} className="p-1 hover:bg-white/20 rounded-xl transition-colors">
                <X size={24} />
              </button>
            </div>

            {/* CORPO ROLÁVEL */}
            <div className="p-5 bg-slate-50 space-y-6 overflow-y-auto">

              {/* HORÁRIO */}
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Horário</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  <select className="w-24 p-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalVNI.horario ? modalVNI.horario.split(':')[0] : "08"} onChange={(e) => setModalVNI({ ...modalVNI, horario: `${e.target.value}:${modalVNI.horario ? modalVNI.horario.split(':')[1] : '00'}` })}>
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => <option key={h} value={h}>{h}h</option>)}
                  </select>
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  <select className="w-24 p-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalVNI.horario ? modalVNI.horario.split(':')[1] : "00"} onChange={(e) => setModalVNI({ ...modalVNI, horario: `${modalVNI.horario ? modalVNI.horario.split(':')[0] : '00'}:${e.target.value}` })}>
                    {['00','15','30','45'].map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>

              {/* MODO VNI */}
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Modo</label>
                <div className="grid grid-cols-3 gap-2">
                  {['BIPAP', 'CPAP', 'PSV'].map(m => (
                    <button key={m} type="button" onClick={() => setModalVNI({ ...modalVNI, modo: m })} className={`p-2.5 rounded-xl border-2 font-bold text-xs uppercase tracking-wide transition-all ${modalVNI.modo === m ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-sm scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200'}`}>{m}</button>
                  ))}
                </div>
              </div>

              {/* PARÂMETROS DINÂMICOS CONFORME O MODO */}
              {modalVNI.modo && (
                <div className="p-4 bg-white border border-slate-200 rounded-xl shadow-sm animate-fadeIn">
                  <label className="text-[10px] font-bold text-cyan-700 uppercase mb-3 block text-center border-b border-slate-100 pb-2">Parâmetros ({modalVNI.modo})</label>
                  
                  {modalVNI.modo === 'BIPAP' && (
                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">IPAP</label>
                        <input type="number" className="w-full p-2 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300 text-slate-700" value={modalVNI.ipap} onChange={e => setModalVNI({...modalVNI, ipap: e.target.value})} />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">EPAP</label>
                        <input type="number" className="w-full p-2 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300 text-slate-700" value={modalVNI.epap} onChange={e => setModalVNI({...modalVNI, epap: e.target.value})} />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">O₂</label>
                        <input type="text" placeholder="L/min" className="w-full p-2 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300 text-slate-700" value={modalVNI.o2} onChange={e => setModalVNI({...modalVNI, o2: e.target.value})} />
                      </div>
                    </div>
                  )}

                  {modalVNI.modo === 'CPAP' && (
                    <div className="grid grid-cols-2 gap-3">
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">PEEP</label>
                        <input type="number" className="w-full p-2 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300 text-slate-700" value={modalVNI.peep} onChange={e => setModalVNI({...modalVNI, peep: e.target.value})} />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">O₂</label>
                        <input type="text" placeholder="L/min" className="w-full p-2 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300 text-slate-700" value={modalVNI.o2} onChange={e => setModalVNI({...modalVNI, o2: e.target.value})} />
                      </div>
                    </div>
                  )}

                  {modalVNI.modo === 'PSV' && (
                    <div className="grid grid-cols-3 gap-3">
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">PS</label>
                        <input type="number" className="w-full p-2 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300 text-slate-700" value={modalVNI.ps} onChange={e => setModalVNI({...modalVNI, ps: e.target.value})} />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">PEEP</label>
                        <input type="number" className="w-full p-2 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300 text-slate-700" value={modalVNI.peep} onChange={e => setModalVNI({...modalVNI, peep: e.target.value})} />
                      </div>
                      <div>
                        <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1">FiO₂ (%)</label>
                        <input type="number" className="w-full p-2 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300 text-slate-700" value={modalVNI.o2} onChange={e => setModalVNI({...modalVNI, o2: e.target.value})} />
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* TEMPO DE UTILIZAÇÃO */}
              <div className="flex gap-2 items-end">
                <div className="flex-1">
                  <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block">Tempo de utilização</label>
                  <input type="number" className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 text-center font-bold" value={modalVNI.tempo} onChange={e => setModalVNI({...modalVNI, tempo: e.target.value})} />
                </div>
                <div className="flex-1">
                  <select className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 font-bold appearance-none cursor-pointer text-center" value={modalVNI.unidadeTempo} onChange={e => setModalVNI({...modalVNI, unidadeTempo: e.target.value})}>
                    <option value="minutos">Minutos</option>
                    <option value="horas">Horas</option>
                  </select>
                </div>
              </div>

              {/* SINAIS VITAIS DURANTE TERAPIA */}
              <div className="grid grid-cols-2 gap-4 p-4 bg-cyan-50/50 rounded-xl border border-cyan-100">
                <div>
                  <label className="text-[10px] font-bold text-cyan-800 uppercase mb-2 block text-center">FR (irpm)</label>
                  <input type="number" className="w-full p-3 bg-white border border-cyan-200 rounded-xl text-cyan-900 outline-none focus:ring-2 focus:ring-cyan-400 text-center font-black text-lg" value={modalVNI.fr} onChange={e => setModalVNI({...modalVNI, fr: e.target.value})} />
                </div>
                <div>
                  <label className="text-[10px] font-bold text-cyan-800 uppercase mb-2 block text-center">SpO₂ (%)</label>
                  <input type="number" className="w-full p-3 bg-white border border-cyan-200 rounded-xl text-cyan-900 outline-none focus:ring-2 focus:ring-cyan-400 text-center font-black text-lg" value={modalVNI.spo2} onChange={e => setModalVNI({...modalVNI, spo2: e.target.value})} />
                </div>
              </div>

            </div>

            {/* RODAPÉ FIXO */}
            <div className="p-4 bg-white border-t border-slate-200 flex gap-3 shrink-0">
              <button type="button" onClick={() => setModalVNI({ ...modalVNI, isOpen: false })} className="px-4 py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">
                Cancelar
              </button>
              <button 
                type="button"
                disabled={!modalVNI.modo || !modalVNI.tempo || !modalVNI.fr || !modalVNI.spo2} 
                onClick={salvarVNI} 
                className="flex-1 py-3 bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
              >
                Salvar Sessão
              </button>
            </div>

          </div>
        </div>
        </ModalPortal>
      )}

      {/*  */}
      {/* MODAL EXCLUSIVO: CHECKLIST DE IOT - PREVENÇÃO DE PAV                      */}
      {/*  */}
      {modalIOT?.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-2 sm:p-4 text-left">
          <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[95vh] animate-fade-in border-4 border-cyan-500/20">
            
            {/* CABEÇALHO FIXO */}
            <div className="bg-cyan-700 p-4 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Stethoscope size={20} /></div>
                <div>
                  <h2 className="text-lg font-black tracking-wide">Checklist de IOT</h2>
                  <p className="text-[10px] text-cyan-100 font-semibold">Prevenção de Pneumonia Associada à Ventilação Mecânica (PAV)</p>
                </div>
              </div>
              <button onClick={() => setModalIOT(null)} className="p-1 hover:bg-white/20 rounded-xl transition-colors">
                <X size={24} />
              </button>
            </div>

            {/* CORPO ROLÁVEL */}
            <div className="p-5 bg-slate-50 space-y-6 overflow-y-auto">

              {/* HORÁRIO */}
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Horário do Procedimento</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  <select className="w-24 p-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalIOT.horario ? modalIOT.horario.split(':')[0] : "08"} onChange={(e) => setModalIOT({ ...modalIOT, horario: `${e.target.value}:${modalIOT.horario ? modalIOT.horario.split(':')[1] : '00'}` })}>
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => <option key={h} value={h}>{h}h</option>)}
                  </select>
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  <select className="w-24 p-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalIOT.horario ? modalIOT.horario.split(':')[1] : "00"} onChange={(e) => setModalIOT({ ...modalIOT, horario: `${modalIOT.horario ? modalIOT.horario.split(':')[0] : '00'}:${e.target.value}` })}>
                    {['00','15','30','45'].map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>

              {/* INSERÇÃO DO TUBO */}
              <div className="space-y-4">
                <h3 className="text-xs font-black text-cyan-700 uppercase tracking-wider border-b border-cyan-200 pb-1">Inserção do Tubo</h3>

                {/* TENTATIVA */}
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Inserção do Tubo Traqueal</label>
                  <div className="grid grid-cols-3 gap-2">
                    {['Primeira Tentativa', 'Segunda Tentativa', 'Outras'].map(op => (
                      <button key={op} type="button" onClick={() => setModalIOT({ ...modalIOT, tentativa: op })} className={`p-2 rounded-xl border-2 font-bold text-[10px] uppercase tracking-wide transition-all ${modalIOT.tentativa === op ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-sm scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200'}`}>{op}</button>
                    ))}
                  </div>
                </div>

                {/* CONDIÇÃO */}
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Condição</label>
                  <div className="grid grid-cols-2 gap-2">
                    {['Urgência e Emergência', 'Programado'].map(op => (
                      <button key={op} type="button" onClick={() => setModalIOT({ ...modalIOT, condicao: op })} className={`p-2 rounded-xl border-2 font-bold text-[10px] uppercase tracking-wide transition-all ${modalIOT.condicao === op ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-sm scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200'}`}>{op}</button>
                    ))}
                  </div>
                </div>

                {/* NÚMERO DO TUBO E RIMA */}
                <div className="grid grid-cols-2 gap-4">
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Nº do Tubo Orotraqueal</label>
                    <input type="text" value={modalIOT.numeroTubo || ""} onChange={(e) => setModalIOT({ ...modalIOT, numeroTubo: e.target.value })} placeholder="Ex: 7.5" className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 text-center text-sm font-bold" />
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Rima</label>
                    <input type="text" value={modalIOT.rima || ""} onChange={(e) => setModalIOT({ ...modalIOT, rima: e.target.value })} placeholder="Ex: 21 cm" className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 text-center text-sm font-bold" />
                  </div>
                </div>

                {/* INDICAÇÃO */}
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Indicação</label>
                  <div className="grid grid-cols-2 gap-2">
                    {['Rebaixamento de nível de consciência', 'IRPA', 'Cirurgia eletiva', 'Outros'].map(op => (
                      <button key={op} type="button" onClick={() => setModalIOT({ ...modalIOT, indicacao: op })} className={`p-2 rounded-xl border-2 font-bold text-[10px] uppercase tracking-wide transition-all ${modalIOT.indicacao === op ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-sm scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200'}`}>{op}</button>
                    ))}
                  </div>
                  {modalIOT.indicacao === 'Outros' && (
                    <input type="text" value={modalIOT.indicacaoOutros || ""} onChange={(e) => setModalIOT({ ...modalIOT, indicacaoOutros: e.target.value })} placeholder="Especifique a indicação..." className="w-full p-3 mt-2 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 text-sm" />
                  )}
                </div>

                {/* LOCAL DA INSERÇÃO */}
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Local da Inserção</label>
                  <div className="grid grid-cols-3 gap-2">
                    {['Orotraqueal', 'Nasotraqueal', 'Traqueostomia'].map(op => (
                      <button key={op} type="button" onClick={() => setModalIOT({ ...modalIOT, localInserção: op })} className={`p-2 rounded-xl border-2 font-bold text-[10px] uppercase tracking-wide transition-all ${modalIOT.localInserção === op ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-sm scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200'}`}>{op}</button>
                    ))}
                  </div>
                </div>
              </div>

              {/* REINTUBAÇÃO < 48H */}
              <div className="bg-amber-50 border-2 border-amber-200 rounded-xl p-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <label className="text-[10px] font-black text-amber-700 uppercase tracking-wider block">Reintubação &lt; 48h</label>
                    <p className="text-[10px] text-amber-600/80 mt-0.5">Clique se o paciente foi reintubado em menos de 48h após extubação prévia</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setModalIOT({ ...modalIOT, reintubacao48h: !modalIOT.reintubacao48h })}
                    className={`px-4 py-2.5 rounded-xl border-2 font-black text-xs uppercase tracking-wider transition-all flex items-center gap-2 shrink-0 ${
                      modalIOT.reintubacao48h
                        ? 'border-red-500 bg-red-500 text-white shadow-md scale-[1.02]'
                        : 'border-amber-300 bg-white text-amber-600 hover:border-amber-400'
                    }`}
                  >
                    {modalIOT.reintubacao48h ? '✓ Sim' : 'Não'}
                  </button>
                </div>
              </div>

              {/* USO DE VNI */}
              <div className="bg-violet-50 border-2 border-violet-200 rounded-xl p-3">
                <div className="flex items-center justify-between gap-3">
                  <div>
                    <label className="text-[10px] font-black text-violet-700 uppercase tracking-wider block">Foi realizado ou considerado o uso de VNI?</label>
                    <p className="text-[10px] text-violet-600/80 mt-0.5">Ventilação Não Invasiva durante ou após o procedimento</p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setModalIOT({ ...modalIOT, vni: !modalIOT.vni })}
                    className={`px-4 py-2.5 rounded-xl border-2 font-black text-xs uppercase tracking-wider transition-all flex items-center gap-2 shrink-0 ${
                      modalIOT.vni
                        ? 'border-violet-500 bg-violet-500 text-white shadow-md scale-[1.02]'
                        : 'border-violet-300 bg-white text-violet-600 hover:border-violet-400'
                    }`}
                  >
                    {modalIOT.vni ? '✓ Sim' : 'Não'}
                  </button>
                </div>
              </div>

              {/* CHECKLIST DE CONFORMIDADE */}
              <div>
                <h3 className="text-xs font-black text-cyan-700 uppercase tracking-wider border-b border-cyan-200 pb-1 mb-3">Checklist de Boas Práticas</h3>
                <p className="text-[10px] text-slate-400 mb-3 text-center font-semibold">Conformidade: Sim / Não / Sim, depois de lembrado</p>
                <div className="space-y-2">
                  {[
                    { key: 'material', label: 'Selecionou e conferiu o material?' },
                    { key: 'identificacao', label: 'Conferiu a identificação do paciente?' },
                    { key: 'semAdornos', label: 'Equipe sem adornos?' },
                    { key: 'higieneMaos', label: 'Foi realizado higiene das mãos com a técnica correta?' },
                    { key: 'gorro', label: 'Foi utilizado gorro?' },
                    { key: 'mascara', label: 'Uso de Máscara por todos os envolvidos?' },
                    { key: 'avental', label: 'Uso de Avental?' },
                    { key: 'luvaEsteril', label: 'Uso de Luva Estéril?' },
                    { key: 'xylocaina', label: 'Uso de Xylocaína?' },
                    { key: 'inducao', label: 'Realizou indução medicamentosa?' },
                    { key: 'oportunidadeUnica', label: 'Inserção em oportunidade única?' },
                    { key: 'aspiradoVAS', label: 'Aspirado VAS antes do procedimento?' },
                    { key: 'ausculta', label: 'Feito ausculta pulmonar para fixação do TOT?' },
                    { key: 'fixado', label: 'Fixado TOT corretamente?' },
                    { key: 'sedacao', label: 'Instalou sedação conforme prescrição médica?' },
                    { key: 'cuff', label: 'Ajustou pressão do Cuff entre 20 e 30 cmH2O?' }
                  ].map(item => (
                    <div key={item.key} className="bg-white border border-slate-200 rounded-xl p-2.5">
                      <p className="text-xs font-semibold text-slate-700 mb-2">{item.label}</p>
                      <div className="grid grid-cols-3 gap-1.5">
                        {['Sim', 'Não', 'Sim, depois de lembrado'].map(op => (
                          <button key={op} type="button" onClick={() => setModalIOT({ ...modalIOT, conformidade: { ...modalIOT.conformidade, [item.key]: op } })} className={`p-1.5 rounded-lg border-2 font-bold text-[9px] uppercase tracking-wide transition-all ${modalIOT.conformidade[item.key] === op ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-sm' : 'border-slate-200 bg-slate-50 text-slate-400 hover:border-cyan-200'}`}>{op}</button>
                        ))}
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* MÉDICO RESPONSÁVEL (lista) */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Médico Responsável pela IOT</label>
                <select 
                  value={modalIOT.medicoResponsavel || ""} 
                  onChange={(e) => setModalIOT({ ...modalIOT, medicoResponsavel: e.target.value })} 
                  className="w-full p-3 bg-white border border-slate-200 rounded-xl focus:ring-2 focus:ring-cyan-300 outline-none text-slate-800 font-bold text-sm"
                >
                  <option value="">Selecione o médico...</option>
                  {listaMedicos.map((med) => (
                    <option key={med.id} value={med.nome}>{med.nome}</option>
                  ))}
                </select>
              </div>

              {/* AUDITOR DO CHECKLIST */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Auditor do Checklist</label>
                <input type="text" value={modalIOT.auditor || ""} onChange={(e) => setModalIOT({ ...modalIOT, auditor: e.target.value })} placeholder="Nome do auditor" className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 text-sm" />
              </div>

              {/* INFORMAÇÕES ADICIONAIS */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Informações Adicionais</label>
                <textarea value={modalIOT.informacoesAdicionais || ""} onChange={(e) => setModalIOT({ ...modalIOT, informacoesAdicionais: e.target.value })} placeholder="Observações relevantes..." className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 text-sm resize-none h-16" />
              </div>
            </div>

            {/* RODAPÉ FIXO COM BOTÕES */}
            <div className="p-4 bg-white border-t border-slate-200 flex gap-3 shrink-0">
              <button type="button" onClick={() => setModalIOT(null)} className="px-4 py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">
                Cancelar
              </button>
              <button 
                type="button"
                disabled={!modalIOT.horario || !modalIOT.tentativa || !modalIOT.condicao || !modalIOT.localInserção} 
                onClick={salvarIOT} 
                className="flex-1 py-3 bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
              >
                Salvar
              </button>
            </div>

          </div>
        </div>
        </ModalPortal>
      )}

      {/* ========================================================================= */}
      {/* MODAL: TESTE DE RESPIRAÇÃO ESPONTÂNEA (TRE)                               */}
      {/* ========================================================================= */}
      {modalTRE?.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-2 sm:p-4 text-left">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[95vh] animate-fade-in border-4 border-cyan-500/20">
            
            {/* CABEÇALHO FIXO */}
            <div className="bg-cyan-700 p-4 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Timer size={20} /></div>
                <h2 className="text-lg font-black tracking-wide">
                  {(!modalTRE.step || modalTRE.step === 1) ? "Critérios para TRE" : "Parâmetros do TRE"}
                </h2>
              </div>
              <button onClick={() => setModalTRE({ ...modalTRE, isOpen: false, step: 1, checklist: {} })} className="p-1 hover:bg-white/20 rounded-xl transition-colors">
                <X size={24} />
              </button>
            </div>
            
            {/* CORPO ROLÁVEL */}
            <div className="p-5 bg-slate-50 space-y-6 overflow-y-auto">
              
              {(!modalTRE.step || modalTRE.step === 1) ? (
                // =====================================================================
                // FASE 1: CHECKLIST
                // =====================================================================
                <div className="space-y-3">
                  <div className="bg-amber-50 border border-amber-200 p-3 rounded-xl text-amber-800 text-xs font-bold text-center mb-4">
                    Responda aos critérios de segurança antes de iniciar o TRE.
                  </div>

                  {/* HORÁRIO */}
                  <div className="bg-white p-3 border border-slate-200 rounded-xl shadow-sm">
                    <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Horário do TRE</label>
                    <div className="flex items-center justify-center gap-2">
                      <select
                        className="w-20 p-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 font-black text-center text-xl cursor-pointer appearance-none"
                        value={modalTRE.horario ? modalTRE.horario.split(':')[0] : "08"}
                        onChange={(e) => setModalTRE(prev => ({ ...prev, horario: `${e.target.value}:${prev.horario ? prev.horario.split(':')[1] : '00'}` }))}
                      >
                        {Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0')).map(h => <option key={h} value={h}>{h}h</option>)}
                      </select>
                      <span className="text-2xl font-black text-slate-300 pb-1">:</span>
                      <select
                        className="w-20 p-2 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 font-black text-center text-xl cursor-pointer appearance-none"
                        value={modalTRE.horario ? modalTRE.horario.split(':')[1] : "00"}
                        onChange={(e) => setModalTRE(prev => ({ ...prev, horario: `${prev.horario ? prev.horario.split(':')[0] : '08'}:${e.target.value}` }))}
                      >
                        {['00', '15', '30', '45'].map(m => <option key={m} value={m}>{m}</option>)}
                      </select>
                    </div>
                  </div>

                  {TRE_CHECKLIST.map((item, idx) => (
                    <div key={item.id} className="bg-white p-3 border border-slate-200 rounded-xl shadow-sm flex flex-col gap-2">
                      <span className="text-[11px] font-bold text-slate-700 leading-tight">
                        {idx + 1}. {item.label}
                      </span>
                      <div className="flex gap-2">
                        <button 
                          type="button"
                          onClick={() => setModalTRE(prev => ({ ...prev, checklist: { ...prev.checklist, [item.id]: 'Sim' } }))}
                          className={`flex-1 py-1.5 rounded-lg border text-xs font-bold transition-all ${modalTRE.checklist?.[item.id] === 'Sim' ? 'bg-green-500 text-white border-green-600 shadow-inner' : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'}`}
                        >
                          Sim
                        </button>
                        <button 
                          type="button"
                          onClick={() => setModalTRE(prev => ({ ...prev, checklist: { ...prev.checklist, [item.id]: 'Não' } }))}
                          className={`flex-1 py-1.5 rounded-lg border text-xs font-bold transition-all ${modalTRE.checklist?.[item.id] === 'Não' ? 'bg-red-500 text-white border-red-600 shadow-inner' : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'}`}
                        >
                          Não
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                // =====================================================================
                // FASE 2: MODAL ORIGINAL (PARÂMETROS E DESFECHO)
                // =====================================================================
                <div className="space-y-6">
                  {/* CUFF LEAK TEST */}
                  <div className="p-3 bg-white border border-slate-200 rounded-xl shadow-sm">
                    <div className="flex items-center justify-between mb-2">
                      <label className="text-[10px] font-bold text-slate-500 uppercase">Avaliação Pré-Extubação: Cuff Leak</label>
                      <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                        <input type="checkbox" checked={modalTRE.cuffLeakFeito} onChange={(e) => {
                          setModalTRE({ ...modalTRE, cuffLeakFeito: e.target.checked, cuffLeakResultado: e.target.checked ? modalTRE.cuffLeakResultado : "" })
                        }} className="w-4 h-4 text-cyan-600 rounded border-slate-300 focus:ring-cyan-500" />
                        Feito
                      </label>
                    </div>
                    {modalTRE.cuffLeakFeito && (
                      <div className="grid grid-cols-2 gap-2 mt-2 animate-fadeIn">
                        {['Positivo', 'Negativo'].map(res => (
                          <button key={res} type="button" onClick={() => setModalTRE({ ...modalTRE, cuffLeakResultado: res })} className={`p-2 rounded-xl border-2 font-bold text-xs uppercase tracking-wide transition-all ${modalTRE.cuffLeakResultado === res ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-sm' : 'border-slate-200 bg-slate-50 text-slate-500 hover:border-cyan-200'}`}>{res}</button>
                        ))}
                      </div>
                    )}
                  </div>
                  {/* MODO TRE */}
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Modo do TRE</label>
                    <div className="grid grid-cols-3 gap-2">
                      {['Tubo T', 'PSV', 'CPAP'].map(m => (
                        <button key={m} type="button" onClick={() => setModalTRE({ ...modalTRE, modo: m })} className={`p-2.5 rounded-xl border-2 font-bold text-xs uppercase tracking-wide transition-all ${modalTRE.modo === m ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-sm scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200'}`}>{m}</button>
                      ))}
                    </div>
                  </div>
                  {/* PARÂMETROS */}
                  {modalTRE.modo && (
                    <div className="p-4 bg-white border border-slate-200 rounded-xl shadow-sm animate-fadeIn">
                      <label className="text-[10px] font-bold text-cyan-700 uppercase mb-3 block text-center border-b border-slate-100 pb-2">Parâmetros ({modalTRE.modo})</label>
                      {modalTRE.modo === 'Tubo T' && (
                        <div className="grid grid-cols-1 gap-3">
                          <div>
                            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1 text-center">O₂ (L/min)</label>
                            <input type="text" className="w-full p-2 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300 text-slate-700" value={modalTRE.o2} onChange={e => setModalTRE({...modalTRE, o2: e.target.value})} />
                          </div>
                        </div>
                      )}
                      {modalTRE.modo === 'PSV' && (
                        <div className="grid grid-cols-3 gap-3">
                          <div>
                            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1 text-center">PS</label>
                            <input type="number" className="w-full p-2 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300 text-slate-700" value={modalTRE.ps} onChange={e => setModalTRE({...modalTRE, ps: e.target.value})} />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1 text-center">PEEP</label>
                            <input type="number" className="w-full p-2 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300 text-slate-700" value={modalTRE.peep} onChange={e => setModalTRE({...modalTRE, peep: e.target.value})} />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1 text-center">FiO₂ (%)</label>
                            <input type="number" className="w-full p-2 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300 text-slate-700" value={modalTRE.fio2} onChange={e => setModalTRE({...modalTRE, fio2: e.target.value})} />
                          </div>
                        </div>
                      )}
                      {modalTRE.modo === 'CPAP' && (
                        <div className="grid grid-cols-2 gap-3">
                          <div>
                            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1 text-center">PEEP</label>
                            <input type="number" className="w-full p-2 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300 text-slate-700" value={modalTRE.peep} onChange={e => setModalTRE({...modalTRE, peep: e.target.value})} />
                          </div>
                          <div>
                            <label className="text-[10px] font-bold text-slate-500 uppercase block mb-1 text-center">FiO₂ (%)</label>
                            <input type="number" className="w-full p-2 border border-slate-200 rounded-lg text-center font-bold outline-none focus:ring-2 focus:ring-cyan-300 text-slate-700" value={modalTRE.fio2} onChange={e => setModalTRE({...modalTRE, fio2: e.target.value})} />
                          </div>
                        </div>
                      )}
                    </div>
                  )}
                  {/* DURAÇÃO E IRRS */}
                  <div className="grid grid-cols-2 gap-4">
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Duração (minutos)</label>
                      <input type="number" className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 text-center font-bold text-lg" value={modalTRE.duracao} onChange={e => setModalTRE({...modalTRE, duracao: e.target.value})} />
                    </div>
                    <div>
                      <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center" title="Índice de Respiração Rápida e Superficial">IRRS (Tobin)</label>
                      <input type="number" step="0.1" className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-cyan-300 text-center font-bold text-lg" value={modalTRE.irrs} onChange={e => setModalTRE({...modalTRE, irrs: e.target.value})} />
                    </div>
                  </div>
                  {/* DESFECHO */}
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Desfecho</label>
                    <div className="grid grid-cols-2 gap-2">
                      <button type="button" onClick={() => setModalTRE({ ...modalTRE, desfecho: "Sucesso" })} className={`p-3 rounded-xl border-2 font-black text-sm uppercase tracking-wide transition-all ${modalTRE.desfecho === "Sucesso" ? 'border-green-500 bg-green-50 text-green-700 shadow-sm scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-green-200'}`}>Sucesso</button>
                      <button type="button" onClick={() => setModalTRE({ ...modalTRE, desfecho: "Falha" })} className={`p-3 rounded-xl border-2 font-black text-sm uppercase tracking-wide transition-all ${modalTRE.desfecho === "Falha" ? 'border-red-500 bg-red-50 text-red-700 shadow-sm scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-red-200'}`}>Falha</button>
                    </div>
                  </div>
                </div>
              )}
            </div>
            
            {/* RODAPÉ FIXO */}
            <div className="p-4 bg-white border-t border-slate-200 flex gap-3 shrink-0">
              {(!modalTRE.step || modalTRE.step === 1) ? (
                <>
                  <button type="button" onClick={() => setModalTRE({ ...modalTRE, isOpen: false, step: 1, checklist: {} })} className="px-4 py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">
                    Cancelar
                  </button>
                  <button 
                    type="button"
                    onClick={() => {
                      const checklist = modalTRE.checklist || {};
                      const unansweredCount = TRE_CHECKLIST.length - Object.keys(checklist).length;
                      if (unansweredCount > 0) {
                        alert("Por favor, responda todos os itens do checklist antes de prosseguir.");
                        return;
                      }
                      const naoCumpridos = TRE_CHECKLIST
                        .filter(item => checklist[item.id] === 'Não')
                        .map(item => item.id);

                      if (naoCumpridos.length > 0) {
                        // Não cumpre critérios → abre diálogo Suspender / Seguir
                        setAlertaTRE({ isOpen: true, naoCumpridos });
                      } else {
                        setModalTRE({ ...modalTRE, step: 2 });
                      }
                    }}
                    className="flex-1 py-3 bg-cyan-600 hover:bg-cyan-700 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
                  >
                    Seguir
                  </button>
                </>
              ) : (
                <>
                  <button type="button" onClick={() => setModalTRE({ ...modalTRE, step: 1 })} className="px-4 py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">
                    Voltar
                  </button>
                  <button 
                    type="button"
                    disabled={!modalTRE.modo || !modalTRE.duracao || !modalTRE.desfecho || (modalTRE.cuffLeakFeito && !modalTRE.cuffLeakResultado)} 
                    onClick={salvarTRE} 
                    className="flex-1 py-3 bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
                  >
                    Salvar TRE
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* ========================================================================= */}
      {/* DIÁLOGO: TRE COM CRITÉRIOS NÃO CUMPRIDOS                                  */}
      {/* ========================================================================= */}
      {alertaTRE.isOpen && (
        <ModalPortal>
          <div className="fixed inset-0 z-[110] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 text-left">
            <div className="bg-white w-full max-w-sm rounded-2xl shadow-2xl overflow-hidden animate-fadeIn border-2 border-amber-400/40">
              <div className="bg-amber-500 p-4 text-white flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><AlertTriangle size={20} /></div>
                <h3 className="text-base font-black tracking-wide">Critérios não cumpridos</h3>
              </div>

              <div className="p-5 space-y-3">
                <p className="text-sm text-slate-600 font-semibold leading-snug">
                  {alertaTRE.naoCumpridos.length === 1
                    ? "1 item do checklist não foi cumprido."
                    : `${alertaTRE.naoCumpridos.length} itens do checklist não foram cumpridos.`}{" "}
                  Recomenda-se suspender a extubação e reavaliar em 24h.
                </p>

                <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 max-h-40 overflow-y-auto">
                  <ul className="space-y-1">
                    {alertaTRE.naoCumpridos.map(id => {
                      const item = TRE_CHECKLIST.find(c => c.id === id);
                      if (!item) return null;
                      return (
                        <li key={id} className="text-[11px] font-bold text-amber-800 flex gap-1.5">
                          <span className="text-amber-500 shrink-0">•</span>
                          <span>{item.label}</span>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              </div>

              <div className="p-4 bg-slate-50 border-t border-slate-200 flex gap-2">
                <button
                  type="button"
                  onClick={suspenderTRE}
                  className="flex-1 py-3 bg-red-600 hover:bg-red-700 text-white font-black rounded-xl shadow-sm transition-all uppercase tracking-wider text-xs"
                >
                  Suspender
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setAlertaTRE({ isOpen: false, naoCumpridos: [] });
                    setModalTRE(prev => ({ ...prev, step: 2 }));
                  }}
                  className="flex-1 py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-black rounded-xl transition-all uppercase tracking-wider text-xs"
                >
                  Seguir
                </button>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      {/* ========================================================================= */}
      {/* MODAL: MOBILIZAÇÃO PRECOCE                                                */}
      {/* ========================================================================= */}
      {modalMobilizacao?.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-2 sm:p-4 text-left">
          <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[95vh] animate-fade-in border-4 border-cyan-500/20">
            
            <div className="bg-cyan-700 p-4 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Activity size={20} /></div>
                <h2 className="text-lg font-black tracking-wide">Mobilização Precoce</h2>
              </div>
              <button onClick={() => setModalMobilizacao({ ...modalMobilizacao, isOpen: false })} className="p-1 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>

            <div className="p-5 bg-slate-50 space-y-6 overflow-y-auto">

              {/* HORÁRIO E TIPO DE EXERCÍCIO */}
              <div className="grid sm:grid-cols-2 gap-4">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Horário</label>
                  <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-xl shadow-inner">
                    <select className="w-16 p-1 bg-transparent text-slate-700 outline-none font-black text-center text-xl appearance-none cursor-pointer" value={modalMobilizacao.horario.split(':')[0]} onChange={(e) => setModalMobilizacao({ ...modalMobilizacao, horario: `${e.target.value}:${modalMobilizacao.horario.split(':')[1]}` })}>
                      {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => <option key={h} value={h}>{h}h</option>)}
                    </select>
                    <span className="text-xl font-black text-slate-300">:</span>
                    <select className="w-16 p-1 bg-transparent text-slate-700 outline-none font-black text-center text-xl appearance-none cursor-pointer" value={modalMobilizacao.horario.split(':')[1]} onChange={(e) => setModalMobilizacao({ ...modalMobilizacao, horario: `${modalMobilizacao.horario.split(':')[0]}:${e.target.value}` })}>
                      {['00','15','30','45'].map(m => <option key={m} value={m}>{m}</option>)}
                    </select>
                  </div>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Tipo Principal</label>
                  <div className="grid grid-cols-3 gap-1">
                    {['Ativos', 'Ativo-Assist.', 'Passivos'].map(tipo => (
                      <button key={tipo} type="button" onClick={() => setModalMobilizacao({ ...modalMobilizacao, tipoExercicio: tipo })} className={`p-2 rounded-lg border font-bold text-[10px] uppercase tracking-wide transition-all ${modalMobilizacao.tipoExercicio === tipo ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-sm' : 'border-slate-200 bg-white text-slate-500 hover:border-cyan-200'}`}>{tipo}</button>
                    ))}
                  </div>
                </div>
              </div>

              {/* ALONGAMENTOS */}
              <div className="p-3 bg-white border border-slate-200 rounded-xl shadow-sm">
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={modalMobilizacao.alongamentoFeito} onChange={(e) => setModalMobilizacao({ ...modalMobilizacao, alongamentoFeito: e.target.checked })} className="w-4 h-4 text-cyan-600 rounded border-slate-300 focus:ring-cyan-500" />
                  Alongamentos
                </label>
                {modalMobilizacao.alongamentoFeito && (
                  <div className="flex items-center gap-2 mt-3 pl-6 animate-fadeIn">
                    <select className="p-1 border border-slate-200 rounded text-xs font-bold bg-slate-50 outline-none" value={modalMobilizacao.alongamentoSeries} onChange={e => setModalMobilizacao({...modalMobilizacao, alongamentoSeries: e.target.value})}>
                      {[1,2,3,4,5].map(v => <option key={v} value={v}>{v}</option>)}
                    </select>
                    <span className="text-[10px] text-slate-500 uppercase font-bold">séries de</span>
                    <select className="p-1 border border-slate-200 rounded text-xs font-bold bg-slate-50 outline-none" value={modalMobilizacao.alongamentoReps} onChange={e => setModalMobilizacao({...modalMobilizacao, alongamentoReps: e.target.value})}>
                      {[5,10,15,20,30].map(v => <option key={v} value={v}>{v}</option>)}
                    </select>
                    <span className="text-[10px] text-slate-500 uppercase font-bold">repetições.</span>
                  </div>
                )}
              </div>

              {/* MMSS e MMII (Parametrizados) */}
              <div className="grid md:grid-cols-2 gap-4">
                {/* MMSS */}
                <div>
                  <h4 className="text-[10px] font-bold text-slate-500 uppercase mb-2 border-b border-slate-200 pb-1">MMSS</h4>
                  <div className="space-y-2">
                    {LISTAS_MOBILIZACAO.mmss.map(item => (
                      <div key={item} className="p-2 bg-white border border-slate-200 rounded-lg">
                        <label className="flex items-start gap-2 text-[11px] font-bold text-slate-700 cursor-pointer">
                          <input type="checkbox" checked={modalMobilizacao.selecionados.includes(item)} onChange={() => toggleExercicio(item, true)} className="w-3.5 h-3.5 mt-0.5 text-cyan-600 rounded border-slate-300 focus:ring-cyan-500" />
                          <span className="leading-tight">{item}</span>
                        </label>
                        {modalMobilizacao.selecionados.includes(item) && modalMobilizacao.parametros[item] && (
                          <div className="grid grid-cols-3 gap-1 mt-2 pl-5 animate-fadeIn">
                            <div>
                              <span className="text-[8px] uppercase text-slate-400 block font-bold">Séries</span>
                              <select className="w-full p-1 border rounded text-[10px] bg-slate-50 outline-none" value={modalMobilizacao.parametros[item].series} onChange={e => updateParamExercicio(item, 'series', e.target.value)}>
                                {[1,2,3,4,5].map(v => <option key={v} value={v}>{v}</option>)}
                              </select>
                            </div>
                            <div>
                              <span className="text-[8px] uppercase text-slate-400 block font-bold">Reps</span>
                              <select className="w-full p-1 border rounded text-[10px] bg-slate-50 outline-none" value={modalMobilizacao.parametros[item].reps} onChange={e => updateParamExercicio(item, 'reps', e.target.value)}>
                                {[5,8,10,12,15,20].map(v => <option key={v} value={v}>{v}</option>)}
                              </select>
                            </div>
                            <div>
                              <span className="text-[8px] uppercase text-slate-400 block font-bold">Carga</span>
                              <select className="w-full p-1 border rounded text-[10px] bg-slate-50 outline-none" value={modalMobilizacao.parametros[item].carga} onChange={e => updateParamExercicio(item, 'carga', e.target.value)}>
                                {['Livre', '0.5kg', '1kg', '2kg', 'Elástico'].map(v => <option key={v} value={v}>{v}</option>)}
                              </select>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>

                {/* MMII */}
                <div>
                  <h4 className="text-[10px] font-bold text-slate-500 uppercase mb-2 border-b border-slate-200 pb-1">MMII</h4>
                  <div className="space-y-2">
                    {LISTAS_MOBILIZACAO.mmiiParam.map(item => (
                      <div key={item} className="p-2 bg-white border border-slate-200 rounded-lg">
                        <label className="flex items-start gap-2 text-[11px] font-bold text-slate-700 cursor-pointer">
                          <input type="checkbox" checked={modalMobilizacao.selecionados.includes(item)} onChange={() => toggleExercicio(item, true)} className="w-3.5 h-3.5 mt-0.5 text-cyan-600 rounded border-slate-300 focus:ring-cyan-500" />
                          <span className="leading-tight">{item}</span>
                        </label>
                        {modalMobilizacao.selecionados.includes(item) && modalMobilizacao.parametros[item] && (
                          <div className="grid grid-cols-3 gap-1 mt-2 pl-5 animate-fadeIn">
                            <div>
                              <span className="text-[8px] uppercase text-slate-400 block font-bold">Séries</span>
                              <select className="w-full p-1 border rounded text-[10px] bg-slate-50 outline-none" value={modalMobilizacao.parametros[item].series} onChange={e => updateParamExercicio(item, 'series', e.target.value)}>
                                {[1,2,3,4,5].map(v => <option key={v} value={v}>{v}</option>)}
                              </select>
                            </div>
                            <div>
                              <span className="text-[8px] uppercase text-slate-400 block font-bold">Reps</span>
                              <select className="w-full p-1 border rounded text-[10px] bg-slate-50 outline-none" value={modalMobilizacao.parametros[item].reps} onChange={e => updateParamExercicio(item, 'reps', e.target.value)}>
                                {[5,8,10,12,15,20].map(v => <option key={v} value={v}>{v}</option>)}
                              </select>
                            </div>
                            <div>
                              <span className="text-[8px] uppercase text-slate-400 block font-bold">Carga</span>
                              <select className="w-full p-1 border rounded text-[10px] bg-slate-50 outline-none" value={modalMobilizacao.parametros[item].carga} onChange={e => updateParamExercicio(item, 'carga', e.target.value)}>
                                {['Livre', '0.5kg', '1kg', '2kg', 'Elástico'].map(v => <option key={v} value={v}>{v}</option>)}
                              </select>
                            </div>
                          </div>
                        )}
                      </div>
                    ))}
                    {/* MMII Simples */}
                    {LISTAS_MOBILIZACAO.mmiiSimples.map(item => (
                      <label key={item} className="flex items-center gap-2 p-2 bg-white border border-slate-200 rounded-lg text-[11px] font-bold text-slate-700 cursor-pointer">
                        <input type="checkbox" checked={modalMobilizacao.selecionados.includes(item)} onChange={() => toggleExercicio(item, false)} className="w-3.5 h-3.5 text-cyan-600 rounded border-slate-300 focus:ring-cyan-500" />
                        {item}
                      </label>
                    ))}
                  </div>
                </div>
              </div>

              {/* TRONCO E CONDICIONAMENTO */}
              <div className="grid md:grid-cols-2 gap-4">
                <div>
                  <h4 className="text-[10px] font-bold text-slate-500 uppercase mb-2 border-b border-slate-200 pb-1">Tronco</h4>
                  <div className="space-y-2">
                    {LISTAS_MOBILIZACAO.tronco.map(item => (
                      <label key={item} className="flex items-start gap-2 p-2 bg-white border border-slate-200 rounded-lg text-[11px] font-bold text-slate-700 cursor-pointer">
                        <input type="checkbox" checked={modalMobilizacao.selecionados.includes(item)} onChange={() => toggleExercicio(item, false)} className="w-3.5 h-3.5 mt-0.5 text-cyan-600 rounded border-slate-300 focus:ring-cyan-500" />
                        <span className="leading-tight">{item}</span>
                      </label>
                    ))}
                    <input type="text" placeholder="Outros..." value={modalMobilizacao.outrosTronco} onChange={e => setModalMobilizacao({...modalMobilizacao, outrosTronco: e.target.value})} className="w-full p-2 border border-slate-200 rounded-lg text-[11px] outline-none focus:ring-2 focus:ring-cyan-300 text-slate-700" />
                  </div>
                </div>
                
                <div>
                  <h4 className="text-[10px] font-bold text-slate-500 uppercase mb-2 border-b border-slate-200 pb-1">Condicionamento Funcional</h4>
                  <div className="space-y-2">
                    {LISTAS_MOBILIZACAO.condicionamento.map(item => (
                      <label key={item} className="flex items-start gap-2 p-2 bg-white border border-slate-200 rounded-lg text-[11px] font-bold text-slate-700 cursor-pointer">
                        <input type="checkbox" checked={modalMobilizacao.selecionados.includes(item)} onChange={() => toggleExercicio(item, false)} className="w-3.5 h-3.5 mt-0.5 text-cyan-600 rounded border-slate-300 focus:ring-cyan-500" />
                        <span className="leading-tight">{item}</span>
                      </label>
                    ))}
                  </div>
                </div>
              </div>

            </div>

            <div className="p-4 bg-white border-t border-slate-200 flex gap-3 shrink-0">
              <button type="button" onClick={() => setModalMobilizacao({ ...modalMobilizacao, isOpen: false })} className="px-4 py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">Cancelar</button>
              <button type="button" disabled={!modalMobilizacao.tipoExercicio && modalMobilizacao.selecionados.length === 0} onClick={salvarMobilizacao} className="flex-1 py-3 bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center uppercase tracking-wider">
                Salvar Sessão
              </button>
            </div>

          </div>
        </div>
        </ModalPortal>
      )}

      {/* ========================================================================= */}
      {/* MODAL: PROTOCOLO DE EXTUBAÇÃO                                             */}
      {/* ========================================================================= */}
      {modalExtubacao?.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-2 sm:p-4 text-left">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[95vh] animate-fade-in border-4 border-cyan-500/20">
            
            {/* CABEÇALHO FIXO */}
            <div className="bg-cyan-700 p-4 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><ArrowUpCircle size={20} /></div>
                <h2 className="text-lg font-black tracking-wide">Protocolo de Extubação</h2>
              </div>
              <button onClick={() => setModalExtubacao({ ...modalExtubacao, isOpen: false })} className="p-1 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>

            {/* CORPO ROLÁVEL */}
            <div className="p-5 bg-slate-50 space-y-5 overflow-y-auto">

              {/* HORÁRIO */}
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Horário da Avaliação</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  <select className="w-16 p-1 bg-transparent text-slate-700 outline-none font-black text-center text-xl appearance-none cursor-pointer" value={modalExtubacao.horario.split(':')[0]} onChange={(e) => setModalExtubacao({ ...modalExtubacao, horario: `${e.target.value}:${modalExtubacao.horario.split(':')[1]}` })}>
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => <option key={h} value={h}>{h}h</option>)}
                  </select>
                  <span className="text-xl font-black text-slate-300">:</span>
                  <select className="w-16 p-1 bg-transparent text-slate-700 outline-none font-black text-center text-xl appearance-none cursor-pointer" value={modalExtubacao.horario.split(':')[1]} onChange={(e) => setModalExtubacao({ ...modalExtubacao, horario: `${modalExtubacao.horario.split(':')[0]}:${e.target.value}` })}>
                    {['00','15','30','45'].map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>

              {/* CHECKLIST DE SEGURANÇA BÁSICA */}
              <div className="space-y-3 bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                <label className="text-[10px] font-bold text-cyan-700 uppercase tracking-wider block border-b border-slate-100 pb-1.5 mb-2">Checklist Pré-Extubação</label>
                
                {/* Switchers Binários para facilitar seleção rápida beira-leito */}
                {[
                  { id: "nivelConscienciaOk", label: "Drive / Comando: Paciente alerta e cooperativo?" },
                  { id: "tosseEficaz", label: "Mecânica: Apresenta tosse forte/eficaz?" },
                  { id: "secrecaoControlada", label: "Vias Aéreas: Secreção fluida e controlada?" },
                  { id: "treSucesso", label: "Desmame: Sucesso no TRE (Mínimo 30 min)?" },
                  { id: "cuffLeakNegativo", label: "Edema: Cuff Leak Test Negativo (Sem Estridor)?" },
                  { id: "balancoHidricoOk", label: "Cardiovascular: Estável e BH equilibrado/negativo?" },
                  { id: "fio2Adequada", label: "Oxigenação: FiO₂ ≤ 40% tolerada?" },
                  { id: "peepAdequada", label: "Pressão: PEEP entre 5 e 8 cmH₂O?" }
                ].map((item) => (
                  <div key={item.id} className="flex items-center justify-between gap-2 py-1 border-b border-slate-50 last:border-0">
                    <span className="text-[11px] font-bold text-slate-600 leading-tight flex-1">{item.label}</span>
                    <div className="flex bg-slate-100 p-0.5 rounded-lg border border-slate-200 shrink-0">
                      <button type="button" onClick={() => setModalExtubacao({ ...modalExtubacao, [item.id]: true })} className={`px-2.5 py-1 text-[10px] font-black rounded-md transition-all ${modalExtubacao[item.id] === true ? 'bg-green-500 text-white shadow-sm' : 'text-slate-400'}`}>SIM</button>
                      <button type="button" onClick={() => setModalExtubacao({ ...modalExtubacao, [item.id]: false })} className={`px-2.5 py-1 text-[10px] font-black rounded-md transition-all ${modalExtubacao[item.id] === false ? 'bg-slate-300 text-slate-600 shadow-sm' : 'text-slate-400'}`}>NÃO</button>
                    </div>
                  </div>
                ))}
              </div>

              {/* DECISÃO DO PROCEDIMENTO */}
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-2 block text-center">Conduta e Desfecho</label>
                <div className="grid grid-cols-1 gap-2">
                  {[
                    { key: "Sucesso", label: "Extubado com Sucesso", color: "border-green-500 bg-green-50 text-green-700 font-bold" },
                    { key: "Falha", label: "Falha Imediata / Reintubado", color: "border-red-500 bg-red-50 text-red-700 font-bold" },
                    { key: "Adiado", label: "Adiado (Critérios Incompletos)", color: "border-amber-500 bg-amber-50 text-amber-700 font-bold" }
                  ].map(op => (
                    <button key={op.key} type="button" onClick={() => setModalExtubacao({ ...modalExtubacao, procedimentoRealizado: op.key, dispositivoPosExtubacao: op.key === "Adiado" ? "" : modalExtubacao.dispositivoPosExtubacao })} className={`p-2.5 rounded-xl border-2 font-black text-xs uppercase tracking-wide transition-all text-center ${modalExtubacao.procedimentoRealizado === op.key ? op.color + ' shadow-sm scale-[1.01]' : 'border-slate-200 bg-white text-slate-500 hover:border-slate-300'}`}>{op.label}</button>
                  ))}
                </div>
              </div>

              {/* DISPOSITIVO INSTALADO PÓS-EXTUBAÇÃO (Somente se for extubado de fato) */}
              {modalExtubacao.procedimentoRealizado && modalExtubacao.procedimentoRealizado !== "Adiado" && (
                <div className="p-4 bg-white border border-slate-200 rounded-xl shadow-sm animate-fadeIn">
                  <label className="text-[10px] font-bold text-cyan-700 uppercase mb-3 block text-center border-b border-slate-100 pb-2">Oxigenoterapia Pós-Extubação</label>
                  <div className="grid grid-cols-2 gap-2">
                    {['Ar Ambiente', 'Cateter Nasal de O2', 'Máscara de Venturi', 'VNI Profilática', 'VNI Terapêutica', 'Máscara não reinalante'].map(disp => (
                      <button key={disp} type="button" onClick={() => setModalExtubacao({ ...modalExtubacao, dispositivoPosExtubacao: disp })} className={`p-2 rounded-xl border-2 font-bold text-[10px] uppercase tracking-wide transition-all ${modalExtubacao.dispositivoPosExtubacao === disp ? 'border-cyan-500 bg-cyan-50 text-cyan-700 shadow-sm' : 'border-slate-200 bg-slate-50 text-slate-500 hover:border-cyan-200'}`}>{disp}</button>
                    ))}
                  </div>
                </div>
              )}

            </div>

            {/* RODAPÉ FIXO */}
            <div className="p-4 bg-white border-t border-slate-200 flex gap-3 shrink-0">
              <button type="button" onClick={() => setModalExtubacao({ ...modalExtubacao, isOpen: false })} className="px-4 py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">
                Cancelar
              </button>
              <button 
                type="button"
                disabled={!modalExtubacao.procedimentoRealizado || (modalExtubacao.procedimentoRealizado !== "Adiado" && !modalExtubacao.dispositivoPosExtubacao)} 
                onClick={salvarExtubacao} 
                className="flex-1 py-3 bg-cyan-600 hover:bg-cyan-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center uppercase tracking-wider text-xs"
              >
                {modalExtubacao.procedimentoRealizado === "Adiado" ? "Registrar Adiamento" : "Salvar Protocolo"}
              </button>
            </div>

          </div>
        </div>
        </ModalPortal>
      )}

      {/* MODAL: REGISTROS DO DIA (FISIOTERAPIA) */}
      {showRegistrosFisio && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-2 sm:p-4 text-left">
          <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[95vh] animate-fade-in border-4 border-cyan-500/20">

            <div className="bg-cyan-700 p-4 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><ClipboardList size={20} /></div>
                <h2 className="text-lg font-black tracking-wide">Registros do Dia</h2>
              </div>
              <button onClick={() => setShowRegistrosFisio(false)} className="p-1 hover:bg-white/20 rounded-xl transition-colors">
                <X size={24} />
              </button>
            </div>

            <div className="p-5 bg-slate-50 overflow-y-auto space-y-3">
              {(() => {
                const getLogicalDayKey = (dataStr, horario) => {
                  let d;
                  if (dataStr && dataStr.includes('T')) {
                    d = new Date(dataStr);
                  } else if (dataStr && /^\d{4}-\d{2}-\d{2}$/.test(dataStr)) {
                    const h = (horario || '00:00').split(':');
                    d = new Date(`${dataStr}T${h[0] || '00'}:${h[1] || '00'}:00`);
                  } else if (dataStr && /^\d{2}[\/-]\d{2}[\/-]\d{4}$/.test(dataStr)) {
                    const sep = dataStr.includes('/') ? '/' : '-';
                    const [dia, mes, ano] = dataStr.split(sep);
                    const h = (horario || '00:00').split(':');
                    d = new Date(`${ano}-${mes}-${dia}T${h[0] || '00'}:${h[1] || '00'}:00`);
                  } else {
                    return null;
                  }
                  if (isNaN(d.getTime())) return null;
                  if (d.getHours() < 7) d.setDate(d.getDate() - 1);
                  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
                };

                const hojeKey = getLogicalDayKey(new Date().toISOString());
                const fisio = currentPatient.physio || {};

                const FONTES = [
                  'procedimentosDiarios',
                  'historicoIOT',
                  'historicoTrocaVA',
                  'historicoTitulacaoPeep',
                ];

                const registros = FONTES.flatMap(fonte =>
                  (Array.isArray(fisio[fonte]) ? fisio[fonte] : []).map((r, i) => ({
                    ...r,
                    data: r?.data || r?.dataISO || '',
                    _source: fonte,
                    _index: i
                  }))
                )
                  .filter(r => r && r.data && getLogicalDayKey(r.data, r.horario) === hojeKey)
                  .sort((a, b) => (a.horario || "").localeCompare(b.horario || ""));

                if (registros.length === 0) {
                  return (
                    <div className="text-center py-10 text-slate-400">
                      <ClipboardList size={40} className="mx-auto mb-3 opacity-40" />
                      <p className="font-bold">Nenhum registro fisioterapêutico hoje.</p>
                    </div>
                  );
                }

                const montarTexto = (r) => {
                  let texto = r.textoFormatado || "";
                  if (!texto && r.tipo === "Troca de TOT/TQT") {
                    const inter = (r.intercorrencias || []).length
                      ? ` Intercorrências: ${r.intercorrencias.join(', ')}.`
                      : "";
                    texto = `Troca de ${r.tipo} (cânula nº ${r.numeroCannula || '-'}). Motivo: ${r.motivo || 'N/I'}.${inter}${r.observacao ? ` Observação: ${r.observacao}` : ''}`;
                  }
                  return texto;
                };

                // Dispatcher: cada origem desfaz o array pelo caminho correto
                const executarExclusao = (r) => {
                  if (r._source === 'historicoTrocaVA') return excluirTrocaVA(r.id);
                  if (r._source === 'historicoTitulacaoPeep') return excluirTitulacaoPeep(r.id);
                  if (r._source === 'historicoIOT') return excluirIOT(r.id);
                  return excluirProcedimentoDiario(r.id, r._index);
                };

                return registros.map((r) => {
                  const texto = montarTexto(r);
                  const rotulo = r.tipo === "TitulacaoPEEP" ? "Titulação de PEEP" : r.tipo;
                  return (
                    <div key={r.id || `${r._source}-${r._index}`} className="bg-white border border-slate-200 rounded-xl p-3 shadow-sm">
                      <div className="flex justify-between items-center mb-1 gap-2">
                        <span className="font-black text-cyan-700 text-sm uppercase">{rotulo}</span>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="text-xs font-bold text-slate-400">{r.horario}</span>
                          <button
                            onClick={() => executarExclusao(r)}
                            className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                            title="Excluir registro"
                          >
                            <Trash2 size={15} />
                          </button>
                        </div>
                      </div>
                      <p className="text-sm text-slate-600 whitespace-pre-wrap">{texto || "—"}</p>
                    </div>
                  );
                });
              })()}
            </div>

            <div className="p-4 bg-white border-t border-slate-200 shrink-0">
              <button type="button" onClick={() => setShowRegistrosFisio(false)} className="w-full py-3 bg-cyan-600 hover:bg-cyan-700 text-white font-black rounded-xl shadow-lg transition-all uppercase tracking-wider">
                Fechar
              </button>
            </div>

          </div>
        </div>
        </ModalPortal>
      )}

    </fieldset>
  );
};

export default PhysioDashboard;