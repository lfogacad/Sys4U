import React, { useState, useMemo, useEffect, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { createPortal } from 'react-dom';
import { doc, setDoc, getDocs, getDoc, collection, addDoc, arrayUnion, writeBatch, increment,
         onSnapshot, query, where, updateDoc, orderBy, limit, serverTimestamp, FieldPath } from 'firebase/firestore';
import { db } from '../config/firebase';
import {
  Stethoscope, HeartPulse, Brain, Wind, Utensils, Apple, BedDouble,
  Droplets, Syringe, Pill, Thermometer, Scale, Gauge, Move,
  Activity, ClipboardCheck, FileText, FileCheck, Target, ShieldAlert,
  Printer, Bot, BrainCircuit, Sparkles, Mic, Table, UploadCloud, ListChecks,
  FolderInput, List, Copy, User, Search, ArrowLeft, X, PlusCircle,
  Edit3, Trash2, Check, CheckCircle, AlertCircle, AlertTriangle, Wrench,
  Loader2, ChevronRight, ChevronDown, Clock, RotateCcw, Filter, CheckCircle2,
  CalendarX, UserPlus, LogOut, ArrowRightLeft, Ambulance, Save, Refrigerator
} from "lucide-react";

import {
  getManausDateStr, formatDateDDMM, getLast10Days, calculateTotals, mergePatientData,
  safeNumber, defaultPatient, ensureBHStructure, calculateAge, calcularMetasNutricionais, calcularNutricaoDerivada,
  getDaysD0, getDaysD1, getTempoVMText, getTempoVMNumber,calculateEvacDays,
  calculateGlasgowTotal, renderValue, calculateDiurese12hMlKgH, calculateNoraDose, calcularAdministracaoEnteral,
  calculateCreatinineClearance, syncLabsFromHistory, extractTextFromPdf, getHoraRealKey,
  analyzeTextWithGemini, normalizeName, calculateSAPS3Score, getMissingSAPS3, formatExamName
} from '../utils/core';
import {
  LABEL_CATEGORIA, ROTULO_ORIGEM, cargoParaCategoria, nomeLegivelMeta, podeConfirmarMeta as podeConfirmarMetaUtil,
  podeManipularMeta as podeManipularMetaUtil
} from '../utils/metasAcoes';
import { inserirCulturasDoDia } from '../utils/culturasAcoes';
import {
  cpfDigitos, acharPacientePorCpf, ouvirAlertasPaciente,
  adicionarAlertaPaciente, resolverAlertaPaciente,
  salvarMedicamentosUsoHabitual, lerMedicamentosUsoHabitual,
  salvarHppComorbidades, lerHppComorbidades, ouvirHppPaciente,
  ouvirMetricasAntropometricas
} from '../utils/prontuarioPermanente';
import {
  EXAM_ROWS,
  BH_HOURS,
  BRADEN_OPTIONS,
  MORSE_OPTIONS
} from '../constants/clinicalLists';

import { ROLE_PERMISSIONS } from '../config/perfis';

// Dashboards e Tabs
import MedicalDashboard from '../features/medical/MedicalDashboard';
import NursingDashboard from '../features/nursing/NursingDashboard';
import PhysioDashboard from '../features/physio/PhysioDashboard';
import NutriDashboard from '../features/nutri/NutriDashboard';
import SpeechDashboard from '../features/speech/SpeechDashboard';
import PsychologyDashboard from '../features/psychology/PsychologyDashboard';
import HemoDashboard from '../features/hemo/HemoDashboard';
import TechDashboard from '../features/tech/TechDashboard';
import OverviewTab from './tabs/OverviewTab';
import { registrarGravadorMetas } from '../utils/metasBridge';
import LogoNatal from './Natal/LogoNatal';

// ==========================================
// IMPORTAÇÃO DOS MODAIS (Pop-ups do Sistema)
// ==========================================
import HistoryModal from './modals/HistoryModal';
import ATBHistoryModal from './modals/ATBHistoryModal';
import NursingAdmissionModal from './modals/NursingAdmissionModal';
import PhysioAdmissionModal from './modals/PhysioAdmissionModal';
import GeneratedPhysioTextModal from './modals/GeneratedPhysioTextModal';
import MedicalAdmissionModal from './modals/MedicalAdmissionModal';
import GeneratedAdmissionTextModal from './modals/GeneratedAdmissionTextModal';
import BulkProcessingModal from './modals/BulkProcessingModal';
import IndividualUploadModal from './modals/IndividualUploadModal';
import SapsDetailsModal from './modals/SapsDetailsModal';
import VmFlowsheetModal from './modals/VmFlowsheetModal';
import PhysioEvoModal from './modals/PhysioEvoModal';
import ChecklistEvoModal from './modals/ChecklistEvoModal';
import NoraModal from './modals/NoraModal';
import NutriAdmissionModal from './modals/NutriAdmissionModal';
import ModalDesignarLeitos from './modals/ModalDesignarLeitos';

// --- PORTAL PARA MODAIS ---
// Extraído para ./ModalPortal.jsx para evitar import cíclico
// (ModuloUTI → MedicalDashboard → ModalCulturaRapida → ModuloUTI).
// Reexportado aqui para manter compatibilidade com os imports existentes.
import ModalPortalComponent from './ModalPortal';
export const ModalPortal = ModalPortalComponent;

// ÍCONE PERSONALIZADO DE ENFERMAGEM
function NurseCap(props) {
  return (
    <svg
      width={props.size || 24}
      height={props.size || 24}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      {...props}
    >
      <path d="M4 12h16v3a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2v-3z" />
      <path d="M7 12V7a2 2 0 0 1 2-2h6a2 2 0 0 1 2 2v5" />
      <path d="M12 7v4" />
      <path d="M10 9h4" />
    </svg>
  );
}

// Origens das metas sugeridas por Nutrição e Fisioterapia (mesma lógica da VisitaMultiTab)
const ORIGENS_NUTRI = [
  'auto_aumentar_calorico',
  'auto_aumentar_proteico'
];
const ORIGENS_FISIO = [
  'auto_corrigir_assincronias',
  'auto_tre'
];
const ORIGENS_ENFERMAGEM = [
  'auto_sacar_cvc',
  'auto_sacar_shiley',
  'auto_sacar_svd',
  'auto_curativo',
  'auto_higiene_oral',
  'auto_higiene_intima'
];

// AUDITORIA DE ESCRITA — registra no console toda gravação em leitos_uti,
// para identificar QUAL caminho apaga dados quando o sumiço voltar.
const auditarEscrita = (origem, docId, payload, extra = {}) => {
  const bh = payload && payload.bh;
  const vitalsHoras = bh && bh.vitals && typeof bh.vitals === 'object'
    ? Object.keys(bh.vitals).length : 0;
  const gainsHoras = bh && bh.gains && typeof bh.gains === 'object'
    ? Object.keys(bh.gains).length : 0;
  const hist = payload && payload.historico_bh;
  console.log(
    `[AUDITORIA-ESCRITA] ${new Date().toISOString()} | origem: ${origem} | doc: ${docId}`,
    `| campos: ${Object.keys(payload || {}).join(",")}`,
    `| bh.vitals horas: ${vitalsHoras}`,
    `| bh.gains horas: ${gainsHoras}`,
    `| historico_bh: ${Array.isArray(hist) ? hist.length + " itens" : "NÃO-ARRAY"}`,
    extra.merge ? "| MERGE=sim" : "| MERGE=NÃO ⚠️",
    extra.nota ? `| ${extra.nota}` : ""
  );
};

// Une o BH local com o do servidor.
// REGRA CRÍTICA: só aceita horas coerentes com o dia assistencial atual.
// Horas < 07 pertencem ao dia D; horas >= 07 pertencem ao dia D-1.
// Como o BH não guarda data por célula, o critério é:
//   - se bh.date === logicalToday → aceitar tudo que é HH:MM válido
//   - se bh.date < logicalToday  → REJEITAR tudo (o BH é de um dia anterior
//     e seria reintroduzido por engano; deve ser arquivado pela virada)
const unirMapasBH = (localBH, serverBH) => {
  const saida = { ...localBH };

  const horaValida = (h) => /^\d{1,2}:\d{2}$/.test(String(h).trim());

  // 🔒 GUARD DE DIA — bidirecional.
  //   • servidor ANTERIOR ao local → servidor é lixo estagnado (não contamina o local)
  //   • servidor POSTERIOR ao local → o LOCAL é lixo estagnado de uma aba aberta
  //     durante a virada; o servidor (resultado da virada diária) prevalece.
  // Sem o segundo caso, uma aba velha ressuscita bh.date e o setDoc sobrescreve.
  const dataLocal = localBH?.date || "";
  const dataServidor = serverBH?.date || "";
  if (dataServidor && dataLocal && dataServidor < dataLocal) {
    console.warn("[SYS4U] unirMapasBH: servidor tem BH de dia anterior — ignorado", {
      dataServidor, dataLocal
    });
    return saida; // local vence integralmente
  }
  if (dataServidor && dataLocal && dataServidor > dataLocal) {
    console.warn("[SYS4U] unirMapasBH: LOCAL tem BH de dia anterior — servidor prevalece", {
      dataServidor, dataLocal
    });
    // O servidor já zerou o dia; qualquer célula local é de um dia que já foi
    // arquivado. Retorna o BH do servidor integralmente para não ressuscitar o dia.
    return { ...serverBH };
  }

  ["gains", "losses", "vitals", "irrigation"].forEach(cat => {
    const localCat = localBH[cat];
    const serverCat = serverBH[cat];

    if (!localCat && serverCat && typeof serverCat === 'object') {
      const limpo = {};
      Object.keys(serverCat).forEach(h => { if (horaValida(h)) limpo[h] = serverCat[h]; });
      saida[cat] = limpo;
      return;
    }
    if (!localCat || !serverCat || typeof serverCat !== 'object') return;

    const catOut = { ...localCat };
    Object.keys(serverCat).forEach(hora => {
      if (!horaValida(hora)) return;
      const localHora = localCat[hora];
      const serverHora = serverCat[hora];
      if (localHora === undefined) { catOut[hora] = serverHora; return; }
      if (localHora && typeof localHora === 'object' && !Array.isArray(localHora)) {
        catOut[hora] = { ...localHora };
      }
    });
    saida[cat] = catOut;
  });
  return saida;
};

// =========================================================================
// CASAMENTO DE NOME PARA O UPLOAD DE EXAMES
// Regras: nome completo idêntico primeiro; só depois tolerância por tokens.
// Ambiguidade NUNCA vira chute — devolve 'ambiguo' e o chamador não grava.
// =========================================================================
const STOPWORDS_NOME = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E']);
const SUFIXOS_NOME = new Set(['FILHO', 'NETO', 'JUNIOR', 'SOBRINHO', 'SEGUNDO']);

// Maiúsculas, sem acento, sem pontuação/dígitos, espaços colapsados
const normNomeCompleto = (s) =>
  String(s || '')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .toUpperCase()
    .replace(/[^A-Z ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

// Tokens relevantes: ignora conectivos (DE/DA/DO...) e letras soltas
const tokensRelevantes = (s) =>
  normNomeCompleto(s).split(' ')
    .filter(t => t.length > 1 && !STOPWORDS_NOME.has(t));

// Resolve o paciente pela nome do laudo.
// status: 'ok' | 'ambiguo' | 'nao_encontrado' | 'vazio'
const encontrarPacientePorNome = (lista, nomeLaudo) => {
  const alvo = normNomeCompleto(nomeLaudo);
  if (alvo.length < 4) return { status: 'vazio' };

  const candidatos = (lista || [])
    .map((p, idx) => ({ p, idx, norm: normNomeCompleto(p?.nome) }))
    .filter(c => c.norm.length > 3);

  // 1) Nome completo idêntico (normalizado)
  const exatos = candidatos.filter(c => c.norm === alvo);
  if (exatos.length === 1) return { status: 'ok', idx: exatos[0].idx, criterio: 'exato' };
  if (exatos.length > 1) return { status: 'ambiguo', criterio: 'exato', candidatos: exatos.map(c => c.p.nome) };

  // 2) Conjunto de tokens igual (ignora conectivos) — exige unicidade
  const tokensLaudo = tokensRelevantes(nomeLaudo);
  if (tokensLaudo.length < 2) return { status: 'nao_encontrado', motivo: 'nome do laudo insuficiente' };

  const mesmoConjunto = candidatos.filter(c => {
    const toks = tokensRelevantes(c.p.nome);
    if (toks.length !== tokensLaudo.length) return false;
    return tokensLaudo.every(t => toks.includes(t));
  });
  if (mesmoConjunto.length === 1) return { status: 'ok', idx: mesmoConjunto[0].idx, criterio: 'tokens' };
  if (mesmoConjunto.length > 1) return { status: 'ambiguo', criterio: 'tokens', candidatos: mesmoConjunto.map(c => c.p.nome) };

  // 3) Tolerância restrita: laudo contido no leito + no máximo 1 token extra,
  //    e esse extra precisa ser sufixo de nome (FILHO, NETO, JUNIOR...).
  const quaseIgual = candidatos.filter(c => {
    const toks = tokensRelevantes(c.p.nome);
    if (toks.length < tokensLaudo.length) return false;
    if (!tokensLaudo.every(t => toks.includes(t))) return false;
    const extras = toks.filter(t => !tokensLaudo.includes(t));
    return extras.length <= 1 && (extras.length === 0 || SUFIXOS_NOME.has(extras[0]));
  });
  if (quaseIgual.length === 1) return { status: 'ok', idx: quaseIgual[0].idx, criterio: 'aproximado' };
  if (quaseIgual.length > 1) return { status: 'ambiguo', criterio: 'aproximado', candidatos: quaseIgual.map(c => c.p.nome) };

  return { status: 'nao_encontrado' };
};

// --- MOTOR DE TEMPO DA UTI ---

// 1. O "Hoje" da UTI vai das 07:00 de um dia até as 06:59 do dia seguinte.
const getLogicalDate = () => {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Porto_Velho',
    hour: '2-digit', hour12: false,
    year: 'numeric', month: '2-digit', day: '2-digit'
  }).formatToParts(new Date());
  const y = partes.find(p => p.type === 'year').value;
  const m = partes.find(p => p.type === 'month').value;
  const d = partes.find(p => p.type === 'day').value;
  const hora = Number(partes.find(p => p.type === 'hour').value) % 24;
  if (hora < 7) {
    const ontem = new Date(`${y}-${m}-${d}T00:00:00`);
    ontem.setDate(ontem.getDate() - 1);
    return `${ontem.getFullYear()}-${String(ontem.getMonth() + 1).padStart(2, '0')}-${String(ontem.getDate()).padStart(2, '0')}`;
  }
  return `${y}-${m}-${d}`;
};

  // 2. Trava de Segurança das 08:00
  // Adicionamos o 'unlockedDates' como parâmetro para verificar se o dia foi liberado na sessão
const checkIsBHBlocked = (bhDateStr, unlockedDates = []) => {
  if (!bhDateStr) return false;
  if (unlockedDates.includes(bhDateStr)) return false; // 🛡️ A MÁGICA: Se estiver destravado, libera a edição
  
  const logicalToday = getLogicalDate();
  if (bhDateStr === logicalToday) return false; 

  const now = new Date();
  const blockTime = new Date(bhDateStr + 'T08:00:00');
  blockTime.setDate(blockTime.getDate() + 1); 

  return now >= blockTime;
};

// ==============================================================
// RELÓGIO DE MANAUS + DIA ASSISTENCIAL
// Fica no MÓDULO, fora do componente: funções declaradas com `const`
// dentro do componente ficam em temporal dead zone e quebram qualquer
// useState que as chame mais acima no arquivo
// (ReferenceError: Cannot access before initialization).
// ==============================================================
const MINUTO_MS = 60 * 1000;
const DIA_MS = 24 * 60 * MINUTO_MS;

const pad2Manaus = (n) => String(n).padStart(2, '0');

// Relógio de Manaus, independente do fuso do aparelho.
const agoraManaus = () => {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Manaus',
    year: 'numeric', month: '2-digit', day: '2-digit',
    hour: '2-digit', minute: '2-digit', second: '2-digit',
    hour12: false,
  }).formatToParts(new Date());
  const p = (t) => Number(partes.find((x) => x.type === t)?.value || 0);
  let hora = p('hour');
  if (hora === 24) hora = 0;
  return {
    ano: p('year'), mes: p('month'), dia: p('day'),
    hora, minuto: p('minute'), segundo: p('second'),
  };
};

const dataManausISO = () => {
  const a = agoraManaus();
  return `${a.ano}-${pad2Manaus(a.mes)}-${pad2Manaus(a.dia)}`;
};

// Nome antigo preservado: devolve a data de HOJE em Manaus (não UTC).
const dataLocalISO = () => dataManausISO();

// Plantão (07:00 → 06:59 do dia seguinte), derivado do HORÁRIO ESCOLHIDO.
const resolverPlantao = (horario) => {
  const a = agoraManaus();
  const [h, m] = String(horario || '0:0')
    .split(':')
    .map((n) => parseInt(n, 10) || 0);

  const agoraTs = Date.UTC(a.ano, a.mes - 1, a.dia, a.hora, a.minuto, a.segundo || 0);
  let momentoTs = Date.UTC(a.ano, a.mes - 1, a.dia, h, m, 0);

  // Horário escolhido ainda no futuro (mais de 2h) → pertence a ONTEM.
  const TOLERANCIA = 120 * MINUTO_MS;
  if (momentoTs - agoraTs > TOLERANCIA) momentoTs -= DIA_MS;

  const momento = new Date(momentoTs);
  const plantao = new Date(momentoTs);
  if (momento.getUTCHours() < 7) plantao.setUTCDate(plantao.getUTCDate() - 1);

  const isoDia = (d) =>
    `${d.getUTCFullYear()}-${pad2Manaus(d.getUTCMonth() + 1)}-${pad2Manaus(d.getUTCDate())}`;

  return {
    dataPlantao: isoDia(plantao),
    dataRegistro: isoDia(momento),
    dataHora: `${isoDia(momento)}T${pad2Manaus(momento.getUTCHours())}:${pad2Manaus(momento.getUTCMinutes())}:00`,
    horario: `${pad2Manaus(h)}:${pad2Manaus(m)}`,
  };
};

// Plantão em curso AGORA (07:00 → 06:59 do dia seguinte).
const plantaoDeAgora = () => {
  const a = agoraManaus();
  const ref = new Date(Date.UTC(a.ano, a.mes - 1, a.dia, a.hora));
  if (a.hora < 7) ref.setUTCDate(ref.getUTCDate() - 1);
  return `${ref.getUTCFullYear()}-${pad2Manaus(ref.getUTCMonth() + 1)}-${pad2Manaus(ref.getUTCDate())}`;
};

// Carimbo de log no fuso de Manaus — DD-MM-AAAA HH:MM:SS.
// A auditoria estava em UTC (toISOString) e parecia ter 4h de diferença
// dos registros clínicos, que usam hora local.
const carimboManaus = (comZona = true) => {
  const a = agoraManaus();
  const base = `${pad2Manaus(a.dia)}-${pad2Manaus(a.mes)}-${a.ano} ${pad2Manaus(a.hora)}:${pad2Manaus(a.minuto)}:${pad2Manaus(a.segundo)}`;
  return comZona ? `${base} (Manaus)` : base;
};

const ModuloUTI = ({ user, userProfile, unidadeAtiva, handleLogout }) => {
  const location = useLocation();
  const navigate = useNavigate();
  const [pdfReady, setPdfReady] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(false);
  const [activeTab, setActiveTab] = useState(0);
  const [viewMode, setViewMode] = useState("overview");
  const [abaTopo, setAbaTopo] = useState('visaoGeral');
  const [viewingPreviousBH, setViewingPreviousBH] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showATBHistoryModal, setShowATBHistoryModal] = useState(false);
  const [showBulkModal, setShowBulkModal] = useState(false);
  const [bulkUploadLogs, setBulkUploadLogs] = useState([]);
  const [isProcessingBulk, setIsProcessingBulk] = useState(false);
  const [pdfProcessingStatus, setPdfProcessingStatus] = useState("");
  const [isGeneratingAI, setIsGeneratingAI] = useState(false);
  const [erroEvolucaoIA, setErroEvolucaoIA] = useState("");
  const [showIndividualUploadModal, setShowIndividualUploadModal] = useState(false);
  const [pendingUploadData, setPendingUploadData] = useState(null);
  const [centerTab, setCenterTab] = useState(null);
  const navScrollRef = useRef(null);
  const [isGeneratingNursingAI, setIsGeneratingNursingAI] = useState(false);

  const fileInputRef = useRef(null);

  const localEditRef = useRef(false);
  const editCountRef = useRef(0);
  const currentPatientRef = useRef(null);
  const localEditTimeoutRef = useRef(null);
  const atbSaveTimerRef = useRef(null);
  const saveEmVooRef = useRef(false);
  const savePendenteRef = useRef(null);
  // Leito ativo em ref — o listener do snapshot (deps [db]) precisa saber
  // qual leito está sendo digitado sem depender do closure defasado.
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;

  const neuroSaveTimeoutRef = useRef(null);

  const [showAdmissionModal, setShowAdmissionModal] = useState(false);
  const [showNursingModal, setShowNursingModal] = useState(false);
  const [showPhysioModal, setShowPhysioModal] = useState(false);
  const [showPhysioEvoModal, setShowPhysioEvoModal] = useState(false);
  const [physioEvoText, setPhysioEvoText] = useState("");
  const [showSapsDetailsModal, setShowSapsDetailsModal] = useState(null);
  const [showVmFlowsheet, setShowVmFlowsheet] = useState(false);
  const [showChecklistEvo, setShowChecklistEvo] = useState(false);
  const [checkData, setCheckData] = useState({ estadoGeral: "REG", usaDva: false, dvas: [], usaSedacao: false, sedativos: [], rass: "", glasgow: "", atbs: "" });

  const [patients, setPatients] = useState(Array(11).fill(null).map((_, i) => defaultPatient(i)));

  const patientsRef = useRef(patients);
  useEffect(() => { patientsRef.current = patients; });

  const [modalGasometria, setModalGasometria] = useState({ isOpen: false, cartuchos: 0, cartuchosLactato: 0, selecionados: [] });

  const [modalPainelMetas, setModalPainelMetas] = useState({ isOpen: false });
  const [cancelandoMeta, setCancelandoMeta] = useState(null); // { idx, id }
  const [justificativaCancelamento, setJustificativaCancelamento] = useState("");

  const [dropdownAberto, setDropdownAberto] = useState(false);

  const [modalDesignarLeitos, setModalDesignarLeitos] = useState({ isOpen: false });

  const leitosDisponiveis = useMemo(() => {
    return ['1','2','3','4','5','6','7','8','9','10'];
  }, []);

  const pacientesPorLeito = useMemo(() => {
    const mapa = {};
    patients.forEach(p => {
      if (p.nome) { // 🔥 SÓ MApeia se tiver nome (paciente real)
        mapa[String(p.leito)] = p;
      }
    });
    return mapa;
  }, [patients]);

  const [admissionData, setAdmissionData] = useState({});
  const [generatedAdmissionText, setGeneratedAdmissionText] = useState("");
  const [nursingData, setNursingData] = useState({});
  const [physioData, setPhysioData] = useState({});
  const [generatedPhysioText, setGeneratedPhysioText] = useState("");

  const [showNutriAdmissionModal, setShowNutriAdmissionModal] = useState(false);
  const [nutriAdmissionData, setNutriAdmissionData] = useState({});

  // Para o Modal de Noradrenalina
  const [showNoraModal, setShowNoraModal] = useState(false);
  const [currentNoraHour, setCurrentNoraHour] = useState("");
  const [currentNoraRate, setCurrentNoraRate] = useState("");

  const [selectedBHDate, setSelectedBHDate] = useState(getLogicalDate());

  // Para a Troca de Senha
  const [showForceChangePassword, setShowForceChangePassword] = useState(false);
  const [newPassword, setNewPassword] = useState("");
  const [confirmNewPassword, setConfirmNewPassword] = useState("");
  const [changePasswordError, setChangePasswordError] = useState("");

  const [showPatientDataModal, setShowPatientDataModal] = useState(false);

  // --- Ficha cadastral completa (modal do leito, somente leitura) ---
  const [fichaCadastral, setFichaCadastral] = useState(null);
  const [carregandoFicha, setCarregandoFicha] = useState(false);

  const [isReadOnly, setIsReadOnly] = useState(false);

  const [notificacaoAlta, setNotificacaoAlta] = useState(null);

  const [isNutriReadOnly, setIsNutriReadOnly] = useState(false);
  
  const rawPatient = patients[activeTab] || defaultPatient(0);
  const currentPatient = ensureBHStructure(rawPatient);
  currentPatientRef.current = currentPatient;
  const aiEvolution = currentPatient?.medical?.evolucaoIA || "";
  const displayedBH = viewingPreviousBH && currentPatient.bh_previous ? currentPatient.bh_previous : currentPatient.bh;
  const bhTotals = calculateTotals(displayedBH, currentPatient.nutri?.peso);

  // --- ESTADOS DA FILA DE ESPERA ---
  const [waitingList, setWaitingList] = useState([]);
  const [showQueueModal, setShowQueueModal] = useState(false);
  const [selectedBedForAdmission, setSelectedBedForAdmission] = useState(null);

  // --- ESTADOS DO MODAL DE DESFECHO (ALTA/ÓBITO) ---
  const [showDischargeModal, setShowDischargeModal] = useState(false);
  const [dischargeDestination, setDischargeDestination] = useState("");
  const [isDischarging, setIsDischarging] = useState(false);
  const [dischargeDate, setDischargeDate] = useState(new Date().toISOString().split('T')[0]);

  // --- ESTADOS DO MODAL DE ALERTAS DE LEITO ---
  const [alertasLeito, setAlertasLeito] = useState([]);
  const [isModalAlertasOpen, setIsModalAlertasOpen] = useState(false);
  const [novoAlertaTexto, setNovoAlertaTexto] = useState('');
  const [salvandoAlerta, setSalvandoAlerta] = useState(false);
  const [pacienteDocId, setPacienteDocId] = useState('');

  const [listaEventosAdversos, setListaEventosAdversos] = useState([]);
  const [eventoSelecionado, setEventoSelecionado] = useState(null);
  const [formEvento, setFormEvento] = useState({
    leito: '',
    dataHora: '',
    relato: '',
    grauDano: '',
    acoesImediatas: '',
    impactoPaciente: ''
  });

  const [modalCarrinhoAberto, setModalCarrinhoAberto] = useState(false);
  const [formCarrinho, setFormCarrinho] = useState({
    horario: '',
    carrinhoNumero: '1',
    lacreCarrinho: '',
    lacreCaixa: '',
    laringoscopio: '',
    cardioversor: '',
    gelCondutor: '',
    tabua: ''
  });
  const [salvandoCarrinho, setSalvandoCarrinho] = useState(false);

  const [salvandoGeladeira, setSalvandoGeladeira] = useState(false);
  const [modalGeladeiraAberto, setModalGeladeiraAberto] = useState(false);
  const [modalGeladeira, setModalGeladeira] = useState({
    horario: '',
    temperatura: '',
  });

  const [listaCarrinhoEMG, setListaCarrinhoEMG] = useState([]);
  const [mesFiltroCarrinhoEMG, setMesFiltroCarrinhoEMG] = useState(new Date().toISOString().slice(0, 7));
  const [loadingCarrinhoEMG, setLoadingCarrinhoEMG] = useState(false);
  const [modalDetalheCarrinho, setModalDetalheCarrinho] = useState({ isOpen: false, dia: '', registros: [] });
  const [temCarrinhoEMGHoje, setTemCarrinhoEMGHoje] = useState(true);
  const [carrinho1Preenchido, setCarrinho1Preenchido] = useState(true);
  const [carrinho2Preenchido, setCarrinho2Preenchido] = useState(true);

  const [leitosConfig, setLeitosConfig] = useState([]);

  // Guarda os pacientes internados para o modal de eventos cruzar os dados
  const [listaCenso, setListaCenso] = useState([]);

  const [isEventModalOpen, setIsEventModalOpen] = useState(false);

  // ESTADOS DA GESTÃO DE RISCO (NSP)
  const [abaRiscoAtiva, setAbaRiscoAtiva] = useState('eventos'); // 'eventos' ou 'escalas'
  const [formInvestigacao, setFormInvestigacao] = useState({
    prontuario: '',
    faseCuidado: '',
    fatoresContribuintes: '',
    medidasPreventivas: '',
    statusAnalise: 'Em Análise'
  });

  const [modalTrocaLeito, setModalTrocaLeito] = useState({
    isOpen: false,
    novoLeito: ''
  });

  // State para guardar quais dias foram destravados nesta sessão
  const [unlockedBHDates, setUnlockedBHDates] = useState([]);

  // --- Ficha cadastral completa (modal do leito, somente leitura) ---
  useEffect(() => {
    if (!showPatientDataModal) { setFichaCadastral(null); return; }
    const cpfAlvo = String(currentPatient?.cpf || '').replace(/\D/g, '');
    if (!cpfAlvo) { setFichaCadastral(null); return; }
    let ativo = true;
    setCarregandoFicha(true);
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, "pacientes"), where("cpf", "==", cpfAlvo)));
        if (!ativo) return;
        setFichaCadastral(snap.empty ? null : { id: snap.docs[0].id, ...snap.docs[0].data() });
      } catch (e) {
        console.error("[SYS4U] Falha ao carregar ficha cadastral:", e);
        if (ativo) setFichaCadastral(null);
      } finally {
        if (ativo) setCarregandoFicha(false);
      }
    })();
    return () => { ativo = false; };
  }, [showPatientDataModal, currentPatient?.cpf]);

  // Rótulos da ficha cadastral, na mesma ordem do formulário da Recepção
  const CAMPOS_FICHA = [
    ["nome", "Nome Completo", "texto"],
    ["nomeSocial", "Nome Social", "texto"],
    ["cpf", "CPF", "cpf"],
    ["cns", "Cartão SUS (CNS)", "cns"],
    ["passaporte", "Passaporte", "texto"],
    ["dataNascimento", "Data de Nascimento", "data"],
    ["sexo", "Sexo", "sexo"],
    ["identidadeGenero", "Identidade de Gênero", "texto"],
    ["nomeMae", "Nome da Mãe", "texto"],
    ["nomePai", "Nome do Pai", "texto"],
    ["cor", "Cor/Raça", "texto"],
    ["nacionalidade", "Nacionalidade", "texto"],
    ["naturalidade", "Naturalidade", "texto"],
    ["estadoCivil", "Estado Civil", "texto"],
    ["conjuge", "Cônjuge", "texto"],
    ["grauInstrucao", "Grau de Instrução", "texto"],
    ["profissao", "Profissão", "texto"],
    ["religiao", "Religião", "texto"],
    ["telefone", "Telefone do Paciente", "tel"],
    ["telefoneContatos", "Telefone de Contatos", "tel"],
    ["endereco", "Endereço Completo", "texto"],
    ["responsavelLegal", "Responsável Legal", "texto"],
    ["alergias", "Alergias Relatadas", "texto"],
    ["procedencia", "Procedência/Origem", "texto"]
  ];

  const formatarValorFicha = (valor, tipo) => {
    const v = String(valor ?? '').trim();
    if (!v) return '';
    if (tipo === 'data') {
      const p = v.split('-');
      return p.length === 3 ? `${p[2]}/${p[1]}/${p[0]}` : v;
    }
    if (tipo === 'sexo') return v === 'M' ? 'Masculino' : v === 'F' ? 'Feminino' : v;
    if (tipo === 'cpf') {
      const d = v.replace(/\D/g, '');
      return d.length === 11 ? `${d.slice(0,3)}.${d.slice(3,6)}.${d.slice(6,9)}-${d.slice(9)}` : d;
    }
    if (tipo === 'cns') {
      const d = v.replace(/\D/g, '');
      return d.length === 15 ? `${d.slice(0,3)} ${d.slice(3,7)} ${d.slice(7,11)} ${d.slice(11)}` : d;
    }
    if (tipo === 'tel') {
      const d = v.replace(/\D/g, '');
      if (d.length === 11) return `(${d.slice(0,2)}) ${d.slice(2,7)}-${d.slice(7)}`;
      if (d.length === 10) return `(${d.slice(0,2)}) ${d.slice(2,6)}-${d.slice(6)}`;
      return d;
    }
    return v;
  };

  const ficha = fichaCadastral || currentPatient || {};
  const dadosFicha = [];
  CAMPOS_FICHA.forEach(([key, label, tipo]) => {
    const valor = formatarValorFicha(ficha[key], tipo);
    if (!valor) return;
    dadosFicha.push([label, valor]);
    if (key === 'dataNascimento' && ficha.dataNascimento) {
      dadosFicha.push(["Idade Atual", `${calculateAge(ficha.dataNascimento)} anos`]);
    }
  });

  // Função para programar o destravamento: cada edição RENOVIA o timer.
  // Após 5 segundos SEM novas edições, o listener volta a receber snapshots.
  const scheduleLocalEditRelease = () => {
    if (localEditTimeoutRef.current) clearTimeout(localEditTimeoutRef.current);
    localEditTimeoutRef.current = setTimeout(() => {
      localEditRef.current = false;
    }, 3000); // teto: 3s, independente de novas edições
  };

  // A Função do Auditor (Botão de Destravar)
  const handleUnlockHistoricalBH = async (dateStr, reason) => {
    // 1. Libera visualmente na tela instantaneamente
    setUnlockedBHDates(prev => [...prev, dateStr]);

    // 2. Registra na Caixa Preta (Firebase)
    try {
      let idBruto = currentPatient.id !== undefined ? currentPatient.id : currentPatient.leito;
      const apenasNumero = String(idBruto).replace(/bed_/g, "");
      const docId = `bed_${apenasNumero === "0" ? "1" : apenasNumero}`;
      const leitoRef = doc(db, "leitos_uti", docId);

      // O "Documento Legal" da alteração local
      const auditLog = {
        dataAcao: new Date().toISOString(),
        dataBHAlterado: dateStr,
        usuario: userProfile?.nome || user?.email || "Usuário",
        perfil: userProfile?.perfil || "Desconhecido",
        justificativa: reason,
        tipo: "DESTRAVAMENTO_BH_RETROATIVO"
      };

      // Injeta o log dentro de um array específico de auditoria no paciente
      await updateDoc(leitoRef, {
        auditoria_seguranca: arrayUnion(auditLog)
      });

      // Também aciona o seu log de atividades normal
      handleBlurSave(`AUDITORIA: ${userProfile?.nome} destravou o BH arquivado do dia ${dateStr}. Motivo: ${reason}`);

      // =========================================================================
      // 💡 AUDITORIA GLOBAL: O "X-9" reporta a alteração retroativa à central
      // =========================================================================
      if (typeof registrarLogAuditoria === "function") {
        registrarLogAuditoria(
          "BALANÇO HÍDRICO: DESTRAVAMENTO RETROATIVO (ALERTA)", 
          `Data destravada: ${dateStr} | Justificativa: ${reason}`, 
          `Leito ${apenasNumero === "0" ? "1" : apenasNumero}`, 
          currentPatient.nome
        );
      }

    } catch (error) {
      console.error("Erro ao registrar auditoria de destravamento:", error);
    }
  };

  // Função para Trancar Manualmente
  const handleLockHistoricalBH = () => {
    setUnlockedBHDates(prev => prev.filter(date => date !== selectedBHDate));
    handleBlurSave(`AUDITORIA: ${userProfile?.nome || "Usuário"} encerrou a edição retroativa do BH e trancou o prontuário.`);
    
    // =========================================================================
    // 💡 AUDITORIA GLOBAL: Registo do fecho da edição retroativa
    // =========================================================================
    if (typeof registrarLogAuditoria === "function") {
      let idBruto = currentPatient.id !== undefined ? currentPatient.id : currentPatient.leito;
      const apenasNumero = String(idBruto).replace(/bed_/g, "");
      
      registrarLogAuditoria(
        "BALANÇO HÍDRICO: RETRAVAMENTO", 
        `Edição retroativa encerrada para a data: ${selectedBHDate}.`, 
        `Leito ${apenasNumero === "0" ? "1" : apenasNumero}`, 
        currentPatient.nome
      );
    }
  };

  // O Vigia Silencioso: Se mudar de data ou de paciente (activeTab), tranca tudo automaticamente
  useEffect(() => {
    setUnlockedBHDates([]);
  }, [selectedBHDate, activeTab]);

  useEffect(() => {
    if (!dropdownAberto) return;
    const fechar = () => setDropdownAberto(false);
    window.addEventListener('click', fechar);
    return () => window.removeEventListener('click', fechar);
  }, [dropdownAberto]);
    
 const handleSyncGasometriaAdmissao = (dadosAtualizados) => {
    // 1. Verifica se há algum valor clínico de gasometria digitado
    const chavesGaso = ["gaso_pH", "gaso_pCO2", "gaso_PaO2", "gaso_BE", "gaso_HCO3", "gaso_SatO2", "gaso_FiO2", "gaso_PF"];
    const temDadoPreenchido = chavesGaso.some(chave => dadosAtualizados[chave] && dadosAtualizados[chave].trim() !== "");

    // 2. A REGRA DE OURO: Se tem dado preenchido, a hora é obrigatória!
    if (temDadoPreenchido && !dadosAtualizados.gasoHora) {
      alert("⚠️ Atenção Fisio: O Horário da Gasometria é OBRIGATÓRIO para que os valores sejam salvos na tabela.");
      return; // Bloqueia a sincronização e não salva nada pela metade
    }

    // Se a aba estiver completamente em branco (sem dados e sem hora), apenas ignoramos silenciosamente
    if (!temDadoPreenchido && !dadosAtualizados.gasoHora) return;

    // 🔑 Data da gasometria de admissão (ISO, fuso local).
    // O formulário não envia data — usamos o dia de hoje em Manaus.
    // ⚠️ Se um dia o formulário passar a mandar a data, troque a linha do
    // dataGasoISO por: const dataGasoISO = dadosAtualizados.gasoData;
    const _agoraGaso = new Date();
    const _p2 = (n) => String(n).padStart(2, "0");
    const dataGasoISO = `${_agoraGaso.getFullYear()}-${_p2(_agoraGaso.getMonth() + 1)}-${_p2(_agoraGaso.getDate())}`;
    const [_aG, _mG, _dG] = dataGasoISO.split("-");

    // 🔑 Chave com DATA + HORA: "Admissão 01/01/2027 08:00".
    // Antes era "Admissão 08:00" — sem data, o sort não a posicionava.
    const nomeColuna = `Admissão ${_dG}/${_mG}/${_aG} ${dadosAtualizados.gasoHora}`;
    let pacienteAtualizado = null;

    setPatients(prev => {
      const up = [...prev];
      const p = JSON.parse(JSON.stringify(up[activeTab])); 
      
      if (!p.gasometriaHistory) p.gasometriaHistory = {};
      if (!p.customGasometriaCols) p.customGasometriaCols = [];

      // Limpa colunas de admissão antigas (caso ele corrija o horário depois)
      const colunasAntigas = p.customGasometriaCols.filter(c => c.startsWith("Admissão"));
      colunasAntigas.forEach(antiga => {
        if (antiga !== nomeColuna) {
          if (p.gasometriaHistory[antiga]) {
            p.gasometriaHistory[nomeColuna] = { ...p.gasometriaHistory[antiga] };
          }
          delete p.gasometriaHistory[antiga];
        }
      });
      p.customGasometriaCols = p.customGasometriaCols.filter(c => !c.startsWith("Admissão"));
      
      // Adiciona a coluna com a hora correta
      p.customGasometriaCols.push(nomeColuna);
      if (!p.gasometriaHistory[nomeColuna]) p.gasometriaHistory[nomeColuna] = {};
      p.gasometriaHistory[nomeColuna]._data = dataGasoISO;
      p.gasometriaHistory[nomeColuna]._hora = dadosAtualizados.gasoHora;
      p.gasometriaHistory[nomeColuna]._tipo = p.gasometriaHistory[nomeColuna]._tipo || "arterial";

      const mapaParametros = [
        {id: "gaso_pH", label: "pH"}, {id: "gaso_pCO2", label: "pCO2"}, 
        {id: "gaso_PaO2", label: "PaO2"}, {id: "gaso_BE", label: "BE"}, 
        {id: "gaso_HCO3", label: "HCO3"}, {id: "gaso_SatO2", label: "SatO2"}, 
        {id: "gaso_FiO2", label: "FiO2"}, {id: "gaso_PF", label: "P/F"}
      ];

      mapaParametros.forEach(param => {
        if (dadosAtualizados[param.id] !== undefined) {
          p.gasometriaHistory[nomeColuna][param.label] = dadosAtualizados[param.id];
        }
      });

      up[activeTab] = p;
      pacienteAtualizado = p; 
      return up;
    });

    if (typeof save === 'function' && pacienteAtualizado) {
      save(pacienteAtualizado, `Fisioterapia: Sincronizou Gasometria de ${nomeColuna}`);
    } else if (typeof handleBlurSave === 'function') {
      setTimeout(() => {
        handleBlurSave(`Fisioterapia: Sincronizou Gasometria de ${nomeColuna}`);
      }, 300);
    }
  };

  const hoje = new Date();
  const dataISO = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;

  // ===== UPLOAD EM LOTE DE EXAMES (PDF) — casamento por NOME COMPLETO =====
  const handleBulkUpload = async (e) => {
    const files = Array.from(e.target.files || []);
    e.target.value = null;
    if (files.length === 0) return;

    setIsProcessingBulk(true);
    setShowBulkModal(true);
    setBulkUploadLogs(files.map(f => ({ status: 'loading', msg: `Iniciando leitura de ${f.name}...` })));

    const logar = (i, status, msg) => setBulkUploadLogs(prev => {
      const n = [...prev];
      n[i] = { status, msg };
      return n;
    });

    try {
      // 1) LEITURA EM PARALELO — só extrai texto e chama a IA, sem tocar no estado
      const leituras = await Promise.all(files.map(async (file, i) => {
        logar(i, 'loading', `IA lendo ${file.name}...`);
        try {
          const txt = await extractTextFromPdf(file);
          const json = await analyzeTextWithGemini(txt);
          if (!json) throw new Error('a IA não retornou dados do exame.');
          return { file, i, json };
        } catch (err) {
          console.error(`Erro ao processar ${file.name}:`, err);
          return { file, i, erro: err.message };
        }
      }));

      // 2) APLICAÇÃO SEQUENCIAL — impede que duas gravações no mesmo leito
      //    partam da mesma base antiga e uma sobrescreva a outra.
      const listaTrabalho = [...patientsRef.current];

      for (const leitura of leituras) {
        const { i, json } = leitura;

        if (leitura.erro) { logar(i, 'error', `❌ ${leitura.file.name}: ${leitura.erro}`); continue; }

        const nomeLaudo = json.patientName || '';
        const date = json.date || getManausDateStr();
        const match = encontrarPacientePorNome(listaTrabalho, nomeLaudo);

        if (match.status === 'vazio') {
          logar(i, 'error', `⚠️ ${leitura.file.name}: a IA não identificou o nome do paciente.`);
          continue;
        }
        if (match.status === 'ambiguo') {
          logar(i, 'warn', `⛔ ${nomeLaudo}: homônimo/ambíguo — casou com ${match.candidatos.length} leitos (${match.candidatos.join(' | ')}). Nada foi gravado.`);
          continue;
        }
        if (match.status !== 'ok') {
          logar(i, 'error', `⚠️ ${nomeLaudo || '?'}: não encontrado na UTI.`);
          continue;
        }

        const idx = match.idx;
        const alvo = JSON.parse(JSON.stringify(listaTrabalho[idx]));

        if (!alvo.examHistory) alvo.examHistory = {};
        if (!alvo.examHistory[date]) alvo.examHistory[date] = {};
        Object.keys(json.results || {}).forEach(k => {
          if (json.results[k]) alvo.examHistory[date][k] = json.results[k];
        });

        const finalTarget = syncLabsFromHistory(alvo);
        listaTrabalho[idx] = finalTarget;

        const docId = String(finalTarget.id).startsWith('bed_') ? finalTarget.id : `bed_${finalTarget.id}`;

        if (typeof user !== 'undefined' && typeof db !== 'undefined') {
          auditarEscrita(
            'uploader-exames',
            docId,
            { examHistory: finalTarget.examHistory, labs: finalTarget.labs },
            { merge: true, nota: `paciente=${nomeLaudo} data=${date} criterio=${match.criterio}` }
          );
          await setDoc(doc(db, 'leitos_uti', docId), {
            examHistory: finalTarget.examHistory || {},
            labs: finalTarget.labs || {}
          }, { merge: true });
        }

        const leitoTxt = finalTarget.leito ?? docId.replace('bed_', '');
        const tag = json.isFallback ? `⚠️ IA offline (${json.errorReason}):` : '✅';
        const obs = match.criterio === 'exato' ? '' : ` [nome ${match.criterio}]`;
        logar(i, json.isFallback ? 'error' : 'success',
          `${tag} ${nomeLaudo} (${formatDateDDMM(date)}) → Leito ${leitoTxt}${obs}`);

        setPatients([...listaTrabalho]);
      }
    } catch (err) {
      console.error('Erro geral no upload em lote:', err);
    } finally {
      setIsProcessingBulk(false);
    }
  };

  const salvarNotificacaoEvento = async () => {
    // Validação agora exige o leito
    if (!formEvento.leito || !formEvento.dataHora || !formEvento.relato || !formEvento.grauDano || !formEvento.acoesImediatas || !formEvento.impactoPaciente) {
      alert("Por favor, preencha todos os campos obrigatórios (incluindo o Leito) para enviar a notificação.");
      return;
    }

    // 1. BUSCA O PACIENTE NO CENSO ATUAL
    // Transforma o valor do select ("01") em número puro ("1") para procurar o documento correto
    const leitoSelecionadoLimpo = parseInt(formEvento.leito, 10).toString(); 
    
    // Busca o paciente internado no momento
    const pacienteAtual = (listaCenso || []).find(p => 
      p.id === `bed_${leitoSelecionadoLimpo}` || 
      p.leito === formEvento.leito
    ) || null;

    // Função auxiliar para pegar as iniciais do paciente (Ex: João Silva Costa -> JSC)
    const extrairIniciais = (nomeCompleto) => {
      if (!nomeCompleto) return "";
      return nomeCompleto.split(' ').map(n => n[0]).join('').substring(0, 3).toUpperCase();
    };

    // ======================================================
    // 2. MONTANDO O PACOTE DE DADOS PADRÃO ANVISA/CCIH
    // ======================================================
    const payloadNotificacao = {
      // --- Identificação da Instituição ---
      cnes: "2494299",
      instituicao: "Hospital Municipal de Ariquemes",
      localizacao: "Ariquemes/RO",

      // --- Características do Paciente (Puxa do Censo automaticamente) ---
      leitoOcorrencia: formEvento.leito,
      pacienteIniciais: extrairIniciais(pacienteAtual?.nome), 
      pacienteDataNascimento: pacienteAtual?.dataNascimento || "",
      pacienteSexo: pacienteAtual?.sexo || "",
      pacienteRaca: pacienteAtual?.raca || "",
      
      // --- Registros Clínicos ---
      prontuario: pacienteAtual?.prontuario || "", 
      diagnosticoPrincipal: pacienteAtual?.diagnostico || "",

      // --- Detalhes do Incidente ---
      dataHoraOcorrencia: formEvento.dataHora,
      dataDeteccao: new Date().toISOString(), // Hora exata do clique
      setor: "UTI Geral",
      faseCuidado: "", // CCIH preencherá depois
      tipoEvento: eventoSelecionado,
      relatoIncidente: formEvento.relato,

      // --- Consequências para o Paciente ---
      impactoGerado: formEvento.impactoPaciente,
      grauDano: formEvento.grauDano,

      // --- Ações e Prevenção ---
      acoesImediatas: formEvento.acoesImediatas,
      medidasPreventivas: "", // CCIH preencherá depois
      fatoresContribuintes: "", // CCIH preencherá depois

      // --- Metadados do Sistema ---
      statusAnalise: "Pendente NSP",
      notificadoPor: "Profissional Assistencial" 
    };

    // ======================================================
    // 3. ENVIANDO PARA O FIREBASE
    // ======================================================
    try {
      await addDoc(collection(db, "eventos_adversos"), payloadNotificacao);
      
      console.log("📝 Evento Registrado com Sucesso:", payloadNotificacao);
      alert("Notificação enviada com sucesso ao Núcleo de Gestão de Risco. Agradecemos o compromisso com a segurança do paciente.");
      
      // Reseta o formulário
      setFormEvento({ leito: '', dataHora: '', relato: '', grauDano: '', acoesImediatas: '', impactoPaciente: '' });
      setEventoSelecionado(null);
      setIsEventModalOpen(false);

    } catch (error) {
      console.error("❌ Erro ao salvar notificação:", error);
      alert("Erro ao conectar com o banco de dados. Tente novamente.");
    }
  };

  // ==========================================
  // OLHEIRO DE EVENTOS ADVERSOS (QUALIDADE)
  // ==========================================
  useEffect(() => {
    if (!db) return;
    
    // Busca todos os eventos adversos na nuvem
    const q = collection(db, "eventos_adversos");
    
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const eventos = snapshot.docs.map(doc => ({
        id: doc.id,
        ...doc.data()
      }));
      setListaEventosAdversos(eventos);
      console.log(`📊 Indicadores de Segurança atualizados: ${eventos.length} eventos lidos.`);
    });

    // Limpa a escuta quando o componente for fechado
    return () => unsubscribe();
  }, [db]); // Importante: adicionamos db como dependência para segurança

  // 🛡️ Na montagem do componente, garante que a trava de edição local comece limpa.
  // Um localEditRef travado impede o listener de aplicar os dados do servidor.
  useEffect(() => {
    localEditRef.current = false;
    editCountRef.current = 0;
  }, []);

  // ==============================================================
  // LISTENER ÚNICO DA COLEÇÃO leitos_uti (pacientes + leitosConfig + censo)
  // ==============================================================
  useEffect(() => {
    if (!db) return;

    // Índice 0-based a partir do id do DOCUMENTO ("bed_3" → 2).
    // Usa doc.id e não o campo `id` do corpo, que pode divergir.
    const indiceDoLeito = (idDoc) => {
      const bruto = String(idDoc ?? '');
      if (!/^bed_\d+$/.test(bruto)) return null;
      return parseInt(bruto.replace('bed_', ''), 10) - 1;
    };

    const unsubscribe = onSnapshot(collection(db, "leitos_uti"), (snapshot) => {
      const firestoreBeds = snapshot.docs
        .map(d => ({ _docId: d.id, ...d.data() }))
        .sort((a, b) => {
          const ia = indiceDoLeito(a._docId);
          const ib = indiceDoLeito(b._docId);
          if (ia === null && ib === null) return 0;
          if (ia === null) return 1;      // documentos fora do padrão bed_N ao fim
          if (ib === null) return -1;
          return ia - ib;
        });

      const isEcoDoProprioWrite = snapshot.metadata?.hasPendingWrites === true;

      // 1) Configuração dos leitos (bloqueado / ignorarEstatistica)
      setLeitosConfig(firestoreBeds);

      // 2) Censo (auto-preenchimento das notificações)
      setListaCenso(firestoreBeds);

      // 🪦 Carimbos de alta lidos do documento cru, por índice real do leito.
      const altaPorIndice = new Map();
      firestoreBeds.forEach(b => {
        const i = indiceDoLeito(b._docId);
        if (i !== null && b.altaEm) altaPorIndice.set(i, b.altaEm);
      });

      // 📴 false = a tela só recebe o que veio do SERVIDOR.
      // Com true, o primeiro paint mostra o último estado offline — inclusive
      // um paciente que já recebeu alta em outra máquina.
      const ACEITAR_CACHE_LOCAL = false;

      // 3) Pacientes
      // 🎯 E — só os leitos que MUDARAM neste snapshot são reescritos.
      // Antes, cada snapshot reconstruía os 11 leitos a partir do servidor:
      // a alteração feita por outro servidor em OUTRO leito reescrevia este
      // e apagava a célula que estava sendo digitada (ainda sem blur).
      const indicesAlterados = new Set();
      const indicesRemovidos = new Set();
      snapshot.docChanges().forEach(ch => {
        const i = indiceDoLeito(ch.doc.id);
        if (i === null) return;
        if (ch.type === "removed") indicesRemovidos.add(i);
        else indicesAlterados.add(i);
      });

      setPatients(prev => {
        const estadoVazio = prev.every(p => !p?.nome);

        if (!ACEITAR_CACHE_LOCAL && snapshot.metadata?.fromCache && !isEcoDoProprioWrite && !estadoVazio) {
          return prev;
        }

        if (firestoreBeds.length === 0) {
          if (prev.length > 0 && !estadoVazio) {
            console.warn("[SYS4U] Snapshot vazio ignorado — mantendo estado local");
          }
          return prev;
        }

        const total = Math.max(prev.length, 11, ...firestoreBeds.map(b => {
          const i = indiceDoLeito(b._docId);
          return i === null ? 0 : i + 1;
        }));

        // Base = estado atual. Nada é reconstruído do zero.
        const updatedPatients = Array.from({ length: total }, (_, i) =>
          prev[i] ? prev[i] : defaultPatient(i)
        );

        // Meu leito fica protegido enquanto EU digito (ou enquanto meu próprio
        // write está em voo). Os outros leitos continuam atualizando.
        const indiceEmEdicao =
          (localEditRef.current || isEcoDoProprioWrite) ? activeTabRef.current : -1;

        firestoreBeds.forEach(bedData => {
          const i = indiceDoLeito(bedData._docId);
          if (i === null || i < 0) return;
          if (!estadoVazio && !indicesAlterados.has(i)) return;   // não mudou → preserva
          if (i === indiceEmEdicao) return;                        // estou digitando nele
          const { _docId, ...dados } = bedData;
          const semear = mergePatientData(defaultPatient(i), dados);
          updatedPatients[i] = {
            ...syncLabsFromHistory(semear),
            id: _docId,
            altaEm: dados.altaEm || null,
            altaDesfecho: dados.altaDesfecho || null,
            ultimoPaciente: dados.ultimoPaciente || null,
          };
        });

        // Documento apagado no servidor → leito volta a ficar vazio
        indicesRemovidos.forEach(i => {
          if (i < 0 || i === indiceEmEdicao) return;
          updatedPatients[i] = defaultPatient(i);
        });

        // 🪦 Altas são autoritativas: passam por cima da trava de edição.
        const aplicarTombstones = (base) => {
          if (altaPorIndice.size === 0) return base;
          const copia = [...base];
          altaPorIndice.forEach((carimbo, i) => {
            const doServidor = updatedPatients[i];
            if (!doServidor) return;
            const vazioNoServidor = !doServidor.nome || String(doServidor.nome).trim() === "";
            if (vazioNoServidor) copia[i] = doServidor;
          });
          return copia;
        };

        const snapshotTemPaciente = updatedPatients.some(p => p?.nome);
        const localTemPaciente = prev.some(p => p?.nome);
        if (!snapshotTemPaciente && localTemPaciente) {
          console.warn("[SYS4U] Snapshot sem pacientes ignorado — mantendo estado local");
          return prev;
        }

        // Preserva leito ocupado localmente que o snapshot ainda não refletiu —
        // mas NUNCA quando o servidor carimbou alta.
        return aplicarTombstones(updatedPatients.map((novo, i) => {
          const local = prev[i];
          const localOcupado = local?.nome && String(local.nome).trim() !== "";
          const novoVazio = !novo?.nome || String(novo.nome).trim() === "";
          const temTombstone = altaPorIndice.has(i);
          if (localOcupado && novoVazio && !temTombstone && !localEditRef.current) {
            return local;
          }
          return novo;
        }));
      });
    }, (error) => {
      console.error("Erro ao sincronizar leitos_uti:", error);
    });

    return () => unsubscribe();
  }, [db]);

  // ==============================================================
  // LISTENER DEDICADO DE METAS — sincroniza o Painel de Metas em
  // tempo real quando a Visita Multi (dentro da OverviewTab) grava
  // pela mesma função `save`. O listener principal é bloqueado pelas
  // travas localEditRef / hasPendingWrites; este não.
  // ==============================================================
  useEffect(() => {
    if (!db) return;

    const unsubscribe = onSnapshot(collection(db, "leitos_uti"), (snapshot) => {
      setPatients(prev => {
        let mudou = false;
        const agora = Date.now();

        const proximo = prev.map((paciente) => {
          if (!paciente?.id) return paciente;

          const bedId = `bed_${String(paciente.id).replace(/bed_/g, '')}`;
          const docSnap = snapshot.docs.find(d => d.id === bedId);
          if (!docSnap) return paciente;

          const metasFirestore = docSnap.data()?.visita?.[dataISO]?.metas;
          if (!Array.isArray(metasFirestore)) return paciente;

          const chave = chaveMetasDia(paciente.id, dataISO);
          const jsonServidor = JSON.stringify(metasFirestore);
          const pendente = metasPendentesRef.current[chave];

          // 1) ANTI-ECO: enquanto a NOSSA escrita está em voo, o snapshot é o
          //    estado antigo do cache do IndexedDB → descarta.
          if (pendente) {
            if (agora > pendente.expiraEm) {
              delete metasPendentesRef.current[chave];
            } else if (jsonServidor !== pendente.json) {
              return paciente;
            } else {
              delete metasPendentesRef.current[chave];
            }
          }

          // 2) REDE DE SEGURANÇA: sem escrita em voo (ex.: após recarregar),
          //    nenhuma origem rejeitada hoje pode voltar como "aguardando".
          const rejeitadas = docSnap.data()?.visita?.[dataISO]?.metasRejeitadas || {};
          const ressurreicao = metasFirestore.some(
            m => m && m.status === 'aguardando' && m.origem && rejeitadas[m.origem]
          );
          if (ressurreicao) return paciente;

          metasCacheRef.current[chave] = metasFirestore;

          const metasLocais = paciente.visita?.[dataISO]?.metas;
          if (JSON.stringify(metasLocais || []) === jsonServidor) return paciente;

          mudou = true;
          return {
            ...paciente,
            visita: {
              ...(paciente.visita || {}),
              [dataISO]: { ...(paciente.visita?.[dataISO] || {}), metas: metasFirestore }
            }
          };
        });

        return mudou ? proximo : prev;
      });
    }, (error) => {
      console.error("[SYS4U] Erro no listener de metas:", error);
    });

    return () => unsubscribe();
  }, [db, dataISO]);

  // BUSCA OS EVENTOS ADVERSOS NO FIREBASE
  useEffect(() => {
    if (viewMode === 'auditoria') { // Só busca se o usuário abrir a tela de Gestão de Risco
      const carregarEventos = async () => {
        try {
          const querySnapshot = await getDocs(collection(db, "eventos_adversos"));
          const eventosTemp = [];
          querySnapshot.forEach((doc) => {
            eventosTemp.push({ id: doc.id, ...doc.data() });
          });
          // Ordena dos mais recentes para os mais antigos
          eventosTemp.sort((a, b) => new Date(b.dataHoraOcorrencia) - new Date(a.dataHoraOcorrencia));
          setListaEventos(eventosTemp);
        } catch (error) {
          console.error("Erro ao carregar eventos adversos:", error);
        }
      };
      carregarEventos();
    }
  }, [viewMode]);

  // Detecta se o usuário rolou a tela para baixo (para mudar a cor do menu)
  useEffect(() => {
    const handleScroll = () => setIsScrolled(window.scrollY > 120);
    window.addEventListener('scroll', handleScroll, { passive: true });
    return () => window.removeEventListener('scroll', handleScroll);
  }, []);

  // Plantão em curso, reavaliado a cada minuto: às 07:00 o dia assistencial
  // vira e as checagens precisam refletir isso sem recarregar a página.
  const [plantaoAtual, setPlantaoAtual] = useState(() => plantaoDeAgora());

  useEffect(() => {
    const id = setInterval(() => {
      setPlantaoAtual((anterior) => {
        const novo = plantaoDeAgora();
        return novo === anterior ? anterior : novo;
      });
    }, 60000);
    return () => clearInterval(id);
  }, []);

  // Lista do mês — agora em tempo real, e o intervalo cobre a madrugada
  // final do mês (um plantão de 31/12 pode ter registro em 01/01).
  useEffect(() => {
    if (!db || !mesFiltroCarrinhoEMG) return;

    const [ano, mes] = mesFiltroCarrinhoEMG.split('-');
    const primeiroDia = `${mesFiltroCarrinhoEMG}-01`;
    const ultimoDia = new Date(Number(ano), Number(mes), 0);
    const ultimoDiaStr = `${mesFiltroCarrinhoEMG}-${String(ultimoDia.getDate()).padStart(2, '0')}`;

    setLoadingCarrinhoEMG(true);

    const q = query(
      collection(db, "carrinho_emg"),
      where("data", ">=", primeiroDia),
      where("data", "<=", ultimoDiaStr)
    );

    // onSnapshot em vez de getDocs: a lista reflete o que foi salvo
    // sem precisar trocar o filtro de mês.
    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const dados = snapshot.docs.map((d) => ({ id: d.id, ...d.data() }));
        // Ordena pelo instante REAL, não pelo horário — 22:00 de ontem
        // vem antes das 02:00 de hoje, coisa que "horario" inverteria.
        dados.sort((a, b) =>
          String(a.dataHora || `${a.data}T${a.horario || "00:00"}:00`)
            .localeCompare(String(b.dataHora || `${b.data}T${b.horario || "00:00"}:00`))
        );
        setListaCarrinhoEMG(dados);
        setLoadingCarrinhoEMG(false);
      },
      (error) => {
        console.error("Erro ao sincronizar carrinho_emg:", error);
        setLoadingCarrinhoEMG(false);
      }
    );

    return () => unsubscribe();
  }, [mesFiltroCarrinhoEMG, db]);

  // Verificação do plantão em curso (carrinho 1 e 2 separadamente).
  useEffect(() => {
    if (!db) return;

    const q = query(
      collection(db, "carrinho_emg"),
      where("data", "==", plantaoAtual) // 🔑 plantão, não dia civil nem UTC
    );

    const unsubscribe = onSnapshot(
      q,
      (snapshot) => {
        const docs = snapshot.docs.map((d) => d.data());
        const tem1 = docs.some((d) => String(d.carrinhoNumero) === "1");
        const tem2 = docs.some((d) => String(d.carrinhoNumero) === "2");
        setCarrinho1Preenchido(tem1);
        setCarrinho2Preenchido(tem2);
        setTemCarrinhoEMGHoje(tem1 && tem2);
      },
      (error) => {
        console.warn("Erro ao verificar carrinho EMG:", error);
        // Mantido o comportamento de falha aberta: sem leitura, não bloqueia a equipe.
        setTemCarrinhoEMGHoje(true);
        setCarrinho1Preenchido(true);
        setCarrinho2Preenchido(true);
      }
    );

    return () => unsubscribe();
  }, [db, plantaoAtual]);

  // Alerta de Leito (em tempo real) — agora lidos do PRONTUÁRIO do paciente
  // (pacientes/{docId}/alertas). O leito não guarda alerta: ele pertence ao CPF.
  useEffect(() => {
    let ativo = true;
    let unsub = null;
    setAlertasLeito([]);
    const cpfAlvo = cpfDigitos(currentPatient?.cpf);
    if (!cpfAlvo) { setPacienteDocId(''); return; }

    (async () => {
      try {
        const pac = await acharPacientePorCpf(cpfAlvo);
        if (!ativo) return;
        if (!pac?.id) { setPacienteDocId(''); return; }
        setPacienteDocId(pac.id);
        unsub = ouvirAlertasPaciente(pac.id, setAlertasLeito, (err) => {
          console.error('[SYS4U] Erro no listener de alertas do paciente:', err);
        });
      } catch (e) {
        console.error('[SYS4U] Falha ao carregar alertas do paciente:', e);
      }
    })();

    return () => { ativo = false; if (typeof unsub === 'function') unsub(); };
  }, [currentPatient?.cpf]);

  // ============================================================
  // HPP / Comorbidades — FONTE ÚNICA: pacientes/{docId}.hppComorbidades
  // `comorbidades` no leito passa a existir SÓ em memória (projeção).
  // ============================================================
  const hppServidorRef = useRef("");
  const hppPrimeiroSnapRef = useRef(true);

  useEffect(() => {
    hppServidorRef.current = "";
    hppPrimeiroSnapRef.current = true;
    if (!pacienteDocId) return;

    const aplicarLocal = (valor) => {
      setPatients((prev) => {
        const novos = [...prev];
        if (!novos[activeTab]) return prev;
        novos[activeTab] = { ...novos[activeTab], comorbidades: valor };
        patientsRef.current = novos;
        return novos;
      });
    };

    const unsub = ouvirHppPaciente(pacienteDocId, (valorServidor) => {
      const norm = (s) => String(s || "").trim();
      const v = norm(valorServidor);
      const localAtual = norm(patientsRef.current?.[activeTab]?.comorbidades);
      const ultimoAplicado = norm(hppServidorRef.current);
      const primeiro = hppPrimeiroSnapRef.current;
      hppPrimeiroSnapRef.current = false;

      if (primeiro) {
        // Primeiro snapshot: o servidor manda.
        hppServidorRef.current = v;
        if (v !== localAtual) aplicarLocal(v);
        return;
      }

      if (v === ultimoAplicado) return;

      // Médico digitando: estado local divergiu do último valor do servidor.
      if (localAtual && localAtual !== ultimoAplicado) {
        if (v === localAtual) hppServidorRef.current = v;
        return;
      }

      hppServidorRef.current = v;
      aplicarLocal(v);
    });

    return () => { if (typeof unsub === "function") unsub(); };
  }, [pacienteDocId, activeTab]);

  // ============================================================
  // MÉTRICAS ANTROPOMÉTRICAS — FONTE ÚNICA
  // pacientes/{docId}.metricasAntropometricas
  // ============================================================
  const metricasServidorRef = useRef([]);

  useEffect(() => {
    metricasServidorRef.current = [];

    const cpfAlvo = cpfDigitos(currentPatient?.cpf);
    if (!cpfAlvo) return;

    const pacienteAlvo = (patientsRef.current || [])[activeTab] || null;
    if (!pacienteAlvo) return;

    let ativo = true;
    let unsub = null;

    const aplicarLocal = (lista) => {
      setPatients((prev) => {
        const porCpf = prev.findIndex((pp) => pp && cpfDigitos(pp.cpf) === cpfAlvo);
        const idx = porCpf >= 0 ? porCpf : activeTab;
        if (!prev[idx]) return prev;
        const novos = [...prev];
        novos[idx] = { ...novos[idx], nutri: { ...(novos[idx].nutri || {}), historico_metricas: lista } };
        patientsRef.current = novos;
        return novos;
      });
    };

    (async () => {
      let docId = null;
      try {
        const pac = await acharPacientePorCpf(cpfAlvo);
        if (pac?.id && cpfDigitos(pac.cpf) === cpfAlvo) docId = pac.id;
      } catch (e) { console.warn("[MÉTRICAS] Falha ao resolver paciente:", e); }
      if (!ativo) return;

      if (!docId) {
        aplicarLocal(Array.isArray(pacienteAlvo.nutri?.historico_metricas)
          ? pacienteAlvo.nutri.historico_metricas : []);
        return;
      }

      unsub = ouvirMetricasAntropometricas(docId, (servidor) => {
        if (!ativo) return;
        if (JSON.stringify(servidor) === JSON.stringify(metricasServidorRef.current)) return;
        metricasServidorRef.current = servidor;
        aplicarLocal(servidor);
      });
    })();

    return () => {
      ativo = false;
      if (typeof unsub === "function") unsub();
    };
  }, [currentPatient?.cpf, activeTab]);

  // Efeito para buscar a fila de espera da UTI em tempo real
  useEffect(() => {
    if (!db) return;
    const q = query(
      collection(db, "fila_espera"),
      where("setorDestino", "==", "UTI"),
      where("status", "==", "aguardando")
    );

    return onSnapshot(q, (snap) => {
      const list = snap.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setWaitingList(list);
    });
  }, []);

  // Efeito para capturar dados vindos da Recepção assim que a tela carrega
  useEffect(() => {
    const incoming = location.state?.incomingPatient;

    if (incoming && !admissionData.nome) { // Se tem paciente vindo e o form está vazio
      console.log("Detectado paciente da recepção:", incoming);

      setAdmissionData({
        nome: incoming.nome || "",
        sexo: incoming.sexo || "",
        dataNascimento: incoming.dataNascimento || incoming.nascimento || "",
        origem: incoming.procedencia || incoming.origem || "",
        // Campos em branco para o médico preencher
        historia: "", exameGeral: "", diagAgudos: "", conduta: "",
        saps_comorbidades: [],
      });

      // Abre o modal automaticamente para facilitar a vida do médico
      setShowAdmissionModal(true);
    }
  }, [location.state, admissionData.nome]);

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

const custom = new Set(currentPatient.customGasometriaCols || []);
const uniqueGasoCols = [...custom].sort((a, b) => parseDateForSort(b) - parseDateForSort(a));

  // --- FUNÇÕES DE PERSISTÊNCIA ---
  const save = async (updatedPatient, logMsg = "Alteração no Prontuário") => {
    if (!db || !updatedPatient) return;
    console.log("[SAVE-TRACE]", { logMsg, stack: new Error().stack.split("\n")[2]?.trim() });
    // 🚦 FILA SERIALIZADA: se já há um save em voo, guarda só o mais recente
    // como pendente e retorna. Quando o atual terminar, ele executa o pendente.
    if (saveEmVooRef.current) {
      savePendenteRef.current = { updatedPatient, logMsg };
      return;
    }
    saveEmVooRef.current = true;

    // SUTURA DE SEGURANÇA: Esterilizando o payload
    const pacienteSeguro = JSON.parse(JSON.stringify(updatedPatient));
    const contagemNoInicio = editCountRef.current; // edições que existiam quando o save começou

    try {
    // Normalização do ID
    let idBruto = pacienteSeguro.id !== undefined ? pacienteSeguro.id : pacienteSeguro.leito;
    const apenasNumero = String(idBruto).replace(/bed_/g, "");
    let numeroFinal = apenasNumero;
    if (numeroFinal === "0") numeroFinal = "1";

    // 🛡️ GUARDA DE INTEGRIDADE: o `leito` do paciente tem de bater com o `id`.
    // Se não bater, o payload veio de uma cópia defasada de outro leito —
    // aborta a escrita para não contaminar o documento errado.
    const leitoPayload = Number(
      String(pacienteSeguro.leito !== undefined ? pacienteSeguro.leito : numeroFinal)
        .replace(/bed_/g, "")
        .replace(/\D/g, "")
    );
    const leitoDoId = Number(String(numeroFinal).replace(/\D/g, ""));
    if (
      Number.isFinite(leitoPayload) && leitoPayload > 0 &&
      Number.isFinite(leitoDoId) && leitoDoId > 0 &&
      leitoPayload !== leitoDoId
    ) {
      console.error("[SAVE-BLOQUEADO] Divergência id/leito no payload", {
        id: pacienteSeguro.id,
        leito: pacienteSeguro.leito,
        docIdDestino: `bed_${numeroFinal}`,
        nome: pacienteSeguro.nome,
        logMsg
      });
      saveEmVooRef.current = false;
      return;
    }

    const docId = `bed_${numeroFinal}`;

    // 📡 LEITURA ÚNICA DO SERVIDOR: uma fotografia usada pela trava de alta,
      // pela união do BH, pela nutrição e pelo cofre. Antes eram 3 getDoc no
      // mesmo documento; a trava de alta seria o quarto.
      let snapServidor = null;
      const lerDocServidor = async () => {
        if (snapServidor) return snapServidor;
        try { snapServidor = await getDoc(doc(db, "leitos_uti", docId)); }
        catch (e) { console.warn("[SYS4U] Leitura do servidor falhou no save:", e); }
        return snapServidor;
      }; 
      // Grava no Prontuário Físico (Leito Atual) — só os campos DEFINIDOS, com merge.
      // Paciente novo (admissão) pode não ter historico_bh/bh_previous ainda — incluir
      // essas chaves com valor undefined faz o Firestore rejeitar a escrita.
      const payloadBH = { ...pacienteSeguro };
      delete payloadBH.admissionData;
      delete payloadBH.admissaoMedica;
      delete payloadBH.historiaClinica;
      // 🏛️ HPP/Comorbidades: fonte única é pacientes/{docId}.hppComorbidades.
      // A cópia do leito é só projeção em memória — não volta para o Firestore.
      // Exceção: paciente sem CPF (não há ficha em "pacientes") — mantém a
      // cópia no leito para não perder o dado.
      if (String(pacienteSeguro.cpf || "").replace(/\D/g, "")) {
        delete payloadBH.comorbidades;
      }
      delete payloadBH.bh_previous;
      if (pacienteSeguro.bh !== undefined) {
        payloadBH.bh = pacienteSeguro.bh;
        if (pacienteSeguro.bh.vitals !== undefined) payloadBH.vitals = pacienteSeguro.bh.vitals;
      }
      ["neuro", "medical", "cardio", "gastro", "nutri", "enfermagem", "hd_acesso"].forEach(cat => {
        if (pacienteSeguro[cat] !== undefined) payloadBH[cat] = pacienteSeguro[cat];
      });
      
      // 🛡️ HISTÓRICO: mesma regra do bh_previous — o SAVE NÃO TEM AUTORIDADE.
      // O historico_bh é escrito exclusivamente pela função viradaBH (index.js).
      // Removemos do payload e NÃO mesclamos: qualquer merge a partir do estado
      // local reintroduziria registros já depurados (o bug da diarreia de 4 dias).
      delete payloadBH.historico_bh;

      // 🛡️ UNIÃO DO BH COM O SERVIDOR: impede que um estado obsoleto apague
      // horas/células gravadas por outra aba/dispositivo.
      if (payloadBH.bh && typeof payloadBH.bh === 'object') {
        try {
          const snapBH = await lerDocServidor();
          const bhServidor = snapBH && snapBH.exists() ? snapBH.data().bh : null;
          if (bhServidor && typeof bhServidor === 'object') {
            payloadBH.bh = unirMapasBH(payloadBH.bh, bhServidor);
            if (payloadBH.bh.vitals !== undefined) payloadBH.vitals = payloadBH.bh.vitals;
          }
          // 🛡️ TRAVA DE DATA DO BH — o SERVIDOR é a fonte única da verdade.
          // O front nunca deve regravar bh.date: se uma aba estava aberta na
          // virada diária, o estado local carrega a data antiga e o setDoc com
          // merge sobrescreve o "bh" inteiro (merge é por campo, não profundo).
          // Regra: bh.date do payload SEMPRE passa a ser o do servidor.
          if (bhServidor?.date) {
            if (payloadBH.bh?.date && payloadBH.bh.date !== bhServidor.date) {
              console.warn("[SYS4U] save(): bh.date local divergente — corrigido pelo servidor", {
                local: payloadBH.bh.date,
                servidor: bhServidor.date,
                docId
              });
            }
            payloadBH.bh = { ...(payloadBH.bh || {}), date: bhServidor.date };
          }
        } catch (e) { console.warn("[SYS4U] Não foi possível unir bh no save:", e); }
      }

      // 🛡️ NUTRIÇÃO: uma vez admitida, o `admitido:true` nunca pode ser rebaixado
      // por um save disparado de outro domínio com estado defasado.
      if (payloadBH.nutri && typeof payloadBH.nutri === 'object') {
        let nutriServidor = null;
        try {
          const snapNutri = await lerDocServidor();
          nutriServidor = snapNutri && snapNutri.exists() ? snapNutri.data().nutri : null;

          if (nutriServidor && nutriServidor.admitido === true && payloadBH.nutri.admitido !== true) {
            payloadBH.nutri = { ...payloadBH.nutri, admitido: true };
          }

          // 🏛️ MÉTRICAS ANTROPOMÉTRICAS: a fonte única é
          // pacientes/{docId}.metricasAntropometricas (prontuário permanente).
          // A cópia em nutri.historico_metricas é só projeção em memória —
          // nunca volta para o Firestore.
          // Paciente sem CPF não tem ficha em "pacientes": nesse caso a cópia
          // no leito continua sendo gravada, como antes.
          if (String(pacienteSeguro.cpf || '').replace(/\D/g, '')) {
            payloadBH.nutri = { ...payloadBH.nutri };
            delete payloadBH.nutri.historico_metricas;
          }
        } catch (e) { console.warn("[SYS4U] Não foi possível preservar nutrição:", e); }
      }

      if (payloadBH.admissaoNutricao) {
        try {
          const snapCofre = await lerDocServidor();
          const cofreServidor = snapCofre && snapCofre.exists() ? snapCofre.data().admissaoNutricao : null;
          if (cofreServidor && typeof cofreServidor === 'object' && Object.keys(cofreServidor).length > 0) {
            // Cofre já existe no servidor → preserva (é imutável)
            payloadBH.admissaoNutricao = cofreServidor;
          }
        } catch (e) { console.warn("[SYS4U] Não foi possível preservar o cofre nutricional:", e); }
      }

      // 🛡️ PHYSIO: `merge:true` é RASO — o objeto `physio` inteiro substitui o
      // do servidor. Sem esta união, um save de outro domínio (gasometria, blur,
      // enfermagem) com physio defasado APAGA o mapa ventilatório.
      // Regra: se o payload NÃO trouxe a chave, herda do servidor. Se trouxe
      // (inclusive array vazio, para exclusão explícita), o payload manda.
      if (payloadBH.physio && typeof payloadBH.physio === 'object') {
        try {
          const snapPh = await lerDocServidor();
          const physioServidor = snapPh && snapPh.exists() ? snapPh.data().physio : null;
          if (physioServidor && typeof physioServidor === 'object') {
            Object.keys(physioServidor).forEach((k) => {
              if (payloadBH.physio[k] === undefined) payloadBH.physio[k] = physioServidor[k];
            });
            // vmFlowsheet é o caso crítico: array de colunas do mapa ventilatório
            if (!Array.isArray(payloadBH.physio.vmFlowsheet) && Array.isArray(physioServidor.vmFlowsheet)) {
              payloadBH.physio.vmFlowsheet = physioServidor.vmFlowsheet;
            }
          }
        } catch (e) { console.warn("[SYS4U] Não foi possível preservar physio:", e); }
      }

      // 🛡️ GASOMETRIA: mesma lógica, por COLUNA.
      // A exclusão de coluna usa deleteField() direto no servidor, então herdar
      // colunas ausentes do payload não ressuscita coluna excluída.
      if (payloadBH.gasometriaHistory && typeof payloadBH.gasometriaHistory === 'object') {
        try {
          const snapGaso = await lerDocServidor();
          const gasoServidor = snapGaso && snapGaso.exists() ? snapGaso.data().gasometriaHistory : null;
          if (gasoServidor && typeof gasoServidor === 'object') {
            Object.keys(gasoServidor).forEach((col) => {
              if (payloadBH.gasometriaHistory[col] === undefined) {
                payloadBH.gasometriaHistory[col] = gasoServidor[col];
              }
            });
          }
        } catch (e) { console.warn("[SYS4U] Não foi possível preservar gasometria:", e); }
      }

      // 🛡️ SANEAMENTO FINAL: remove qualquer chave com valor `undefined`.
      // O Firestore rejeita `undefined` e derruba o write inteiro —
      // o que fazia a UI reverter e "perder" dados (gasometria, admissão etc.).
      // Esta passagem não altera nenhum valor válido, apenas descarta
      // chaves indefinidas antes da gravação.
      Object.keys(payloadBH).forEach((chave) => {
        if (payloadBH[chave] === undefined) delete payloadBH[chave];
      });

      // 🪦 TRAVA DE RESSURREIÇÃO
      const snapAlta = await lerDocServidor();
      if (snapAlta && snapAlta.exists()) {
        const dadosServidor = snapAlta.data() || {};
        const altaServidor = dadosServidor.altaEm || null;
        const altaPayload = payloadBH.altaEm || null;
        if (altaServidor && altaServidor !== altaPayload) {
          console.warn("[SAVE-BLOQUEADO] Leito com alta registrada — escrita descartada", {
            docId, altaServidor, altaPayload,
            nomeNoPayload: payloadBH.nome, logMsg
          });
          if (editCountRef.current === contagemNoInicio) localEditRef.current = false;
          return;   // o finally libera saveEmVooRef e processa o pendente
        }
      }

      // =========================================================
      // 🛡️ TRAVA DE IDENTIDADE — o SERVIDOR é o dono do ocupante
      // Uma aba/dispositivo com estado de um ocupante anterior não
      // pode gravar por cima do paciente atual. Quem admite, transfere
      // ou dá alta troca o ocupante por setDoc direto — nunca por aqui.
      // =========================================================
      if (snapAlta && snapAlta.exists()) {
        const sd = snapAlta.data() || {};
        const norm = (v) => String(v ?? "").trim().toUpperCase();

        const idServ  = String(sd.idInternacao || "");
        const idPay   = String(payloadBH.idInternacao || "");
        const cpfServ = String(sd.cpf || "").replace(/\D/g, "");
        const cpfPay  = String(payloadBH.cpf || "").replace(/\D/g, "");
        const nomeServ = norm(sd.nome);
        const nomePay  = norm(payloadBH.nome);

        let motivo = "";
        if (idServ && idPay && idServ !== idPay) {
          motivo = `idInternacao do payload (${idPay}) ≠ servidor (${idServ})`;
        } else if (idServ && !idPay) {
          motivo = `payload sem idInternacao com servidor em ${idServ}`;
        } else if (cpfServ && cpfPay && cpfServ !== cpfPay) {
          motivo = `cpf do payload (${cpfPay}) ≠ servidor (${cpfServ})`;
        } else if (nomeServ && nomePay && nomeServ !== nomePay) {
          motivo = `nome do payload ("${nomePay}") ≠ servidor ("${nomeServ}")`;
        } else if (!nomeServ && !cpfServ && nomePay) {
          // Leito vazio no servidor: só passa se for admissão recém-registrada
          // (handleFinalizeAdmission chama save() antes do setDoc da identidade).
          const reg = payloadBH?.admissaoMedica?.dataRegistroAdmissao;
          const idadeMs = reg ? Date.now() - new Date(reg).getTime() : Infinity;
          if (!(idadeMs >= 0 && idadeMs < 15 * 60 * 1000)) {
            motivo = "leito vazio no servidor — payload de ocupante anterior";
          }
        }

        if (motivo) {
          console.error("[SAVE-BLOQUEADO] Identidade divergente — escrita descartada", {
            docId, motivo,
            nomeNoPayload: payloadBH.nome, cpfNoPayload: payloadBH.cpf,
            nomeNoServidor: sd.nome, cpfNoServidor: sd.cpf,
            logMsg
          });
          if (editCountRef.current === contagemNoInicio) localEditRef.current = false;
          return;   // o finally libera saveEmVooRef e processa o pendente
        }
      }

      // Não envia bh.date — o valor do servidor já foi aplicado acima.
      // Sem isto, qualquer corrida entre abas ressuscita a data antiga.
      auditarEscrita("save()", docId, payloadBH, { merge: true });
      await setDoc(doc(db, "leitos_uti", docId), payloadBH, { merge: true });
      // 🔓 Destrava APÓS o commit com uma margem de segurança.
      // Liberar imediatamente abre janela para um snapshot antigo (de outro
      // write em voo) sobrescrever o que o usuário acabou de digitar.
      if (localEditTimeoutRef.current) clearTimeout(localEditTimeoutRef.current);
      localEditTimeoutRef.current = setTimeout(() => {
        if (editCountRef.current === contagemNoInicio) {
          localEditRef.current = false;
        }
      }, 1500);   // 1,5s de carência: tempo para o snapshot deste save chegar   
      
      // =========================================================
      // 🚨 O PULO DO GATO: ESPELHAMENTO GLOBAL DE CULTURAS (CCIH)
      // =========================================================
      if (pacienteSeguro.culturas && Array.isArray(pacienteSeguro.culturas.lista)) {
        pacienteSeguro.culturas.lista.forEach(async (cultura) => {
           // Grava apenas culturas reais que possuam ID
           if (cultura.id && cultura.tipo) {
             const culturaGlobal = {
               ...cultura,
               pacienteId: pacienteSeguro.id || docId,
               pacienteNome: pacienteSeguro.nome || "Desconhecido",
               leito: numeroFinal
             };
             // Grava na coleção 'imortal' da CCIH (nunca apagada na alta)
             await setDoc(doc(db, "culturas_globais", cultura.id), culturaGlobal, { merge: true });
           }
        });
      }

      // =========================================================
      // 🗺️ ORIGEM DA INTERNAÇÃO (MAPA EPIDEMIOLÓGICO)
      // =========================================================
      if (pacienteSeguro.idInternacao) {
        await setDoc(doc(db, "origens_internacao", pacienteSeguro.idInternacao), {
          nomePaciente: pacienteSeguro.nome || "",
          origem: pacienteSeguro.procedencia || "",
          dataInternacao: pacienteSeguro.dataInternacao || "",
          status: pacienteSeguro.statusInternacao || "Ativo",
          pacienteId: pacienteSeguro.id || docId,
          idInternacao: pacienteSeguro.idInternacao,
          ultimaAtualizacao: new Date().toISOString()
        }, { merge: true });
      }

      console.log(`[AUDITORIA]: ${logMsg} no documento ${docId}`);

      // Libera a trava SOMENTE se nada novo foi digitado durante o save.
      // Se o usuário seguiu digitando, mantém travado e o próximo save libera.
      if (editCountRef.current === contagemNoInicio) {
        localEditRef.current = false;
      }
    } catch (err) { 
      console.error("Erro fatal ao salvar no Firebase:", err);
      if (editCountRef.current === contagemNoInicio) {
        localEditRef.current = false;
      }
      alert("Aviso: Ocorreu um erro ao gravar na nuvem. Verifique o console e tente novamente.");
    } finally {
      saveEmVooRef.current = false;
      const pendente = savePendenteRef.current;
      savePendenteRef.current = null;
      if (pendente) {
        const idPendente = pendente.updatedPatient?.id;
        const refAtual = (patientsRef.current || []).find(
          (p) => p && p.id === idPendente
        );

        // 🛡️ TRAVA DE OCUPANTE: `id` é só o número do leito (bed_N) — o mesmo
        // para qualquer paciente que passe por ali. Se o save enfileirado for
        // de outro ocupante (troca/alta/admissão no meio do caminho), o merge
        // abaixo misturaria dois pacientes num único payload. Descarta.
        const normTxt = (v) => String(v ?? "").trim().toUpperCase();
        const mesmaInternacao = (a, b) => {
          const ia = String(a?.idInternacao || "");
          const ib = String(b?.idInternacao || "");
          if (ia && ib) return ia === ib;
          const ca = String(a?.cpf || "").replace(/\D/g, "");
          const cb = String(b?.cpf || "").replace(/\D/g, "");
          if (ca && cb) return ca === cb;
          const na = normTxt(a?.nome), nb = normTxt(b?.nome);
          if (na && nb) return na === nb;
          return true;   // sem identidade nos dois: mantém o comportamento antigo
        };

        if (refAtual && !mesmaInternacao(refAtual, pendente.updatedPatient)) {
          console.warn("[SAVE-PENDENTE-DESCARTADO] Pendente é de outro ocupante do leito", {
            idPendente,
            refNome: refAtual?.nome,
            pendenteNome: pendente.updatedPatient?.nome,
            refIdInternacao: refAtual?.idInternacao,
            pendenteIdInternacao: pendente.updatedPatient?.idInternacao,
            logMsg: pendente.logMsg,
          });
        } else {
          // O PENDENTE MANDA: foi enfileirado DEPOIS e carrega a intenção mais
          // recente. O ref só completa o que o pendente não trouxe.
          const payloadAtualizado = refAtual
            ? {
                ...JSON.parse(JSON.stringify(refAtual)),
                ...JSON.parse(JSON.stringify(pendente.updatedPatient)),
              }
            : pendente.updatedPatient;

          // ⚠️ `usarRef` foi eliminado nesta versão — qualquer referência a ele
          // aqui derrubava o finally com ReferenceError e o pendente era perdido.
          console.log("[SAVE-PENDENTE]", {
            idPendente,
            origem: refAtual ? "merge ref + pendente" : "payload original",
            logMsg: pendente.logMsg,
          });

          save(payloadAtualizado, pendente.logMsg);
        }
      }
    }
  };

  const salvarHistoriaClinica = (valor) => {
    if (!db) return;
    let idBruto = currentPatient?.id !== undefined ? currentPatient.id : currentPatient?.leito;
    const apenasNumero = String(idBruto).replace(/bed_/g, "");
    const numeroFinal = apenasNumero === "0" ? "1" : apenasNumero;
    const docId = `bed_${numeroFinal}`;
    setDoc(doc(db, "leitos_uti", docId), { historiaClinica: valor }, { merge: true })
      .catch(err => console.warn("[SYS4U] Erro ao salvar história clínica:", err));
  };

  // 🛡️ Limpa COMPLETAMENTE um leito no Firestore (substitui o documento inteiro, SEM merge)
  const limparLeito = async (index, objetoVazio) => {
    const empty = objetoVazio || defaultPatient(index);
    empty.id = `bed_${index + 1}`;   // ← id canônico (string), nunca o índice
    empty.leito = index + 1;
    empty.cpf = "";
    empty.nome = "";
    empty.dataInternacao = "";
    await setDoc(doc(db, "leitos_uti", `bed_${index + 1}`), empty);
    return empty;
  };

  const cargoParaCategoriaModulo = (cargo) => {
    const mapa = {
      'Médico': 'medicoPlantonista', 'RT Médico': 'medicoRotina', 'Desenvolvedor': 'medicoRotina',
      'Enfermeiro': 'enfermeiroPlantonista', 'Gerente de Enfermagem': 'enfermeiroPlantonista',
      'Téc. em Enf.': 'tecnicoEnfermagem',
      'Nutricionista': 'nutricionista',
      'Fisioterapeuta': 'fisioterapeutaPlantonista', 'RT da Fisioterapia': 'fisioterapeutaPlantonista'
    };
    return mapa[cargo] || null;
  };

  // ===== METAS: PERSISTÊNCIA DEDICADA (por paciente E por dia) =====
  const metasCacheRef = useRef({});      // `${pacienteId}|${dia}` -> metas
  const metasPendentesRef = useRef({});  // `${pacienteId}|${dia}` -> { json, expiraEm }

  const docIdDoPaciente = (pacienteId) => {
    const limpo = normalizarIdLeito(pacienteId);
    if (!/^\d+$/.test(limpo) || limpo === '0') {
      console.error('[BED0-TRAP] id inválido recebido em salvarMetasDia:', pacienteId,
        '\n', new Error().stack);
      return 'bed_1';   // não grava em bed_0; cai no leito 1 só para não derrubar a sessão
    }
    return `bed_${limpo}`;
  };

  const salvarMetasDia = async (pacienteId, listaMetas, dia = dataISO) => {
    const metas = Array.isArray(listaMetas) ? listaMetas : [];
    const chave = chaveMetasDia(pacienteId, dia);

    // Derivado da própria lista: toda origem automática rejeitada entra em
    // metasRejeitadas. Cobre QUALQUER caminho de rejeição (VisitaMultiTab,
    // OverviewTab, useMetasDia) sem duplicar código. Com merge:true as chaves
    // já gravadas são preservadas — nunca apaga rejeição anterior.
    const rejeitadasNovas = {};
    metas.forEach(m => {
      if (m?.status === 'rejeitada' && m.origem && m.origem.startsWith('auto_')) {
        rejeitadasNovas[m.origem] = dia;
      }
    });
    const temRejeitadas = Object.keys(rejeitadasNovas).length > 0;

    metasCacheRef.current[chave] = metas;
    metasPendentesRef.current[chave] = { json: JSON.stringify(metas), expiraEm: Date.now() + 10000 };

    editCountRef.current += 1;
    localEditRef.current = true;
    scheduleLocalEditRelease();

    try {
      await setDoc(
        doc(db, "leitos_uti", docIdDoPaciente(pacienteId)),
        {
          visita: {
            [dia]: {
              metas,
              ...(temRejeitadas ? { metasRejeitadas: rejeitadasNovas } : {})
            }
          }
        },
        { merge: true }
      );
    } catch (e) {
      console.error("[SYS4U] Falha ao gravar metas:", e, { pacienteId, dia });
      delete metasPendentesRef.current[chave];
      alert("Não foi possível gravar as metas. Verifique a conexão.");
    }
  };

  // Normaliza "bed_3", "3" e 3 para o mesmo valor — permite casar id com leito.
  const normalizarIdLeito = (v) => String(v ?? '').replace(/bed_/gi, '').trim();

  // Chave única de cache/pendência de metas — sempre com o id CANÔNICO
  // (sem "bed_"). É a mesma chave lida pelo listener dedicado.
  const chaveMetasDia = (id, dia) => `${String(id ?? '').replace(/bed_/gi, '').trim()}|${dia}`;

  // Aplica o updater em QUALQUER dia (hoje ou ontem), atualizando estado e banco.
  // Regra de ouro: se o updater devolver a MESMA lista (nada mudou), NÃO escreve.
  const atualizarMetasDiaPaciente = (pacienteId, dia, updater) => {
    const alvo = normalizarIdLeito(pacienteId);
    const lista = patientsRef.current || [];

    const paciente = lista.find(p => p && (
      normalizarIdLeito(p.id) === alvo ||
      normalizarIdLeito(p.leito) === alvo
    ));

    if (!paciente) {
      console.warn("[SYS4U] Paciente não encontrado para atualizar metas:", pacienteId,
        "| ids no ref:", lista.map(p => p?.id ?? p?.leito));
      return;
    }

    // ─── ID CANÔNICO DO LEITO ───────────────────────────────────────
    // `paciente.id` pode ser 0 (número): é o registro-padrão de
    // defaultPatient(i), carregado antes do snapshot do Firestore.
    // Nunca gravar nele: gerava "bed_0" e a chave "0|dia" (que não casa
    // com "1|dia" do listener anti-eco).
    const idValido = (v) => {
      const n = normalizarIdLeito(v);
      return /^\d+$/.test(n) && n !== '0' ? n : null;
    };

    const idDoLeito = idValido(paciente.leito) || idValido(paciente.id) || idValido(pacienteId);

    // Placeholder (id sem número de leito válido) → ignora. Quando o
    // snapshot chegar, o paciente real (id: "bed_1") dispara de novo.
    if (!idDoLeito || idValido(paciente.id) === null) {
      console.warn('[SYS4U] Registro-padrão sem id de leito — metas ignoradas até o snapshot:', {
        pacienteId, id: paciente.id, leito: paciente.leito
      });
      return;
    }

    const chave = chaveMetasDia(idDoLeito, dia);
    const atuais = metasCacheRef.current[chave]
      ?? paciente.visita?.[dia]?.metas
      ?? [];

    const novasMetas = typeof updater === 'function' ? updater(atuais) : updater;

    if (novasMetas === atuais) return;

    metasCacheRef.current[chave] = novasMetas;

    setPatients(prev => prev.map(p => {
      if (!p) return p;
      const bate = normalizarIdLeito(p.leito) === idDoLeito || normalizarIdLeito(p.id) === idDoLeito;
      if (!bate) return p;
      const visita = p.visita || {};
      return {
        ...p,
        visita: { ...visita, [dia]: { ...(visita[dia] || {}), metas: novasMetas } }
      };
    }));

    salvarMetasDia(idDoLeito, novasMetas, dia);
  };

  // Atalho para o dia de hoje — mantém a assinatura que o useMetasDia já usa.
  const atualizarMetasPaciente = (pacienteId, updater) =>
    atualizarMetasDiaPaciente(pacienteId, dataISO, updater);

  // Publica o gravador para componentes que não recebem props do ModuloUTI.
  // Roda a cada render de propósito: a closure precisa carregar o estado fresco.
  useEffect(() => {
    registrarGravadorMetas(atualizarMetasDiaPaciente);
    return () => registrarGravadorMetas(null);
  }, [atualizarMetasDiaPaciente]);

  // CONFIRMAR meta de um paciente
  const confirmarMetaPaciente = (pacienteId, id) => {
    atualizarMetasPaciente(pacienteId, metas => metas.map(m =>
      m.id === id ? {
        ...m,
        status: 'pendente',
        confirmadoPor: userProfile?.nome || 'Equipe',
        dataConfirmacao: dataISO
      } : m
    ));
  };

  // CANCELAR meta de um paciente
  const cancelarMetaPaciente = (pacienteId, id, justificativa) => {
    atualizarMetasPaciente(pacienteId, metas => metas.map(m =>
      m.id === id ? {
        ...m,
        status: 'cancelado',
        dataCancelamento: dataISO,
        canceladoPor: userProfile?.nome || 'Equipe',
        justificativaCancelamento: justificativa || 'Cancelada no Painel de Metas'
      } : m
    ));
  };

  // MARCAR REALIZADO de um paciente
  const marcarRealizadoPaciente = (pacienteId, id) => {
    atualizarMetasPaciente(pacienteId, metas => metas.map(m =>
      m.id === id ? {
        ...m,
        status: 'realizado',
        dataRealizado: dataISO,
        marcadoPor: userProfile?.nome || 'Equipe',
        marcadoEm: new Date().toISOString()
      } : m
    ));
  };

  // REJEITAR meta de um paciente (para o botão de rejeitar no modal)
  const rejeitarMetaPaciente = (pacienteId, id, justificativa) => {
    atualizarMetasPaciente(pacienteId, metas => metas.map(m => {
      if (m.id !== id) return m;
      const ehAutomatica = (m.origem || '').startsWith('auto_');
      return {
        ...m,
        status: ehAutomatica ? 'rejeitada' : 'cancelado',
        dataCancelamento: dataISO,
        canceladoPor: userProfile?.nome || 'Equipe',
        justificativaCancelamento: justificativa
          ? `Rejeitada: ${justificativa}`
          : (ehAutomatica ? 'Rejeitada (meta automática)' : 'Rejeitada pela equipe médica')
      };
    }));
  };

  // Permissões — wrappers sobre o util compartilhado
  const podeConfirmarMeta = (meta) => podeConfirmarMetaUtil(meta, userProfile);
  const podeManipularMeta = (meta) => podeManipularMetaUtil(meta, userProfile);

  const updateNested = (categoria, campo, valor) => {
    // MARCA EDIÇÃO LOCAL: impede o listener unificado de sobrescrever a digitação
    editCountRef.current += 1;
    localEditRef.current = true;
    scheduleLocalEditRelease();

    // Helper interno: aplica o campo + as sincronizações Shiley <-> Hemodiálise
    // em uma cópia do paciente. É a ÚNICA fonte da lógica de atualização.
    const aplicar = (pac) => {
      const alvo = JSON.parse(JSON.stringify(pac || {}));
      if (!alvo[categoria]) alvo[categoria] = {};
      alvo[categoria][campo] = valor;

      // Garante que campo vazio seja gravado como string vazia (não removido
      // pelo JSON.stringify), senão o merge:true do Firestore mantém o valor antigo.
      if (valor === undefined || valor === null) {
        alvo[categoria][campo] = "";
      }

      // 🔄 SINCRONIZAÇÃO DE MÃO DUPLA (SHILEY <-> HEMODIÁLISE)

      // 1. Sincroniza a Data de Inserção
      if (categoria === "enfermagem" && campo === "shileyData") {
        if (!alvo["hd_acesso"]) alvo["hd_acesso"] = {};
        alvo["hd_acesso"]["insercao"] = valor;
      } else if (categoria === "hd_acesso" && campo === "insercao") {
        if (!alvo["enfermagem"]) alvo["enfermagem"] = {};
        alvo["enfermagem"]["shileyData"] = valor;
      }

      // 2. Sincroniza o Local do Catéter
      if (categoria === "enfermagem" && campo === "shileyLocal") {
        if (!alvo["hd_acesso"]) alvo["hd_acesso"] = {};
        alvo["hd_acesso"]["cateter_local"] = valor;
      } else if (categoria === "hd_acesso" && campo === "cateter_local") {
        if (!alvo["enfermagem"]) alvo["enfermagem"] = {};
        alvo["enfermagem"]["shileyLocal"] = valor;
      }

      return alvo;
    };

    // 1. Base SÍNCRONA a partir do REF (fonte do que vai ser persistido).
    //    Atualizado na hora → o save()/handleBlurSave subsequente lê o dado NOVO.
    const base = aplicar(patientsRef.current[activeTab]);
    patientsRef.current[activeTab] = base;

    // 2. Estado: parte do `base` (que já contém TODAS as edições encadeadas
    //    desde o ref), nunca do `prev` — evita perder edições rápidas em
    //    sequência quando o React agrupa os setPatients em batch.
    setPatients(prev => {
      const novosPacientes = [...prev];
      novosPacientes[activeTab] = base;             // base é cumulativo
      patientsRef.current[activeTab] = base;        // ref = base (consistente)
      return novosPacientes;
    });

    // 🔒 ISOLAMENTO DE DOMÍNIO NO SAVE:
    // Um save disparado por "neuro", "cardio", "physio" etc. NÃO deve carregar
    // o conteúdo do BH — o bh do ref pode estar defasado e, pela regra de
    // precedência local do unirMapasBH, apagaria células já gravadas no servidor.
    // Só o próprio domínio "bh" (e o "sumario"/"alta", que reconstroem tudo)
    // têm autoridade para reescrever o conteúdo do BH.
    const DOMINIOS_COM_AUTORIDADE_BH = ["bh", "bh_previous", "sumario", "alta"];
    const savePayload = JSON.parse(JSON.stringify(base));
    if (!DOMINIOS_COM_AUTORIDADE_BH.includes(categoria)) {
      delete savePayload.bh;
      delete savePayload.vitals;
      delete savePayload.bh_previous;
    }

    // 3. SAVE FORA DO setPatients: roda UMA vez por chamada (não duplica no StrictMode)
    if (savePayload && typeof save === "function") {
      save(savePayload, `Atualização Automática: ${categoria} > ${campo}`);
    }
  };

  const updateP = (field, value) => {
    editCountRef.current += 1;
    localEditRef.current = true;
    scheduleLocalEditRelease();

    // Funcional: dois updates no mesmo tick não se perdem.
    setPatients(prev => {
      const atual = prev[activeTab];
      if (!atual) return prev;
      const copia = [...prev];
      copia[activeTab] = { ...atual, [field]: value };
      return copia;
    });
  };

  // Merge por DIA dentro de visita — nunca reconstrói `visita` a partir de uma
  // cópia do render. É o que impede um clique de apagar o do anterior.
  const updatePVisitaDia = (dia, patch) => {
    editCountRef.current += 1;
    localEditRef.current = true;
    scheduleLocalEditRelease();

    setPatients(prev => {
      const atual = prev[activeTab];
      if (!atual) return prev;
      const copia = [...prev];
      const visita = atual.visita || {};
      copia[activeTab] = {
        ...atual,
        visita: {
          ...visita,
          [dia]: { ...(visita[dia] || {}), ...patch }
        }
      };
      return copia;
    });
  };

  // Função disparada ao clicar no "Admitir" do leito vazio.
  // Recebe o NÚMERO do leito (1-based) e converte para o ÍNDICE do array (0-based).
  const handleOpenQueue = (numeroLeito) => {
    const numero = Number(numeroLeito);
    if (isNaN(numero) || numero < 1) {
      console.error("[SYS4U] handleOpenQueue recebeu leito inválido:", numeroLeito);
      return;
    }
    setSelectedBedForAdmission(numero - 1);
    setShowQueueModal(true);
  };

  // Função que efetiva a internação (tira da fila e põe no leito)
  const bindPatientToBed = async (patientFromQueue) => {
    try {
      // selectedBedForAdmission JÁ é o índice 0-based (normalizado no handleOpenQueue).
      // NÃO subtrair 1 novamente.
      const bedIndex = Number(selectedBedForAdmission);
      if (!Number.isInteger(bedIndex) || bedIndex < 0) {
        return alert("Selecione um leito antes de vincular o paciente.");
      }
      const numeroLeito = bedIndex + 1;
      const docId = `bed_${numeroLeito}`;

      // 🛡️ GUARDA DE OCUPAÇÃO: nunca sobrescrever um leito ocupado
      const snapAlvo = await getDoc(doc(db, "leitos_uti", docId));
      if (snapAlvo.exists()) {
        const ocupante = snapAlvo.data();
        const nomeOcupante = (ocupante?.nome || "").trim();
        if (nomeOcupante) {
          const confirmar = window.confirm(
            `⚠️ O Leito ${numeroLeito} já está ocupado por: ${nomeOcupante}.\n\n` +
            `Deseja SOBRESCREVER? Esta ação apaga o registro atual do leito.`
          );
          if (!confirmar) return;
        }
      }

      const newPatientRecord = {
        ...defaultPatient(bedIndex),
        id: docId,
        nome: patientFromQueue.nome,
        cpf: patientFromQueue.cpf,
        dataNascimento: patientFromQueue.dataNascimento,
        sexo: patientFromQueue.sexo,
        dataInternacao: getManausDateStr(),
        // 🔑 ZERA A IDENTIDADE DA INTERNAÇÃO: o `merge: true` herdaria o
        // idInternacao do ocupante anterior, e a trava de identidade do save()
        // barraria a admissão do paciente novo. Vazio → handleFinalizeAdmission
        // gera o novo (`if (!r.idInternacao) ...`).
        idInternacao: "",
        // 🔑 E o ISO também, senão o leito carrega a data/hora do ocupante antigo.
        dataInternacaoISO: new Date().toISOString(),
        procedencia: patientFromQueue.origem || "Recepção",
        statusInternacao: "Aguardando Admissão Médica",
        // 🪦 ZERA O TOMBSTONE: sem estas três linhas, o `merge: true` preserva
        // o carimbo de alta do ocupante anterior e o save() recusa o paciente novo.
        altaEm: null,
        altaDesfecho: null,
        ultimoPaciente: null,
        enfermagem: {
          ...defaultPatient(bedIndex).enfermagem,
          bradenResult: "",
          morseResult: "",
          nrsResult: ""
        },
        saps3: {
          ...defaultPatient(bedIndex).saps3,
          score: "",
          lockedProb: "",
          comorbidades: []
        }
      };

      // 🔒 Trava de edição local — impede o listener de apagar o vínculo
      // antes de o snapshot do servidor refletir o write.
      editCountRef.current += 1;
      localEditRef.current = true;
      scheduleLocalEditRelease();

      // 1) Firestore
      await setDoc(doc(db, "leitos_uti", docId), newPatientRecord, { merge: true });

      // 2) Estado + REF síncrono (evita "leito vazio" até o snapshot chegar)
      patientsRef.current[bedIndex] = newPatientRecord;
      setPatients(prev => {
        const novos = [...prev];
        novos[bedIndex] = newPatientRecord;
        patientsRef.current[bedIndex] = newPatientRecord;
        return novos;
      });

      // 3) Fila de espera
      await updateDoc(doc(db, "fila_espera", patientFromQueue.id), {
        status: "internado",
        leitoAtribuido: numeroLeito,
        dataInternada: serverTimestamp()
      });

      // 4) Auditoria
      if (typeof registrarLogAuditoria === "function") {
        registrarLogAuditoria(
          "VINCULAÇÃO DE LEITO / ADMISSÃO",
          `Paciente puxado da fila de espera. Procedência: ${patientFromQueue.origem || "Não informada"}.`,
          `Leito ${numeroLeito}`,
          patientFromQueue.nome
        );
      }

      setShowQueueModal(false);
      setSelectedBedForAdmission(null);   // limpa após uso
      alert(`${patientFromQueue.nome} foi vinculado ao Leito ${numeroLeito}.`);

    } catch (error) {
      console.error("Erro na internação:", error);
      alert("Falha ao vincular paciente ao leito.");
    }
  };

  const toggleSAPSComorbidade = (c) => {
    setAdmissionData((prev) => {
      const arr = prev.saps_comorbidades || [];
      return arr.includes(c)
        ? { ...prev, saps_comorbidades: arr.filter((i) => i !== c) }
        : { ...prev, saps_comorbidades: [...arr, c] };
    });
  };

  const getAdmissionData = (p) => {
    // 1. Tenta buscar dados salvos explicitamente na admissão médica
    // 2. Se não houver, tenta buscar o primeiro registro do histórico de SSVV
    // 3. Como último recurso, usa os dados atuais (mas avisa o usuário)

    const admissionVitals = p.medical?.vitalsAtAdmission || {};
    const hasAdmissionData = Object.keys(admissionVitals).length > 0;

    return {
      temp: admissionVitals.temp || p.admissaoTemp || 36,
      fc: admissionVitals.fc || p.admissaoFC || 80,
      pas: admissionVitals.pas || p.admissaoPAS || 120,
      pam: admissionVitals.pam || p.admissaoPAM || 80,
      spo2: admissionVitals.spo2 || p.admissaoSpO2 || 95,
      isFallback: !hasAdmissionData
    };
  };

  // Adiciona um alerta no prontuário do paciente
  const handleAddAlerta = async () => {
    const texto = novoAlertaTexto.trim();
    if (!texto) return;
    if (!pacienteDocId) {
      alert('Paciente sem ficha cadastral: CPF não encontrado em "pacientes".');
      return;
    }
    setSalvandoAlerta(true);
    try {
      await adicionarAlertaPaciente({ pacienteDocId, texto, userProfile, origem: 'uti' });
      setNovoAlertaTexto('');
    } catch (err) {
      console.error('Erro ao salvar alerta:', err);
    } finally {
      setSalvandoAlerta(false);
    }
  };

  const handleResolverAlerta = async (alertaId) => {
    if (!pacienteDocId) return;
    try {
      await resolverAlertaPaciente(pacienteDocId, alertaId, userProfile);
    } catch (err) {
      console.error('Erro ao resolver alerta:', err);
    }
  };

  const pacientesInternados = patients.filter(p => p.nome && p.nome.trim() !== '');

  const imprimirGasometria = () => {
    const hoje = new Date();
    const dataBR = `${String(hoje.getDate()).padStart(2, '0')}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${hoje.getFullYear()}`;

    // Filtra apenas os pacientes marcados no modal, preservando a ordem da lista
    const selecionados = modalGasometria.selecionados || [];
    const pacientesFiltrados = pacientesInternados.filter(p => selecionados.includes(p.id));

    if (pacientesFiltrados.length === 0) {
      alert('Selecione ao menos um paciente para imprimir a solicitação.');
      return;
    }

    const pacientesLista = pacientesFiltrados
      .map(p => `<li>${p.nome} - Leito ${p.leito}</li>`)
      .join('');

    const conteudoHTML = `
      <!DOCTYPE html>
      <html>
        <head>
          <meta charset="utf-8" />
          <title>Solicitação de Cartuchos de Gasometria</title>
          <style>
            body { font-family: Arial, sans-serif; color: #111; margin: 40px; }
            .cabecalho { text-align: center; font-weight: bold; line-height: 1.6; margin-bottom: 40px; }
            .solicitacao { margin-bottom: 30px; font-size: 15px; line-height: 1.5; }
            .titulo-lista { font-weight: bold; margin-bottom: 10px; }
            ul { list-style: none; padding: 0; }
            ul li { padding: 5px 0; border-bottom: 1px dotted #ccc; font-size: 14px; }
            .data { margin-top: 60px; text-align: right; font-size: 14px; }
          </style>
        </head>
        <body>
          <div class="cabecalho">
            <div>PREFEITURA DO MUNICÍPIO DE ARIQUEMES</div>
            <div>SECRETARIA MUNICIPAL DE SAÚDE</div>
            <div>UTI – HOSPITAL MUNICIPAL DE ARIQUEMES</div>
          </div>
          <div class="solicitacao">
            Solicito "${modalGasometria.cartuchos}" cartuchos de gasometria, sendo "${modalGasometria.cartuchosLactato}" cartuchos com lactato para os pacientes internados nesta unidade.
          </div>
          <div class="titulo-lista">Lista dos pacientes</div>
          <ul>${pacientesLista}</ul>
          <div class="data">Ariquemes, ${dataBR}.</div>
          <script>window.onload = function() { window.print(); };</script>
        </body>
      </html>
    `;

    const win = window.open('', '_blank', 'width=900,height=700');
    if (!win) {
      alert('Permita pop-ups para imprimir o documento.');
      return;
    }
    win.document.write(conteudoHTML);
    win.document.close();
  };

  const togglePacienteGasometria = (id) => {
    setModalGasometria(prev => {
      const selecionados = prev.selecionados.includes(id)
        ? prev.selecionados.filter(s => s !== id)
        : [...prev.selecionados, id];
      return { ...prev, selecionados, cartuchos: selecionados.length };
    });
  };

  const salvarCarrinhoEMG = async () => {
    if (!formCarrinho.horario) {
      alert('Selecione o horário da verificação.');
      return;
    }
    if (salvandoCarrinho) return;

    setSalvandoCarrinho(true);

    try {
      // 🔑 PLANTÃO: derivado do HORÁRIO ESCOLHIDO, não do relógio do clique.
      const p = resolverPlantao(formCarrinho.horario);
      const numCarrinho = formCarrinho.carrinhoNumero || '1';
      const hora = p.horario;

      // ID DETERMINÍSTICO no plantão + horário + carrinho:
      // repetir a verificação corrige o mesmo documento em vez de duplicar.
      const docId = `emg_${p.dataPlantao}_${hora.replace(':', '')}_c${numCarrinho}`;

      const registro = {
        id: docId,
        // `data` = dia do PLANTÃO (07:00 → 06:59 do dia seguinte).
        // É o campo que a lista usa para agrupar.
        data: p.dataPlantao,
        dataRegistro: p.dataRegistro,  // data real do momento
        dataHora: p.dataHora,          // ordenação cronológica
        horario: hora,
        carrinhoNumero: numCarrinho,
        lacreCarrinho: formCarrinho.lacreCarrinho || '',
        lacreCaixa: formCarrinho.lacreCaixa || '',
        laringoscopio: formCarrinho.laringoscopio || '',
        cardioversor: formCarrinho.cardioversor || '',
        gelCondutor: formCarrinho.gelCondutor || '',
        tabua: formCarrinho.tabua || '',
        preenchidoPor: userProfile?.nome || 'Não identificado',
        atualizadoEm: new Date(),
      };

      await setDoc(doc(db, 'carrinho_emg', docId), registro, { merge: true });

      handleBlurSave(`Carrinho EMG: Verificação às ${hora} por ${userProfile?.nome || 'N/I'}`);

      setModalCarrinhoAberto(false);
      setFormCarrinho({
        horario: '',
        carrinhoNumero: '1',
        lacreCarrinho: '',
        lacreCaixa: '',
        laringoscopio: '',
        cardioversor: '',
        gelCondutor: '',
        tabua: ''
      });
    } catch (error) {
      console.error('Erro ao salvar carrinho EMG:', error);
      alert(`Erro ao salvar o carrinho EMG: ${error?.message || 'tente novamente'}`);
    } finally {
      setSalvandoCarrinho(false);
    }
  };

  const salvarGeladeira = async () => {
    const temp = modalGeladeira.temperatura;
    if (!modalGeladeira.horario || temp === '' || temp === null || temp === undefined) {
      alert('Informe o horário e a temperatura da geladeira.');
      return;
    }
    if (salvandoGeladeira) return;

    setSalvandoGeladeira(true);

    try {
      // 🔑 PLANTÃO: mesma regra do carrinho EMG.
      const p = resolverPlantao(modalGeladeira.horario);
      const hora = p.horario;
      const docId = `geladeira_${p.dataPlantao}_${hora.replace(':', '')}`;

      await setDoc(doc(db, 'geladeira', docId), {
        id: docId,
        data: p.dataPlantao,           // dia do plantão
        dataRegistro: p.dataRegistro,  // data real
        dataHora: p.dataHora,          // ordenação cronológica
        horario: hora,
        temperatura: temp,
        preenchidoPor: userProfile?.nome || 'Não identificado',
        timestamp: new Date().toISOString(), // UTC — só para auditoria
        atualizadoEm: new Date(),
      }, { merge: true });

      // Auditoria, igual ao carrinho EMG (antes a geladeira não registrava).
      if (typeof handleBlurSave === 'function') {
        handleBlurSave(`Geladeira: ${temp}°C às ${hora} por ${userProfile?.nome || 'N/I'}`);
      }

      setModalGeladeiraAberto(false);
      setModalGeladeira({ horario: '', temperatura: '', preenchidoPor: '' });
    } catch (err) {
      console.error('Erro ao salvar geladeira:', err);
      alert(`Erro ao salvar a temperatura da geladeira: ${err?.message || 'tente novamente'}`);
    } finally {
      setSalvandoGeladeira(false);
    }
  };

const formatarData = (dataStr) => {
  if (!dataStr) return "-";
  // Aceita YYYY-MM-DD, YYYY-MM-DDT...
  const match = dataStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (match) {
    const [, ano, mes, dia] = match;
    return `${dia}/${mes}/${ano}`;
  }
  return dataStr; // fallback: retorna como está
};

  const clearAntibiotic = (i) => {
    // 🔒 TRAVA DE EDIÇÃO LOCAL — mesmo padrão do updateNested.
    // Sem isto, o listener único de leitos_uti reescreve o estado com o
    // documento antigo (ATB volta para a lista e o histórico se perde).
    editCountRef.current += 1;
    localEditRef.current = true;
    scheduleLocalEditRelease();

    // ✅ Base SÍNCRONA a partir do REF (fonte do que vai ser persistido),
    //    e não do estado React — evita closure obsoleta.
    const base = JSON.parse(JSON.stringify(patientsRef.current[activeTab] || {}));
    const atb = base.antibiotics?.[i];

    // Arquivar no histórico antes de limpar
    if (atb && atb.name) {
      if (!base.antibioticsHistory) base.antibioticsHistory = [];

      // 🧠 Convenção do serviço: dia do início = D0 (getDaysD0)
      let daysUsed = "?";
      if (atb.date) {
        const dias = getDaysD0(atb.date);         // "D0", "D1", "D2"... ou "Err"
        daysUsed = dias.startsWith("D") ? dias.slice(1) : "?";
      }

      base.antibioticsHistory.push({
        id: Date.now() + "_" + Math.random().toString(36).substr(2, 9),
        name: atb.name,
        startDate: atb.date,
        endDate: getManausDateStr(),
        duration: `${daysUsed} dia(s)`,
      });
    }

    // Limpa a prancheta e destranca o campo para o próximo uso
    if (Array.isArray(base.antibiotics)) {
      base.antibiotics[i] = { name: "", date: "", locked: false };
    }

    // 1) Ref síncrono — o save() abaixo lê daqui
    patientsRef.current[activeTab] = base;

    // 2) Estado com updater funcional
    setPatients(prev => {
      const novos = [...prev];
      novos[activeTab] = base;
      patientsRef.current[activeTab] = base;
      return novos;
    });

    // 3) Grava UMA vez, com a trava já ativa
    save(base, "Farmácia: Arquivou/Limpou Antibiótico");
  };

  const addAntibiotic = () => {
    setPatients(prev => {
      const up = [...prev];
      const p = JSON.parse(JSON.stringify(up[activeTab]));
      
      if (!p.antibiotics) p.antibiotics = [];
      p.antibiotics.push({ name: "", date: "", locked: false });
      
      up[activeTab] = p;

      // 🚨 SALVAMENTO DIRETO: Salva no Firebase a versão exata com a nova linha
      if (typeof save === 'function') {
        save(p, "Médico: Adicionou nova linha de ATB");
      }
      
      return up;
    });
  };

  const removeAntibiotic = (indexToRemove) => {
    setPatients(prev => {
      const up = [...prev];
      const p = JSON.parse(JSON.stringify(up[activeTab]));
      
      // Remove o item apenas se ele existir e for além dos 3 primeiros (índice 0, 1 e 2)
      if (p.antibiotics && p.antibiotics.length > indexToRemove && indexToRemove >= 3) {
        p.antibiotics.splice(indexToRemove, 1);
      }
      
      up[activeTab] = p;

      // 🚨 SALVAMENTO DIRETO: Salva no Firebase a versão sem a linha
      if (typeof save === 'function') {
        save(p, "Médico: Removeu linha de ATB extra");
      }
      
      return up;
    });
  };

  const updateLab = (date, exam, value) => {
    setPatients((curr) => {
      const up = [...curr];
      // 1. Fazemos uma cópia profunda para não mutar o estado diretamente
      const p = JSON.parse(JSON.stringify(up[activeTab]));
      
      // 2. Garante que as gavetas existem
      if (!p.examHistory) p.examHistory = {};
      if (!p.examHistory[date]) p.examHistory[date] = {};
      
      // 3. Se o valor for vazio, deletamos a chave para manter o banco limpo
      if (value === "" || value === null) {
        delete p.examHistory[date][exam];
      } else {
        p.examHistory[date][exam] = value;
      }
      
      // 4. Sincroniza as colunas (today, yesterday, dayBefore)
      up[activeTab] = syncLabsFromHistory(p);
      
      // Retorna a lista atualizada para a tela
      return up;
    });
  };

  const updateAntibiotic = (i, f, v) => {
    // 🔒 Trava o listener ANTES de mexer no estado
    localEditRef.current = true;
    if (editCountRef.current !== undefined) editCountRef.current++;

    setPatients(prev => {
      const up = [...prev];
      const p = JSON.parse(JSON.stringify(up[activeTab]));
      if (!p.antibiotics || !p.antibiotics[i]) return prev;
      p.antibiotics[i][f] = v;
      up[activeTab] = p;

      // Ref atualizado DENTRO do updater: garante ordem de escrita
      patientsRef.current = up;

      return up;
    });

    // 💾 Debounce de save: um write 900ms após a última tecla
    if (atbSaveTimerRef.current) clearTimeout(atbSaveTimerRef.current);
    atbSaveTimerRef.current = setTimeout(() => {
      const p = patientsRef.current?.[activeTab];
      if (p) save(p, `Médico: Atualizou prescrição de ATB (${f})`);
    }, 900);
  };

    const replaceAntibiotics = (newArray) => {
    setPatients(prev => {
      const up = [...prev];
      const p = JSON.parse(JSON.stringify(up[activeTab])); // Cópia profunda segura
      p.antibiotics = newArray; // Substitui a lista inteira
      up[activeTab] = p;
      return up;
    });
    // O salvamento no Firebase será chamado pelo handleBlurSave no Dashboard
  };

  const deleteATBHistoryItem = (id) => {
    if (!window.confirm("Excluir este antibiótico do histórico de forma permanente?")) return;

    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));
    if (p.antibioticsHistory) {
      p.antibioticsHistory = p.antibioticsHistory.filter((h) => h.id !== id);
      up[activeTab] = p;
      setPatients(up);

      // Salva e carimba na auditoria instantaneamente
      save(p, "Farmácia: Excluiu item do Histórico de ATB");
    }
  };

  const clearDate = (field) => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));
    p[field] = "";
    up[activeTab] = p;
    setPatients(up);

    // Salva e carimba na auditoria instantaneamente
    save(p, "Sistema: Limpou Campo de Data");
  };

  const registrarEventoAdverso = async (dadosOuTipo, detalhes = "") => {
    const pacienteAtual = patients[activeTab];
    // Verifica se há um paciente no leito antes de registrar
    if (!pacienteAtual?.nome) return;

    try {
      let payload = {};

      // 1. SE RECEBER O PACOTE COMPLETO (Ex: Gatilho automático da LPP)
      if (typeof dadosOuTipo === 'object' && dadosOuTipo !== null) {
        payload = {
          ...dadosOuTipo,
          // Mantém o rastreio de quem estava logado no momento do disparo
          registradoPor: userProfile?.nome || "Não identificado",
          perfil: userProfile?.perfil || userProfile?.role || "Enfermeiro"
        };
      } 
      // 2. SE RECEBER O PADRÃO ANTIGO (Ex: Um botão simples chamando "Queda")
      else {
        // Extrai as iniciais caso seja uma notificação manual
        const iniciais = pacienteAtual.nome.split(" ").map(n => n[0]).join("").substring(0, 3).toUpperCase();
        
        payload = {
          idInternacao: pacienteAtual.idInternacao || "N/A",
          pacienteNome: pacienteAtual.nome,
          pacienteIniciais: iniciais,
          leitoOcorrencia: activeTab,     // Campo lido pelo novo Dashboard
          leito: activeTab,               // Mantido para retrocompatibilidade
          tipoEvento: dadosOuTipo,        // Campo lido pelo novo Dashboard
          tipo: dadosOuTipo,              // Mantido para retrocompatibilidade
          detalhes: detalhes,
          dataHoraOcorrencia: new Date().toISOString(), // Lido pelo novo Dashboard
          dataEvento: new Date().toISOString(),         // Mantido para retrocompatibilidade
          statusAnalise: "Pendente NSP",
          grauDano: "Moderado",
          registradoPor: userProfile?.nome || "Não identificado",
          perfil: userProfile?.perfil || userProfile?.role || "Enfermeiro"
        };
      }

      // Envia para o banco de dados (Mantive a coleção "eventos_adversos" do seu código)
      await addDoc(collection(db, "eventos_adversos"), payload);
      
      // Feedback visual para a equipe
      const nomeEvento = typeof dadosOuTipo === 'object' ? dadosOuTipo.tipoEvento : dadosOuTipo;
      console.log(`[SEGURANÇA]: Evento ${nomeEvento} registrado.`);
      alert(`✅ Evento registrado: ${nomeEvento}.\nIsso foi enviado para o relatório mensal de segurança.`);
      
    } catch (error) {
      console.error("Erro ao registrar evento adverso:", error);
      alert("Erro técnico ao salvar evento. Comunique o suporte.");
    }
  };

  const abrirEvolucaoInteligente = () => {
    // 1. ATBs (Mantém a lógica intacta)
    // ATB calculado com getDaysD0 (mesma função do card do dashboard).
    // Elimina o deslocamento de fuso: parseLocalDate normaliza os dois lados
    // para meia-noite no fuso de Manaus, e o D0/D1 é tratado pela própria função.
    const atbsAtivos = currentPatient.antibiotics?.filter(atb => atb.name && atb.date) || [];
    const textoAtbs = atbsAtivos.map(atb => {
      const dias = getDaysD0(atb.date); // retorna "D0", "D1", "D2"... ou "Err"
      return `${atb.name.toUpperCase()} (${dias})`;
    }).join(", ");

    updateNested("medical", "antibioticosTextoIA", textoAtbs || "Nenhum");

    // =====================================================================
    // 🧠 O NOVO DETETIVE DE EXAME FÍSICO (CASCATA DE MEMÓRIA)
    // =====================================================================
    
    // PLANO A: Procurar na Evolução de Ontem (Último item salvo no histórico)
    let exOntem = {};
    if (currentPatient.history && currentPatient.history.length > 0) {
      // Pega o último plantão salvo
      const ultimaEvo = currentPatient.history[currentPatient.history.length - 1];
      exOntem = ultimaEvo.medical || {}; // Puxa os dados médicos de ontem
    }

    // PLANO B: Procurar na Admissão (Caso não tenha histórico ainda)
    const adm = currentPatient.admissionData || currentPatient.admissoes || {};

    // PLANO C: Injetar no Modal apenas se a aba de hoje ainda estiver vazia
    if (!currentPatient.medical?.exameGeral) {
      updateNested("medical", "exameGeral", exOntem.exameGeral || adm.exameGeral || "Bom estado geral.");
    }
    if (!currentPatient.medical?.exameAR) {
      updateNested("medical", "exameAR", exOntem.exameAR || adm.exameAR || "Murmúrio vesicular presente bilateralmente.");
    }
    if (!currentPatient.medical?.exameABD) {
      updateNested("medical", "exameABD", exOntem.exameABD || adm.exameABD || "Globoso, flácido, indolor.");
    }
    if (!currentPatient.medical?.exameExtremidades) {
      updateNested("medical", "exameExtremidades", exOntem.exameExtremidades || adm.exameExtremidades || "Aquecidas, sem edemas.");
    }

    setShowChecklistEvo(true);
  };

  const confirmIndividualUpload = async (processedData) => {
    // Blindagem de memória
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));

    // Se o paciente ainda não tem a pasta de documentos, nós a criamos
    if (!p.documentos) p.documentos = [];

    // Adiciona o novo documento processado na ficha do paciente
    p.documentos.push({
      id: Date.now().toString(),
      data: processedData.date || getManausDateStr(),
      categoria: processedData.category || "Outros",
      textoExtraido: processedData.text || "",
      resumoIA: processedData.aiSummary || "",
      nomeArquivo: processedData.fileName || "documento_anexado.pdf"
    });

    // Atualiza a tela
    up[activeTab] = p;
    setPatients(up);

    // Salva no banco de dados e gera o carimbo de auditoria
    save(p, `Recepção/Upload: Anexou novo documento (${processedData.category || "Outros"})`);

    // Fecha a janela e limpa os dados temporários
    setShowIndividualUploadModal(false);
    setPendingUploadData(null);
    alert("Documento salvo e anexado ao prontuário com sucesso!");
  };

  const handleAdmitPatient = () => {
    // Pegamos os dados do paciente que está na maca do leito
    const p = currentPatient;
    
    console.log(">>> CLICOU EM ADMITIR! Puxando dados do leito:", p);

    // 👇 MÁGICA: Puxa do "Cofre" primeiro! Se não tiver, puxa da evolução atual, se não, fica vazio.
    const dadosSalvos = p?.admissaoMedica || p?.admissionData || {};

    setAdmissionData({
      // 1. DADOS DE CADASTRO (Imutáveis, sempre vêm do paciente base)
      nome: p?.nome || dadosSalvos.nome || "",
      sexo: p?.sexo || dadosSalvos.sexo || "",
      dataNascimento: p?.dataNascimento || dadosSalvos.dataNascimento || "",
      origem: dadosSalvos.origem || (p?.procedencia === "Recepção" ? "" : (p?.procedencia || "")),

      // 2. DADOS CLÍNICOS (Puxa do cofre se existir, senão inicia vazio)
      historia: dadosSalvos.historia || "", 
      exameGeral: dadosSalvos.exameGeral || "REG, normocorado, acianótico, anictérico.", 
      exameACV: dadosSalvos.exameACV || "RCR 2T. S/S.", 
      exameAR: dadosSalvos.exameAR || "MV+. S/ RA.",
      exameABD: dadosSalvos.exameABD || "Flácido, indolor à palpação, sem VMG palpável. RHA +.", 
      exameExtremidades: dadosSalvos.exameExtremidades || "Pulsos pérvios, sem edemas.",
      exameNeuro: dadosSalvos.exameNeuro || "",
      ecg_ao: dadosSalvos.ecg_ao || "", 
      ecg_rv: dadosSalvos.ecg_rv || "", 
      ecg_rm: dadosSalvos.ecg_rm || "", 
      ecg_basal_ao: dadosSalvos.ecg_basal_ao || "", 
      ecg_basal_rv: dadosSalvos.ecg_basal_rv || "", 
      ecg_basal_rm: dadosSalvos.ecg_basal_rm || "",
      rass: dadosSalvos.rass || "", 
      pupilas: dadosSalvos.pupilas || "", 
      dva: dadosSalvos.dva || false, 
      drogasDVA: dadosSalvos.drogasDVA || [],
      sedacao: dadosSalvos.sedacao || false, 
      drogasSedacao: dadosSalvos.drogasSedacao || [], 
      medicamentos: dadosSalvos.medicamentos || "",
      conscienciaBasal: dadosSalvos.conscienciaBasal || "", 
      mobilidadeBasal: dadosSalvos.mobilidadeBasal || "", 
      examesComplementares: dadosSalvos.examesComplementares || "",
      diagAgudos: dadosSalvos.diagAgudos || "", 
      diagCronicos: dadosSalvos.diagCronicos || "", 
      conduta: dadosSalvos.conduta || "",
      
      // 3. SAPS 3 (Obrigatórios)
      saps_origem: dadosSalvos.saps_origem || "", 
      saps_dias: dadosSalvos.saps_dias || "", 
      saps_motivo: dadosSalvos.saps_motivo || "", 
      saps_sistema: dadosSalvos.saps_sistema || "",
      saps_infeccao: dadosSalvos.saps_infeccao || "", 
      saps_sitioInfeccao: dadosSalvos.saps_sitioInfeccao || "",
      saps_cirurgiaUrgente: dadosSalvos.saps_cirurgiaUrgente || false, 
      saps_imunossupressao: dadosSalvos.saps_imunossupressao || false,
      saps_comorbidades: dadosSalvos.saps_comorbidades || [],
    });

    setShowAdmissionModal(true);
  };

  // --- REABRIR ADMISSÃO MÉDICA ---
  const handleEditAdmission = () => {
    // Procura na gaveta correta (admissionData)
    const dadosSalvos = currentPatient.admissionData || currentPatient.admissoes || {};

    // Injeta os dados salvos de volta no modal
    setAdmissionData({
      ...dadosSalvos
    });

    setShowAdmissionModal(true);
  };

  const handleFinalizeAdmission = async () => {
    // 1. VERIFICAÇÃO DE NOME (Já existia)
    if (!admissionData.nome || !admissionData.nome.trim()) {
      return alert(
        "O preenchimento do NOME é obrigatório para admitir o paciente."
      );
    }

    // 2. VERIFICAÇÃO SAPS 3 (OBRIGATÓRIOS BÁSICOS)
    const requiredSapsFields = ["saps_dias", "saps_origem", "saps_motivo", "saps_sistema", "saps_infeccao"];
    for (let field of requiredSapsFields) {
      if (!admissionData[field]) {
        return alert("⚠️ O preenchimento de todos os Fatores SAPS 3 Pré-Admissão é obrigatório para admitir o paciente!");
      }
    }

    if (admissionData.saps_infeccao === "Sim" && !admissionData.saps_sitioInfeccao) {
      return alert("⚠️ Como há Infecção na Admissão, é obrigatório selecionar o 'Sítio da Infecção' para o SAPS 3!");
    }

    // 3. GLASGOW PRÉ-SEDAÇÃO (SAPS 3) — obrigatório quando há RASS selecionado
    const rassSelecionado = String(admissionData.rass || "").trim();

    if (rassSelecionado) {
      const faltandoBasal = [
        ["AO", admissionData.ecg_basal_ao],
        ["RV", admissionData.ecg_basal_rv],
        ["RM", admissionData.ecg_basal_rm],
      ]
        .filter(([, valor]) => !String(valor ?? "").trim())
        .map(([campo]) => campo);

      if (faltandoBasal.length > 0) {
        return alert(
          `⚠️ Paciente com RASS "${rassSelecionado}" selecionado.\n\n` +
          `O Glasgow Pré-Sedação (SAPS 3) é obrigatório nesse caso e está incompleto.\n` +
          `Faltando: ${faltandoBasal.join(", ")}.`
        );
      }
    }

    const r = currentPatient.nome ? JSON.parse(JSON.stringify(currentPatient)) : defaultPatient(activeTab);
    
    // O CARIMBO ATÔMICO DE TEMPO
    if (!r.dataInternacaoISO) {
      r.dataInternacaoISO = new Date().toISOString(); 
    }

    // O COFRE DA ADMISSÃO MÉDICA
    if (!r.admissaoMedica) {
      r.admissaoMedica = {
        ...admissionData,
        dataRegistroAdmissao: new Date().toISOString()
      };
    }

    const cpfPaciente = (admissionData.cpf || currentPatient?.cpf || '').replace(/\D/g, '') || 'SEM_CPF';
    const idInternacao = `${cpfPaciente}_${Date.now()}`;
    if (!r.idInternacao) r.idInternacao = idInternacao; 

    r.statusInternacao = "Ativo";
    r.nome = admissionData.nome.trim().toUpperCase();
    r.sexo = admissionData.sexo || "";
    r.dataNascimento = admissionData.dataNascimento || "";
    r.dataInternacao = r.dataInternacao || getManausDateStr();
    
    r.bh.date = r.bh.date || getManausDateStr();
    r.procedencia = admissionData.origem;
    r.diagnostico = admissionData.diagAgudos;

    const getVal = (s) => parseInt(s?.split(" ")[0]) || 0;
    const ao = getVal(admissionData.ecg_ao);
    const rv = admissionData.ecg_rv?.startsWith("T") ? 1 : getVal(admissionData.ecg_rv);
    const rm = getVal(admissionData.ecg_rm);
    const totalEcg = admissionData.ecg_ao || admissionData.ecg_rv || admissionData.ecg_rm ? ao + rv + rm : null;
    const ecgText = totalEcg !== null ? `${totalEcg} (AO:${ao} RV:${admissionData.ecg_rv?.startsWith("T") ? "T" : rv } RM:${rm})` : "-";

    r.neuro.glasgowAO = admissionData.ecg_ao;
    r.neuro.glasgowRV = admissionData.ecg_rv;
    r.neuro.glasgowRM = admissionData.ecg_rm;
    r.neuro.glasgowBasalAO = admissionData.ecg_basal_ao;
    r.neuro.glasgowBasalRV = admissionData.ecg_basal_rv;
    r.neuro.glasgowBasalRM = admissionData.ecg_basal_rm;
    r.neuro.nivelConsciencia = (admissionData.exameNeuro || "").trim();
    r.neuro.rass = admissionData.rass;

    r.cardio.dva = admissionData.dva;
    r.cardio.drogasDVA = admissionData.drogasDVA || [];

    r.neuro.sedacao = admissionData.sedacao;
    r.neuro.drogasSedacao = admissionData.drogasSedacao || [];

    r.saps3 = {
      origemMapped: admissionData.saps_origem,
      diasHospital: admissionData.saps_dias,
      motivoAdmissao: admissionData.saps_motivo,
      sistemaRazao: admissionData.saps_sistema,
      infeccaoAdmissao: admissionData.saps_infeccao,
      sitioInfeccao: admissionData.saps_sitioInfeccao,
      cirurgiaUrgente: admissionData.saps_cirurgiaUrgente,
      imunossupressao: admissionData.saps_imunossupressao,
      comorbidades: admissionData.saps_comorbidades || [],
    };

    const basalAo = parseInt(admissionData.ecg_basal_ao?.split(" ")[0]) || 0;
    const basalRv = admissionData.ecg_basal_rv?.startsWith("T") ? 1 : (parseInt(admissionData.ecg_basal_rv?.split(" ")[0]) || 0);
    const basalRm = parseInt(admissionData.ecg_basal_rm?.split(" ")[0]) || 0;
    const totalBasal = (basalAo || basalRv || basalRm) ? (basalAo + basalRv + basalRm) : null;
    const basalText = (admissionData.rass && totalBasal !== null) ? `  |  ECG Pré-Sedação: ${totalBasal}` : "";

    const text = 
`ADMISSÃO
ORIGEM: ${admissionData.origem || "-"}
      
HISTÓRIA CLÍNICA:
${admissionData.historia || "-"}
      
EXAME FÍSICO:
GERAL: ${admissionData.exameGeral || "-"}
ACV: ${admissionData.exameACV || "-"}
AR: ${admissionData.exameAR || "-"}
ABD.: ${admissionData.exameABD || "-"}
EXTREMIDADES: ${admissionData.exameExtremidades || "-"}
NEURO: ${admissionData.exameNeuro || "-"}  |  ECG Atual: ${ecgText}  |  RASS: ${admissionData.rass || "-"}${basalText}
PUPILAS: ${admissionData.pupilas || "-"}
  
SEDAÇÃO: ${admissionData.sedacao ? (admissionData.drogasSedacao?.length > 0 ? admissionData.drogasSedacao.join(", ") : "Sim (não especificadas)") : "Não"}
DVA: ${admissionData.dva ? (admissionData.drogasDVA?.length > 0 ? admissionData.drogasDVA.join(", ") : "Sim (não especificadas)") : "Não"}
   
MEDICAMENTOS DE USO HABITUAL:
${admissionData.medicamentos || "-"}
   
NÍVEL DE CONSCIÊNCIA BASAL: ${admissionData.conscienciaBasal || "-"}
NÍVEL DE MOBILIDADE BASAL: ${admissionData.mobilidadeBasal || "-"}
      
EXAMES COMPLEMENTARES:
${admissionData.examesComplementares || "-"}
      
DIAGNÓSTICOS AGUDOS:
${admissionData.diagAgudos || "-"}
      
DIAGNÓSTICOS CRÔNICOS:
${admissionData.diagCronicos || "-"}
      
CONDUTA:
${admissionData.conduta || "-"}`;

    const historiaAbaMedica = `${admissionData.historia || "-"}
  
NÍVEL DE CONSCIÊNCIA BASAL: ${admissionData.conscienciaBasal || "-"}
MOBILIDADE BASAL: ${admissionData.mobilidadeBasal || "-"}`;

    r.historiaClinica = historiaAbaMedica;
    r.admissionData = admissionData;
    // =========================================================
    // ESPELHO NO PRONTUÁRIO PERMANENTE (pacientes/{docId})
    //   MUC → medicamentosUsoHabitual
    //   HPP → hppComorbidades   (FONTE ÚNICA)
    // Campo vazio no modal: só limpa o permanente se ele tinha valor.
    // AGUARDADO de propósito (o dashboard pode abrir antes da gravação).
    // =========================================================
    try {
      const cpfPer = String(
        admissionData.cpf || currentPatient?.cpf || patients?.[activeTab]?.cpf || ''
      ).replace(/\D/g, '');
      if (cpfPer) {
        const pac = await acharPacientePorCpf(cpfPer);
        if (pac?.id) {
          const textoMuc = String(admissionData.medicamentos || '').trim();
          const textoHpp = String(admissionData.diagCronicos || '').trim();

          if (textoMuc) {
            await salvarMedicamentosUsoHabitual(pac.id, textoMuc, userProfile);
          } else {
            const atualMuc = await lerMedicamentosUsoHabitual(pac.id);
            if (atualMuc) await salvarMedicamentosUsoHabitual(pac.id, '', userProfile);
          }

          if (textoHpp) {
            await salvarHppComorbidades(pac.id, textoHpp, userProfile);
          } else {
            const atualHpp = await lerHppComorbidades(pac.id);
            if (atualHpp) await salvarHppComorbidades(pac.id, '', userProfile);
          }
        }
      }
    } catch (e) {
      console.warn('[SYS4U] Falha ao gravar MUC/HPP permanente na admissão:', e);
    }
    r.medical = {
      ...(r.medical || {}),
      pesoReferido: admissionData.pesoReferido || "",
      exameGeral: admissionData.exameGeral || "",
      exameAR: admissionData.exameAR || "",
      exameACV: admissionData.exameACV || "",
      exameABD: admissionData.exameABD || "",
      exameExtremidades: admissionData.exameExtremidades || "",
      examesComplementares: admissionData.examesComplementares || "",
      condutaPlano: admissionData.conduta || ""
    };

    const up = [...patients];
    up[activeTab] = r;
    setPatients(up);
    save(r, "Médico: Realizou a Admissão Completa do Paciente (Pré-UTI, SAPS 3 e Exame Físico)");

    // PARTE 2 — Persiste os campos de admissão de forma autoritativa.
    // Inclui o estado da internação: o save() acima pode ser bloqueado pela
    // guarda id/leito ou pela fila serializada, e statusInternacao dependia
    // exclusivamente dele.
    let idBruto = r.id !== undefined ? r.id : r.leito;
    const apenasNumero = String(idBruto).replace(/bed_/g, "");
    const numeroFinal = apenasNumero === "0" ? "1" : apenasNumero;
    const docId = `bed_${numeroFinal}`;

    // ⚠️ O save() usa o MESMO docId — se leito e id divergirem, o save é
    // bloqueado mas esta escrita continua. Por isso o docId vem do id.
    await setDoc(doc(db, "leitos_uti", docId), {
      admissionData: r.admissionData || {},
      admissaoMedica: r.admissaoMedica || {},
      historiaClinica: r.historiaClinica || "",

      // --- estado da internação (antes só pelo save) ---
      statusInternacao: "Ativo",
      nome: r.nome || "",
      sexo: r.sexo || "",
      dataNascimento: r.dataNascimento || "",
      dataInternacao: r.dataInternacao || "",
      dataInternacaoISO: r.dataInternacaoISO || "",
      idInternacao: r.idInternacao || "",
      procedencia: r.procedencia || "",
      diagnostico: r.diagnostico || "",
      saps3: r.saps3 || {}
    }, { merge: true });

    // =========================================================================
    // 💡 AUDITORIA: Registro da Admissão Médica
    // =========================================================================
    if (typeof registarLogAuditoria === "function" || typeof registrarLogAuditoria === "function") {
      const auditoriaFn = typeof registrarLogAuditoria === "function" ? registrarLogAuditoria : registarLogAuditoria;
      auditoriaFn(
        "ADMISSÃO MÉDICA FINALIZADA",
        `Diagnóstico Agudo: ${admissionData.diagAgudos?.substring(0, 50) || "Não descrito"}... | Tipo SAPS 3: ${admissionData.saps_motivo || "N/A"}`,
        `Leito ${activeTab + 1}`,
        r.nome
      );
    }

    setShowAdmissionModal(false);
    setGeneratedAdmissionText(text);
    setViewMode("medical");
  };

  const handleNursingAdmission = () => {
    // CAMPO ESTÉRIL ABSOLUTO: Injeta uma prancheta 100% vazia.
    // Ignora qualquer rascunho de evolução para não puxar lixo de memória de outro leito.
    setNursingData({
      dor: "", hemodialise: false, precaucao: "",
      avpLocal: "", avpData: "", cvcLocal: "", cvcData: "", cvcRetiradaData: "",
      shileyLocal: "", shileyData: "", shileyRetiradaData: "",
      svd: false, svdData: "", svdRetiradaData: "",
      sneCm: "", sneData: "", drenoTipo: "",
      lesaoLocal: "", curativoTipo: "", curativoData: "", lesoes: [],
      braden_percepcao: "", braden_umidade: "", braden_atividade: "", braden_mobilidade: "", braden_nutricao: "", braden_friccao: "",
      morse_historico: "", morse_diagnostico: "", morse_auxilio: "", morse_terapiaIV: "", morse_marcha: "", morse_estadoMental: ""
    });
    
    setShowNursingModal(true);
  };


// --- INICIAR ADMISSÃO DA FISIOTERAPIA (Campos Estruturados v2) ---
  const handlePhysioAdmission = () => {
    console.log("🟢 MOTOR: Injetando Template Estruturado para NOVA Admissão v2");
    
    // 1. Inicializamos o objeto com os novos campos limpos ou com os padrões desejados
    const templateLimpoV2 = {
      // Bloco 1: Avaliação Respiratória
      expansibilidadeTipo: "",        // Select (Simétrica / Assimétrica)
      expansibilidadePredominio: "",  // Select (Costal / Abdominal / Misto)
      
      // O texto que você queria escrito de verdade para edição direta (sem ser placeholder)
      auscultaPulmonar: "Murmúrio vesicular presente. Sem ruídos adventícios.", 
      
      tosse: "",                      // Select (Eficaz / Ineficaz / Ausente)
      secrecao: false,                // Checkbox (true / false)
      secrecaoAspecto: "",            // Select baseado em constantes
      secrecaoColoracao: "",          // Select baseado em constantes
      secrecaoQtd: "",                // Select baseado em constantes
      desconfortoRespiratorio: false, // Checkbox (true / false)
      sinaisDesconforto: [],          // Array para armazenar os múltiplos checkboxes de sinais

      // Bloco 2: Avaliação Musculoesquelética
      tonusMuscular: "",              // Select (Normotônico / Hipotônico / Hipertônico)
      amplitudeMovimento: "",         // Select (Preservada / Reduzida)
      amplitudeDescricao: "",         // Textarea de limitação (caso seja reduzida)
      retracoesMusculares: false,     // Checkbox (true / false)

      // Bloco 3: Escalas Funcionais
      mrcScore: "",                   // Input numérico obrigatório
      ims: "",                        // Select obrigatório baseado em constantes

      // Bloco 4: Suporte Ventilatório
      suporte: "",                    // Select obrigatório (VM, VNI, etc)
      parametro: "",                  // Modo de VM (VCV/PCV/PSV) ou VNI (CPAP/BIPAP)
      fluxo: "",                      // Fluxo de O2 (L/min) — Cateter/Máscara/Macronebulização
      volCorrente: "",                // Parâmetro Vt (ml)
      pressaoControlada: "",          // Parâmetro PC (cmH2O)
      pressaoSuporte: "",             // Parâmetro PS (cmH2O)
      peep: "",                       // PEEP
      fiO2: "",                       // FiO2 (%)
      fr: "",                         // FR (irpm)
      tIns: "",                       // T. Ins (s)
      relIE: "",                      // I:E (1:2)
      
      // Dispositivos da Via Aérea
      dataIntubacao: "",              // Data da IOT
      totNumero: "",                  // Nº do TOT (dashboard e finalização usam totNumero)
      totRima: "",                    // Rima em cm (dashboard e finalização usam totRima)
      filtroHMEF: false,              // Checkbox Filtro HMEF
      dataHMEF: "",                   // Data da troca do Filtro HMEF
      sistemaFechado: false,          // Checkbox SFA
      dataSFA: "",                    // Data da troca do SFA
      cuffM: "",                      // Pressão do cuff — Manhã
      cuffT: "",                      // Pressão do cuff — Tarde
      cuffN: "",                      // Pressão do cuff — Noite

      // Bloco 5: Gasometria de Admissão
      gasoHora: "",                   // Horário da Gaso
      gaso_pH: "",
      gaso_pCO2: "",
      gaso_PaO2: "",
      gaso_BE: "",
      gaso_HCO3: "",
      gaso_SatO2: "",
      gaso_FiO2: "",
      gaso_PF: "",                    // Calculado automaticamente pelo useEffect do modal

      // Bloco 6: Condutas Fisioterapêuticas (Mantido o texto padrão sugerido)
      condutas: `• Monitorização contínua de sinais vitais e vigilância respiratória;\n• Posicionamento funcional e terapêutico em leito com cabeceira a 30° a 45º;\n• Posicionamento correto do circuito de ventilação mecânica;\n• Avaliação de mecânica ventilatória e parâmetros do ventilador.`
    };

    // 2. Atualiza o estado no modulouti.jsx enviando o objeto correto
    setPhysioData(templateLimpoV2);
    
    // 3. Abre o modal na tela
    setShowPhysioModal(true);
  };

  // --- REABRIR/VER ADMISSÃO DE ENFERMAGEM ---
  const handleViewNursingAdmission = () => {
    // Procura na gaveta correta (priorizando o cofre imutável)
    const cofre = currentPatient.admissaoEnfermagem || currentPatient.enfermagem || {};

    // Injeta os dados salvos de volta no modal
    setNursingData({ ...cofre });

    setShowNursingModal(true);
  };

  // --- REABRIR/VER ADMISSÃO DE FISIOTERAPIA ---
  const handleViewPhysioAdmission = () => {
    console.log("🟡 MOTOR: Lendo admissão existente (Cofre)");
    // Procura na gaveta correta (priorizando o cofre imutável)
    const cofre = currentPatient.admissaoFisioterapia || currentPatient.physio || {};
    console.log("🟡 MOTOR: Dados extraídos do cofre:", cofre);

    // Injeta os dados salvos de volta no modal
    setPhysioData({ ...cofre });

    setShowPhysioModal(true);
  };

const handleFinalizePhysioAdmission = () => {
    // ========================================================
    // 🚧 O LEÃO DE CHÁCARA: Bloqueia a finalização se faltar a hora da gaso
    // ========================================================
    const chavesGaso = ["gaso_pH", "gaso_pCO2", "gaso_PaO2", "gaso_BE", "gaso_HCO3", "gaso_SatO2", "gaso_FiO2", "gaso_PF"];
    const temDadoGaso = chavesGaso.some(chave => physioData[chave] && String(physioData[chave]).trim() !== "");

    if (temDadoGaso && !physioData.gasoHora) {
      alert("⚠️ Atenção Fisio: O Horário da Gasometria é OBRIGATÓRIO para finalizar a admissão.");
      return;
    }

    // 1. O CLONE PROFUNDO DO PACIENTE
    // 🔒 Trava de edição local
    editCountRef.current += 1;
    localEditRef.current = true;
    scheduleLocalEditRelease();

    // ✅ Base SÍNCRONA a partir do REF
    const r = patientsRef.current[activeTab]
      ? JSON.parse(JSON.stringify(patientsRef.current[activeTab]))
      : {};

    // ========================================================
    // 2. SALVANDO OS DADOS NO COFRE DA FISIOTERAPIA
    // ========================================================
    if (!r.admissaoFisioterapia) {
      r.admissaoFisioterapia = {
        ...physioData,
        dataRegistroAdmissao: new Date().toISOString()
      };
    }

    const hoje = new Date().toLocaleDateString('pt-BR');

    r.physio = {
      ...(r.physio || {}),
      mrcScore: physioData.mrcScore ? { [hoje]: physioData.mrcScore } : (r.physio?.mrcScore || {}),
      icuMobilityScale: physioData.ims ? { [hoje]: physioData.ims } : (r.physio?.icuMobilityScale || {}),
      suporte: physioData.suporte,
      parametro: physioData.parametro,
      peep: physioData.peep,
      fiO2: physioData.fiO2,
      volCorrente: physioData.volCorrente,
      pressaoControlada: physioData.pressaoControlada,
      pressaoSuporte: physioData.pressaoSuporte,
      fr: physioData.fr,
      tIns: physioData.tIns,
      relIE: physioData.relIE,
      filtroHMEF: physioData.filtroHMEF,
      dataHMEF: physioData.dataHMEF,
      sistemaFechado: physioData.sistemaFechado,
      dataSFA: physioData.dataSFA,
      cuff: physioData.cuff,
      admissao_condutas: physioData.condutas,
      totNumero: physioData.totNumero || "",
      totRima: physioData.totRima || "",
      secrecao: physioData.secrecao,
      secrecaoAspecto: physioData.secrecaoAspecto,
      secrecaoColoracao: physioData.secrecaoColoracao,
      secrecaoQtd: physioData.secrecaoQtd,
      // ✅ NOVOS CAMPOS — Avaliação Respiratória
      expansibilidadeTipo: physioData.expansibilidadeTipo || "",
      expansibilidadePredominio: physioData.expansibilidadePredominio || "",
      auscultaPulmonar: physioData.auscultaPulmonar || "",
      tosse: physioData.tosse || "",
      desconfortoRespiratorio: physioData.desconfortoRespiratorio || false,
      sinaisDesconforto: Array.isArray(physioData.sinaisDesconforto) ? physioData.sinaisDesconforto : [],

      // ✅ NOVOS CAMPOS — Avaliação Musculoesquelética
      tonusMuscular: physioData.tonusMuscular || "",
      retracoesMusculares: physioData.retracoesMusculares || false,
      amplitudeMovimento: physioData.amplitudeMovimento || "",
      amplitudeDescricao: physioData.amplitudeDescricao || "",

      // ✅ NOVOS CAMPOS — Condutas
      condutas: physioData.condutas || "",

      // ✅ NOVOS CAMPOS — Fluxo de O2
      fluxo: physioData.fluxo || "",
      
      // ✅ NOVOS CAMPOS — Escalas (valores planos, além do histórico)
      mrcScore: physioData.mrcScore ? { [hoje]: physioData.mrcScore } : (r.physio?.mrcScore || {}),
      mrcScore_plano: physioData.mrcScore || "",
      ims: physioData.ims || "",
      icuMobilityScale: physioData.ims ? { [hoje]: physioData.ims } : (r.physio?.icuMobilityScale || {}),
    };

    if (physioData.dataIntubacao) r.dataIntubacao = physioData.dataIntubacao;

    // --- MÁGICA DA GASOMETRIA AUTOMÁTICA ---
    if (physioData.gasoHora) {
      if (!r.gasometriaHistory) r.gasometriaHistory = {};
      if (!r.customGasometriaCols) r.customGasometriaCols = [];
      const today = new Date();
      const dd = String(today.getDate()).padStart(2, '0');
      const mm = String(today.getMonth() + 1).padStart(2, '0');
      const yyyy = today.getFullYear();
      const isoHoje = `${yyyy}-${mm}-${dd}`;
      // 🔑 Chave com ANO: "01/01/2027 (Adm)". Sem o ano, o sort não
      // distingue 31/12 de 01/01.
      const colName = `${dd}/${mm}/${yyyy} (Adm)`;

      if (!r.customGasometriaCols.includes(colName)) r.customGasometriaCols.push(colName);
      if (!r.gasometriaHistory[colName]) r.gasometriaHistory[colName] = {};
      r.gasometriaHistory[colName]["_data"] = isoHoje;
      r.gasometriaHistory[colName]["_hora"] = physioData.gasoHora;
      if (physioData.gaso_pH) r.gasometriaHistory[colName]["pH"] = physioData.gaso_pH;
      if (physioData.gaso_pCO2) r.gasometriaHistory[colName]["pCO2"] = physioData.gaso_pCO2;
      if (physioData.gaso_PaO2) r.gasometriaHistory[colName]["PaO2"] = physioData.gaso_PaO2;
      if (physioData.gaso_BE) r.gasometriaHistory[colName]["BE"] = physioData.gaso_BE;
      if (physioData.gaso_HCO3) r.gasometriaHistory[colName]["HCO3"] = physioData.gaso_HCO3;
      if (physioData.gaso_SatO2) r.gasometriaHistory[colName]["SatO2"] = physioData.gaso_SatO2;
      if (physioData.gaso_FiO2) r.gasometriaHistory[colName]["FiO2"] = physioData.gaso_FiO2;
      if (physioData.gaso_PF) r.gasometriaHistory[colName]["P/F"] = physioData.gaso_PF;
    }

    // Ref + estado + save
    patientsRef.current[activeTab] = r;
    setPatients(prev => {
      const novos = [...prev];
      novos[activeTab] = r;
      patientsRef.current[activeTab] = r;
      return novos;
    });

    if (typeof save === "function") {
      save(r, "Fisioterapia: Realizou a Admissão Completa (Avaliação Inicial, Parâmetros Ventilatórios e Escalas)");
    }

    // =========================================================================
    // 🧠 MÁGICA DE INTELIGÊNCIA CLÍNICA DO TEXTO (GERADOR)
    // =========================================================================

    // 1. SISTEMA RESPIRATÓRIO (Buscando a 1ª FR registrada em bh.vitals)
    let padraoRespiratorio = "Padrão respiratório eupneico";
    if (r.bh && r.bh.vitals) {
      const hoursArray = Object.keys(r.bh.vitals).sort(); // Ordena horas, ex: "08:00", "10:00"
      if (hoursArray.length > 0) {
        const earliestHour = hoursArray[0];
        const frValueStr = r.bh.vitals[earliestHour]["FR (irpm)"];
        if (frValueStr) {
          const frValue = parseInt(frValueStr);
          if (frValue < 12) padraoRespiratorio = "Padrão respiratório bradipneico";
          else if (frValue > 20) padraoRespiratorio = "Padrão respiratório taquipneico";
        }
      }
    }

    // =========================================================================
    // 🧠 AJUSTE DE FLUXO E CONCORDÂNCIA CLÍNICA (TOSSE E SECREÇÃO)
    // =========================================================================
    let tosseESecrecaoText = "";

    const tosseStatus = physioData.tosse?.toLowerCase(); // "eficaz", "ineficaz", "ausente"

    if (tosseStatus === "ausente") {
      if (physioData.secrecao) {
        // Cenário raro, mas possível (ex: paciente não tosse, mas aspira secreção em via aérea)
        tosseESecrecaoText = `Ausência de tosse espontânea, porém com presença de secreção traqueobrônquica de aspecto ${physioData.secrecaoAspecto?.toLowerCase() || "..."}, coloração ${physioData.secrecaoColoracao?.toLowerCase() || "..."}, em ${physioData.secrecaoQtd?.toLowerCase() || "pouca"} quantidade.`;
      } else {
        // Cenário padrão ouro: sem tosse e sem secreção
        tosseESecrecaoText = "Ausência de tosse e de secreção traqueobrônquica.";
      }
    } else {
      // Se a tosse for Eficaz ou Ineficaz
      const detalheSecrecao = physioData.secrecao
        ? `com presença de secreção traqueobrônquica de aspecto ${physioData.secrecaoAspecto?.toLowerCase() || "..."}, coloração ${physioData.secrecaoColoracao?.toLowerCase() || "..."}, em ${physioData.secrecaoQtd?.toLowerCase() || "pouca"} quantidade.`
        : "com ausência de secreção traqueobrônquica.";
        
      tosseESecrecaoText = `Apresenta tosse ${tosseStatus || "não avaliada"}, ${detalheSecrecao}`;
    }

    const desconfortoText = physioData.desconfortoRespiratorio
      ? `com uso de musculatura acessória, com sinais de desconforto respiratório (${Array.isArray(physioData.sinaisDesconforto) ? physioData.sinaisDesconforto.join(", ") : "não especificado"}).`
      : "sem uso de musculatura acessória, sem sinais de desconforto respiratório.";

    // 2. SISTEMA CARDIOVASCULAR (Nova Lógica Baseada em DVA + 1ª PAM do Dia)
    const usaDVA = r.cardio?.dva === true;
    const isFem = r.sexo === "F"; 
    
    // Padrão inicial caso não encontre a PAM na base
    let hemodinamicaStatus = usaDVA 
      ? (isFem ? "Hemodinamicamente compensada" : "Hemodinamicamente compensado") 
      : "Hemodinamicamente estável";

    // Busca o valor da primeira PAM inserida no balanço hídrico
    if (r.bh && r.bh.vitals) {
      const hoursArray = Object.keys(r.bh.vitals).sort(); // Ordena os horários ("10:00", "11:00"...)
      if (hoursArray.length > 0) {
        const earliestHour = hoursArray[0];
        const pamValueStr = r.bh.vitals[earliestHour]["PAM"]; // Puxa a PAM do primeiro horário
        
        if (pamValueStr) {
          const pamValue = parseInt(pamValueStr);
          
          if (!usaDVA) {
            hemodinamicaStatus = "Hemodinamicamente estável";
          } else if (usaDVA && pamValue >= 65) {
            hemodinamicaStatus = isFem ? "Hemodinamicamente compensada" : "Hemodinamicamente compensado";
          } else if (usaDVA && pamValue < 65) {
            hemodinamicaStatus = "Hemodinamicamente instável";
          }
        }
      }
    }
    
    const dvaText = usaDVA ? `em uso de DVA (${r.cardio?.drogasDVA?.join(", ") || "não especificadas"})` : "sem uso de DVA";

    // 3. SISTEMA NERVOSO
    // Tenta pegar do r.admissionData, r.admissaoMedica ou r.neuro
    const nivelConsciencia = r.admissionData?.conscienciaBasal || r.admissaoMedica?.conscienciaBasal || r.neuro?.glasgowBasalText || "Nível de consciência não informado";
    const sedado = r.neuro?.sedacao === true || r.neuro?.sedacao === "Sim" || r.admissaoMedica?.sedacao === "Sim";
    const sedadoText = sedado ? "sedado" : "sem sedação";
    
    const drogasSedativas = r.neuro?.drogasSedacao || r.admissaoMedica?.drogasSedacao || [];
    const drogasSedText = sedado && drogasSedativas.length > 0 ? `, em uso de ${drogasSedativas.join(" e ")} em BIC` : "";
    
    // Lógica Inteligente RASS vs Glasgow
    let rassGcs = "Glasgow não avaliado";
    const rassValue = r.neuro?.rass || r.admissaoMedica?.rass;

    if (rassValue) {
      rassGcs = `RASS ${rassValue}`;
    } else {
      // Extrator de números do Firebase (ex: "4 - Espontânea" -> 4)
      const getGcsVal = (s) => parseInt(s?.split(" ")[0]) || 0;
      
      const aoStr = r.admissaoMedica?.ecg_ao || r.neuro?.glasgowAO;
      const rvStr = r.admissaoMedica?.ecg_rv || r.neuro?.glasgowRV;
      const rmStr = r.admissaoMedica?.ecg_rm || r.neuro?.glasgowRM;

      if (aoStr || rvStr || rmStr) {
        const ao = getGcsVal(aoStr);
        const rm = getGcsVal(rmStr);
        
        let rv = 0;
        let rvDisplay = "";
        
        // Verifica se o paciente está intubado (1T)
        if (rvStr?.startsWith("1T") || rvStr?.startsWith("T")) {
           rv = 1; 
           rvDisplay = "T";
        } else {
           rv = getGcsVal(rvStr);
           rvDisplay = rv.toString();
        }
        
        const totalGcs = ao + rv + rm;
        rassGcs = `Glasgow ${totalGcs} (AO:${ao} RV:${rvDisplay} RM:${rm})`;
      }
    }

    const pupilasText = r.admissionData?.pupilas || r.admissaoMedica?.pupilas || "não descritas";

    // 4. SISTEMA MUSCULOESQUELÉTICO E TEMPO VM
    const mrcScoreInt = parseInt(physioData.mrcScore);
    let forcaMuscularText;
    if (physioData.mrcNaoAvaliavel) {
      forcaMuscularText = "Força muscular não avaliada";
    } else {
      forcaMuscularText = (!isNaN(mrcScoreInt) && mrcScoreInt < 48) ? "Força muscular reduzida" : "Força muscular preservada";
    }
    const mrcDisplayText = physioData.mrcNaoAvaliavel ? "(MRC: não avaliável)" : `(MRC: ${physioData.mrcScore || "não testado"})`;

    let tempoVMText = "";
    if (physioData.suporte === "VM" && physioData.dataIntubacao) {
      const dataIOT = new Date(physioData.dataIntubacao + "T00:00:00");
      const diffTime = Math.abs(new Date() - dataIOT);
      const diffDays = Math.floor(diffTime / (1000 * 60 * 60 * 24));
      tempoVMText = `\nTempo de VM: D${diffDays}`;
    }

    // 5. PARÂMETROS E DISPOSITIVOS
    let paramText = "-";
    if (physioData.suporte === "VM") {
      if (physioData.parametro === "VCV") paramText = `Vt: ${physioData.volCorrente || "-"}ml | PEEP: ${physioData.peep || "-"} | FR: ${physioData.fr || "-"} | T.ins: ${physioData.tIns || "-"} | I:E: ${physioData.relIE || "-"} | FiO2: ${physioData.fiO2 || "-"}%`;
      else if (physioData.parametro === "PCV") paramText = `PC: ${physioData.pressaoControlada || "-"}cmH2O | PEEP: ${physioData.peep || "-"} | FR: ${physioData.fr || "-"} | T.ins: ${physioData.tIns || "-"} | I:E: ${physioData.relIE || "-"} | FiO2: ${physioData.fiO2 || "-"}%`;
      else if (physioData.parametro === "PSV") paramText = `PS: ${physioData.pressaoSuporte || "-"}cmH2O | PEEP: ${physioData.peep || "-"} | FiO2: ${physioData.fiO2 || "-"}%`;
    } else if (physioData.suporte === "VNI") {
      paramText = `Modo: ${physioData.parametro || "-"} | FiO2: ${physioData.fiO2 || "-"}%`;
    } else if (physioData.suporte === "Venturi") {
      paramText = `FiO2: ${physioData.fiO2 || "-"}%`;
    } else if (["Cateter Nasal", "Máscara não reinalante", "Macronebulização por TQT"].includes(physioData.suporte)) {
      paramText = `Fluxo: ${physioData.fluxo || "-"} L/min`;
    }

    const gasoText = physioData.gasoHora ? `${physioData.gasoHora}h - pH: ${physioData.gaso_pH || "-"} | pCO2: ${physioData.gaso_pCO2 || "-"} | PaO2: ${physioData.gaso_PaO2 || "-"} | BE: ${physioData.gaso_BE || "-"} | HCO3: ${physioData.gaso_HCO3 || "-"} | SatO2: ${physioData.gaso_SatO2 || "-"} | FiO2: ${physioData.gaso_FiO2 || "-"} | P/F: ${physioData.gaso_PF || "-"}` : "Não realizada.";

    let dispositivosText = [];
    if (physioData.filtroHMEF) dispositivosText.push(`Filtro HMEF (Instalação: ${physioData.dataHMEF ? physioData.dataHMEF.split('-').reverse().join('/') : "não informada"})`);
    if (physioData.sistemaFechado) dispositivosText.push(`Sistema Fechado de Aspiração (Instalação: ${physioData.dataSFA ? physioData.dataSFA.split('-').reverse().join('/') : "não informada"})`);
    if (physioData.cuff) dispositivosText.push(`Pressão do Cuff: ${physioData.cuff} cmH2O`);
    const blocoDispositivos = dispositivosText.length > 0 ? `\n\nDISPOSITIVOS DE VIA AÉREA:\n${dispositivosText.join("\n")}` : "";

// =========================================================================
// 6. GERADOR DE TEXTO (TEXTO FINAL EXATO)
// =========================================================================
const text = `ADMISSÃO FISIOTERAPÊUTICA
 
--- HISTÓRIA E DIAGNÓSTICOS ---
HISTÓRIA CLÍNICA:
${r.admissionData?.historia || "Não informada no sistema médico."}
 
DIAGNÓSTICOS AGUDOS:
${r.admissionData?.diagAgudos || "Não informados no sistema médico."}
 
HPP:
${r.admissionData?.diagCronicos || "Não informados no sistema médico."}
 
NÍVEL DE CONSCIÊNCIA BASAL: ${r.admissionData?.conscienciaBasal || "Não informado no sistema médico."}

--- AVALIAÇÃO POR SISTEMAS ---

SISTEMA RESPIRATÓRIO:
${padraoRespiratorio}.
Expansibilidade torácica ${physioData.expansibilidadeTipo?.toLowerCase() || "não avaliada"}, com predomínio ${physioData.expansibilidadePredominio?.toLowerCase() || "não avaliado"}.
Ausculta pulmonar: ${physioData.auscultaPulmonar || "Não avaliada."}
${tosseESecrecaoText}
Paciente ${desconfortoText}
 
SISTEMA CARDIOVASCULAR:
Paciente ${hemodinamicaStatus}, ${dvaText}.
 
SISTEMA NERVOSO: 
Paciente ${nivelConsciencia}, ${sedadoText}${drogasSedText}, ${rassGcs}. Pupilas: ${pupilasText}.
 
SISTEMA MUSCULOESQUELÉTICO:
${forcaMuscularText} ${mrcDisplayText}. Tônus muscular ${physioData.tonusMuscular?.toLowerCase() || "não avaliado"}. ${physioData.retracoesMusculares ? "Com" : "Sem"} sinais de retrações musculares.
Amplitude de movimento ${physioData.amplitudeMovimento?.toLowerCase() || "não avaliada"} ${physioData.amplitudeMovimento === 'Reduzida' && physioData.amplitudeDescricao ? `em ${physioData.amplitudeDescricao}` : ""}.
Mobilidade no leito (IMS): ${physioData.ims || "Não avaliada"}.
 
FUNCIONALIDADE: 
${r.admissionData?.mobilidadeBasal || "Não informada no sistema médico."}
 
--- SUPORTE VENTILATÓRIO ---
Suporte Atual: ${physioData.suporte || "Não informado"}${tempoVMText}
Parâmetros: ${paramText}
 
--- GASOMETRIA DE ADMISSÃO ---
${gasoText}${blocoDispositivos}

--- CONDUTAS FISIOTERAPÊUTICAS ---
${physioData.condutas || "Nenhuma conduta descrita."}`;

    setShowPhysioModal(false);
    
    if(typeof setGeneratedPhysioText === 'function') {
      setGeneratedPhysioText(text);
    }
  };

  const copyToClipboardFallback = (text) => {
    const textArea = document.createElement("textarea");
    textArea.value = text;
    document.body.appendChild(textArea);
    textArea.focus();
    textArea.select();
    try {
      document.execCommand("copy");
      alert("Evolução copiada com sucesso!");
    } catch (err) {
      alert(
        "Não foi possível copiar automaticamente. Selecione o texto e pressione Ctrl+C."
      );
    }
    document.body.removeChild(textArea);
  };

  const handleAddCustomExam = () => {
    const n = prompt("Nome do Novo Exame:");
    if (n) {
      const up = [...patients];
      if (!up[activeTab].customExamRows) up[activeTab].customExamRows = [];
      up[activeTab].customExamRows.push(n);
      setPatients(up);
      save(up[activeTab]);
    }
  };

  const handleLockSAPS3 = async () => { // 🔥 Adicionamos o 'async' aqui
    const up = [...patients];
    const p = up[activeTab];
    const calc = calculateSAPS3Score(p);

    // 1. TRAVA O SAPS 3
    if (!p.saps3) p.saps3 = {};
    p.saps3.isLocked = true;
    p.saps3.lockedScore = calc.score;
    p.saps3.lockedProb = calc.prob;
    p.saps3.lockedDetails = calc.details;

    // 2. SUTURA: CARIMBO AUTOMÁTICO NA EVOLUÇÃO MÉDICA
    if (!p.medical) p.medical = {};
    const evolucaoAtual = p.medical.evolucao || "";
    const textoSaps = `\n\n--- ADMISSÃO ---\nEscore SAPS 3: ${calc.score} pontos (Mortalidade Estimada: ${calc.prob}%).\n----------------\n`;

    if (!evolucaoAtual.includes("Escore SAPS 3:")) {
      p.medical.evolucao = evolucaoAtual + textoSaps;
      alert("SAPS 3 Calculado, Travado e carimbado na Evolução Médica com sucesso!");
    } else {
      alert("SAPS 3 Travado com sucesso!");
    }

    // 3. SALVA O ESTADO LOCAL DO PACIENTE
    setPatients(up);
    if (typeof save === "function") save(p, "SAPS 3 Travado Definitivo");

    // 4. 🔥 O NOVO PASSO: ENVIA A FOTO DEFINITIVA PARA A AUDITORIA DO GESTOR
    try {
      const historicoRef = collection(db, "indicadores_performance");
      await addDoc(historicoRef, {
        cpf: p.cpf || "SEM_CPF",
        idInternacao: p.idInternacao || `${p.cpf || 'SEM_CPF'}_${Date.now()}`,
        tipo: "SAPS 3",
        dataRegistro: serverTimestamp(),
        valor: calc.score, 
        probabilidadeMorte: calc.prob,
        respostas: calc.details, // O array detalhado que o modal vai ler
        nomePaciente: p.nome,
        periodo: {
            mes: new Date().getMonth() + 1,
            ano: new Date().getFullYear()
        }
      });
      console.log("Auditoria do SAPS 3 salva no banco de gestão.");
      
      // =========================================================================
      // 💡 AUDITORIA: Registra o Travamento Oficial
      // =========================================================================
      if (typeof registrarLogAuditoria === "function") {
        registrarLogAuditoria(
          "SAPS 3: TRAVADO", 
          `Score: ${calc.score} pontos | Mortalidade Prevista: ${calc.prob}%`, 
          `Leito ${activeTab + 1}`, 
          p.nome
        );
      }

    } catch (e) {
      console.error("Erro ao salvar indicador SAPS3 definitivo:", e);
    }
  };

  const handleUnlockSAPS3 = () => {
    if (!window.confirm("Atenção: Destravar o SAPS 3 fará com que a pontuação seja recalculada com os dados atuais de sinais e exames. Deseja continuar?")) return;
    const up = [...patients];
    const p = up[activeTab];
    if (p.saps3) {
      p.saps3.isLocked = false;
    }
    setPatients(up);
    save(p);

    // =========================================================================
    // 💡 AUDITORIA: Alerta Crítico de Destravamento
    // =========================================================================
    if (typeof registrarLogAuditoria === "function") {
      registrarLogAuditoria(
        "SAPS 3: DESTRAVADO (ALERTA DE SEGURANÇA)", 
        `O cálculo definitivo do SAPS 3 foi reaberto para edição.`, 
        `Leito ${activeTab + 1}`, 
        p.nome
      );
    }
  };

  const generateAIEvolution = async (dadosDoTimeout = null) => {
    const pacienteAlvo = currentPatient;          // snapshot: vale mesmo se trocar de leito
    const pacienteGerandoId = pacienteAlvo?.id;
    setErroEvolucaoIA("");
    setIsGeneratingAI(true);
    let success = false;
    let lastError = "Iniciando...";

    try {
      const envKey = import.meta.env.VITE_GEMINI_API_KEY_MED;
      const currentKey = envKey || window.apiKey || "";

      if (!currentKey || currentKey.length < 10 || currentKey === "undefined") {
        throw new Error(`Chave inválida. Valor recebido: ${currentKey}`);
      }

      const safeNum = (val) => {
        const n = parseFloat(String(val).replace(",", "."));
        return isNaN(n) ? 0 : n;
      };

      // --- IDENTIFICAÇÃO DE GÊNERO ---
      const isFem = pacienteAlvo.sexo === 'F';
      const sexoPaciente = isFem ? 'A paciente' : 'O paciente';
      const mantemSe = 'Mantém-se'; 

      // 1. SINAIS VITAIS (COM CONTAGEM DE EPISÓDIOS)
      const vitals = pacienteAlvo.bh?.vitals || {};
      let tempMax = 0;
      let hasSpo2 = false;

      // Contadores de episódios
      let epFebre = 0, epHipotermia = 0;
      let epTaquicardia = 0, epBradicardia = 0;
      let epTaquipneia = 0, epBradipneia = 0;
      let epHipotensao = 0, epHipertensao = 0;
      let epSpo2Rasa = 0, epSpo2Baixa = 0;

      Object.values(vitals).forEach((v) => {
        if (!v) return;
        // Temperatura
        const t = safeNum(v["Temp (ºC)"]);
        if (t > tempMax) tempMax = t;
        if (t >= 37.8) epFebre++;
        if (t > 0 && t < 35.0) epHipotermia++;
        // SpO2
        const s = safeNum(v["SpO2 (%)"]);
        if (s > 0) {
          hasSpo2 = true;
          if (s >= 89 && s <= 92) epSpo2Rasa++;
          if (s < 89) epSpo2Baixa++;
        }
        // FC
        const fc = safeNum(v["FC (bpm)"]);
        if (fc > 0) {
          if (fc > 100) epTaquicardia++;
          if (fc < 60) epBradicardia++;
        }
        // PAS
        const pas = safeNum(v["PAS"]);
        if (pas > 0) {
          if (pas < 90) epHipotensao++;
          if (pas > 160) epHipertensao++;
        }
        // FR
        const fr = safeNum(v["FR (ipm)"]) || safeNum(v["FR (irpm)"]) || safeNum(v["FR"]);
        if (fr > 0) {
          if (fr > 20) epTaquipneia++;
          if (fr < 12) epBradipneia++;
        }
      });

      // Helper: monta a frase dos episódios SEM repetir o prefixo.
      // ep === 1 → entra na lista "apresentou um episódio de X, Y e Z"
      // ep >= 2 → vira estado/adjetivo (ex.: "febril", "taquicárdico")
      const montarStatusEpisodios = (itens, normalLabel = "", opts = {}) => {
        const {
          prefixoSingular = "apresentou um episódio de",
          prefixoMultiplo = "apresentou episódios de"
        } = opts;

        const unicos = [];
        const persist = [];
        itens.forEach(({ ep, singular, multiLabel }) => {
          if (ep === 1) unicos.push(singular);
          else if (ep >= 2) persist.push(multiLabel);
        });

        const blocos = [];
        if (unicos.length === 1) {
          blocos.push(`${prefixoSingular} ${unicos[0]}`);
        } else if (unicos.length > 1) {
          const lista = unicos.length === 2
            ? `${unicos[0]} e ${unicos[1]}`
            : `${unicos.slice(0, -1).join(", ")} e ${unicos[unicos.length - 1]}`;
          blocos.push(`${prefixoMultiplo} ${lista}`);
        }
        persist.forEach((p) => {
          if (p && !blocos.includes(p)) blocos.push(p);
        });

        return blocos.length === 0 ? normalLabel : blocos.join(" e ");
      };

      // TEMPERATURA
      let tempStatus;
      if (epFebre === 0 && epHipotermia === 0) {
        tempStatus = "afebril";
      } else {
        tempStatus = montarStatusEpisodios([
          { ep: epFebre, singular: "febre", multiLabel: "febril" },
          { ep: epHipotermia, singular: "hipotermia", multiLabel: isFem ? "hipotérmica" : "hipotérmico" }
        ], "afebril");
      }

      // ── "Mantém-se" só cabe quando a temperatura é um ESTADO
      // ("afebril", "febril"). Quando montarStatusEpisodios devolve narrativa
      // ("apresentou um episódio de febre..."), o verbo não pode entrar,
      // senão a saída sai como "Mantém-se apresentou um episódio de febre".
      const tempEhEpisodio = /^apresentou\b/i.test(tempStatus);
      const linhaTemperatura = tempEhEpisodio
        ? "[TEMPERATURA], [LEUCOMETRIA] e [ATB]."
        : `${mantemSe} [TEMPERATURA], [LEUCOMETRIA] e [ATB].`;

      // SPO2
      let spo2Status = "sem registro de SpO2";
      if (hasSpo2) {
        if (epSpo2Rasa === 0 && epSpo2Baixa === 0) {
          spo2Status = "mantendo boa SpO2";
        } else {
          spo2Status = montarStatusEpisodios([
            { ep: epSpo2Baixa, singular: "baixa SpO2", multiLabel: "com baixa SpO2" },
            { ep: epSpo2Rasa, singular: "SpO2 rasa", multiLabel: "com SpO2 rasa" }
          ], "mantendo boa SpO2");
        }
      }

      // FC
      const fcStatus = montarStatusEpisodios([
        { ep: epTaquicardia, singular: "taquicardia", multiLabel: isFem ? "taquicárdica" : "taquicárdico" },
        { ep: epBradicardia, singular: "bradicardia", multiLabel: isFem ? "bradicárdica" : "bradicárdico" }
      ], isFem ? "eucárdica" : "eucárdico");

      // PA
      // O rótulo padrão vira constante para poder ser suprimido depois,
      // quando a instabilidade hemodinâmica for conhecida.
      const PA_NORMAL = "com bom controle pressórico";
      const paStatus = montarStatusEpisodios([
        { ep: epHipotensao, singular: "hipotensão", multiLabel: isFem ? "hipotensa" : "hipotenso" },
        { ep: epHipertensao, singular: "hipertensão", multiLabel: isFem ? "hipertensa" : "hipertenso" }
      ], PA_NORMAL);

      // FR (novo) — entra na mesma frase da SpO2, por isso usa o conector "com"
      const frStatus = montarStatusEpisodios([
        { ep: epTaquipneia, singular: "taquipneia", multiLabel: isFem ? "taquipneica" : "taquipneico" },
        { ep: epBradipneia, singular: "bradipneia", multiLabel: isFem ? "bradipneica" : "bradipneico" }
      ], "", { prefixoSingular: "com", prefixoMultiplo: "com" });

      // 2. ESTADO GERAL E NEURO
      const egSalvo = dadosDoTimeout?.estadoGeral || pacienteAlvo.medical?.estadoGeral || "REG";
      const egExtenso = egSalvo === "BEG" ? "BEG" : (egSalvo === "MEG" ? "MEG" : "REG");
      const sedacaoText = pacienteAlvo.neuro?.sedacao ? (isFem ? "sedada" : "sedado") : "sem sedação";
      const nivelConsciencia = pacienteAlvo.medical?.nivelConsciencia || pacienteAlvo.neuro?.nivelConsciencia || pacienteAlvo.admissionData?.exameNeuro || "nível de consciência não informado";

      // 👇 Lógica para omitir o Nível de Consciência se o paciente estiver sedado
      const isSedado = pacienteAlvo.neuro?.sedacao || nivelConsciencia.toUpperCase() === "SEDADO";
      const formatoObrigatorioLinha1 = isSedado 
        ? `${sexoPaciente} encontra-se em [ESTADO GERAL], [SEDAÇÃO], [SUPORTE RESPIRATÓRIO], [SPO2].`
        : `${sexoPaciente} encontra-se em [ESTADO GERAL], [NÍVEL DE CONSCIÊNCIA], [SEDAÇÃO], [SUPORTE RESPIRATÓRIO], [SPO2].`;
      const dadosConsciencia = isSedado ? "" : `- [NÍVEL DE CONSCIÊNCIA]: ${nivelConsciencia}\n      `;

      // 3. RESPIRATÓRIO
      const suporte = pacienteAlvo.physio?.suporte || "Ar ambiente";
      let suporteText = "";
      if (suporte === "VM") suporteText = "em VM por TOT";
      else if (suporte.toLowerCase() === "ar ambiente") suporteText = "em ar ambiente";
      else suporteText = `em uso de ${suporte}`;

      // FiO2: só mostra se NÃO estiver em VM
      const isVM = suporte === "VM";
      const fio2Val = pacienteAlvo.physio?.fiO2;
      const fio2Num = safeNum(fio2Val);
      const fio2Text = (!isVM && fio2Num > 0) ? ` em FiO2 de ${fio2Num}%` : "";
      const suporteFinal = `${suporteText}${fio2Text}`;

      // 4. HEMODINÂMICO 
      const usaDVA = pacienteAlvo.cardio?.dva === true; 
      let hemodinamicaStatus = usaDVA ? (isFem ? "Hemodinamicamente compensada" : "Hemodinamicamente compensado") : "Hemodinamicamente estável";
      
      if (pacienteAlvo.bh?.gains && typeof BH_HOURS !== 'undefined') {
        let noraVals = [];
        BH_HOURS.forEach(h => {
          const v = pacienteAlvo.bh.gains[h]?.["Noradrenalina"];
          if (v) noraVals.push(safeNum(v));
        });
        if (noraVals.length >= 2) {
          const last = noraVals[noraVals.length - 1];
          const prev = noraVals[noraVals.length - 2];
          if (last > prev) hemodinamicaStatus = "Hemodinamicamente instável"; 
        }
      }
      // ============================================================
      // PA: "com bom controle pressórico" só aparece quando o paciente
      // NÃO está instável. Afirmar bom controle pressórico e instabilidade
      // na mesma frase é contradição clínica.
      // Episódios registrados (hipotensão/hipertensão) são preservados.
      // ============================================================
      const instavelHemodinamico = hemodinamicaStatus === "Hemodinamicamente instável";
      const paFinal = (instavelHemodinamico && paStatus === PA_NORMAL) ? "" : paStatus;
      // DVA: Noradrenalina sempre por último (padrão de leitura da evolução)
      const drogasDVAOrdenadasEvo = [...(pacienteAlvo.cardio?.drogasDVA || [])].sort((a, b) => {
        const ehNora = (d) => String(d || "").toLowerCase().includes("noradrenalina");
        return (ehNora(a) ? 1 : 0) - (ehNora(b) ? 1 : 0);
      });
      const dvaText = usaDVA ? `em uso de DVA (${drogasDVAOrdenadasEvo.join(", ")})` : "sem uso de DVA";

      // 5. RENAL
      // TRS: o checkbox "Paciente em Hemodiálise (TRS)" grava nas duas abas
      // (medical e enfermagem) — lê das duas para não depender de qual foi tocada.
      const emTRS = currentPatient?.medical?.hemodialise === true
                 || currentPatient?.enfermagem?.hemodialise === true;
      const prefixoTRS = emTRS ? "Em TRS, " : "";
      const diureseNum = parseFloat(calculateDiurese12hMlKgH(pacienteAlvo));
      const diureseStatus = (!isNaN(diureseNum) && diureseNum < 0.5) ? "Baixa diurese" : "Boa diurese";
      
      const crclNum = parseFloat(calculateCreatinineClearance(pacienteAlvo));
      let renalStatus = "sem cálculo de função renal";
      
      if (!isNaN(crclNum)) {
        if (crclNum >= 90) renalStatus = "com função renal normal";
        else if (crclNum >= 60) renalStatus = "com redução leve da função renal";
        else if (crclNum >= 30) renalStatus = "com falha moderada da função renal";
        else renalStatus = "com falha severa da função renal";
      }

     // 6. LABORATORIAL
      const parseLeuco = (val) => {
        if (!val) return 0;
        let n = parseFloat(String(val).replace(",", "."));
        if (isNaN(n)) return 0;
        if (n > 0 && n < 200) n = n * 1000;
        return n;
      };

      let leucoVal = parseLeuco(pacienteAlvo.labs?.today?.leuco);
      if (!leucoVal) leucoVal = parseLeuco(pacienteAlvo.labs?.yesterday?.leuco);
      if (!leucoVal) leucoVal = parseLeuco(pacienteAlvo.labs?.dayBefore?.leuco);

      let leucoStatus = "sem dados recentes de leucometria";
      if (leucoVal > 0) {
        if (leucoVal < 5000) leucoStatus = "com leucopenia";
        else if (leucoVal <= 10000) leucoStatus = "com leucometria normal";
        else if (leucoVal <= 12000) leucoStatus = "com leucocitose discreta";
        else if (leucoVal <= 20000) leucoStatus = "com leucocitose";
        else leucoStatus = "com leucocitose importante";
      }

      const atbValidado = dadosDoTimeout?.atbs || pacienteAlvo.medical?.antibioticosTextoIA || "";
      const atbsFinal = (!atbValidado || atbValidado.toLowerCase() === "nenhum") ? "sem uso de antibióticos ativos" : `em uso de ${atbValidado}`;

      // 7. GASTRO E DIETA
      // ============================================================
      // REGRA DO DIA ASSISTENCIAL: o BH roda de 07h de D-1 até 06h de D.
      // As horas 00h–06h gravadas no bh_previous pertencem a HOJE.
      // ============================================================
      const EH_MADRUGADA = (h) => {
        const m = String(h).match(/(\d{1,2})/);
        if (!m) return false;
        return Number(m[1]) < 7;
      };

      const valorPositivo = (v) => {
        const s = String(v ?? "").trim().toLowerCase();
        if (!s) return false;
        if (["não", "nao", "n", "-", "0", "0,0", "ausente", "nega", "negado",
             "sem", "nunca", "nenhuma", "nenhum", "n/a", "na"].includes(s)) return false;
        if (/^\+{1,}$/.test(s)) return true;
        if (["s", "sim", "presente", "positivo", "normal", "ok", "realizado", "fez"].includes(s)) return true;
        const num = parseFloat(s.replace(",", "."));
        if (!isNaN(num)) return num > 0;
        return false;
      };

      const lerPerda = (cel, perda) => {
        if (!cel) return undefined;
        if (perda === "Vômitos") return cel["Vômitos"] ?? cel["Vômito"] ?? cel["Vomitos"] ?? cel["Vomito"];
        if (perda === "Diarreia") return cel["Diarreia"] ?? cel["Diarreias"];
        if (perda === "Evacuação") return cel["Evacuação"] ?? cel["Evacuacao"] ?? cel["Fezes"];
        return cel[perda];
      };

      const temPerdaEmHoras = (bh, perda, filtroHora) => {
        if (!bh || !bh.losses) return false;
        for (const h of Object.keys(bh.losses)) {
          if (filtroHora && !filtroHora(h)) continue;
          if (valorPositivo(lerPerda(bh.losses[h] || {}, perda))) return true;
        }
        return false;
      };

      // Hoje = BH atual + madrugada (00-06) do bh_previous
      const perdaHoje = (perda) =>
        temPerdaEmHoras(pacienteAlvo.bh, perda, null) ||
        temPerdaEmHoras(pacienteAlvo.bh_previous, perda, EH_MADRUGADA);

      // Ontem = bh_previous EXCETO a madrugada
      const perdaOntem = (perda) =>
        temPerdaEmHoras(pacienteAlvo.bh_previous, perda, (h) => !EH_MADRUGADA(h));

      // ---------- EVACUAÇÃO: sempre expressa em dias decorridos ----------
      const evacNoBH = (bh, somenteMadrugada) => {
        if (!bh || !bh.losses) return null;
        const horas = Object.keys(bh.losses).sort().reverse();
        for (const h of horas) {
          if (somenteMadrugada && !EH_MADRUGADA(h)) continue;
          if (valorPositivo(lerPerda(bh.losses[h] || {}, "Evacuação"))) return h;
        }
        return null;
      };

      const diasEvacNoHistorico = () => {
        const hist = pacienteAlvo.historico_bh;
        if (!Array.isArray(hist) || !hist.length) return null;
        let menor = null;
        for (const item of hist) {
          if (!item || !item.losses) continue;
          if (!evacNoBH(item, false)) continue;
          let dRef = null;
          if (/^\d{4}-\d{2}-\d{2}$/.test(item.date)) {
            const [y, m, d] = item.date.split("-");
            dRef = new Date(Number(y), Number(m) - 1, Number(d));
          } else {
            const mm = String(item.date).match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
            if (mm) {
              const ano = mm[3] ? (mm[3].length === 2 ? 2000 + Number(mm[3]) : Number(mm[3])) : new Date().getFullYear();
              dRef = new Date(ano, Number(mm[2]) - 1, Number(mm[1]));
            }
          }
          if (!dRef) continue;
          const hoje = new Date();
          hoje.setHours(0, 0, 0, 0);
          const d = Math.round((hoje.getTime() - dRef.getTime()) / 86400000);
          if (d < 0) continue;
          if (menor === null || d < menor) menor = d;
        }
        return menor;
      };

      let evacDias = null;

      if (evacNoBH(pacienteAlvo.bh, false)) {
        evacDias = 0;
      } else if (evacNoBH(pacienteAlvo.bh_previous, true)) {
        evacDias = 0;
      } else if (evacNoBH(pacienteAlvo.bh_previous, false)) {
        evacDias = 1;
      } else {
        const dHist = diasEvacNoHistorico();
        if (dHist !== null) {
          evacDias = dHist;
        } else {
          const dataEvac = pacienteAlvo.gastro?.dataUltimaEvacuacao;
          if (dataEvac && typeof calculateEvacDays === "function") {
            const calc = calculateEvacDays(dataEvac);
            const n = parseInt(String(calc).replace(/\D/g, ""), 10);
            if (!isNaN(n)) evacDias = n;
          }
        }
      }

      const evacTexto = evacDias === null
        ? "sem registro de evacuação nesta internação"
        : evacDias === 0
          ? "evacuou hoje"
          : evacDias === 1
            ? "evacuou há 1 dia"
            : `evacuou há ${evacDias} dias`;

      // ---------- VÔMITOS E DIARREIA: somente hoje ou ontem ----------
      const quandoPerda = (perda) => {
        if (perdaHoje(perda)) return "hoje";
        if (perdaOntem(perda)) return "ontem";
        return "";
      };

      const diarreiaText = quandoPerda("Diarreia");
      const vomitoText = quandoPerda("Vômitos");

      const partesTGI = [];
      if (vomitoText) partesTGI.push(`vômito ${vomitoText}`);
      if (diarreiaText) partesTGI.push(`diarreia ${diarreiaText}`);

      let tgiIntercorrencias = "";
      if (partesTGI.length === 1) {
        tgiIntercorrencias = ` Houve registro de ${partesTGI[0]}.`;
      } else if (partesTGI.length === 2) {
        tgiIntercorrencias = ` Houve registro de ${partesTGI[0]} e ${partesTGI[1]}.`;
      }

      // ---------- GLICEMIA (HGT) — episódios do BH atual do dia assistencial ----------
      // Fonte: bh (dia assistencial em curso, 07h D-1 → 06h D).
      // Chave do campo no BH: "HGT (mg/dL)".
      // Limiares: hipoglicemia < 70 | hiperglicemia > 180 mg/dL.
      const LIMIAR_HIPO = 70;
      const LIMIAR_HIPER = 180;

      const ehChaveHGT = (k) => /^hgt/i.test(String(k || "").trim());

      // Varre gains, losses e vitals do BH e devolve um item por HORA
      // com HGT preenchido (> 0). A deduplicação por hora evita contar duas
      // vezes caso o campo apareça em mais de uma categoria na mesma hora.
      const coletarHGTPorHora = (bh) => {
        const achados = [];
        if (!bh || typeof bh !== "object") return achados;
        const horasVistas = new Set();
        ["gains", "losses", "vitals"].forEach((cat) => {
          const mapa = bh[cat];
          if (!mapa || typeof mapa !== "object") return;
          Object.keys(mapa).forEach((hora) => {
            if (horasVistas.has(hora)) return;
            const celulas = mapa[hora];
            if (!celulas || typeof celulas !== "object") return;
            const chaveHGT = Object.keys(celulas).find(ehChaveHGT);
            if (!chaveHGT) return;
            const v = safeNum(celulas[chaveHGT]);
            if (!(v > 0)) return;
            horasVistas.add(hora);
            achados.push({ hora, valor: v });
          });
        });
        return achados;
      };

      const hgtHoras = coletarHGTPorHora(pacienteAlvo.bh);
      const episodiosHipo = hgtHoras.filter((r) => r.valor < LIMIAR_HIPO).length;
      const episodiosHiper = hgtHoras.filter((r) => r.valor > LIMIAR_HIPER).length;

      let glicemiaStatus = "";
      if (episodiosHipo > 0 && episodiosHiper > 0) {
        // Tipos mistos: disglicemia tem precedência
        glicemiaStatus = "apresentando disglicemia";
      } else if (episodiosHipo >= 2) {
        glicemiaStatus = isFem ? "manteve-se hipoglicêmica" : "manteve-se hipoglicêmico";
      } else if (episodiosHiper >= 2) {
        glicemiaStatus = isFem ? "manteve-se hiperglicêmica" : "manteve-se hiperglicêmico";
      } else if (episodiosHipo === 1) {
        glicemiaStatus = "apresentou um episódio de hipoglicemia";
      } else if (episodiosHiper === 1) {
        glicemiaStatus = "apresentou um episódio de hiperglicemia";
      } else if (hgtHoras.length === 0) {
        // Nenhum HGT registrado no dia → não afirma controle glicêmico
        glicemiaStatus = "";
      } else {
        glicemiaStatus = isFem ? "manteve-se euglicêmica" : "manteve-se euglicêmico";
      }

      // ============================================================
      // VIA DE DIETA — usa nutri.via + nutri.viasMistas
      // A aba de Nutrição grava a composição em `viasMistas` (array com
      // 'Oral', 'Enteral', 'Parenteral'). Sem consultar esse array, a
      // evolução saía apenas "mista".
      // ============================================================
      const formatarViaDieta = (nutri) => {
        const n = nutri || {};
        const bruto = String(n.via || '').trim();

        const juntar = (lista) => {
          if (lista.length === 1) return lista[0];
          if (lista.length === 2) return `${lista[0]} e ${lista[1]}`;
          return `${lista.slice(0, -1).join(', ')} e ${lista[lista.length - 1]}`;
        };

        const normaliza = (s) =>
          String(s ?? '').toLowerCase().normalize('NFD')
            .replace(/[\u0300-\u036f]/g, '').trim();

        const viaNormalizada = normaliza(bruto);

        if (!viaNormalizada) return 'Dieta não informada';

        if (['zero', 'dieta zero', 'jejum', 'npo', 'nvpo'].includes(viaNormalizada)) {
          return 'Dieta zero';
        }

        // MISTA: composição vem de viasMistas
        if (viaNormalizada === 'mista' || viaNormalizada === 'dieta mista') {
          const ORDEM = ['oral', 'enteral', 'parenteral'];
          const marcadas = (Array.isArray(n.viasMistas) ? n.viasMistas : [])
            .map(normaliza)
            .filter((v) => ORDEM.includes(v));

          const vias = ORDEM.filter((v) => marcadas.includes(v));

          if (vias.length === 0) {
            console.warn('[EVOLUCAO] via = "Mista" sem viasMistas preenchido — saída sem composição.');
            return 'Dieta mista';
          }
          if (vias.length === 1) return `Dieta ${vias[0]}`;
          return `Dieta mista (${juntar(vias)})`;
        }

        // Simples: Oral / Enteral / Parenteral
        return `Dieta ${viaNormalizada}`;
      };

      const viaDieta = formatarViaDieta(pacienteAlvo.nutri);

      // 8. O PROMPT PARA A IA (APENAS O BLOCO DE EVOLUÇÃO)
      const promptText = `Você é um médico intensivista. Redija a evolução ESTRITAMENTE no formato exato fornecido abaixo.
      NÃO adicione introduções e não invente dados. Siga exatamente a estrutura fornecida.
      FORMATO OBRIGATÓRIO:
      ${formatoObrigatorioLinha1}
      ${paFinal ? '[HEMODINÂMICA], [DVA], [FC], [PA].' : '[HEMODINÂMICA], [DVA], [FC].'}
      ${prefixoTRS}[DIURESE], [FUNÇÃO RENAL].
      ${linhaTemperatura}
      [VIA DIETA], [GLICEMIA]. [EVACUAÇÃO]. [TGI]
      DADOS CLÍNICOS REAIS:
      - [ESTADO GERAL]: ${egExtenso}
      ${dadosConsciencia}- [SEDAÇÃO]: ${sedacaoText}
      - [SUPORTE RESPIRATÓRIO]: ${suporteFinal}
      - [SPO2]: ${spo2Status}
      ${frStatus ? `- [FR]: ${frStatus}\n      ` : ''}- [HEMODINÂMICA]: ${hemodinamicaStatus}
      - [DVA]: ${dvaText}
      - [FC]: ${fcStatus}
      ${paFinal ? `- [PA]: ${paFinal}\n      ` : ''}
      - [DIURESE]: ${diureseStatus}
      - [FUNÇÃO RENAL]: ${renalStatus}
      - [TEMPERATURA]: ${tempStatus}
      - [LEUCOMETRIA]: ${leucoStatus}
      - [ATB]: ${atbsFinal}
      - [VIA DIETA]: ${viaDieta}
      - [GLICEMIA]: ${glicemiaStatus || 'sem registro de glicemia capilar'}
      - [EVACUAÇÃO]: ${evacTexto}
      - [TGI]: ${tgiIntercorrencias}
      INSTRUÇÃO FINAL: Se o campo [TGI] contiver texto, você DEVE transcrevê-lo exatamente após a última evacuação. Se [TGI] estiver vazio, finalize a frase após a [EVACUAÇÃO]. Se [FR] existir, inclua-o na primeira linha logo após a SpO2, sem quebra de linha. Transcreva [VIA DIETA] EXATAMENTE como recebido, incluindo o parêntese quando houver (ex.: "Dieta mista (oral e enteral)"). Em seguida, na MESMA frase e separada por vírgula, transcreva [GLICEMIA] literalmente. Encerre essa frase com ponto. Depois abra nova frase para a [EVACUAÇÃO], com inicial maiúscula. Se [TGI] contiver texto, transcreva-o na sequência. NUNCA escreva apenas "mista" — o rótulo completo da via é obrigatório. Se o campo [PA] NÃO constar dos DADOS CLÍNICOS REAIS, não escreva nada sobre controle pressórico nem sobre pressão arterial: encerre a frase hemodinâmica após o [FC]. Se [TEMPERATURA] começar por "apresentou", NUNCA escreva "Mantém-se" antes dele — inicie a frase diretamente por "Apresentou". Quando a frase da diurese começar por "Em TRS,", escreva o que segue em minúscula (ex.: "Em TRS, baixa diurese, com falha severa da função renal.").`;

      // 9. LOOP DE MODELOS (GEMINI)
      const models = ["gemini-2.5-flash", "gemini-2.5-pro"];
      
      for (const model of models) {
        try {
          const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${currentKey}`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ contents: [{ parts: [{ text: promptText }] }] })
          });

          const data = await response.json();

          if (data.error) {
            lastError = `API ${data.error.code}: ${data.error.message}`;
            continue;
          }

          if (data.candidates && data.candidates[0]?.content?.parts?.[0]?.text) {
            let aiEvolucaoClinica = data.candidates[0].content.parts[0].text.trim();

            // Correção determinística: se a IA repetir o "Mantém-se" do
            // template antes de um verbo narrativo ("apresentou"), remove o
            // verbo e capitaliza, já que a frase começa o período.
            aiEvolucaoClinica = aiEvolucaoClinica.replace(
              /\bMant[eé]m-se\s+(apresentou\b)/gi,
              (_, verbo) => verbo.charAt(0).toUpperCase() + verbo.slice(1)
            );

            // ── "Em TRS" na frase de diurese/função renal ──
            // Garante o prefixo (se a IA omitir) E deixa em minúscula o que o
            // segue (a IA copia "[DIURESE]" que começa com maiúscula).
            if (emTRS) {
              aiEvolucaoClinica = aiEvolucaoClinica.replace(
                /(^|\n)([^\n]*\bdiurese\b[^\n]*)/i,
                (m, sep, linha) => {
                  // Já contém "Em TRS" em qualquer posição → só normaliza a caixa
                  if (/em\s+trs/i.test(linha)) {
                    const normalizada = linha.replace(
                      /(em\s+trs\s*[,:;-]?\s*)(\S)/i,
                      (_, pre, letra) => `${pre}${letra.toLowerCase()}`
                    );
                    return `${sep}${normalizada}`;
                  }
                  // Não tem o prefixo → acrescenta, com minúscula no início
                  const limpa = linha.replace(/^\s+/, '');
                  const min = limpa.charAt(0).toLowerCase() + limpa.slice(1);
                  return `${sep}Em TRS, ${min}`;
                }
              );
            }

            // ---------- GARANTIA DETERMINÍSTICA DA GLICEMIA ----------
            // A IA pode omitir a frase de glicemia mesmo recebendo o dado no prompt
            // (o formato obrigatório não tem slot dedicado a ela). Quando isso ocorre,
            // inserimos a frase à força logo após a menção à via de dieta.
            if (glicemiaStatus) {
              const normalizar = (s) => String(s || "")
                .toLowerCase()
                .normalize("NFD")
                .replace(/[\u0300-\u036f]/g, "");

              if (!normalizar(aiEvolucaoClinica).includes(normalizar(glicemiaStatus))) {
                // Procura a primeira frase que cita a dieta: "Dieta ... ."
                const m = aiEvolucaoClinica.match(/dieta[^.!?\n]*[.!?]/i);
                if (m && typeof m.index === "number") {
                  const inicio = m.index;
                  const fim = inicio + m[0].length;
                  const semPonto = m[0].replace(/[.!?]\s*$/, "");
                  aiEvolucaoClinica =
                    aiEvolucaoClinica.slice(0, inicio) +
                    `${semPonto}, ${glicemiaStatus}.` +
                    aiEvolucaoClinica.slice(fim);
                } else {
                  // Sem menção à dieta no texto: acrescenta ao final do bloco
                  const frase = glicemiaStatus.charAt(0).toUpperCase() + glicemiaStatus.slice(1);
                  aiEvolucaoClinica += ` ${frase}.`;
                }
                console.warn("[EVOLUCAO] Glicemia ausente na saída da IA — inserida pelo carimbador.");
              }
            }
            
            // =========================================================================
            // 🧠 CARIMBADOR AUTOMÁTICO: MONTAGEM DO DOCUMENTO FINAL COM ESTRUTURA FIXA
            // =========================================================================
            
            const adm = pacienteAlvo.admissionData || pacienteAlvo.admissoes || {};
            const origem = adm.origem || "Não informada";
            const historia = adm.historia || "Sem registro";
            const diagAgudos = adm.diagAgudos || "Sem registro";
            // HPP: prioriza o campo permanente (pacientes.hppComorbidades), que é
            // o que é editado na MedicalDashboard. Só cai no valor da admissão
            // (congelado) quando o permanente ainda estiver vazio.
            let hppPermanente = "";
            try {
              const cpfHpp = cpfDigitos(pacienteAlvo.cpf || adm.cpf || "");
              if (cpfHpp) {
                const pacHpp = await acharPacientePorCpf(cpfHpp);
                if (pacHpp?.id) hppPermanente = await lerHppComorbidades(pacHpp.id);
              }
            } catch (e) {
              console.warn("[SYS4U] Falha ao ler HPP permanente para a evolução:", e);
            }
            const hpp = hppPermanente || adm.diagCronicos || "Sem registro";
            // MUC: prioriza o campo do prontuário permanente (o que é editado
            // na História Clínica do MedicalDashboard). Só cai no valor da
            // admissão (congelado) quando o permanente ainda estiver vazio.
            let mucPermanente = "";
            try {
              const cpfMuc = cpfDigitos(pacienteAlvo.cpf || adm.cpf || "");
              if (cpfMuc) {
                const pacMuc = await acharPacientePorCpf(cpfMuc);
                if (pacMuc?.id) mucPermanente = await lerMedicamentosUsoHabitual(pacMuc.id);
              }
            } catch (e) {
              console.warn("[SYS4U] Falha ao ler MUC permanente para a evolução:", e);
            }
            const medsHabituais = mucPermanente || adm.medicamentos || "Sem registro";
            
            const saps3Val = pacienteAlvo.saps3?.lockedScore || pacienteAlvo.saps3?.score || "N/A";
            
            // Puxando Exame Físico (do Modal/Aba Médica)
            const exGeral = pacienteAlvo.medical?.exameGeral || "Bom estado geral.";
            const exResp = pacienteAlvo.medical?.exameAR || "Sem alterações relevantes.";
            const exAcv = pacienteAlvo.medical?.exameACV || "RCR em 2T, bulhas normofonéticas, sem sopros.";
            const exAbd = pacienteAlvo.medical?.exameABD || "Sem alterações relevantes.";
            const exExt = pacienteAlvo.medical?.exameExtremidades || "Sem alterações relevantes.";

            // Puxando Exames e Conduta (Novos Campos)
            const examesComp = pacienteAlvo.medical?.examesComplementares || "Aguardando resultados / Sem exames descritos.";
            const conduta = pacienteAlvo.medical?.condutaPlano || "Mantidas condutas prévias. Monitoramento contínuo.";
            const obsImportantes = pacienteAlvo.medical?.observacoesImportantes || "Sem observações adicionais.";

            // Formatando listas de Sedação e DVA
            const sedacaoList = pacienteAlvo.neuro?.sedacao && pacienteAlvo.neuro?.drogasSedacao?.length > 0 
              ? pacienteAlvo.neuro.drogasSedacao.join(", ") 
              : "Sem uso de sedativos em bomba";

            // DVA: a Noradrenalina é sempre a ÚLTIMA da lista,
            // pois logo após ela é concatenada a dose (mcg/kg/min).
            const drogasDVAOrdenadas = [...(pacienteAlvo.cardio?.drogasDVA || [])].sort((a, b) => {
              const ehNora = (d) => String(d || "").toLowerCase().includes("noradrenalina");
              const aNora = ehNora(a) ? 1 : 0;
              const bNora = ehNora(b) ? 1 : 0;
              return aNora - bNora;
            });
            const dvaList = pacienteAlvo.cardio?.dva && drogasDVAOrdenadas.length > 0 
              ? drogasDVAOrdenadas.join(", ") 
              : "Sem uso de drogas vasoativas";
            
            // Busca a dose mais recente de Noradrenalina no BH
            let noraDoseText = "";
            const dvaDrugs = pacienteAlvo.cardio?.drogasDVA || [];
            if (dvaDrugs.includes("Noradrenalina")) {
              const gains = pacienteAlvo.bh?.gains || {};
              const sortedHours = Object.keys(gains).sort().reverse();
              let noraMlHour = 0;
              for (const hora of sortedHours) {
                const entry = gains[hora];
                if (entry && entry["Noradrenalina"]) {
                  noraMlHour = parseFloat(String(entry["Noradrenalina"]).replace(",", ".")) || 0;
                  if (noraMlHour > 0) break;
                }
              }
              if (noraMlHour > 0) {
                const dose = calculateNoraDose(pacienteAlvo, noraMlHour);
                if (dose) noraDoseText = ` (${dose} mcg/kg/min)`;
              }
            }

            const neuro = pacienteAlvo.neuro || {};
            // Glasgow/RASS
            let glasgowRassLine = "";
            if (neuro?.sedacao) {
              if (neuro.rass) {
                const rassNum = parseInt(neuro.rass) || 0;
                glasgowRassLine = `RASS: ${neuro.rass}`;
                // Justificativa obrigatória quando RASS ≤ -3
                if (rassNum <= -3 && neuro.justificativaRASS) {
                  glasgowRassLine += ` (Justificativa: ${neuro.justificativaRASS})`;
                }
              }
            } else {
              const ao = parseInt(neuro?.glasgowAO) || 0;
              const rm = parseInt(neuro?.glasgowRM) || 0;
              const rvStr = neuro?.glasgowRV || "";
              if (neuro?.glasgowAO || rvStr || neuro?.glasgowRM) {
                if (rvStr.startsWith("T") || rvStr.startsWith("1 - T")) {
                  glasgowRassLine = `Glasgow: ${ao + rm}T`;
                } else {
                  const rv = parseInt(rvStr) || 0;
                  glasgowRassLine = `Glasgow: ${ao + rm + rv}`;
                }
              }
            }

            // Montando o Template Final
            const evolutionCompleta = `EVOLUÇÃO DIÁRIA
ORIGEM: ${origem}
SAPS3: ${saps3Val}

HISTÓRIA CLÍNICA:
${historia}

DIAGNÓSTICOS AGUDOS:
${diagAgudos}

HPP:
${hpp}

MEDICAMENTOS DE USO HABITUAL:
${medsHabituais}

EXAME FÍSICO:
GERAL: ${exGeral}
AR: ${exResp}
ACV: ${exAcv}
ABD.: ${exAbd}
EXTREMIDADES: ${exExt}

SEDAÇÃO: ${sedacaoList}
${glasgowRassLine}

DVA: ${dvaList}${noraDoseText}

EVOLUÇÃO E INTERCORRÊNCIAS:
${aiEvolucaoClinica}

OBSERVAÇÕES IMPORTANTES:
${obsImportantes}

EXAMES COMPLEMENTARES:
${examesComp}

CONDUTA:
${conduta}
`;

            // =========================================================================
            // 🚨 LOGICA DA CCIH: REGISTRO DE CULTURAS (CORREÇÃO DE ESTRUTURA)
            // =========================================================================
            try {
              if (dadosDoTimeout?.culturaColetadaHoje && dadosDoTimeout?.culturasTipos?.length > 0) {
                const { listaFinal, adicionadas, ignoradas } = inserirCulturasDoDia({
                  listaAtual: pacienteAlvo?.culturas?.lista || [],
                  tipos: dadosDoTimeout.culturasTipos,
                  outroDetalhe: dadosDoTimeout.culturaOutroDetalhe,
                  origem: 'evolucao'
                });
                if (currentPatient?.id === pacienteGerandoId) {
                  updateNested("culturas", "lista", listaFinal);
                }
                if (adicionadas.length > 0) {
                  updateNested("culturas", "lista", listaFinal);
                }
                if (ignoradas.length > 0) {
                  console.info('[CCIH] Culturas já registradas hoje (ignoradas):', ignoradas);
                }
              }
            } catch (ccihError) {
              console.error("Erro ao registrar cultura:", ccihError);
            }

            // ── Grava no PRÓPRIO paciente que pediu a geração ──
            if (pacienteGerandoId) {
              setPatients(prev => prev.map(p =>
                p?.id === pacienteGerandoId
                  ? { ...p, medical: { ...(p.medical || {}), evolucaoIA: evolutionCompleta } }
                  : p
              ));
              try {
                await updateDoc(doc(db, "leitos_uti", pacienteGerandoId), {
                  "medical.evolucaoIA": evolutionCompleta
                });
              } catch (eGrava) {
                console.error("[SYS4U] Falha ao gravar evolução IA:", eGrava);
                setErroEvolucaoIA("Falha ao gravar a evolução no prontuário.");
              }
            }
            success = true;
            break;
          }
        } catch (e) {
          lastError = `Falha de Rede: ${e.message}`;
        }
      }
    } catch (err) {
      lastError = `Erro de Processamento: ${err.message}`;
    }

    if (!success) setErroEvolucaoIA(`Erro ao gerar evolução: ${lastError}`);
    setIsGeneratingAI(false);
  };

  // ==========================================
  // FUNÇÕES PARA LIMPAR A HEMODIÁLISE (PADRÃO OFICIAL DO SISTEMA)
  // ==========================================
  const resetHDMedica = () => {
    if (window.confirm("ATENÇÃO: Deseja apagar a Prescrição Médica e a Evolução?")) {
      const up = [...patients];
      // Puxa o padrão vazio oficial do sistema
      up[activeTab].hd_prescricao = defaultPatient(activeTab).hd_prescricao;

      if (up[activeTab].hd_anotacoes) {
        up[activeTab].hd_anotacoes.nefro_texto = "";
      }
      setPatients(up);
      save(up[activeTab]);
    }
  };

  const resetHDTecnico = () => {
    if (window.confirm("ATENÇÃO: Deseja apagar Controles, Balanço e Insumos?")) {
      const up = [...patients];
      const def = defaultPatient(activeTab); // Padrão vazio oficial

      up[activeTab].hd_monitoramento = def.hd_monitoramento;
      up[activeTab].hd_balanco = def.hd_balanco;
      up[activeTab].hd_acesso = def.hd_acesso;
      up[activeTab].hd_insumos = def.hd_insumos;

      if (up[activeTab].hd_anotacoes) {
        up[activeTab].hd_anotacoes.inicio = "";
        up[activeTab].hd_anotacoes.termino = "";
        up[activeTab].hd_anotacoes.texto = "";
        up[activeTab].hd_anotacoes.tecnico = "";
      }
      setPatients(up);
      save(up[activeTab]);
    }
  };

  // --- 1. INICIAR ADMISSÃO DA NUTRIÇÃO (Campo Estéril) ---
  const handleNutriAdmission = () => {
    // CAMPO ESTÉRIL ABSOLUTO: Prancheta 100% vazia para não puxar lixo de memória.
    // ÚNICA exceção: o peso referido preenchido na ADMISSÃO MÉDICA (se houver).
    const pesoReferidoMedico = currentPatient?.medical?.pesoReferido || "";

    setNutriAdmissionData({
      // ===== DADOS BÁSICOS =====
      peso: pesoReferidoMedico ? String(pesoReferidoMedico) : "",
      tipoMedicaoPeso: pesoReferidoMedico ? "Referido" : "",
      etnia: currentPatient?.etnia || "",
      // ===== ANTROPOMETRIA (alimentam o cálculo do IMC / braço / sarcopenia) =====
      altura: "",
      alturaJoelho: "",
      circBraco: "",
      pct: "",
      circPanturrilha: "",
      amputacoes: [],
      aumentarPeso: false,
      // ===== NRS 2002 =====
      nrsInicial: [],
      nrsEstado: "",
      nrsGravidade: "",
      // ===== METAS E VIA =====
      metaCalTotal: "",
      metaCalDiaria: "",
      metaProtTotal: "",
      metaProtDiaria: "",
      risco_nutricional: "",
      via: "",
      tipoDietaEnteral: "",
      vazaoEnteral: "",
      modoEnteral: "",
      volumeTotalEnteral: "",
      vezesPorDiaEnteral: "",
      vazaoParenteral: "",
      viasMistas: [],      
      caracteristicasDieta: []
    });

    setShowNutriAdmissionModal(true);
  };

  // --- 2. VER ADMISSÃO DA NUTRIÇÃO (Leitura do Cofre) ---
  const handleViewNutriAdmission = () => {
    const p = currentPatient;
    if (!p) return;

    const cofreBase = p.admissaoNutricao || {};
    const ativo = p.nutri || {};
    // Campo de valor real no cofre vence; senão cai no prontuário ativo.
    const pick = (k) => {
      const vCofre = cofreBase[k];
      const temCofre = vCofre !== undefined && vCofre !== null && String(vCofre).trim() !== "";
      return temCofre ? vCofre : (ativo[k] !== undefined ? ativo[k] : "");
    };
    const cofre = {
      ...ativo,
      ...cofreBase,
      modoEnteral: pick("modoEnteral"),
      volumeTotalEnteral: pick("volumeTotalEnteral"),
      vezesPorDiaEnteral: pick("vezesPorDiaEnteral")
    };

    setNutriAdmissionData({
      // ===== DADOS BÁSICOS =====
      peso: cofre.peso || "",
      etnia: cofre.etnia || currentPatient?.etnia || "",
      tipoMedicaoPeso: cofre.tipoMedicaoPeso || "",
      // ===== ANTROPOMETRIA (alimentam o cálculo do IMC / braço / sarcopenia) =====
      altura: cofre.altura || "",
      alturaJoelho: cofre.alturaJoelho || "",
      circBraco: cofre.circBraco || "",
      pct: cofre.pct || "",
      circPanturrilha: cofre.circPanturrilha || "",
      amputacoes: Array.isArray(cofre.amputacoes) ? [...cofre.amputacoes] : [],
      aumentarPeso: !!cofre.aumentarPeso,
      // ===== NRS 2002 =====
      nrsInicial: Array.isArray(cofre.nrsInicial) ? [...cofre.nrsInicial] : [],
      nrsEstado: cofre.nrsEstado || "",
      nrsGravidade: cofre.nrsGravidade || "",
      // ===== METAS E VIA =====
      metaCalTotal: cofre.metaCalTotal || "",
      metaCalDiaria: cofre.metaCalDiaria || "",
      metaProtTotal: cofre.metaProtTotal || "",
      metaProtDiaria: cofre.metaProtDiaria || "",
      risco_nutricional: cofre.risco_nutricional || "",
      via: cofre.via || "",
      // ===== VIA DE ADMINISTRAÇÃO — subopções =====
      tipoDietaEnteral: cofre.tipoDietaEnteral || "",
      modoEnteral: cofre.modoEnteral || "",
      volumeTotalEnteral: cofre.volumeTotalEnteral || "",
      vezesPorDiaEnteral: cofre.vezesPorDiaEnteral || "",
      vazaoEnteral: cofre.vazaoEnteral || "",
      vazaoParenteral: cofre.vazaoParenteral || "",
      viasMistas: Array.isArray(cofre.viasMistas) ? [...cofre.viasMistas] : [],      
      caracteristicasDieta: Array.isArray(cofre.caracteristicasDieta) ? [...cofre.caracteristicasDieta] : []
    });

    setShowNutriAdmissionModal(true);
  };

  // --- 3. FINALIZAR ADMISSÃO DA NUTRIÇÃO (O Cofre Blindado) ---
  const handleFinalizeNutriAdmission = async () => {
    if (!nutriAdmissionData.peso || String(nutriAdmissionData.peso).trim() === "") {
      return alert("⚠️ O Peso Atual é OBRIGATÓRIO.\nSem esta informação, é impossível traçar as metas calóricas e proteicas do paciente na UTI.");
    }

    // 🔒 Trava de edição local — impede o listener de reverter o admitido:true
    editCountRef.current += 1;
    localEditRef.current = true;
    scheduleLocalEditRelease();

    // ✅ Base SÍNCRONA a partir do REF (nunca da prop/estado defasado)
    const r = patientsRef.current[activeTab]
      ? JSON.parse(JSON.stringify(patientsRef.current[activeTab]))
      : {};

    // ===== VALORES CALCULADOS (antropometria + NRS 2002) =====
    const deriv = calcularNutricaoDerivada(nutriAdmissionData, r);
    const metas = calcularMetasNutricionais(nutriAdmissionData.peso, deriv.classificacaoIMC, nutriAdmissionData.aumentarPeso);
    const calculados = {
      estaturaEstimada: deriv.estaturaEstimada !== null ? +deriv.estaturaEstimada.toFixed(1) : null,
      estaturaCorrigida: deriv.estaturaCorrigida !== null ? +deriv.estaturaCorrigida.toFixed(1) : null,
      pesoEstimado: deriv.pesoEstimado !== null ? +deriv.pesoEstimado.toFixed(1) : null,
      pesoCorrigido: deriv.pesoCorrigido !== null ? +deriv.pesoCorrigido.toFixed(1) : null,
      nrsEscore: deriv.nrsEscore,
      nrsClassificacao: deriv.nrsClassificacao,
      cmb: deriv.cmb !== null ? +deriv.cmb.toFixed(1) : null,
      amb: deriv.amb !== null ? +deriv.amb.toFixed(1) : null,
      adequacaoPCT: deriv.adequacaoPCT !== null ? +deriv.adequacaoPCT.toFixed(1) : null,
      adequacaoCMB: deriv.adequacaoCMB !== null ? +deriv.adequacaoCMB.toFixed(1) : null,
      adequacaoAMB: deriv.adequacaoAMB !== null ? +deriv.adequacaoAMB.toFixed(1) : null,
      classificacaoPCT: deriv.classificacaoPCT,
      classificacaoCMB: deriv.classificacaoCMB,
      classificacaoAMB: deriv.classificacaoAMB,
      imc: deriv.imc !== null ? +deriv.imc.toFixed(1) : null,
      classificacaoIMC: deriv.classificacaoIMC,
      sarcopeniaRisco: deriv.sarcopeniaRisco,
      classificacaoSarcopenia: deriv.classificacaoSarcopenia,
      metaCalTotal: metas.metaCaloricaTotal !== null ? Math.round(metas.metaCaloricaTotal) : null,
      metaProtTotal: metas.metaProteicaTotal !== null ? Math.round(metas.metaProteicaTotal) : null,
      fatorCalorico: metas.fatorCalorico,
      aumentarPeso: !!nutriAdmissionData.aumentarPeso
    };

    // Cofre imutável (nunca sobrescrito depois da 1ª admissão)
    if (!r.admissaoNutricao) {
      r.admissaoNutricao = {
        ...nutriAdmissionData,
        ...calculados,
        dataRegistroAdmissao: new Date().toISOString()
      };
    }

    // Prontuário ativo
    r.nutri = {
      ...(r.nutri || {}),
      ...nutriAdmissionData,
      ...calculados,
      admitido: true
    };

    if (nutriAdmissionData.etnia) {
      r.etnia = nutriAdmissionData.etnia;
    }

    // 1) Snapshot das métricas do momento da admissão — mesma função do botão
    //    "Salvar Métricas", operando sobre o objeto que vai ser salvo.
    //    Não grava sozinha: quem grava é o save() do passo 4 (uma escrita só).
    let pacienteFinal = r;
    if (typeof salvarMetricasNutricionais === "function") {
      const res = await salvarMetricasNutricionais({
        pacienteBase: r,
        derivado: deriv,
        silencioso: true,
        semConfirmacao: true,
        pularGravacaoDireta: true
      });
      if (res?.pacienteAtualizado) pacienteFinal = res.pacienteAtualizado;
    } else {
      console.warn("[NUTRI] salvarMetricasNutricionais indisponível — admissão salva SEM snapshot de métricas.");
    }

    // 2) Ref síncrono
    patientsRef.current[activeTab] = pacienteFinal;

    // 3) Estado
    setPatients(prev => {
      const novos = [...prev];
      novos[activeTab] = pacienteFinal;
      patientsRef.current[activeTab] = pacienteFinal;
      return novos;
    });

    // 4) Grava UMA vez — já com `admitido:true` e o snapshot no mesmo payload
    if (typeof save === "function") {
      save(pacienteFinal, `Nutrição: Admissão Finalizada (Peso: ${nutriAdmissionData.peso}kg | Risco: ${deriv.nrsClassificacao || "N/A"})`);
    }

    setShowNutriAdmissionModal(false);
  };

  const buildNursingAIPrompt = (p, registrosCarrinho = [], overrides = {}) => {
    if (!p) return "";
    const safeNum = (val) => {
      const n = parseFloat(String(val).replace(",", "."));
      return isNaN(n) ? 0 : n;
    };
    const isFem = p.sexo === 'F';
    // ══════════════════════════════════════════════════════════════
    // NORMALIZAÇÃO DE TEXTO + FONTE ÚNICA DO SUPORTE DE O₂
    // ══════════════════════════════════════════════════════════════
    const enfEnf = p.enfermagem || {};

    const SIGLAS = ['VM','VNI','SVD','SNE','CVC','PICC','TOT','TQT','RASS','DVA','AVP','NPT',
      'ECG','RCP','FAV','LOTE','LOTEP','IOT','FR','FC','PA','PAM','PAS','PAD','HGT','SF','BH',
      'UTI','PEEP','SpO₂','SpO2','FiO₂'];

    const ehSigla = (t) => {
      const limpo = String(t || '').replace(/[^A-Za-zÀ-ÿ0-9₂]/g, '');
      return !!limpo && SIGLAS.some(s => s.toUpperCase() === limpo.toUpperCase());
    };

    // minúscula na 1ª letra, preservando siglas (para valores de select)
    const minus = (valor) => {
      const s = String(valor ?? '').trim();
      if (!s) return '';
      if (ehSigla(s.split(/\s+/)[0])) return s;
      return s.charAt(0).toLowerCase() + s.slice(1);
    };

    // CAIXA ALTA → caixa de frase, preservando siglas
    const semCaixaAlta = (valor) => {
      const s = String(valor ?? '').trim();
      if (!s) return '';
      if (/[a-záéíóúâêôãõç]/.test(s)) return s;
      const tokens = s.split(/\s+/).map(t => (ehSigla(t) ? t : t.toLowerCase()));
      const out = tokens.join(' ');
      return out.charAt(0).toUpperCase() + out.slice(1);
    };

    const normalizarMeio = (valor) => minus(semCaixaAlta(valor));

    // remove pontuação final (fonte do ponto duplo)
    const limparFim = (valor) => String(valor ?? '').trim().replace(/[\s.;,:\-–—]+$/g, '');

    // achados multilinha do Abdome → uma frase com "; "
    const juntarAchados = (valor) => {
      const bruto = String(valor ?? '').trim();
      if (!bruto) return '';
      return bruto
        .split(/\r?\n|;/)
        .map(t => limparFim(t).trim())
        .filter(Boolean)
        .map(minus)
        .join('; ');
    };

    const normaliza = (s) => String(s ?? '').toLowerCase()
      .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
      .replace(/\s+/g, ' ').trim();

    const classeSuporte = (valor) => {
      const t = normaliza(valor);
      if (!t) return '';
      if (/vni|nao invasiva/.test(t)) return 'vni';
      if (/(^|\b)vm(\b|$)|ventilacao mecanica|\btot\b|intubad/.test(t)) return 'vm';
      if (/tqt|traqueo/.test(t)) return 'tqt';
      if (/ar ambiente|ambiente/.test(t)) return 'ar';
      if (/venturi/.test(t)) return 'venturi';
      if (/reinalante/.test(t)) return 'reinalante';
      if (/cateter|^cn(\b|$)/.test(t)) return 'cn';
      return t;
    };

    const SUPORTE_O2_FRASE = {
      ar: 'ar ambiente',
      cn: 'cateter nasal',
      venturi: 'máscara de Venturi',
      reinalante: 'máscara não reinalante',
      vm: 'ventilação mecânica',
      vni: 'ventilação não invasiva (VNI)',
      tqt: 'macronebulização por traqueostomia',
    };

    // FONTE ÚNICA: enfermagem (diária) tem precedência; médico como reserva.
    const suporteEnf = String(enfEnf.suporteO2 || '').trim();
    const suporteMed = String(p.physio?.suporte || '').trim();
    if (suporteEnf && suporteMed &&
        classeSuporte(suporteEnf) !== classeSuporte(suporteMed)) {
      console.warn('[EVOLUCAO-ENF] Suporte de O₂ divergente (enfermagem × médico)', {
        enfermagem: suporteEnf, medical: suporteMed, paciente: p.nome, leito: p.leito,
      });
    }
    const suporteFonte = suporteEnf || suporteMed || 'Ar Ambiente';
    const suporteO2Frase = SUPORTE_O2_FRASE[classeSuporte(suporteFonte)] || minus(suporteFonte);
    const ehSuporteVentilatorio = ['vm', 'vni', 'tqt'].includes(classeSuporte(suporteFonte));
    // 1. NEUROLÓGICO
    const sedacaoText = p.neuro?.sedacao ? "em sedação contínua" : "sem sedação contínua";
    const glasgowAO = p.neuro?.glasgowAO ? parseInt(p.neuro.glasgowAO) : 0;
    const glasgowRV = p.neuro?.glasgowRV?.startsWith("T") ? 1 : (parseInt(p.neuro?.glasgowRV) || 0);
    const glasgowRM = p.neuro?.glasgowRM ? parseInt(p.neuro.glasgowRM) : 0;
    const glasgowTotal = (glasgowAO + glasgowRV + glasgowRM) || "NT";
    const rass = p.neuro?.rass || "NT";
    const neuroFrase = p.neuro?.sedacao
      ? `${sedacaoText}, com RASS ${rass}`
      : `${sedacaoText}, com Glasgow ${glasgowTotal}`;
    // 2. SINAIS VITAIS — análise completa de TODOS os registros do dia (com contagem de episódios)
    const vitals = p.bh?.vitals || {};
    let hasSpo2 = false;
    let tempMax = 0, tempMin = 0;
    let epFebre = 0, epHipotermia = 0;
    let epTaquicardia = 0, epBradicardia = 0;
    let epTaquipneia = 0, epBradipneia = 0;
    let epHipotensao = 0, epHipertensao = 0;
    let epSpo2Rasa = 0, epSpo2Baixa = 0;
    let fcMax = 0, fcMin = 0;
    let frMax = 0, frMin = 0;
    let pasMax = 0, pasMin = 0;
    let spo2Min = 100;
    let primeiraPAD = "", primeiraPAM = "";
    Object.entries(vitals).forEach(([hora, v]) => {
      if (!v) return;
      // Temperatura
      const t = safeNum(v["Temp (ºC)"]);
      if (t > 0) {
        if (t > tempMax) tempMax = t;
        if (tempMin === 0 || t < tempMin) tempMin = t;
        if (t >= 37.8) epFebre++;
        if (t < 35.0) epHipotermia++;
      }
      // SpO2
      const s = safeNum(v["SpO2 (%)"]);
      if (s > 0) {
        hasSpo2 = true;
        if (s < spo2Min) spo2Min = s;
        if (s >= 89 && s <= 92) epSpo2Rasa++;
        if (s < 89) epSpo2Baixa++;
      }
      // FC
      const fc = safeNum(v["FC (bpm)"]);
      if (fc > 0) {
        if (fc > fcMax) fcMax = fc;
        if (fcMin === 0 || fc < fcMin) fcMin = fc;
        if (fc > 100) epTaquicardia++;
        if (fc < 60) epBradicardia++;
      }
      // PAS
      const pas = safeNum(v["PAS"]);
      if (pas > 0) {
        if (pas > pasMax) pasMax = pas;
        if (pasMin === 0 || pas < pasMin) pasMin = pas;
        if (pas < 90) epHipotensao++;
        if (pas > 160) epHipertensao++;
      }
      // PAD
      const pad = safeNum(v["PAD"]);
      if (pad > 0 && !primeiraPAD) primeiraPAD = String(pad);
      // PAM
      const pam = safeNum(v["PAM"]);
      if (pam > 0 && !primeiraPAM) primeiraPAM = String(pam);
      // FR
      const fr = safeNum(v["FR (irpm)"]) || safeNum(v["FR (ipm)"]) || safeNum(v["FR"]);
      if (fr > 0) {
        if (fr > frMax) frMax = fr;
        if (frMin === 0 || fr < frMin) frMin = fr;
        if (fr > 20) epTaquipneia++;
        if (fr < 12) epBradipneia++;
      }
    });
    // Status de FC
    let fcStatus;
    if (epTaquicardia === 0 && epBradicardia === 0) {
      fcStatus = isFem ? "Normocárdica" : "Normocárdico";
    } else {
      const parts = [];
      if (epTaquicardia > 0) parts.push(epTaquicardia === 1 ? "1 episódio de taquicardia" : "Taquicárdica");
      if (epBradicardia > 0) parts.push(epBradicardia === 1 ? "1 episódio de bradicardia" : "Bradicárdica");
      fcStatus = parts.join(" e ");
    }
    // Status de FR — CLASSIFICAÇÃO por episódios, sem valores numéricos.
    // Limiar: 2 ou mais episódios (mesmo critério da regra 8 para FC e PA).
    let frStatus;
    if (epTaquipneia >= 2) frStatus = isFem ? "Taquipneica" : "Taquipneico";
    else if (epBradipneia >= 2) frStatus = isFem ? "Bradipneica" : "Bradipneico";
    else frStatus = isFem ? "Eupneica" : "Eupneico";

    // Status de SpO₂ — CLASSIFICAÇÃO por episódios, sem valores numéricos.
    let spo2Status;
    if (!hasSpo2) spo2Status = "sem registro de SpO₂";
    else if (epSpo2Baixa >= 2) spo2Status = "SpO₂ baixa";
    else if (epSpo2Rasa >= 2) spo2Status = "SpO₂ rasa";
    else spo2Status = "boa saturação periférica";
    // Status de PA
    let paStatus;
    if (epHipotensao === 0 && epHipertensao === 0) {
      paStatus = "normotensa";
    } else {
      const parts = [];
      if (epHipotensao > 0) parts.push(epHipotensao === 1 ? "1 episódio de hipotensão" : "hipotensa");
      if (epHipertensao > 0) parts.push(epHipertensao === 1 ? "1 episódio de hipertensão" : "hipertensa");
      paStatus = parts.join(" e ");
    }
    // Status de Temperatura
    let tempStatus;
    if (epFebre === 0 && epHipotermia === 0) {
      tempStatus = "afebril";
    } else {
      const parts = [];
      if (epFebre > 0) parts.push(epFebre === 1 ? "1 episódio de febre" : "febril");
      if (epHipotermia > 0) parts.push(epHipotermia === 1 ? "1 episódio de hipotermia" : "hipotérmico");
      tempStatus = parts.join(" e ");
    }
    // 3. RESPIRATÓRIO — suporte + classificação + SpO₂ + secreção.
    // SEM valor de FR e SEM valor de SpO₂ (regra clínica do serviço).
    const secrecaoTexto = p.physio?.secrecao
      ? `presença de secreção (${p.physio?.secrecaoAspecto || "N/A"}, ${p.physio?.secrecaoColoracao || "N/A"}${p.physio?.secrecaoQuantidade ? `, ${p.physio.secrecaoQuantidade}` : ""})`
      : "sem evidência de secreções em via aérea";

    // Esforço só entra quando é anormal e fora de suporte ventilatório —
    // "sem esforço" ao lado de "eupneico" seria redundante.
    const esforcoNorm = normaliza(enfEnf.esforcoRespiratorio || "");
    const esforcoFrase = (!ehSuporteVentilatorio && ["leve", "moderado", "severo"].includes(esforcoNorm))
      ? `com esforço ventilatório ${esforcoNorm}`
      : "";

    const respFrase = [
      `Em ${suporteO2Frase}`,
      minus(frStatus),
      minus(spo2Status),
      esforcoFrase,
      secrecaoTexto,
    ].filter(Boolean).join(", ") + ".";
    // 4. CARDIOVASCULAR
    const usaDVA = p.cardio?.dva === true;
    let hemodinamicaStatus = "Compensado hemodinamicamente";
    if (usaDVA && p.bh?.gains && typeof BH_HOURS !== 'undefined') {
      let noraVals = [];
      BH_HOURS.forEach((h) => {
        const v = p.bh.gains[h]?.["Noradrenalina"];
        if (v !== undefined && v !== "") {
          const num = parseFloat(String(v).replace(",", "."));
          if (!isNaN(num)) noraVals.push(num);
        }
      });
      if (noraVals.length > 0) {
        const last3 = noraVals.slice(-3);
        let instavel = false;
        if (last3.length === 2) instavel = last3[1] > last3[0];
        else if (last3.length >= 3) instavel = last3[2] > last3[1] || (last3[2] === last3[1] && last3[1] > last3[0]);
        hemodinamicaStatus = instavel ? "Hemodinamicamente instável" : "Compensado hemodinamicamente";
      }
    } else if (!usaDVA) {
       hemodinamicaStatus = "Estável hemodinamicamente";
    }
    const fcStatusOld = fcMax > 100 ? (isFem ? "taquicárdica" : "taquicárdico") : (fcMin > 0 && fcMin < 60 ? (isFem ? "bradicárdica" : "bradicárdico") : (isFem ? "normocárdica" : "normocárdico"));
    const paStatusOld = (pasMin > 0 && pasMin < 90) ? (isFem ? "hipotensa" : "hipotenso") : (pasMax > 160 ? (isFem ? "hipertensa" : "hipertenso") : (isFem ? "normotensa" : "normotenso"));
    const dvaFrase = usaDVA ? `(em uso de DVA: ${p.cardio?.drogasDVA?.join(", ") || "N/A"})` : "(sem uso de DVA)";
    const cardioFrase = `${hemodinamicaStatus} ${dvaFrase}, apresentando-se ${fcStatusOld} e ${paStatusOld}`;
    // 5. DIGESTÓRIO — MESMA lógica da evolução médica (dia assistencial 07h→06h).
    // Ordem de precedência da última evacuação:
    //   1) bh atual ................................ evacuou hoje
    //   2) bh_previous na madrugada 00h-06h ........ evacuou hoje
    //   3) bh_previous fora da madrugada ........... evacuou há 1 dia
    //   4) historico_bh (dia mais recente) ......... evacuou há N dias
    //   5) gastro.dataUltimaEvacuacao .............. N dias (cálculo)
    //   6) nenhuma ................................. sem registro
    const EH_MADRUGADA = (h) => {
      const m = String(h).match(/(\d{1,2})/);
      return m ? Number(m[1]) < 7 : false;
    };
    const valorPositivo = (v) => {
      const s = String(v ?? "").trim().toLowerCase();
      if (!s) return false;
      if (["não","nao","n","-","0","0,0","ausente","nega","negado","sem","nunca","nenhuma","nenhum","n/a","na"].includes(s)) return false;
      if (/^\+{1,}$/.test(s)) return true;
      if (["s","sim","presente","positivo","normal","ok","realizado","fez"].includes(s)) return true;
      const num = parseFloat(s.replace(",", "."));
      return !isNaN(num) ? num > 0 : false;
    };
    const lerPerda = (cel, perda) => {
      if (!cel) return undefined;
      if (perda === "Vômitos") return cel["Vômitos"] ?? cel["Vômito"] ?? cel["Vomitos"] ?? cel["Vomito"];
      if (perda === "Diarreia") return cel["Diarreia"] ?? cel["Diarreias"];
      if (perda === "Evacuação") return cel["Evacuação"] ?? cel["Evacuacao"] ?? cel["Fezes"];
      return cel[perda];
    };
    const temPerdaEmHoras = (bh, perda, filtroHora) => {
      if (!bh || !bh.losses) return false;
      for (const h of Object.keys(bh.losses)) {
        if (filtroHora && !filtroHora(h)) continue;
        if (valorPositivo(lerPerda(bh.losses[h] || {}, perda))) return true;
      }
      return false;
    };
    const perdaHoje = (perda) =>
      temPerdaEmHoras(p.bh, perda, null) ||
      temPerdaEmHoras(p.bh_previous, perda, EH_MADRUGADA);
    const perdaOntem = (perda) =>
      temPerdaEmHoras(p.bh_previous, perda, (h) => !EH_MADRUGADA(h));
    const evacNoBH = (bh, somenteMadrugada) => {
      if (!bh || !bh.losses) return null;
      const horas = Object.keys(bh.losses).sort().reverse();
      for (const h of horas) {
        if (somenteMadrugada && !EH_MADRUGADA(h)) continue;
        if (valorPositivo(lerPerda(bh.losses[h] || {}, "Evacuação"))) return h;
      }
      return null;
    };
    const diasEvacNoHistorico = () => {
      const hist = p.historico_bh;
      if (!Array.isArray(hist) || !hist.length) return null;
      let menor = null;
      for (const item of hist) {
        if (!item || !item.losses) continue;
        if (!evacNoBH(item, false)) continue;
        let dRef = null;
        if (/^\d{4}-\d{2}-\d{2}$/.test(item.date)) {
          const [y, m, d] = item.date.split("-");
          dRef = new Date(Number(y), Number(m) - 1, Number(d));
        } else {
          const mm = String(item.date).match(/(\d{1,2})\/(\d{1,2})(?:\/(\d{2,4}))?/);
          if (mm) {
            const ano = mm[3] ? (mm[3].length === 2 ? 2000 + Number(mm[3]) : Number(mm[3])) : new Date().getFullYear();
            dRef = new Date(ano, Number(mm[2]) - 1, Number(mm[1]));
          }
        }
        if (!dRef) continue;
        const hoje0 = new Date();
        hoje0.setHours(0, 0, 0, 0);
        const d = Math.round((hoje0.getTime() - dRef.getTime()) / 86400000);
        if (d < 0) continue;
        if (menor === null || d < menor) menor = d;
      }
      return menor;
    };

    let evacDias = null;
    if (evacNoBH(p.bh, false)) {
      evacDias = 0;
    } else if (evacNoBH(p.bh_previous, true)) {
      evacDias = 0;
    } else if (evacNoBH(p.bh_previous, false)) {
      evacDias = 1;
    } else {
      const dHist = diasEvacNoHistorico();
      if (dHist !== null) {
        evacDias = dHist;
      } else {
        const dataEvac = p.gastro?.dataUltimaEvacuacao;
        if (dataEvac && typeof calculateEvacDays === "function") {
          const calc = calculateEvacDays(dataEvac);
          const n = parseInt(String(calc).replace(/\D/g, ""), 10);
          if (!isNaN(n)) evacDias = n;
        }
      }
    }

    const evacTexto = evacDias === null
      ? "sem registro nesta internação"
      : evacDias === 0
        ? "hoje"
        : evacDias === 1
          ? "há 1 dia"
          : `há ${evacDias} dias`;

    // Vômitos e diarreia: somente hoje ou ontem
    const quandoPerda = (perda) => {
      if (perdaHoje(perda)) return "hoje";
      if (perdaOntem(perda)) return "ontem";
      return "";
    };
    const partesTGI = [];
    const vomitoText = quandoPerda("Vômitos");
    const diarreiaText = quandoPerda("Diarreia");
    if (vomitoText) partesTGI.push(`vômito ${vomitoText}`);
    if (diarreiaText) partesTGI.push(`diarreia ${diarreiaText}`);
    let tgiIntercorrencias = "";
    if (partesTGI.length === 1) tgiIntercorrencias = ` Houve registro de ${partesTGI[0]}.`;
    else if (partesTGI.length === 2) tgiIntercorrencias = ` Houve registro de ${partesTGI[0]} e ${partesTGI[1]}.`;

    // ---------- GLICEMIA (HGT) — episódios do dia assistencial ----------
    // Mesma lógica da evolução médica. Fonte: bh do dia assistencial (07h D-1 → 06h D).
    // Chave no BH: qualquer campo que comece com "HGT" (ex.: "HGT (mg/dL)").
    // Limiares: hipoglicemia < 70 | hiperglicemia > 180 mg/dL.
    // Deduplicação por hora: se o campo aparecer em mais de uma categoria na
    // mesma hora, conta uma única vez.
    const LIMIAR_HIPO = 70;
    const LIMIAR_HIPER = 180;
    const ehChaveHGT = (k) => /^hgt/i.test(String(k || "").trim());

    const coletarHGTPorHora = (bh) => {
      const achados = [];
      if (!bh || typeof bh !== "object") return achados;
      const horasVistas = new Set();
      ["gains", "losses", "vitals"].forEach((cat) => {
        const mapa = bh[cat];
        if (!mapa || typeof mapa !== "object") return;
        Object.keys(mapa).forEach((hora) => {
          if (horasVistas.has(hora)) return;
          const celulas = mapa[hora];
          if (!celulas || typeof celulas !== "object") return;
          const chaveHGT = Object.keys(celulas).find(ehChaveHGT);
          if (!chaveHGT) return;
          const v = safeNum(celulas[chaveHGT]);
          if (!(v > 0)) return;
          horasVistas.add(hora);
          achados.push({ hora, valor: v });
        });
      });
      return achados;
    };

    const hgtHoras = coletarHGTPorHora(p.bh);
    const episodiosHipo = hgtHoras.filter((r) => r.valor < LIMIAR_HIPO).length;
    const episodiosHiper = hgtHoras.filter((r) => r.valor > LIMIAR_HIPER).length;

    let glicemiaStatus = "";
    if (episodiosHipo > 0 && episodiosHiper > 0) {
      // Tipos mistos: disglicemia tem precedência
      glicemiaStatus = "apresentando disglicemia";
    } else if (episodiosHipo >= 2) {
      glicemiaStatus = isFem ? "manteve-se hipoglicêmica" : "manteve-se hipoglicêmico";
    } else if (episodiosHiper >= 2) {
      glicemiaStatus = isFem ? "manteve-se hiperglicêmica" : "manteve-se hiperglicêmico";
    } else if (episodiosHipo === 1) {
      glicemiaStatus = "apresentou um episódio de hipoglicemia";
    } else if (episodiosHiper === 1) {
      glicemiaStatus = "apresentou um episódio de hiperglicemia";
    } else if (hgtHoras.length > 0) {
      // Nenhum HGT registrado → string vazia: não afirma controle glicêmico
      glicemiaStatus = isFem ? "manteve-se euglicêmica" : "manteve-se euglicêmico";
    }

    // Frase pronta — maiúscula inicial e ponto final (a IA copia literalmente)
    const glicemiaFrase = glicemiaStatus
      ? `${glicemiaStatus.charAt(0).toUpperCase()}${glicemiaStatus.slice(1)}.`
      : "";

    // VIA DE DIETA — idêntica à médica: via + viasMistas
    const formatarViaDieta = (nutri) => {
      const n = nutri || {};
      const bruto = String(n.via || "").trim();
      const juntar = (lista) =>
        lista.length === 1 ? lista[0]
          : lista.length === 2 ? `${lista[0]} e ${lista[1]}`
            : `${lista.slice(0, -1).join(", ")} e ${lista[lista.length - 1]}`;
      const norm = (s) =>
        String(s ?? "").toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim();
      const viaNorm = norm(bruto);
      if (!viaNorm) return "Dieta não informada";
      if (["zero", "dieta zero", "jejum", "npo", "nvpo"].includes(viaNorm)) return "Dieta zero";
      if (viaNorm === "mista" || viaNorm === "dieta mista") {
        const ORDEM = ["oral", "enteral", "parenteral"];
        const marcadas = (Array.isArray(n.viasMistas) ? n.viasMistas : [])
          .map(norm)
          .filter((v) => ORDEM.includes(v));
        const vias = ORDEM.filter((v) => marcadas.includes(v));
        if (vias.length === 0) {
          console.warn("[EVOLUCAO-ENF] via = Mista sem viasMistas preenchido — saída sem composição.");
          return "Dieta mista";
        }
        if (vias.length === 1) return `Dieta ${vias[0]}`;
        return `Dieta mista (${juntar(vias)})`;
      }
      return `Dieta ${viaNorm}`;
    };
    const viaDieta = formatarViaDieta(p.nutri);

    const sneTexto = p.enfermagem?.sneData
      ? ` Sonda nasoenteral (SNE) a ${p.enfermagem.sneCm || "NT"} cm em uso.`
      : "";

    const digestorioFrase = `${viaDieta}.${sneTexto} Última evacuação: ${evacTexto}.${tgiIntercorrencias}`;
    // 6. GENITURINÁRIO
    let diureseStatus = "débito urinário não calculado";
    if (typeof calculateDiurese12hMlKgH === "function") {
      const diureseNum = parseFloat(calculateDiurese12hMlKgH(p));
      if (!isNaN(diureseNum)) {
        if (diureseNum === 0) diureseStatus = "anúria";
        else if (diureseNum < 0.5) diureseStatus = "baixa diurese (oligúria)";
        else diureseStatus = "boa diurese";
      }
    }
    const svdTexto = p.enfermagem?.svd ? "Sonda Vesical de Demora (SVD) em uso" : "Sem SVD em uso";
    const ASPECTO_DIURESE = {
      clara: 'claro', turva: 'turvo', concentrada: 'concentrado',
      hematurica: 'hematúrico', sanguinolenta: 'sanguinolento',
    };
    const aspectoBruto = p.enfermagem?.diureseCaracteristica || '';
    const diureseAspecto = aspectoBruto
      ? (ASPECTO_DIURESE[normaliza(aspectoBruto)] || minus(aspectoBruto))
      : 'não especificado';
    const geniFrase = diureseStatus === "débito urinário não calculado"
      ? `${svdTexto}, débito urinário não calculado${diureseAspecto !== "não especificado" ? `, aspecto ${diureseAspecto.toLowerCase()}` : ""}`
      : diureseStatus === "anúria"
        ? `${svdTexto}, com ${diureseStatus}`
        : `${svdTexto}, com ${diureseStatus} de aspecto ${diureseAspecto.toLowerCase()}`;
    // 7. TEGUMENTAR
    const lesoesArray = p.enfermagem?.lesoes || [];
    const tegumentarFrase = lesoesArray.length > 0
      ? lesoesArray.map(l => {
          const origem = l.origem === 'incidencia' ? 'Lesão adquirida na UTI' : 'Lesão prévia';
          const local = minus(limparFim(l.localizacao || 'local não especificado'));
          const curativo = limparFim(l.curativo || '');
          const frase = `${origem}: ${local}${curativo ? ` — curativo: ${minus(curativo)}` : ''}`;
          return frase.charAt(0).toUpperCase() + frase.slice(1);
        }).join('. ')
      : 'Pele íntegra';
    // 8. DISPOSITIVOS E INTERCORRÊNCIAS
    const hoje = new Date();
    const hojeISO = `${hoje.getFullYear()}-${String(hoje.getMonth() + 1).padStart(2, '0')}-${String(hoje.getDate()).padStart(2, '0')}`;
    const dispositivos = [
      // AVP
      ...(p.enfermagem?.avpLocal ? [`- Acesso Venoso Periférico (AVP) em ${p.enfermagem.avpLocal}${p.enfermagem.avpCalibre ? ` (${p.enfermagem.avpCalibre})` : ''}`] : []),
      // CVC / PICC (só se NÃO foi retirado hoje)
      ...(p.enfermagem?.cvcLocal && p.enfermagem?.cvcRetiradaData !== hojeISO ? [`- ${p.enfermagem.cvcTipo === 'PICC' ? 'Cateter de Inserção Periférica (PICC)' : 'Cateter Venoso Central (CVC)'} em ${p.enfermagem.cvcLocal}`] : []),
      // Shiley / Traqueostomia (só se NÃO foi retirado hoje)
      ...(p.enfermagem?.shileyLocal && p.enfermagem?.shileyRetiradaData !== hojeISO ? [`- Cateter de Shiley em ${p.enfermagem.shileyLocal}`] : []),
      // SVD (só se NÃO foi retirado hoje)
      ...(p.enfermagem?.svdData && !p.enfermagem?.svdRetiradaData ? ['- Sonda Vesical de Demora (SVD) em uso'] : []),
      // SNE
      ...(p.enfermagem?.sneData ? [`- Sonda Nasoenteral (SNE) a ${p.enfermagem.sneCm || 'NT'}cm`] : []),
      // Dreno
      ...(p.enfermagem?.drenoTipo ? [`- Dreno ${p.enfermagem.drenoTipo}`] : []),
    ].filter(Boolean);
    // 9. REGISTROS DE ENFERMAGEM (Eventos dos Modais - SOMENTE HOJE)
    // ------------------------------------------------------------------
    // Texto FORMAL, em frases completas, SEM ícones/emoji.
    // Os campos gravados pelos modais trazem " ✅"/" ❌" dentro de itens.resumo,
    // por isso todo valor passa por removerIcones() antes de entrar na frase.
    // ------------------------------------------------------------------
    const removerIcones = (t) => String(t ?? '')
      .replace(/[\u2705\u274C\u274E\u2714\u2716\u2717\u2718\u26A0\u2757\u2755\u2139\uFE0F\u200D]/g, '')
      .replace(/\s{2,}/g, ' ')
      .replace(/\s+([,.;:])/g, '$1')
      .trim();

    // Converte { total, cumpridos } em texto de conformidade, sem símbolos.
    const textoChecklist = (dados, rotulo = 'checklist') => {
      const total = Number(dados?.total || 0);
      const cumpridos = Number(dados?.cumpridos || 0);
      if (!total) return '';
      return cumpridos === total
        ? `${rotulo} com todos os ${total} itens cumpridos`
        : `${rotulo} com ${cumpridos} de ${total} itens cumpridos`;
    };

    const eventosRegistros = [];

    const filtrarHoje = (historico) => {
      if (!Array.isArray(historico)) return [];
      return historico
        .filter(e => {
          const dataEvento = e.data || '';
          const dataISO = dataEvento.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$2-$1');
          return dataISO === hojeISO;
        })
        .sort((a, b) => (a.horario || a.horarioInicio || '').localeCompare(b.horario || b.horarioInicio || ''));
    };

    // Manutenção de SVD
    filtrarHoje(p.enfermagem?.historicoManutencaoSVD).forEach(m => {
      const checklist = textoChecklist(m.itens, 'checklist de manutenção');
      const unidade = m.unidadeInserção ? `, inserida em ${removerIcones(m.unidadeInserção)}` : '';
      const sonda = m.tipoSonda ? `, sonda do tipo ${removerIcones(m.tipoSonda)}` : '';
      eventosRegistros.push(
        `- Manutenção de sonda vesical de demora realizada às ${m.horario}${unidade}${sonda}${checklist ? `; ${checklist}` : ''}.`
      );
    });

    // Gasometria
    filtrarHoje(p.enfermagem?.historicoGasometria).forEach(gas => {
      const tipo = gas.tipoGasometria ? ` ${removerIcones(gas.tipoGasometria).toLowerCase()}` : '';
      eventosRegistros.push(`- Coleta de gasometria${tipo} realizada às ${gas.horario}.`);
    });

    // Hemotransfusão
    filtrarHoje(p.enfermagem?.historicoHemotransfusao).forEach(hemo => {
      const inicio = hemo.horarioInicio ? `iniciada às ${hemo.horarioInicio}` : 'realizada';
      const fim = hemo.horarioTermino ? ` e concluída às ${hemo.horarioTermino}` : '';
      const reacao = hemo.reacao
        ? `reação transfusional registrada (${removerIcones(hemo.reacao)})`
        : 'sem reação transfusional';
      const suspensa = hemo.suspendeu ? '; transfusão suspensa' : '';
      const conduta = hemo.conduta ? `; conduta adotada: ${removerIcones(hemo.conduta)}` : '';
      eventosRegistros.push(
        `- Hemotransfusão de ${removerIcones(hemo.hemocomponente)} ${inicio}${fim}, ${reacao}${suspensa}${conduta}.`
      );
    });

    // ECG
    filtrarHoje(p.enfermagem?.historicoECG).forEach(ecg => {
      eventosRegistros.push(
        `- Realização de eletrocardiograma às ${ecg.horario}${ecg.posicionamentoV3R ? ', com posicionamento adicional de V3R e V4R' : ''}.`
      );
    });

    // Fleet Enema
    filtrarHoje(p.enfermagem?.historicoFleetEnema).forEach(fleet => {
      eventosRegistros.push(`- Administração de Fleet Enema às ${fleet.horario}.`);
    });

    // NPT
    filtrarHoje(p.enfermagem?.historicoNPT).forEach(npt => {
      eventosRegistros.push(
        `- Infusão de nutrição parenteral total às ${npt.horario}${npt.acessoCentralExclusivo ? ', por acesso central exclusivo' : ''}.`
      );
    });

    // Aspiração Traqueal
    filtrarHoje(p.enfermagem?.historicoAspiracao).forEach(asp => {
      const quantidade = removerIcones(asp.quantidade);
      const caracteristica = removerIcones(asp.caracteristica);
      const via = asp.viaAerea ? `, por ${removerIcones(asp.viaAerea)}` : '';
      const spo2 = asp.oxigenacaoPre ? `, com saturação de ${removerIcones(asp.oxigenacaoPre)} antes do procedimento` : '';
      eventosRegistros.push(
        `- Aspiração traqueal realizada às ${asp.horario}: secreção em quantidade ${quantidade}, de aspecto ${caracteristica}${via}${spo2}.`
      );
    });

    // Inserção de CVC / PICC / Shiley (historicoCVC)
    filtrarHoje(p.enfermagem?.historicoCVC).forEach(cvc => {
      const checklist = textoChecklist(
        { total: cvc.barreiras?.total, cumpridos: cvc.barreiras?.cumpridas },
        'checklist de barreiras de precaução'
      );
      eventosRegistros.push(
        `- Inserção de ${removerIcones(cvc.tipoCateter)} em ${removerIcones(cvc.localInserção)} às ${cvc.horario}${checklist ? `; ${checklist}` : ''}.`
      );
    });

    // Manutenção de CVC
    filtrarHoje(p.enfermagem?.historicoManutencaoCVC).forEach(mcvc => {
      eventosRegistros.push(
        `- Manutenção de cateter venoso central realizada às ${mcvc.horario}${mcvc.trocaCurativo ? ', com troca de curativo' : ''}.`
      );
    });

    // Manutenção de Shiley
    filtrarHoje(p.enfermagem?.historicoManutencaoShiley).forEach(mshiley => {
      eventosRegistros.push(
        `- Manutenção de cateter de Shiley realizada às ${mshiley.horario}${mshiley.trocaCurativo ? ', com troca de curativo' : ''}.`
      );
    });

    // Passagem de SVD (historicoSVD)
    filtrarHoje(p.enfermagem?.historicoSVD || []).forEach(svd => {
      const checklist = textoChecklist(svd.itens, 'checklist de técnica asséptica');
      const genero = svd.genero ? `, em paciente do sexo ${removerIcones(svd.genero).toLowerCase()}` : '';
      const indicacao = svd.indicacao ? `, com indicação de ${removerIcones(svd.indicacao)}` : '';
      eventosRegistros.push(
        `- Passagem de sonda vesical de demora às ${svd.horario}${genero}${indicacao}${checklist ? `; ${checklist}` : ''}.`
      );
    });

    // Retirada de dispositivos
    if (p.enfermagem?.cvcRetiradaData === hojeISO) {
      eventosRegistros.push(
        `- Retirada de cateter venoso central de ${removerIcones(p.enfermagem.cvcLocal) || 'local não especificado'}.`
      );
    }
    if (p.enfermagem?.shileyRetiradaData === hojeISO) {
      eventosRegistros.push(
        `- Retirada de cateter de Shiley de ${removerIcones(p.enfermagem.shileyLocal) || 'local não especificado'}.`
      );
    }
    if (p.enfermagem?.svdRetiradaData === hojeISO) {
      eventosRegistros.push('- Retirada de sonda vesical de demora.');
    }

    // Curativos realizados em lesões cadastradas
    const lesoes = p.enfermagem?.lesoes || [];
    lesoes.forEach(lesao => {
      filtrarHoje(lesao.historicoCurativos).forEach(cur => {
        const local = removerIcones(lesao.localizacao) || 'local não especificado';
        const obs = cur.obs ? `, com a observação: ${removerIcones(cur.obs)}` : '';
        eventosRegistros.push(
          `- Curativo realizado às ${cur.horario} em ${local}, do tipo ${removerIcones(cur.tipo)}${obs}.`
        );
      });
    });

    // Curativos avulsos
    filtrarHoje(p.enfermagem?.historicoCurativos).forEach(cur => {
      const obs = cur.observacao ? `, com a observação: ${removerIcones(cur.observacao)}` : '';
      eventosRegistros.push(
        `- Curativo realizado às ${cur.horario} em ${removerIcones(cur.local) || 'local não especificado'}, do tipo ${removerIcones(cur.tipoCurativo)}${obs}.`
      );
    });

    // Acesso Periférico
    if (p.enfermagem?.avpData === hojeISO && p.enfermagem?.avpHorario) {
      const calibre = p.enfermagem.avpCalibre ? `, calibre ${removerIcones(p.enfermagem.avpCalibre)}` : '';
      eventosRegistros.push(
        `- Punção de acesso venoso periférico às ${p.enfermagem.avpHorario}, em ${removerIcones(p.enfermagem.avpLocal)}${calibre}.`
      );
    }

    // Traqueostomia
    filtrarHoje(p.enfermagem?.historicoTQT).forEach(tqt => {
      let frase = `- Realização de traqueostomia às ${tqt.horario}, com cânula ${removerIcones(tqt.tipoCannula) || 'não informada'}`;
      if (tqt.numeroCannula) frase += ` número ${tqt.numeroCannula}`;
      if (tqt.fenestrada) frase += ', fenestrada';
      if (tqt.balonete) frase += ', com balonete';
      if (tqt.spo2Min) frase += `, saturação mínima de ${tqt.spo2Min}%`;
      if (tqt.cirurgiao) frase += `; cirurgião responsável: ${removerIcones(tqt.cirurgiao)}`;
      if (tqt.auxiliar) frase += `; auxiliar: ${removerIcones(tqt.auxiliar)}`;
      if (tqt.intercorrencias?.length) {
        frase += `; intercorrências: ${tqt.intercorrencias.map(removerIcones).join(', ')}`;
      }
      if (tqt.observacao) frase += `; observação: ${removerIcones(tqt.observacao)}`;
      eventosRegistros.push(frase + '.');
    });

    // Saída para procedimento
    filtrarHoje(p.enfermagem?.historicoSaidaProcedimento).forEach(s => {
      let frase = `- Saída para procedimento de ${removerIcones(s.procedimento)} às ${s.horarioSaida}`;
      if (s.horarioChegada) frase += `, com retorno às ${s.horarioChegada}`;
      if (s.equipe) frase += `; transporte sob responsabilidade de ${removerIcones(s.equipe)}`;
      if (s.observacao) frase += `; observação: ${removerIcones(s.observacao)}`;
      eventosRegistros.push(frase + '.');
    });

    const eventosTexto = eventosRegistros.length > 0
      ? eventosRegistros.join('\n')
      : 'Nenhum registro adicional no período.';
    // RCP
    const rcpsHojeIntercorrencia = (Array.isArray(p.enfermagem?.historicoRCP) ? p.enfermagem.historicoRCP : [])
      .filter(e => {
        const dataEvento = e.data || '';
        const dataISO = dataEvento.replace(/^(\d{2})\/(\d{2})\/(\d{4})$/, '$3-$2-$1');
        return dataISO === hojeISO;
      })
      .sort((a, b) => (a.horarioInicioRCP || '').localeCompare(b.horarioInicioRCP || ''));
    let rcpTexto = '';
    rcpsHojeIntercorrencia.forEach(rcp => {
      rcpTexto += `\n- RCP ${rcp.horarioInicioRCP || 'N/I'} às ${rcp.horarioFimRCP || 'N/I'}`;
      if (rcp.ritmoInicial) rcpTexto += ` — Ritmo inicial: ${rcp.ritmoInicial}`;
      if (rcp.viaAerea) rcpTexto += ` — Via aérea: ${rcp.viaAerea}`;
      if (rcp.adrenalinaAmpolas) rcpTexto += ` — Adrenalina: ${rcp.adrenalinaAmpolas} ampolas`;
      if (rcp.outrasDrogas) rcpTexto += ` — Outras drogas: ${rcp.outrasDrogas}`;
      if (rcp.desfibrilacao === 'Sim' && rcp.choques) rcpTexto += ` — Desfibrilação: ${rcp.choques} choque(s)`;
      if (rcp.desfecho) rcpTexto += ` — Desfecho: ${rcp.desfecho}`;
      if (rcp.causaProvavel) rcpTexto += ` — Causa provável: ${rcp.causaProvavel}`;
      if (rcp.observacoes) rcpTexto += ` — Obs: ${rcp.observacoes}`;
    });
    const intercorrencias = ((overrides.intercorrencias ?? p.enfermagem?.intercorrencias) || "Nenhuma intercorrência relatada.") + rcpTexto;
    const condutas = (overrides.condutas ?? p.enfermagem?.condutas) || "Cuidados de rotina de enfermagem mantidos.";
    // Dados do modal de evolução de enfermagem (avaliação física)
    const enf = p.enfermagem || {};
    const pulsos = minus(enf.pulsos || "não especificado");
    const enchimentoCapilar = String(enf.enchimentoCapilar || "não especificado").trim();
    const suporteO2 = suporteO2Frase;
    const esforcoResp = minus(enf.esforcoRespiratorio || "não especificado");
    const coloracaoPele = minus(enf.coloracaoPele || "Normocorado");
    const cianose = minus(enf.cianose || "Acianótico");
    const ictericia = minus(enf.ictericia || "Anictérico");
    const diurese = minus(enf.diurese || "não avaliada");
    const diureseCaract = minus(enf.diureseCaracteristica || "");
    const abdome = juntarAchados(enf.abdome || "Flácido, indolor à palpação, ruídos hidroaéreos presentes");
    const acessoVenosoStatus = minus(enf.acessoVenosoStatus || "não avaliado");
    const sinaisFlogisticos = enf.sinaisFlogisticos;
    const cuidadosEnf = (overrides.cuidadosEnfermagem ?? enf.cuidadosEnfermagem) || "";

    // Frases prontas (a IA copia literalmente — regra 20)
    const abdomeFrase = `Abdome: ${abdome}.`;
    const peleFrase = `${limparFim(`${coloracaoPele}, ${cianose}, ${ictericia}`)}. ${tegumentarFrase}.`;
    // Dados da admissão médica
    const adm = p.admissionData || p.admissoes || {};
    const nivelConsciencia = normalizarMeio(adm.conscienciaBasal || adm.exameNeuro || "não especificado");
    const pupilas = normalizarMeio(adm.pupilas || "não especificado");
    // Escalas diárias (Braden e Morse) — salvas em escalas_diarias > data > braden/morse
    const escalasHoje = p.enfermagem?.escalas_diarias?.[hojeISO] || {};
    const bradenScore = escalasHoje.braden?.score ?? "não avaliado";
    const bradenRisco = escalasHoje.braden?.risco || "";
    const morseScore = escalasHoje.morse?.score ?? "não avaliado";
    const morseRisco = escalasHoje.morse?.risco || "";
    const descricaoEC = enchimentoCapilar.includes("<")
      ? "preservado"
      : enchimentoCapilar.includes("≥")
        ? "lentificado"
        : "não especificado";
    const estaEmArAmbiente = suporteO2.toLowerCase().includes("ar ambiente");
    let textoDiurese = diurese;
    if (diureseCaract && diurese !== "Ausente") {
      textoDiurese += ` (${diureseCaract})`;
    }
    const temSVD = (p.enfermagem?.svdData && !p.enfermagem?.svdRetiradaData) ? ", com sonda vesical de demora instalada" : "";
    // 10. O PROMPT
    return `
DADOS ESTRUTURADOS:
- NEURO: ${neuroFrase}.
- RESPIRATÓRIO: ${respFrase}
- CARDIO: ${cardioFrase}.
- GASTRO: ${digestorioFrase}.
- GENI: ${geniFrase}.
- PELE: ${tegumentarFrase}.
DISPOSITIVOS ADICIONAIS:
${dispositivos.length > 0 ? dispositivos.join("\\n") : "- Nenhum."}
REGISTROS DE ENFERMAGEM:
${eventosTexto}
AVALIAÇÃO FÍSICA (MODAL DE ENFERMAGEM):
- Pulsos periféricos: ${pulsos}
- Enchimento capilar: ${enchimentoCapilar}
- Suporte de O₂: ${suporteO2}
- Esforço respiratório: ${esforcoResp}
- Coloração da pele: ${coloracaoPele}
- Cianose: ${cianose}
- Icterícia: ${ictericia}
- Diurese: ${textoDiurese}
- Acesso venoso: ${acessoVenosoStatus}${sinaisFlogisticos ? " — ATENÇÃO: sinais flogísticos presentes" : ""}
- Abdome: ${abdomeFrase}
CUIDADOS DE ENFERMAGEM:
${cuidadosEnf || "Instalação em leito, identificação e orientações ao paciente/acompanhante.\\nVerificação de alergias e pulseira de identificação.\\nManter oxigenoterapia para SpO₂ ≥ 92%, titular conforme necessidade.\\nMonitorização contínua (cardioscopia, PA não invasiva a cada 15 min, oximetria).\\nPunção de acesso venoso periférico, se necessário.\\nControle de diurese e balanço hídrico estrito.\\nAdministrar medicamentos prescritos conforme evolução.\\nManter decúbito elevado (30–45°) para otimizar ventilação.\\nMedidas de conforto e posicionamento no leito.\\nOferecer apoio emocional e orientações iniciais ao acompanhante."}
SSVV DO DIA:
FC: ${fcMin > 0 ? `${fcMin}-${fcMax}` : "n/r"} bpm | FR: ${frMin > 0 ? `${frMin}-${frMax}` : "n/r"} ipm | SpO₂: ${spo2Min < 100 ? `${spo2Min}%` : "n/r"}${tempMax > 0 ? ` | Temp: ${tempMin > 0 ? `${tempMin}-${tempMax}` : tempMax}°C` : ""}${pasMax > 0 ? ` | PA: ${pasMin}-${pasMax}/${primeiraPAD || "n/r"}` : ""}${primeiraPAM ? ` (PAM: ${primeiraPAM})` : ""}
DADOS DA ADMISSÃO MÉDICA:
- Nível de consciência: ${nivelConsciencia}
- Pupilas: ${pupilas}
INSTRUÇÕES PARA A IA (Enfermeiro da UTI):
Escreva a EVOLUÇÃO DE ENFERMAGEM baseada EXATAMENTE nos dados acima.
REGRAS CRÍTICAS ESTRITAS:
1. NUNCA mencione o nome do paciente. NUNCA use "Paciente encontra-se" ou "O paciente apresenta" no início das frases.
2. Inicie a frase de cada sistema DIRETAMENTE com o conteúdo fornecido (ex: "Sem sedação contínua, com Glasgow 15" ou "Em uso de Cateter Nasal...").
3. É OBRIGATÓRIO copiar o texto de cada sistema EXATAMENTE como foi formatado e montado nos "DADOS ESTRUTURADOS". Não adicione verbos auxiliares e não mude a ordem das palavras.
4. Mantenha os títulos dos sistemas em maiúsculo, exatamente como no formato abaixo.
5. HISTÓRIA CLÍNICA: Use APENAS o texto fornecido após o título "HISTÓRIA CLÍNICA". NÃO misture com os DADOS ESTRUTURADOS.
6. "sem" no início da frase neurológica: escreva "Sem" com S maiúsculo.
7. NÃO crie a linha "Diurese:" separada. A diurese já está incluída dentro de "Genitourinário:".
8. FC, FR, SpO₂, PA: Quando houver APENAS 1 episódio de alteração, escreva "Apresentou 1 episódio de taquicardia/hipotensão/etc." em vez do termo direto. Quando houver 2 ou MAIS episódios, use o termo direto (ex: "Taquicárdico", "Hipotenso"). NÃO coloque os valores numéricos entre parênteses.
9. Pulsos periféricos: escreva com letra minúscula (ex: "cheios e simétricos", não "Cheios e simétricos").
10. Abdome: Se a via da dieta não foi especificada, escreva apenas "Dieta via não especificada" (não repita "via" duas vezes).
11. Cateter de Shiley: NÃO chame de "Traqueostomia". Use "Cateter de Shiley".
12. SVD: Considere como "em uso" se existir data de inserção (svdData) e NÃO existir data de retirada (svdRetiradaData).
13. NÃO coloque "Nível de consciência:" antes do valor. Escreva apenas o valor diretamente (ex: "LOTE, pupilas ISOFOTO").
14. Respiratório: NÃO repita o valor da SpO₂ após a FR. Mantenha apenas a FR.
15. O título "Genitourinário" deve ser escrito por extenso, não abreviado como "Geni".
16. Secreção: inclua a quantidade da secreção quando disponível (ex: "Presença de secreção (Fluída, Transparente)" → se houver quantidade, escreva "Presença de secreção (Fluída, Transparente, [quantidade])").
17. NUNCA escreva em CAIXA ALTA. Todo valor recebido em caixa alta deve ser convertido para caixa de frase, preservando siglas: VM, VNI, SVD, SNE, CVC, PICC, TOT, TQT, RASS, DVA, AVP, NPT, ECG, RCP, FAV, LOTE, FR, FC, PA, SpO₂.
18. Valores de campos de seleção (pulsos, esforço respiratório, coloração da pele, cianose, icterícia, diurese, aspecto, acesso venoso) entram em MINÚSCULA quando estão no meio da frase.
19. NUNCA repita sinal de pontuação. Se um valor já termina em ponto, não acrescente outro. Cada frase tem UM único ponto final.
20. Nos campos "RESPIRATÓRIO", "Abdome" e "Pele e mucosas", copie o texto dos DADOS FORNECIDOS LITERALMENTE, sem alterar palavras, ordem, pontuação ou caixa. Esta regra prevalece sobre a regra 3 para estes três campos.
21. Se o suporte de O₂ for ventilação mecânica, ventilação não invasiva ou traqueostomia, NÃO mencione esforço respiratório.
REGISTROS DE ENFERMAGEM — REGRAS DE REDAÇÃO:
22. Escreva cada registro como frase completa, formal e impessoal, iniciando pelo procedimento e pelo horário. Exemplo: "Manutenção de sonda vesical de demora realizada às 14:00, com checklist de 9 de 9 itens cumpridos."
23. NUNCA use ícones, emojis ou símbolos de marcação (✅, ❌, ⚠️, ✔, ✖, ✔️, ❗). NUNCA use "+" ou "-" como marcador de lista.
24. NUNCA use linguagem coloquial nem abreviações informais. Prefira "realizou-se", "foi realizada", "procedeu-se a".
25. NUNCA invente registro, horário, profissional ou resultado que não conste nos dados fornecidos.
26. Se não houver registros no período, escreva apenas "Nenhum registro adicional no período."
RESPIRATÓRIO, GASTRO E CARDIOVASCULAR — REGRAS FINAIS:
27. Respiratório: NUNCA escreva valores de FR nem de SpO₂. Use apenas a classificação recebida: taquipneico / bradipneico / eupneico e boa saturação periférica, SpO₂ rasa ou SpO₂ baixa.
28. Gastro: use a frase exata recebida ("Dieta mista (oral e enteral)", "Dieta oral", "Dieta enteral", "Dieta parenteral" ou "Dieta zero"). NUNCA escreva "Dieta via" antes do tipo.
29. Última evacuação: transcreva exatamente ("hoje", "há 1 dia", "há 7 dias", "sem registro nesta internação"). NUNCA recalcule nem invente.
30. Cardiovascular: os status de FC e PA entram na MESMA frase, separados por vírgula e ligados por "e". NUNCA use ponto entre eles.
31. Metabólico: use EXATAMENTE a frase recebida no campo "Glicemia" ("Manteve-se euglicêmico.", "Manteve-se hipoglicêmico.", "Apresentou um episódio de hiperglicemia.", "Apresentando disglicemia."). NUNCA informe valores de HGT em mg/dL. NUNCA crie a linha se o campo indicar ausência de registro.

FORMATO OBRIGATÓRIO (gere exatamente esta estrutura, preenchendo com os dados fornecidos):

EVOLUÇÃO DE ENFERMAGEM

HISTÓRIA CLÍNICA
Use o texto exato do campo "HISTÓRIA CLÍNICA" fornecido abaixo. Se estiver vazio, escreva "Sem registro prévio".

DADOS DE ENFERMAGEM
Escala de Dor: [Use o valor exato do campo "Escala de Dor" da AVALIAÇÃO FÍSICA] | Hemodiálise: [Use "Sim (Acesso: ...)" ou "Não" conforme o campo "Hemodiálise" da AVALIAÇÃO FÍSICA]
Precauções: [Use o valor do campo "Precauções"]

ESCALAS DE RISCO
BRADEN: [Use o valor do campo BRADEN] pontos (Risco: [risco])
MORSE: [Use o valor do campo MORSE] pontos (Risco de Queda: [risco])

AVALIAÇÃO POR SISTEMAS
Neurológico: Sem sedação contínua, com Glasgow [valor]. [nível de consciência], pupilas [valor].
Cardiovascular: [status hemodinâmico] (em uso de DVA ou sem uso de DVA), [status FC conforme regra 8] e [status PA conforme regra 8]. Pulsos periféricos [valor em minúsculo], tempo de enchimento capilar [valor].
Respiratório: copie LITERALMENTE o campo "RESPIRATÓRIO" dos DADOS FORNECIDOS.
Gastro: copie LITERALMENTE o campo "GASTRO" dos DADOS FORNECIDOS.
Metabólico: copie LITERALMENTE o conteúdo do campo "Glicemia" dos DADOS FORNECIDOS. Se o conteúdo for "sem registro de HGT no período.", OMITA esta linha inteira.
Genitourinário: [SVD em uso ou não], com [status diurese] de aspecto [valor].
Abdome: copie LITERALMENTE o campo "Abdome" dos DADOS FORNECIDOS.
Pele e mucosas: copie LITERALMENTE o campo "Pele e mucosas" dos DADOS FORNECIDOS.

DISPOSITIVOS ADICIONAIS:
[Lista de dispositivos]

REGISTROS DE ENFERMAGEM:
[Transcreva cada item do campo "Registros de enfermagem" como frase formal e impessoal, uma por linha, mantendo horários e dados técnicos, sem qualquer ícone ou símbolo.]

INTERCORRÊNCIAS:
[Texto do campo intercorrências]

CONDUTAS:
[Texto do campo condutas]

CUIDADOS DE ENFERMAGEM:
[Texto do campo cuidados de enfermagem]

DADOS FORNECIDOS (use estes valores literais):
- Nível de consciência: ${nivelConsciencia}
- Pupilas: ${pupilas}
- Escala de Dor: ${p.enfermagem?.dor || "0"}
- Hemodiálise: ${p.enfermagem?.hemodialise ? `Sim (Acesso: ${p.enfermagem?.acessoHemodialise || "não especificado"})` : "Não"}
- Precauções: ${p.enfermagem?.precaucao || "Padrão"}
- BRADEN: ${bradenScore} pontos (Risco: ${bradenRisco})
- MORSE: ${morseScore} pontos (Risco de Queda: ${morseRisco})
- FC: ${fcMin > 0 ? `${fcMin}-${fcMax}` : "n/r"} bpm (epTaquicardia=${epTaquicardia}, epBradicardia=${epBradicardia})
- FR: ${frMin > 0 ? `${frMin}-${frMax}` : "n/r"} ipm (epTaquipneia=${epTaquipneia}, epBradipneia=${epBradipneia})
- SpO₂: ${spo2Min < 100 ? `${spo2Min}%` : "n/r"} (epSpo2Baixa=${epSpo2Baixa}, epSpo2Rasa=${epSpo2Rasa})
- PA: ${pasMin > 0 ? `${pasMin}-${pasMax}` : "n/r"}/${primeiraPAD || "n/r"} (epHipotensao=${epHipotensao}, epHipertensao=${epHipertensao})
- Temperatura: ${tempMin > 0 ? `${tempMin}-${tempMax}` : tempMax > 0 ? tempMax : "n/r"}°C (epFebre=${epFebre}, epHipotermia=${epHipotermia})
- Status hemodinâmico: ${hemodinamicaStatus}
- DVA: ${usaDVA ? `Sim (${p.cardio?.drogasDVA?.join(", ") || "N/A"})` : "Não"}
- Suporte O₂: ${suporteO2}
- Esforço respiratório: ${esforcoResp}
- Pulsos periféricos: ${pulsos}
- Enchimento capilar: ${enchimentoCapilar} (${descricaoEC})
- Coloração da pele: ${coloracaoPele}, ${cianose}, ${ictericia}
- Pele e mucosas: ${peleFrase}
- Abdome: ${abdome}
- Diurese: ${textoDiurese}
- SVD: ${p.enfermagem?.svdData && !p.enfermagem?.svdRetiradaData ? "Em uso" : "Não em uso"}
- Via dieta: ${viaDieta}
- SNE: ${p.enfermagem?.sneData ? `Sim, a ${p.enfermagem.sneCm || "NT"}cm` : "Não"}
- Última evacuação: ${evacTexto}
- TGI intercorrências: ${tgiIntercorrencias || "Nenhuma"}
- Glicemia: ${glicemiaFrase || "sem registro de HGT no período."}
- Secreção: ${p.physio?.secrecao ? `${p.physio?.secrecaoAspecto || "N/A"}, ${p.physio?.secrecaoColoracao || "N/A"}${p.physio?.secrecaoQuantidade ? `, ${p.physio.secrecaoQuantidade}` : ""}` : "Sem secreção"}
- História clínica: ${p.admissionData?.historia || p.admissoes?.historia || "Sem registro prévio"}
- Intercorrências (texto literal): ${intercorrencias}
- Condutas (texto literal): ${condutas}
- Cuidados de enfermagem (texto literal): ${cuidadosEnf || "Instalação em leito, identificação e orientações ao paciente/acompanhante."}
- Dispositivos: ${dispositivos.length > 0 ? dispositivos.join(" | ") : "Nenhum"}
- Registros de enfermagem: ${eventosTexto}
`;
  }

const generateNursingAI_Evolution = async (intercorrencias, condutas, cuidadosEnfermagem) => {
    // Lê o paciente MAIS RECENTE do ref (não o do closure, que pode estar obsoleto)
    const patient = currentPatientRef.current;
    if (!patient) return;
    if (isGeneratingNursingAI) return;
    
    if (!window.confirm("A Inteligência Artificial irá escrever a evolução baseada nos dados clínicos. Isso apagará o texto existente. Continuar?")) return;

    setIsGeneratingNursingAI(true);
    let success = false;
    let lastError = "";

    try {
      const envKey = import.meta.env.VITE_GEMINI_API_KEY_ENF;
      const currentKey = envKey || window.apiKey || "";
      
      console.log("CHAVE IA ENFERMAGEM (GOOGLE): ", currentKey.substring(0, 8) + "...");

      if (!currentKey || currentKey.length < 10 || currentKey === "undefined") {
        throw new Error(`Chave da Enfermagem ausente ou inválida.`);
      }

      // Busca registros do carrinho de EMG de hoje
      const hoje = new Date().toISOString().split('T')[0];
      let registrosCarrinhoHoje = [];
      try {
        const carrinhoSnapshot = await getDocs(
          query(
            collection(db, "carrinho_emg"),
            where("data", "==", hoje)
          )
        );
        registrosCarrinhoHoje = carrinhoSnapshot.docs.map(doc => doc.data());
      } catch (e) {
        console.warn("Erro ao buscar carrinho_emg para evolução:", e);
      }

      const promptText = buildNursingAIPrompt(patient, registrosCarrinhoHoje, {
        intercorrencias,
        condutas,
        cuidadosEnfermagem
      });
      
      const modelsToTry = ["gemini-2.5-flash"];

      for (const model of modelsToTry) {
        try {
          const r = await fetch(
            `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${currentKey}`,
            {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ contents: [{ parts: [{ text: promptText }] }] }),
            }
          );
          const d = await r.json();
          
          if (d.error) {
            lastError = d.error.message;
            // Se for erro de chave (400) ou permissão (403), ele para. Se for modelo não encontrado, tenta o próximo.
            if (d.error.code === 400 || d.error.code === 403) break;
            if (lastError.includes("not found") || d.error.code === 404) continue;
            break;
          }

          const aiResponse = d.candidates?.[0]?.content?.parts?.[0]?.text;
          if (aiResponse) {
            const textoIA = aiResponse.trim();

            // ⚠️ `patient` foi capturado no topo desta função, ANTES do updateNested.
            // Salvá-lo assim gravaria no Firestore o texto ANTERIOR — o texto novo
            // aparecia na tela e voltava quando o snapshot chegava.
            // Montamos o objeto já com o texto novo antes de salvar.
            const pacienteComTexto = {
              ...patient,
              enfermagem: { ...(patient.enfermagem || {}), anotacoes: textoIA },
            };
            updateNested("enfermagem", "anotacoes", textoIA);
            save(pacienteComTexto, "Enfermagem: Gerou evolução utilizando Inteligência Artificial");
          }
          success = true;
          break;
        } catch (e) {
          lastError = e.message;
        }
      }
      if (!success) alert(`Erro IA: ${lastError}`);
    } catch (e) {
      alert(`Não foi possível gerar a evolução por IA: ${e.message}`);
    } finally {
      setIsGeneratingNursingAI(false);
    }
  };

  // ==============================================================
  // GERADOR AUTOMÁTICO DE EVOLUÇÃO (FISIOTERAPIA - MODELO OFICIAL)
  // ==============================================================
  const handleGeneratePhysioEvo = (freshData = null) => {
    const p = patients[activeTab];
    if (!p) return;

    // Mescla o que já existia no paciente com os dados recém-saídos do modal
    const phy = { ...(p.physio || {}), ...(freshData || {}) };
    const hoje = new Date().toLocaleDateString('pt-BR');

    const getField = (key) => {
      const val = p[key] || p.medical?.[key] || p.admissionData?.[key] || p.admissao?.[key];
      return (val && val.trim() !== "") ? val : "Não registrado na aba médica.";
    };

    const formatDt = (iso) => {
      if (!iso) return "___/___/___";
      const [y, m, d] = iso.split('-');
      return `${d}/${m}/${y.slice(-2)}`;
    };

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

    // ==============================================================
    // 🧠 1. LÓGICA DO SISTEMA RESPIRATÓRIO (FR)
    // ==============================================================
    let frTaquiCount = 0;
    let frBradiCount = 0;
    if (p.bh?.vitals && typeof BH_HOURS !== 'undefined') {
      BH_HOURS.forEach(h => {
        const frVal = p.bh.vitals[h]?.["FR (irpm)"];
        if (frVal) {
          const fr = parseInt(frVal);
          if (fr > 20) frTaquiCount++;
          if (fr > 0 && fr < 12) frBradiCount++;
        }
      });
    }
    let padraoResp = "Padrão respiratório eupneico";
    if (frTaquiCount > 2) padraoResp = "Padrão respiratório taquipneico";
    else if (frBradiCount > 2) padraoResp = "Padrão respiratório bradipneico";

    const secrecaoTxt = phy.secrecao 
      ? `com presença de secreção traqueobrônquica de aspecto ${phy.secrecaoAspecto?.toLowerCase() || "..."}, coloração ${phy.secrecaoColoracao?.toLowerCase() || "..."}, em ${phy.secrecaoQtd?.toLowerCase() || "pouca"} quantidade`
      : "com ausência de secreção traqueobrônquica";

    const desconfortoTxt = phy.desconfortoRespiratorio 
      ? `com uso de musculatura acessória, com sinais de desconforto respiratório (${Array.isArray(phy.sinaisDesconforto) ? phy.sinaisDesconforto.join(", ") : "não especificado"})`
      : "sem uso de musculatura acessória, sem sinais de desconforto respiratório";

    // ==============================================================
    // 🧠 2. LÓGICA DO SISTEMA CARDIOVASCULAR (DVA)
    // ==============================================================
    const usaDVA = p.cardio?.dva === true;
    const isFem = p.sexo === "F";
    let hemodinamicaStatus = usaDVA ? (isFem ? "Hemodinamicamente compensada" : "Hemodinamicamente compensado") : "Hemodinamicamente estável";
    
    if (p.bh?.gains && typeof BH_HOURS !== 'undefined') {
      let noraVals = [];
      BH_HOURS.forEach(h => {
        const noraKey = Object.keys(p.bh.gains[h] || {}).find(k => k.toLowerCase().includes("nora"));
        if (noraKey) {
          const v = p.bh.gains[h][noraKey];
          if (v) noraVals.push(parseFloat(v.replace(',', '.')) || 0);
        }
      });
      if (noraVals.length >= 2) {
        const last = noraVals[noraVals.length - 1];
        const prev = noraVals[noraVals.length - 2];
        if (last > prev) hemodinamicaStatus = "Hemodinamicamente instável";
      }
    }
    const dvaText = usaDVA ? `em uso de DVA (${p.cardio?.drogasDVA?.join(", ") || "não especificadas"})` : "sem uso de DVA";

    // ==============================================================
    // 🧠 3. LÓGICA DO SISTEMA NERVOSO
    // ==============================================================
    const nivelConsciencia = p.medical?.nivelConsciencia || p.neuro?.nivelConsciencia || p.admissionData?.exameNeuro || "Não informado";
    const sedado = p.neuro?.sedacao ? "sedado" : "sem sedação";
    const drogasSed = p.neuro?.sedacao && p.neuro?.drogasSedacao?.length > 0 ? `, em uso de ${p.neuro.drogasSedacao.join(" e ")} em BIC` : "";
    
    let rassGcs = "Glasgow não avaliado";
    if (p.neuro?.rass) {
      const rassNum = p.neuro.rass.split(" ")[0]; 
      rassGcs = `RASS ${rassNum}`;
    } else if (p.neuro?.glasgowAO || p.neuro?.glasgowRV || p.neuro?.glasgowRM) {
      const ao = parseInt(p.neuro.glasgowAO) || 0;
      const rm = parseInt(p.neuro.glasgowRM) || 0;
      const rvStr = p.neuro.glasgowRV || "";
      let rvDisplay = rvStr;
      let rv = 0;
      if (rvStr.startsWith("T") || rvStr.startsWith("1 - T")) {
        rvDisplay = "T";
      } else {
        rv = parseInt(rvStr) || 0;
        rvDisplay = rv.toString();
      }
      const total = rvDisplay === "T" ? `${ao + rm}T` : (ao + rm + rv);
      rassGcs = `Glasgow ${total} (AO:${ao} RV:${rvDisplay} RM:${rm})`;
    }
    const pupilas = p.medical?.pupilas || p.admissionData?.pupilas || "não avaliadas";

    let neuroInicio = "";
    if (nivelConsciencia.toUpperCase() === "SEDADO") {
      neuroInicio = `Paciente ${sedado}`;
    } else {
      neuroInicio = `Paciente ${nivelConsciencia}, ${sedado}`;
    }

    // ==============================================================
    // 🧠 4. LÓGICA MUSCULOESQUELÉTICA E FUNCIONALIDADE
    // ==============================================================
    const mrcPlano = phy.mrcScore_plano || (typeof phy.mrcScore === 'object' ? (phy.mrcScore[hoje] || "") : phy.mrcScore || "");
    const imsPlano = phy.ims || (typeof phy.icuMobilityScale === 'object' ? (phy.icuMobilityScale[hoje] || "") : phy.icuMobilityScale || "");
    const mrcNaoAvaliavel = !!phy.mrcNaoAvaliavel;
    const mrcVal = parseInt(mrcPlano);
    let forcaMuscular;
    let mrcDisplay;
    if (mrcNaoAvaliavel) {
      // MRC não avaliável: não classificar força como preservada/reduzida
      forcaMuscular = "Força muscular não avaliada";
      mrcDisplay = " (MRC: não avaliável)";
    } else {
      forcaMuscular = (!isNaN(mrcVal) && mrcVal < 48) ? "Força muscular reduzida" : "Força muscular preservada";
      mrcDisplay = mrcPlano ? ` (MRC: ${mrcPlano})` : "";
    }

    const imsVal = parseInt(imsPlano) || 0;
    let funcText = "Funcionalidade não avaliada.";
    if (imsPlano !== "") {
      if (imsVal <= 3) {
        funcText = "Paciente dependente para mudanças de decúbito e atividades funcionais no leito. Não deambula. Apresenta limitações funcionais decorrentes do estado clínico atual/tempo de internação em UTI.";
      } else if (imsVal >= 4 && imsVal <= 8) {
        funcText = "Paciente dependente parcialmente para mudanças de decúbito e atividades funcionais no leito. Deambula com auxílio. Apresenta limitações funcionais decorrentes do estado clínico atual/tempo de internação em UTI.";
      } else if (imsVal >= 9) {
        funcText = "Paciente independente para mudanças de decúbito e atividades funcionais no leito. Deambula sem auxílio.";
      }
    }

    // ==============================================================
    // 🧠 5. LÓGICA DE GASOMETRIAS
    // ==============================================================
    let gasoTxt = "";
    if (p.gasometriaHistory) {
      const now = new Date();
      const startOfToday = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
      const endOfToday = startOfToday + 24 * 60 * 60 * 1000 - 1;
      const keys = Object.keys(p.gasometriaHistory).sort((a, b) => parseDateForSort(a) - parseDateForSort(b));
      const keysHoje = keys.filter(k => {
        const t = parseDateForSort(k);
        return t >= startOfToday && t <= endOfToday;
      });

      if (keysHoje.length > 0) {
        keysHoje.forEach(k => {
          const g = p.gasometriaHistory[k];
          const dateObj = new Date(parseDateForSort(k));
          const hh = String(dateObj.getHours()).padStart(2, '0');
          const min = String(dateObj.getMinutes()).padStart(2, '0');
          let dataFormatada = (hh !== '00' || min !== '00') ? `${hh}:${min}h` : k;
          gasoTxt += `[${dataFormatada}] pH: ${g['pH']||'-'} | pCO2: ${g['pCO2']||'-'} | PaO2: ${g['PaO2']||'-'} | HCO3: ${g['HCO3']||'-'} | BE: ${g['BE']||'-'} | SatO2: ${g['SatO2']||'-'} | FiO2: ${g['FiO2']||'-'} | P/F: ${g['P/F']||'-'}\n`;
        });
      } else {
        gasoTxt = "Nenhuma gasometria registrada no dia de hoje.\n";
      }
    } else {
      gasoTxt = "Nenhuma gasometria registrada no sistema.\n";
    }

    // ==============================================================
    // 🧠 6. PARÂMETROS DO MAPA DE SUPORTE VENTILATÓRIO
    // ==============================================================
    let paramText = "-";
    let ajustesDiaText = "";
    if (phy.vmFlowsheet && phy.vmFlowsheet.length > 0) {
      const lastEntry = phy.vmFlowsheet[phy.vmFlowsheet.length - 1];
      const modo = lastEntry.modo || phy.parametro || "-";
      paramText = `Modo: ${modo} | PEEP: ${lastEntry.peep || "-"} | FiO2: ${lastEntry.fio2 || "-"}%`;
      if (lastEntry.vc) paramText += ` | VC: ${lastEntry.vc}`;
      if (lastEntry.frSet) paramText += ` | FR: ${lastEntry.frSet}`;
      if (lastEntry.tInsp) paramText += ` | T.Insp: ${lastEntry.tInsp}`;
      if (lastEntry.ie) paramText += ` | I:E: ${lastEntry.ie}`;
      if (lastEntry.ps) paramText += ` | PS: ${lastEntry.ps}`;
      if (lastEntry.pc) paramText += ` | PC: ${lastEntry.pc}`;

      // 📝 Ajustes do dia (coluna do dia corrente do VM Flowsheet).
      // Normaliza quebras de linha do textarea para manter o relatório em linha única.
      const ajustesBruto = String(lastEntry.ajustesDia || "").trim();
      if (ajustesBruto) {
        ajustesDiaText = ajustesBruto.replace(/\s*\n\s*/g, " ").replace(/\s{2,}/g, " ");
      }
    } else {
      paramText = `Modo: ${phy.parametro || "-"} | PEEP: ${phy.peep || "-"} | FiO2: ${phy.fiO2 || "-"}%`;
    }

    // ==============================================================
    // 🧠 7. CONDUTAS E PROCEDIMENTOS DIÁRIOS (NOVO)
    // ==============================================================
    let condutasTexto = phy.condutas || "Não registrado.";

    // Helper: chave DD/MM/AAAA do DIA LÓGICO (07h às 06h, mesmo critério do BH).
    // Suporta ISO completo, YYYY-MM-DD, DD/MM/AAAA e DD-MM-AAAA.
    const getLogicalDayBR = (dataStr, horario) => {
      if (!dataStr) return null;
      let d;
      if (dataStr.includes('T')) {
        d = new Date(dataStr);
      } else if (/^\d{4}-\d{2}-\d{2}$/.test(dataStr)) {
        const h = (horario || '00:00').split(':');
        d = new Date(`${dataStr}T${h[0] || '00'}:${h[1] || '00'}:00`);
      } else if (/^\d{2}\/\d{2}\/\d{4}$/.test(dataStr)) {
        const [dia, mes, ano] = dataStr.split('/');
        const h = (horario || '00:00').split(':');
        d = new Date(`${ano}-${mes}-${dia}T${h[0] || '00'}:${h[1] || '00'}:00`);
      } else if (/^\d{2}-\d{2}-\d{4}$/.test(dataStr)) {
        const [dia, mes, ano] = dataStr.split('-');
        const h = (horario || '00:00').split(':');
        d = new Date(`${ano}-${mes}-${dia}T${h[0] || '00'}:${h[1] || '00'}:00`);
      } else {
        return null;
      }
      if (isNaN(d.getTime())) return null;
      if (d.getHours() < 7) d.setDate(d.getDate() - 1);
      return `${String(d.getDate()).padStart(2, '0')}/${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
    };

    // DIA LÓGICO ATUAL (07h às 06h) — referência do filtro
    const hojeLogico = getLogicalDayBR(new Date().toISOString());

    // Junta TODOS os registros do DIA LÓGICO: procedimentos diários + IOT + trocas de via aérea + titulação de PEEP
    const registrosDoDia = [
      ...(phy.procedimentosDiarios || []),
      ...(phy.historicoIOT || []),
      ...(phy.historicoTrocaVA || []),
      ...(phy.historicoTitulacaoPeep || []),
    ]
      .filter(r => r && r.data && getLogicalDayBR(r.data, r.horario) === hojeLogico)
      .sort((a, b) => (a.horario || "").localeCompare(b.horario || ""));

    if (registrosDoDia.length > 0) {
      const listaProcedimentos = registrosDoDia.map(proc => `• [${proc.horario}] ${proc.textoFormatado || proc.tipo}`);
      condutasTexto += `\n\nProcedimentos registrados no plantão:\n${listaProcedimentos.join("\n")}`;
    }

    // ==============================================================
    // 📝 CONSTRUÇÃO DO TEXTO FINAL
    // ==============================================================
    let evo = `EVOLUÇÃO FISIOTERAPÊUTICA\n\n`;

    evo += `--- HISTÓRIA E DIAGNÓSTICOS ---\n`;
    evo += `HISTÓRIA CLÍNICA:\n${getField('historia')}\n\n`;
    evo += `DIAGNÓSTICOS AGUDOS:\n${getField('diagAgudos')}\n\n`;
    evo += `HPP:\n${getField('diagCronicos')}\n\n`;
    evo += `NÍVEL DE CONSCIÊNCIA BASAL: ${getField('conscienciaBasal')}\n\n`;

    evo += `--- AVALIAÇÃO POR SISTEMAS ---\n`;
    evo += `SISTEMA RESPIRATÓRIO:\n`;
    evo += `${padraoResp}. Expansibilidade torácica ${phy.expansibilidadeTipo?.toLowerCase() || "não avaliada"}, com predomínio ${phy.expansibilidadePredominio?.toLowerCase() || "não avaliado"}. `;
    evo += `Ausculta pulmonar: ${phy.auscultaPulmonar || "não informada"}. `;
    evo += `Apresenta tosse ${phy.tosse?.toLowerCase() || "não informada"}, ${secrecaoTxt}. `;
    evo += `Paciente ${desconfortoTxt}.\n\n`;

    evo += `SISTEMA CARDIOVASCULAR:\n`;
    evo += `Paciente ${hemodinamicaStatus}, ${dvaText}.\n\n`;

    evo += `SISTEMA NERVOSO:\n`;
    evo += `${neuroInicio}${drogasSed}, ${rassGcs}. Pupilas: ${pupilas}.\n\n`;

    evo += `SISTEMA MUSCULOESQUELÉTICO:\n`;
    evo += `${forcaMuscular}${mrcDisplay}. Tônus muscular ${phy.tonusMuscular?.toLowerCase() || "não avaliado"}. ${phy.retracoesMusculares ? "Com" : "Sem"} sinais de retrações musculares. `;
    evo += `Amplitude de movimento ${phy.amplitudeMovimento?.toLowerCase() || "não avaliada"}${phy.amplitudeMovimento === "Reduzida" && phy.amplitudeDescricao ? ` em ${phy.amplitudeDescricao}` : ""}.\n`;
    evo += `Mobilidade no leito (IMS): ${imsPlano || "não avaliada"}.\n\n`;

    evo += `FUNCIONALIDADE:\n`;
    evo += `${funcText}\n\n`;

    evo += `--- SUPORTE VENTILATÓRIO ---\n`;
    evo += `Suporte Atual: ${phy.suporte || "Não informado"}\n`;
    evo += `Tempo de VM: ${getTempoVMText(p) || "-"}\n`;
    evo += `Parâmetros: ${paramText}\n`;
    if (ajustesDiaText) evo += `Ajustes do Dia: ${ajustesDiaText}\n`;
    evo += `\n`;

    evo += `--- GASOMETRIA ---\n`;
    evo += `${gasoTxt}\n`;

    if (phy.dataHMEF) {
      evo += `Filtro HMEF:\nData de instalação: ${formatDt(phy.dataHMEF)}\n\n`;
    }
    if (phy.dataSFA) {
      evo += `Sistema Fechado de Aspiração (Trach Care):\nData de instalação: ${formatDt(phy.dataSFA)}\n\n`;
    }
    if (phy.cuffM || phy.cuffT || phy.cuffN) {
      evo += `Pressão do Cuff (cmH2O):\nManhã: ${phy.cuffM || "-"} | Tarde: ${phy.cuffT || "-"} | Noite: ${phy.cuffN || "-"}\n\n`;
    } else {
      evo += `\n`; 
    }

    evo += `--- CONDUTAS FISIOTERAPÊUTICAS ---\n`;
    evo += `${condutasTexto}\n\n`;

    evo += `--- PLANO / METAS PARA PRÓXIMO PLANTÃO ---\n`;
    evo += `${phy.planoMetas || "Não registrado."}\n\n`;

    evo += `--- OBSERVAÇÕES IMPORTANTES ---\n`;
    evo += `${phy.observacoes || "Sem observações."}\n\n`;

    evo += `--- INTERCORRÊNCIAS ---\n`;
    evo += `${phy.intercorrencias || "Sem intercorrências no plantão."}`;

    setPhysioEvoText(evo);
    setShowPhysioEvoModal(true);
  };

  // --- FUNÇÃO: TROCA DE SUPORTE VENTILATÓRIO ---
  const handleSuporteChange = (novoSuporte) => {
    // 1. Atualiza o nome do suporte escolhido
    updateNested("physio", "suporte", novoSuporte);
      
    // 2. Limpa os parâmetros antigos (para não sobrar PEEP da VM se o paciente for para o Ar Ambiente)
    updateNested("physio", "parametro", "");
    updateNested("physio", "peep", "");
    updateNested("physio", "fiO2", "");
    updateNested("physio", "volCorrente", "");
    updateNested("physio", "pressaoControlada", "");
    updateNested("physio", "pressaoSuporte", "");
  };

  // --- 1. Calcular a Data de Troca (Ex: Filtro HMEF vence em 168h / 7 dias) ---
    const calculateExchangeDate = (dateString, hoursToAdd) => {
      if (!dateString) return "";
      // Ajusta para o meio-dia para evitar bugs de fuso horário no JavaScript
      const d = new Date(dateString + 'T12:00:00'); 
      d.setHours(d.getHours() + hoursToAdd);
      
      // Formata a data de saída para DD/MM/AA
      const dd = String(d.getDate()).padStart(2, '0');
      const mm = String(d.getMonth() + 1).padStart(2, '0');
      const yy = String(d.getFullYear()).slice(-2);
      
      return `${dd}/${mm}/${yy}`;
    };

    // --- 2. Verificar se o dispositivo está vencido (Fica vermelho na tela) ---
    const isDeviceExpired = (dateString, maxHours) => {
      if (!dateString) return false;
      const deviceDate = new Date(dateString + 'T12:00:00');
      const now = new Date();
      // Diferença em milissegundos convertida para horas
      const diffInHours = (now - deviceDate) / (1000 * 60 * 60);
      return diffInHours >= maxHours;
    };

    // --- 3. Acionar a Impressora para a Gasometria ---
    const handlePrintGasometria = () => {
      window.print();
    };

// --- FERRAMENTAS DO BALANÇO HÍDRICO (TÉCNICO) ---

// 1. Função Vital: Atualizar células do BH (Agora com Roteamento Histórico)
  const updateBH = (hour, category, item, value) => {
    // MARCA EDIÇÃO LOCAL: impede o listener unificado de sobrescrever a digitação
    editCountRef.current += 1;
    localEditRef.current = true;
    scheduleLocalEditRelease();

    setPatients(prev => {
      const up = [...prev];
      const p = JSON.parse(JSON.stringify(up[activeTab])); // Cópia profunda para não ferir o estado

      // A. O Roteador: Identifica se estamos editando o Hoje ou o Passado
      const logicalToday = getLogicalDate();
      const isHistorical = selectedBHDate !== (p.bh?.date || logicalToday);

      let targetBH; // O ponteiro que vai guiar onde salvaremos o dado

      if (isHistorical) {
        // B. Rota do Histórico: Garante que o arquivo morto existe
        if (!Array.isArray(p.historico_bh)) {
          p.historico_bh = (p.historico_bh && typeof p.historico_bh === "object")
            ? Object.values(p.historico_bh).filter(h => h && typeof h === "object" && !Array.isArray(h))
            : [];
        }
        
        // Localiza a gaveta exata do dia que foi destravado na Caixa Preta
        let historyIndex = p.historico_bh.findIndex(h => h && h.date === selectedBHDate);
        
        // Failsafe de segurança: se a gaveta não existir, cria uma para a data
        if (historyIndex === -1) {
          p.historico_bh.push({ date: selectedBHDate, gains: {}, losses: {}, vitals: {}, irrigation: {} });
          historyIndex = p.historico_bh.length - 1;
        }
        
        targetBH = p.historico_bh[historyIndex];
      } else {
        // C. Rota do Hoje: Edição do plantão ativo
        if (!p.bh) p.bh = { date: logicalToday, gains: {}, losses: {}, vitals: {}, irrigation: {} };
        targetBH = p.bh;
      }

      // D. A Injeção do Dado no local correto
      if (!targetBH[category]) targetBH[category] = {};
      
      if (category === "irrigation") {
        targetBH.irrigation[hour] = value;
      } else {
        if (!targetBH[category][hour]) targetBH[category][hour] = {};
        targetBH[category][hour][item] = value;
      }

      up[activeTab] = p;
      return up;
    });
  };

  // Grava UMA célula do BH/SSVV no Firestore (caminho de campo via FieldPath).
  // Com 2 abas abertas (PC + celular), cada blur grava SÓ a célula editada —
  // nenhuma aba sobrescreve o paciente inteiro nem apaga dados da outra.
  const saveBHCell = async (category, hour, item, value) => {
    if (!db || !currentPatient) return;

    const contagemNoInicio = editCountRef.current;
    let idBruto = currentPatient.id !== undefined ? currentPatient.id : currentPatient.leito;
    const apenasNumero = String(idBruto).replace(/bed_/g, "");
    const docId = `bed_${apenasNumero === "0" ? "1" : apenasNumero}`;
    const leitoRef = doc(db, "leitos_uti", docId);

    const logicalToday = getLogicalDate();
    const isHistorical = selectedBHDate !== (currentPatient.bh?.date || logicalToday);

    // ── ROTA DO DIA ATUAL: bh é MAPA, FieldPath é seguro ──
    if (!isHistorical) {
      const fieldPath = category === "irrigation"
        ? new FieldPath("bh", "irrigation", hour)
        : new FieldPath("bh", category, hour, item);
      try {
        auditarEscrita("saveBHCell-dia-atual", docId, { bh: { [category]: { [hour]: item ? { [item]: value } : value } } }, { merge: true, nota: `cat=${category} hora=${hour} item=${item || "-"}` });
        await updateDoc(leitoRef, fieldPath, value);
        if (editCountRef.current === contagemNoInicio) localEditRef.current = false;
      } catch (err) {
        console.error("Erro ao salvar célula do BH:", err);
        if (editCountRef.current === contagemNoInicio) localEditRef.current = false;
      }
      return;
    }

    // ── ROTA HISTÓRICA: NUNCA usar FieldPath(“historico_bh”, String(idx), …)
    // O Firestore converte o ARRAY em MAPA de chaves numéricas e corrompe o campo.
    // Correto: ler o array do servidor, alterar a gaveta da data e gravar o array inteiro.
    try {
      const leitoSnap = await getDoc(leitoRef);
      const dadosAtuais = leitoSnap.exists() ? leitoSnap.data() : {};

      // Garante array (e já recupera mapas corrompidos via Object.values)
      const historico = Array.isArray(dadosAtuais.historico_bh)
        ? dadosAtuais.historico_bh
        : (dadosAtuais.historico_bh && typeof dadosAtuais.historico_bh === "object"
            ? Object.values(dadosAtuais.historico_bh).filter(h => h && typeof h === "object" && !Array.isArray(h))
            : []);

      // Localiza a gaveta da data selecionada; se não existir, cria
      let gaveta = historico.find(h => h && h.date === selectedBHDate);
      if (!gaveta) {
        gaveta = { date: selectedBHDate, gains: {}, losses: {}, vitals: {}, irrigation: {} };
        historico.push(gaveta);
      }

      if (!gaveta[category]) gaveta[category] = {};
      if (category === "irrigation") {
        gaveta.irrigation[hour] = value;
      } else {
        if (!gaveta[category][hour]) gaveta[category][hour] = {};
        gaveta[category][hour][item] = value;
      }

      auditarEscrita("saveBHCell-historico", docId, { historico_bh: historico }, { merge: true, nota: `cat=${category} hora=${hour} item=${item || "-"} datas=${historico.length}` });
      await updateDoc(leitoRef, { historico_bh: historico });
      if (editCountRef.current === contagemNoInicio) localEditRef.current = false;
    } catch (err) {
      console.error("Erro ao salvar célula do BH (histórico):", err);
      if (editCountRef.current === contagemNoInicio) localEditRef.current = false;
    }
  };

  // 2. Imprimir Balanço Hídrico
  const handlePrintBH = () => {
    window.print();
  };

  const resetPhysio = () => {
    if (
      window.confirm(
        "Isso apagará os dados atuais de fisioterapia deste leito para evitar erros de leitura de registros muito antigos. Deseja continuar?"
      )
    ) {
      const up = [...patients];
      up[activeTab].physio = defaultPatient(activeTab).physio;
      setPatients(up);
      save(up[activeTab]);
    }
  };

const handleFinalizeNursingAdmission = async () => {
    const reqBraden = [
      "braden_percepcao", "braden_umidade", "braden_atividade",
      "braden_mobilidade", "braden_nutricao", "braden_friccao",
    ];
    const reqMorse = [
      "morse_historico", "morse_diagnostico", "morse_auxilio",
      "morse_terapiaIV", "morse_marcha", "morse_estadoMental",
    ];

    // 1. VALIDAÇÃO DE SEGURANÇA (Hard Stop)
    for (let k of [...reqBraden, ...reqMorse]) {
      if (nursingData[k] === "" || nursingData[k] === null || nursingData[k] === undefined) {
        alert("O preenchimento de todos os fatores das Escalas de Braden e Morse é obrigatório.");
        return;
      }
    }

    // 2. MATEMÁTICA DAS ESCALAS
    const bradenTotal = reqBraden.reduce((acc, curr) => acc + (parseInt(nursingData[curr]) || 0), 0);
    let bradenRisco = bradenTotal <= 9 ? "Altíssimo" : bradenTotal <= 12 ? "Alto" : bradenTotal <= 14 ? "Moderado" : bradenTotal <= 18 ? "Leve" : "Sem Risco";

    const morseTotal = reqMorse.reduce((acc, curr) => acc + (parseInt(nursingData[curr]) || 0), 0);
    let morseRisco = morseTotal >= 45 ? "Alto" : morseTotal >= 25 ? "Baixo" : "Sem Risco";

    // 3. RECUPERANDO DADOS MÉDICOS COM CLONE PROFUNDO (O Padrão Ouro)
    const pacienteBase = patients[activeTab];
    const r = pacienteBase ? JSON.parse(JSON.stringify(pacienteBase)) : {};
    
    const adm = r.admissionData || r.admissoes || {};
    const historia = adm.historia || "Sem registro prévio";

    // Concordância de gênero — cada handler declara o seu `isFem`
    // (não existe versão global no componente). `g` fica junto para que
    // os helpers de redação e o statusCardio usem o mesmo par.
    const sexoPac = String(
      r.sexo ?? pacientesRef?.current?.[activeTab]?.sexo ?? ""
    ).trim().toLowerCase();
    const isFem = sexoPac === "f" || sexoPac.startsWith("fem");
    const g = (fem, masc) => (isFem ? fem : masc);

    // 4. PROCESSAMENTO DE LESÕES (Blindagem contra apagamento)
    const lesoesLista = nursingData.lesoes || r.enfermagem?.lesoes || r.admissaoEnfermagem?.lesoes || [];
    const textoLesoes = lesoesLista.length > 0 
      ? lesoesLista.map(l => `- [${l.origem === 'incidencia' ? 'ADQUIRIDA NA UTI' : 'PRÉVIA'}] ${l.localizacao}. Curativo: ${l.curativo || "Não especificado"}`).join('\n')
      : "Pele íntegra / Sem lesões por pressão.";

    // 
    // DADOS COMPLEMENTARES PARA O TEXTO DE ADMISSÃO
    // 
    const nivelConsciencia = adm.conscienciaBasal || adm.exameNeuro || "não especificado";
    const pupilas = adm.pupilas || "não especificado";

    // Primeiros Sinais Vitais (do BH de admissão)
    const todosBHs = [
      ...(r.historico_bh || []),
      r.bh
    ].filter(bh => bh && bh.vitals && bh.date)
     .sort((a, b) => (a.date || "").localeCompare(b.date || ""));

    const bhAdmissao = todosBHs[0];
    let primeiraFC = "", primeiraFR = "", primeiraSpO2 = "";
    let primeiraPAS = "", primeiraPAD = "", primeiraPAM = "", primeiraTemp = "";

    if (bhAdmissao?.vitals) {
      const horarios = Object.keys(bhAdmissao.vitals).sort();
      for (let h of horarios) {
        const v = bhAdmissao.vitals[h];
        if (!primeiraFC && v["FC (bpm)"]) primeiraFC = v["FC (bpm)"];
        if (!primeiraFR && v["FR (irpm)"]) primeiraFR = v["FR (irpm)"];
        if (!primeiraSpO2 && v["SpO2 (%)"]) primeiraSpO2 = v["SpO2 (%)"];
        if (!primeiraPAS && v["PAS"]) primeiraPAS = v["PAS"];
        if (!primeiraPAD && v["PAD"]) primeiraPAD = v["PAD"];
        if (!primeiraPAM && v["PAM"]) primeiraPAM = v["PAM"];
        if (!primeiraTemp && v["Temp (°C)"]) primeiraTemp = v["Temp (°C)"];
      }
    }

    const fcNum = parseInt(primeiraFC);
    const frNum = parseInt(primeiraFR);
    const spo2Num = parseInt(primeiraSpO2);

    const statusCardio = isNaN(fcNum)
      ? "Ritmo não avaliado"
      : fcNum > 100 ? g("Taquicárdica", "Taquicárdico")
      : fcNum < 60 ? g("Bradicárdica", "Bradicárdico")
      : g("Normocárdica", "Normocárdico");

    const statusResp = isNaN(frNum)
      ? "Padrão respiratório não avaliado"
      : frNum > 20 ? g("Taquipneica", "Taquipneico")
      : frNum < 12 ? g("Bradipneica", "Bradipneico")
      : g("Eupneica", "Eupneico");

    const descricaoEC = nursingData.enchimentoCapilar?.includes("<")
      ? "preservado"
      : nursingData.enchimentoCapilar?.includes("≥")
        ? "lentificado"
        : "não especificado";

    const estaEmArAmbiente = (nursingData.suporteO2 || "").toLowerCase().includes("ar ambiente");

    let textoDiurese = nursingData.diurese || "não avaliada";
    if (nursingData.diureseCaracteristica && nursingData.diurese !== "Ausente") {
      textoDiurese += ` (${String(nursingData.diureseCaracteristica).toLowerCase()})`;
    }
    const temSVD = nursingData.svdData ? ", com sonda vesical de demora instalada" : "";

    const statusAV = nursingData.acessoVenosoStatus || "não avaliado";
    const temSinaisFlogisticos = nursingData.sinaisFlogisticos ? " — ATENÇÃO: sinais flogísticos presentes!" : "";

    const cuidadosEnf = nursingData.cuidadosEnfermagem || "";

    // ============================================================
    // HELPERS DE REDAÇÃO — normalizam capitalização, concordância e
    // as frases montadas a partir de valores de <select>.
    // ============================================================
    const minusculaInicial = (s) => {
      const t = String(s ?? "").trim();
      if (!t) return "";
      const primeiraPalavra = t.split(/\s+/)[0];
      // Preserva siglas e valores numéricos (VM, VNI, TQT, O₂, 90%...)
      if (/^[A-Z0-9]{2,}[()%]?$/.test(primeiraPalavra)) return t;
      return t.charAt(0).toLowerCase() + t.slice(1);
    };

    // ---------- NEUROLÓGICO ----------
    const textoNeurologico = (() => {
      const nivelBruto = String(adm.conscienciaBasal || adm.exameNeuro || "").trim();
      const nivel = nivelBruto
        ? minusculaInicial(nivelBruto)
        : g("vigil e orientada", "vigil e orientado");

      const pupilasBruto = String(adm.pupilas || "").trim();
      if (!pupilasBruto) return `Paciente ${nivel}, pupilas não avaliadas.`;
      return `Paciente ${nivel}, pupilas ${minusculaInicial(pupilasBruto)}.`;
    })();

    // ---------- SUPORTE DE O₂ ----------
    // Usa exatamente as opções do select: Ar Ambiente, Cateter Nasal,
    // Máscara de Venturi, Máscara não Reinalante, VM, VNI, TQT.
    const textoSuporte = (() => {
      const bruto = String(nursingData.suporteO2 || "").trim();
      const chave = bruto.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
      if (!chave) return "em suporte de O₂ não especificado";
      if (chave.includes("ar ambiente")) return "em ar ambiente";
      if (chave.includes("cateter")) return "sob cateter nasal de O₂";
      if (chave.includes("venturi")) return "sob máscara de Venturi";
      if (chave.includes("reinalante")) return "sob máscara não reinalante";
      if (chave.startsWith("vm") || chave.includes("ventilacao mecanica")) return "em ventilação mecânica invasiva";
      if (chave.includes("vni")) return "em ventilação não invasiva (VNI)";
      if (chave.includes("tqt") || chave.includes("traqueostomia")) return "em macronebulização por traqueostomia";
      return `em ${minusculaInicial(bruto)}`;
    })();

    // ---------- ESFORÇO VENTILATÓRIO ----------
    // "Sem esforço" não pode entrar em "com esforço ventilatório X".
    const textoEsforco = (() => {
      const v = String(nursingData.esforcoRespiratorio || "").trim();
      if (!v) return ", esforço ventilatório não especificado";
      if (/^sem\b/i.test(v)) return ", sem esforço ventilatório";
      const semCom = v.replace(/^com\s+/i, "").trim();
      const grau = semCom.replace(/^esfor[çc]o\s+/i, "").trim();
      if (/^(leve|moderado|intenso|acentuado|discreto|m[ií]nimo)$/i.test(grau)) {
        return `, com esforço ventilatório ${minusculaInicial(grau)}`;
      }
      return `, ${minusculaInicial(v)}`;
    })();

    // ---------- SATURAÇÃO ----------
    // O qualificador vem DEPOIS do substantivo, como em texto clínico.
    const textoSaturacao = (() => {
      if (isNaN(spo2Num)) return "saturação periférica não avaliada";
      const qualif = spo2Num < 89 ? "baixa" : spo2Num <= 92 ? "limítrofe" : "adequada";
      return `saturação periférica ${qualif} (SpO₂: ${spo2Num}%)`;
    })();

    // ---------- PELE E MUCOSAS ----------
    const textoMucosas = (() => {
      const termos = [minusculaInicial(nursingData.coloracaoPele || g("Normocorada", "Normocorado"))];

      const cianose = String(nursingData.cianose || "");
      const temCianose = /cian[oó]tic/i.test(cianose) && !/a-?cian/i.test(cianose);
      termos.push(temCianose ? g("cianótica", "cianótico") : g("acianótica", "acianótico"));

      const ictericia = String(nursingData.ictericia || "");
      const temIctericia = /ict[eé]ric/i.test(ictericia) && !/anict/i.test(ictericia);
      termos.push(temIctericia ? g("ictérica", "ictérico") : g("anictérica", "anictérico"));

      const texto = termos.filter(Boolean).join(", ");
      return texto.charAt(0).toUpperCase() + texto.slice(1);
    })();

    // ============================================================
    // GLICEMIA (HGT) — lida do BH do dia assistencial.
    // Na admissão há UMA única aferição, então a frase é direta:
    // "112 mg/dL — euglicêmico".
    // Limiares da evolução: hipoglicemia < 70 | hiperglicemia > 180.
    // Sem nenhum HGT, a linha não é gerada.
    // ============================================================
    const textoGlicemia = (() => {
      const achados = [];
      if (r.bh && typeof r.bh === "object") {
        const horasVistas = new Set();
        ["gains", "losses", "vitals"].forEach((cat) => {
          const mapa = r.bh[cat];
          if (!mapa || typeof mapa !== "object") return;
          Object.keys(mapa).forEach((hora) => {
            if (horasVistas.has(hora)) return;          // 1 registro por hora
            const cel = mapa[hora];
            if (!cel || typeof cel !== "object") return;
            const chave = Object.keys(cel).find((k) => /^hgt/i.test(String(k || "").trim()));
            if (!chave) return;
            const v = parseFloat(String(cel[chave]).replace(",", "."));
            if (!(v > 0)) return;
            horasVistas.add(hora);
            achados.push({ hora, valor: v });
          });
        });
        achados.sort((a, b) => String(a.hora).localeCompare(String(b.hora)));
      }

      if (!achados.length) return "";

      const ultima = achados[achados.length - 1];
      const estado =
        ultima.valor < 70 ? g("hipoglicêmica", "hipoglicêmico")
        : ultima.valor > 180 ? g("hiperglicêmica", "hiperglicêmico")
        : g("euglicêmica", "euglicêmico");

      // Caso real da admissão: uma única aferição
      if (achados.length === 1) return `${ultima.valor} mg/dL — ${estado}`;

      // Guarda de segurança: se o BH já tiver mais de uma (registro posterior)
      const menor = Math.min(...achados.map((x) => x.valor));
      const maior = Math.max(...achados.map((x) => x.valor));
      return `${ultima.valor} mg/dL — ${estado} (mín. ${menor} / máx. ${maior} em ${achados.length} aferições)`;
    })();

    // 5. O NOVO CARIMBADOR (Texto Integrado para Evolução)
    const text = `ADMISSÃO DE ENFERMAGEM

--- HISTÓRIA CLÍNICA (ADMISSÃO MÉDICA) ---
${historia}

--- DADOS DE ENFERMAGEM ---
Escala de Dor: ${nursingData.dor || "0"} | Hemodiálise: ${nursingData.hemodialise ? `Sim (Acesso: ${nursingData.acessoHemodialise || "não especificado"})` : "Não"}
Precauções: ${nursingData.precaucao || "Padrão"}

SSVV DA ADMISSÃO
${!isNaN(fcNum) ? `FC: ${fcNum} bpm` : "FC: não registrada"} | ${!isNaN(frNum) ? `FR: ${frNum} ipm` : "FR: não registrada"} | ${!isNaN(spo2Num) ? `SpO₂: ${spo2Num}%` : "SpO₂: não registrada"}${primeiraTemp ? ` | Temp: ${primeiraTemp}°C` : ""}${primeiraPAS ? ` | PA: ${primeiraPAS}` : ""}${primeiraPAD ? `/${primeiraPAD}` : ""}${primeiraPAM ? ` (PAM: ${primeiraPAM})` : ""}

AVALIAÇÃO POR SISTEMAS
Neurológico: ${textoNeurologico}
Cardiovascular: ${statusCardio}${!isNaN(fcNum) ? ` (FC: ${fcNum} bpm)` : ""}, pulsos periféricos ${minusculaInicial(nursingData.pulsos || "não especificados")}, tempo de enchimento capilar ${descricaoEC}.
Respiratório: ${statusResp}${!isNaN(frNum) ? ` (FR: ${frNum} ipm)` : ""} ${textoSuporte}${textoEsforco}. ${textoSaturacao.charAt(0).toUpperCase() + textoSaturacao.slice(1)}.
Abdome: ${nursingData.abdome || "Flácido, indolor à palpação, ruídos hidroaéreos presentes."}
Pele e mucosas: ${textoMucosas}. ${textoLesoes.includes("Pele íntegra") ? "Sem lesões cutâneas." : `\nLesões:\n${textoLesoes}`}
Diurese: ${textoDiurese}${temSVD}.
${textoGlicemia ? `Glicemia: ${textoGlicemia}.\n\n` : ""}DISPOSITIVOS INVASIVOS:
AVP: ${nursingData.avpLocal ? `${nursingData.avpLocal} (Data: ${formatarData(nursingData.avpData)})` : "Não possui"}
CVC/PICC: ${nursingData.cvcLocal ? `${nursingData.cvcLocal} (Ins: ${formatarData(nursingData.cvcData)})${nursingData.cvcRetiradaData ? `| RETIRADA: ${formatarData(nursingData.cvcRetiradaData)}` : ""}` : "Não possui"}
SHILEY: ${nursingData.shileyLocal ? `${nursingData.shileyLocal} (Ins: ${formatarData(nursingData.shileyData)})${nursingData.shileyRetiradaData ? `| RETIRADA: ${formatarData(nursingData.shileyRetiradaData)}` : ""}` : "Não possui"}
SVD: ${nursingData.svdData ? `Sim (Ins: ${formatarData(nursingData.svdData)})${nursingData.svdRetiradaData ? `| RETIRADA: ${formatarData(nursingData.svdRetiradaData)}` : ""}` : "Não possui"}
SNE: ${nursingData.sneCm ? `Fixação em ${nursingData.sneCm} cm (Data: ${formatarData(nursingData.sneData)})` : "Não possui"}
Drenos: ${nursingData.drenoTipo || "Nenhum"}

INTEGRIDADE CUTÂNEA E CURATIVOS:
${textoLesoes}

ESCALAS DE RISCO
- BRADEN: ${bradenTotal} pontos (Risco: ${bradenRisco})
- MORSE: ${morseTotal} pontos (Risco de Queda: ${morseRisco})

CUIDADOS DE ENFERMAGEM INICIAIS
${cuidadosEnf || "Instalação em leito, identificação e orientações ao paciente/acompanhante.\nVerificação de alergias e pulseira de identificação.\nManter oxigenoterapia para SpO₂ ≥ 92%, titular conforme necessidade.\nMonitorização contínua (cardioscopia, PA não invasiva a cada 15 min, oximetria).\nPunção de acesso venoso periférico, se necessário.\nControle de diurese e balanço hídrico estrito.\nAdministrar medicamentos prescritos conforme evolução.\nManter decúbito elevado (30–45°) para otimizar ventilação.\nMedidas de conforto e posicionamento no leito.\nOferecer apoio emocional e orientações iniciais ao acompanhante."}

---
Documento gerado eletronicamente e registrado nos indicadores de performance da unidade.
`;

    // 
    // 6. 🛡️ ATUALIZAÇÃO BLINDADA DO OBJETO DO PACIENTE
    //
    
    // O COFRE DA ENFERMAGEM: Se não existe, cria a admissão imutável
    if (!r.admissaoEnfermagem) {
      r.admissaoEnfermagem = JSON.parse(JSON.stringify({
        ...nursingData,
        lesoes: lesoesLista,
        dataRegistroAdmissao: new Date().toISOString()
      }));
    }

    // A LOUSA DIÁRIA: Abastece o painel de evolução diário
    r.enfermagem = JSON.parse(JSON.stringify({ 
      ...(r.enfermagem || {}), 
      ...nursingData, 
      lesoes: lesoesLista 
    }));
    
    // Atualiza a interface gráfica imediatamente
    const up = [...patients];
    up[activeTab] = r;
    setPatients(up);

    if (typeof save === "function") {
      save(r, "Enfermagem: Admissão e Indicadores Atualizados");
    }

    // =========================================================================
    // 7. TRADUÇÃO DOS DETALHES DAS ESCALAS PARA AUDITORIA
    // =========================================================================
    const detalhesBraden = {
      percepcaoSensorial: BRADEN_OPTIONS.percepcao.find(opt => opt.value == nursingData.braden_percepcao)?.label || "N/D",
      umidade: BRADEN_OPTIONS.umidade.find(opt => opt.value == nursingData.braden_umidade)?.label || "N/D",
      atividade: BRADEN_OPTIONS.atividade.find(opt => opt.value == nursingData.braden_atividade)?.label || "N/D",
      mobilidade: BRADEN_OPTIONS.mobilidade.find(opt => opt.value == nursingData.braden_mobilidade)?.label || "N/D",
      nutricao: BRADEN_OPTIONS.nutricao.find(opt => opt.value == nursingData.braden_nutricao)?.label || "N/D",
      friccaoCisalhamento: BRADEN_OPTIONS.friccao.find(opt => opt.value == nursingData.braden_friccao)?.label || "N/D",
    };

    const detalhesMorse = {
      historicoDeQuedas: MORSE_OPTIONS.historico.find(opt => opt.value == nursingData.morse_historico)?.label || "N/D",
      diagnosticoSecundario: MORSE_OPTIONS.diagnostico.find(opt => opt.value == nursingData.morse_diagnostico)?.label || "N/D",
      auxilioNaMarcha: MORSE_OPTIONS.auxilio.find(opt => opt.value == nursingData.morse_auxilio)?.label || "N/D",
      terapiaEndovenosa: MORSE_OPTIONS.terapiaIV.find(opt => opt.value == nursingData.morse_terapiaIV)?.label || "N/D",
      marcha: MORSE_OPTIONS.marcha.find(opt => opt.value == nursingData.morse_marcha)?.label || "N/D",
      estadoMental: MORSE_OPTIONS.estadoMental.find(opt => opt.value == nursingData.morse_estadoMental)?.label || "N/D",
    };

    // 8. CARIMBADOR DE INDICADORES (Firebase)
    try {
      const historicoRef = collection(db, "indicadores_performance");
      const baseData = {
        cpf: r.cpf,
        idInternacao: r.idInternacao,
        dataRegistro: serverTimestamp(),
        nomePaciente: r.nome
      };

      await addDoc(historicoRef, { ...baseData, tipo: "BRADEN", valor: bradenTotal, risco: bradenRisco, respostas: detalhesBraden });
      await addDoc(historicoRef, { ...baseData, tipo: "MORSE", valor: morseTotal, risco: morseRisco, respostas: detalhesMorse });

      const dispositivos = [
        { nome: "SVD", ativo: !!nursingData.svdData, inicio: nursingData.svdData, fim: nursingData.svdRetiradaData },
        { nome: "CVC", ativo: !!nursingData.cvcLocal, inicio: nursingData.cvcData, fim: nursingData.cvcRetiradaData },
        { nome: "SHILEY", ativo: !!nursingData.shileyLocal, inicio: nursingData.shileyData, fim: nursingData.shileyRetiradaData }
      ];

      for (let disp of dispositivos) {
        if (disp.ativo) {
          await addDoc(historicoRef, { ...baseData, tipo: "DISPOSITIVO_INICIO", nome: disp.nome, data: disp.inicio });
          if (disp.fim) {
            await addDoc(historicoRef, { ...baseData, tipo: "DISPOSITIVO_FIM", nome: disp.nome, data: disp.fim });
          }
        }
      }

      const incidencias = lesoesLista.filter(l => l.origem === "incidencia");
      for (let lpp of incidencias) {
        await addDoc(historicoRef, { ...baseData, tipo: "LPP_INCIDENCIA", local: lpp.localizacao });
      }

      // =========================================================================
      // 💡 AUDITORIA GLOBAL: Registo da Admissão de Enfermagem
      // =========================================================================
      const auditoriaFn = typeof registrarLogAuditoria === "function" 
        ? registrarLogAuditoria 
        : (typeof registarLogAuditoria === "function" ? registarLogAuditoria : null);
      
      if (auditoriaFn) {
        const lesoesPrevias = lesoesLista.filter(l => l.origem !== "incidencia").length;
        auditoriaFn(
          "ADMISSÃO DE ENFERMAGEM FINALIZADA", 
          `Braden: ${bradenTotal} (${bradenRisco}) | LPP Prévia Admissão: ${lesoesPrevias > 0 ? "Sim" : "Não"}`, 
          `Leito ${activeTab + 1}`, 
          r.nome || "Paciente não identificado"
        );
      }

    } catch (e) {
      console.error("Erro ao carimbar indicadores:", e);
    }

    // Finalização da Interface
    setShowNursingModal(false);
    setGeneratedAdmissionText(text);
    setViewMode("nursing"); 
  };

  // ========================================================================
  // MAPA DE VENTILAÇÃO MECÂNICA (FISIOTERAPIA)
  // ========================================================================

  const handleAddVmEntry = (novaColuna) => {
    // 🔒 TRAVA DE EDIÇÃO LOCAL — mesmo padrão de updateNested/updateVmEntry.
    // Sem isto, o listener único de leitos_uti reescreve o estado com o
    // documento anterior e a coluna recém-criada desaparece.
    editCountRef.current += 1;
    localEditRef.current = true;
    scheduleLocalEditRelease();

    // ✅ Base SÍNCRONA a partir do REF — não do estado React.
    const base = JSON.parse(JSON.stringify(patientsRef.current[activeTab] || {}));
    if (!base.physio) base.physio = {};
    if (!Array.isArray(base.physio.vmFlowsheet)) base.physio.vmFlowsheet = [];

    // Se o modal já envia a coluna completa (com todas as edições do usuário),
    // usa exatamente esse objeto. Senão, cria a coluna herdando physio.
    let newEntry;
    if (novaColuna && (novaColuna.id || novaColuna.dataHora)) {
      newEntry = { ...novaColuna };
      if (!newEntry.id) newEntry.id = String(Date.now());
    } else {
      const now = new Date();
      const dataHora = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')} - ${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
      const diasUti = typeof getDaysD1 === 'function'
        ? getDaysD1(base.dataInternacao || base.dataAdmissao)
        : "";
      const diasVm = typeof getTempoVMText === 'function'
        ? getTempoVMText(base)
        : "";
      newEntry = {
        id: Date.now().toString(),
        dataHora,
        suporte: base.physio.suporte || "",
        diasUti,
        diasVm,
        modo: base.physio.parametro || "",
        fluxo: base.physio.fluxo || "",
        fio2: base.physio.fiO2 || "",
        peep: base.physio.peep || "",
        vc: base.physio.volCorrente || "",
        pc: base.physio.pressaoControlada || "",
        ps: base.physio.pressaoSuporte || "",
        frSet: base.physio.fr || "",
        frTotal: "",
        cuffM: base.physio.cuffM || "",
        cuffT: base.physio.cuffT || "",
        cuffN: base.physio.cuffN || "",
        despertarS: false, despertarN: false,
        vtPc: "", vm: "", fluxoInsp: "", tInsp: "", ie: "",
        pPico: "", pPlato: "", dp: "", cst: "",
        cdin: "", rva: "", autoPeep: "", p01: "", irrs: "",
        satO2: base.physio.satO2 || "",
        etco2: base.physio.etco2 || "",
        ajustesDia: ""
      };
    }

    // Deduplica: se o ID já existe, substitui; senão, acrescenta
    const idx = base.physio.vmFlowsheet.findIndex(e => String(e.id) === String(newEntry.id));
    if (idx >= 0) base.physio.vmFlowsheet[idx] = newEntry;
    else base.physio.vmFlowsheet.push(newEntry);

    // 1) Ref síncrono (o save lê daqui)
    patientsRef.current[activeTab] = base;

    // 2) Estado com updater funcional
    setPatients(prev => {
      const novos = [...prev];
      novos[activeTab] = base;
      patientsRef.current[activeTab] = base;
      return novos;
    });

    // 3) Grava UMA vez, de forma síncrona — sem requestAnimationFrame
    save(base, "Fisioterapia: Adicionou nova coluna de avaliação no Mapa de Suporte Ventilatório");
  };

  const updateVmEntry = (index, field, value) => {
    // 🔒 Trava de edição local (incrementa o contador, igual ao updateNested)
    editCountRef.current += 1;
    if (localEditRef) localEditRef.current = true;
    scheduleLocalEditRelease();
    setPatients(prev => {
      const up = [...prev];
      const p = JSON.parse(JSON.stringify(up[activeTab])); // Cópia profunda segura

      if (!p.physio || !p.physio.vmFlowsheet) return prev; // Trava de segurança

      let entry = p.physio.vmFlowsheet[index];
      if (!entry) return prev;

      entry[field] = value;

      // 🧠 MOTOR DE CÁLCULO AUTOMÁTICO (Mecânica Ventilatória)
      // Cst agora é EDITÁVEL MANUALMENTE: o cálculo automático só preenche quando
      // o campo está vazio — nunca sobrescreve um valor digitado à mão.

      // Se o usuário está editando o próprio Cst, apenas guarda o valor digitado
      if (field === 'cst') {
        p.physio.vmFlowsheet[index] = entry;
        up[activeTab] = p;
        return up;
      }

      // Substitui vírgula por ponto para não dar erro no cálculo se o fisio digitar "14,5"
      const plato = parseFloat(entry.pPlato?.toString().replace(',', '.'));
      const peep = parseFloat(entry.peep?.toString().replace(',', '.'));
      const vc = parseFloat(entry.vc?.toString().replace(',', '.'));

      // 1. Calcula a Driving Pressure (DP = PPlatô - PEEP)
      if (!isNaN(plato) && !isNaN(peep)) {
        const dp = plato - peep;
        entry.dp = dp > 0 ? dp.toFixed(0) : "";

        // 2. Complacência Estática (Cst = VC / DP) — SOMENTE se o campo estiver vazio
        const cstVazio = entry.cst === undefined || entry.cst === "" || entry.cst === null;
        if (!isNaN(vc) && dp > 0 && cstVazio) {
          const cst = vc / dp;
          entry.cst = cst.toFixed(1);
        }
        // Se o usuário JÁ digitou Cst manualmente, o valor NÃO é sobrescrito
      } else {
        // Se o usuário apagar o Platô ou PEEP, limpa a DP; Cst manual é preservado
        if (field === 'pPlato' || field === 'peep') {
          entry.dp = "";
        }
      }

      p.physio.vmFlowsheet[index] = entry;
      up[activeTab] = p;
      return up;
    });
    // O 'save' não está aqui porque a digitação salva no onBlur do input!
  };

  const excluirColunaVm = (entry) => {
    if (!entry?.id) {
      alert("Esta coluna foi criada em uma versão antiga e não pode ser excluída por aqui.");
      return;
    }

    if (localEditRef) localEditRef.current = true;
    scheduleLocalEditRelease();

    let pacienteAtualizado = null;

    setPatients(prev => {
      const up = [...prev];
      const p = JSON.parse(JSON.stringify(up[activeTab]));

      if (!Array.isArray(p.physio?.vmFlowsheet)) return prev;

      p.physio.vmFlowsheet = p.physio.vmFlowsheet.filter(x => x.id !== entry.id);
      up[activeTab] = p;
      pacienteAtualizado = p;
      return up;
    });

    requestAnimationFrame(() => {
      if (pacienteAtualizado) {
        save(pacienteAtualizado, `Fisioterapia: Excluiu coluna do Mapa Ventilatório (${entry.dataHora})`);
      }
    });
  };

  const toggleArrayItem = (category, field, value) => {
    const up = [...patients];
    const p = up[activeTab];
    if (!p[category]) p[category] = {};
    let arr = Array.isArray(p[category][field]) ? [...p[category][field]] : [];
    if (arr.includes(value)) arr = arr.filter(i => i !== value);
    else arr.push(value);
    p[category][field] = arr;
    setPatients(up);
  };

  const handleBlurSave = (logMsg = "Auto-save on blur") => {
    const pac = patientsRef.current[activeTab];
    if (!pac) return;
    const payload = JSON.parse(JSON.stringify(pac));
    delete payload.bh;
    delete payload.vitals;
    delete payload.bh_previous;
    // Garante que o JSON não carregue `undefined` como string "undefined"
    save(payload, logMsg);
  };

  // Adiciona uma nova lesão à lista
  const addLesao = () => {
    const lesoesAtuais = currentPatient.enfermagem?.lesoes || [];
    const novaLesao = {
      id: Date.now(), // ID único para controle
      origem: "prevalencia",
      localizacao: "",
      estagio: "",
      curativo: "",
      dataRegistro: new Date().toISOString().split('T')[0]
    };
    updateNested("enfermagem", "lesoes", [...lesoesAtuais, novaLesao]);
  };

  // Remove uma lesão específica
  const removeLesao = (id) => {
    const lesoesAtuais = currentPatient.enfermagem?.lesoes || [];
    const novasLesoes = lesoesAtuais.filter(l => l.id !== id);
    updateNested("enfermagem", "lesoes", novasLesoes);
    handleBlurSave("Enfermagem: Removeu registro de lesão");
  };

  // Atualiza um campo de uma lesão específica
  const updateLesaoData = (id, campo, valor) => {
    const lesoesAtuais = currentPatient.enfermagem?.lesoes || [];
    
    const novasLesoes = lesoesAtuais.map(l => {
      if (l.id === id) {
        // Se mudar para 'incidencia' e não era antes, dispara o evento adverso
        if (campo === "origem" && valor === "incidencia" && l.origem !== "incidencia") {
          
          // 1. Extrai iniciais e leito com segurança
          const iniciais = currentPatient?.nome 
            ? currentPatient.nome.split(" ").map(n => n[0]).join("").substring(0, 3).toUpperCase() 
            : "SN";
          const leito = currentPatient?.leito || currentPatient?.numeroLeito || "SN";

          // 2. Prepara a armadura completa que o painel da Gestão exige
          const dadosEventoAdverso = {
            tipoEvento: "LPP (Adquirida na UTI)",
            descricao: `Nova lesão detectada em: ${l.localizacao || 'Local não informado'}. Conduta inicial: ${l.curativo || 'Não informada'}.`,
            dataHoraOcorrencia: new Date().toISOString(), // Grava o segundo exato
            leitoOcorrencia: leito,
            pacienteIniciais: iniciais,
            statusAnalise: "Pendente NSP",
            grauDano: "Moderado", // Padrão inicial para LPP, o RT audita depois
            idPaciente: currentPatient?.id || "",
            lesaoIdOriginal: id,
            origemNotificacao: "NursingDashboard"
          };

          // 3. Dispara a notificação completa
          registrarEventoAdverso(dadosEventoAdverso);
        }
        
        return { ...l, [campo]: valor };
      }
      return l;
    });
    
    updateNested("enfermagem", "lesoes", novasLesoes);
  };

  // 1. Apenas abre a janela (Trava de segurança ATUALIZADA para Enfermagem)
  const handleClearData = () => {
    // Dupla checagem: Garante que mesmo se o botão for clicado, a função barra perfis não autorizados
    const role = userProfile?.perfil || userProfile?.role;
    if (role !== "Enfermeiro" && role !== "Desenvolvedor") {
      alert("Acesso Negado: A liberação de leito e registro de desfecho é uma atribuição exclusiva da Enfermagem.");
      return;
    }

    const pacienteAtual = patients[activeTab];
    if (!pacienteAtual || !pacienteAtual.nome) {
      alert("Este leito já está vazio.");
      return;
    }
    
    setShowDischargeModal(true); // Abre o modal de desfecho
  };

  // Função para calcular diferença em dias entre duas datas (formato ISO ou string YYYY-MM-DD)
  const calcularDiferencaDias = (dataInicio, dataFim) => {
    if (!dataInicio || !dataFim) return 0;
    const start = new Date(dataInicio);
    const end = new Date(dataFim);
    const diffTime = Math.abs(end - start);
    const diffDays = Math.ceil(diffTime / (1000 * 60 * 60 * 24));
    return diffDays || 1; // Retorna no mínimo 1 dia se o paciente entrou e saiu no mesmo dia
  };

  // 2. O motor que salva o desfecho, verifica dispositivos e limpa o leito
  const confirmDischarge = async () => {
    console.log("🔥 confirmDischarge DISPARADA", Date.now());
    if (!dischargeDestination) return alert("Selecione o destino do paciente.");

    const pacienteAtual = patients[activeTab];
    const enf = pacienteAtual.enfermagem || {};
    const tinhaVM = pacienteAtual.physio?.suporte === "VM" || pacienteAtual.fisioterapia?.suporte === "VM" || (pacienteAtual.dataIntubacao && !pacienteAtual.dataExtubacao);
    const tinhaCVC = !!(enf.cvcData && !enf.cvcRetiradaData);
    const tinhaSVD = !!(enf.svdData && !enf.svdRetiradaData);
    const tinhaShiley = !!(enf.shileyData && !enf.shileyRetiradaData);
    const ignorarEstatistica = pacienteAtual.ignorarEstatistica === true;

    // Normaliza qualquer data (ISO pura, timestamp ISO ou Date) para
    // "AAAA-MM-DD" no fuso LOCAL, sem hora. Evita o deslocamento de UTC.
    const paraDataLocalISO = (val) => {
      if (!val) return null;
      let d;
      if (val instanceof Date) d = val;
      else if (/^\d{4}-\d{2}-\d{2}$/.test(String(val))) {
        const [y, m, dd] = String(val).split('-').map(Number);
        d = new Date(y, m - 1, dd);          // meia-noite LOCAL
      } else {
        d = new Date(val);                    // timestamp ou DD/MM/AAAA
      }
      if (isNaN(d.getTime())) return null;
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
    };

    // Diferença em DIAS DE CALENDÁRIO (local), não em horas.
    const calcularDias = (ini, fim) => {
      const a = paraDataLocalISO(ini);
      const b = paraDataLocalISO(fim) || paraDataLocalISO(new Date());
      if (!a || !b) return 0;
      const [ay, am, ad] = a.split('-').map(Number);
      const [by, bm, bd] = b.split('-').map(Number);
      const dIni = new Date(ay, am - 1, ad);
      const dFim = new Date(by, bm - 1, bd);
      const diff = Math.round((dFim - dIni) / 86400000);
      return diff < 0 ? 0 : diff + 1;   // mantém o padrão D1, D2...
    };

    // Soma os dias de um dispositivo: ciclos arquivados no histórico + ciclo ativo.
    // Preserva o indicador mesmo depois de a retirada zerar as datas ativas.
    const calcularDiasDispositivo = (enf, temFlag, campoInser, campoRetirada, campoHistorico) => {
      if (!enf) return 0;
      let total = 0;

      // Ciclos já encerrados e arquivados
      const hist = Array.isArray(enf[campoHistorico]) ? enf[campoHistorico] : [];
      hist.forEach(c => {
        const ini = c?.inicio ?? c?.insercao ?? c?.dataInsercao;
        const fim = c?.fim ?? c?.retirada ?? c?.dataRetirada;
        if (ini && fim) total += calcularDias(ini, fim);
      });

      // Ciclo ativo (ainda não confirmado como retirado)
      const ativoIni = enf[campoInser];
      const ativoFim = enf[campoRetirada];
      if (ativoIni) {
        // Se já tem data de retirada, soma o período; se está ativo, soma até hoje
        total += calcularDias(ativoIni, ativoFim || undefined);
      }

      return total;
    };

    // 2. Auditoria de Dispositivos
    let dispositivosAtivos = [];
    if (enf.svdData && !enf.svdRetiradaData) dispositivosAtivos.push("Sonda Vesical (SVD)");
    if (enf.cvcData && !enf.cvcRetiradaData) dispositivosAtivos.push("Acesso Central (CVC)");
    if (enf.shileyData && !enf.shileyRetiradaData) dispositivosAtivos.push("Cateter de Shiley");

    // 🔒 Trava ANTES de qualquer diálogo — o botão não pode ser reclicado
    // durante o window.confirm, que é bloqueante e não desabilita o React.
    if (isDischarging) return;
    setIsDischarging(true);

    if (dispositivosAtivos.length > 0) {
      const confirmar = window.confirm(
        `⚠️ DISPOSITIVOS SEM DATA DE RETIRADA:\n- ${dispositivosAtivos.join('\n- ')}\n\nDeseja registrar a retirada como HOJE para fechar os indicadores?`
      );
      if (!confirmar) {
        setIsDischarging(false);   // libera o botão se o usuário desistir
        return;
      }
      const _dHoje = new Date();
      const hojeStr = `${_dHoje.getFullYear()}-${String(_dHoje.getMonth() + 1).padStart(2, '0')}-${String(_dHoje.getDate()).padStart(2, '0')}`;
      if (enf.svd && !enf.svdRetiradaData) enf.svdRetiradaData = hojeStr;
      if (enf.cvcLocal && !enf.cvcRetiradaData) enf.cvcRetiradaData = hojeStr;
      if (enf.shileyLocal && !enf.shileyRetiradaData) enf.shileyRetiradaData = hojeStr;
    }

    setIsDischarging(true);

    try {
      const historicoRef = collection(db, "internacoes_historico");

      // ============================================================
      // 📅 DATAS — todas no fuso LOCAL, sem deslocamento de UTC.
      // toISOString() adianta o dia entre 20h e 23h59 em Manaus (UTC-4).
      // ============================================================
      const _agora = new Date();
      const pad2 = (n) => String(n).padStart(2, '0');
      const hojeISO = `${_agora.getFullYear()}-${pad2(_agora.getMonth() + 1)}-${pad2(_agora.getDate())}`; // AAAA-MM-DD local
      const agoraTimestamp = _agora.toISOString(); // ISO completo, só para auditoria

      // ============================================================
      // 🧠 MOTOR DE INDICADORES OTIMIZADO (COM BUSCA BLINDADA DE SAPS)
      // ============================================================

      // Tenta achar a mortalidade em qualquer lugar do prontuário antes de fechar o pacote
      const sapsEncontrado = pacienteAtual.saps3?.lockedProb ||
                             pacienteAtual.backupProntuario?.saps3?.lockedProb ||
                             pacienteAtual.saps3?.probabilidade ||
                             pacienteAtual.saps3?.probabilidadeMortalidade || 0;

      const scoreEncontrado = pacienteAtual.saps3?.lockedScore ||
                              pacienteAtual.backupProntuario?.saps3?.lockedScore ||
                              pacienteAtual.saps3?.score || 0;

      const indicadores_finais = {
        permanenciaTotal: calcularDias(pacienteAtual.dataInternacao, hojeISO),
        totalDiasVM: typeof getTempoVMNumber === 'function' ? getTempoVMNumber(pacienteAtual) : 0,
        // Soma os ciclos já arquivados no histórico + o ciclo ativo (se houver).
        // Depois de confirmar uma retirada, as datas ativas são zeradas, então
        // o total precisa vir do histórico para não perder o dado.
        totalDiasSVD: calcularDiasDispositivo(enf, 'svd', 'svdData', 'svdRetiradaData', 'historicoPeriodoSVD'),
        totalDiasCVC: calcularDiasDispositivo(enf, 'cvc', 'cvcData', 'cvcRetiradaData', 'historicoPeriodoCVC'),
        totalDiasShiley: calcularDiasDispositivo(enf, 'shiley', 'shileyData', 'shileyRetiradaData', 'historicoPeriodoShiley'),
        saps3Score: scoreEncontrado, // <-- Envia o valor real salvo
        mortalidadePrevista: sapsEncontrado, // <-- Envia a probabilidade real salva
        pacienteIdentificado: pacienteAtual.identificacaoCorreta || "auditado_positivo",
        foiObito: dischargeDestination === 'Óbito' ? 1 : 0,
        resultado: dischargeDestination === 'Óbito' ? 'Óbito' : 'Vivo'
      };

      // 3. Salvamento no Histórico
      // ID determinístico: a mesma internação (cpf + dataEntrada) gera o MESMO
      // documento. Um segundo clique sobrescreve em vez de duplicar.
      const idHistorico = `hist_${String(pacienteAtual.cpf || "semcpf").replace(/\D/g, "")}_${pacienteAtual.dataInternacao || "semdata"}`;
      await setDoc(doc(db, "internacoes_historico", idHistorico), {
        nomePaciente: pacienteAtual.nome,
        cpf: pacienteAtual.cpf || "000.000.000-00",
        dataEntrada: pacienteAtual.dataInternacao,
        dataSaida: hojeISO,              // data PURA (AAAA-MM-DD), fuso local
        dataSaidaTimestamp: agoraTimestamp, // hora real da alta em campo separado
        desfecho: dischargeDestination,
        leitoFinal: pacienteAtual.id,
        indicadores: indicadores_finais,
        backupProntuario: JSON.parse(JSON.stringify(pacienteAtual))
      });

      // ==========================================
      // 🗺️ ATUALIZA ORIGEM DA INTERNAÇÃO (DESFECHO)
      // ==========================================
      if (pacienteAtual.idInternacao) {
        await setDoc(doc(db, "origens_internacao", pacienteAtual.idInternacao), {
          status: "Alta/Óbito",
          desfecho: dischargeDestination,
          dataSaida: hojeISO
        }, { merge: true });
      }

      // ==========================================
      // 4. LIMPEZA DO LEITO ATIVO (BLINDADA)
      // ==========================================

      // Puxa o template vazio
      const empty = defaultPatient(activeTab);
      // 🔥 TRAVA DE SEGURANÇA 1: mantém a placa de identificação do leito
      empty.id = pacienteAtual.id;
      if (empty.leito === undefined) empty.leito = activeTab + 1;

      // 🪦 TOMBSTONE: carimbo de que ESTE leito foi esvaziado, por quem e quando.
      // É o que permite ao save() de outra aba perceber que o leito não é mais
      // daquele paciente e recusar a escrita.
      empty.altaEm = agoraTimestamp;
      empty.altaDesfecho = dischargeDestination;
      empty.ultimoPaciente = pacienteAtual.nome || '';

      setPatients(listaAnterior =>
        listaAnterior.map(p => (p.id === pacienteAtual.id ? empty : p))
      );
      // 🔑 Espelha no ref NA MESMA BATIDA: qualquer save()/handleBlurSave
      // disparado pelo painel ainda montado passa a ler o leito vazio.
      if (patientsRef && patientsRef.current) {
        patientsRef.current = patientsRef.current.map(p =>
          p.id === pacienteAtual.id ? empty : p
        );
      }

      const docId = String(pacienteAtual.id).startsWith('bed_')
        ? pacienteAtual.id
        : `bed_${pacienteAtual.id}`;
      await setDoc(doc(db, "leitos_uti", docId), empty);

      // =========================================================================
      // 💡 AUDITORIA: Registro Seguro da Saída / Desfecho
      // =========================================================================
      const auditoriaFn = typeof registrarLogAuditoria === "function"
        ? registrarLogAuditoria
        : (typeof registarLogAuditoria === "function" ? registarLogAuditoria : null);

      if (auditoriaFn) {
        auditoriaFn(
          "SAÍDA DE PACIENTE / DESFECHO",
          `Desfecho clínico registrado: ${dischargeDestination}`,
          `Leito ${activeTab + 1}`,
          pacienteAtual.nome
        );
      }

      // Finaliza a interface
      setShowDischargeModal(false);
      setDischargeDestination("");
      setNotificacaoAlta(`✅ Saída concluída! O leito de ${pacienteAtual.nome} agora está livre e limpo.`);

      // 🔽 Correção retroativa do censo diário
      // Comparação em datas PURAS (AAAA-MM-DD) — string ISO compara cronologicamente.
      const dischargeDateISO = paraDataLocalISO(dischargeDate);
      if (dischargeDateISO && dischargeDateISO < hojeISO && !ignorarEstatistica) {
        try {
          const batch = writeBatch(db);
          const dataInicio = new Date(`${dischargeDateISO}T12:00:00`);
          const dataFim = new Date(`${hojeISO}T12:00:00`);
          dataFim.setDate(dataFim.getDate() - 1); // até ontem

          const datasCorrigir = [];
          let dataCorrente = new Date(dataInicio);
          while (dataCorrente <= dataFim) {
            const _c = dataCorrente;
            datasCorrigir.push(`${_c.getFullYear()}-${pad2(_c.getMonth() + 1)}-${pad2(_c.getDate())}`);
            dataCorrente.setDate(dataCorrente.getDate() + 1);
          }

          if (datasCorrigir.length > 0) {
            console.log(`Corrigindo censo de ${datasCorrigir[0]} até ${datasCorrigir[datasCorrigir.length - 1]}...`);

            const censoSnap = await getDocs(query(
              collection(db, "censo_diario"),
              where("data", ">=", datasCorrigir[0]),
              where("data", "<=", datasCorrigir[datasCorrigir.length - 1])
            ));

            censoSnap.forEach(docSnap => {
              batch.update(docSnap.ref, {
                totalLeitosOcupados: increment(-1),
                pacientesEmVM: tinhaVM ? increment(-1) : increment(0),
                pacientesComCVC: tinhaCVC ? increment(-1) : increment(0),
                pacientesComSVD: tinhaSVD ? increment(-1) : increment(0),
                pacientesComShiley: tinhaShiley ? increment(-1) : increment(0),
              });
            });

            await batch.commit();
            console.log(`✅ Censo corrigido: ${datasCorrigir.length} dia(s) ajustado(s).`);
          }
        } catch (errCenso) {
          console.error("Erro ao corrigir censo retroativo:", errCenso);
          // Não trava o fluxo principal se a correção falhar
        }
      }

    } catch (error) {
      console.error("Erro ao processar alta:", error);
      setNotificacaoAlta("❌ Erro crítico ao salvar indicadores. Verifique a conexão.");
    } finally {
      setIsDischarging(false);
    }
  };

  const recuperarUltimoPaciente = async (bedIndex) => {
    const bedId = `bed_${bedIndex + 1}`;
    const confirmar = window.confirm("Deseja realmente desfazer a última alta/óbito deste leito? Os dados retornarão para a tela e os indicadores de saída serão apagados.");
    if (!confirmar) return;

    try {
      const historicoRef = collection(db, "internacoes_historico");

      // 🔎 Busca tolerante: o leitoFinal pode ter sido gravado como "bed_3"
      // ou apenas "3", dependendo do formato do id no momento da alta.
      const candidatos = [`bed_${bedIndex + 1}`, String(bedIndex + 1), Number(bedIndex + 1)];
      let docHistorico = null;

      for (const leitoChave of candidatos) {
        try {
          const q = query(
            historicoRef,
            where("leitoFinal", "==", leitoChave),
            orderBy("dataSaida", "desc"),
            limit(1)
          );
          const snap = await getDocs(q);
          if (!snap.empty) {
            if (!docHistorico || String(snap.docs[0].data().dataSaida || '') > String(docHistorico.data().dataSaida || '')) {
              docHistorico = snap.docs[0];
            }
          }
        } catch (eBusca) {
          // Um dos tipos pode não ter índice; tenta o próximo.
          console.warn("[RECUPERAR] Consulta falhou para", leitoChave, eBusca?.message);
        }
      }

      if (!docHistorico) {
        alert("Não foi encontrado nenhum registro recente de saída para este leito.");
        return;
      }

      const pacienteRecuperado = docHistorico.data().backupProntuario;
      if (!pacienteRecuperado) {
        alert("O registro de saída existe, mas não contém o prontuário de backup.");
        return;
      }

      // Limpa o tombstone: este leito volta a aceitar escritas normais.
      pacienteRecuperado.altaEm = null;
      pacienteRecuperado.altaDesfecho = null;
      pacienteRecuperado.ultimoPaciente = null;
      pacienteRecuperado.id = pacienteRecuperado.id || bedId;

      // 🔁 Gravação e exclusão no MESMO commit. Antes, o setDoc podia dar certo
      // e o deleteDoc falhar — o paciente ficava no leito E no histórico,
      // dobrando a contagem de mortalidade e giro de leito.
      const batch = writeBatch(db);
      batch.set(doc(db, "leitos_uti", bedId), pacienteRecuperado);
      batch.delete(doc(db, "internacoes_historico", docHistorico.id));
      if (pacienteRecuperado.idInternacao) {
        batch.set(
          doc(db, "origens_internacao", pacienteRecuperado.idInternacao),
          { status: "Ativo", desfecho: null, dataSaida: null },
          { merge: true }
        );
      }
      await batch.commit();

      // Atualização funcional + espelho no ref, para não perder alterações
      // que chegaram entre o getDocs e este ponto.
      setPatients(anterior => {
        const nova = [...anterior];
        nova[bedIndex] = pacienteRecuperado;
        if (patientsRef && patientsRef.current) patientsRef.current = nova;
        return nova;
      });

      const auditoriaFn = typeof registrarLogAuditoria === "function"
        ? registrarLogAuditoria
        : (typeof registarLogAuditoria === "function" ? registarLogAuditoria : null);
      if (auditoriaFn) {
        auditoriaFn(
          "RECUPERAÇÃO DE PACIENTE (ALTA ANULADA)",
          `O desfecho anterior foi apagado do histórico e o paciente regressou ao leito ativo.`,
          `Leito ${bedIndex + 1}`,
          pacienteRecuperado.nome
        );
      }
      alert(`✅ Paciente ${pacienteRecuperado.nome} recuperado com sucesso!`);
    } catch (error) {
      console.error("Erro crítico ao recuperar paciente:", error);
      alert("Falha ao recuperar. Verifique o console. Pode ser necessário criar um Índice no Firebase.");
    }
  };

  const handlePrintHistory = () => {
    alert("Função de impressão em desenvolvimento para o novo módulo.");
  };

    const handleNoraModalResponse = (isDoubleDose) => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));
    // Chave contínua: (data do plantão + hora da grade) → horário real
    const horaRealKey = getHoraRealKey(currentPatient.bh?.date, currentNoraHour);

    if (!p.sofa_data_technical) p.sofa_data_technical = {};
    if (!p.hd_monitoramento) p.hd_monitoramento = {};
    if (!p.hd_monitoramento[currentNoraHour]) p.hd_monitoramento[currentNoraHour] = {};

    p.sofa_data_technical.noraDoubleDoseToday = isDoubleDose;
    p.sofa_data_technical.noraModalShown_at = Date.now(); // timestamp — janela contínua, não data

    // Histórico contínuo de mudanças de dose (horário corrido — mesma régua da diurese 12h)
    if (!p.sofa_data_technical.noraDoseHistory) p.sofa_data_technical.noraDoseHistory = {};
    if (horaRealKey) p.sofa_data_technical.noraDoseHistory[horaRealKey] = isDoubleDose;

    p.hd_monitoramento[currentNoraHour].noraRate = currentNoraRate;

    up[activeTab] = p;
    setPatients(up);

    const mensagemAuditoria = isDoubleDose
      ? "Segurança/Drogas: Confirmou uso de Noradrenalina DOBRADA (8 amp/250mL)"
      : "Segurança/Drogas: Confirmou uso de Noradrenalina PADRÃO (4 amp/250mL)";

    save(p, mensagemAuditoria);

    setShowNoraModal(false);
    setCurrentNoraHour("");
    setCurrentNoraRate("");
  };

  // --- TROCA DE GLASGOW POR RASS ---
  const handleNeuroSwitch = (type, field, value) => {
    // 🔒 Trava de edição local (mesmo contrato de updateNested/clearAntibiotic)
    editCountRef.current += 1;
    localEditRef.current = true;
    scheduleLocalEditRelease();

    // ✅ Base síncrona a partir do REF, com cópia profunda — nunca do estado React
    const base = JSON.parse(JSON.stringify(patientsRef.current[activeTab] || {}));
    if (!base.neuro) base.neuro = {};

    if (type === "RASS") {
      if (value && value !== "Se sedado..." && value !== "") {
        // Guarda o Glasgow atual na gaveta antes de zerar.
        // calculateGlasgowTotal espera o PACIENTE completo (usa p.neuro).
        const currentGCS = calculateGlasgowTotal(base);
        if (currentGCS !== "-" && !isNaN(currentGCS) && currentGCS > 0) {
          base.neuro.glasgowPreSedacao = currentGCS;
        }
        base.neuro.glasgowAO = "";
        base.neuro.glasgowRV = "";
        base.neuro.glasgowRM = "";
      }
      base.neuro.rass = value;
    } else if (type === "GLASGOW") {
      if (!field) return;                // guarda de segurança
      base.neuro[field] = value;
      if (value && value !== "") {
        base.neuro.rass = "";            // Glasgow digitado → limpa RASS
      }
    }

    // 1) Ref síncrono
    patientsRef.current[activeTab] = base;

    // 2) Estado (parte do `base`, nunca do `prev`)
    setPatients(prev => {
      const novos = [...prev];
      novos[activeTab] = base;
      patientsRef.current[activeTab] = base;
      return novos;
    });

    // 3) Debounce de 250ms: RASS e Glasgow alterados em sequência rápida
    //    caem no MESMO save, com o payload final do ref (nunca intermediário).
    if (neuroSaveTimeoutRef.current) clearTimeout(neuroSaveTimeoutRef.current);
    neuroSaveTimeoutRef.current = setTimeout(() => {
      const refFinal = patientsRef.current[activeTab];
      if (refFinal) {
        save(refFinal, `Médico: Avaliou ${type}`);
      }
    }, 250);
  };

const [isScrolled, setIsScrolled] = useState(false);

// 1. LÊ O CRACHÁ: Aceita tanto 'role' quanto 'perfil' vindo do Firebase
const userRole = userProfile?.role || userProfile?.perfil;

// 2. ABRE A PORTA: Agora busca na matriz usando a variável correta que lê os dois
  const currentRolePerms = ROLE_PERMISSIONS[userRole] || { views: [], edits: [], canSeeLeito11: false };

  // --- LÓGICA DE INTERFACE (Botões Base) ---
  const baseNavButtons = [
    { id: "overview", label: "Painel Geral", icon: <Activity size={20} /> },
    { id: "medical", label: "Médico", icon: <Stethoscope size={20} /> },
    { id: "nursing", label: "Enfermeiro", icon: <NurseCap size={20} /> },
    { id: "physio", label: "Fisioterapeuta", icon: <Wind size={20} /> },
    { id: "nutri", label: "Nutrição", icon: <Apple size={20} /> },
    { id: "speech", label: "Fonoaudiologia", icon: <Mic size={20} /> },
    { id: "psychology", label: "Psicologia", icon: <Brain size={18} /> },
    { id: "tech", label: "Téc. em Enf.", icon: <Thermometer size={20} /> },
    { id: "hemodialysis", label: "Hemodiálise", icon: <Filter size={20} /> }
  ];

  // Filtra as abas: O botão só aparece na tela se o ID dele estiver na lista "views" do perfil do usuário
  const allNavButtons = baseNavButtons.filter(btn => currentRolePerms.views.includes(btn.id));

  // Define dinamicamente se o usuário logado tem permissão para EDITAR a aba que ele está clicando agora
  const isEditable = currentRolePerms.edits.includes(viewMode); 
  // (Certifique-se de usar essa variável isEditable nos seus inputs/botões de salvar em todas as abas!)

  // Centraliza um botão do carrossel calculando a rolagem exata (funciona no iOS)
  const centerNavItem = (btnId) => {
    const container = navScrollRef.current;
    const el = document.getElementById(`nav-${btnId}`);
    if (!container || !el) return;
    const cRect = container.getBoundingClientRect();
    const eRect = el.getBoundingClientRect();
    const alvo = container.scrollLeft + (eRect.left - cRect.left) - (cRect.width / 2) + (eRect.width / 2);
    // Garante que o alvo fique dentro do limite real de rolagem (importante pro último botão)
    const maxScroll = container.scrollWidth - container.clientWidth;
    const final = Math.min(Math.max(0, alvo), maxScroll);
    container.scrollTo({ left: final, behavior: 'smooth' });
  };

  const handleNavScroll = () => {
    if (!navScrollRef.current || window.innerWidth >= 768) return;
    const container = navScrollRef.current;
    const centerPosition = container.scrollLeft + container.clientWidth / 2;
    let closest = null;
    let minDistance = Infinity;
    Array.from(container.children).forEach((child) => {
      if (!child.id || !child.id.startsWith('nav-')) return;
      const childCenter = child.offsetLeft + child.clientWidth / 2;
      const distance = Math.abs(centerPosition - childCenter);
      if (distance < minDistance) { minDistance = distance; closest = child.id.replace('nav-', ''); }
    });
    if (closest && closest !== centerTab) setCenterTab(closest);
  };

  // --- VARIÁVEIS DE ESTADO E PERMISSÕES DE AÇÕES ---
  
  // Superusuário 
  const isDev = userRole === "Desenvolvedor";

  // Traduzindo a Matriz nova para as variáveis antigas
  const isDocRole = currentRolePerms.edits.includes("medical") || userRole === "Nefrologista" || isDev;
  const isNursingRole = currentRolePerms.edits.includes("nursing") || isDev;
  const isNutriRole = currentRolePerms.edits.includes("nutri") || isDev;

  // Permissões de Abas e Ações
  const isOverviewEditable = currentRolePerms.edits.includes("overview");
  const canCloseDay = isDev || userRole === "Enfermeiro" || isOverviewEditable;

  // Trava de segurança extra para o Balanço Hídrico
  const isBHReadOnly = viewingPreviousBH || !isEditable;

  // Permissão exclusiva para limpar o leito (Apenas Médico e Dev)
  const canClearBed = isDev || userRole === "Médico";

  return (
    <div className="min-h-screen bg-gray-100 font-sans pb-20 relative bg-hexagon-pattern bg-repeat print:block print:min-h-0 print:h-auto print:pb-0 print:bg-white print:overflow-visible">
      <style>{`
          @media print {
              /* 1. Reduzimos a margem da impressora para dar mais espaço (de 10mm para 5mm) */
              @page { size: portrait; margin: 5mm; }
              
              .print\\:hidden { display: none !important; }
              
              /* 2. Força o corpo do site a parar exatamente onde o conteúdo termina */
              html, body, #root { 
                  height: max-content !important; 
                  min-height: 0 !important; 
                  background: white !important; 
                  margin: 0 !important;
                  padding: 0 !important;
              }

              /* 3. A MÁGICA: Remove a sombra e as bordas arredondadas do "Cartão" branco */
              * {
                  box-shadow: none !important;
                  border-radius: 0 !important;
              }

              /* 4. Mata qualquer preenchimento (padding) do fundo cinza que empurra a página */
              main, .bg-gray-100 {
                  padding: 0 !important;
                  margin: 0 !important;
              }
          }
      `}</style>

      {/* CABEÇALHO SUPERIOR - DESIGN DA MAIN COM DADOS DA V2 */}
      <div
        id="original-header"
        className="relative z-30 pb-36 pt-8 px-4 md:px-8 shadow-xl print:hidden bg-[#008f8f] bg-[url('/logodagua.svg')] bg-cover bg-center bg-no-repeat"
      >
        <div className="max-w-7xl mx-auto flex flex-col md:flex-row justify-between items-center gap-4 relative z-10">
          
          {/* LADO ESQUERDO DO CABEÇALHO: Logo e Títulos RESTAURADOS */}
          <div className="flex items-center gap-2 md:gap-4">
            
            {/* --- BOTÃO DE VOLTAR AO HUB (Livre para todos os perfis) --- */}
            <button
              onClick={() => navigate('/hub')}
              className="bg-white/10 hover:bg-white/20 p-2.5 md:pr-4 md:pl-3 rounded-full text-white transition-all border border-white/30 cursor-pointer shadow-sm backdrop-blur-sm flex items-center gap-2 mr-1 md:mr-2"
              title="Voltar ao Painel de Módulos"
            >
              <ArrowLeft size={20} />
              <span className="hidden md:inline font-bold text-sm">Painel</span>
            </button>

            <LogoNatal
              src="/logobranca.png"
              alt="Sys4U Logo"
              size={64}
              girar={23}
              escala={0.6}
              offsetX={2}
              offsetY={-54}
              onError={(e) => {
                e.currentTarget.style.visibility = 'hidden';
                const fb = document.getElementById('logo-sys4u-fallback');
                if (fb) fb.style.display = 'flex';
              }}
            />
            <div
              id="logo-sys4u-fallback"
              className="hidden w-16 h-16 border-2 border-white/50 rounded-xl items-center justify-center text-white"
            >
              <Activity size={32} />
            </div>

            <div className="flex flex-col">
              <h1 className="text-xl md:text-2xl font-bold tracking-tight text-white shadow-sm">
                UTI Municipal de Ariquemes
              </h1>
              <hr className="border-white/40 my-1" />
              <p className="text-white text-xs md:text-sm font-medium opacity-95 shadow-sm">
                Sys4U - Desenvolvimento de Sistemas
              </p>
            </div>
          </div>

          {/* LADO DIREITO DO CABEÇALHO: Cápsula de Usuário e Botão de Ferramentas */}
          <div className="flex items-center gap-4 relative z-[9999]">
            {/* CÁPSULA DE USUÁRIO (Design Main + Dados V2) — agora à ESQUERDA */}
            <div className="flex items-center bg-white rounded-full p-1.5 pr-2 shadow-lg gap-3">
              <div className="w-10 h-10 rounded-full bg-teal-600 flex items-center justify-center text-white shadow-inner">
                <User size={20} />
              </div>
              <div className="flex flex-col text-right hidden md:flex min-w-[120px]">
                <span className="text-sm font-bold text-slate-800 leading-tight">
                  {userProfile?.nome || user?.email || "Usuário"}
                </span>
                <span className="text-[10px] text-slate-500 font-bold uppercase tracking-wider leading-tight">
                  {userProfile?.perfil || "Médico"} {userProfile?.conselho ? `- ${userProfile.conselho} ${userProfile.numeroConselho || ''}` : ''}
                </span>
              </div>
              {/* BOTÃO DE SAIR (Design Main - Redondo e Verde/Teal) */}
              <button
                onClick={handleLogout} 
                className="w-10 h-10 rounded-full bg-teal-600 hover:bg-teal-700 flex items-center justify-center text-white transition-colors shadow-sm ml-2"
                title="Sair do Sistema"
              >
                 <LogOut size={18} />
              </button>
            </div>

            {/* BOTÃO DE FERRAMENTAS — SÓ O GATILHO (o menu é renderizado FORA do cabeçalho) */}
            <div className="relative">
              <button
                onClick={(e) => {
                  e.stopPropagation();
                  setDropdownAberto(prev => !prev);
                }}
                onMouseEnter={() => setDropdownAberto(true)}
                className="bg-white/10 hover:bg-white/20 p-2.5 rounded-full text-white transition-all border border-white/30 cursor-pointer shadow-sm backdrop-blur-sm"
                title="Ferramentas"
              >
                <Wrench size={20} />
              </button>
            </div>
          </div>

        </div>
      </div>

            {/* DROPDOWN DE FERRAMENTAS — FORA do cabeçalho, z-[9999] REAL */}
            {dropdownAberto && (
              <div
                className="fixed z-[9999] top-16 right-4 md:right-8"
                onMouseEnter={() => setDropdownAberto(true)}
                onMouseLeave={() => {
                  setTimeout(() => setDropdownAberto(false), 150);
                }}
              >
                <div className="bg-white rounded-xl shadow-2xl border border-slate-200 p-2 animate-fadeIn min-w-[200px]">
                  {/* ÍCONE 1: UPLOAD DE EXAMES */}
                  <label
                    className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 cursor-pointer transition-colors text-slate-700"
                    title="Upload de Exames"
                    onClick={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      fileInputRef.current?.click();
                    }}
                  >
                    <FolderInput size={18} className="text-teal-600" />
                    <span className="text-xs font-bold whitespace-nowrap">Upload Exames</span>
                  </label>

                  {/* ÍCONE 2: GASOMETRIA */}
                  <button
                    onClick={() => {
                      setDropdownAberto(false);
                      setModalGasometria({
                        isOpen: true,
                        cartuchos: pacientesInternados.length,
                        cartuchosLactato: 0,
                        selecionados: pacientesInternados.map(p => p.id)
                      });
                    }}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 cursor-pointer transition-colors text-slate-700 w-full text-left"
                    title="Gasometria"
                  >
                    <Droplets size={18} className="text-cyan-600" />
                    <span className="text-xs font-bold whitespace-nowrap">Gasometria</span>
                  </button>

                  {/* ÍCONE 3: PAINEL DE METAS */}
                  <button
                    onClick={() => {
                      setDropdownAberto(false);
                      setModalPainelMetas({ isOpen: true });
                    }}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 cursor-pointer transition-colors text-slate-700 w-full text-left"
                    title="Painel de Metas"
                  >
                    <ListChecks size={18} className="text-amber-600" />
                    <span className="text-xs font-bold whitespace-nowrap">Painel de Metas</span>
                  </button>

                  {/* ÍCONE 4: DESIGNAR LEITOS */}
                  <button
                    onClick={() => {
                      setDropdownAberto(false);
                      setModalDesignarLeitos({ isOpen: true });
                    }}
                    className="flex items-center gap-2 px-3 py-2 rounded-lg hover:bg-slate-100 cursor-pointer transition-colors text-slate-700 w-full text-left"
                    title="Designar Leitos"
                  >
                    <BedDouble size={18} className="text-indigo-600" />
                    <span className="text-xs font-bold whitespace-nowrap">Designar Leitos</span>
                  </button>
                </div>
              </div>
            )}

      {/* ========================================== */}
      {/* CORPO PRINCIPAL (LEITOS + ABAS LATERAIS) */}
      {/* ========================================== */}
      <main className="max-w-7xl mx-auto -mt-20 px-2 md:px-4 print:mt-0 print:p-0">

            {/* BARRA DE LEITOS - TOPO (scrolla normalmente, some ao descer) */}
            <div className="relative z-40 md:-mt-2 flex gap-2 scrollbar-hide print:hidden overflow-x-auto p-1.5 mb-6 md:justify-center md:overflow-visible md:py-3">
              {patients.map((p, idx) => {
              if ((p.leito === 11 || p.leito === "11") && !currentRolePerms.canSeeLeito11) {
                return null;
              }
              const isActive = activeTab === idx;
              const dataInternacao = p.dataInternacaoISO || p.dataInternacao || "";
              const hasPsiPendente = (p.psychology?.solicitacoes || []).some(s => {
                if (s.status === 'Concluída') return false;
                if (!dataInternacao) return true;
                return new Date(s.data) >= new Date(dataInternacao);
              });
              const showPsiBadge = userRole === 'Psicólogo' && hasPsiPendente;

              // 🔴 BOLINHA DO NEFROLOGISTA: baixo clearance de creatinina OU baixa diurese nas últimas 12h
              const crclNefro = calculateCreatinineClearance(p);
              const crclBaixo = crclNefro !== "---" && crclNefro !== "Falta Sexo" && parseFloat(crclNefro) < 30;
              const diureseNefro = calculateDiurese12hMlKgH(p);
              const diureseBaixa = diureseNefro !== "---" && parseFloat(diureseNefro) < 0.5;
              const precisaNefro = crclBaixo || diureseBaixa;
              const showNefroBadge = userRole === 'Nefrologista' && precisaNefro;

              return (
                <button
                  key={p.id || idx}
                  onClick={() => setActiveTab(idx)}
                  className={`flex-shrink-0 w-14 h-16 rounded-xl font-bold transition-all border-2 flex flex-col items-center justify-center relative ${
                    isActive
                      ? "bg-gradient-to-bl from-teal-400 to-blue-600 border-white/60 ring-2 ring-white/50 text-white shadow-lg shadow-teal-500/40 scale-110 backdrop-blur-sm"
                      : "bg-white/10 hover:bg-white/20 border-white/40 backdrop-blur-sm text-white/80 hover:text-white shadow-sm"
                  }`}
                >
                  {showPsiBadge && (
                    <span className="absolute top-1 right-1 w-3 h-3 bg-red-500 rounded-full border-2 border-white animate-pulse z-10"></span>
                  )}
                  {showNefroBadge && (
                    <span className="absolute top-1 right-1 w-3 h-3 bg-red-500 rounded-full border-2 border-white animate-pulse z-10"></span>
                  )}
                  <span className="text-[9px] uppercase tracking-wider opacity-80 font-semibold mb-0.5">Leito</span>
                  <span className="text-xl leading-none">{p.leito}</span>
                </button>
              );
            })}
          </div>

        {/* CONTAINER DE DUAS COLUNAS NO PC */}
        <div className="flex flex-col md:flex-row gap-4 md:gap-6 relative mt-2">
          {/* FUNDO DE HEXÁGONOS */}
          <img 
            src="/hexagons.svg" 
            alt="Hexágonos" 
            className="absolute -top-6 right-0 md:-right-40 w-[280px] md:w-[350px] opacity-5 pointer-events-none z-0" 
            onError={(e) => e.target.style.display = 'none'}
          />
          {/* LADO ESQUERDO: BARRA DE NAVEGAÇÃO FLUTUANTE (Carrossel Inteligente) */}
          <div className="w-full md:w-12 flex-shrink-0 relative z-[60] print:hidden self-start md:sticky md:top-6 md:mt-20 order-1 md:order-1">
            <div className="relative mb-6 md:mb-0 print:hidden">

              {/* CONTAINER DO CARROSSEL */}
              <div
                ref={navScrollRef}
                onScroll={handleNavScroll}
                style={{ WebkitOverflowScrolling: 'touch' }} 
                className={`flex overflow-x-auto md:overflow-visible md:flex-col pb-4 md:pb-0 scrollbar-hide items-center transition-all duration-300
                  ${allNavButtons.length > 3 
                    ? "gap-2 md:gap-3" 
                    : "gap-4 justify-center w-full"
                  }
                `}
              >
                {(() => {
                  const carouselItems = [
                    ...allNavButtons.map(btn => ({ ...btn, type: 'nav' })),
                    { id: 'carrinho', label: 'Carrinho EMG', icon: <Ambulance size={22} />, type: 'carrinho' },
                    { id: 'geladeira', label: 'Geladeira', icon: <Refrigerator size={22} />, type: 'geladeira' },
                    { id: 'notificacao', label: 'Notificar Evento', icon: <AlertTriangle size={22} />, type: 'notificacao' },
                  ];

                  const poucasAbas = allNavButtons.length <= 3;
                  const isMobile = window.innerWidth < 768;

                      // ===== TÉCNICOS NO CELULAR: BOTÕES RETANGULARES COM NOME =====
                      if (poucasAbas && isMobile) {
                        return (
                                <div className="flex items-center gap-2 w-full py-1 px-2 overflow-x-auto">
                            {carouselItems.map((btn) => {
                              const isActive = btn.type === 'nav' && viewMode === btn.id;

                              let btnClass = '';
                              let iconClass = '';
                              let labelClass = '';
                              if (btn.type === 'nav') {
                                btnClass = isActive
                                  ? "bg-gradient-to-r from-teal-400 to-blue-600 border-transparent text-white shadow-teal-500/40"
                                  : "bg-slate-100 border-slate-300 text-slate-500 shadow-sm";
                                iconClass = isActive ? 'text-white' : 'text-slate-500';
                                labelClass = isActive ? 'text-white' : 'text-slate-600';
                              } else if (btn.type === 'carrinho') {
                                btnClass = "bg-amber-50 border-amber-200 text-amber-600 hover:bg-amber-100";
                                iconClass = 'text-amber-600';
                                labelClass = 'text-amber-700';
                              } else if (btn.type === 'geladeira') {
                                btnClass = "bg-sky-50 border-sky-200 text-sky-600 hover:bg-sky-100";
                                iconClass = 'text-sky-600';
                                labelClass = 'text-sky-700';
                              } else {
                                btnClass = "bg-red-50 border-red-200 text-red-600 hover:bg-red-100";
                                iconClass = 'text-red-600';
                                labelClass = 'text-red-700';
                              }

                              const handleClick = () => {
                                if (btn.type === 'carrinho') { setModalCarrinhoAberto(true); return; }
                                if (btn.type === 'geladeira') { setModalGeladeiraAberto(true); return; }
                                if (btn.type === 'notificacao') { setIsEventModalOpen(true); return; }
                                // TÉCNICO: clique ativa a aba imediatamente
                                setViewMode(btn.id);
                              };

                              return (
                                <button
                                  key={btn.id}
                                  onClick={handleClick}
                                  title={btn.label}
                                  className={`flex-shrink-0 flex items-center gap-1.5 px-3 h-11 rounded-xl border transition-all duration-200 shadow-sm ${btnClass}`}
                                >
                                  <span className={`flex-shrink-0 ${iconClass}`}>{btn.icon}</span>
                                  <span className={`text-xs font-bold whitespace-nowrap ${labelClass}`}>{btn.label}</span>
                                </button>
                              );
                            })}
                          </div>
                        );
                      }

                  // ===== CARROSSEL (MÉDICOS / DESKTOP) — inalterado =====
                  return (
                    <>
                    <div className="w-[calc(50%-1.75rem)] flex-shrink-0" aria-hidden="true" />
                    {carouselItems.map((btn, index) => {
                      const isActive = btn.type === 'nav' && viewMode === btn.id;
                      const isExpandedMobile = window.innerWidth < 768 && (poucasAbas ? isActive : centerTab === btn.id);

                      const centerIndex = carouselItems.findIndex(b => b.id === (centerTab || carouselItems[0]?.id));
                      const distanceToCenter = Math.abs(index - (centerIndex !== -1 ? centerIndex : 0));
                      const zIndexCascata = window.innerWidth < 768 ? (40 - distanceToCenter) : 10;

                      let btnClass = '';
                      let iconClass = '';
                      if (btn.type === 'nav') {
                        btnClass = isActive
                          ? "bg-gradient-to-r from-teal-400 to-blue-600 border-transparent text-white scale-[1.05] md:scale-100 shadow-teal-500/40"
                          : "bg-slate-100 border-slate-300 text-slate-500 shadow-sm";
                        iconClass = isActive ? 'text-white' : 'text-slate-500';
                      } else if (btn.type === 'carrinho') {
                        btnClass = "bg-amber-50 border-amber-200 text-amber-600 hover:bg-amber-100";
                        iconClass = 'text-amber-600';
                      } else if (btn.type === 'geladeira') {
                        btnClass = "bg-sky-50 border-sky-200 text-sky-600 hover:bg-sky-100";
                        iconClass = 'text-sky-600';
                      } else {
                        btnClass = "bg-red-50 border-red-200 text-red-600 hover:bg-red-100";
                        iconClass = 'text-red-600';
                      }

                      const labelClass = btn.type === 'carrinho' ? 'text-amber-700' : btn.type === 'geladeira' ? 'text-sky-700' : btn.type === 'notificacao' ? 'text-red-700' : '';

                      const handleClick = () => {
                        const isMobile = window.innerWidth < 768;
                        if (btn.type === 'carrinho') {
                          setModalCarrinhoAberto(true);
                          return;
                        }
                        if (btn.type === 'geladeira') {
                          setModalGeladeiraAberto(true);
                          return;
                        }
                        if (btn.type === 'notificacao') {
                          setIsEventModalOpen(true);
                          return;
                        }
                        if (isMobile && !poucasAbas) {
                          if (centerTab !== btn.id) {
                            centerNavItem(btn.id);
                          } else {
                            setViewMode(btn.id);
                          }
                        } else {
                          setViewMode(btn.id);
                          if (isMobile) {
                            centerNavItem(btn.id);
                          }
                        }
                      };

                      return (
                        <div
                          key={btn.id}
                          id={`nav-${btn.id}`}
                          style={{ zIndex: zIndexCascata }}
                          className={`relative flex-shrink-0 md:snap-align-none transition-all duration-300 ease-out
                            ${!poucasAbas ? 'snap-center' : ''}
                            ${window.innerWidth < 768 && !poucasAbas ? '-ml-5 first:ml-0' : ''}
                            md:hover:z-[100]
                            ${btn.type !== 'nav' ? 'md:mt-4' : ''}
                          `}
                        >
                          <button
                            onClick={handleClick}
                            className={`flex items-center h-14 md:h-12 min-w-[3.5rem] p-0 rounded-2xl border transition-all duration-300 ease-out outline-none group overflow-hidden shadow-lg ${btnClass}
                              ${isExpandedMobile ? "w-[170px]" : "w-14"}
                              md:w-12 ${btn.type === 'carrinho' || btn.type === 'geladeira' ? 'md:hover:w-[190px]' : btn.type === 'notificacao' ? 'md:hover:w-[190px]' : 'md:hover:w-[180px]'}
                            `}
                            title={btn.label}
                          >
                            <div className={`flex-shrink-0 flex items-center justify-center w-14 h-14 md:w-12 md:h-12 transition-transform duration-300 ${iconClass}`}>
                              <div className={isExpandedMobile || isActive ? "scale-100" : "scale-75 md:scale-90"}>
                                {btn.icon}
                              </div>
                            </div>
                            <div
                              className={`whitespace-nowrap transition-all duration-300 pr-4 flex items-center
                                ${isExpandedMobile ? "opacity-100 translate-x-0" : "opacity-0 -translate-x-4 md:translate-x-0 md:group-hover:opacity-100"}
                              `}
                            >
                              <span className={`text-xs md:text-sm font-bold tracking-wide ${labelClass}`}>
                                {btn.label}
                              </span>
                            </div>
                          </button>
                        </div>
                      );
                    })}
                    <div className="w-[calc(50%-1.75rem)] flex-shrink-0" aria-hidden="true" />
                    </>
                  );
                })()}

              </div>
            </div>
          </div>

          {/* ========================================== */}
          {/* LADO DIREITO: ÁREA DAS ABAS (Conteúdo) */}
          {/* ========================================== */}
          <div className="flex-1 w-full min-w-0 order-2 md:order-2">

            {/* BARRA DE LEITOS - LATERAL DIREITA (fixed, só no scroll, só desktop) */}
            {isScrolled && (
              <div className="hidden md:flex fixed top-1/2 right-3 -translate-y-1/2 z-[55] flex-col gap-1.5 py-2 px-1.5 print:hidden">
                {patients.map((p, idx) => {
                if ((p.leito === 11 || p.leito === "11") && !currentRolePerms.canSeeLeito11) {
                  return null;
                }
                const isActive = activeTab === idx;
                const dataInternacao = p.dataInternacaoISO || p.dataInternacao || "";
                const hasPsiPendente = (p.psychology?.solicitacoes || []).some(s => {
                  if (s.status === 'Concluída') return false;
                  if (!dataInternacao) return true;
                  return new Date(s.data) >= new Date(dataInternacao);
                });
                const showPsiBadge = userRole === 'Psicólogo' && hasPsiPendente;
                return (
                  <button
                    key={`side-${p.id || idx}`}
                    onClick={() => setActiveTab(idx)}
                    className={`flex-shrink-0 w-11 h-11 rounded-xl font-bold transition-all border flex flex-col items-center justify-center relative text-sm ${
                      isActive
                        ? "bg-gradient-to-bl from-teal-400 to-blue-600 border-transparent text-white shadow-md"
                        : "bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100 shadow-sm"
                    }`}
                  >
                    {showPsiBadge && (
                      <span className="absolute top-0.5 right-0.5 w-2 h-2 bg-red-500 rounded-full border border-white animate-pulse z-10"></span>
                    )}
                    {p.leito}
                  </button>
                );
              })}
            </div>
          )}

          {/* HEADER DO PACIENTE */}
          <div className="bg-white px-4 py-3 shadow-md border rounded-t-3xl flex justify-between items-center print:hidden md:sticky md:top-0 md:z-30">
            <div className="flex items-center gap-3 flex-wrap">
              {/* MOBILE: texto puro | DESKTOP: botão clicável */}
              {currentPatient.nome ? (
                <>
                  <span className="text-lg font-extrabold text-teal-600 uppercase md:hidden">
                    {currentPatient.nome}
                  </span>
                  <button
                    onClick={() => currentPatient.nome && setShowPatientDataModal(true)}
                    className="hidden md:flex text-lg font-extrabold text-teal-600 uppercase transition-all items-center gap-2 hover:text-teal-800 cursor-pointer hover:scale-[1.01]"
                    title="Ver dados cadastrais"
                  >
                    {currentPatient.nome}
                    <FileText size={16} className="text-teal-400 opacity-50" />
                  </button>
                </>
              ) : (
                <span className="text-lg font-extrabold text-teal-600 uppercase">LEITO DISPONÍVEL</span>
              )}

              {/* Botões de transferir e liberar leito — somente desktop */}
              {currentPatient.nome && (
                ["Enfermeiro", "Gerente de Enfermagem", "Desenvolvedor"].includes(userProfile?.perfil) ||
                ["Enfermeiro", "Gerente de Enfermagem", "Desenvolvedor"].includes(userProfile?.role)
              ) && (
                <div className="hidden md:flex items-center gap-1">
                  <button onClick={() => setModalTrocaLeito({ isOpen: true, novoLeito: '' })} className="text-slate-300 hover:text-amber-500 transition-colors" title="Transferir para outro leito">
                    <ArrowRightLeft size={18} />
                  </button>
                  <button onClick={handleClearData} className="text-slate-300 hover:text-red-500 transition-colors" title="Liberar Leito">
                    <Trash2 size={18} />
                  </button>
                </div>
              )}

              {currentPatient.dataNascimento && (
                <span className="bg-teal-600 text-white px-3 py-1 rounded-full text-xs font-bold tracking-wide shadow-sm">
                  {calculateAge(currentPatient.dataNascimento)} anos
                </span>
              )}
              {currentPatient.medical?.isolamentoContato && (
                <div className="flex items-center gap-1.5 px-3 py-1 bg-red-100 border border-red-300 text-red-700 rounded-full text-xs font-black uppercase shadow-sm animate-pulse">
                  <ShieldAlert size={14} />
                  Precaução de Contato ({currentPatient.medical?.motivoIsolamento})
                </div>
              )}
            </div>

            <div className="flex items-center gap-2">
              {/* Botão de alerta — somente desktop */}
              {currentPatient.leito && (
                <button
                  onClick={() => setIsModalAlertasOpen(true)}
                  className={`hidden md:flex relative p-1.5 rounded-lg transition-all ${
                    alertasLeito.length > 0
                      ? "text-red-500 bg-red-50 hover:bg-red-100"
                      : "text-slate-300 hover:text-slate-500 hover:bg-slate-100"
                  }`}
                  title={alertasLeito.length > 0 ? `${alertasLeito.length} alerta(s) ativo(s)` : "Nenhum alerta"}
                >
                  <AlertTriangle size={20} />
                  {alertasLeito.length > 0 && (
                    <span className="absolute -top-1 -right-1 bg-red-500 text-white text-[10px] font-bold rounded-full w-4 h-4 flex items-center justify-center">
                      {alertasLeito.length}
                    </span>
                  )}
                </button>
              )}
              <span className="bg-slate-100 px-3 py-1.5 rounded-xl font-bold whitespace-nowrap">
                Leito {currentPatient.leito}
              </span>
            </div>
          </div>

            <div className="relative z-20 bg-white p-6 md:p-8 rounded-b-3xl shadow-xl border border-t-0 min-h-[500px]">
              {!currentPatient.nome ? (
                <div className="flex flex-col items-center justify-center h-full text-slate-500 py-20">
                  <UserPlus size={64} className="mb-4 text-slate-300" />
                  <h3 className="text-xl font-bold text-slate-700">Leito Vazio</h3>
                  <p className="text-slate-400 mb-6 text-sm">Nenhum paciente ocupando este leito no momento.</p>

                  {(() => {
                    const role = userProfile?.perfil || userProfile?.role;
                    const canPullPatient = role === "Médico" || role === "Enfermeiro" || role === "Desenvolvedor";

                    return canPullPatient ? (
                      // 💡 CONTÊINER: Abraça os dois botões para não quebrar o React
                      <div className="flex flex-col items-center gap-3 mt-4 w-full max-w-sm mx-auto">
                        <button
                          onClick={() => handleOpenQueue(activeTab + 1)}
                          disabled={(() => {
                            // Encontra o leito do paciente atual pelo número do leito
                            const leitoAtual = patients[activeTab]?.leito;
                            const configLeito = leitosConfig.find(l => {
                              const numLeito = parseInt(String(l.id || '').replace(/\D/g, ''));
                              return numLeito === Number(leitoAtual);
                            });
                            return configLeito?.bloqueado === true;
                          })()}
                          className={`w-full px-8 py-3 rounded-xl font-bold shadow-md transition-colors ${
                            (() => {
                              const leitoAtual = patients[activeTab]?.leito;
                              const configLeito = leitosConfig.find(l => {
                                const numLeito = parseInt(String(l.id || '').replace(/\D/g, ''));
                                return numLeito === Number(leitoAtual);
                              });
                              return configLeito?.bloqueado === true
                                ? 'bg-slate-300 text-slate-500 cursor-not-allowed'
                                : 'bg-teal-600 hover:bg-teal-700 text-white';
                            })()
                          }`}
                          title={(() => {
                            const leitoAtual = patients[activeTab]?.leito;
                            const configLeito = leitosConfig.find(l => {
                              const numLeito = parseInt(String(l.id || '').replace(/\D/g, ''));
                              return numLeito === Number(leitoAtual);
                            });
                            return configLeito?.bloqueado === true
                              ? 'Leito bloqueado — não é possível puxar paciente'
                              : 'Puxar paciente da fila para este leito';
                          })()}
                        >
                          Puxar Paciente da Fila
                        </button>

                        {/* 💡 NOVO BOTÃO: Recuperar Último Paciente */}
                        <button 
                          onClick={() => recuperarUltimoPaciente(activeTab)} 
                          className="w-full p-3 bg-amber-50 text-amber-800 font-bold rounded-xl border border-amber-300 hover:bg-amber-100 transition-colors flex items-center justify-center gap-2 shadow-sm"
                        >
                          <RotateCcw size={18} /> Recuperar Último Paciente
                        </button>
                      </div>
                    ) : (
                      <p className="mt-4 text-sm text-slate-400 font-medium px-4 py-2 bg-slate-50 rounded-lg border border-slate-100">
                        🔒 Apenas Médicos e Enfermeiros podem alocar pacientes.
                      </p>
                    );
                  })()}
                  
                </div>
              ) : (
                <>
                  {/* ABA: VISITA MULTI / OVERVIEW */}
                  {viewMode === "overview" && (
                    currentPatient.statusInternacao === "Aguardando Admissão Médica" ? (
                      <div className="flex flex-col items-center justify-center p-12 bg-white rounded-3xl border-2 border-dashed border-slate-200 mt-4">
                        <div className="w-20 h-20 bg-blue-100 text-blue-600 rounded-full flex items-center justify-center mb-4 text-3xl">
                          👥
                        </div>
                        <h3 className="text-xl font-bold text-slate-800">Aguardando Admissão</h3>
                        <p className="text-slate-500 mb-6 text-center max-w-sm">
                          O paciente <b>{currentPatient.nome}</b> já foi vinculado ao leito, mas a Visita Multi será liberada assim que o médico finalizar a Admissão.
                        </p>
                      </div>
                    ) : (
                      <OverviewTab
                        currentPatient={currentPatient}
                        viewMode={viewMode}
                        abaTopo={abaTopo}
                        setAbaTopo={setAbaTopo}
                        save={save}
                        handleBlurSave={handleBlurSave}
                        updateP={updateP}

                        // --- Ferramentas e Cálculos que faltavam ---
                        handleUnlockSAPS3={handleUnlockSAPS3}
                        getMissingSAPS3={getMissingSAPS3}
                        handleLockSAPS3={handleLockSAPS3}
                        getDaysD1={getDaysD1}
                        getTempoVMText={getTempoVMText}
                        historyOpen={historyOpen}
                        setHistoryOpen={setHistoryOpen}
                        calculateEvacDays={calculateEvacDays}
                        calculateGlasgowTotal={calculateGlasgowTotal}
                        renderValue={renderValue}
                        calculateDiurese12hMlKgH={calculateDiurese12hMlKgH}
                        calculateCreatinineClearance={calculateCreatinineClearance}
                        setShowATBHistoryModal={setShowATBHistoryModal}
                        getDaysD0={getDaysD0}
                        setShowHistoryModal={setShowHistoryModal}
                        formatDateDDMM={formatDateDDMM}
                        updateLab={updateLab}
                        updateNested={updateNested}
                        userProfile={userProfile}
                        isOverviewEditable={isOverviewEditable}
                        atualizarMetasPaciente={atualizarMetasPaciente}
                      />
                    )
                  )}

                  {viewMode === "medical" && (
                    currentPatient.statusInternacao === "Aguardando Admissão Médica" ? (
                      <div className="flex flex-col items-center justify-center p-12 bg-white rounded-3xl border-2 border-dashed border-slate-200 mt-4">
                        <div className="w-20 h-20 bg-emerald-100 text-emerald-600 rounded-full flex items-center justify-center mb-4">
                          <span className="text-4xl">🩺</span>
                        </div>
                        <h3 className="text-xl font-bold text-slate-800">Paciente Aguardando Admissão</h3>
                        <p className="text-slate-500 mb-6 text-center max-w-sm">
                          O paciente foi vinculado a este leito. É obrigatório realizar a admissão formal antes de acessar a tela de evolução diária.
                        </p>
                        
                        {(() => {
                          const role = userProfile?.perfil || userProfile?.role;
                          const canStartAdmission = role === "Médico" || role === "Desenvolvedor";

                          return (
                            <>
                              <button
                                onClick={handleAdmitPatient}
                                disabled={!canStartAdmission}
                                className={`px-8 py-3 rounded-xl font-bold shadow-lg transition-transform ${
                                  canStartAdmission 
                                    ? "bg-emerald-600 hover:bg-emerald-700 text-white active:scale-95" 
                                    : "bg-slate-300 text-slate-500 cursor-not-allowed"
                                }`}
                              >
                                Iniciar Admissão Médica
                              </button>
                              
                              {!canStartAdmission && (
                                <p className="text-xs text-red-500 mt-3 font-medium">
                                  🔒 Somente o perfil "Médico" pode iniciar esta admissão.
                                </p>
                              )}
                            </>
                          );
                        })()}
                      </div>
                    ) : (

                      <MedicalDashboard
                        currentPatient={currentPatient}
                        userProfile={userProfile}
                        isEditable={isEditable}
                        updateNested={updateNested}
                        updateP={updateP}
                        savePaciente={save}
                        handleBlurSave={handleBlurSave}
                        handleEditAdmission={handleEditAdmission}
                        setShowATBHistoryModal={setShowATBHistoryModal}
                        updateAntibiotic={updateAntibiotic}
                        replaceAntibiotics={replaceAntibiotics}
                        addAntibiotic={addAntibiotic}
                        removeAntibiotic={removeAntibiotic}
                        clearAntibiotic={clearAntibiotic}
                        abrirChecklistEvolucao={abrirEvolucaoInteligente}
                        isGeneratingAI={isGeneratingAI}
                        erroEvolucaoIA={erroEvolucaoIA}
                        copyToClipboardFallback={copyToClipboardFallback}
                        handleNeuroSwitch={handleNeuroSwitch}
                        salvarHistoriaClinica={salvarHistoriaClinica}
                      />
                    )
                  )}
                  {viewMode === "nursing" && (
                    <NursingDashboard
                      currentPatient={currentPatient}
                      calculateAge={calculateAge}
                      userProfile={userProfile}
                      isEditable={isEditable}
                      updateNested={updateNested}
                      handleBlurSave={handleBlurSave}
                      addLesao={addLesao}
                      removeLesao={removeLesao}
                      updateLesaoData={updateLesaoData}
                      registrarEventoAdverso={registrarEventoAdverso}
                      handleNursingAdmission={() => setShowNursingModal(true)}
                      generateNursingAI_Evolution={generateNursingAI_Evolution}
                      isNursingRole={isNursingRole}
                      isDev={isDev}
                      isGeneratingNursingAI={isGeneratingNursingAI}
                      handleViewNursingAdmission={handleViewNursingAdmission}
                      temCarrinhoEMGHoje={temCarrinhoEMGHoje}
                    />
                  )}
                  {activeTab !== null && viewMode === "physio" && (
                    <PhysioDashboard
                      currentPatient={currentPatient}
                      userProfile={userProfile}
                      isEditable={isEditable}
                      uniqueGasoCols={uniqueGasoCols}
                      patients={patients}
                      activeTab={activeTab}
                      setPatients={setPatients}
                      save={save}
                      handlePhysioAdmission={handlePhysioAdmission}
                      handleViewPhysioAdmission={handleViewPhysioAdmission}
                      localEditRef={localEditRef}
                      clearDate={clearDate}
                      updateP={updateP}
                      updateNested={updateNested}
                      handleBlurSave={handleBlurSave}
                      setShowVmFlowsheet={setShowVmFlowsheet}
                      handleSuporteChange={handleSuporteChange}
                      toggleArrayItem={toggleArrayItem}
                      calculateExchangeDate={calculateExchangeDate}
                      isDeviceExpired={isDeviceExpired}
                      handlePrintGasometria={handlePrintGasometria}
                      handleGeneratePhysioEvo={handleGeneratePhysioEvo}
                      getTempoVMText={getTempoVMText}
                      isOverviewEditable={isOverviewEditable}
                    />
                  )}

                  {viewMode === "nutri" && (
                    <NutriDashboard
                      currentPatient={currentPatient}
                      patients={patients}
                      activeTab={activeTab}
                      setPatients={setPatients}
                      isEditable={isNutriRole}
                      updateNested={updateNested}
                      toggleArrayItem={toggleArrayItem}
                      handleBlurSave={handleBlurSave}
                      handleNutriAdmission={handleNutriAdmission}
                      handleViewNutriAdmission={handleViewNutriAdmission}
                    />
                  )}

                  {viewMode === "speech" && 
                    <SpeechDashboard 
                      currentPatient={currentPatient} 
                      isEditable={isEditable} 
                      updateNested={updateNested} 
                      handleBlurSave={handleBlurSave} 
                      toggleArrayItem={toggleArrayItem} 
                    />
                  }

                  {viewMode === "psychology" && (
                    <PsychologyDashboard
                      currentPatient={currentPatient}
                      isEditable={isEditable}
                      updateNested={updateNested}
                      handleBlurSave={handleBlurSave}
                      userProfile={userProfile}
                    />
                  )}

                  {viewMode === "tech" && (() => {
                    // 1. Lógica de triagem: Qual Balanço Hídrico exibir?
                    let currentDisplayedBH = currentPatient.bh; // Por padrão exibe o do plantão atual
                    
                    if (selectedBHDate !== currentPatient.bh?.date && Array.isArray(currentPatient.historico_bh)) {
                        // Se a data selecionada for do passado, resgata o documento do arquivo morto (histórico)
                        const historicalRecord = currentPatient.historico_bh.find(h => h.date === selectedBHDate);
                        if (historicalRecord) {
                          currentDisplayedBH = historicalRecord;
                        }
                    }

                    // 2. Trava de Segurança das 08:00
                    const isBHReadOnly = checkIsBHBlocked(selectedBHDate);

                    return (
                      <TechDashboard 
                        currentPatient={currentPatient} 
                        patients={patients}
                        activeTab={activeTab}
                        setPatients={setPatients}
                        save={save}
                        isEditable={isEditable}
                        userRole={userProfile?.perfil || userProfile?.cargoLocal || userProfile?.role}
                        
                        // NOVAS PROPS DA GESTÃO DE TEMPO
                        selectedDate={selectedBHDate}
                        setSelectedDate={setSelectedBHDate}
                        displayedBH={currentDisplayedBH} 
                        isBHReadOnly={checkIsBHBlocked(selectedBHDate, unlockedBHDates) || !isEditable} 
                        bhTotals={calculateTotals(currentDisplayedBH, currentPatient.nutri?.peso)} 
                        unlockedDates={unlockedBHDates}
                        handleUnlockHistoricalBH={handleUnlockHistoricalBH}
                        handleLockHistoricalBH={handleLockHistoricalBH}
                        
                        // Demais props mantidas
                        handlePrintBH={handlePrintBH}
                        updateBH={updateBH} 
                        updateNested={updateNested}
                        setCurrentNoraHour={setCurrentNoraHour} 
                        setCurrentNoraRate={setCurrentNoraRate} 
                        setShowNoraModal={setShowNoraModal} 
                        handleBlurSave={handleBlurSave}
                        saveBHCell={saveBHCell}
                        auditarEscrita={auditarEscrita}
                      />
                    );
                  })()}
                  {viewMode === "hemodialysis" && (
                    <HemoDashboard 
                      currentPatient={currentPatient} 
                      isEditable={isEditable} 
                      updateNested={updateNested} 
                      handleBlurSave={handleBlurSave}
                      patients={patients}
                      activeTab={activeTab}
                      setPatients={setPatients}
                      save={save}
                      userProfile={userProfile}
                    />
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </main>

      {/* TOAST DE NOTIFICAÇÃO */}
      {notificacaoAlta && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-[99999] p-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-sm shadow-2xl text-center animate-fadeIn">
            <div className="text-4xl mb-4">✅</div>
            <p className="text-slate-700 font-bold text-lg">{notificacaoAlta}</p>
            <button 
              onClick={() => setNotificacaoAlta(null)}
              className="mt-6 w-full bg-emerald-600 hover:bg-emerald-700 text-white font-bold py-3 rounded-xl transition-colors"
            >
              OK
            </button>
          </div>
        </div>
      )}

      {/* MODAL: HISTÓRICO DE EXAMES LABORATORIAIS */}
      <HistoryModal
        showHistoryModal={showHistoryModal}
        setShowHistoryModal={setShowHistoryModal}
        currentPatient={currentPatient}
        handlePrintHistory={handlePrintHistory}
        formatDateDDMM={formatDateDDMM}
        getLast10Days={getLast10Days}
        EXAM_ROWS={EXAM_ROWS}
        formatExamName={formatExamName}
        isDocRole={isDocRole}
        patients={patients}
        activeTab={activeTab}
        setPatients={setPatients}
        syncLabsFromHistory={syncLabsFromHistory}
        save={save}
        handleBlurSave={handleBlurSave}
        handleAddCustomExam={handleAddCustomExam}
      />

      {/* MODAL: HISTÓRICO DE ANTIBIÓTICOS */}
      <ATBHistoryModal
        showATBHistoryModal={showATBHistoryModal}
        setShowATBHistoryModal={setShowATBHistoryModal}
        currentPatient={currentPatient}
        formatDateDDMM={formatDateDDMM}
        isDocRole={isDocRole}
        deleteATBHistoryItem={deleteATBHistoryItem}
      />

      {/* MODAL: ADMISSÃO DE ENFERMAGEM */}
      <NursingAdmissionModal
        showNursingModal={showNursingModal}
        setShowNursingModal={setShowNursingModal}
        activeTab={activeTab}
        nursingData={nursingData}
        setNursingData={setNursingData}
        handleBlurSave={handleBlurSave}
        handleFinalizeNursingAdmission={handleFinalizeNursingAdmission}
        isReadOnly={!!patients[activeTab]?.admissaoEnfermagem}
      />

      {/* MODAL: ADMISSÃO DE FISIOTERAPIA */}
      {showPhysioModal && (
        <PhysioAdmissionModal
          showPhysioModal={showPhysioModal}
          setShowPhysioModal={setShowPhysioModal}
          activeTab={activeTab}
          physioData={physioData}
          setPhysioData={setPhysioData}
          handleBlurSave={handleBlurSave}
          handleFinalizePhysioAdmission={handleFinalizePhysioAdmission}
          isReadOnly={!!patients[activeTab]?.admissaoFisioterapia}
        />
      )}

      {/* MODAL: TEXTO GERADO PÓS-ADMISSÃO FISIO */}
      <GeneratedPhysioTextModal
        generatedPhysioText={generatedPhysioText}
        setGeneratedPhysioText={setGeneratedPhysioText}
        copyToClipboardFallback={copyToClipboardFallback}
      />

      {/* MODAL: ADMISSÃO (FORMULÁRIO MÉDICO) */}
      <MedicalAdmissionModal
        showAdmissionModal={showAdmissionModal}
        setShowAdmissionModal={setShowAdmissionModal}
        activeTab={activeTab}
        admissionData={admissionData}
        setAdmissionData={setAdmissionData}
        handleBlurSave={handleBlurSave}
        toggleSAPSComorbidade={toggleSAPSComorbidade}
        handleFinalizeAdmission={handleFinalizeAdmission}
        cpfPaciente={patients[activeTab]?.cpf || currentPatient?.cpf || ""}
        isReadOnly={!!patients[activeTab]?.admissaoMedica}
      />

      {/* MODAL: TEXTO GERADO PÓS-ADMISSÃO E ENFERMAGEM */}
      <GeneratedAdmissionTextModal
        generatedAdmissionText={generatedAdmissionText}
        setGeneratedAdmissionText={setGeneratedAdmissionText}
        copyToClipboardFallback={copyToClipboardFallback}
      />

      {/* MODAL: ADMISSÃO NUTRICIONAL */}
      <NutriAdmissionModal
        showNutriModal={showNutriAdmissionModal}
        setShowNutriModal={setShowNutriAdmissionModal}
        activeTab={activeTab}
        currentPatient={currentPatient}
        nutriData={nutriAdmissionData}
        setNutriData={setNutriAdmissionData}
        handleFinalizeNutriAdmission={handleFinalizeNutriAdmission}
        handleViewNutriAdmission={handleViewNutriAdmission}
        isReadOnly={!!patients[activeTab]?.admissaoNutricao}
      />

      {/* MODAL: FILA DE ESPERA DA UTI */}
      {showQueueModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-[100] p-4">
          <div className="bg-white rounded-3xl w-full max-w-lg shadow-2xl overflow-hidden border border-slate-100">
            <div className="p-6 border-b border-slate-100 flex justify-between items-center bg-slate-50">
              <div>
                <h3 className="text-xl font-bold text-slate-800">Fila de Espera: UTI</h3>
                <p className="text-sm text-slate-500">Selecione o paciente para o <b>Leito {selectedBedForAdmission + 1}</b></p>
              </div>
              <button onClick={() => setShowQueueModal(false)} className="text-slate-400 hover:text-slate-600 font-bold">FECHAR</button>
            </div>

            <div className="p-4 max-h-[400px] overflow-y-auto">
              {waitingList.length === 0 ? (
                <div className="text-center py-10 text-slate-400">
                  <p className="italic">Nenhum paciente aguardando vaga na UTI no momento.</p>
                </div>
              ) : (
                <div className="space-y-3">
                  {waitingList.map((p) => (
                    <button
                      key={p.id}
                      onClick={() => { bindPatientToBed(p); }}
                      className="w-full p-4 bg-white border-2 border-slate-100 rounded-2xl text-left hover:border-emerald-500 hover:bg-emerald-50 transition-all flex justify-between items-center group"
                    >
                      <div>
                        <p className="font-black text-slate-700 group-hover:text-emerald-700">{p.nome}</p>
                        <p className="text-xs text-slate-500">CPF: {p.cpf} | Origem: {p.origem}</p>
                      </div>
                      <div className="bg-emerald-100 text-emerald-600 p-2 rounded-lg">
                        <span className="text-xs font-bold">ADMITIR</span>
                      </div>
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* MODAL: PROCESSAMENTO EM LOTE (IA) */}
      <BulkProcessingModal
        showBulkModal={showBulkModal}
        setShowBulkModal={setShowBulkModal}
        isProcessingBulk={isProcessingBulk}
        bulkUploadLogs={bulkUploadLogs}
      />

      {/* MODAL: CONFIRMAÇÃO UPLOAD INDIVIDUAL PDF */}
      <IndividualUploadModal
        showIndividualUploadModal={showIndividualUploadModal}
        setShowIndividualUploadModal={setShowIndividualUploadModal}
        pendingUploadData={pendingUploadData}
        setPendingUploadData={setPendingUploadData}
        formatDateDDMM={formatDateDDMM}
        patients={patients}
        activeTab={activeTab}
        confirmIndividualUpload={confirmIndividualUpload}
      />

      {/* MODAL: DETALHES DO SAPS 3 */}
      <SapsDetailsModal
        showSapsDetailsModal={showSapsDetailsModal}
        setShowSapsDetailsModal={setShowSapsDetailsModal}
      />

      {/* MODAL: MAPA DE VENTILAÇÃO MECÂNICA */}
      <VmFlowsheetModal
        showVmFlowsheet={showVmFlowsheet}
        setShowVmFlowsheet={setShowVmFlowsheet}
        currentPatient={currentPatient}
        handleAddVmEntry={handleAddVmEntry}
        handleBlurSave={handleBlurSave}
        updateVmEntry={updateVmEntry}
        getDaysD1={getDaysD1}
        getTempoVMText={getTempoVMText}
        updateNested={updateNested}
        excluirColunaVm={excluirColunaVm}
        onSave={save}
      />

      {/* MODAL: GERADOR DE EVOLUÇÃO DA FISIOTERAPIA */}
      <PhysioEvoModal
        showPhysioEvoModal={showPhysioEvoModal}
        setShowPhysioEvoModal={setShowPhysioEvoModal}
        currentPatient={currentPatient}
        physioEvoText={physioEvoText}
        setPhysioEvoText={setPhysioEvoText}
      />

      {/* MODAL DE SOLICITAÇÃO DE GASOMETRIA */}
      {modalGasometria.isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col overflow-hidden">
            {/* CABEÇALHO */}
            <div className="bg-[#008f8f] text-white px-6 py-4 flex items-center justify-between">
              <div>
                <h2 className="font-bold text-lg flex items-center gap-2">
                  <Droplets size={20} /> Solicitação de Cartuchos de Gasometria
                </h2>
                <p className="text-xs text-white/80 mt-0.5">Selecione a quantidade de cartuchos e confira os pacientes internados</p>
              </div>
              <button
                onClick={() => setModalGasometria({ ...modalGasometria, isOpen: false })}
                className="bg-white/10 hover:bg-white/20 p-2 rounded-full transition-colors"
                title="Fechar"
              >
                <X size={20} />
              </button>
            </div>

            {/* CORPO */}
            <div className="p-6 overflow-y-auto flex-1 space-y-6">
               {/* SELETORES DE CARTUCHOS */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="bg-cyan-50 border border-cyan-200 rounded-xl p-4">
                  <label className="text-xs font-bold text-cyan-800 uppercase tracking-wider block mb-2">Cartuchos de Gasometria</label>
                  <input
                    type="number"
                    min="0"
                    value={modalGasometria.cartuchos ?? 0}
                    onChange={(e) => setModalGasometria({ ...modalGasometria, cartuchos: Math.max(0, Number(e.target.value)) })}
                    className="w-full p-2.5 border border-cyan-300 rounded-lg bg-white text-sm font-bold text-cyan-700 outline-none focus:ring-2 focus:ring-cyan-300"
                  />
                  <p className="text-[10px] text-cyan-600 mt-1.5">Total de cartuchos a solicitar. Ao marcar/desmarcar pacientes, o campo é preenchido com a quantidade de selecionados — você pode ajustá-lo manualmente a qualquer momento.</p>
                </div>
                <div className="bg-rose-50 border border-rose-200 rounded-xl p-4">
                  <label className="text-xs font-bold text-rose-800 uppercase tracking-wider block mb-2">Cartuchos com Lactato</label>
                  <select
                    value={modalGasometria.cartuchosLactato}
                    onChange={(e) => setModalGasometria({ ...modalGasometria, cartuchosLactato: Number(e.target.value) })}
                    className="w-full p-2.5 border border-rose-300 rounded-lg bg-white text-sm font-bold text-slate-700 outline-none focus:ring-2 focus:ring-rose-300"
                  >
                    {[...Array(51).keys()].map(n => <option key={n} value={n}>{n}</option>)}
                  </select>
                </div>
              </div>

              {/* LISTA DE PACIENTES */}
              <div>
                <h3 className="text-sm font-bold text-slate-700 uppercase tracking-wider mb-3">
                  Lista dos Pacientes Internados ({modalGasometria.selecionados.length} selecionados)
                </h3>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-64 overflow-y-auto pr-1">
                  {pacientesInternados.map((p, idx) => {
                    const selecionado = modalGasometria.selecionados.includes(p.id);
                    return (
                      <label
                        key={p.id || idx}
                        className={`flex items-center gap-3 rounded-lg px-3 py-2 border cursor-pointer transition-colors ${
                          selecionado
                            ? 'bg-cyan-50 border-cyan-300'
                            : 'bg-slate-50 border-slate-200 opacity-60'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={selecionado}
                          onChange={() => togglePacienteGasometria(p.id)}
                          className="w-4 h-4 accent-cyan-600 shrink-0"
                        />
                        <div className="w-8 h-8 rounded-full bg-teal-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                          {p.leito}
                        </div>
                        <span className="text-sm font-semibold text-slate-700 truncate">{p.nome}</span>
                      </label>
                    );
                  })}
                  {pacientesInternados.length === 0 && (
                    <p className="text-sm text-slate-400 italic col-span-2">Nenhum paciente internado.</p>
                  )}
                </div>
              </div>
            </div>

            {/* RODAPÉ */}
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                onClick={() => setModalGasometria({ ...modalGasometria, isOpen: false })}
                className="px-5 py-2.5 rounded-xl border border-slate-300 text-slate-600 font-bold text-sm hover:bg-slate-100 transition-colors"
              >
                Fechar
              </button>
              <button
                onClick={imprimirGasometria}
                className="px-5 py-2.5 rounded-xl bg-[#008f8f] hover:bg-[#007a7a] text-white font-bold text-sm flex items-center gap-2 transition-colors shadow-sm"
              >
                <Printer size={16} /> Imprimir
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL PAINEL DE METAS */}
      {modalPainelMetas.isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-black/50 backdrop-blur-sm p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
            {/* CABEÇALHO */}
            <div className="bg-[#008f8f] text-white px-6 py-4 flex items-center justify-between">
              <div>
                <h2 className="font-bold text-lg flex items-center gap-2">
                  <ListChecks size={20} /> Painel de Metas Diárias
                </h2>
                <p className="text-xs text-white/80 mt-0.5">
                  Metas confirmadas de {(() => {
                    const [a, m, d] = dataISO.split('-');
                    return `${d}-${m}-${a}`;
                  })()} — marque como realizada ou cancele com justificativa
                </p>
              </div>
              <button
                onClick={() => setModalPainelMetas({ isOpen: false })}
                className="bg-white/10 hover:bg-white/20 p-2 rounded-full transition-colors"
                title="Fechar"
              >
                <X size={20} />
              </button>
            </div>

            {/* CORPO */}
            <div className="p-6 overflow-y-auto flex-1 space-y-6">
              {pacientesInternados.length === 0 ? (
                <p className="text-sm text-slate-400 italic">Nenhum paciente internado.</p>
              ) : (
                pacientesInternados.map((p) => {
                  const pacienteId = p.id;
                  const metasHoje = (p.visita?.[dataISO]?.metas || [])
                    .filter(m => m.status === 'aguardando' || m.status === 'pendente' || m.status === 'realizado' || m.status === 'cancelado' || m.status === 'rejeitada');
                  const pendentes = metasHoje.filter(m => m.status === 'pendente');
                  const realizadas = metasHoje.filter(m => m.status === 'realizado');
                  const canceladas = metasHoje.filter(m => m.status === 'cancelado' || m.status === 'rejeitada');
                  return (
                    <div key={pacienteId} className="border border-slate-200 rounded-xl overflow-hidden">
                      <div className="bg-slate-50 px-4 py-3 flex items-center justify-between border-b border-slate-200">
                        <div className="flex items-center gap-3">
                          <div className="w-8 h-8 rounded-full bg-teal-600 text-white flex items-center justify-center font-bold text-xs shrink-0">
                            {p.leito}
                          </div>
                          <span className="text-sm font-bold text-slate-700">{p.nome}</span>
                        </div>
                        <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                          {metasHoje.length} meta(s) · {pendentes.length} pendente(s)
                        </span>
                      </div>
                      <div className="divide-y divide-slate-100">
                        {metasHoje.length === 0 && (
                          <p className="px-4 py-3 text-xs text-slate-400 italic">
                            Nenhuma meta para hoje.
                          </p>
                        )}
                        {metasHoje.map(meta => {
                          const cancelandoEsta = cancelandoMeta?.pacienteId === pacienteId && cancelandoMeta?.id === meta.id;
                          return (
                            <div key={meta.id} className="px-4 py-2.5">
                              <div className="flex items-center justify-between gap-3">
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm text-slate-700 font-medium truncate">{nomeLegivelMeta(meta)}</p>
                                  <div className="flex items-center gap-2 mt-0.5">
                                    <span className={`text-[9px] font-bold uppercase tracking-wider px-1.5 py-0.5 rounded ${
                                      meta.status === 'realizado' ? 'bg-green-100 text-green-700'
                                      : meta.status === 'cancelado' || meta.status === 'rejeitada' ? 'bg-red-100 text-red-600'
                                      : meta.status === 'aguardando' ? 'bg-amber-100 text-amber-700'
                                      : 'bg-blue-100 text-blue-700'
                                    }`}>
                                      {meta.status === 'aguardando' ? 'aguardando' : meta.status}
                                    </span>
                                    <span className="text-[9px] text-slate-400 uppercase">
                                      {meta.origem === 'manual'
                                        ? `Manual · ${LABEL_CATEGORIA[meta.adicionadoPor] || meta.adicionadoPor || 'Equipe'}`
                                        : 'Sugerida pelo sistema'}
                                    </span>
                                    {meta.confirmadoPor && (
                                      <span className="text-[9px] text-slate-400">· confirmada por {meta.confirmadoPor}</span>
                                    )}
                                  </div>
                                </div>
                                <div className="flex items-center gap-1.5 shrink-0">
                                  {/* AGUARDANDO → Confirmar / Rejeitar */}
                                  {meta.status === 'aguardando' && podeConfirmarMeta(meta) && (
                                    <>
                                      <button
                                        onClick={() => confirmarMetaPaciente(pacienteId, meta.id)}
                                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition-colors"
                                        title="Confirmar meta"
                                      >
                                        Confirmar
                                      </button>
                                      <button
                                        onClick={() => rejeitarMetaPaciente(pacienteId, meta.id, '')}
                                        className="px-3 py-1.5 rounded-lg bg-red-500 hover:bg-red-600 text-white text-xs font-bold transition-colors"
                                        title="Rejeitar meta"
                                      >
                                        Rejeitar
                                      </button>
                                    </>
                                  )}
                                  {/* PENDENTE → Realizada / Cancelar */}
                                  {meta.status === 'pendente' && podeManipularMeta(meta) && (
                                    <>
                                      <button
                                        onClick={() => marcarRealizadoPaciente(pacienteId, meta.id)}
                                        className="px-3 py-1.5 rounded-lg bg-green-600 hover:bg-green-700 text-white text-xs font-bold transition-colors"
                                        title="Marcar como realizada"
                                      >
                                        Realizada
                                      </button>
                                      <button
                                        onClick={() => {
                                          setCancelandoMeta({ pacienteId, id: meta.id });
                                          setJustificativaCancelamento("");
                                        }}
                                        className="px-3 py-1.5 rounded-lg bg-red-500 hover:bg-red-600 text-white text-xs font-bold transition-colors"
                                        title="Cancelar com justificativa"
                                      >
                                        Cancelar
                                      </button>
                                    </>
                                  )}
                                  {meta.status === 'realizado' && (
                                    <span className="text-[10px] font-bold text-green-600">✓ Realizada</span>
                                  )}
                                  {(meta.status === 'cancelado' || meta.status === 'rejeitada') && (
                                    <span className="text-[10px] font-bold text-red-500">✕ Cancelada</span>
                                  )}
                                </div>
                              </div>
                              {cancelandoEsta && (
                                <div className="mt-2 border-l-2 border-red-200 pl-3 animate-fadeIn">
                                  <label className="block text-[10px] font-bold text-red-600 uppercase mb-1">
                                    Justificativa para cancelar <span className="text-red-500">*</span>
                                  </label>
                                  <div className="flex items-center gap-2">
                                    <input
                                      type="text"
                                      value={justificativaCancelamento}
                                      onChange={(e) => setJustificativaCancelamento(e.target.value)}
                                      placeholder="Digite o motivo do cancelamento..."
                                      className="flex-1 p-2 border rounded-lg text-sm bg-white outline-none focus:ring-2 focus:ring-red-300 border-red-200"
                                    />
                                    <button
                                      onClick={() => {
                                        if (!justificativaCancelamento.trim()) {
                                          alert("Informe a justificativa para cancelar a meta.");
                                          return;
                                        }
                                        cancelarMetaPaciente(pacienteId, meta.id, justificativaCancelamento.trim());
                                        setCancelandoMeta(null);
                                        setJustificativaCancelamento("");
                                      }}
                                      className="px-3 py-2 rounded-lg bg-red-600 hover:bg-red-700 text-white text-xs font-bold transition-colors"
                                    >
                                      Confirmar
                                    </button>
                                    <button
                                      onClick={() => setCancelandoMeta(null)}
                                      className="px-3 py-2 rounded-lg border border-slate-300 text-slate-600 text-xs font-bold hover:bg-slate-100 transition-colors"
                                    >
                                      Cancelar
                                    </button>
                                  </div>
                                </div>
                              )}
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  );
                })
              )}
            </div>

            {/* RODAPÉ */}
            <div className="px-6 py-4 bg-slate-50 border-t border-slate-200 flex items-center justify-end gap-3">
              <button
                onClick={() => setModalPainelMetas({ isOpen: false })}
                className="px-5 py-2.5 rounded-xl border border-slate-300 text-slate-600 font-bold text-sm hover:bg-slate-100 transition-colors"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL DE DESFECHO / SAÍDA DA UTI */}
      {showDischargeModal && (
        <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center z-50 p-4">
          <div className="bg-white rounded-3xl p-6 w-full max-w-md shadow-2xl">
            <h3 className="text-xl font-bold text-slate-800 mb-2">Desfecho da Internação</h3>
            <p className="text-slate-500 text-sm mb-6">
              Selecione o destino do paciente <b className="text-slate-700">{patients[activeTab]?.nome}</b>:
            </p>

            <div className="mb-6 p-4 bg-slate-50 rounded-xl border border-slate-200">
              <label className="block text-xs font-bold text-slate-500 uppercase mb-2">Data da Saída:</label>
              <input 
                type="date" 
                value={dischargeDate}
                onChange={(e) => setDischargeDate(e.target.value)}
                className="w-full p-3 border border-slate-300 rounded-xl text-sm font-bold text-slate-700 outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-100 bg-white"
              />
              {dischargeDate < new Date().toISOString().split('T')[0] && (
                <p className="text-xs text-amber-600 mt-2 font-bold flex items-center gap-1">
                  ⚠️ Data retroativa: o censo diário será corrigido automaticamente.
                </p>
              )}
            </div>            

            <div className="space-y-3 mb-6">
              {['Alta Hospitalar', 'Transferência para Enfermaria', 'Transferência Externa (Outro Hospital)', 'Óbito'].map(destino => {
                // Lógica de cores simplificada para não engasgar o compilador do Vite
                const isSelected = dischargeDestination === destino;
                const isObito = destino === 'Óbito';
                
                let btnClass = 'border-slate-200 hover:border-slate-300 bg-white text-slate-600'; // Cor padrão
                if (isSelected && isObito) btnClass = 'border-red-500 bg-red-50 text-red-700'; // Cor se for óbito
                if (isSelected && !isObito) btnClass = 'border-emerald-500 bg-emerald-50 text-emerald-700'; // Cor se for alta/transferência

                return (
                  <button
                    key={destino}
                    onClick={() => setDischargeDestination(destino)}
                    className={`w-full p-4 rounded-xl font-bold border-2 transition-all text-left flex justify-between items-center ${btnClass}`}
                  >
                    {destino} 
                    {isSelected && (
                      <span className={isObito ? 'text-red-500' : 'text-emerald-500'}>✓</span>
                    )}
                  </button>
                );
              })}
            </div>

            <div className="flex gap-3">
              <button 
                onClick={() => { setShowDischargeModal(false); setDischargeDestination(""); setNotificacaoAlta(null); }} 
                className="flex-1 py-3 text-slate-600 font-bold hover:bg-slate-100 rounded-xl transition-colors"
              >
                Cancelar
              </button>
              <button
                type="button"
                onClick={confirmDischarge}
                disabled={!dischargeDestination || isDischarging}
                className={`flex-1 text-white font-bold py-3 rounded-xl flex items-center justify-center gap-2 transition-colors disabled:opacity-50 ${
                  dischargeDestination === 'Óbito' 
                    ? 'bg-red-600 hover:bg-red-700' 
                    : 'bg-emerald-600 hover:bg-emerald-700'
                }`}
              >
                {isDischarging ? "Processando..." : "Confirmar Saída"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: CHECKLIST PRÉ-EVOLUÇÃO (TIMEOUT CLÍNICO) */}
      <ChecklistEvoModal
        showChecklistEvo={showChecklistEvo}
        setShowChecklistEvo={setShowChecklistEvo}
        currentPatient={currentPatient}
        updateNested={updateNested}
        updateP={updateP}
        confirmarEGerar={generateAIEvolution}
      />

      {/* MODAL: AUDITORIA DE NORADRENALINA */}
      <NoraModal
        showNoraModal={showNoraModal}
        handleBlurSave={handleBlurSave}
        handleNoraModalResponse={handleNoraModalResponse}
      />

      {/* ======================================================== */}
      {/* MODAL: CARRINHO DE EMERGÊNCIA                            */}
      {/* ======================================================== */}
      {modalCarrinhoAberto && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-amber-500/20 my-auto">
            <div className="bg-gradient-to-r from-amber-500 to-orange-600 p-5 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Ambulance size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">Verificação do Carrinho de Emergência</h2>
              </div>
              <button onClick={() => setModalCarrinhoAberto(false)} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>

            <div className="p-6 bg-slate-50 space-y-5 overflow-y-auto max-h-[70vh]">

              {/* HORÁRIO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário da Verificação</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  <select className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-amber-300 font-black text-center text-2xl cursor-pointer appearance-none"
                    value={formCarrinho.horario ? formCarrinho.horario.split(':')[0] : "00"}
                    onChange={(e) => setFormCarrinho({ ...formCarrinho, horario: `${e.target.value}:${formCarrinho.horario ? formCarrinho.horario.split(':')[1] : '00'}` })}>
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => <option key={h} value={h}>{h}h</option>)}
                  </select>
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  <select className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-amber-300 font-black text-center text-2xl cursor-pointer appearance-none"
                    value={formCarrinho.horario ? formCarrinho.horario.split(':')[1] : "00"}
                    onChange={(e) => setFormCarrinho({ ...formCarrinho, horario: `${formCarrinho.horario ? formCarrinho.horario.split(':')[0] : '00'}:${e.target.value}` })}>
                    {['00','15','30','45'].map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>

              {/* CARRINHO NÚMERO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">Carrinho de Emergência</label>
                <div className="grid grid-cols-2 gap-3">
                  {['1', '2'].map(num => {
                    const preenchido = num === '1' ? carrinho1Preenchido : carrinho2Preenchido;
                    return (
                      <button
                        key={num}
                        onClick={() => setFormCarrinho({ ...formCarrinho, carrinhoNumero: num })}
                        className={`p-4 rounded-xl border-2 font-black text-lg transition-all flex flex-col items-center gap-1 ${
                          formCarrinho.carrinhoNumero === num
                            ? 'border-amber-500 bg-amber-50 text-amber-700 shadow-md scale-[1.02]'
                            : preenchido
                              ? 'border-emerald-300 bg-emerald-50 text-emerald-700'
                              : 'pulse-manutencao border-red-300 bg-red-50 text-red-700'
                        }`}
                      >
                        <span>🚑 Carrinho {num}</span>
                        {formCarrinho.carrinhoNumero !== num && preenchido && (
                          <span className="text-[10px] font-bold text-emerald-600">✅ Preenchido hoje</span>
                        )}
                        {formCarrinho.carrinhoNumero !== num && !preenchido && (
                          <span className="text-[10px] font-bold text-red-600">⚠️ Pendente</span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* LACRE DO CARRINHO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block">🔒 Nº do Lacre do Carrinho</label>
                <input type="text" placeholder="Ex: 001234"
                  value={formCarrinho.lacreCarrinho}
                  onChange={(e) => setFormCarrinho({ ...formCarrinho, lacreCarrinho: e.target.value })}
                  className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-amber-300 text-sm"
                />
              </div>

              {/* LACRE DA CAIXA */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block">🔒 Nº do Lacre da Caixa</label>
                <input type="text" placeholder="Ex: 005678"
                  value={formCarrinho.lacreCaixa}
                  onChange={(e) => setFormCarrinho({ ...formCarrinho, lacreCaixa: e.target.value })}
                  className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-amber-300 text-sm"
                />
              </div>

              {/* LARINGOSCÓPIO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">🔦 Laringoscópio</label>
                <div className="grid grid-cols-2 gap-2">
                  {['Funcionante', 'Não funcionante'].map(r => (
                    <button key={r} onClick={() => setFormCarrinho({ ...formCarrinho, laringoscopio: r })}
                      className={`p-3 rounded-xl border-2 font-bold text-xs uppercase tracking-wide transition-all ${formCarrinho.laringoscopio === r ? (r === 'Funcionante' ? 'border-emerald-500 bg-emerald-50 text-emerald-700 shadow-md scale-[1.02]' : 'border-red-500 bg-red-50 text-red-700 shadow-md scale-[1.02]') : 'border-slate-200 bg-white text-slate-500 hover:border-amber-200'}`}>
                      {r === 'Funcionante' ? '✅ Funcionante' : '❌ Não funcionante'}
                    </button>
                  ))}
                </div>
              </div>

              {/* CARDIOVERSOR */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">⚡ Cardioversor</label>
                <div className="grid grid-cols-2 gap-2">
                  {['Funcionante', 'Não funcionante'].map(r => (
                    <button key={r} onClick={() => setFormCarrinho({ ...formCarrinho, cardioversor: r })}
                      className={`p-3 rounded-xl border-2 font-bold text-xs uppercase tracking-wide transition-all ${formCarrinho.cardioversor === r ? (r === 'Funcionante' ? 'border-emerald-500 bg-emerald-50 text-emerald-700 shadow-md scale-[1.02]' : 'border-red-500 bg-red-50 text-red-700 shadow-md scale-[1.02]') : 'border-slate-200 bg-white text-slate-500 hover:border-amber-200'}`}>
                      {r === 'Funcionante' ? '✅ Funcionante' : '❌ Não funcionante'}
                    </button>
                  ))}
                </div>
              </div>

              {/* GEL CONDUTOR */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">🧴 Gel Condutor</label>
                <div className="grid grid-cols-2 gap-2">
                  {['Sim', 'Não'].map(r => (
                    <button key={r} onClick={() => setFormCarrinho({ ...formCarrinho, gelCondutor: r })}
                      className={`p-3 rounded-xl border-2 font-bold text-xs uppercase tracking-wide transition-all ${formCarrinho.gelCondutor === r ? (r === 'Sim' ? 'border-emerald-500 bg-emerald-50 text-emerald-700 shadow-md scale-[1.02]' : 'border-red-500 bg-red-50 text-red-700 shadow-md scale-[1.02]') : 'border-slate-200 bg-white text-slate-500 hover:border-amber-200'}`}>
                      {r === 'Sim' ? '✅ Sim' : '❌ Não'}
                    </button>
                  ))}
                </div>
              </div>

              {/* TÁBUA */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">🪵 Tábua</label>
                <div className="grid grid-cols-2 gap-2">
                  {['Sim', 'Não'].map(r => (
                    <button key={r} onClick={() => setFormCarrinho({ ...formCarrinho, tabua: r })}
                      className={`p-3 rounded-xl border-2 font-bold text-xs uppercase tracking-wide transition-all ${formCarrinho.tabua === r ? (r === 'Sim' ? 'border-emerald-500 bg-emerald-50 text-emerald-700 shadow-md scale-[1.02]' : 'border-red-500 bg-red-50 text-red-700 shadow-md scale-[1.02]') : 'border-slate-200 bg-white text-slate-500 hover:border-amber-200'}`}>
                      {r === 'Sim' ? '✅ Sim' : '❌ Não'}
                    </button>
                  ))}
                </div>
              </div>

              {/* ENFERMEIRO */}
              <div className="bg-amber-50 border border-amber-200 rounded-xl p-3">
                <span className="text-[10px] font-bold text-amber-700 uppercase">Preenchido por</span>
                <div className="text-sm font-bold text-slate-700 mt-1">{userProfile?.nome || 'Usuário'}</div>
              </div>

              <div className="flex gap-3 pt-4 border-t border-slate-200 shrink-0">
                <button onClick={() => setModalCarrinhoAberto(false)} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">Cancelar</button>
                <button disabled={!formCarrinho.horario || salvandoCarrinho} onClick={salvarCarrinhoEMG} className="flex-1 py-4 bg-gradient-to-r from-amber-500 to-orange-600 hover:from-amber-600 hover:to-orange-700 disabled:bg-slate-300 disabled:from-slate-300 disabled:to-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider">
                  {salvandoCarrinho ? (
                    <><Loader2 size={18} className="animate-spin" /> Salvando...</>
                  ) : (
                    <><Save size={18} /> Salvar Verificação</>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ======================================================== */}
      {/* MODAL: REGISTRO DE TEMPERATURA DA GELADEIRA              */}
      {/* ======================================================== */}
      {modalGeladeiraAberto && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-sky-500/20 my-auto">
            <div className="bg-gradient-to-r from-sky-500 to-blue-600 p-5 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Refrigerator size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">Registro da Geladeira</h2>
              </div>
              <button onClick={() => setModalGeladeiraAberto(false)} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>

            <div className="p-6 bg-slate-50 space-y-5 overflow-y-auto max-h-[70vh]">

              {/* HORÁRIO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário da Verificação</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  <select className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-sky-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalGeladeira.horario ? modalGeladeira.horario.split(':')[0] : "00"} onChange={(e) => setModalGeladeira({ ...modalGeladeira, horario: `${e.target.value}:${modalGeladeira.horario ? modalGeladeira.horario.split(':')[1] : '00'}` })}>
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => <option key={h} value={h}>{h}h</option>)}
                  </select>
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  <select className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-sky-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalGeladeira.horario ? modalGeladeira.horario.split(':')[1] : "00"} onChange={(e) => setModalGeladeira({ ...modalGeladeira, horario: `${modalGeladeira.horario ? modalGeladeira.horario.split(':')[0] : '00'}:${e.target.value}` })}>
                    {['00','15','30','45'].map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>

              {/* TEMPERATURA */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Temperatura (°C)</label>
                <input
                  type="number"
                  step="0.1"
                  value={modalGeladeira.temperatura}
                  onChange={(e) => setModalGeladeira({ ...modalGeladeira, temperatura: e.target.value })}
                  placeholder="Ex: 4.5"
                  className="w-full p-4 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-sky-300 text-center text-2xl font-black"
                />
                <p className="text-[10px] text-slate-400 text-center mt-1">Temperatura ideal de medicamentos: 2°C a 8°C</p>
              </div>

              <div className="flex gap-3 pt-4 border-t border-slate-200 shrink-0">
                <button onClick={() => setModalGeladeiraAberto(false)} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">Cancelar</button>
                <button
                  disabled={!modalGeladeira.horario || modalGeladeira.temperatura === '' || modalGeladeira.temperatura === null || modalGeladeira.temperatura === undefined || salvandoGeladeira}
                  onClick={salvarGeladeira}
                  className="flex-1 py-4 bg-sky-600 hover:bg-sky-700 disabled:bg-slate-300 disabled:hover:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
                >
                  {salvandoGeladeira ? (
                    <><Loader2 size={18} className="animate-spin" /> Salvando...</>
                  ) : (
                    <><CheckCircle2 size={18} /> Salvar</>
                  )}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}      

          {/* ============================================== */}
          {/* MODAL GLOBAL DE EVENTOS ADVERSOS                 */}
          {/* ============================================== */}
          {isEventModalOpen && (
            <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm flex items-center justify-center p-4 z-[100]">
              <div className="bg-white rounded-3xl shadow-2xl w-full max-w-2xl overflow-hidden animate-fadeIn flex flex-col max-h-[90vh]">
                
                {/* CABEÇALHO DO MODAL */}
                <div className="bg-red-600 p-5 flex justify-between items-center text-white shrink-0">
                  <div className="flex items-center gap-3">
                    <ShieldAlert size={24} className="text-red-200" />
                    <div>
                      <h3 className="font-black text-lg">
                        {eventoSelecionado ? `Notificar: ${eventoSelecionado}` : 'Notificação de Eventos Adversos'}
                      </h3>
                      <p className="text-red-200 text-xs">Gestão de Risco e Segurança do Paciente</p>
                    </div>
                  </div>
                  <button 
                    onClick={() => {
                      setIsEventModalOpen(false);
                      setEventoSelecionado(null);
                    }} 
                    className="hover:bg-red-700 p-2 rounded-full transition-colors text-white font-bold"
                  >
                    FECHAR
                  </button>
                </div>
                
                {/* CORPO DO MODAL (Com rolagem caso a tela seja pequena) */}
                <div className="p-6 bg-slate-50 overflow-y-auto flex-1">
                  
                  {!eventoSelecionado ? (
                    /* TELA 1: SELEÇÃO DO EVENTO */
                    <div className="animate-fadeIn">
                      <p className="text-sm text-red-800 font-bold mb-6 bg-red-100 p-3 rounded-xl border border-red-200 flex items-start gap-2">
                        <AlertTriangle size={18} className="shrink-0 mt-0.5" />
                        Selecione o evento ocorrido. Esta notificação não é punitiva, serve exclusivamente para mapearmos riscos e melhorarmos processos.
                      </p>

                      <div className="grid grid-cols-2 md:grid-cols-4 lg:grid-cols-5 gap-3">
                        {[
                          { label: "Queda", icon: "🤕" },
                          { label: "Retirada Acidental SNE", icon: "👃" },
                          { label: "Retirada Acidental CVC", icon: "🫀" },
                          { label: "Retirada Acidental SVD", icon: "💧" },
                          { label: "Extubação Acidental", icon: "🗣️" },
                          { label: "Erro de Medicação", icon: "💊" },
                          { label: "Obstrução de SNE", icon: "❌" },
                          { label: "Flebite / Extravasamento", icon: "💉" },
                          // --- NOVOS EVENTOS ADICIONADOS ---
                          { label: "Broncoaspiração", icon: "🫁" },
                          { label: "Falta de O2", icon: "💨" },
                          { label: "Incidente na HD", icon: "🩸" },
                          { label: "TEV", icon: "🦵" },
                          { label: "Falha de Equipamento", icon: "⚙️" },
                          { label: "Medicamento Vencido", icon: "📅" }
                        ].map((evento) => (
                          <button
                            key={evento.label}
                            onClick={() => setEventoSelecionado(evento.label)}
                            className="flex flex-col items-center justify-center p-4 bg-white border border-slate-200 rounded-2xl hover:bg-red-50 hover:border-red-400 hover:shadow-md transition-all group"
                          >
                            <span className="text-3xl mb-2 group-hover:scale-110 transition-transform drop-shadow-sm">{evento.icon}</span>
                            <span className="text-[11px] font-bold text-slate-700 text-center leading-tight group-hover:text-red-700">
                              {evento.label}
                            </span>
                          </button>
                        ))}
                      </div>
                    </div>
                  ) : (
                    /* TELA 2: FORMULÁRIO DE PREENCHIMENTO */
                    <div className="space-y-5 animate-fadeIn">
                      
                      {/* LEITO E DATA/HORA (Lado a Lado em telas maiores) */}
                      <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                        {/* Seletor de Leito (NOVO) */}
                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Leito do Evento <span className="text-red-500">*</span></label>
                          <select 
                            value={formEvento.leito}
                            onChange={(e) => setFormEvento({...formEvento, leito: e.target.value})}
                            className="w-full p-3 bg-red-50 border border-red-200 rounded-xl focus:ring-2 focus:ring-red-500 outline-none text-red-900 font-bold"
                          >
                            <option value="">Selecione o leito...</option>
                            {/* Gera os 10 leitos dinamicamente. */}
                            {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(num => {
                              const leitoFormatado = num.toString().padStart(2, '0'); // Ex: "01"
                              const leitoSemZero = num.toString(); // Ex: "1"
                              
                              // 🔥 BUSCA CORRIGIDA: Converte o leito do banco para texto antes de comparar
                              const pac = (listaCenso || []).find(p => {
                                // Pega o leito do banco e transforma em texto (se for 3, vira "3")
                                const leitoBanco = p.leito !== undefined && p.leito !== null ? String(p.leito) : "";
                                
                                return (
                                  p.id === `bed_${leitoSemZero}` ||   // Procura pelo ID: bed_3
                                  p.id === `bed_${leitoFormatado}` || // Procura pelo ID: bed_03
                                  leitoBanco === leitoSemZero ||      // Compara texto com texto: "3" === "3"
                                  leitoBanco === leitoFormatado       // Compara texto com texto: "03" === "03"
                                );
                              });

                              // Garante que o nome existe antes de tentar cortar o primeiro nome
                              const nomePaciente = pac && pac.nome ? pac.nome.split(' ')[0] : null;

                              return (
                                <option key={num} value={leitoFormatado}>
                                  Leito {leitoFormatado} {nomePaciente ? `- ${nomePaciente}` : '(Vazio/Desconhecido)'}
                                </option>
                              );
                            })}
                          </select>
                        </div>

                        {/* Data e Hora */}
                        <div>
                          <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Data e hora exatas <span className="text-red-500">*</span></label>
                          <input 
                            type="datetime-local" 
                            value={formEvento.dataHora}
                            onChange={(e) => setFormEvento({...formEvento, dataHora: e.target.value})}
                            className="w-full p-3 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-red-500 outline-none text-slate-700 font-bold"
                          />
                        </div>
                      </div>

                      {/* Relato */}
                      <div>
                        <label className="flex justify-between items-end mb-1">
                          <span className="text-xs font-bold text-slate-600 uppercase">Breve relato do incidente <span className="text-red-500">*</span></span>
                          <span className="text-[10px] text-red-500 font-bold bg-red-50 px-2 py-0.5 rounded">⚠️ NÃO identifique paciente ou profissional</span>
                        </label>
                        <textarea 
                          rows="3" 
                          placeholder="Descreva o que ocorreu de forma objetiva..."
                          value={formEvento.relato}
                          onChange={(e) => setFormEvento({...formEvento, relato: e.target.value})}
                          className="w-full p-3 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-red-500 outline-none text-slate-700 text-sm resize-none"
                        ></textarea>
                      </div>

                      {/* Impacto no Paciente (NOVO) */}
                      <div>
                        <label className="block text-xs font-bold text-slate-600 uppercase mb-1">
                          Caracterização do impacto gerado <span className="text-red-500">*</span>
                        </label>
                        <textarea 
                          rows="2" 
                          placeholder="Qual foi a consequência direta no paciente? (Ex: Necessitou de reintubação, aumento de drogas...)"
                          value={formEvento.impactoPaciente}
                          onChange={(e) => setFormEvento({...formEvento, impactoPaciente: e.target.value})}
                          className="w-full p-3 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-red-500 outline-none text-slate-700 text-sm resize-none"
                        ></textarea>
                      </div>

                      {/* Grau do Dano */}
                      <div>
                        <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Classificação do grau de dano <span className="text-red-500">*</span></label>
                        <select 
                          value={formEvento.grauDano}
                          onChange={(e) => setFormEvento({...formEvento, grauDano: e.target.value})}
                          className="w-full p-3 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-red-500 outline-none text-slate-700 font-bold text-sm"
                        >
                          <option value="">Selecione a gravidade...</option>
                          <option value="Nenhum">Nenhum (Incidente sem dano ou Near Miss)</option>
                          <option value="Leve">Leve (Baixa gravidade / Sintomas leves)</option>
                          <option value="Moderado">Moderado (Morbidade prolongada / Necessidade de intervenção)</option>
                          <option value="Grave">Grave (Ameaça imediata à vida / Dano permanente)</option>
                          <option value="Óbito">Óbito (Evento resultou em morte)</option>
                        </select>
                      </div>

                      {/* Ações Imediatas */}
                      <div>
                        <label className="block text-xs font-bold text-slate-600 uppercase mb-1">Ações imediatas adotadas pela equipe <span className="text-red-500">*</span></label>
                        <textarea 
                          rows="2" 
                          placeholder="O que foi feito imediatamente para mitigar ou reverter o dano ao paciente?"
                          value={formEvento.acoesImediatas}
                          onChange={(e) => setFormEvento({...formEvento, acoesImediatas: e.target.value})}
                          className="w-full p-3 bg-white border border-slate-300 rounded-xl focus:ring-2 focus:ring-red-500 outline-none text-slate-700 text-sm resize-none"
                        ></textarea>
                      </div>

                    </div>
                  )}
                </div>

                {/* RODAPÉ E BOTÕES DE AÇÃO (SÓ APARECEM NO FORMULÁRIO) */}
                {eventoSelecionado && (
                  <div className="p-4 bg-white border-t border-slate-200 flex justify-end gap-3 shrink-0">
                    <button 
                      onClick={() => {
                        setEventoSelecionado(null); // Volta para a tela de ícones
                        setFormEvento({ dataHora: '', relato: '', grauDano: '', acoesImediatas: '' });
                      }} 
                      className="px-4 py-2 text-sm font-bold text-slate-500 hover:bg-slate-100 rounded-xl transition-colors"
                    >
                      Voltar
                    </button>
                    <button 
                      onClick={salvarNotificacaoEvento} 
                      className="px-6 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-bold rounded-xl transition-colors shadow-sm flex items-center gap-2"
                    >
                      <ShieldAlert size={16} /> Submeter Notificação
                    </button>
                  </div>
                )}

              </div>
            </div>
          )}

      {/* MODAL DE DADOS CADASTRAIS (SOMENTE LEITURA) */}
      {showPatientDataModal && (
        <div className="fixed inset-0 bg-slate-900/60 z-[100] flex items-center justify-center p-4 backdrop-blur-sm">
          <div className="bg-white rounded-3xl w-full max-w-2xl shadow-2xl overflow-hidden animate-popIn">
            <div className="bg-teal-600 p-4 text-white flex justify-between items-center">
              <h3 className="font-bold flex items-center gap-2">
                <User size={20} /> Dados Cadastrais do Paciente
              </h3>
              <button onClick={() => setShowPatientDataModal(false)} className="hover:bg-teal-700 p-1 rounded">
                <X size={20} />
              </button>
            </div>

            <div className="p-6 max-h-[70vh] overflow-y-auto space-y-4">
              <p className="text-xs font-bold text-slate-500 uppercase">{currentPatient.nome}</p>

              {carregandoFicha ? (
                <div className="py-10 text-center text-slate-500 font-bold text-sm">
                  Carregando ficha cadastral...
                </div>
              ) : dadosFicha.length ? (
                <div className="grid grid-cols-2 gap-3">
                  {dadosFicha.map(([label, valor]) => (
                    <div
                      key={label}
                      className={`bg-slate-50 p-3 rounded-xl border border-slate-100 ${
                        valor.length > 45 ? 'col-span-2' : 'col-span-2 sm:col-span-1'
                      }`}
                    >
                      <label className="text-[10px] font-bold text-slate-400 uppercase">{label}</label>
                      <p className="font-bold text-slate-800 uppercase break-words">{valor}</p>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="py-10 text-center text-slate-500 text-sm">
                  Nenhum dado cadastral preenchido.
                </div>
              )}

              <div className="bg-amber-50 p-4 rounded-2xl border border-amber-100 mt-4">
                <p className="text-[11px] text-amber-700 font-medium leading-relaxed italic">
                  * Estes dados foram importados da Recepção/Fila de Espera. Para alterações cadastrais críticas, consulte a Recepção.
                </p>
              </div>

              <button
                onClick={() => setShowPatientDataModal(false)}
                className="w-full bg-slate-800 text-white font-bold py-3 rounded-xl mt-2 hover:bg-slate-900 transition-colors"
              >
                Fechar
              </button>
            </div>
          </div>
        </div>
      )}

      {/* MODAL: TROCA DE LEITO */}
      {modalTrocaLeito.isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden animate-fade-in border-4 border-amber-500/20">
            <div className="bg-amber-600 p-5 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><ArrowRightLeft size={20} /></div>
                <h2 className="text-lg font-black tracking-wide">Transferir Paciente</h2>
              </div>
              <button onClick={() => setModalTrocaLeito({ ...modalTrocaLeito, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-sm text-slate-600 font-medium">
                Selecione o leito de destino para <strong>{currentPatient.nome}</strong>:
              </p>

              {/* GRADE DE LEITOS */}
              <div className="grid grid-cols-4 gap-2 max-h-60 overflow-y-auto p-1">
                {leitosDisponiveis.map(leito => {
                  const ocupado = pacientesPorLeito[leito] && pacientesPorLeito[leito].id !== currentPatient.id;
                  const selected = modalTrocaLeito.novoLeito === leito;
                  return (
                    <button
                      key={leito}
                      disabled={ocupado}
                      onClick={() => setModalTrocaLeito({ ...modalTrocaLeito, novoLeito: leito })}
                      className={`p-3 rounded-xl border-2 font-bold text-xs text-center transition-all ${
                        ocupado
                          ? 'border-slate-200 bg-slate-100 text-slate-300 cursor-not-allowed line-through'
                          : selected
                            ? 'border-amber-500 bg-amber-50 text-amber-700 shadow-md scale-105'
                            : 'border-slate-200 bg-white text-slate-600 hover:border-amber-200 hover:bg-amber-50/50'
                      }`}
                    >
                      {leito}
                      {ocupado && <div className="text-[9px] font-normal text-slate-300 mt-0.5">Ocupado</div>}
                    </button>
                  );
                })}
              </div>

              {/* BOTÕES */}
              <div className="flex gap-3 pt-2 border-t border-slate-200">
                <button onClick={() => setModalTrocaLeito({ ...modalTrocaLeito, isOpen: false })} className="px-4 py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">Cancelar</button>
                <button
                  disabled={!modalTrocaLeito.novoLeito}
                  onClick={async () => {
                    const leitoDestino = modalTrocaLeito.novoLeito;
                    const destinoNum = parseInt(leitoDestino, 10);
                    const destIndex = destinoNum - 1;

                    if (!Number.isInteger(destIndex) || destIndex === activeTab) {
                      setModalTrocaLeito({ isOpen: false, novoLeito: '' });
                      return;
                    }

                    try {
                      const docOrigem = String(currentPatient.id || `bed_${activeTab + 1}`);
                      const docDestino = `bed_${destinoNum}`;

                      // 1. PACIENTE TRANSFERIDO — id canônico do leito de destino
                      const pacienteTransferido = JSON.parse(JSON.stringify(currentPatient));
                      pacienteTransferido.id = docDestino;
                      pacienteTransferido.leito = destinoNum;
                      // 🪦 ZERA O TOMBSTONE (mesma regra do bindPatientToBed).
                      // Sem isto o leito de destino (já liberado antes) tem altaEm
                      // no servidor e a escrita é recusada → paciente sumia no F5.
                      pacienteTransferido.altaEm = null;
                      pacienteTransferido.altaDesfecho = null;
                      pacienteTransferido.ultimoPaciente = null;

                      // 2. LEITO DE ORIGEM — registro limpo
                      const camaVelhaLimpa = defaultPatient(activeTab);
                      camaVelhaLimpa.id = docOrigem;
                      camaVelhaLimpa.leito = activeTab + 1;

                      editCountRef.current += 1;
                      localEditRef.current = true;
                      scheduleLocalEditRelease();

                      // 3. GRAVA O DESTINO PRIMEIRO. Se falhar, a origem fica intacta.
                      await setDoc(doc(db, "leitos_uti", docDestino), pacienteTransferido, { merge: true });

                      // 4. Estado + ref (evita "leito vazio" até o snapshot chegar)
                      patientsRef.current[destIndex] = pacienteTransferido;
                      patientsRef.current[activeTab] = camaVelhaLimpa;
                      setPatients(prev => {
                        const novaLista = [...prev];
                        novaLista[destIndex] = pacienteTransferido;
                        novaLista[activeTab] = camaVelhaLimpa;
                        return novaLista;
                      });

                      // 5. Só agora limpa a origem (substitui o documento inteiro)
                      if (typeof limparLeito === "function") {
                        await limparLeito(activeTab, camaVelhaLimpa);
                      }

                      // 6. AUDITORIA
                      if (typeof registrarLogAuditoria === "function") {
                        registrarLogAuditoria(
                          "TRANSFERÊNCIA DE LEITO",
                          `Transferido do Leito ${activeTab + 1} para o Leito ${destinoNum}`,
                          `Leito ${destinoNum}`,
                          pacienteTransferido.nome
                        );
                      }

                      setModalTrocaLeito({ isOpen: false, novoLeito: '' });
                    } catch (error) {
                      console.error("Erro na transferência:", error);
                      alert("Falha ao transferir o paciente. Nada foi alterado.");
                    }
                  }}
                  className="flex-1 py-3 bg-amber-600 hover:bg-amber-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all uppercase tracking-wider"
                >
                  Transferir
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ================ */}
      {/* MODAL DE ALERTAS */}
      {/* ================ */}
      {isModalAlertasOpen && (
        <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setIsModalAlertasOpen(false)}>
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[80vh] flex flex-col" onClick={e => e.stopPropagation()}>
            <div className="flex items-center justify-between p-4 border-b border-slate-200">
              <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
                <AlertTriangle size={22} className={alertasLeito.length > 0 ? "text-red-500" : "text-slate-400"} />
                Alertas — Leito {currentPatient.leito}
              </h3>
              <button onClick={() => setIsModalAlertasOpen(false)} className="text-slate-400 hover:text-slate-600">
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-4">
              {alertasLeito.length === 0 ? (
                <p className="text-center text-slate-400 py-8">Nenhum alerta ativo para este leito.</p>
              ) : (
                <div className="space-y-2">
                  {alertasLeito.map(alerta => (
                    <div key={alerta.id} className="bg-red-50 border border-red-200 rounded-xl p-3 flex items-start justify-between gap-2">
                      <div className="flex-1">
                        <p className="text-sm font-medium text-slate-700">{alerta.texto}</p>
                        <p className="text-xs text-slate-400 mt-1">
                          {alerta.criadoPor}{alerta.perfil ? ` • ${alerta.perfil}` : ''} • {alerta.dataCriacao?.toDate?.()?.toLocaleString('pt-BR') || 'Data indisponível'}
                        </p>
                      </div>
                      <button
                        onClick={() => handleResolverAlerta(alerta.id)}
                        className="text-slate-300 hover:text-green-500 flex-shrink-0 transition-colors"
                        title="Resolver alerta"
                      >
                        <Check size={18} />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            <div className="p-4 border-t border-slate-200">
              <div className="flex gap-2">
                <input
                  type="text"
                  value={novoAlertaTexto}
                  onChange={e => setNovoAlertaTexto(e.target.value)}
                  placeholder="Descreva o alerta..."
                  className="flex-1 px-3 py-2 border border-slate-200 rounded-lg text-sm focus:outline-none focus:border-teal-400"
                  onKeyDown={e => { if (e.key === 'Enter' && novoAlertaTexto.trim()) handleAddAlerta(); }}
                />
                <button
                  onClick={handleAddAlerta}
                  disabled={!novoAlertaTexto.trim() || salvandoAlerta}
                  className="bg-teal-600 text-white px-4 py-2 rounded-lg text-sm font-bold hover:bg-teal-700 disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                >
                  Adicionar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {modalDesignarLeitos.isOpen && (
        <ModalPortal>
          <ModalDesignarLeitos
            isOpen={modalDesignarLeitos.isOpen}
            onClose={() => setModalDesignarLeitos({ isOpen: false })}
            // Leito 11 é de testes: fica fora da designação.
            // O array tem 11 posições (índices 0..10); o índice 10 é o leito 11.
            totalLeitos={patients.filter((_, i) => i !== 10).length}
            userProfile={userProfile}
          />
        </ModalPortal>
      )}

      {/* Input de arquivo SEMPRE montado — fora do dropdown, para o onChange nunca se perder */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="application/pdf"
        className="hidden"
        onChange={handleBulkUpload}
      />      

    </div>
  );
};

export default ModuloUTI;