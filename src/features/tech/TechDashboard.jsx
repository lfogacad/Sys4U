import React, { useState, useEffect, useRef } from 'react';
import { Bone, ShieldAlert, Droplets, UserCheck, Clock, Printer, Scale, X, PlusCircle, HeartPulse, Ambulance,
         Activity, Unlock, Lock, AlertTriangle, CheckCircle, Edit3, Calendar, Coffee, ArrowRight, CheckCircle2,
         ClipboardList, Utensils, ShowerHead, RefreshCw, Smile, ShieldPlus, Bandage, Wind, Package, Trash2,
         FileText, Copy, Syringe, Scissors, Snowflake, TestTube, ChevronDown, ChevronRight } from 'lucide-react';
import { BH_HOURS, BH_GAINS, BH_LOSSES } from '../../constants/clinicalLists';
import { calculateAge, formatDateDDMM, getManausDateStr, safeNumber, getHoraRealKey, } from '../../utils/core';
import { doc, setDoc, updateDoc, getDoc, collection, onSnapshot } from 'firebase/firestore';
import { db } from '../../config/firebase';
import CVCInsercaoModal from './CVCInsercaoModal';
import SVDInsercaoModal from './SVDInsercaoModal';
import { ModalPortal } from '../../components/ModuloUTI';

const TechDashboard = ({
  currentPatient,
  patients,
  activeTab,
  setPatients,
  save,
  isEditable,
  userRole,
  selectedDate,
  setSelectedDate,
  unlockedDates,
  handleUnlockHistoricalBH,
  handleLockHistoricalBH,  
  displayedBH,
  bhTotals,
  isBHReadOnly,
  handlePrintBH,
  handleAutoCalcInsensible,
  updateBH,
  updateNested,
  setCurrentNoraHour,
  setCurrentNoraRate,
  setShowNoraModal,
  saveBHCell,
  handleBlurSave,
  auditarEscrita,
}) => {

  const [showUnlockModal, setShowUnlockModal] = useState(false);
  const [unlockReason, setUnlockReason] = useState("");
  const [registrosOpen, setRegistrosOpen] = useState(false);
  const [showCVCModal, setShowCVCModal] = useState(false);
  const [showSVDModal, setShowSVDModal] = useState(false);
  const [listaProfissionais, setListaProfissionais] = useState([]);

  const [showRegistrosTech, setShowRegistrosTech] = useState(false);

  // Modal de HGT < 80 — correção com GH50%
  const [modalHGT, setModalHGT] = useState(null);
  const [correcaoGH50, setCorrecaoGH50] = useState(null);
  const [salvandoHGT, setSalvandoHGT] = useState(false);
  const ultimoHGTChecked = useRef('');

    // Estado local do campo de anotações (digitação instantânea, sem depender do servidor)
  const [anotacoesLocal, setAnotacoesLocal] = useState(currentPatient.enfermagem?.anotacoes_tech || "");
  const anotacoesTimer = useRef(null);
  const anotacoesPacienteRef = useRef(currentPatient?.id || currentPatient?.leito || null);

  // Alerta de Bexigoma — padrão de retenção urinária
  const [alertaBexigoma, setAlertaBexigoma] = useState(null);
  const [bexigomaDismissed, setBexigomaDismissed] = useState(null);

  const canAccessRegistros = ['Téc. em Enf.', 'Desenvolvedor'].includes(userRole);
  
  const [confirmarCalafrios, setConfirmarCalafrios] = useState(false);

  // =========================================================================
  // FUNÇÃO AUXILIAR: ARREDONDA A HORA ATUAL PARA 00, 15, 30 OU 45
  // =========================================================================
  const getHoraAtualArredondada = () => {
    const agora = new Date();
    let horas = agora.getHours();
    let minutos = agora.getMinutes();

    const resto = minutos % 15;
    if (resto < 8) {
      minutos -= resto; // Arredonda para baixo
    } else {
      minutos += (15 - resto); // Arredonda para cima
    }

    if (minutos === 60) {
      minutos = 0;
      horas = (horas + 1) % 24;
    }

    return `${String(horas).padStart(2, '0')}:${String(minutos).padStart(2, '0')}`;
  };

  // Exclusão genérica — TechDashboard usa clone + save(), não updateNested
  const excluirRegistroTecnico = (fonte, id, indiceFallback) => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));
    if (!p.enfermagem || !Array.isArray(p.enfermagem[fonte])) return;

    const lista = p.enfermagem[fonte];
    p.enfermagem[fonte] = id
      ? lista.filter(r => r.id !== id)
      : lista.filter((_, i) => i !== indiceFallback);

    up[activeTab] = p;
    setPatients(up);
    save(up[activeTab], `Enfermagem: EXCLUIU registro de ${fonte}`);
  };

  // =========================================================================
  // ESTADOS E FUNÇÕES DO MODAL DE DIETA VO
  // =========================================================================
  const [modalDieta, setModalDieta] = useState({
    isOpen: false,
    step: 1,
    horario: "", // NOVO: Horário da oferta
    refeicao: "", // NOVO: Tipo de refeição
    tipos: { solida: false, liquida: false },
    consumo: { solida: null, liquida: null } 
  });

  const salvarDietaVO = () => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));

    if (!p.enfermagem) p.enfermagem = {};
    if (!p.enfermagem.historico_dieta_vo) p.enfermagem.historico_dieta_vo = [];

    // Cria o registro com a data exata do clique, mas salva o horário e tipo informados
    const novoRegistro = {
      id: `dieta_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dataHoraRegistro: new Date().toISOString(),
      horario: modalDieta.horario,               // ← novo, compatível com addEvent
      horarioRefeicao: modalDieta.horario,       // ← mantido para registros antigos/histórico
      tipoRefeicao: modalDieta.refeicao,
      tiposOferecidos: modalDieta.tipos,
      consumo: modalDieta.consumo
    };

    p.enfermagem.historico_dieta_vo.push(novoRegistro);

    up[activeTab] = p;
    setPatients(up);
    save(up[activeTab], `Enfermagem: Registrou Dieta VO (${modalDieta.refeicao})`);
    
    // Fecha o modal e reseta
    setModalDieta({ isOpen: false, step: 1, horario: "", refeicao: "", tipos: { solida: false, liquida: false }, consumo: { solida: null, liquida: null } });
  };

  // =========================================================================
  // ESTADOS E FUNÇÕES DO MODAL DE BANHO
  // =========================================================================
  const [modalBanho, setModalBanho] = useState({
    isOpen: false,
    horario: "",
    tipo: ""
  });

  const salvarBanho = () => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));

    if (!p.enfermagem) p.enfermagem = {};
    if (!p.enfermagem.historico_banho) p.enfermagem.historico_banho = [];

    const novoRegistro = {
      id: `banho_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dataHoraRegistro: new Date().toISOString(),
      horario: modalBanho.horario,
      tipo: modalBanho.tipo
    };

    p.enfermagem.historico_banho.push(novoRegistro);

    up[activeTab] = p;
    setPatients(up);
    save(up[activeTab], `Enfermagem: Registrou Banho (${modalBanho.tipo})`);
    
    setModalBanho({ isOpen: false, horario: "", tipo: "" });
  };

  // =========================================================================
  // ESTADOS E FUNÇÕES DO MODAL DE DECÚBITO
  // =========================================================================
  const [modalDecubito, setModalDecubito] = useState({
    isOpen: false,
    horario: "",
    posicao: ""
  });

  const salvarDecubito = () => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));

    if (!p.enfermagem) p.enfermagem = {};
    if (!p.enfermagem.historico_decubito) p.enfermagem.historico_decubito = [];

    const novoRegistro = {
      id: `decubito_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dataHoraRegistro: new Date().toISOString(),
      horario: modalDecubito.horario,
      posicao: modalDecubito.posicao
    };

    p.enfermagem.historico_decubito.push(novoRegistro);

    up[activeTab] = p;
    setPatients(up);
    save(up[activeTab], `Enfermagem: Mudança de Decúbito (${modalDecubito.posicao})`);
    
    setModalDecubito({ isOpen: false, horario: "", posicao: "" });
  };

  // =========================================================================
  // ESTADOS E FUNÇÕES DOS MODAIS DE HIGIENE (ORAL E ÍNTIMA) E RAIO-X
  // =========================================================================
  const [modalHigieneOral, setModalHigieneOral] = useState({ isOpen: false, horario: "" });
  const [modalHigieneIntima, setModalHigieneIntima] = useState({ isOpen: false, horario: "" });
  const [modalRaioX, setModalRaioX] = useState({ isOpen: false, horario: "" });

  const salvarHigieneOral = () => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));

    if (!p.enfermagem) p.enfermagem = {};
    if (!p.enfermagem.historico_higiene_oral) p.enfermagem.historico_higiene_oral = [];

    p.enfermagem.historico_higiene_oral.push({
      id: `higieneoral_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dataHoraRegistro: new Date().toISOString(),
      horario: modalHigieneOral.horario
    });

    up[activeTab] = p;
    setPatients(up);
    save(up[activeTab], "Enfermagem: Registrou Higiene Oral");
    setModalHigieneOral({ isOpen: false, horario: "" });
  };

  const salvarRaioX = () => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));

    if (!p.enfermagem) p.enfermagem = {};
    if (!p.enfermagem.historico_raio_x) p.enfermagem.historico_raio_x = [];

    p.enfermagem.historico_raio_x.push({
      id: `raiox_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dataHoraRegistro: new Date().toISOString(),
      horario: modalRaioX.horario
    });

    up[activeTab] = p;
    setPatients(up);
    save(up[activeTab], "Enfermagem: Registrou Raio-X");
    setModalRaioX({ isOpen: false, horario: "" });
  };

  const salvarHigieneIntima = () => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));

    if (!p.enfermagem) p.enfermagem = {};
    if (!p.enfermagem.historico_higiene_intima) p.enfermagem.historico_higiene_intima = [];

    p.enfermagem.historico_higiene_intima.push({
      id: `higieneintima_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dataHoraRegistro: new Date().toISOString(),
      horario: modalHigieneIntima.horario
    });

    up[activeTab] = p;
    setPatients(up);
    save(up[activeTab], "Enfermagem: Registrou Higiene Íntima");
    setModalHigieneIntima({ isOpen: false, horario: "" });
  };

  // =========================================================================
  // ESTADOS E FUNÇÕES DO MODAL DE ASPIRAÇÃO VAS
  // =========================================================================
  const [modalAspiracao, setModalAspiracao] = useState({
    isOpen: false,
    horario: "",
    quantidade: "",
    caracteristica: ""
  });

  const salvarAspiracao = () => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));

    if (!p.enfermagem) p.enfermagem = {};
    if (!p.enfermagem.historico_aspiracao_vas) p.enfermagem.historico_aspiracao_vas = [];

    p.enfermagem.historico_aspiracao_vas.push({
      id: `aspiracao_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dataHoraRegistro: new Date().toISOString(),
      horario: modalAspiracao.horario,
      quantidade: modalAspiracao.quantidade,
      caracteristica: modalAspiracao.caracteristica
    });

    up[activeTab] = p;
    setPatients(up);
    save(up[activeTab], `Enfermagem: Registrou Aspiração VAS (${modalAspiracao.quantidade}, ${modalAspiracao.caracteristica})`);
    
    setModalAspiracao({ isOpen: false, horario: "", quantidade: "", caracteristica: "" });
  };

  // =========================================================================
  // ESTADOS E FUNÇÕES DO MODAL DE TROCA DE FRALDA
  // =========================================================================
  const [modalFralda, setModalFralda] = useState({
    isOpen: false,
    horario: "",
    evacuacao: null, // null, "Sim", "Não"
    diarreica: false,
    quantidade: "" // NOVO: Quantificação da evacuação (+, ++, +++, ++++)
  });

const salvarFralda = () => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));

    if (!p.enfermagem) p.enfermagem = {};
    if (!p.enfermagem.historico_fralda) p.enfermagem.historico_fralda = [];

    // 1. Salva no histórico individual da fralda
    p.enfermagem.historico_fralda.push({
      id: `fralda_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dataHoraRegistro: new Date().toISOString(),
      horario: modalFralda.horario,
      evacuacao: modalFralda.evacuacao,
      diarreica: modalFralda.evacuacao === "Sim" ? modalFralda.diarreica : false,
      quantidade: modalFralda.evacuacao === "Sim" ? modalFralda.quantidade : ""
    });

    // =========================================================================
    // 2. INTEGRAÇÃO AUTOMÁTICA COM O BALANÇO HÍDRICO (BH)
    // =========================================================================
    if (modalFralda.evacuacao === "Sim" && modalFralda.horario) {
      // Pega a hora e os minutos digitados
      const [horaStr, minStr] = modalFralda.horario.split(':');
      let hora = parseInt(horaStr, 10);
      const min = parseInt(minStr, 10);
      
      // Arredonda para a hora mais próxima (ex: 14:35 vira 15h, 14:20 vira 14h)
      if (min >= 30) {
        hora = (hora + 1) % 24;
      }
      
      // 🔥 A GRANDE MUDANÇA ESTÁ AQUI: formato "HH:00" em vez de "HHh"
      const horaBH = `${String(hora).padStart(2, '0')}:00`;

      // Garante que a estrutura do BH existe para não quebrar a tela
      if (!p.bh) p.bh = { date: getManausDateStr(), inputs: {}, losses: {}, vitals: {} };
      if (!p.bh.losses) p.bh.losses = {};
      if (!p.bh.losses[horaBH]) p.bh.losses[horaBH] = {};

      // Injeta a quantidade (+, ++, etc) na linha "Evacuação"
      p.bh.losses[horaBH]["Evacuação"] = modalFralda.quantidade;

      // Se for diarreica, injeta o "S" na linha "Diarreia"
      if (modalFralda.diarreica) {
        p.bh.losses[horaBH]["Diarreia"] = "S";
      }
    }

    up[activeTab] = p;
    setPatients(up);
    
    // 3. Gera o Log de Auditoria
    let logMsg = `Enfermagem: Registrou Troca de Fralda`;
    if (modalFralda.evacuacao === "Sim") {
      logMsg += ` (Evacuação: Sim [${modalFralda.quantidade}]${modalFralda.diarreica ? ' - Diarreica' : ''})`;
    } else {
      logMsg += ` (Apenas Diurese/Seca)`;
    }
    
    save(up[activeTab], logMsg);
    
    // 4. Reseta e fecha o modal
    setModalFralda({ isOpen: false, horario: "", evacuacao: null, diarreica: false, quantidade: "" });
  };

  // =========================================================================
  // ESTADOS, OPÇÕES E FUNÇÕES DO MODAL DE CURATIVO
  // =========================================================================
  const [modalCurativo, setModalCurativo] = useState({
    isOpen: false,
    horario: "",
    tipo: "",
    localizacao: ""
  });

  const OPCOES_CURATIVO = {
    "Acesso Periférico": ["MSD", "MSE", "MID", "MIE", "Jugular Externa D", "Jugular Externa E"],
    "Acesso Central": ["Subclávia D", "Subclávia E", "Jugular Interna D", "Jugular Interna E", "Femoral D", "Femoral E", "PICC MSD", "PICC MSE"],
    "Catéter de HD": ["Subclávia D", "Subclávia E", "Jugular Interna D", "Jugular Interna E", "Femoral D", "Femoral E"],
    "Dreno de Tórax": ["Hemitórax Direito", "Hemitórax Esquerdo", "Mediastino"],
    "Dreno Abdominal": ["Flanco Direito", "Flanco Esquerdo", "Fossa Ilíaca Direita", "Fossa Ilíaca Esquerda", "Pélvico", "Epigástrio"],
    "Ferida Operatória": ["Abdominal", "Torácica", "Craniana", "Cervical", "MMSS", "MMII", "Outro"],
    "TQT": ["TQT"],
    "Úlcera por Pressão": ["Sacral", "Calcâneo D", "Calcâneo E", "Isquiática D", "Isquiática E", "Trocantérica D", "Trocantérica E", "Occipital"]
  };

  const salvarCurativo = () => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));

    if (!p.enfermagem) p.enfermagem = {};
    if (!p.enfermagem.historico_curativo) p.enfermagem.historico_curativo = [];

    p.enfermagem.historico_curativo.push({
      id: `curativo_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dataHoraRegistro: new Date().toISOString(),
      horario: modalCurativo.horario,
      tipo: modalCurativo.tipo,
      localizacao: modalCurativo.localizacao
    });

    up[activeTab] = p;
    setPatients(up);
    save(up[activeTab], `Enfermagem: Registrou Curativo (${modalCurativo.tipo} - ${modalCurativo.localizacao})`);
    
    setModalCurativo({ isOpen: false, horario: "", tipo: "", localizacao: "" });
  }

  // 
  // ESTADOS E FUNÇÕES DOS NOVOS MODAIS (ACESSO, TRICOTOMIA, CRIO E INSULINA)
  // 
  const [modalAcesso, setModalAcesso] = useState({ isOpen: false, horario: "", local: "", calibre: "" });
  const [modalTricotomia, setModalTricotomia] = useState({ isOpen: false, horario: "", locais: [] });
  const [modalCrioterapia, setModalCrioterapia] = useState({ isOpen: false, horario: "" });
  const [modalInsulina, setModalInsulina] = useState({ isOpen: false, horario: "", tipo: "", dose: "" });

  const salvarAcesso = () => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));
    if (!p.enfermagem) p.enfermagem = {};
    if (!p.enfermagem.historico_acesso) p.enfermagem.historico_acesso = [];

    // 1. Salva no histórico do botão
    p.enfermagem.historico_acesso.push({
      id: `acesso_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dataHoraRegistro: new Date().toISOString(),
      horario: modalAcesso.horario,
      local: modalAcesso.local,
      calibre: modalAcesso.calibre
    });

    // 🔥 2. INTEGRAÇÃO: Atualiza o painel da enfermagem automaticamente
    p.enfermagem.avpLocal = modalAcesso.local;
    // Pega a data de hoje no formato YYYY-MM-DD para o input type="date"
    p.enfermagem.avpData = getManausDateStr();

    up[activeTab] = p;
    setPatients(up);
    save(up[activeTab], `Enfermagem: Registrou Acesso Periférico (${modalAcesso.calibre} em ${modalAcesso.local})`);
    setModalAcesso({ isOpen: false, horario: "", local: "", calibre: "" });
  };

  const salvarTricotomia = () => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));
    if (!p.enfermagem) p.enfermagem = {};
    if (!p.enfermagem.historico_tricotomia) p.enfermagem.historico_tricotomia = [];

    const locais = modalTricotomia.locais;
    const locaisTexto = locais.join(', ');

    // UM registro só, com todas as áreas unidas na mesma linha
    p.enfermagem.historico_tricotomia.push({
      id: `tricotomia_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dataHoraRegistro: new Date().toISOString(),
      horario: modalTricotomia.horario,
      local: locaisTexto
    });

    up[activeTab] = p;
    setPatients(up);
    save(up[activeTab], `Enfermagem: Registrou Tricotomia (${locaisTexto})`);
    setModalTricotomia({ isOpen: false, horario: "", locais: [] });
  };

  const salvarCrioterapia = () => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));
    if (!p.enfermagem) p.enfermagem = {};
    if (!p.enfermagem.historico_crioterapia) p.enfermagem.historico_crioterapia = [];

    p.enfermagem.historico_crioterapia.push({
      id: `crioterapia_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dataHoraRegistro: new Date().toISOString(),
      horario: modalCrioterapia.horario
    });

    up[activeTab] = p;
    setPatients(up);
    save(up[activeTab], `Enfermagem: Registrou Crioterapia`);
    setModalCrioterapia({ isOpen: false, horario: "" });
  };

  const salvarInsulina = () => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));
    if (!p.enfermagem) p.enfermagem = {};
    if (!p.enfermagem.historico_insulina) p.enfermagem.historico_insulina = [];

    // 1. Salva no histórico do botão
    p.enfermagem.historico_insulina.push({
      id: `insulina_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dataHoraRegistro: new Date().toISOString(),
      horario: modalInsulina.horario,
      tipo: modalInsulina.tipo,
      dose: modalInsulina.dose
    });

    // 2. INTEGRAÇÃO AUTOMÁTICA COM O BALANÇO HÍDRICO (SINAIS VITAIS)
    if (modalInsulina.horario && modalInsulina.tipo && modalInsulina.dose) {
      const [horaStr, minStr] = modalInsulina.horario.split(':');
      let hora = parseInt(horaStr, 10);
      const min = parseInt(minStr, 10);
      
      if (min >= 30) {
        hora = (hora + 1) % 24;
      }
      
      // 🔥 A GRANDE MUDANÇA ESTÁ AQUI: formato "HH:00" em vez de "HHh"
      const horaBH = `${String(hora).padStart(2, '0')}:00`;

      if (!p.bh) p.bh = { date: getManausDateStr(), inputs: {}, losses: {}, vitals: {} };
      if (!p.bh.vitals) p.bh.vitals = {};
      if (!p.bh.vitals[horaBH]) p.bh.vitals[horaBH] = {};

      // Mapeia o tipo para o código usado no BH: NPH→N, Regular→R, Ultrarrápida→U, Prolongada→P
      const sufixos = { NPH: 'N', Regular: 'R', Ultrarrápida: 'U', Prolongada: 'P' };
      const sufixo = sufixos[modalInsulina.tipo] || 'R';
      const novoRegistro = `${modalInsulina.dose}${sufixo}`;

      const registroAtual = p.bh.vitals[horaBH]["Insulina"] || "";

      if (registroAtual) {
        p.bh.vitals[horaBH]["Insulina"] = `${registroAtual}/${novoRegistro}`;
      } else {
        p.bh.vitals[horaBH]["Insulina"] = novoRegistro;
      }
    }

    up[activeTab] = p;
    setPatients(up);
    
    save(up[activeTab], `Enfermagem: Registrou Insulina (${modalInsulina.tipo} - ${modalInsulina.dose} UI)`);
    setModalInsulina({ isOpen: false, horario: "", tipo: "", dose: "" });
  };

  // =========================================================================
  // ESTADOS, FUNÇÕES DO MODAL DE RCP
  // =========================================================================    
    const [modalRCPTecnico, setModalRCPTecnico] = useState({
    isOpen: false,
    horarioPCR: '',
    tempoRCP: '',
    desfecho: '',
  });

  const salvarRCPTecnico = () => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));

    if (!p.enfermagem) p.enfermagem = {};
    if (!p.enfermagem.historico_rcp_pcr) p.enfermagem.historico_rcp_pcr = [];

    const novoRegistro = {
      id: `rcp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      dataHoraRegistro: new Date().toISOString(),
      horarioPCR: modalRCPTecnico.horarioPCR,
      tempoRCP: modalRCPTecnico.tempoRCP,
      desfecho: modalRCPTecnico.desfecho,
    };

    p.enfermagem.historico_rcp_pcr.push(novoRegistro);

    up[activeTab] = p;
    setPatients(up);
    save(up[activeTab], `Enfermagem: Registrou RCP/PCR (${modalRCPTecnico.desfecho})`);

    setModalRCPTecnico({ isOpen: false, horarioPCR: '', tempoRCP: '', desfecho: '' });
  };

  // =========================================================================
  // ESTADOS, FUNÇÕES DO MODAL DE SAIDA PARA PROCEDIMENTO
  // =========================================================================      
  const [modalSaidaProcedimento, setModalSaidaProcedimento] = useState({
    isOpen: false,
    data: '',               // vem do input date (AAAA-MM-DD), convertido para DD/MM/AAAA ao salvar
    horarioSaida: '',
    horarioChegada: '',
    procedimento: '',
    procedimentoOutro: '',
    equipe: '',             // 'Transporte Sanitário - USB' ou 'SAMU - USA'
    observacao: ''
  });

  const salvarSaidaProcedimento = () => {
    if (!modalSaidaProcedimento.horarioSaida || !modalSaidaProcedimento.procedimento) return;

    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));

    if (!p.enfermagem) p.enfermagem = {};
    if (!p.enfermagem.historicoSaidaProcedimento) p.enfermagem.historicoSaidaProcedimento = [];

    // Data no formato DD/MM/AAAA — MESMO padrão do nursingdashboard (coleção compartilhada)
    const agora = new Date();
    let dataRegistro = modalSaidaProcedimento.data || `${String(agora.getDate()).padStart(2, '0')}/${String(agora.getMonth() + 1).padStart(2, '0')}/${agora.getFullYear()}`;
    if (/^\d{4}-\d{2}-\d{2}$/.test(dataRegistro)) {
      const [a, m, d] = dataRegistro.split('-');
      dataRegistro = `${d}/${m}/${a}`;
    }

    const procedimentoFinal = modalSaidaProcedimento.procedimento === 'Outro'
      ? (modalSaidaProcedimento.procedimentoOutro || 'Outro')
      : modalSaidaProcedimento.procedimento;

    const registro = {
      id: `saida_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
      tipo: 'SaidaProcedimento',
      data: dataRegistro,
      horarioSaida: modalSaidaProcedimento.horarioSaida,
      horarioChegada: modalSaidaProcedimento.horarioChegada || '',
      procedimento: procedimentoFinal,
      equipe: modalSaidaProcedimento.equipe || '',
      observacao: modalSaidaProcedimento.observacao || '',
      registradoEm: new Date().toISOString()
    };

    p.enfermagem.historicoSaidaProcedimento.push(registro);
    up[activeTab] = p;
    setPatients(up);
    save(up[activeTab], `Enfermagem: Saída para procedimento (${procedimentoFinal}) às ${modalSaidaProcedimento.horarioSaida}`);

    setModalSaidaProcedimento({ isOpen: false, data: '', horarioSaida: '', horarioChegada: '', procedimento: '', procedimentoOutro: '', equipe: '', observacao: '' });
  };

  const reportarCalafrios = () => {
    const hoje = getManausDateStr();
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));

    // Garante que o bloco de BH de hoje exista na RAIZ e marca calafrios
    if (!p.bh || typeof p.bh !== 'object') p.bh = {};
    p.bh.date = hoje;
    p.bh.calafrios = true;

    up[activeTab] = p;
    setPatients(up);
    save(up[activeTab], "Enfermagem: Reportou calafrios no dia de hoje");
    setConfirmarCalafrios(false);
    alert("Calafrio reportado com sucesso!");
  };

  // =========================================================================
  // ESTADOS E FUNÇÕES DO RELATÓRIO DE ENFERMAGEM
  // =========================================================================
  const [modalRelatorio, setModalRelatorio] = useState({ isOpen: false, texto: "" });

    const gerarRelatorioEnfermagem = () => {
    const enf = currentPatient.enfermagem || {};
    let eventos = [];

    // ==============================================================
    // DATA-BASE DO PLANTÃO (fuso Manaus, UTC-4 — sem horário de verão)
    // Plantão: 07h de hoje → 06h59 de amanhã.
    // GUARD: se a geração ocorrer ANTES das 07h de Manaus, o plantão
    // vigente ainda é o que começou ONTEM (ex.: relatório às 03h do dia
    // 04/10 ainda é do plantão do dia 03/10). Por isso recuamos a data.
    // ==============================================================
    const agoraManaus = new Date(Date.now() - 4 * 3600 * 1000); // relógio "virtual" em UTC-4
    let dataHoje = getManausDateStr();
    if (agoraManaus.getUTCHours() < 7) {
      const ontem = new Date(agoraManaus);
      ontem.setUTCDate(ontem.getUTCDate() - 1);
      dataHoje = `${ontem.getUTCFullYear()}-${String(ontem.getUTCMonth() + 1).padStart(2, '0')}-${String(ontem.getUTCDate()).padStart(2, '0')}`;
    }

    // ==============================================================
    // JANELA DO PLANTÃO: 07:00 de HOJE até 07:00 de AMANHÃ (Manaus/UTC-4)
    // 07:00 em Manaus = 11:00 UTC. Usar Date.UTC evita depender do fuso do servidor.
    // ==============================================================
    const [ano, mes, dia] = dataHoje.split('-').map(Number);
    const inicioPlantao = new Date(Date.UTC(ano, mes - 1, dia, 11, 0, 0));       // hoje 07:00 Manaus
    const fimPlantao    = new Date(Date.UTC(ano, mes - 1, dia + 1, 11, 0, 0));   // amanhã 07:00 Manaus (exclusivo)

    // Converte data (e hora opcional) do fuso Manaus para um Date absoluto.
    // Aceita "AAAA-MM-DD", "DD/MM/AAAA", com hora "HH:mm" separada ou "AAAA-MM-DDTHH:mm".
    const parseManaus = (dataStr, horaStr = "00:00") => {
      if (!dataStr) return null;
      let d = dataStr;
      let h = horaStr;
      if (String(dataStr).includes('T') || (String(dataStr).includes(' ') && !horaStr)) {
        const partes = String(dataStr).split(/[T ]/);
        d = partes[0];
        if (partes[1]) h = partes[1].slice(0, 5);
      }
      const br = String(d).match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
      if (br) d = `${br[3]}-${br[2]}-${br[1]}`;
      const m = String(d).match(/^(\d{4})-(\d{2})-(\d{2})$/);
      if (!m) return null;
      const [hh, mm] = String(h).split(':').map(Number);
      // Manaus é UTC-4: hora local + 4h = UTC
      return new Date(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]), (hh || 0) + 4, mm || 0));
    };

    // true se o registro caiu dentro da janela 07h de hoje → 07h de amanhã (Manaus)
    const dentroDoPlantao = (dataHoraRegistro) => {
      if (!dataHoraRegistro) return false;
      let dt;
      if (dataHoraRegistro instanceof Date) dt = dataHoraRegistro;
      else if (String(dataHoraRegistro).endsWith('Z')) dt = new Date(dataHoraRegistro); // já é instante absoluto
      else dt = parseManaus(dataHoraRegistro);
      if (!dt || isNaN(dt)) return false;
      return dt >= inicioPlantao && dt < fimPlantao;
    };

    // Função auxiliar para os modais
    const addEvent = (historico, formatador) => {
      if (Array.isArray(historico)) {
        historico.forEach(item => {
          if (item.horario && dentroDoPlantao(item.dataHoraRegistro)) {
            eventos.push({ horario: item.horario, texto: formatador(item) });
          }
        });
      }
    };

    // Extraindo dados dos modais
    // ==============================================================
    // DIETA VO — registro do modal de consumo oral
    // ATENÇÃO: o modal grava 'horarioRefeicao' (não 'horario'), então
    // este bloco NÃO usa addEvent (que filtra por item.horario).
    // ==============================================================
    if (Array.isArray(enf.historico_dieta_vo)) {
      const descreverConsumo = (pct) => {
        if (pct === null || pct === undefined) return null;
        const n = Number(pct);
        if (isNaN(n)) return null;
        if (n === 100) return "aceitou integralmente (sem sobras)";
        if (n === 75) return "aceitou 75% (sobra de 1/4)";
        if (n === 50) return "aceitou 50% (sobra de metade)";
        if (n === 25) return "aceitou 25% (sobra de 3/4)";
        if (n === 0) return "recusou integralmente";
        return `aceitou ${n}%`;
      };

      enf.historico_dieta_vo.forEach((i) => {
        if (!dentroDoPlantao(i.dataHoraRegistro)) return;

        const horario = i.horarioRefeicao || i.horario || "";
        if (!horario) return;

        const partes = [];
        if (i.tiposOferecidos?.solida) {
          const d = descreverConsumo(i.consumo?.solida);
          if (d) partes.push(`sólida ${d}`);
        }
        if (i.tiposOferecidos?.liquida) {
          const d = descreverConsumo(i.consumo?.liquida);
          if (d) partes.push(`líquida ${d}`);
        }

        const refeicao = i.tipoRefeicao || "refeição";
        let txt = `Dieta VO — ${refeicao}`;
        if (partes.length === 0) {
          txt += `: oferta registrada sem avaliação de consumo.`;
        } else {
          txt += `: ${partes.join("; ")}.`;
        }

        eventos.push({ horario, texto: txt });
      });
    }
    addEvent(enf.historico_banho, (i) => `Banho: ${i.tipo}.`);
    addEvent(enf.historico_decubito, (i) => `Mudança de Decúbito: ${i.posicao}.`);
    addEvent(enf.historico_higiene_oral, () => `Higiene Oral realizada.`);
    addEvent(enf.historico_higiene_intima, () => `Higiene Íntima realizada.`);
    addEvent(enf.historico_curativo, (i) => `Troca/Avaliação de Curativo: ${i.tipo} (${i.localizacao}).`);
    addEvent(enf.historico_aspiracao_vas, (i) => `Aspiração VAS: Secreção ${i.quantidade.toLowerCase()}, aspecto ${i.caracteristica.toLowerCase()}.`);
    addEvent(enf.historico_fralda, (i) => {
      let txt = `Troca de Fralda.`;
      if (i.evacuacao === "Sim") {
        txt += ` Evacuação: Sim [${i.quantidade}]`;
        if (i.diarreica) txt += ` (Fezes Diarreicas).`;
        else txt += `.`;
      } else {
        txt += ` Apenas diurese/seca.`;
      }
      return txt;
    });
    addEvent(enf.historico_acesso, (i) => `Acesso Periférico: ${i.calibre} em ${i.local}.`);
    addEvent(enf.historico_raio_x, () => `Raio-X realizado.`);
    addEvent(enf.historico_tricotomia, (i) => `Tricotomia: ${i.local}.`);
    addEvent(enf.historico_crioterapia, () => `Crioterapia realizada.`);
    addEvent(enf.historico_insulina, (i) => `Insulina: ${i.tipo} - ${i.dose} UI.`);
    // Saída para Procedimento (coleção compartilhada com nursing — data DD/MM/AAAA)
    if (Array.isArray(enf.historicoSaidaProcedimento)) {
      enf.historicoSaidaProcedimento.forEach(item => {
        if (!item.data || !item.horarioSaida) return;
        const dtProc = parseManaus(item.data, item.horarioSaida);
        if (!dtProc || dtProc < inicioPlantao || dtProc >= fimPlantao) return;
        let txt = `Saída para procedimento: ${item.procedimento} (saída ${item.horarioSaida}`;
        if (item.horarioChegada) txt += `, chegada ${item.horarioChegada}`;
        txt += `)`;
        if (item.equipe) txt += `. Transporte: ${item.equipe}`;
        if (item.observacao) txt += `. ${item.observacao}`;
        eventos.push({ horario: item.horarioSaida, texto: txt });
      });
    }   
    // CVC (registro usa 'data' e 'horario', não 'dataHoraRegistro')
    if (Array.isArray(enf.historicoCVC)) {
      enf.historicoCVC.forEach(item => {
        if (!item.data || !item.horario) return;
        const dtCVC = parseManaus(item.data, item.horario);
        if (!dtCVC || dtCVC < inicioPlantao || dtCVC >= fimPlantao) return;
        const localCVC = item.localInserção || item.localInsercao || 'local não informado';
        eventos.push({ horario: item.horario, texto: `Inserção de CVC em ${localCVC}.` });
      });
    }
    // SVD (registro usa 'data' e 'horario', não 'dataHoraRegistro')
    if (Array.isArray(enf.historicoSVD)) {
      enf.historicoSVD.forEach(item => {
        if (!item.data || !item.horario) return;
        const dtSVD = parseManaus(item.data, item.horario);
        if (!dtSVD || dtSVD < inicioPlantao || dtSVD >= fimPlantao) return;
        eventos.push({ horario: item.horario, texto: `Sondagem vesical de demora realizada${item.indicacao ? ` (${item.indicacao})` : ''}.` });
      });
    }    
    if (Array.isArray(enf.historico_rcp_pcr)) {
      enf.historico_rcp_pcr.forEach(item => {
        if (item.horarioPCR && dentroDoPlantao(item.dataHoraRegistro)) {
          let txt = `RCP/PCR - Início: ${item.horarioPCR}`;
          if (item.tempoRCP) txt += `, Tempo de RCP: ${item.tempoRCP} min`;
          if (item.desfecho) txt += `, Desfecho: ${item.desfecho}`;
          eventos.push({ horario: item.horarioPCR, texto: txt });
        }
      });
    }

    // 🔥 DIURESE DO BH — JANELA DO PLANTÃO (07h → 06h59 Manaus = 11:00Z → 11:00Z)
    // O BH é guardado por DIA UTC (`bh.date`) e migra p/ `historico_bh` quando o UTC
    // vira 00h. As chaves de hora DENTRO dos maps são corrigidas p/ Manaus (UTC-4).
    // O plantão cruza DOIS dias UTC → lemos os DOIS buckets e filtramos pela hora de Manaus.
    const bh_parts = dataHoje.split('-').map(Number); // [ano, mês, dia] do dia do plantão
    const bh_inicioUTC = new Date(Date.UTC(bh_parts[0], bh_parts[1] - 1, bh_parts[2], 11, 0, 0));   // 07h Manaus
    const bh_fimUTC = new Date(Date.UTC(bh_parts[0], bh_parts[1] - 1, bh_parts[2] + 1, 11, 0, 0)); // 07h Manaus do dia seguinte
    const bh_pad2 = n => String(n).padStart(2, '0');
    const bh_bucketDate = dt => `${dt.getUTCFullYear()}-${bh_pad2(dt.getUTCMonth() + 1)}-${bh_pad2(dt.getUTCDate())}`;

    // Busca o bucket (gains/losses) de uma data UTC — no bh atual ou no historico_bh
    const bh_getBucket = (dataUTC) => {
      if (currentPatient.bh && currentPatient.bh.date === dataUTC) return currentPatient.bh;
      if (Array.isArray(currentPatient.historico_bh)) {
        return currentPatient.historico_bh.find(b => b && b.date === dataUTC) || null;
      }
      return null;
    };

    // "HH:MM" (ou "HHh") é hora de Manaus. Se hora >= 20, o dia de Manaus é o dia UTC - 1.
    const bh_horaParaInstante = (chave, dataUTC) => {
      const mt = String(chave).match(/^(\d{1,2})[:h](\d{0,2})/);
      if (!mt) return null;
      const hora = parseInt(mt[1], 10);
      const min = parseInt(mt[2] || '0', 10) || 0;
      if (isNaN(hora) || hora > 23) return null;
      const base = new Date(dataUTC + 'T00:00:00Z');
      if (hora >= 20) base.setUTCDate(base.getUTCDate() - 1); // Manaus ainda no dia anterior
      return new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth(), base.getUTCDate(), hora + 4, min, 0));
    };

    // Dias UTC que o plantão cruza: o dia do início (11:00Z) e o dia seguinte
    [bh_bucketDate(bh_inicioUTC), bh_bucketDate(new Date(Date.UTC(bh_parts[0], bh_parts[1] - 1, bh_parts[2] + 1, 0, 0, 0)))]
      .forEach(dataUTC => {
        const bucket = bh_getBucket(dataUTC);
        if (!bucket || !bucket.losses) return;
        Object.keys(bucket.losses).forEach(horaBH => {
          const instante = bh_horaParaInstante(horaBH, dataUTC);
          if (!instante || instante < bh_inicioUTC || instante >= bh_fimUTC) return;
          const volumeDiurese = bucket.losses[horaBH]["Diurese"];
          const v = volumeDiurese !== undefined && volumeDiurese !== null ? String(volumeDiurese).trim() : '';
          if (v === "" || v === "-") return; // "-" é placeholder no seu BH
          const horarioEv = horaBH.replace('h', ':00').padStart(5, '0');
          eventos.push({ horario: horarioEv, texto: `Desprezado diurese (${v} ml).` });
        });
      });

    // Ordena todos os eventos de HOJE por horário (do mais cedo pro mais tarde).
    // String(v || '') protege contra evento sem horário — nunca quebra o sort.
    eventos.sort((a, b) => String(a.horario || '').localeCompare(String(b.horario || '')));

    // 🔥 CORREÇÃO: Pega a data da "pasta" do plantão e formata para DD/MM/AAAA
    const dataDoPlantao = selectedDate || dataHoje;
    const dataFormatada = dataDoPlantao.split('-').reverse().join('/');

    // Monta o texto final
    let relatorio = `=== ANOTAÇÃO DE ENFERMAGEM ===\n`;
    relatorio += `Paciente: ${currentPatient.nome}\n`;
    relatorio += `Data do Plantão: ${dataFormatada}\n\n`;

    if (eventos.length > 0) {
      eventos.forEach(ev => {
        relatorio += `[${ev.horario}] ${ev.texto}\n`;
      });
    } else {
      relatorio += `Nenhum procedimento pontual registrado no sistema no dia de hoje.\n`;
    }

    // Adiciona o texto livre do textarea no final
    if (enf.anotacoes_tech && enf.anotacoes_tech.trim() !== "") {
      relatorio += `\n--- OBSERVAÇÕES GERAIS ---\n${enf.anotacoes_tech.trim()}\n`;
    }

    setModalRelatorio({ isOpen: true, texto: relatorio });
  };

  useEffect(() => {
    if (!db) return;
    const unsubscribe = onSnapshot(collection(db, "profissionais"), (snapshot) => {
      const dados = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setListaProfissionais(dados);
    }, (error) => {
      console.error("Erro ao buscar profissionais:", error);
    });
    return () => unsubscribe;
  }, []);

  useEffect(() => {
    if (!canAccessRegistros) return; // só Téc. em Enf. + Desenvolvedor
    const padrao = detectarBexigoma();
    if (!padrao) return;

    // Registro (por paciente) dos horários de diurese que JÁ dispararam o alerta.
    // Sobrevive à troca de aba e ao recarregar.
    const pacienteKey = currentPatient?.id || currentPatient?.leito || 'desconhecido';
    const chave = `bexigoma_alertados_${pacienteKey}`;
    let alertados = [];
    try { alertados = JSON.parse(localStorage.getItem(chave) || '[]'); } catch { alertados = []; }

    // Só abre se ESTA sequência (âncora = horário da diurese) ainda não foi alertada.
    // Reabre apenas quando aparecer OUTRA sequência (outro horário de diurese + 2 zeros).
    if (alertados.includes(padrao.horaDiurese)) return;

    // Marca como alertada e abre uma única vez.
    alertados.push(padrao.horaDiurese);
    localStorage.setItem(chave, JSON.stringify(alertados));
    setAlertaBexigoma(padrao);
  }, [currentPatient?.bh, currentPatient?.bh_previous, canAccessRegistros]);

  useEffect(() => {
    const chave = currentPatient?.id || currentPatient?.leito || null;
    if (chave !== anotacoesPacienteRef.current) {
      anotacoesPacienteRef.current = chave;
      setAnotacoesLocal(currentPatient.enfermagem?.anotacoes_tech || "");
    }
  }, [currentPatient?.id, currentPatient?.leito, currentPatient?.enfermagem?.anotacoes_tech]);
    
  // SISTEMA ANTI-ERRO DE DIGITAÇÃO ===
  const LIMITS = {
    gains: { "Dieta SNE/GTT": { min: 0, max: 900 }, "Água": { min: 0, max: 999 }, "Soro basal": { min: 0, max: 500 }, "Diluição EV": { min: 0, max: 500 }, "Volume": { min: 0, max: 1000 }, "Midazolan": { min: 0, max: 100 }, "Fentanil": { min: 0, max: 100 }, "Noradrenalina": { min: 0, max: 100 }, "Dobutamina": { min: 0, max: 100 }, "Hemocomponentes": { min: 0, max: 500 } },
    losses: { "Diurese": { min: 0, max: 2000 }, "Drenos": { min: 0, max: 5000 }, "SNG/SNE": { min: 0, max: 999 }, "HD": { min: 0, max: 9999 } },
    vitals: { "Temp (ºC)": { min: 20, max: 45 }, "FC (bpm)": { min: 0, max: 350 }, "FR (irpm)": { min: 0, max: 99 }, "PAS": { min: 0, max: 300 }, "PAD": { min: 0, max: 200 }, "PAM": { min: 0, max: 250 }, "SpO2 (%)": { min: 0, max: 100 }, "HGT (mg/dL)": { min: 0, max: 600 } }
  };

  const getLimits = (category, item) => {
    if (!LIMITS[category]) return null;
    const matchedKey = Object.keys(LIMITS[category]).find(k => item.includes(k));
    return matchedKey ? LIMITS[category][matchedKey] : null;
  };

  const handleValidatedChange = (hour, category, item, e) => {
    let val = e.target.value;
    if (val === "") {
      updateBH(hour, category, item, val);
      registrarRascunho(category, hour, item, "");
      return;
    }

    const limits = getLimits(category, item);
    if (limits) {
      if (item !== "HGT (mg/dL)" && item !== "Diurese") {
        if (!/^-?\d*[.,]?\d*$/.test(val)) return;
      }
      const numVal = parseFloat(val.replace(',', '.'));
      if (!isNaN(numVal) && numVal > limits.max) return;
    }

    updateBH(hour, category, item, val);
    registrarRascunho(category, hour, item, val);
  };

  //  ALERTA DE BEXIGOMA  //
  const detectarBexigoma = () => {
    const bhAtual = currentPatient?.bh;
    const bhPrev = currentPatient?.bh_previous;
    if (!bhAtual) return null;

    const horaNum = (h) => parseInt(String(h).split(':')[0], 10);
    const ehMadrugada = (h) => horaNum(h) >= 0 && horaNum(h) <= 6;
    const ehDia = (h) => horaNum(h) >= 7;

    const lerDiurese = (bh, hora) => {
      const v = bh?.losses?.[hora]?.Diurese;
      if (v === undefined || v === null || String(v).trim() === '') return null;
      return { hora, valor: safeNumber(v) };
    };

    // Sequência cronológica: todos os horários do bh_previous + todos do bh atual
    const sequencia = [];
    BH_HOURS.forEach(h => { const d = lerDiurese(bhPrev, h); if (d) sequencia.push({ ...d, fonte: 'prev' }); });
    BH_HOURS.forEach(h => { const d = lerDiurese(bhAtual, h); if (d) sequencia.push({ ...d, fonte: 'atual' }); });

    for (let i = 0; i < sequencia.length - 2; i++) {
      const a = sequencia[i], b = sequencia[i + 1], c = sequencia[i + 2];
      if (a.valor > 0 && b.valor === 0 && c.valor === 0) {
        const tocaBhAtual = [a, b, c].some(x => x.fonte === 'atual');
        const tocaVirada = [a, b, c].some(x => x.fonte === 'prev' && ehMadrugada(x.hora)) &&
                           [a, b, c].some(x => x.fonte === 'atual' && ehDia(x.hora));
        if (tocaBhAtual || tocaVirada) {
          return { horaDiurese: a.hora, horaZero1: b.hora, horaZero2: c.hora };
        }
      }
    }
    return null;
  };

  const fecharAlertaBexigoma = () => {
    setAlertaBexigoma(null);
  };

  const checkMinLimitOnBlur = (hour, category, item, e) => {
    let val = e.target.value;

    if (val === "") {
      updateBH(hour, category, item, "");
      saveBHCell(category, hour, item, "");
      return;
    }

    const numVal = parseFloat(val.replace(',', '.'));
    if (!isNaN(numVal)) {
      const limits = getLimits(category, item);
      if (limits && numVal < limits.min) {
        alert(`ATENÇÃO de SEGURANÇA:\n\nO valor inserido em ${item} é inferior ao mínimo permitido (${limits.min}).\nO dado foi removido para evitar erros no Prontuário.`);
        updateBH(hour, category, item, "");
        saveBHCell(category, hour, item, "");
        limparRascunho(category, hour, item);   // ← descarta o valor inválido
        return;
      }
    }

    if (typeof saveBHCell === 'function') {
      saveBHCell(category, hour, item, val);
    } else {
      console.warn("[saveBHCell] não recebida no TechDashboard — célula não persistida");
      localEditRef.current = false;
    }
  };

  // ── HGT < 80: abre o modal de correção com GH50% ──────────────────────────
  const abrirModalHGTBaixo = (hora, valor) => {
    const dataEvento = displayedBH?.date || selectedDate || getManausDateStr();
    const chave = `${dataEvento}_${hora}_${valor}`;
    if (ultimoHGTChecked.current === chave) return; // já perguntou para esta célula/valor
    ultimoHGTChecked.current = chave;
    setModalHGT({
      hora,
      valor: safeNumber(valor),
      data: dataEvento,                    // data do evento (formato do app)
      dataBR: formatDateDDMM(dataEvento)   // exibição DD-MM-AAAA
    });
    setCorrecaoGH50(null);
  };

  // ── Grava o evento em enfermagem.historico_hgt ────────────────────────────
  const confirmarRegistroHGT = async () => {
    if (!correcaoGH50 || !modalHGT) return;
    setSalvandoHGT(true);
    try {
      const novoRegistro = {
        id: `hgt_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        tipo: 'hgt_baixo',
        valor: modalHGT.valor,
        hora: modalHGT.hora,
        data: modalHGT.data,                        // data do evento
        dataBR: modalHGT.dataBR,                    // DD-MM-AAAA
        corrigidoGH50: correcaoGH50,                // 'S' | 'N'
        registradoPor: userRole || 'Não identificado',
        criadoEm: new Date().toISOString()
      };

      const pacienteAtualizado = {
        ...currentPatient,
        enfermagem: {
          ...(currentPatient.enfermagem || {}),
          historico_hgt: [
            ...(currentPatient.enfermagem?.historico_hgt || []),
            novoRegistro
          ]
        }
      };

      await save(pacienteAtualizado, `HGT < 80 (${modalHGT.valor} mg/dL) em ${modalHGT.dataBR}`);

      setPatients(prev => {
        const copia = [...prev];
        if (copia[activeTab]) copia[activeTab] = pacienteAtualizado;
        return copia;
      });
    } catch (err) {
      console.error('Erro ao registrar HGT < 80:', err);
    } finally {
      setSalvandoHGT(false);
      setModalHGT(null);
    }
  };

  const handleAnotacoesChange = (e) => {
    const v = e.target.value;
    setAnotacoesLocal(v);                       // atualiza a tela na hora (nunca "apaga")
    clearTimeout(anotacoesTimer.current);
    anotacoesTimer.current = setTimeout(() => { // salva 800ms após a última tecla
      updateNested("enfermagem", "anotacoes_tech", v);
    }, 800);
  };

  const handleAnotacoesBlur = () => {
    clearTimeout(anotacoesTimer.current);       // flush imediato ao sair do campo
    updateNested("enfermagem", "anotacoes_tech", anotacoesLocal);
    handleBlurSave("Equipe Técnica: Editou as Anotações Gerais");
  };
    
  // ==============================================================
  // EXTRAÇÃO DE DATAS DISPONÍVEIS DO PACIENTE
  // ==============================================================
  const allBHDates = [];
  if (currentPatient.bh?.date) allBHDates.push(currentPatient.bh.date);
  if (currentPatient.historico_bh && Array.isArray(currentPatient.historico_bh)) {
    currentPatient.historico_bh.forEach(h => {
      if (h.date && !allBHDates.includes(h.date)) allBHDates.push(h.date);
    });
  }
  // Ordena as datas da mais recente para a mais antiga
  allBHDates.sort((a, b) => new Date(b) - new Date(a));

  const isCurrentDay = selectedDate === currentPatient.bh?.date;
  const viewingPreviousBH = !isCurrentDay;

  // ==============================================================
  // GERADOR DE PDF DO BALANÇO HÍDRICO
  // ==============================================================
  const handleCustomPrintBH = () => {
    const printWindow = window.open("", "_blank");
    
    let html = `<html><head><title>Balanço Hídrico - Leito ${currentPatient.leito}</title>
    <style>
      @page { size: A4 portrait; margin: 10mm; }
      body { font-family: Arial, sans-serif; font-size: 8px; margin: 0; padding: 0; color: #000; }
      .header { display: flex; justify-content: space-between; border-bottom: 2px solid black; padding-bottom: 4px; margin-bottom: 8px; font-weight: bold; font-size: 11px; text-transform: uppercase; }
      table { width: 100%; border-collapse: collapse; margin-bottom: 8px; table-layout: fixed; }
      th, td { border: 1px solid #000; padding: 2px 1px; text-align: center; height: 12px; overflow: hidden; white-space: nowrap; font-size: 8px; }
      th { background-color: #eee; font-weight: bold; }
      .col-item { width: 15%; text-align: left; padding-left: 3px; font-weight: bold; }
      .col-hour { width: 3%; }
      .col-total { width: 4.5%; font-weight: bold; background-color: #eee; }
      .row-header { background-color: #ddd; font-weight: bold; text-align: left; padding-left: 5px; font-size: 9px; }
      .summary-container { display: flex; justify-content: space-between; border: 2px solid #000; padding: 6px 15px; font-size: 9px; font-weight: bold; margin-bottom: 12px; background-color: #f9f9f9; border-radius: 4px; }
      .summary-item { text-align: center; }
      .summary-val { font-size: 13px; display: block; margin-top: 3px; }
    </style></head><body>`;

    const age = calculateAge(currentPatient.dataNascimento) || "__";
    // A data impressa é a da ABERTURA do BH, não a do momento da impressão.
    // O BH corrente corre 07:00 → 06:00 do dia seguinte: quem imprime às 03:00
    // do dia 16 deve ver 15. Só cai no relógio se o registro ainda não tem data
    // (BH novo, jamais salvo).
    const dateStr = displayedBH?.date || getManausDateStr();
    
    html += `<div class="header">
      <span>PACIENTE: ${currentPatient.nome?.toUpperCase() || "___________________"}</span>
      <span>IDADE: ${age}a</span>
      <span>LEITO: ${currentPatient.leito}</span>
      <span>DATA: ${formatDateDDMM(dateStr)}</span>
    </div>`;

    // TABELA 1: BALANÇO HÍDRICO
    html += `<table><thead><tr><th class="col-item">ITEM</th>`;
    BH_HOURS.forEach(h => html += `<th class="col-hour">${h.split(":")[0]}</th>`);
    html += `<th class="col-total">TOTAL</th></tr></thead><tbody>`;

    // GANHOS
    html += `<tr><td colspan="26" class="row-header">GANHOS (+)</td></tr>`;
    [...BH_GAINS, ...(displayedBH.customGains || [])].forEach(item => {
        let rowTotal = 0;
        let rowHtml = `<tr><td class="col-item">${item}</td>`;
        BH_HOURS.forEach(h => {
            const val = displayedBH.gains[h]?.[item] || "";
            rowTotal += safeNumber(val);
            rowHtml += `<td>${val}</td>`;
        });
        rowHtml += `<td class="col-total">${rowTotal || ""}</td></tr>`;
        html += rowHtml;
    });

    // PERDAS
    html += `<tr><td colspan="26" class="row-header">PERDAS (-)</td></tr>`;
    [...BH_LOSSES, ...(displayedBH.customLosses || [])].forEach(item => {
        let rowTotal = 0;
        let rowHtml = `<tr><td class="col-item">${item}</td>`;
        BH_HOURS.forEach(h => {
            const val = displayedBH.losses[h]?.[item] || "";
            rowTotal += safeNumber(val);
            rowHtml += `<td>${val}</td>`;
        });
        
        let displayTotal = rowTotal;
        if (item === "Diurese") {
            let totalIrrig = 0;
            if (displayedBH.irrigation) Object.values(displayedBH.irrigation).forEach(v => totalIrrig += safeNumber(v));
            displayTotal = rowTotal - totalIrrig;
        }
        rowHtml += `<td class="col-total">${displayTotal || ""}</td></tr>`;
        html += rowHtml;
    });

    // IRRIGAÇÃO VESICAL
    let irrigTotal = 0;
    let irrigHtml = `<tr><td class="col-item" style="background-color: #fff9c4;">Irrigação Vesical</td>`;
    BH_HOURS.forEach(h => {
        const val = displayedBH.irrigation?.[h] || "";
        irrigTotal += safeNumber(val);
        irrigHtml += `<td style="background-color: #fffde7;">${val}</td>`;
    });
    irrigHtml += `<td class="col-total">${irrigTotal || ""}</td></tr>`;
    html += irrigHtml;
    html += `</tbody></table>`;

    // QUADRO DE RESUMO (TOTAIS)
    let pi = displayedBH.insensibleLoss !== undefined && displayedBH.insensibleLoss !== "" && displayedBH.insensibleLoss !== 0
        ? safeNumber(displayedBH.insensibleLoss)
        : (safeNumber(currentPatient.nutri?.peso) > 0 ? Math.round(safeNumber(currentPatient.nutri?.peso) * 12) : 0);

    const calcTotalPerdas = Math.round(bhTotals.totalLosses || 0);
    const calcDaily = Math.round(bhTotals.dailyBalance || 0);
    const calcAcc = Math.round(bhTotals.accumulated || 0);

    html += `<div class="summary-container">
        <div class="summary-item">TOTAL GANHOS<br><span class="summary-val" style="color: #008000;">+${Math.round(bhTotals.totalGains || 0)}</span></div>
        <div class="summary-item">TOTAL PERDAS (+PI ${pi})<br><span class="summary-val" style="color: #d32f2f;">-${calcTotalPerdas}</span></div>
        <div class="summary-item">BALANÇO 24H<br><span class="summary-val" style="color: ${calcDaily >= 0 ? '#1976d2' : '#f57c00'};">${calcDaily > 0 ? '+' : ''}${calcDaily}</span></div>
        <div class="summary-item">BH ANT.<br><span class="summary-val">${displayedBH.accumulated || 0}</span></div>
        <div class="summary-item">TOTAL ATUAL<br><span class="summary-val">${calcAcc > 0 ? '+' : ''}${calcAcc}</span></div>
    </div>`;

    // TABELA 2: SINAIS VITAIS
    html += `<table><thead><tr><th class="col-item">SINAIS VITAIS</th>`;
    BH_HOURS.forEach(h => html += `<th class="col-hour">${h.split(":")[0]}</th>`);
    html += `</tr></thead><tbody>`;
    
    ["Temp (ºC)", "FC (bpm)", "FR (irpm)", "PAS", "PAD", "PAM", "SpO2 (%)", "HGT (mg/dL)", "Insulina"].forEach(param => {
        html += `<tr><td class="col-item">${param}</td>`;
        BH_HOURS.forEach(h => {
            const val = displayedBH.vitals[h]?.[param] || "";
            html += `<td>${val}</td>`;
        });
        html += `</tr>`;
    });
    html += `</tbody></table>`;

    html += `</body></html>`;
    
    printWindow.document.write(html);
    printWindow.document.close();
    
    setTimeout(() => {
        printWindow.focus();
        printWindow.print();
    }, 250);
  };

  // VARIÁVEIS DE MAPEAMENTO
  const currentGains = [...BH_GAINS, ...(displayedBH?.customGains || [])];
  const currentLosses = [...BH_LOSSES, ...(displayedBH?.customLosses || [])];
  const currentVitals = ["Temp (ºC)", "FC (bpm)", "FR (irpm)", "PAS", "PAD", "PAM", "SpO2 (%)", "HGT (mg/dL)", "Insulina"];
  const numCols = BH_HOURS.length - 1;

  // NAVEGAÇÃO POR TECLADO
  const handleGridKeyDown = (e, gridId, rowIndex, colIndex, maxRow, maxCol) => {
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter"].includes(e.key)) return;
    e.preventDefault();
    let nextRow = rowIndex; let nextCol = colIndex; let targetGrid = gridId;

    if (e.key === "ArrowUp") {
      if (rowIndex > 0) nextRow = rowIndex - 1;
      else {
        if (gridId === "losses") { targetGrid = "gains"; nextRow = currentGains.length - 1; } 
        else if (gridId === "irrig") { targetGrid = "losses"; nextRow = currentLosses.length - 1; }
      }
    }
    if (e.key === "ArrowDown" || e.key === "Enter") {
      if (rowIndex < maxRow) nextRow = rowIndex + 1;
      else {
        if (gridId === "gains") { targetGrid = "losses"; nextRow = 0; } 
        else if (gridId === "losses") { targetGrid = "irrig"; nextRow = 0; }
      }
    }
    if (e.key === "ArrowLeft") nextCol = Math.max(0, colIndex - 1);
    if (e.key === "ArrowRight") nextCol = Math.min(maxCol, colIndex + 1);

    const nextInput = document.querySelector(`input[data-grid="${targetGrid}"][data-row="${nextRow}"][data-col="${nextCol}"]`);
    if (nextInput) { nextInput.focus(); setTimeout(() => nextInput.select(), 10); }
  };

  // ── RASCUNHO LOCAL DAS CÉLULAS DO BH/SSVV (Opção A) ───────────────
  // O input lê do rascunho enquanto o valor não foi confirmado pelo estado.
  // Sem isso, o snapshot que reconstruía a tela apagava o número digitado
  // antes do blur.
  const [bhDraft, setBhDraft] = useState({});
  const bhDraftRef = useRef(bhDraft);
  bhDraftRef.current = bhDraft;
  const saveBHCellRef = useRef(saveBHCell);
  saveBHCellRef.current = saveBHCell;

  const chaveCelula = (categoria, hora, item) =>
    `${currentPatient?.id || currentPatient?.leito || "?"}|${selectedDate || displayedBH?.date || ""}|${categoria}|${hora}|${item || "-"}`;

  const registrarRascunho = (categoria, hora, item, valor) => {
    const k = chaveCelula(categoria, hora, item);
    setBhDraft(prev => ({ ...prev, [k]: { valor, categoria, hora, item } }));
  };

  const limparRascunho = (categoria, hora, item) => {
    const k = chaveCelula(categoria, hora, item);
    setBhDraft(prev => {
      if (!(k in prev)) return prev;
      const next = { ...prev };
      delete next[k];
      return next;
    });
  };

  // Valor que o input exibe: rascunho tem prioridade sobre o dado remoto.
  const valorCelula = (categoria, hora, item, valorServidor) => {
    const d = bhDraft[chaveCelula(categoria, hora, item)];
    if (d === undefined) return valorServidor || "";
    return d.valor;
  };

  // Grava tudo o que está pendente. Recebe o saveBHCell do render correto:
  // no cleanup do efeito de troca de leito, é o closure ANTIGO (leito antigo).
  const flushRascunhos = (fnSave) => {
    const pend = bhDraftRef.current || {};
    const chaves = Object.keys(pend);
    if (chaves.length === 0) return;
    chaves.forEach(k => {
      const d = pend[k];
      if (!d) return;
      if (typeof updateBH === "function") updateBH(d.hora, d.categoria, d.item, d.valor);
      if (typeof fnSave === "function") fnSave(d.categoria, d.hora, d.item, d.valor);
    });
    setBhDraft({});
  };

  // 1) Troca de leito/paciente ou de data → grava o pendente do leito ANTIGO
  useEffect(() => {
    return () => flushRascunhos(saveBHCell);
  }, [currentPatient?.id, selectedDate]);

  // 2) Celular em espera / troca de app / fechar aba
  useEffect(() => {
    const aoSair = () => {
      if (document.visibilityState === "hidden") flushRascunhos(saveBHCellRef.current);
    };
    document.addEventListener("visibilitychange", aoSair);
    window.addEventListener("pagehide", aoSair);
    return () => {
      document.removeEventListener("visibilitychange", aoSair);
      window.removeEventListener("pagehide", aoSair);
    };
  }, []);

  // 3) Descarta o rascunho quando o valor já está no estado (confirmado)
  useEffect(() => {
    if (Object.keys(bhDraft).length === 0) return;
    setBhDraft(prev => {
      let mudou = false;
      const next = { ...prev };
      Object.keys(prev).forEach(k => {
        const d = prev[k];
        if (!d) return;
        const servidor = d.categoria === "irrigation"
          ? displayedBH?.irrigation?.[d.hora]
          : displayedBH?.[d.categoria]?.[d.hora]?.[d.item];
        if (String(servidor ?? "") === String(d.valor ?? "")) {
          delete next[k];
          mudou = true;
        }
      });
      return mudou ? next : prev;
    });
  }, [displayedBH, bhDraft]);

  if (!displayedBH) return <div className="p-8 text-center text-slate-500 font-bold">Carregando Balanço Hídrico...</div>;

  return (
    <div className="space-y-8 animate-fadeIn print:space-y-0 print:m-0 print:p-0 bh-print-container">
      <div id="print-header" className="hidden print:flex w-full justify-between items-center text-xs font-bold border-b-2 border-black pb-2 mb-1 text-black">
        <span className="flex-1">PACIENTE: {currentPatient.nome?.toUpperCase() || "___________"}</span>
        <span className="w-20 text-center">IDADE: {calculateAge(currentPatient.dataNascimento) || "__"}a</span>
        <span className="w-20 text-center">LEITO: {currentPatient.leito}</span>
        <span className="w-24 text-right">DATA: {formatDateDDMM(displayedBH.date || getManausDateStr())}</span>
      </div>

      {/* ============================================================ */}
      {/* BANNERS DE ALERTA E DESTRAVAMENTO DE AUDITORIA               */}
      {/* ============================================================ */}
      
      {/* 1. Aviso de Histórico Bloqueado (Com botão de destravar) */}
      {isBHReadOnly && !isCurrentDay && !unlockedDates?.includes(selectedDate) && (
        <div className="bg-slate-100 border border-slate-300 text-slate-700 p-3 rounded-xl mb-4 text-sm font-bold flex flex-col md:flex-row items-center justify-between gap-3 print:hidden shadow-inner">
          <div className="flex items-center gap-3">
            <Calendar size={20} className="text-slate-500 shrink-0" />
            <span>VISUALIZANDO HISTÓRICO: O Balanço Hídrico de dias anteriores é apenas para leitura e auditoria.</span>
          </div>
          <button 
            onClick={() => setShowUnlockModal(true)} 
            className="bg-red-100 text-red-700 hover:bg-red-200 px-4 py-2 rounded-lg flex items-center gap-2 transition-colors whitespace-nowrap shadow-sm"
          >
            <Unlock size={16} /> Liberar Edição
          </button>
        </div>
      )}
      
      {/* 2. Aviso de Histórico Destravado (Modo Auditoria) */}
      {unlockedDates?.includes(selectedDate) && (
        <div className="bg-red-50 border border-red-300 text-red-800 p-3 rounded-xl mb-4 text-sm font-bold flex flex-col md:flex-row items-center justify-between gap-3 print:hidden shadow-inner animate-pulse">
          <div className="flex items-center gap-3">
            <Unlock size={20} className="text-red-500 shrink-0" />
            <span>MODO DE AUDITORIA ATIVADO: O bloqueio foi removido. Edições neste balanço histórico estão sendo registradas no log de segurança da UTI.</span>
          </div>
          <button 
            onClick={handleLockHistoricalBH} 
            className="bg-red-600 text-white hover:bg-red-700 px-4 py-2 rounded-lg flex items-center gap-2 transition-colors whitespace-nowrap shadow-md"
            title="Trancar prontuário novamente"
          >
            <Lock size={16} /> Encerrar Edição
          </button>
        </div>
      )}

      {/* 3. Aviso de Plantão Atual Bloqueado (Expirou as 08h) */}
      {isBHReadOnly && isCurrentDay && (
        <div className="bg-red-50 border border-red-300 text-red-800 p-3 rounded-xl mb-4 text-sm font-bold flex items-center gap-3 print:hidden shadow-inner">
          <Clock size={20} className="text-red-500" />
          EDIÇÃO BLOQUEADA: O prazo regulamentar para edição (08:00) deste balanço já expirou. Acesso apenas para leitura.
        </div>
      )}

      {/* ============================================================ */}
      {/* MODAL DE JUSTIFICATIVA (A CAIXA PRETA)                       */}
      {/* ============================================================ */}
      {showUnlockModal && (
        <div className="fixed inset-0 bg-slate-900/80 z-[100] flex items-center justify-center p-4 animate-fadeIn">
          <div className="bg-white rounded-2xl w-full max-w-md p-6 shadow-2xl border-t-8 border-red-600">
            <h3 className="text-xl font-black text-red-700 mb-2 flex items-center gap-2">
              <AlertTriangle size={24} /> Abertura de Prontuário Fechado
            </h3>
            <p className="text-sm text-slate-600 mb-4 font-medium">
              Você está solicitando a edição de um Balanço Hídrico arquivado ({formatDateDDMM(selectedDate)}). Esta ação exige justificativa legal e ficará gravada no log permanente da UTI.
            </p>
            
            <label className="text-xs font-bold text-slate-500 uppercase mb-1 block">Justificativa da Edição Retrospectiva:</label>
            <textarea
              className="w-full border border-slate-300 rounded-xl p-3 h-28 outline-none focus:ring-2 focus:ring-red-500 text-sm bg-slate-50"
              placeholder="Descreva o motivo detalhadamente. Ex: Correção de volume de diurese das 04h00 do plantão noturno..."
              value={unlockReason}
              onChange={e => setUnlockReason(e.target.value)}
            />
            
            <div className="flex justify-end gap-3 mt-5">
              <button 
                onClick={() => { setShowUnlockModal(false); setUnlockReason(""); }} 
                className="px-5 py-2.5 text-slate-500 font-bold hover:bg-slate-100 rounded-xl transition-colors"
              >
                Cancelar
              </button>
              <button
                onClick={() => {
                  if(unlockReason.trim().length < 10) return alert("A justificativa deve conter pelo menos 10 caracteres.");
                  handleUnlockHistoricalBH(selectedDate, unlockReason);
                  setShowUnlockModal(false);
                  setUnlockReason("");
                }}
                className="px-5 py-2.5 bg-red-600 text-white font-bold rounded-xl hover:bg-red-700 shadow-md transition-colors flex items-center gap-2"
              >
                <Unlock size={18} /> Confirmar Abertura
              </button>
            </div>
          </div>
        </div>
      )}

      {/* CHECK DE IDENTIFICAÇÃO DO PACIENTE */}
      <div className={`p-4 rounded-xl border transition-all duration-300 flex items-center justify-between shadow-sm print:hidden mb-6 ${
          currentPatient.enfermagem?.identificacaoCorreta ? 'bg-emerald-50 border-emerald-200' : 'bg-white border-slate-200'
        }`}>
        <div className="flex items-center gap-4">
          <div className={`p-3 rounded-xl transition-colors hidden sm:flex ${currentPatient.enfermagem?.identificacaoCorreta ? 'bg-emerald-100 text-emerald-600' : 'bg-slate-100 text-slate-500'}`}>
            <UserCheck size={24} />
          </div>
          <div>
            <h4 className={`text-sm font-bold ${currentPatient.enfermagem?.identificacaoCorreta ? 'text-emerald-800' : 'text-slate-700'}`}>Identificação Correta do Paciente</h4>
            <p className="text-xs text-slate-500 mt-1 pr-2">Confirmo que o paciente possui pulseira e placa no leito com os dados corretos.</p>
          </div>
        </div>
        
        <label className="relative inline-flex items-center cursor-pointer shrink-0">
          <input 
            type="checkbox" className="sr-only peer" checked={!!currentPatient.enfermagem?.identificacaoCorreta} disabled={!isEditable}
            onChange={async (e) => {
              const novoValor = e.target.checked;
              updateNested("enfermagem", "identificacaoCorreta", novoValor);
              try {
                let idBruto = currentPatient.id !== undefined ? currentPatient.id : currentPatient.leito;
                const apenasNumero = String(idBruto).replace(/bed_/g, "");
                const docId = `bed_${apenasNumero === "0" ? "1" : apenasNumero}`;
                await updateDoc(doc(db, "leitos_uti", docId), { "enfermagem.identificacaoCorreta": novoValor });

                // =========================================================================
                // 💡 AUDITORIA GLOBAL: Registo do Check de Identificação
                // =========================================================================
                if (typeof registrarLogAuditoria === "function") {
                  registrarLogAuditoria(
                    "SEGURANÇA: IDENTIFICAÇÃO DO PACIENTE", 
                    `Status de identificação alterado para: ${novoValor ? "Confirmada (Pulseira/Placa)" : "Pendente/Incorreta"}`, 
                    `Leito ${apenasNumero === "0" ? "1" : apenasNumero}`, 
                    currentPatient.nome
                  );
                }

              } catch (error) { console.error("Erro crítico ao salvar identificação:", error); }
            }}
          />
          <div className="w-11 h-6 bg-slate-200 peer-focus:outline-none rounded-full peer peer-checked:after:translate-x-full peer-checked:after:border-white after:content-[''] after:absolute after:top-[2px] after:left-[2px] after:bg-white after:border-gray-300 after:border after:rounded-full after:h-5 after:w-5 after:transition-all peer-checked:bg-emerald-500 disabled:opacity-50"></div>
        </label>
      </div>

      {/* ========================================================================= */}
      {/* NOVO BLOCO: REGISTROS DIÁRIOS (BOTÕES DE ACESSO RÁPIDO) - RETRÁTIL        */}
      {/* ========================================================================= */}
      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm mb-6 print:hidden animate-fadeIn">
        
        {/* BOTÃO QUE ABRE/FECHA A SEÇÃO */}
        <div className="flex items-center justify-between gap-2 w-full">
          <button
            onClick={(e) => { e.preventDefault(); if (!canAccessRegistros) return; setRegistrosOpen(!registrosOpen); }}
            disabled={!canAccessRegistros}
            className={`flex items-center gap-2 font-bold text-left flex-1 ${canAccessRegistros ? 'text-slate-700 cursor-pointer' : 'text-slate-300 cursor-not-allowed'}`}
          >
            {registrosOpen ? <ChevronDown size={20} className="text-indigo-600" /> : <ChevronRight size={20} className="text-slate-400" />}
            <ClipboardList className={registrosOpen ? "text-indigo-600" : "text-slate-400"} size={18} />
            Registros Diários
          </button>

          <button
            onClick={(e) => { e.preventDefault(); setShowRegistrosTech(true); }}
            className="flex items-center gap-2 px-3 py-1.5 bg-white border border-slate-200 text-slate-700 hover:bg-indigo-50 hover:border-indigo-300 rounded-lg text-xs font-bold shadow-sm transition-colors print:hidden shrink-0"
          >
            <ClipboardList size={14} /> Ver Registros do Dia
          </button>
        </div>
        
        {/* CONTEÚDO QUE APARECE QUANDO ESTÁ ABERTO */}
        {registrosOpen && (
          <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-2 sm:grid-cols-4 gap-3">
            
            <button 
              onClick={(e) => {
                e.preventDefault();
                const horaAtual = getHoraAtualArredondada();
                setModalDieta({ isOpen: true, step: 1, horario: horaAtual, refeicao: "", tipos: { solida: false, liquida: false }, consumo: { solida: null, liquida: null } });
              }}
              className="flex flex-col items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl transition-all text-slate-600 hover:text-indigo-700 hover:shadow-sm group"
            >
              <Utensils size={22} className="text-slate-400 group-hover:text-indigo-500 transition-colors" />
              <span className="text-[10px] font-bold uppercase text-center">Dieta VO</span>
            </button>
            
            <button 
              onClick={(e) => {
                e.preventDefault();
                const horaAtual = getHoraAtualArredondada();
                setModalBanho({ isOpen: true, horario: horaAtual, tipo: "" });
              }}
              className="flex flex-col items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl transition-all text-slate-600 hover:text-indigo-700 hover:shadow-sm group"
            >
              <ShowerHead size={22} className="text-slate-400 group-hover:text-indigo-500 transition-colors" />
              <span className="text-[10px] font-bold uppercase text-center">Banho</span>
            </button>
            
            <button 
              onClick={(e) => {
                e.preventDefault();
                const horaAtual = getHoraAtualArredondada();
                setModalDecubito({ isOpen: true, horario: horaAtual, posicao: "" });
              }}
              className="flex flex-col items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl transition-all text-slate-600 hover:text-indigo-700 hover:shadow-sm group"
            >
              <RefreshCw size={22} className="text-slate-400 group-hover:text-indigo-500 transition-colors" />
              <span className="text-[10px] font-bold uppercase text-center">Decúbito</span>
            </button>
            
            <button 
              onClick={(e) => {
                e.preventDefault();
                const horaAtual = getHoraAtualArredondada();
                setModalHigieneOral({ isOpen: true, horario: horaAtual });
              }}
              className="flex flex-col items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl transition-all text-slate-600 hover:text-indigo-700 hover:shadow-sm group"
            >
              <Smile size={22} className="text-slate-400 group-hover:text-indigo-500 transition-colors" />
              <span className="text-[10px] font-bold uppercase text-center">Higiene Oral</span>
            </button>
            
            <button 
              onClick={(e) => {
                e.preventDefault();
                const horaAtual = getHoraAtualArredondada();
                setModalHigieneIntima({ isOpen: true, horario: horaAtual });
              }}
              className="flex flex-col items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl transition-all text-slate-600 hover:text-indigo-700 hover:shadow-sm group"
            >
              <ShieldPlus size={22} className="text-slate-400 group-hover:text-indigo-500 transition-colors" />
              <span className="text-[10px] font-bold uppercase text-center">Higiene Íntima</span>
            </button>
            
            <button 
              onClick={(e) => {
                e.preventDefault();
                const horaAtual = getHoraAtualArredondada();
                setModalCurativo({ isOpen: true, horario: horaAtual, tipo: "", localizacao: "" });
              }}
              className="flex flex-col items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl transition-all text-slate-600 hover:text-indigo-700 hover:shadow-sm group"
            >
              <Bandage size={22} className="text-slate-400 group-hover:text-indigo-500 transition-colors" />
              <span className="text-[10px] font-bold uppercase text-center">Curativo</span>
            </button>
            
            <button 
              onClick={(e) => {
                e.preventDefault();
                const horaAtual = getHoraAtualArredondada();
                setModalAspiracao({ isOpen: true, horario: horaAtual, quantidade: "", caracteristica: "" });
              }}
              className="flex flex-col items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl transition-all text-slate-600 hover:text-indigo-700 hover:shadow-sm group"
            >
              <Wind size={22} className="text-slate-400 group-hover:text-indigo-500 transition-colors" />
              <span className="text-[10px] font-bold uppercase text-center">Aspiração VAS</span>
            </button>
            
            <button 
              onClick={(e) => {
                e.preventDefault();
                const horaAtual = getHoraAtualArredondada();
                setModalFralda({ isOpen: true, horario: horaAtual, evacuacao: null, diarreica: false, quantidade: "" });
              }}
              className="flex flex-col items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl transition-all text-slate-600 hover:text-indigo-700 hover:shadow-sm group"
            >
              <Package size={22} className="text-slate-400 group-hover:text-indigo-500 transition-colors" />
              <span className="text-[10px] font-bold uppercase text-center">Troca de Fralda</span>
            </button>

            <button 
              onClick={(e) => { e.preventDefault(); setModalAcesso({ isOpen: true, horario: getHoraAtualArredondada(), local: "", calibre: "" }); }}
              className="flex flex-col items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl transition-all text-slate-600 hover:text-indigo-700 hover:shadow-sm group"
            >
              <Syringe size={22} className="text-slate-400 group-hover:text-indigo-500 transition-colors" />
              <span className="text-[10px] font-bold uppercase text-center">Acesso Periférico</span>
            </button>

            <button 
              onClick={(e) => {
                e.preventDefault();
                const horaAtual = getHoraAtualArredondada();
                setModalRaioX({ isOpen: true, horario: horaAtual });
              }}
              className="flex flex-col items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-violet-50 border border-slate-200 hover:border-violet-300 rounded-xl transition-all text-slate-600 hover:text-violet-700 hover:shadow-sm group"
            >
              <Bone size={22} className="text-slate-400 group-hover:text-violet-500 transition-colors" />
              <span className="text-[10px] font-bold uppercase text-center">Raio-X</span>
            </button>

            <button 
              onClick={(e) => { e.preventDefault(); setModalTricotomia({ isOpen: true, horario: getHoraAtualArredondada(), locais: [] }); }}
              className="flex flex-col items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl transition-all text-slate-600 hover:text-indigo-700 hover:shadow-sm group"
            >
              <Scissors size={22} className="text-slate-400 group-hover:text-indigo-500 transition-colors" />
              <span className="text-[10px] font-bold uppercase text-center">Tricotomia</span>
            </button>

            <button 
              onClick={(e) => { e.preventDefault(); setModalCrioterapia({ isOpen: true, horario: getHoraAtualArredondada() }); }}
              className="flex flex-col items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl transition-all text-slate-600 hover:text-indigo-700 hover:shadow-sm group"
            >
              <Snowflake size={22} className="text-slate-400 group-hover:text-indigo-500 transition-colors" />
              <span className="text-[10px] font-bold uppercase text-center">Crioterapia</span>
            </button>

            <button 
              onClick={(e) => { e.preventDefault(); setModalInsulina({ isOpen: true, horario: getHoraAtualArredondada(), tipo: "", dose: "" }); }}
              className="flex flex-col items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl transition-all text-slate-600 hover:text-indigo-700 hover:shadow-sm group"
            >
              <TestTube size={22} className="text-slate-400 group-hover:text-indigo-500 transition-colors" />
              <span className="text-[10px] font-bold uppercase text-center">Insulina</span>
            </button>

            {/* --- NOVOS BOTÕES: CVC e SVD --- */}
            <button 
              onClick={(e) => {
                e.preventDefault();
                setShowCVCModal({ isOpen: true, step: 1, horario: getHoraAtualArredondada(), tipoCateter: "", localInserção: "", indicacao: "", passagem: "", puncaoUnica: false, quantasPuncoes: "", dificuldades: "", motivoTroca: "", observacao: "", barreiras: null });
              }}
              className="flex flex-col items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl transition-all text-slate-600 hover:text-indigo-700 hover:shadow-sm group"
            >
              <Syringe size={22} className="text-slate-400 group-hover:text-indigo-500 transition-colors" />
              <span className="text-[10px] font-bold uppercase text-center">Inserção CVC</span>
            </button>

            <button 
              onClick={(e) => {
                e.preventDefault();
                setShowSVDModal({ isOpen: true, step: 1, horario: getHoraAtualArredondada(), indicacao: "", justificativa: "", genero: "", itens: {}, observacao: "" });
              }}
              className="flex flex-col items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl transition-all text-slate-600 hover:text-indigo-700 hover:shadow-sm group"
            >
              <Droplets size={22} className="text-slate-400 group-hover:text-indigo-500 transition-colors" />
              <span className="text-[10px] font-bold uppercase text-center">Inserção SVD</span>
            </button>

            <button 
              onClick={(e) => {
                e.preventDefault();
                setModalRCPTecnico({ ...modalRCPTecnico, isOpen: true, horarioPCR: getHoraAtualArredondada() });
              }}
              className="flex flex-col items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl transition-all text-slate-600 hover:text-indigo-700 hover:shadow-sm group"
            >
              <HeartPulse size={22} className="text-slate-400 group-hover:text-indigo-500 transition-colors" />
              <span className="text-[10px] font-bold uppercase text-center">RCP / PCR</span>
            </button>

            <button 
              onClick={(e) => {
                e.preventDefault();
                setModalSaidaProcedimento({
                  isOpen: true,
                  data: getManausDateStr(),
                  horarioSaida: getHoraAtualArredondada(),
                  horarioChegada: "",
                  procedimento: "",
                  procedimentoOutro: "",
                  equipe: "",
                  observacao: ""
                });
              }}
              className="flex flex-col items-center justify-center gap-2 p-3 bg-slate-50 hover:bg-indigo-50 border border-slate-200 hover:border-indigo-300 rounded-xl transition-all text-slate-600 hover:text-indigo-700 hover:shadow-sm group"
            >
              <Ambulance size={22} className="text-slate-400 group-hover:text-indigo-500 transition-colors" />
              <span className="text-[10px] font-bold uppercase text-center">Saída Procedimento</span>
            </button>

          </div>
        )}
      </div>
      {/* ========================================================================= */}

      {/* CABEÇALHO COM SELETOR DE DATAS */}
      <div className="flex flex-col md:flex-row md:justify-between items-start md:items-center gap-4 mb-2 print:hidden bg-blue-50/50 p-4 rounded-xl border border-blue-100">
        <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
          <Droplets className="text-blue-600" /> 
          Controle Hídrico e Vital
        </h3>
        
        <div className="flex flex-wrap items-center gap-3 w-full md:w-auto">
          <label className="text-xs font-bold text-blue-800 uppercase bg-blue-100 px-2 py-1 rounded">Data do Plantão:</label>
          <select
            value={selectedDate || ""}
            onChange={(e) => setSelectedDate(e.target.value)}
            className="p-2 border border-slate-300 rounded-lg text-sm font-bold bg-white text-slate-700 outline-none focus:ring-2 focus:ring-blue-500 cursor-pointer shadow-sm min-w-[140px]"
          >
            {allBHDates.length === 0 && <option value="">Sem registros</option>}
            {allBHDates.map(date => (
              <option key={date} value={date}>
                {formatDateDDMM(date)} {date === currentPatient.bh?.date ? " (Plantão Atual)" : ""}
              </option>
            ))}
          </select>
          
          <button onClick={handleCustomPrintBH} className="bg-white border border-slate-300 hover:bg-slate-100 text-slate-600 px-4 py-2 rounded-lg text-xs font-bold flex items-center justify-center gap-2 shadow-sm transition-colors ml-auto md:ml-0">
            <Printer size={16} /> Imprimir Relatório
          </button>
        </div>
      </div>

      <fieldset disabled={isBHReadOnly} className="min-w-0 border-0 p-0 m-0 space-y-4">
        <div className="flex items-center justify-between gap-2 bg-slate-50 p-3 rounded-xl print:hidden">
          <div className="flex items-center gap-1 md:gap-2">
            <Scale size={16} className="text-slate-400 hidden sm:block" />
            <span className="text-[10px] md:text-xs font-bold text-slate-500 uppercase">Peso (kg):</span>
            <input 
              type="text" 
              value={currentPatient.nutri?.peso || ""} 
              disabled 
              className="w-14 md:w-20 p-1 border rounded text-center text-[10px] md:text-sm font-bold bg-gray-100 text-gray-500" 
              placeholder="---" 
            />
          </div>
          <div className="flex items-center text-[10px] md:text-xs font-bold text-slate-500 whitespace-nowrap flex-shrink-0">
            PI Total: 
            <input 
              type="text" 
              value={
                (displayedBH?.insensibleLoss && displayedBH.insensibleLoss !== 0 && displayedBH.insensibleLoss !== "0")
                  ? displayedBH.insensibleLoss
                  : (parseFloat(String(currentPatient.nutri?.peso || "0").replace(",", ".")) > 0 
                      ? Math.round(parseFloat(String(currentPatient.nutri?.peso).replace(",", ".")) * 12) 
                      : "")
              }
              onChange={(e) => updateNested("bh", "insensibleLoss", e.target.value)} 
              onBlur={() => handleBlurSave("BH: Alterou manualmente a Perda Insensível (PI)")}
              title="Calculado automaticamente (Peso x 12). Digite para substituir em caso de febre/sudorese."
              className="w-12 md:w-16 p-1 border rounded text-center ml-1 md:ml-2 bg-white text-slate-800 outline-none focus:ring-2 focus:ring-blue-200" 
            /> ml
          </div>
        </div>

        <div>
          <div className="overflow-x-auto border rounded-xl print:overflow-visible print:border-none print:w-full">
            <table className="w-full text-xs text-center border-collapse">
              <thead>
                <tr className="bg-blue-600 text-white print:bg-gray-300 print:text-black">
                  <th className="p-2 text-left min-w-[120px] sticky left-0 z-10 bg-blue-600 print:bg-gray-300 print:p-1">ITEM</th>
                  {BH_HOURS.map((h) => <th key={h} className="p-1 min-w-[25px] border-l border-blue-500 print:border-black">{h.split(":")[0]}</th>)}
                  <th className="p-2 min-w-[40px] bg-blue-700 print:bg-gray-400 print:border-black print:border-l">TOTAL</th>
                </tr>
              </thead>
              <tbody>
                <tr className="bg-green-50 print:bg-white">
                  <td colSpan={26} className="text-left p-1 font-bold text-green-700 sticky left-0 bg-green-50 print:bg-white print:text-black border border-black">
                    GANHOS (+)
                  </td>
                </tr>
                  {currentGains.map((item, rowIndex) => {
                  let rowTotal = 0;
                  
                  // 🔥 NOVO: Estado inicial da cor para esta linha (começa preto)
                  let currentNoraState = false; 
                  const isNoraRow = item.toLowerCase().includes("nora");
                  
                  // Pega a data do plantão atual para ler o histórico correto
                  const bhDate = displayedBH?.date || getManausDateStr(); 
                  // Histórico contínuo — aceita o formato novo "2026-08-27T04:00" e o antigo {data:{hora}}
                  const histNora = currentPatient.sofa_data_technical?.noraDoseHistory || {};
                  const noraHistoryContinuo = {};
                  Object.entries(histNora).forEach(([k, v]) => {
                    if (k.includes("T")) {
                      noraHistoryContinuo[k] = v; // formato novo
                    } else {
                      Object.entries(v || {}).forEach(([h, val]) => {
                        const keyReal = getHoraRealKey(k, h);
                        if (keyReal) noraHistoryContinuo[keyReal] = val; // formato antigo
                      });
                    }
                  });

                  BH_HOURS.forEach((h) => (rowTotal += safeNumber(displayedBH.gains[h]?.[item])));
                  return (
                    <tr key={item} className="hover:bg-slate-200 transition-colors group border-b print:border-black">
                      <td className="p-1 text-left font-medium text-slate-600 sticky left-0 bg-white group-hover:bg-slate-200 transition-colors border-r print:border-black print:text-black">
                        <div className="flex justify-between items-center">
                          <span>{item}</span>
                          {displayedBH.customGains?.includes(item) && isEditable && !viewingPreviousBH && (
                            <button
                              onClick={async (e) => {
                                e.preventDefault();
                                if (!window.confirm(`Excluir a linha de ganho "${item}"?`)) return;

                                const up = [...patients];
                                up[activeTab].bh.customGains = up[activeTab].bh.customGains.filter((g) => g !== item);
                                if (up[activeTab].bh.gains) {
                                  Object.keys(up[activeTab].bh.gains).forEach((hour) => {
                                    if (up[activeTab].bh.gains[hour]) delete up[activeTab].bh.gains[hour][item];
                                  });
                                }
                                setPatients(up);

                                // Remove a linha TAMBÉM no servidor, para o merge não recriá-la
                                try {
                                  const docId = String(up[activeTab].id).startsWith("bed_") ? up[activeTab].id : `bed_${up[activeTab].id}`;
                                  const snap = await getDoc(doc(db, "leitos_uti", docId));
                                  if (snap.exists()) {
                                    const bhServidor = snap.data().bh || {};
                                    if (Array.isArray(bhServidor.customGains)) {
                                      bhServidor.customGains = bhServidor.customGains.filter((g) => g !== item);
                                    }
                                    if (bhServidor.gains) {
                                      Object.keys(bhServidor.gains).forEach((hour) => {
                                        if (bhServidor.gains[hour]) delete bhServidor.gains[hour][item];
                                      });
                                    }
                                    auditarEscrita("excluir-linha-gains", docId, { bh: bhServidor }, { merge: true, nota: `linha=${item} gainsHoras=${Object.keys(bhServidor.gains || {}).length}` });
                                    await setDoc(doc(db, "leitos_uti", docId), { bh: bhServidor }, { merge: true });
                                  }
                                } catch (err) {
                                  console.warn("[SYS4U] Não foi possível remover a linha no servidor:", err);
                                }
                              }}
                              className="text-slate-400 hover:text-red-500 print:hidden" title="Excluir Ganho"
                            >
                              <X size={12} />
                            </button>
                          )}
                        </div>
                      </td>
                      {BH_HOURS.map((h, colIndex) => {
                        
                        // 🔥 NOVO: Se houver um registro de mudança de dose NESTA hora, atualiza a cor daqui pra frente!
                        if (isNoraRow) {
                          const keyReal = getHoraRealKey(bhDate, h);
                          if (keyReal && noraHistoryContinuo[keyReal] !== undefined) {
                            currentNoraState = noraHistoryContinuo[keyReal];
                          }
                        }

                        // Só pinta de vermelho se for Nora, se o estado atual for dobrado, e se a célula não estiver vazia
                        const hasValue = displayedBH.gains[h]?.[item];
                        const textClass = (isNoraRow && currentNoraState && hasValue) ? "text-red-600 font-bold" : "";

                        return (
                          <td key={h} className="p-0 border-r border-slate-100 print:border-black print:overflow-visible">
                            <input
                              type="text"
                              data-grid="gains" data-row={rowIndex} data-col={colIndex}
                              className={`w-full h-full text-center outline-none bg-transparent focus:bg-blue-50 p-0.5 print:hidden ${textClass}`}
                              value={valorCelula("gains", h, item, displayedBH.gains[h]?.[item])}
                              onKeyDown={(e) => handleGridKeyDown(e, "gains", rowIndex, colIndex, currentGains.length - 1, numCols)}
                              onChange={(e) => handleValidatedChange(h, "gains", item, e)}
                              onBlur={(e) => {
                                checkMinLimitOnBlur(h, "gains", item, e);
                                const val = e.target.value;
                                const newVal = parseFloat(val.replace(',', '.')) || 0;
                                const isNora = item.toLowerCase().includes("nora");
                                const ultimaVezModal = currentPatient.sofa_data_technical?.noraModalShown_at || 0;
                                const modalJaMostrado = (Date.now() - ultimaVezModal) < 30 * 60 * 1000; // janela de 30 min (ajustável)
                                const hourIndex = BH_HOURS.indexOf(h);
                                const prevHour = hourIndex > 0 ? BH_HOURS[hourIndex - 1] : null;
                                const prevRate = prevHour ? parseFloat((displayedBH.gains[prevHour]?.[item] || "0").replace(',', '.')) : 0;
                                const isFirstTime = !modalJaMostrado && val && val !== "0";
                                const isSignificantDrop = prevRate > 0 && newVal > 0 && newVal <= (prevRate * 0.5);
                                const isSignificantIncrease = prevRate > 0 && newVal > 0 && newVal >= (prevRate * 2);
                                if (isNora && !viewingPreviousBH && (isFirstTime || isSignificantDrop || isSignificantIncrease)) {
                                  setCurrentNoraHour(h);
                                  setCurrentNoraRate(val);
                                  setShowNoraModal(true);
                                }
                              }}
                            />
                            <span className={`hidden print:block text-center text-[8px] w-full align-middle ${textClass}`}>
                              {displayedBH.gains[h]?.[item] || ""}
                            </span>
                          </td>
                        );
                      })}
                      <td className="font-bold text-slate-700 bg-slate-50 print:bg-white print:text-black print:border-black text-[9px]">{rowTotal || ""}</td>
                    </tr>
                  );
                })}
                {isEditable && !viewingPreviousBH && (
                  <tr className="print:hidden">
                    <td colSpan={26} className="text-left sticky left-0 bg-white border-r print:border-black border-b p-1">
                      <button
                        onClick={(e) => {
                          e.preventDefault();
                          const n = prompt("Nome do novo ganho:");
                          if (n && n.trim()) {
                            const up = [...patients];
                            if (!up[activeTab].bh.customGains) up[activeTab].bh.customGains = [];
                            if (!up[activeTab].bh.customGains.includes(n.trim()) && !BH_GAINS.includes(n.trim())) {
                              up[activeTab].bh.customGains.push(n.trim());
                              setPatients(up);
                              save(up[activeTab], `BH: Adicionou nova linha customizada de Ganho (${n.trim()})`);
                            }
                          }
                        }}
                        className="text-blue-600 hover:text-blue-800 font-bold text-[10px] flex items-center gap-1 w-full p-1" title="Adicionar Linha de Ganho"
                      >
                        <PlusCircle size={14} /> Adicionar Ganho
                      </button>
                    </td>
                  </tr>
                )}
                <tr className="bg-slate-200 text-slate-600 print:hidden text-[10px] font-bold border-y-4 border-white">
                  <th className="p-1 text-left sticky left-0 z-10 bg-slate-200 border-r border-slate-300">HORÁRIO</th>
                  {BH_HOURS.map((h) => <th key={h} className="p-1 min-w-[25px] border-r border-slate-300">{h.split(":")[0]}</th>)}
                  <th className="p-1 min-w-[40px] bg-slate-300">TOTAL</th>
                </tr>

                <tr className="bg-red-50 print:bg-white">
                  <td colSpan={26} className="text-left p-1 font-bold text-red-700 sticky left-0 bg-red-50 print:bg-white print:text-black border border-black">
                    PERDAS (-)
                  </td>
                </tr>
                {currentLosses.map((item, rowIndex) => {
                  let rowTotal = 0;
                  BH_HOURS.forEach((h) => (rowTotal += safeNumber(displayedBH.losses[h]?.[item])));
                  let displayTotal = rowTotal;
                  if (item === "Diurese") {
                    let totalIrrigation = 0;
                    if (displayedBH.irrigation) Object.values(displayedBH.irrigation).forEach((val) => (totalIrrigation += safeNumber(val)));
                    displayTotal = rowTotal - totalIrrigation;
                  }
                  return (
                    <tr key={item} className="hover:bg-slate-200 transition-colors group border-b print:border-black">
                      <td className="p-1 text-left font-medium text-slate-600 sticky left-0 bg-white group-hover:bg-slate-200 transition-colors border-r print:border-black print:text-black">
                        <div className="flex justify-between items-center">
                          <span>{item}</span>
                          {displayedBH.customLosses?.includes(item) && isEditable && !viewingPreviousBH && (
                            <button
                              onClick={(e) => {
                                e.preventDefault();
                                if (window.confirm(`Excluir a linha de perda "${item}"?`)) {
                                  const up = [...patients];
                                  up[activeTab].bh.customLosses = up[activeTab].bh.customLosses.filter((g) => g !== item);
                                  if (up[activeTab].bh.losses) {
                                    Object.keys(up[activeTab].bh.losses).forEach((hour) => {
                                      if (up[activeTab].bh.losses[hour]) delete up[activeTab].bh.losses[hour][item];
                                    });
                                  }
                                  setPatients(up);
                                  save(up[activeTab], `BH: Excluiu linha customizada de Perda (${item})`);
                                }
                              }}
                              className="text-slate-400 hover:text-red-500 print:hidden" title="Excluir Perda"
                            >
                              <X size={12} />
                            </button>
                          )}
                        </div>
                      </td>
                      {BH_HOURS.map((h, colIndex) => (
                        <td key={h} className="p-0 border-r border-slate-100 print:border-black print:overflow-visible">
                          <input 
                            type="text" 
                            data-grid="losses" data-row={rowIndex} data-col={colIndex}
                            className="w-full h-full text-center outline-none bg-transparent focus:bg-blue-50 p-0.5 print:hidden" 
                            value={valorCelula("losses", h, item, displayedBH.losses[h]?.[item])}
                            onKeyDown={(e) => handleGridKeyDown(e, "losses", rowIndex, colIndex, currentLosses.length - 1, numCols)}
                            onChange={(e) => handleValidatedChange(h, "losses", item, e)} 
                            onBlur={(e) => checkMinLimitOnBlur(h, "losses", item, e)} 
                          />
                          <span className="hidden print:block text-center text-[8px] w-full align-middle">{displayedBH.losses[h]?.[item] || ""}</span>
                        </td>
                      ))}
                      <td className="font-bold text-slate-700 bg-slate-50 print:bg-white print:text-black print:border-black text-[9px]">{displayTotal || ""}</td>
                    </tr>
                  );
                })}
                {isEditable && !viewingPreviousBH && (
                  <tr className="print:hidden">
                    <td colSpan={26} className="text-left sticky left-0 bg-white border-r print:border-black border-b p-1">
                      <button
                        onClick={(e) => {
                          e.preventDefault();
                          const n = prompt("Nome da nova perda:");
                          if (n && n.trim()) {
                            const up = [...patients];
                            if (!up[activeTab].bh.customLosses) up[activeTab].bh.customLosses = [];
                            if (!up[activeTab].bh.customLosses.includes(n.trim()) && !BH_LOSSES.includes(n.trim())) {
                              up[activeTab].bh.customLosses.push(n.trim());
                              setPatients(up);
                              save(up[activeTab], `BH: Adicionou nova linha customizada de Perda (${n.trim()})`);
                            }
                          }
                        }}
                        className="text-red-600 hover:text-red-800 font-bold text-[10px] flex items-center gap-1 w-full p-1" title="Adicionar Linha de Perda"
                      >
                        <PlusCircle size={14} /> Adicionar Perda
                      </button>
                    </td>
                  </tr>
                )}
                <tr className="bg-yellow-50/50 hover:bg-slate-200 transition-colors group border-t-2 border-slate-200 print:bg-white print:border-black">
                  <td className="p-1 text-left font-bold text-slate-500 sticky left-0 bg-white group-hover:bg-slate-200 transition-colors border-r print:border-black print:text-black">
                    Irrigação Vesical
                  </td>
                  {BH_HOURS.map((h, colIndex) => (
                    <td key={h} className="p-0 border-r border-slate-100 print:border-black print:overflow-visible">
                      <input 
                        type="text" 
                        data-grid="irrig" data-row={0} data-col={colIndex}
                        className="w-full h-full text-center outline-none bg-transparent focus:bg-yellow-50 p-0.5 text-slate-400 print:hidden" 
                        placeholder="Vol" 
                        value={valorCelula("irrigation", h, null, displayedBH.irrigation?.[h])}
                        onKeyDown={(e) => handleGridKeyDown(e, "irrig", 0, colIndex, 0, numCols)}
                        onChange={(e) => {
                          updateBH(h, "irrigation", null, e.target.value);
                          registrarRascunho("irrigation", h, null, e.target.value);
                        }}
                        onBlur={(e) => saveBHCell("irrigation", h, null, e.target.value)}
                      />
                      <span className="hidden print:block text-center text-[8px] w-full text-black align-middle">{displayedBH.irrigation?.[h] || ""}</span>
                    </td>
                  ))}
                  <td className="font-bold text-slate-700 bg-slate-50 print:bg-white print:text-black print:border-black text-[9px]">
                    {Object.values(displayedBH.irrigation || {}).reduce((a, b) => a + safeNumber(b), 0) || ""}
                  </td>
                </tr>
              </tbody>
            </table>
          </div>
          <div className="grid grid-cols-2 md:grid-cols-4 print:flex print:justify-between gap-4 p-4 print:p-0 print:pt-2 bg-slate-100 print:bg-white rounded-xl border border-slate-200 print:border-none mt-4 print:mt-1">
            <div className="print:text-center">
              <p className="text-[10px] text-slate-500 print:text-black font-bold uppercase">Total Ganhos</p>
              <p className="text-xl font-bold text-green-600 print:text-black">+{Math.round(bhTotals.totalGains || 0)}</p>
            </div>
            <div className="print:text-center">
              <p className="text-[10px] text-slate-500 print:text-black font-bold uppercase">Total Perdas (+PI)</p>
              <p className="text-xl font-bold text-red-600 print:text-black">-{Math.round((bhTotals.totalLosses || 0) + safeNumber(displayedBH.insensibleLoss))}</p>
            </div>
            <div className="bg-white p-2 print:p-0 rounded-lg border border-slate-300 print:border-none print:text-center">
              <p className="text-[10px] text-slate-500 print:text-black font-bold uppercase">Balanço 24h</p>
              <p className={`text-xl font-bold ${Math.round(bhTotals.dailyBalance || 0) >= 0 ? "text-blue-600 print:text-black" : "text-orange-600 print:text-black"}`}>
                {Math.round(bhTotals.dailyBalance || 0) > 0 ? "+" : ""}
                {Math.round(bhTotals.dailyBalance || 0)}
              </p>
            </div>
            <div className="bg-slate-800 p-2 rounded-lg text-white print:text-black print:bg-white flex flex-col justify-between print:text-center">
              <div className="flex justify-between print:justify-center items-center mb-1">
                <p className="text-[10px] text-slate-400 font-bold uppercase print:text-black">BH Ant.</p>
                <input 
                  type="text" 
                  value={displayedBH.accumulated || ""} 
                  onChange={(e) => updateNested("bh", "accumulated", e.target.value)} 
                  onBlur={() => handleBlurSave("BH: Editou o Saldo do Balanço Anterior (BH Ant.)")}
                  className="w-12 bg-slate-700 text-white text-xs text-center rounded outline-none border border-slate-600 print:hidden focus:ring-1 focus:ring-blue-400 ml-1" 
                />
                <span className="hidden print:inline text-[10px] font-bold ml-1">: {displayedBH.accumulated || 0}</span>
              </div>
              <div>
                <p className="text-[10px] text-slate-400 font-bold uppercase print:text-black">Total Atual</p>
                <p className="text-xl font-bold">
                  {Math.round(bhTotals.accumulated || 0) > 0 ? "+" : ""}
                  {Math.round(bhTotals.accumulated || 0)}
                </p>
              </div>
            </div>
          </div>
        </div>
      </fieldset>

      <div className="mt-8 print:mt-0 print:pt-0">
        <div className="flex items-center justify-between mb-2 print:hidden">
          <h3 className="text-lg font-bold text-slate-800 flex items-center gap-2">
            <Activity className="text-red-500" /> Sinais Vitais
          </h3>
          <button
            onClick={() => setConfirmarCalafrios(true)}
            className="text-xs font-bold px-3 py-1.5 rounded-lg bg-amber-500 hover:bg-amber-600 text-white transition-colors flex items-center gap-1.5"
          >
            <AlertTriangle size={14} /> Reportar Calafrios
          </button>
        </div>
        
        <fieldset disabled={isBHReadOnly} className="overflow-x-auto border rounded-xl print:border-none print:overflow-visible min-w-0 border-0 p-0 m-0 print:w-full print:block">
          <table className="w-full text-xs text-center border-collapse">
            <thead>
              <tr className="bg-slate-200 print:bg-gray-300 print:text-black">
                <th className="p-2 text-left min-w-[100px] sticky left-0 z-10 bg-slate-200 print:bg-gray-300 print:p-1">PARÂMETRO</th>
                {BH_HOURS.map((h) => <th key={h} className="p-1 min-w-[25px] border-l border-slate-300 print:border-black">{h.split(":")[0]}</th>)}
              </tr>
            </thead>
            <tbody>
              {currentVitals.map((param, rowIndex) => (
                <tr key={param} className="border-b last:border-0 hover:bg-slate-200 transition-colors group print:border-black">
                  <td className="p-2 text-left font-medium sticky left-0 bg-white group-hover:bg-slate-200 transition-colors border-r print:border-black print:text-black">{param}</td>
                  {BH_HOURS.map((h, colIndex) => {
                    const val = valorCelula("vitals", h, param, displayedBH.vitals[h]?.[param]);
                    const numVal = safeNumber(val);
                    let isRed = false;
                    if (val !== "") {
                      if (param === "Temp (ºC)" && numVal >= 38) isRed = true;
                      if (param === "FC (bpm)" && (numVal > 100 || numVal < 60)) isRed = true;
                      if (param === "PAM" && numVal < 65) isRed = true;
                      if (param === "SpO2 (%)" && numVal < 90) isRed = true;
                      if (param === "HGT (mg/dL)" && (numVal > 180 || numVal < 80)) isRed = true;
                    }
                    return (
                      <td key={h} className="p-0 border-r border-slate-100 print:border-black print:overflow-visible">
                        <input 
                          type="text" 
                          data-grid="vitals" data-row={rowIndex} data-col={colIndex}
                          className={`w-full h-full text-center outline-none bg-transparent focus:bg-blue-50 p-0.5 print:hidden ${isRed ? "text-red-600 font-bold" : ""}`} 
                          value={val} 
                          onKeyDown={(e) => handleGridKeyDown(e, "vitals", rowIndex, colIndex, currentVitals.length - 1, numCols)}
                          onChange={(e) => handleValidatedChange(h, "vitals", param, e)} 
                          onBlur={(e) => {
                            checkMinLimitOnBlur(h, "vitals", param, e);
                            if (param === "HGT (mg/dL)" && e.target.value !== "") {
                              const v = safeNumber(e.target.value);
                              if (v > 0 && v < 80) abrirModalHGTBaixo(h, e.target.value);
                            }
                          }}
                        />
                        <span className={`hidden print:block text-center text-[8px] w-full align-middle print:text-black ${isRed ? "font-bold" : ""}`}>
                          {val}
                        </span>
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </fieldset>
      </div>

      <div className="bg-amber-50 border-l-4 border-amber-500 p-4 mb-6 rounded-r-lg shadow-sm print:hidden print:m-0 print:p-0 mt-6">
        <h4 className="text-sm font-black text-amber-800 flex items-center gap-2 mb-2 uppercase tracking-wide">
          <ShieldAlert size={18} className="text-amber-600" />
          Segurança de Deglutição
        </h4>
        
        <div className="flex flex-col md:flex-row gap-6 mt-3 bg-white p-3 rounded border border-amber-200">
          <div className="flex-1 flex flex-col justify-center">
            <span className="text-[10px] text-amber-600 font-bold uppercase block mb-1">Consistência Alimentar Liberada:</span>
            <span className="text-sm font-black text-slate-800 uppercase">
              {currentPatient.fono?.consistencia || "Aguardando avaliação / Dieta Zero"}
            </span>
          </div>
          
          <div className="flex-1 border-t md:border-t-0 md:border-l border-amber-100 md:pl-6 pt-3 md:pt-0 flex flex-col items-center justify-center text-center">
            <span className="text-[10px] text-amber-600 font-bold uppercase block mb-2 w-full">Água Via Oral (VO):</span>
            
            {currentPatient.fono?.toleraAgua === "Sim" || currentPatient.fono?.toleraAgua === true ? (
              <div className="flex items-center justify-center gap-2 flex-wrap">
                <span className="inline-flex items-center gap-1 px-2 py-1 bg-emerald-100 text-emerald-800 text-xs font-black rounded border border-emerald-300">
                  <CheckCircle size={14} /> LIBERADA
                </span>
                {currentPatient.fono?.utensilioAgua && (
                  <span className="text-xs font-bold text-slate-600 bg-slate-100 px-2 py-1 rounded border border-slate-200">
                    Via: {currentPatient.fono.utensilioAgua}
                  </span>
                )}
              </div>
            ) : currentPatient.fono?.toleraAgua === "Não" || currentPatient.fono?.toleraAgua === false ? (
              <span className="inline-flex items-center justify-center gap-1 px-2 py-1 bg-red-100 text-red-800 text-xs font-black rounded border border-red-300">
                <X size={14} /> SUSPENSA
              </span>
            ) : (
              <span className="inline-flex items-center justify-center gap-1 px-2 py-1 bg-slate-100 text-slate-500 text-xs font-black rounded border border-slate-300">
                <Clock size={14} /> AGUARDANDO AVALIAÇÃO
              </span>
            )}
          </div>
        </div>
      </div>

      <fieldset disabled={!isEditable} className="mt-6 print:hidden print:m-0 print:p-0 min-w-0 border-0 p-0 m-0">
        <div className="p-4 bg-white border rounded-xl shadow-sm">
          <h4 className="font-bold text-slate-700 mb-2 flex items-center gap-2"><Edit3 size={16} className="text-slate-400" /> Anotações da Equipe Técnica</h4>
          <textarea 
            className="w-full p-3 border rounded-lg h-32 text-sm outline-none focus:ring-2 focus:ring-blue-100 bg-slate-50 focus:bg-white transition-colors" 
            placeholder="Registros do plantão, intercorrências, observações gerais..." 
            value={anotacoesLocal} 
            onChange={handleAnotacoesChange} 
            onBlur={handleAnotacoesBlur}
          />
        </div>

        {/* 🔥 NOVO BOTÃO DE GERAR RELATÓRIO */}
        <div className="mt-4 flex justify-end">
          <button 
            onClick={(e) => { e.preventDefault(); gerarRelatorioEnfermagem(); }}
            className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white px-6 py-3 rounded-xl font-black uppercase tracking-wide transition-all shadow-md hover:shadow-lg"
          >
            <FileText size={20} />
            Gerar Anotação de Enfermagem
          </button>
        </div>

      {/* ========================================================================= */}
      {/* MODAL: REGISTRO DE DIETA VO (2 ETAPAS)                                    */}
      {/* ========================================================================= */}
      {modalDieta.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-md max-h-[90vh] rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-indigo-500/20">
            
            {/* CABEÇALHO */}
            <div className="bg-indigo-600 p-5 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Utensils size={20} /></div>
                <div>
                  <h2 className="text-lg font-black tracking-wide leading-tight">Registro de Dieta VO</h2>
                  <p className="text-indigo-200 text-xs font-medium">Passo {modalDieta.step} de 2</p>
                </div>
              </div>
              <button onClick={() => setModalDieta({ ...modalDieta, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors">
                <X size={24} />
              </button>
            </div>

            <div className="p-4 sm:p-6 bg-slate-50 overflow-y-auto flex-1 min-h-0">
              
              {/* ETAPA 1: DETALHES E O QUE FOI OFERECIDO? */}
              {modalDieta.step === 1 && (
                <div className="animate-fadeIn">
                  
                  {/* NOVOS CAMPOS: HORÁRIO E TIPO */}
                  <div className="grid grid-cols-2 gap-4 mb-6">
                    <div>
                      <label className="text-xs font-bold text-slate-600 mb-1 block">Horário da Oferta</label>
                      <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  
                  {/* SELECT DE HORAS (00 a 23) */}
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer"
                    value={modalDieta.horario ? modalDieta.horario.split(':')[0] : "00"}
                    onChange={(e) => setModalDieta({ ...modalDieta, horario: `${e.target.value}:${modalDieta.horario ? modalDieta.horario.split(':')[1] : '00'}` })}
                  >
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => (
                      <option key={h} value={h}>{h}h</option>
                    ))}
                  </select>
                  
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  
                  {/* SELECT DE MINUTOS (Restrito a 4 opções) */}
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer"
                    value={modalDieta.horario ? modalDieta.horario.split(':')[1] : "00"}
                    onChange={(e) => setModalDieta({ ...modalDieta, horario: `${modalDieta.horario ? modalDieta.horario.split(':')[0] : '00'}:${e.target.value}` })}
                  >
                    <option value="00">00</option>
                    <option value="15">15</option>
                    <option value="30">30</option>
                    <option value="45">45</option>
                  </select>

                </div>
                    </div>
                    <div>
                      <label className="text-xs font-bold text-slate-600 mb-1 block">Tipo de Refeição</label>
                      <select 
                        className="w-full p-3 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-bold"
                        value={modalDieta.refeicao}
                        onChange={(e) => setModalDieta({ ...modalDieta, refeicao: e.target.value })}
                      >
                        <option value="">Selecione...</option>
                        <option value="Café da Manhã">Café da Manhã</option>
                        <option value="Almoço">Almoço</option>
                        <option value="Lanche">Lanche</option>
                        <option value="Janta">Janta</option>
                        <option value="Ceia">Ceia</option>
                        <option value="Suplemento">Suplemento</option>
                      </select>
                    </div>
                  </div>

                  <h3 className="text-center text-slate-700 font-bold mb-4 border-t border-slate-100 pt-4">O que foi oferecido?</h3>
                  
                  <div className="grid grid-cols-2 gap-4 mb-8">
                    <button 
                      onClick={() => setModalDieta({ ...modalDieta, tipos: { ...modalDieta.tipos, solida: !modalDieta.tipos.solida } })}
                      className={`flex flex-col items-center justify-center gap-3 p-6 rounded-2xl border-2 transition-all ${modalDieta.tipos.solida ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-md' : 'border-slate-200 bg-white text-slate-400 hover:border-indigo-200'}`}
                    >
                      <Utensils size={32} />
                      <span className="font-black uppercase text-sm">Dieta Sólida</span>
                    </button>

                    <button 
                      onClick={() => setModalDieta({ ...modalDieta, tipos: { ...modalDieta.tipos, liquida: !modalDieta.tipos.liquida } })}
                      className={`flex flex-col items-center justify-center gap-3 p-6 rounded-2xl border-2 transition-all ${modalDieta.tipos.liquida ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-md' : 'border-slate-200 bg-white text-slate-400 hover:border-indigo-200'}`}
                    >
                      <Coffee size={32} />
                      <span className="font-black uppercase text-sm">Dieta Líquida</span>
                    </button>
                  </div>

                  <button 
                    // O botão só libera se preencher o horário, a refeição E escolher pelo menos um tipo de dieta
                    disabled={!modalDieta.refeicao || !modalDieta.horario || (!modalDieta.tipos.solida && !modalDieta.tipos.liquida)}
                    onClick={() => setModalDieta({ ...modalDieta, step: 2 })}
                    className="w-full py-4 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
                  >
                    Avançar para Consumo <ArrowRight size={18} />
                  </button>
                </div>
              )}

              {/* ETAPA 2: QUANTO SOBROU? */}
              {modalDieta.step === 2 && (
                <div className="animate-fadeIn space-y-6">
                  <h3 className="text-center text-slate-700 font-black mb-2 text-lg">Quanto sobrou no prato/copo?</h3>

                  {/* SELETOR SÓLIDA (PRATO VISUAL) */}
                  {modalDieta.tipos.solida && (
                    <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                      <div className="flex items-center gap-2 text-orange-700 font-black mb-4 border-b border-slate-100 pb-2">
                        <Utensils size={16} /> DIETA SÓLIDA (Prato)
                      </div>
                      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                        {[
                          // val = % consumida (salva no banco) | fill = % que sobrou (desenho na tela)
                          { val: 0, label: '100%', desc: 'Tudo (Recusou)', fill: 100 },
                          { val: 25, label: '75%', desc: 'Sobrou 3/4', fill: 75 },
                          { val: 50, label: '50%', desc: 'Metade', fill: 50 },
                          { val: 75, label: '25%', desc: 'Sobrou 1/4', fill: 25 },
                          { val: 100, label: '0%', desc: 'Nada (Comeu tudo)', fill: 0 }
                        ].map(opt => {
                          const isSelected = modalDieta.consumo.solida === opt.val;
                          return (
                            <button key={`solida-${opt.val}`} onClick={() => setModalDieta({ ...modalDieta, consumo: { ...modalDieta.consumo, solida: opt.val } })}
                              className={`flex-1 flex flex-col items-center p-2 rounded-xl border-2 transition-all ${isSelected ? 'border-orange-500 bg-orange-50 scale-105 shadow-md' : 'border-slate-100 bg-slate-50 text-slate-400 hover:border-orange-200'}`}
                            >
                              {/* DESENHO DO PRATO (Fatias de Pizza - Lógica Invertida) */}
                              <div className={`relative w-10 h-10 rounded-full border-2 overflow-hidden shadow-inner mb-2 flex-shrink-0 ${isSelected ? 'border-orange-500 bg-white' : 'border-slate-300 bg-slate-100'}`}>
                                <div 
                                  className="absolute inset-0 transition-all duration-500"
                                  style={{ background: `conic-gradient(${isSelected ? '#f97316' : '#fdba74'} ${opt.fill}%, transparent 0)` }}
                                />
                                <div className="absolute inset-1 rounded-full border border-black/5" />
                              </div>
                              
                              <div className={`text-sm font-black ${isSelected ? 'text-orange-700' : 'text-slate-500'}`}>{opt.label}</div>
                              <div className={`text-[9px] font-bold uppercase mt-1 text-center leading-tight ${isSelected ? 'text-orange-600' : 'text-slate-400'}`}>{opt.desc}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  {/* SELETOR LÍQUIDA (COPO VISUAL) */}
                  {modalDieta.tipos.liquida && (
                    <div className="bg-white p-4 rounded-2xl border border-slate-200 shadow-sm">
                      <div className="flex items-center gap-2 text-blue-700 font-black mb-4 border-b border-slate-100 pb-2">
                        <Coffee size={16} /> DIETA LÍQUIDA (Copo)
                      </div>
                      <div className="grid grid-cols-3 sm:grid-cols-5 gap-2">
                        {[
                          // val = % consumida (salva no banco) | fill = % que sobrou (desenho na tela)
                          { val: 0, label: '100%', desc: 'Tudo (Recusou)', fill: 100 },
                          { val: 25, label: '75%', desc: 'Sobrou 3/4', fill: 75 },
                          { val: 50, label: '50%', desc: 'Metade', fill: 50 },
                          { val: 75, label: '25%', desc: 'Sobrou 1/4', fill: 25 },
                          { val: 100, label: '0%', desc: 'Nada (Tomou tudo)', fill: 0 }
                        ].map(opt => {
                          const isSelected = modalDieta.consumo.liquida === opt.val;
                          return (
                            <button key={`liquida-${opt.val}`} onClick={() => setModalDieta({ ...modalDieta, consumo: { ...modalDieta.consumo, liquida: opt.val } })}
                              className={`flex-1 flex flex-col items-center p-2 rounded-xl border-2 transition-all ${isSelected ? 'border-blue-500 bg-blue-50 scale-105 shadow-md' : 'border-slate-100 bg-slate-50 text-slate-400 hover:border-blue-200'}`}
                            >
                              {/* DESENHO DO COPO (Nível de Líquido - Lógica Invertida) */}
                              <div className={`relative w-8 h-10 border-2 rounded-b-xl overflow-hidden shadow-inner mb-2 flex-shrink-0 ${isSelected ? 'border-blue-500 bg-white' : 'border-slate-300 bg-slate-100'}`}>
                                <div 
                                  className="absolute bottom-0 left-0 right-0 transition-all duration-500"
                                  style={{ 
                                    height: `${opt.fill}%`, 
                                    backgroundColor: isSelected ? '#3b82f6' : '#93c5fd' 
                                  }}
                                />
                              </div>

                              <div className={`text-sm font-black ${isSelected ? 'text-blue-700' : 'text-slate-500'}`}>{opt.label}</div>
                              <div className={`text-[9px] font-bold uppercase mt-1 text-center leading-tight ${isSelected ? 'text-blue-600' : 'text-slate-400'}`}>{opt.desc}</div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  )}

                  <div className="flex gap-3 pt-2">
                    <button onClick={() => setModalDieta({ ...modalDieta, step: 1 })} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">
                      Voltar
                    </button>
                    <button 
                      disabled={(modalDieta.tipos.solida && modalDieta.consumo.solida === null) || (modalDieta.tipos.liquida && modalDieta.consumo.liquida === null)}
                      onClick={salvarDietaVO}
                      className="flex-1 py-4 bg-green-600 hover:bg-green-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
                    >
                      <CheckCircle2 size={18} /> Salvar Registro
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
      {/* MODAL: REGISTRO DE BANHO                                                  */}
      {/* ========================================================================= */}
      {modalBanho.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-indigo-500/20">
            
            {/* CABEÇALHO */}
            <div className="bg-indigo-600 p-5 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><ShowerHead size={20} /></div>
                <div>
                  <h2 className="text-lg font-black tracking-wide leading-tight">Registro de Banho</h2>
                </div>
              </div>
              <button onClick={() => setModalBanho({ ...modalBanho, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors">
                <X size={24} />
              </button>
            </div>

            <div className="p-6 bg-slate-50 space-y-6">
              
              {/* HORÁRIO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário do Banho/Higiene</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  
                  {/* SELECT DE HORAS (00 a 23) */}
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer"
                    value={modalBanho.horario ? modalBanho.horario.split(':')[0] : "00"}
                    onChange={(e) => setModalBanho({ ...modalBanho, horario: `${e.target.value}:${modalBanho.horario ? modalBanho.horario.split(':')[1] : '00'}` })}
                  >
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => (
                      <option key={h} value={h}>{h}h</option>
                    ))}
                  </select>
                  
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  
                  {/* SELECT DE MINUTOS (Restrito a 4 opções) */}
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer"
                    value={modalBanho.horario ? modalBanho.horario.split(':')[1] : "00"}
                    onChange={(e) => setModalBanho({ ...modalBanho, horario: `${modalBanho.horario ? modalBanho.horario.split(':')[0] : '00'}:${e.target.value}` })}
                  >
                    <option value="00">00</option>
                    <option value="15">15</option>
                    <option value="30">30</option>
                    <option value="45">45</option>
                  </select>

                </div>
              </div>

              {/* TIPO DE BANHO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">Selecione o Tipo</label>
                <div className="grid grid-cols-1 gap-3">
                  {['No Leito', 'Aspersão', 'Higienização'].map(tipo => (
                    <button 
                      key={tipo}
                      onClick={() => setModalBanho({ ...modalBanho, tipo })}
                      className={`p-4 rounded-2xl border-2 font-black uppercase tracking-wide transition-all ${modalBanho.tipo === tipo ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-md scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-200'}`}
                    >
                      {tipo}
                    </button>
                  ))}
                </div>
              </div>

              {/* BOTÕES DE AÇÃO */}
              <div className="flex gap-3 pt-4 border-t border-slate-200">
                <button onClick={() => setModalBanho({ ...modalBanho, isOpen: false })} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">
                  Cancelar
                </button>
                <button 
                  disabled={!modalBanho.horario || !modalBanho.tipo}
                  onClick={salvarBanho}
                  className="flex-1 py-4 bg-green-600 hover:bg-green-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
                >
                  <CheckCircle2 size={18} /> Salvar
                </button>
              </div>

            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* ========================================================================= */}
      {/* MODAL: REGISTRO DE MUDANÇA DE DECÚBITO                                    */}
      {/* ========================================================================= */}
      {modalDecubito.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-indigo-500/20">
            
            {/* CABEÇALHO */}
            <div className="bg-indigo-600 p-5 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><RefreshCw size={20} /></div>
                <div>
                  <h2 className="text-lg font-black tracking-wide leading-tight">Mudança de Decúbito</h2>
                </div>
              </div>
              <button onClick={() => setModalDecubito({ ...modalDecubito, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors">
                <X size={24} />
              </button>
            </div>

            <div className="p-6 bg-slate-50 space-y-6">
              
              {/* HORÁRIO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário da Mudança</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  
                  {/* SELECT DE HORAS (00 a 23) */}
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer"
                    value={modalDecubito.horario ? modalDecubito.horario.split(':')[0] : "00"}
                    onChange={(e) => setModalDecubito({ ...modalDecubito, horario: `${e.target.value}:${modalDecubito.horario ? modalDecubito.horario.split(':')[1] : '00'}` })}
                  >
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => (
                      <option key={h} value={h}>{h}h</option>
                    ))}
                  </select>
                  
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  
                  {/* SELECT DE MINUTOS (Restrito a 4 opções) */}
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer"
                    value={modalDecubito.horario ? modalDecubito.horario.split(':')[1] : "00"}
                    onChange={(e) => setModalDecubito({ ...modalDecubito, horario: `${modalDecubito.horario ? modalDecubito.horario.split(':')[0] : '00'}:${e.target.value}` })}
                  >
                    <option value="00">00</option>
                    <option value="15">15</option>
                    <option value="30">30</option>
                    <option value="45">45</option>
                  </select>

                </div>
              </div>

              {/* POSIÇÃO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">Selecione a Posição</label>
                <div className="grid grid-cols-2 gap-3">
                  {['Dorso', 'Prona', 'DLE', 'DLD'].map(posicao => (
                    <button 
                      key={posicao}
                      onClick={() => setModalDecubito({ ...modalDecubito, posicao })}
                      className={`p-4 rounded-2xl border-2 font-black uppercase tracking-wide transition-all ${modalDecubito.posicao === posicao ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-md scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-200'}`}
                    >
                      {posicao}
                    </button>
                  ))}
                </div>
              </div>

              {/* BOTÕES DE AÇÃO */}
              <div className="flex gap-3 pt-4 border-t border-slate-200">
                <button onClick={() => setModalDecubito({ ...modalDecubito, isOpen: false })} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">
                  Cancelar
                </button>
                <button 
                  disabled={!modalDecubito.horario || !modalDecubito.posicao}
                  onClick={salvarDecubito}
                  className="flex-1 py-4 bg-green-600 hover:bg-green-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
                >
                  <CheckCircle2 size={18} /> Salvar
                </button>
              </div>

            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* ========================================================================= */}
      {/* MODAL: REGISTRO DE HIGIENE ORAL                                           */}
      {/* ========================================================================= */}
      {modalHigieneOral.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-indigo-500/20">
            <div className="bg-indigo-600 p-5 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Smile size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">Higiene Oral</h2>
              </div>
              <button onClick={() => setModalHigieneOral({ ...modalHigieneOral, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>
            <div className="p-6 bg-slate-50 space-y-6">
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário da Higiene Oral</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  
                  {/* SELECT DE HORAS (00 a 23) */}
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer"
                    value={modalHigieneOral.horario ? modalHigieneOral.horario.split(':')[0] : "00"}
                    onChange={(e) => setModalHigieneOral({ ...modalHigieneOral, horario: `${e.target.value}:${modalHigieneOral.horario ? modalHigieneOral.horario.split(':')[1] : '00'}` })}
                  >
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => (
                      <option key={h} value={h}>{h}h</option>
                    ))}
                  </select>
                  
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  
                  {/* SELECT DE MINUTOS (Restrito a 4 opções) */}
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer"
                    value={modalHigieneOral.horario ? modalHigieneOral.horario.split(':')[1] : "00"}
                    onChange={(e) => setModalHigieneOral({ ...modalHigieneOral, horario: `${modalHigieneOral.horario ? modalHigieneOral.horario.split(':')[0] : '00'}:${e.target.value}` })}
                  >
                    <option value="00">00</option>
                    <option value="15">15</option>
                    <option value="30">30</option>
                    <option value="45">45</option>
                  </select>

                </div>
              </div>
              <div className="flex gap-3 pt-2">
                <button onClick={() => setModalHigieneOral({ ...modalHigieneOral, isOpen: false })} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">Cancelar</button>
                <button disabled={!modalHigieneOral.horario} onClick={salvarHigieneOral} className="flex-1 py-4 bg-green-600 hover:bg-green-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"><CheckCircle2 size={18} /> Salvar</button>
              </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* ========================================================================= */}
      {/* MODAL: REGISTRO DE RAIO-X                                                 */}
      {/* ========================================================================= */}
      {modalRaioX.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-violet-500/20">
            <div className="bg-violet-600 p-5 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Bone size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">Raio-X</h2>
              </div>
              <button onClick={() => setModalRaioX({ ...modalRaioX, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>
            <div className="p-6 bg-slate-50 space-y-6">
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário do Raio-X</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  
                  {/* SELECT DE HORAS (00 a 23) */}
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-violet-300 font-black text-center text-2xl cursor-pointer"
                    value={modalRaioX.horario ? modalRaioX.horario.split(':')[0] : "00"}
                    onChange={(e) => setModalRaioX({ ...modalRaioX, horario: `${e.target.value}:${modalRaioX.horario ? modalRaioX.horario.split(':')[1] : '00'}` })}
                  >
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => (
                      <option key={h} value={h}>{h}h</option>
                    ))}
                  </select>
                  
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  
                  {/* SELECT DE MINUTOS (Restrito a 4 opções) */}
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-violet-300 font-black text-center text-2xl cursor-pointer"
                    value={modalRaioX.horario ? modalRaioX.horario.split(':')[1] : "00"}
                    onChange={(e) => setModalRaioX({ ...modalRaioX, horario: `${modalRaioX.horario ? modalRaioX.horario.split(':')[0] : '00'}:${e.target.value}` })}
                  >
                    <option value="00">00</option>
                    <option value="15">15</option>
                    <option value="30">30</option>
                    <option value="45">45</option>
                  </select>

                </div>
              </div>
              <div className="flex gap-3 pt-2">
                <button onClick={() => setModalRaioX({ ...modalRaioX, isOpen: false })} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">Cancelar</button>
                <button disabled={!modalRaioX.horario} onClick={salvarRaioX} className="flex-1 py-4 bg-green-600 hover:bg-green-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"><CheckCircle2 size={18} /> Salvar</button>
              </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* ========================================================================= */}
      {/* MODAL: REGISTRO DE HIGIENE ÍNTIMA                                         */}
      {/* ========================================================================= */}
      {modalHigieneIntima.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-indigo-500/20">
            <div className="bg-indigo-600 p-5 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><ShieldPlus size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">Higiene Íntima</h2>
              </div>
              <button onClick={() => setModalHigieneIntima({ ...modalHigieneIntima, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>
            <div className="p-6 bg-slate-50 space-y-6">
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário da Higiene Íntima</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  
                  {/* SELECT DE HORAS (00 a 23) */}
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer"
                    value={modalHigieneIntima.horario ? modalHigieneIntima.horario.split(':')[0] : "00"}
                    onChange={(e) => setModalHigieneIntima({ ...modalHigieneIntima, horario: `${e.target.value}:${modalHigieneIntima.horario ? modalHigieneIntima.horario.split(':')[1] : '00'}` })}
                  >
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => (
                      <option key={h} value={h}>{h}h</option>
                    ))}
                  </select>
                  
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  
                  {/* SELECT DE MINUTOS (Restrito a 4 opções) */}
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer"
                    value={modalHigieneIntima.horario ? modalHigieneIntima.horario.split(':')[1] : "00"}
                    onChange={(e) => setModalHigieneIntima({ ...modalHigieneIntima, horario: `${modalHigieneIntima.horario ? modalHigieneIntima.horario.split(':')[0] : '00'}:${e.target.value}` })}
                  >
                    <option value="00">00</option>
                    <option value="15">15</option>
                    <option value="30">30</option>
                    <option value="45">45</option>
                  </select>

                </div>
              </div>
              <div className="flex gap-3 pt-2">
                <button onClick={() => setModalHigieneIntima({ ...modalHigieneIntima, isOpen: false })} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">Cancelar</button>
                <button disabled={!modalHigieneIntima.horario} onClick={salvarHigieneIntima} className="flex-1 py-4 bg-green-600 hover:bg-green-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"><CheckCircle2 size={18} /> Salvar</button>
              </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* ========================================================================= */}
      {/* MODAL: REGISTRO DE ASPIRAÇÃO VAS                                          */}
      {/* ========================================================================= */}
      {modalAspiracao.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-indigo-500/20">
            
            {/* CABEÇALHO */}
            <div className="bg-indigo-600 p-5 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Wind size={20} /></div>
                <div>
                  <h2 className="text-lg font-black tracking-wide leading-tight">Aspiração VAS</h2>
                </div>
              </div>
              <button onClick={() => setModalAspiracao({ ...modalAspiracao, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors">
                <X size={24} />
              </button>
            </div>

            <div className="p-6 bg-slate-50 space-y-6">
              
              {/* HORÁRIO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário da Aspiração</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  
                  {/* SELECT DE HORAS (00 a 23) */}
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer"
                    value={modalAspiracao.horario ? modalAspiracao.horario.split(':')[0] : "00"}
                    onChange={(e) => setModalAspiracao({ ...modalAspiracao, horario: `${e.target.value}:${modalAspiracao.horario ? modalAspiracao.horario.split(':')[1] : '00'}` })}
                  >
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => (
                      <option key={h} value={h}>{h}h</option>
                    ))}
                  </select>
                  
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  
                  {/* SELECT DE MINUTOS (Restrito a 4 opções) */}
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer"
                    value={modalAspiracao.horario ? modalAspiracao.horario.split(':')[1] : "00"}
                    onChange={(e) => setModalAspiracao({ ...modalAspiracao, horario: `${modalAspiracao.horario ? modalAspiracao.horario.split(':')[0] : '00'}:${e.target.value}` })}
                  >
                    <option value="00">00</option>
                    <option value="15">15</option>
                    <option value="30">30</option>
                    <option value="45">45</option>
                  </select>

                </div>
              </div>

              {/* QUANTIDADE */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">Quantidade de Secreção</label>
                <div className="grid grid-cols-3 gap-2">
                  {['Pouca', 'Moderada', 'Abundante'].map(qtd => (
                    <button 
                      key={qtd}
                      onClick={() => setModalAspiracao({ ...modalAspiracao, quantidade: qtd })}
                      className={`p-2 rounded-xl border-2 font-bold text-xs uppercase tracking-wide transition-all ${modalAspiracao.quantidade === qtd ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-md scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-200'}`}
                    >
                      {qtd}
                    </button>
                  ))}
                </div>
              </div>

              {/* CARACTERÍSTICA */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">Característica</label>
                <div className="grid grid-cols-3 gap-2">
                  {['Fluida', 'Espessa', 'Sanguinol.'].map(carac => (
                    <button 
                      key={carac}
                      onClick={() => setModalAspiracao({ ...modalAspiracao, caracteristica: carac })}
                      className={`p-2 rounded-xl border-2 font-bold text-xs uppercase tracking-wide transition-all ${modalAspiracao.caracteristica === carac ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-md scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-200'}`}
                    >
                      {carac}
                    </button>
                  ))}
                </div>
              </div>

              {/* BOTÕES DE AÇÃO */}
              <div className="flex gap-3 pt-4 border-t border-slate-200">
                <button onClick={() => setModalAspiracao({ ...modalAspiracao, isOpen: false })} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">
                  Cancelar
                </button>
                <button 
                  disabled={!modalAspiracao.horario || !modalAspiracao.quantidade || !modalAspiracao.caracteristica}
                  onClick={salvarAspiracao}
                  className="flex-1 py-4 bg-green-600 hover:bg-green-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
                >
                  <CheckCircle2 size={18} /> Salvar
                </button>
              </div>

            </div>
          </div>
        </div>
        </ModalPortal>
      )}
    
      {/* ========================================================================= */}
      {/* MODAL: REGISTRO DE TROCA DE FRALDA                                        */}
      {/* ========================================================================= */}
      {modalFralda.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-indigo-500/20">
            
            {/* CABEÇALHO */}
            <div className="bg-indigo-600 p-5 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Package size={20} /></div>
                <div>
                  <h2 className="text-lg font-black tracking-wide leading-tight">Troca de Fralda</h2>
                </div>
              </div>
              <button onClick={() => setModalFralda({ ...modalFralda, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors">
                <X size={24} />
              </button>
            </div>

            <div className="p-6 bg-slate-50 space-y-6">
              
              {/* HORÁRIO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário da Troca</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  
                  {/* SELECT DE HORAS (00 a 23) */}
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer"
                    value={modalFralda.horario ? modalFralda.horario.split(':')[0] : "00"}
                    onChange={(e) => setModalFralda({ ...modalFralda, horario: `${e.target.value}:${modalFralda.horario ? modalFralda.horario.split(':')[1] : '00'}` })}
                  >
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => (
                      <option key={h} value={h}>{h}h</option>
                    ))}
                  </select>
                  
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  
                  {/* SELECT DE MINUTOS (Restrito a 4 opções) */}
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer"
                    value={modalFralda.horario ? modalFralda.horario.split(':')[1] : "00"}
                    onChange={(e) => setModalFralda({ ...modalFralda, horario: `${modalFralda.horario ? modalFralda.horario.split(':')[0] : '00'}:${e.target.value}` })}
                  >
                    <option value="00">00</option>
                    <option value="15">15</option>
                    <option value="30">30</option>
                    <option value="45">45</option>
                  </select>

                </div>
              </div>

              {/* EVACUAÇÃO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">Houve Evacuação?</label>
                <div className="grid grid-cols-2 gap-3">
                  <button 
                    onClick={() => setModalFralda({ ...modalFralda, evacuacao: "Sim" })}
                    className={`p-4 rounded-2xl border-2 font-black uppercase tracking-wide transition-all ${modalFralda.evacuacao === "Sim" ? 'border-orange-500 bg-orange-50 text-orange-700 shadow-md scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-orange-200'}`}
                  >
                    Sim
                  </button>
                  <button 
                    onClick={() => setModalFralda({ ...modalFralda, evacuacao: "Não", diarreica: false, quantidade: "" })}
                    className={`p-4 rounded-2xl border-2 font-black uppercase tracking-wide transition-all ${modalFralda.evacuacao === "Não" ? 'border-blue-500 bg-blue-50 text-blue-700 shadow-md scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-blue-200'}`}
                  >
                    Não
                  </button>
                </div>
              </div>

              {/* QUANTIDADE E DIARREICA (Aparecem apenas se Evacuação = Sim) */}
              {modalFralda.evacuacao === "Sim" && (
                <div className="animate-fadeIn space-y-4 bg-orange-50/50 p-4 rounded-2xl border border-orange-100">
                  
                  {/* QUANTIDADE */}
                  <div>
                    <label className="text-[10px] font-bold text-orange-800 mb-2 block text-center uppercase">Volume da Evacuação</label>
                    <div className="grid grid-cols-4 gap-2">
                      {['+', '++', '+++', '++++'].map(qtd => (
                        <button 
                          key={qtd}
                          onClick={() => setModalFralda({ ...modalFralda, quantidade: qtd })}
                          className={`p-2 rounded-xl border-2 font-black text-sm transition-all ${modalFralda.quantidade === qtd ? 'border-orange-500 bg-orange-500 text-white shadow-md scale-105' : 'border-orange-200 bg-white text-orange-600 hover:border-orange-300'}`}
                        >
                          {qtd}
                        </button>
                      ))}
                    </div>
                  </div>

                  {/* DIARREICA */}
                  <div className="pt-3 border-t border-orange-200/50">
                    <label className="flex items-center justify-center gap-3 cursor-pointer">
                      <input 
                        type="checkbox" 
                        className="w-6 h-6 text-orange-600 rounded-md focus:ring-orange-500 border-orange-300"
                        checked={modalFralda.diarreica}
                        onChange={(e) => setModalFralda({ ...modalFralda, diarreica: e.target.checked })}
                      />
                      <span className="text-sm font-black text-orange-800 uppercase">Fezes Diarreicas?</span>
                    </label>
                  </div>
                </div>
              )}

              {/* BOTÕES DE AÇÃO */}
              <div className="flex gap-3 pt-4 border-t border-slate-200">
                <button onClick={() => setModalFralda({ ...modalFralda, isOpen: false })} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">
                  Cancelar
                </button>
                <button 
                  // O botão só ativa se: tiver horário E (marcou Não OR (marcou Sim E escolheu a quantidade))
                  disabled={!modalFralda.horario || modalFralda.evacuacao === null || (modalFralda.evacuacao === "Sim" && !modalFralda.quantidade)}
                  onClick={salvarFralda}
                  className="flex-1 py-4 bg-green-600 hover:bg-green-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
                >
                  <CheckCircle2 size={18} /> Salvar
                </button>
              </div>

            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* ========================================================================= */}
      {/* MODAL: REGISTRO DE CURATIVO                                               */}
      {/* ========================================================================= */}
      {modalCurativo.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-indigo-500/20 my-auto">
            
            {/* CABEÇALHO */}
            <div className="bg-indigo-600 p-5 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Bandage size={20} /></div>
                <div>
                  <h2 className="text-lg font-black tracking-wide leading-tight">Registro de Curativo</h2>
                </div>
              </div>
              <button onClick={() => setModalCurativo({ ...modalCurativo, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors">
                <X size={24} />
              </button>
            </div>

            <div className="p-6 bg-slate-50 space-y-6 overflow-y-auto max-h-[70vh]">
              
              {/* HORÁRIO (RELÓGIO RESTRITO 00/15/30/45) */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário da Troca/Avaliação</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer appearance-none"
                    value={modalCurativo.horario ? modalCurativo.horario.split(':')[0] : "00"}
                    onChange={(e) => setModalCurativo({ ...modalCurativo, horario: `${e.target.value}:${modalCurativo.horario ? modalCurativo.horario.split(':')[1] : '00'}` })}
                  >
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => (
                      <option key={h} value={h}>{h}h</option>
                    ))}
                  </select>
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  <select 
                    className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer appearance-none"
                    value={modalCurativo.horario ? modalCurativo.horario.split(':')[1] : "00"}
                    onChange={(e) => setModalCurativo({ ...modalCurativo, horario: `${modalCurativo.horario ? modalCurativo.horario.split(':')[0] : '00'}:${e.target.value}` })}
                  >
                    <option value="00">00</option>
                    <option value="15">15</option>
                    <option value="30">30</option>
                    <option value="45">45</option>
                  </select>
                </div>
              </div>

              {/* TIPO DE CURATIVO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">Tipo de Curativo</label>
                <div className="grid grid-cols-2 gap-2">
                  {Object.keys(OPCOES_CURATIVO).map(tipo => (
                    <button 
                      key={tipo}
                      onClick={() => setModalCurativo({ ...modalCurativo, tipo, localizacao: "" })}
                      className={`p-3 rounded-xl border-2 font-bold text-xs uppercase tracking-wide transition-all ${modalCurativo.tipo === tipo ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-md scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-200'}`}
                    >
                      {tipo}
                    </button>
                  ))}
                </div>
              </div>

              {/* LOCALIZAÇÃO (Aparece apenas após escolher o Tipo) */}
              {modalCurativo.tipo && (
                <div className="animate-fadeIn bg-indigo-50/50 p-4 rounded-2xl border border-indigo-100">
                  <label className="text-xs font-bold text-indigo-800 mb-3 block text-center uppercase">Localização ({modalCurativo.tipo})</label>
                  <div className="grid grid-cols-2 gap-2">
                    {OPCOES_CURATIVO[modalCurativo.tipo].map(local => (
                      <button 
                        key={local}
                        onClick={() => setModalCurativo({ ...modalCurativo, localizacao: local })}
                        className={`p-2 rounded-xl border-2 font-bold text-[11px] uppercase transition-all ${modalCurativo.localizacao === local ? 'border-indigo-500 bg-indigo-500 text-white shadow-md scale-105' : 'border-indigo-200 bg-white text-indigo-700 hover:border-indigo-300'}`}
                      >
                        {local}
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* BOTÕES DE AÇÃO */}
              <div className="flex gap-3 pt-4 border-t border-slate-200 shrink-0">
                <button onClick={() => setModalCurativo({ ...modalCurativo, isOpen: false })} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">
                  Cancelar
                </button>
                <button 
                  disabled={!modalCurativo.horario || !modalCurativo.tipo || !modalCurativo.localizacao}
                  onClick={salvarCurativo}
                  className="flex-1 py-4 bg-green-600 hover:bg-green-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
                >
                  <CheckCircle2 size={18} /> Salvar
                </button>
              </div>

            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* ========================================================================= */}
      {/* MODAL: RELATÓRIO DE ENFERMAGEM GERADO                                     */}
      {/* ========================================================================= */}
      {modalRelatorio.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-indigo-500/20 my-auto">
            
            <div className="bg-indigo-600 p-5 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><FileText size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">Anotação de Enfermagem</h2>
              </div>
              <button onClick={() => setModalRelatorio({ isOpen: false, texto: "" })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors">
                <X size={24} />
              </button>
            </div>

            <div className="p-6 bg-slate-50 flex flex-col gap-4">
              <p className="text-sm text-slate-500 font-medium">
                O texto abaixo foi gerado automaticamente e ordenado por horário. Você pode editá-lo livremente antes de copiar.
              </p>
              
              <textarea 
                className="w-full h-80 p-4 border border-slate-200 rounded-xl text-sm text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-mono bg-white shadow-inner resize-none"
                value={modalRelatorio.texto}
                onChange={(e) => setModalRelatorio({ ...modalRelatorio, texto: e.target.value })}
              />
              
              <div className="flex gap-3 pt-2">
                <button onClick={() => setModalRelatorio({ isOpen: false, texto: "" })} className="px-6 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">
                  Fechar
                </button>
                <button 
                  onClick={() => {
                    navigator.clipboard.writeText(modalRelatorio.texto);
                    alert("Anotação copiada com sucesso para a área de transferência!");
                  }}
                  className="flex-1 py-4 bg-indigo-600 hover:bg-indigo-700 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
                >
                  <Copy size={20} /> Copiar Texto
                </button>
              </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/*  */}
      {/* MODAL: ACESSO PERIFÉRICO */}
      {/*  */}
      {modalAcesso.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-indigo-500/20 my-auto">
            <div className="bg-indigo-600 p-5 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Syringe size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">Acesso Periférico</h2>
              </div>
              <button onClick={() => setModalAcesso({ ...modalAcesso, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>

            <div className="p-6 bg-slate-50 space-y-6 overflow-y-auto max-h-[70vh]">
              {/* HORÁRIO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário da Punção</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  <select className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalAcesso.horario ? modalAcesso.horario.split(':')[0] : "00"} onChange={(e) => setModalAcesso({ ...modalAcesso, horario: `${e.target.value}:${modalAcesso.horario ? modalAcesso.horario.split(':')[1] : '00'}` })}>
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => <option key={h} value={h}>{h}h</option>)}
                  </select>
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  <select className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalAcesso.horario ? modalAcesso.horario.split(':')[1] : "00"} onChange={(e) => setModalAcesso({ ...modalAcesso, horario: `${modalAcesso.horario ? modalAcesso.horario.split(':')[0] : '00'}:${e.target.value}` })}>
                    {['00','15','30','45'].map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>

              {/* LOCAL */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">Local da Punção</label>
                <div className="grid grid-cols-2 gap-2">
                  {['MSD', 'MSE', 'MID', 'MIE', 'Jugular Externa D', 'Jugular Externa E'].map(local => (
                    <button key={local} onClick={() => setModalAcesso({ ...modalAcesso, local })} className={`p-3 rounded-xl border-2 font-bold text-xs uppercase tracking-wide transition-all ${modalAcesso.local === local ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-md scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-200'}`}>{local}</button>
                  ))}
                </div>
              </div>

              {/* CALIBRE */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">Calibre do Jelco</label>
                <div className="grid grid-cols-3 gap-2">
                  {[
                    { val: '14G', cor: 'bg-orange-500' }, { val: '16G', cor: 'bg-gray-400' }, 
                    { val: '18G', cor: 'bg-green-500' }, { val: '20G', cor: 'bg-pink-400' }, 
                    { val: '22G', cor: 'bg-blue-500' }, { val: '24G', cor: 'bg-yellow-400' }
                  ].map(cal => (
                    <button key={cal.val} onClick={() => setModalAcesso({ ...modalAcesso, calibre: cal.val })} className={`relative p-3 rounded-xl border-2 font-black text-sm transition-all overflow-hidden ${modalAcesso.calibre === cal.val ? 'border-indigo-500 text-indigo-800 shadow-md scale-105' : 'border-slate-200 bg-white text-slate-600 hover:border-indigo-200'}`}>
                      <div className={`absolute top-0 left-0 w-full h-1 ${cal.cor}`}></div>
                      {cal.val}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex gap-3 pt-4 border-t border-slate-200 shrink-0">
                <button onClick={() => setModalAcesso({ ...modalAcesso, isOpen: false })} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">Cancelar</button>
                <button disabled={!modalAcesso.horario || !modalAcesso.local || !modalAcesso.calibre} onClick={salvarAcesso} className="flex-1 py-4 bg-green-600 hover:bg-green-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"><CheckCircle2 size={18} /> Salvar</button>
              </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/*  */}
      {/* MODAL: TRICOTOMIA */}
      {/*  */}
      {modalTricotomia.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-indigo-500/20">
            <div className="bg-indigo-600 p-5 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Scissors size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">Tricotomia</h2>
              </div>
              <button onClick={() => setModalTricotomia({ ...modalTricotomia, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>
            <div className="p-6 bg-slate-50 space-y-6">
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  <select className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalTricotomia.horario ? modalTricotomia.horario.split(':')[0] : "00"} onChange={(e) => setModalTricotomia({ ...modalTricotomia, horario: `${e.target.value}:${modalTricotomia.horario ? modalTricotomia.horario.split(':')[1] : '00'}` })}>
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => <option key={h} value={h}>{h}h</option>)}
                  </select>
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  <select className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalTricotomia.horario ? modalTricotomia.horario.split(':')[1] : "00"} onChange={(e) => setModalTricotomia({ ...modalTricotomia, horario: `${modalTricotomia.horario ? modalTricotomia.horario.split(':')[0] : '00'}:${e.target.value}` })}>
                    {['00','15','30','45'].map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">Local</label>
                <div className="grid grid-cols-2 gap-2">
                  {['Cabelo', 'Face', 'Tórax', 'Abdome', 'MMSS', 'MMII', 'Região Púbica'].map(local => {
                    const selecionado = (modalTricotomia.locais || []).includes(local);
                    return (
                      <button key={local} onClick={() => setModalTricotomia({
                        ...modalTricotomia,
                        locais: selecionado
                          ? modalTricotomia.locais.filter(l => l !== local)  // remove se já selecionado
                          : [...modalTricotomia.locais, local]               // adiciona se não selecionado
                      })} className={`p-3 rounded-xl border-2 font-bold text-xs uppercase tracking-wide transition-all ${local === 'Região Púbica' ? 'col-span-2' : ''} ${selecionado ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-md scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-200'}`}>{local}</button>
                    );
                  })}
                </div>
              </div>
              <div className="flex gap-3 pt-4 border-t border-slate-200">
                <button onClick={() => setModalTricotomia({ ...modalTricotomia, isOpen: false })} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">Cancelar</button>
                <button disabled={!modalTricotomia.horario || (modalTricotomia.locais || []).length === 0} onClick={salvarTricotomia} className="flex-1 py-4 bg-green-600 hover:bg-green-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"><CheckCircle2 size={18} /> Salvar</button>
              </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/*  */}
      {/* MODAL: CRIOTERAPIA */}
      {/*  */}
      {modalCrioterapia.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-indigo-500/20">
            <div className="bg-indigo-600 p-5 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Snowflake size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">Crioterapia</h2>
              </div>
              <button onClick={() => setModalCrioterapia({ ...modalCrioterapia, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>
            <div className="p-6 bg-slate-50 space-y-6">
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário da Crioterapia</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  <select className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalCrioterapia.horario ? modalCrioterapia.horario.split(':')[0] : "00"} onChange={(e) => setModalCrioterapia({ ...modalCrioterapia, horario: `${e.target.value}:${modalCrioterapia.horario ? modalCrioterapia.horario.split(':')[1] : '00'}` })}>
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => <option key={h} value={h}>{h}h</option>)}
                  </select>
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  <select className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalCrioterapia.horario ? modalCrioterapia.horario.split(':')[1] : "00"} onChange={(e) => setModalCrioterapia({ ...modalCrioterapia, horario: `${modalCrioterapia.horario ? modalCrioterapia.horario.split(':')[0] : '00'}:${e.target.value}` })}>
                    {['00','15','30','45'].map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>
              <div className="flex gap-3 pt-4 border-t border-slate-200">
                <button onClick={() => setModalCrioterapia({ ...modalCrioterapia, isOpen: false })} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">Cancelar</button>
                <button disabled={!modalCrioterapia.horario} onClick={salvarCrioterapia} className="flex-1 py-4 bg-green-600 hover:bg-green-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"><CheckCircle2 size={18} /> Salvar</button>
              </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/*  */}
      {/* MODAL: INSULINA                                                           */}
      {/*  */}
      {modalInsulina.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-indigo-500/20">
            <div className="bg-indigo-600 p-5 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Activity size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">Insulina</h2>
              </div>
              <button onClick={() => setModalInsulina({ ...modalInsulina, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>
            <div className="p-6 bg-slate-50 space-y-6">
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  <select className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalInsulina.horario ? modalInsulina.horario.split(':')[0] : "00"} onChange={(e) => setModalInsulina({ ...modalInsulina, horario: `${e.target.value}:${modalInsulina.horario ? modalInsulina.horario.split(':')[1] : '00'}` })}>
                    {Array.from({length: 24}, (_, i) => String(i).padStart(2, '0')).map(h => <option key={h} value={h}>{h}h</option>)}
                  </select>
                  <span className="text-3xl font-black text-slate-300 pb-1">:</span>
                  <select className="w-24 p-3 bg-slate-50 border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-2xl cursor-pointer appearance-none" value={modalInsulina.horario ? modalInsulina.horario.split(':')[1] : "00"} onChange={(e) => setModalInsulina({ ...modalInsulina, horario: `${modalInsulina.horario ? modalInsulina.horario.split(':')[0] : '00'}:${e.target.value}` })}>
                    {['00','15','30','45'].map(m => <option key={m} value={m}>{m}</option>)}
                  </select>
                </div>
              </div>
              
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">Tipo de Insulina</label>
                <div className="grid grid-cols-2 gap-3">
                  {[
                    { valor: 'NPH', desc: 'Intermediária' },
                    { valor: 'Regular', desc: 'Rápida' },
                    { valor: 'Ultrarrápida', desc: 'Asparte/Lispro/Glulisina' },
                    { valor: 'Prolongada', desc: 'Glargina/Detemir/Degludeca' }
                  ].map(t => (
                    <button key={t.valor} onClick={() => setModalInsulina({ ...modalInsulina, tipo: t.valor })} className={`p-3 rounded-2xl border-2 font-black uppercase tracking-wide transition-all flex flex-col items-center ${modalInsulina.tipo === t.valor ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-md scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-200'}`}>
                      <span className="text-sm">{t.valor}</span>
                      <span className="text-[9px] font-semibold normal-case tracking-normal opacity-70 mt-0.5 text-center">{t.desc}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Dose (UI)</label>
                <div className="flex items-center justify-center gap-3">
                  <input 
                    type="number" 
                    min="1"
                    className="w-32 p-4 border border-slate-200 rounded-2xl text-indigo-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-3xl shadow-inner bg-white"
                    value={modalInsulina.dose}
                    onChange={(e) => setModalInsulina({ ...modalInsulina, dose: e.target.value })}
                  />
                  <span className="text-xl font-bold text-slate-400">UI</span>
                </div>
              </div>

              <div className="flex gap-3 pt-4 border-t border-slate-200">
                <button onClick={() => setModalInsulina({ ...modalInsulina, isOpen: false })} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">Cancelar</button>
                <button disabled={!modalInsulina.horario || !modalInsulina.tipo || !modalInsulina.dose} onClick={salvarInsulina} className="flex-1 py-4 bg-green-600 hover:bg-green-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"><CheckCircle2 size={18} /> Salvar</button>
              </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/*  */}
      {/* MODAL: RCP / PCR (Simplificado - Técnico) */}
      {/*  */}
      {modalRCPTecnico.isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden border-4 border-indigo-500/20 animate-fade-in">
            <div className="bg-indigo-600 p-5 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><HeartPulse size={20} /></div>
                <h2 className="text-lg font-black">Registro de RCP</h2>
              </div>
              <button onClick={() => setModalRCPTecnico({ ...modalRCPTecnico, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>

            <div className="p-6 bg-slate-50 space-y-5">

              {/* HORÁRIO DA PCR */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário da PCR</label>
                <input
                  type="time"
                  value={modalRCPTecnico.horarioPCR}
                  onChange={(e) => setModalRCPTecnico({ ...modalRCPTecnico, horarioPCR: e.target.value })}
                  className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-black text-center text-lg cursor-pointer"
                />
              </div>

              {/* TEMPO DE RCP */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Tempo de RCP (minutos)</label>
                <div className="flex items-center justify-center gap-2">
                  <div className="flex items-center bg-white border border-slate-200 rounded-xl overflow-hidden">
                    <button
                      onClick={() => {
                        const val = parseInt(modalRCPTecnico.tempoRCP || '0');
                        if (val > 0) setModalRCPTecnico({ ...modalRCPTecnico, tempoRCP: String(val - 1) });
                      }}
                      className="px-4 py-3 text-slate-500 hover:bg-slate-100 font-bold text-lg"
                    >−</button>
                    <input
                      type="number"
                      min="0"
                      max="120"
                      value={modalRCPTecnico.tempoRCP}
                      onChange={(e) => setModalRCPTecnico({ ...modalRCPTecnico, tempoRCP: e.target.value })}
                      className="w-20 py-3 text-center text-2xl font-black text-slate-700 outline-none border-x border-slate-200"
                    />
                    <button
                      onClick={() => {
                        const val = parseInt(modalRCPTecnico.tempoRCP || '0');
                        setModalRCPTecnico({ ...modalRCPTecnico, tempoRCP: String(val + 1) });
                      }}
                      className="px-4 py-3 text-slate-500 hover:bg-slate-100 font-bold text-lg"
                    >+</button>
                  </div>
                  <span className="text-sm font-bold text-slate-400">min</span>
                </div>
              </div>

              {/* DESFECHO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">Desfecho</label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={() => setModalRCPTecnico({ ...modalRCPTecnico, desfecho: 'RCE' })}
                    className={`p-4 rounded-xl border-2 font-bold text-sm uppercase tracking-wide transition-all ${
                      modalRCPTecnico.desfecho === 'RCE'
                        ? 'border-emerald-500 bg-emerald-50 text-emerald-700 shadow-md scale-[1.02]'
                        : 'border-slate-200 bg-white text-slate-500 hover:border-emerald-200'
                    }`}
                  >
                    RCE
                  </button>
                  <button
                    onClick={() => setModalRCPTecnico({ ...modalRCPTecnico, desfecho: 'Óbito' })}
                    className={`p-4 rounded-xl border-2 font-bold text-sm uppercase tracking-wide transition-all ${
                      modalRCPTecnico.desfecho === 'Óbito'
                        ? 'border-red-500 bg-red-50 text-red-700 shadow-md scale-[1.02]'
                        : 'border-slate-200 bg-white text-slate-500 hover:border-red-200'
                    }`}
                  >
                    Óbito
                  </button>
                </div>
              </div>

              <div className="flex gap-3 pt-4 border-t border-slate-200">
                <button onClick={() => setModalRCPTecnico({ ...modalRCPTecnico, isOpen: false })} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">Cancelar</button>
                <button
                  disabled={!modalRCPTecnico.horarioPCR || !modalRCPTecnico.desfecho}
                  onClick={salvarRCPTecnico}
                  className="flex-1 py-4 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
                >
                  <HeartPulse size={18} /> Salvar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ========================================================================= */}
      {/* MODAL: SAÍDA PARA PROCEDIMENTO                                            */}
      {/* ========================================================================= */}
      {modalSaidaProcedimento.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-indigo-500/20 my-auto">
            {/* CABEÇALHO */}
            <div className="bg-indigo-600 p-5 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Ambulance size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">Saída Para Procedimento</h2>
              </div>
              <button onClick={() => setModalSaidaProcedimento({ ...modalSaidaProcedimento, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors">
                <X size={24} />
              </button>
            </div>
            <div className="p-6 bg-slate-50 space-y-6 overflow-y-auto max-h-[70vh]">

              {/* DATA */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Data</label>
                <input 
                  type="date" 
                  value={modalSaidaProcedimento.data}
                  onChange={(e) => setModalSaidaProcedimento({ ...modalSaidaProcedimento, data: e.target.value })}
                  className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-bold text-center"
                />
              </div>

              {/* HORÁRIO DE SAÍDA */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário de Saída</label>
                <input 
                  type="time" 
                  value={modalSaidaProcedimento.horarioSaida}
                  onChange={(e) => setModalSaidaProcedimento({ ...modalSaidaProcedimento, horarioSaida: e.target.value })}
                  className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-bold text-center"
                />
              </div>

              {/* HORÁRIO DE CHEGADA */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Horário de Chegada</label>
                <input 
                  type="time" 
                  value={modalSaidaProcedimento.horarioChegada}
                  onChange={(e) => setModalSaidaProcedimento({ ...modalSaidaProcedimento, horarioChegada: e.target.value })}
                  className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 font-bold text-center"
                />
              </div>

              {/* PROCEDIMENTO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">Procedimento</label>
                <div className="grid grid-cols-2 gap-2">
                  {['TC', 'US', 'ECO', 'EDA', 'Traqueostomia (TQT)', 'Cirurgia Abdominal', 'Outro'].map(proc => (
                    <button key={proc} type="button" onClick={() => setModalSaidaProcedimento({ ...modalSaidaProcedimento, procedimento: proc })} className={`p-3 rounded-xl border-2 font-bold text-xs uppercase tracking-wide transition-all ${modalSaidaProcedimento.procedimento === proc ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-md scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-200'}`}>{proc}</button>
                  ))}
                </div>
                {modalSaidaProcedimento.procedimento === 'Outro' && (
                  <input 
                    type="text" 
                    value={modalSaidaProcedimento.procedimentoOutro}
                    onChange={(e) => setModalSaidaProcedimento({ ...modalSaidaProcedimento, procedimentoOutro: e.target.value })}
                    placeholder="Descreva o procedimento"
                    className="w-full mt-2 p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 text-sm"
                  />
                )}
              </div>

              {/* EQUIPE DE TRANSPORTE */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">Equipe de Transporte</label>
                <div className="grid grid-cols-2 gap-2">
                  {['Transporte Sanitário - USB', 'SAMU - USA'].map(equipe => (
                    <button key={equipe} type="button" onClick={() => setModalSaidaProcedimento({ ...modalSaidaProcedimento, equipe })} className={`p-3 rounded-xl border-2 font-bold text-xs uppercase tracking-wide transition-all ${modalSaidaProcedimento.equipe === equipe ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-md scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-200'}`}>{equipe}</button>
                  ))}
                </div>
              </div>

              {/* OBSERVAÇÃO */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Observação (opcional)</label>
                <textarea 
                  value={modalSaidaProcedimento.observacao}
                  onChange={(e) => setModalSaidaProcedimento({ ...modalSaidaProcedimento, observacao: e.target.value })}
                  placeholder="Ex: acompanhado por enfermeiro, monitorização durante transporte..."
                  className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300 text-sm resize-none h-20"
                />
              </div>

              <div className="flex gap-3 pt-4 border-t border-slate-200">
                <button onClick={() => setModalSaidaProcedimento({ ...modalSaidaProcedimento, isOpen: false })} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">Cancelar</button>
                <button disabled={!modalSaidaProcedimento.horarioSaida || !modalSaidaProcedimento.procedimento} onClick={salvarSaidaProcedimento} className="flex-1 py-4 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"><CheckCircle2 size={18} /> Salvar</button>
              </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* MODAL HGT < 80 — CORREÇÃO COM GH50% */}
      {modalHGT && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-indigo-500/20">
            <div className="bg-indigo-600 p-5 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><TestTube size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">HGT &lt; 80</h2>
              </div>
              <button onClick={() => setModalHGT(null)} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>
            <div className="p-6 bg-slate-50 space-y-6">
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Glicemia Registrada</label>
                <div className="flex items-center justify-center gap-2 bg-white p-2 border border-slate-200 rounded-2xl shadow-inner">
                  <span className="px-4 py-3 bg-slate-50 border border-slate-200 rounded-xl text-red-600 font-black text-center text-2xl">{modalHGT.valor}</span>
                  <span className="text-xl font-bold text-slate-400">mg/dL</span>
                </div>
                <p className="text-center text-xs text-slate-500 mt-2 font-medium">
                  Horário: <b className="text-slate-700">{modalHGT.hora}</b> · Data: <b className="text-slate-700">{modalHGT.dataBR}</b>
                </p>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-600 mb-3 block text-center">Corrigida com GH50%?</label>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={() => setCorrecaoGH50('S')}
                    className={`p-4 rounded-2xl border-2 font-black uppercase tracking-wide transition-all flex flex-col items-center ${correcaoGH50 === 'S' ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-md scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-200'}`}
                  >
                    <span className="text-sm">S</span>
                    <span className="text-[9px] font-semibold normal-case tracking-normal opacity-70 mt-0.5">Sim</span>
                  </button>
                  <button
                    onClick={() => setCorrecaoGH50('N')}
                    className={`p-4 rounded-2xl border-2 font-black uppercase tracking-wide transition-all flex flex-col items-center ${correcaoGH50 === 'N' ? 'border-indigo-500 bg-indigo-50 text-indigo-700 shadow-md scale-[1.02]' : 'border-slate-200 bg-white text-slate-500 hover:border-indigo-200'}`}
                  >
                    <span className="text-sm">N</span>
                    <span className="text-[9px] font-semibold normal-case tracking-normal opacity-70 mt-0.5">Não</span>
                  </button>
                </div>
              </div>

              <div className="flex gap-3 pt-4 border-t border-slate-200">
                <button onClick={() => setModalHGT(null)} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">Cancelar</button>
                <button
                  disabled={!correcaoGH50 || salvandoHGT}
                  onClick={confirmarRegistroHGT}
                  className="flex-1 py-4 bg-green-600 hover:bg-green-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
                >
                  <CheckCircle2 size={18} /> {salvandoHGT ? 'Salvando...' : 'Salvar'}
                </button>
              </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* ALERTA DE BEXIGOMA — POSSÍVEL RETENÇÃO URINÁRIA */}
      {alertaBexigoma && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-amber-500/20">
            <div className="bg-amber-500 p-5 text-white flex justify-between items-center">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><AlertTriangle size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">Alerta de Bexigoma</h2>
              </div>
              <button onClick={fecharAlertaBexigoma} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>
            <div className="p-6 bg-slate-50 space-y-4">
              <div className="text-center">
                <p className="text-sm font-bold text-slate-700">Possível retenção urinária!</p>
                <p className="text-xs text-slate-500 mt-1">
                  AVISE O ENFERMEIRO
                </p>
              </div>
              <button onClick={fecharAlertaBexigoma} className="w-full py-3 bg-slate-800 hover:bg-slate-900 text-white font-black rounded-xl uppercase tracking-wider">Entendi</button>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* MODAL DE CONFIRMAÇÃO DE CALAFRIOS */}
      {confirmarCalafrios && (
        <ModalPortal>
          <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
            <div className="bg-white w-full max-w-sm rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-amber-500/20">
              <div className="bg-amber-500 p-5 text-white flex justify-between items-center">
                <div className="flex items-center gap-3">
                  <div className="bg-white/20 p-2 rounded-full"><AlertTriangle size={20} /></div>
                  <h2 className="text-lg font-black tracking-wide leading-tight">Reportar Calafrios</h2>
                </div>
                <button onClick={() => setConfirmarCalafrios(false)} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
              </div>
              <div className="p-6 bg-slate-50">
                <p className="text-sm text-slate-700 font-semibold text-center">
                  Você confirma que o paciente apresentou calafrios hoje?
                </p>
                <div className="flex gap-3 mt-6">
                  <button
                    onClick={() => setConfirmarCalafrios(false)}
                    className="flex-1 py-3 text-sm font-bold text-slate-600 bg-slate-200 hover:bg-slate-300 rounded-xl transition-colors"
                  >
                    Cancelar
                  </button>
                  <button
                    onClick={reportarCalafrios}
                    className="flex-1 py-3 text-sm font-bold text-white bg-amber-500 hover:bg-amber-600 rounded-xl transition-colors"
                  >
                    Confirmar
                  </button>
                </div>
              </div>
            </div>
          </div>
        </ModalPortal>
      )}

      <CVCInsercaoModal
        isOpen={showCVCModal}
        onClose={() => setShowCVCModal(false)}
        currentPatient={currentPatient}
        updateNested={updateNested}
        handleBlurSave={handleBlurSave}
        listaProfissionais={listaProfissionais}
      />
  
      <SVDInsercaoModal
        isOpen={showSVDModal}
        onClose={() => setShowSVDModal(false)}
        currentPatient={currentPatient}
        updateNested={updateNested}
        handleBlurSave={handleBlurSave}
        listaProfissionais={listaProfissionais}
      />

      {/* MODAL: REGISTROS DO DIA (TECNOLOGIA / ENFERMAGEM) */}
      {showRegistrosTech && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-2 sm:p-4 text-left">
          <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden flex flex-col max-h-[95vh] animate-fadeIn border-4 border-indigo-500/20">

            <div className="bg-indigo-700 p-4 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><ClipboardList size={20} /></div>
                <h2 className="text-lg font-black tracking-wide">Registros do Dia</h2>
              </div>
              <button onClick={() => setShowRegistrosTech(false)} className="p-1 hover:bg-white/20 rounded-xl transition-colors">
                <X size={24} />
              </button>
            </div>

            <div className="p-5 bg-slate-50 overflow-y-auto space-y-3">
              {(() => {
                // DIA LÓGICO (07h às 06h) — mesmo critério do BH
                const diaLogico = (d) => {
                  if (!d || isNaN(d.getTime())) return null;
                  const c = new Date(d);
                  if (c.getHours() < 7) c.setDate(c.getDate() - 1);
                  return `${c.getFullYear()}-${String(c.getMonth() + 1).padStart(2, '0')}-${String(c.getDate()).padStart(2, '0')}`;
                };

                const hojeKey = diaLogico(new Date());
                const enf = currentPatient.enfermagem || {};

                // Mapa: array → rótulo e campos de data/hora de cada um
                const FONTES = [
                  { key: 'historico_dieta_vo', tipo: 'Dieta VO', campoData: 'dataHoraRegistro', campoHora: 'horarioRefeicao' },
                  { key: 'historico_banho', tipo: 'Banho', campoData: 'dataHoraRegistro', campoHora: 'horario' },
                  { key: 'historico_decubito', tipo: 'Mudança de Decúbito', campoData: 'dataHoraRegistro', campoHora: 'horario' },
                  { key: 'historico_higiene_oral', tipo: 'Higiene Oral', campoData: 'dataHoraRegistro', campoHora: 'horario' },
                  { key: 'historico_higiene_intima', tipo: 'Higiene Íntima', campoData: 'dataHoraRegistro', campoHora: 'horario' },
                  { key: 'historico_raio_x', tipo: 'Raio-X', campoData: 'dataHoraRegistro', campoHora: 'horario' },
                  { key: 'historico_aspiracao_vas', tipo: 'Aspiração VAS', campoData: 'dataHoraRegistro', campoHora: 'horario' },
                  { key: 'historico_fralda', tipo: 'Troca de Fralda', campoData: 'dataHoraRegistro', campoHora: 'horario' },
                  { key: 'historico_curativo', tipo: 'Curativo', campoData: 'dataHoraRegistro', campoHora: 'horario' },
                  { key: 'historico_acesso', tipo: 'Acesso Periférico', campoData: 'dataHoraRegistro', campoHora: 'horario' },
                  { key: 'historico_tricotomia', tipo: 'Tricotomia', campoData: 'dataHoraRegistro', campoHora: 'horario' },
                  { key: 'historico_crioterapia', tipo: 'Crioterapia', campoData: 'dataHoraRegistro', campoHora: 'horario' },
                  { key: 'historico_insulina', tipo: 'Insulina', campoData: 'dataHoraRegistro', campoHora: 'horario' },
                  { key: 'historico_rcp_pcr', tipo: 'RCP / PCR', campoData: 'dataHoraRegistro', campoHora: 'horarioPCR' },
                  { key: 'historicoSaidaProcedimento', tipo: 'Saída p/ Procedimento', campoData: 'registradoEm', campoHora: 'horarioSaida' },
                ];

                // Coleta e filtra pelo dia lógico
                const registros = FONTES.flatMap(fonte => {
                  const lista = Array.isArray(enf[fonte.key]) ? enf[fonte.key] : [];
                  return lista.map((r, i) => {
                    const dataRef = r?.[fonte.campoData] || r?.dataHoraRegistro || '';
                    return {
                      ...r,
                      _rotulo: fonte.tipo,
                      _hora: r?.[fonte.campoHora] || r?.horario || '',
                      _dataRef: dataRef,
                      _source: fonte.key,
                      _index: i
                    };
                  });
                })
                  .filter(r => {
                    const chave = diaLogico(new Date(r._dataRef));
                    // Fallback: registros antigos com campo `data` (DD/MM/AAAA) vindo de outros módulos
                    if (!chave && r?.data) {
                      const p = String(r.data).split(/[\/-]/);
                      if (p.length === 3) {
                        const iso = p[0].length === 4 ? r.data : `${p[2]}-${p[1]}-${p[0]}`;
                        return diaLogico(new Date(`${iso}T${r._hora || '00:00'}:00`)) === hojeKey;
                      }
                    }
                    return chave === hojeKey;
                  })
                  .sort((a, b) => (a._hora || '').localeCompare(b._hora || ''));

                if (registros.length === 0) {
                  return (
                    <div className="text-center py-10 text-slate-400">
                      <ClipboardList size={40} className="mx-auto mb-3 opacity-40" />
                      <p className="font-bold">Nenhum registro hoje.</p>
                    </div>
                  );
                }

                const descrever = (r) => {
                  switch (r._source) {
                    case 'historico_dieta_vo': {
                      const descreverConsumo = (pct) => {
                        if (pct === null || pct === undefined) return null;
                        const n = Number(pct);
                        if (isNaN(n)) return null;
                        if (n === 100) return '100% (aceitou tudo)';
                        if (n === 75) return '75% (sobra 1/4)';
                        if (n === 50) return '50% (sobra metade)';
                        if (n === 25) return '25% (sobra 3/4)';
                        if (n === 0) return '0% (recusou)';
                        return `${n}%`;
                      };

                      const partes = [];
                      if (r.tiposOferecidos?.solida) {
                        const d = descreverConsumo(r.consumo?.solida);
                        partes.push(`sólida ${d || 'sem avaliação'}`);
                      }
                      if (r.tiposOferecidos?.liquida) {
                        const d = descreverConsumo(r.consumo?.liquida);
                        partes.push(`líquida ${d || 'sem avaliação'}`);
                      }

                      const refeicao = r.tipoRefeicao || 'Refeição';
                      return partes.length
                        ? `${refeicao} — ${partes.join(' | ')}`
                        : `${refeicao} — oferta registrada sem avaliação de consumo`;
                    }
                    case 'historico_banho':
                      return `Banho ${r.tipo || 'não especificado'}`;
                    case 'historico_decubito':
                      return `Posição: ${r.posicao || 'N/I'}`;
                    case 'historico_higiene_oral':
                      return 'Higiene oral realizada';
                    case 'historico_higiene_intima':
                      return 'Higiene íntima realizada';
                    case 'historico_raio_x':
                      return 'Raio-X realizado';
                    case 'historico_aspiracao_vas':
                      return `${r.quantidade || 'N/I'} / ${r.caracteristica || 'N/I'}`;
                    case 'historico_fralda':
                      if (r.evacuacao === 'Sim') {
                        return `Evacuação: Sim (${r.quantidade || 'N/I'})${r.diarreica ? ' — DIARREICA' : ''}`;
                      }
                      return 'Apenas diurese / seca';
                    case 'historico_curativo':
                      return `${r.tipo || 'Curativo'}${r.localizacao ? ` em ${r.localizacao}` : ''}`;
                    case 'historico_acesso':
                      return `${r.calibre || 'Cateter'} em ${r.local || 'N/I'}`;
                    case 'historico_tricotomia':
                      return `Locais: ${r.local || 'N/I'}`;
                    case 'historico_crioterapia':
                      return 'Crioterapia aplicada';
                    case 'historico_insulina':
                      return `${r.tipo || 'Insulina'} — ${r.dose || 'N/I'} UI`;
                    case 'historico_rcp_pcr':
                      return `PCR às ${r.horarioPCR || 'N/I'} — RCP ${r.tempoRCP || 'N/I'} min. Desfecho: ${r.desfecho || 'N/I'}`;
                    case 'historicoSaidaProcedimento':
                      return `${r.procedimento || 'Procedimento'}${r.horarioChegada ? ` — retorno ${r.horarioChegada}` : ''}${r.equipe ? `. ${r.equipe}` : ''}`;
                    default:
                      return r.observacao || '—';
                  }
                };

                return registros.map((r) => (
                  <div key={r.id || `${r._source}-${r._index}`} className="bg-white border border-slate-200 rounded-xl p-3 shadow-sm">
                    <div className="flex justify-between items-center mb-1 gap-2">
                      <span className="font-black text-indigo-700 text-sm uppercase">{r._rotulo}</span>
                      <div className="flex items-center gap-2 shrink-0">
                        <span className="text-xs font-bold text-slate-400">{r._hora}</span>
                        <button
                          onClick={() => {
                            if (!window.confirm(`Excluir o registro "${r._rotulo}" de ${r._hora || 'sem horário'}?\n\nEsta ação não pode ser desfeita.`)) return;
                            excluirRegistroTecnico(r._source, r.id, r._index);
                          }}
                          className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors"
                          title="Excluir registro"
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </div>
                    <p className="text-sm text-slate-600 whitespace-pre-wrap">{descrever(r)}</p>
                  </div>
                ));
              })()}
            </div>

            <div className="p-4 bg-white border-t border-slate-200 shrink-0">
              <button type="button" onClick={() => setShowRegistrosTech(false)} className="w-full py-3 bg-indigo-600 hover:bg-indigo-700 text-white font-black rounded-xl shadow-lg transition-all uppercase tracking-wider">
                Fechar
              </button>
            </div>

          </div>
        </div>
        </ModalPortal>
      )}

      </fieldset>
    </div>
  );
};

export default TechDashboard;