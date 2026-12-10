import * as XLSX from 'xlsx';
import jsPDF from 'jspdf';
import autoTable from "jspdf-autotable";
import React, { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { 
  BarChart2, ShieldAlert, FileCheck, Users, AlertTriangle, CheckCircle, Settings, CalendarDays, Microscope,
  ArrowLeft, Activity, Calendar, TrendingUp, AlertCircle, Clock, Plus, PlusCircle, Shield, FileDown, X, Bug,
  Bed, Save, Bell, Calculator, Loader2, ArrowRight, Search, XCircle, Filter, ClipboardCopy, ClipboardList, Wind,
  FileText, Edit3, MapPin, Printer, Download, History, HistoryIcon, Syringe, ShieldCheck, Ambulance, Truck,
  LayoutDashboard, Stethoscope, UserRound, Thermometer, Mic, Leaf, Brain, Droplets, Refrigerator, CalendarRange,
  Database, RefreshCw, RotateCcw, UtensilsCrossed, Pill, FlaskConical
} from 'lucide-react';
import { 
  BarChart, Bar, XAxis, YAxis, CartesianGrid, Tooltip as RechartsTooltip, Legend, Tooltip,
  ResponsiveContainer, PieChart, Pie, Cell, LineChart, Line, ReferenceLine, Label  
} from 'recharts';
import { collection, onSnapshot, getDocs, getDoc, doc, deleteDoc, setDoc, orderBy, limit, updateDoc, 
         query, where, deleteField, arrayUnion } from "firebase/firestore";
import { db } from "../config/firebase";
import { gerarSnapshotLeitos, listarSnapshots, listarLeitosDoSnapshot, restaurarSnapshot } from '../utils/backupLeitos';

import ModuloAdmin from './ModuloAdmin';
import ImportadorEscala from './ImportadorEscala';
import RelatorioANVISA from './relatorios/RelatorioANVISA';
import PainelAuditoriaTab from './tabs/PainelAuditoriaTab';
import RelatorioChecklistCVC from './relatorios/RelatorioChecklistCVC';
import RelatorioChecklistSVD from './relatorios/RelatorioChecklistSVD';
import RelatorioChecklistIOT from './relatorios/RelatorioChecklistIOT';
import logoAriquemes from '../assets/logo-ariquemes.png';

// ==========================================================
// MAPAS DE CATEGORIA ↔ SLUG (MESMOS do ImportadorEscala —
// leitura e escrita precisam bater exatamente)
// ==========================================================
const CATEGORIA_SLUGS = {
  'Médico': 'medico',
  'Médico Plantonista': 'medico',
  'Enfermeiro': 'enfermeiro',
  'Téc. Enfermagem': 'tec-enfermagem',
  'Téc. Hemodiálise': 'tec-hemodialise',
  'Fisioterapeuta': 'fisioterapeuta',
  'Fonoaudiólogo': 'fonoaudiologo',
  'Nutricionista': 'nutricionista',
  'Psicólogo': 'psicologo',
  'Motorista': 'motorista',
  'Recepção': 'recepcao',
  'Central de Nutrição': 'central-nutricao',
  'Administrativo': 'administrativo',
  'Farmácia': 'farmacia',
  'Gerência de Farmácia': 'gerencia-farmacia',
};
// SLUG → categoria canônica (usada na Visão Geral e na leitura)
const SLUG_CATEGORIA = {
  medico: 'Médico',
  enfermeiro: 'Enfermeiro',
  'tec-enfermagem': 'Téc. Enfermagem',
  'tec-hemodialise': 'Téc. Hemodiálise',
  fisioterapeuta: 'Fisioterapeuta',
  fonoaudiologo: 'Fonoaudiólogo',
  nutricionista: 'Nutricionista',
  psicologo: 'Psicólogo',
  motorista: 'Motorista',
  recepcao: 'Recepção',
  farmacia: 'Farmácia',
  'gerencia-farmacia': 'Gerência de Farmácia',
  'central-nutricao': 'Central de Nutrição',
  administrativo: 'Administrativo',
};

const getSlugCategoria = (categoria) => CATEGORIA_SLUGS[categoria] || 'outros';
const normalizarBuscaEscala = (nome) =>
  String(nome || '').toUpperCase()
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, '');

// ===== HELPERS DE CALENDÁRIO DA GRADE MENSAL =====
// Nº real de dias do mês: nov=30, dez=31, fev=28 (29 em bissexto)
const getDiasNoMes = (anoMes) => {
  const [ano, mes] = String(anoMes).split('-').map(Number);
  return new Date(ano, mes, 0).getDate(); // dia 0 do mês seguinte = último dia do mês atual
};

// Sigla do dia da semana (DOM..SÁB) para um dia do mês
const getDiaSemana = (anoMes, diaStr) => {
  const [ano, mes] = String(anoMes).split('-').map(Number);
  const d = new Date(ano, mes - 1, parseInt(diaStr, 10));
  return ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'][d.getDay()];
};

// =========================================================================
// ATESTADO PARCIAL — <TURNO>ATM  (ex.: DATM = trabalha D, atesta a noite)
// A célula mostra o turno trabalhado e ATM empilhados; a CARGA permanece a do
// plantão ORIGINAL, guardada em siglaOriginal (atestado não desconta).
// O `dic` é passado por parâmetro porque a grade usa DICIONARIO_SIGLAS_DASH
// e a impressão usa HORAS_SIGLA_ESCALA.
// =========================================================================
const ehAtestadoParcial = (sigla, dic) => {
  const s = String(sigla || '').trim().toUpperCase();
  if (!s || s === 'ATM' || !s.endsWith('ATM')) return false;
  const prefixo = s.slice(0, -3);
  return !!prefixo && !!dic && !!dic[prefixo];
};

// Devolve ['D', 'ATM'] para DATM — ou null se não for composta
const partesAtestadoParcial = (sigla, dic) =>
  ehAtestadoParcial(sigla, dic)
    ? [String(sigla).trim().toUpperCase().slice(0, -3), 'ATM']
    : null;

// Célula composta imprime empilhada: "D" e "ATM" em duas linhas
const textoCelulaEscala = (sigla) => {
  const partes = partesAtestadoParcial(sigla, HORAS_SIGLA_ESCALA);
  return partes ? `${partes[0]}\nATM` : String(sigla || '');
};

// ===== SOMA DE HORAS DE PLANTÃO DO MÊS =====
// D, N = 12h · DN = 24h · M, T, V = 6h — valores de DICIONARIO_SIGLAS_DASH.horas.
// F : falta, zera o dia. FE / FA / ATM e as compostas (DATM, NATM...) herdam
// a carga do turno substituído, guardada em siglaOriginalPorDia[dia].
const SIGLAS_QUE_HERDAM = ['FE', 'FA', 'ATM'];
const SIGLAS_QUE_ZERAM = ['F'];

const somarHorasMes = (dias, siglaOriginalPorDia) => {
  let total = 0;
  Object.entries(dias || {}).forEach(([dia, valor]) => {
    if (!valor || typeof valor !== 'string') return;
    const sigla = valor.trim().toUpperCase();
    if (!sigla) return;

    if (SIGLAS_QUE_ZERAM.includes(sigla)) return;

    const herda = SIGLAS_QUE_HERDAM.includes(sigla)
      || ehAtestadoParcial(sigla, DICIONARIO_SIGLAS_DASH);   // 🆕 DATM, NATM...

    if (herda) {
      const original = String(siglaOriginalPorDia?.[dia] || '').trim().toUpperCase();
      const turnoOriginal = original ? DICIONARIO_SIGLAS_DASH[original] : null;
      if (turnoOriginal) total += turnoOriginal.horas;
      return;
    }

    const turno = DICIONARIO_SIGLAS_DASH[sigla];
    if (turno) total += turno.horas;
  });
  return total;
};

// =========================================================================
// DIAS COM SIGLA DE PRESERVAÇÃO SEM HERANÇA — somam 0h
// FE / FA / ATM herdam a carga de siglaOriginalPorDia[dia]. Sem essa entrada
// não há turno de origem e o dia entra no total como zero. F fica de fora:
// falta zerar é intencional e não deve gerar aviso.
// =========================================================================
const diasSemHeranca = (registro) => {
  const dias = registro?.dias || {};
  const orig = registro?.siglaOriginalPorDia || {};
  const faltando = [];
  Object.entries(dias).forEach(([dia, valor]) => {
    const sigla = String(valor || '').trim().toUpperCase();
    if (!SIGLAS_QUE_HERDAM.includes(sigla)) return;
    const origem = String(orig?.[dia] || '').trim().toUpperCase();
    if (origem && DICIONARIO_SIGLAS_DASH[origem]) return;   // herança válida
    faltando.push({ dia, sigla, origem: origem || null });
  });
  return faltando.sort((a, b) => parseInt(a.dia, 10) - parseInt(b.dia, 10));
};

// ===== DICIONÁRIO DE SIGLAS PARA EDIÇÃO NA GRADE (mesma lógica do importador) =====
const DICIONARIO_SIGLAS_DASH = (() => {
  const base = {
    'D': { nome: 'Plantão Dia',   inicio: '07:00', fim: '19:00', horas: 12, tipo: 'plantonista' },
    'N': { nome: 'Plantão Noite', inicio: '19:00', fim: '07:00', horas: 12, tipo: 'plantonista' },
    'M': { nome: 'Plantão Manhã', inicio: '07:00', fim: '13:00', horas: 6,  tipo: 'plantonista' },
    'T': { nome: 'Plantão Tarde', inicio: '13:00', fim: '19:00', horas: 6,  tipo: 'plantonista' },
    'V': { nome: 'Visita Médica', inicio: '07:00', fim: '13:00', horas: 6,  tipo: 'visita' },
    'M3': { nome: 'Manhã 3h',    inicio: '08:00', fim: '11:00', horas: 3,  tipo: 'plantonista' },
    'M4': { nome: 'Manhã 4h',    inicio: '08:00', fim: '12:00', horas: 4,  tipo: 'plantonista' },
    'T4': { nome: 'Tarde 4h',    inicio: '13:00', fim: '17:00', horas: 4,  tipo: 'plantonista' },
    'FE': { nome: 'Feriado', inicio: '', fim: '', horas: 0, tipo: 'plantonista' },
    'FA': { nome: 'Folga Aniversário', inicio: '', fim: '', horas: 0, tipo: 'plantonista' },
  };
  const dic = {
    ...base,
    'DN': { nome: 'Plantão 24h', inicio: '07:00', fim: '07:00', horas: 24, tipo: 'plantonista' },
    'ND': { nome: 'Plantão 24h', inicio: '07:00', fim: '07:00', horas: 24, tipo: 'plantonista' },
  };
  // Gera automaticamente todas as permutações de pares (TV, VT, TN, MT, DV...)
  Object.keys(base).forEach(a => Object.keys(base).forEach(b => {
    if (a === b || dic[a + b]) return;
    const partes = [base[a], base[b]].sort((x, y) => x.inicio.localeCompare(y.inicio));
    dic[a + b] = {
      nome: partes.map(p => p.nome).join(' + '),
      inicio: partes[0].inicio,
      fim: partes[partes.length - 1].fim,
      horas: base[a].horas + base[b].horas,
      tipo: (base[a].tipo === 'visita' && base[b].tipo === 'visita') ? 'visita' : 'plantonista'
    };
  }));
  return dic;
})();

// Opções do select de célula — apenas as siglas operacionais (o dicionário completo
// permanece para lookup de horário/turno ao gravar VT, VN, TN etc.)
const OPCOES_SIGLA_DASH = ['D', 'N', 'DN', 'V', 'M', 'T', 'M3', 'M4', 'T4', 'VT', 'VN', 'MN', 'TN'];

// ===== FERIADOS NACIONAIS (fixos + móveis) =====
const FERIADOS_NACIONAIS_FIXOS = [
  '01-01', // Confraternização Universal
  '04-21', // Tiradentes
  '05-01', // Dia do Trabalho
  '09-07', // Independência
  '10-12', // Nossa Senhora Aparecida
  '11-02', // Finados
  '11-15', // Proclamação da República
  '11-20', // Consciência Negra (Lei 14.759/2023)
  '12-25'  // Natal
];

const calcularPascoa = (ano) => {
  const a = ano % 19, b = Math.floor(ano / 100), c = ano % 100;
  const d = Math.floor(b / 4), e = b % 4;
  const f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4), k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const mes = Math.floor((h + l - 7 * m + 114) / 31);
  const dia = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(ano, mes - 1, dia);
};

const feriadosNacionaisDoAno = (ano) => {
  const set = new Set();
  FERIADOS_NACIONAIS_FIXOS.forEach(mmdd => set.add(`${ano}-${mmdd}`));
  const isoLocal = (d) =>
    `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const pascoa = calcularPascoa(ano);
  const add = (dias) => {
    const d = new Date(pascoa);
    d.setDate(d.getDate() + dias);
    set.add(isoLocal(d));
  };
  add(-48); // Carnaval (segunda)
  add(-47); // Carnaval (terça)
  add(-2);  // Sexta-feira Santa
  add(60);  // Corpus Christi
  return set;
};

// Recebe o Set retornado por carregarFeriadosDoAno (YYYY-MM-DD) e devolve
// os dias do mês alvo em dois dígitos: ['01','15','20'].
const feriadosDoMes = (ano, mes, setFeriadosAno) => {
  const prefixo = `${ano}-${String(mes).padStart(2, '0')}-`;
  const dias = Array.from(setFeriadosAno || [])
    .filter(d => typeof d === 'string' && d.startsWith(prefixo))
    .map(d => d.slice(8, 10));
  return [...new Set(dias)].sort();
};

// ===== TARIFAS DE PLANTÃO EXTRA =====
// Valores do PDF oficial. Base 24h — as demais cargas são proporcionais.
const TARIFAS_EXTRAS = {
  'Téc. Enfermagem':     { 4: 65.00,  6: 97.50,  8: 130.00,  12: 195.00,  24: 390.00 },
  'Enfermeiro':          { 4: 130.00, 6: 195.00, 8: 260.00,  12: 390.00,  24: 780.00 },
  'Médico':              { 4: 477.10, 6: 715.00, 8: 954.20,  12: 1430.00, 24: 2860.00 },
  'Médico Especialista': { 4: 607.10, 6: 910.00, 8: 1214.20, 12: 1820.00, 24: 3640.00 }
};

// ===== LEGENDA OFICIAL DA ESCALA =====
const LEGENDA_ESCALA = [
  'DN = DIA E NOITE - Entrada as 07h Saída as 07h do dia seguinte (24h)',
  'D = DIA - Entrada as 07h e Saída as 19h (12h)',
  'N = NOITE - Entrada as 19h e Saída as 07h do dia seguinte (12h)',
  'M = MANHÃ - 6h',
  'M3 = MANHÃ - 3h',
  'M4 = MANHÃ - 4h',
  'T = TARDE - 6h',
  'V = VISITA MÉDICA - 6h',
  'ATM = ATESTADO MÉDICO',
  'F = FALTA',
  'FE = FERIADO',
  'FA = FOLGA ANIVERSÁRIO'
];

// Horas por sigla (usadas no cálculo da carga horária)
const HORAS_SIGLA_ESCALA = {
  DN: 24, D: 12, N: 12, M: 6, M4: 4, M3: 3, T: 6, V: 6,
  ATM: 0, F: 0, FE: 0, FA: 0, '': 0
};

// =========================================================================
// OCORRÊNCIAS NA IMPRESSÃO DA ESCALA
// ATM e F vivem na TAG do nome do slot ([ATESTADO] / [FALTOU]); FE e FA vivem
// na própria sigla. Em ambos os casos a CARGA vem do turno substituído.
// =========================================================================
const TAGS_OCORRENCIA = /\s*\[(ATESTADO|FALTOU|EXTRA|EXCLU[ÍI]DO)\]\s*/gi;

const removerTagsOcorrencia = (nome) =>
  String(nome || '').replace(TAGS_OCORRENCIA, ' ').replace(/\s+/g, ' ').trim();

// Rótulo que deve aparecer na célula impressa
const siglaImpressao = (slot, nomeBruto) => {
  const nome = String(nomeBruto || '');
  if (nome.includes('[ATESTADO]')) return 'ATM';
  if (nome.includes('[FALTOU]')) return 'F';
  return String(slot?.sigla || '').trim().toUpperCase();
};

// Turno REAL de origem — a carga que FE / FA / ATM herdam
const origemImpressao = (slot, rotulo) => {
  const s = String(rotulo || '').trim().toUpperCase();
  const composta = ehAtestadoParcial(s, HORAS_SIGLA_ESCALA);
  if (s !== 'FE' && s !== 'FA' && s !== 'ATM' && !composta) return '';
  const direta = String(slot?.sigla || '').trim().toUpperCase();
  const herdada = String(slot?.siglaOriginal || '').trim().toUpperCase();
  const ehTurnoReal = direta && !['FE', 'FA', 'ATM', 'F'].includes(direta)
    && HORAS_SIGLA_ESCALA[direta];
  return ehTurnoReal ? direta : (herdada || '');
};

// Carga do dia: F zera; FE/FA/ATM herdam; demais usam a própria sigla
const horasDiaEscala = (rotulo, origem) => {
  const s = String(rotulo || '').trim().toUpperCase();
  if (!s) return 0;
  if (s === 'F') return 0;
  if (s === 'FE' || s === 'FA' || s === 'ATM' || ehAtestadoParcial(s, HORAS_SIGLA_ESCALA)) {
    return HORAS_SIGLA_ESCALA[String(origem || '').toUpperCase()] || 0;
  }
  return HORAS_SIGLA_ESCALA[s] || 0;
};

const DIAS_SEMANA_CURTO = ['DOM', 'SEG', 'TER', 'QUA', 'QUI', 'SEX', 'SÁB'];

const TEXTO_RESPONSABILIDADE =
  'As eventuais trocas de plantão, faltas, atrasos ou não cumprimento de carga horária devidamente justificada são de responsabilidade do SERVIDOR que está na escala. Em caso de FALTA ou ATESTADO MÉDICO haverá mudanças na escala. O atestado médico deverá ser entregue em até 8 horas diretamente ao RH. A equipe pode ser remanejada a critério da gerência. Tolerância de atraso de 15 minutos, atraso acima do estabelecido o profissional sofrerá advertência verbal, acarretando medidas administrativas em caso de reincidência.';

// Classes que recebem pela tabela do PDF (não recebem 50%/100%)
const CLASSES_COM_TABELA_PDF = ['Téc. Enfermagem', 'Enfermeiro', 'Médico', 'Médico Especialista'];

// Ordem hierárquica de exibição das classes nos relatórios
const ORDEM_CLASSES_RELATORIO = [
  'Médico Especialista',
  'Médico',
  'Enfermeiro',
  'Téc. Enfermagem',
  'Téc. Hemodiálise',
  'Fisioterapeuta',
  'Fonoaudiólogo',
  'Nutricionista',
  'Psicólogo',
  'Recepcionista'
];

const ordemClasse = (c) => {
  const i = ORDEM_CLASSES_RELATORIO.indexOf(c);
  return i === -1 ? 999 : i;
};

// Agrupa uma lista [{classe, ...}] em [{classe, itens:[...]}] já ordenado
const agruparPorClasse = (lista) => {
  const mapa = {};
  lista.forEach(item => {
    const c = item.classe || 'Sem classe';
    if (!mapa[c]) mapa[c] = [];
    mapa[c].push(item);
  });
  return Object.keys(mapa)
    .sort((a, b) => ordemClasse(a) - ordemClasse(b))
    .map(classe => ({
      classe,
      itens: mapa[classe].sort((x, y) => x.nome.localeCompare(y.nome))
    }));
};

// Resolve a classe tarifária de um profissional.
// categoria "Médico" com especialidade preenchida → Médico Especialista.
const classeTarifaria = (categoria, especialidade) => {
  const cat = String(categoria || '').trim();
  if (cat === 'Médico') {
    return String(especialidade || '').trim() ? 'Médico Especialista' : 'Médico';
  }
  return cat;
};

const montarPaginaEscala = (docPdf, d, { pageW, pageH, margem, logoBase64 }) => {
  const MESES_NOME = ['JANEIRO','FEVEREIRO','MARÇO','ABRIL','MAIO','JUNHO','JULHO','AGOSTO','SETEMBRO','OUTUBRO','NOVEMBRO','DEZEMBRO'];

  // ---------- CABEÇALHO ----------
  if (logoBase64) {
    try {
      docPdf.addImage(logoBase64, 'PNG', margem, margem - 1, 22, 22);
    } catch (e) {
      console.warn('[SYS4U] Falha ao desenhar a logo no PDF:', e);
    }
  }

  docPdf.setFont('helvetica', 'bold');
  docPdf.setFontSize(8);
  docPdf.text('PREFEITURA MUNICIPAL DE ARIQUEMES', pageW / 2, margem + 3, { align: 'center' });
  docPdf.text('SECRETARIA MUNICIPAL DE SAÚDE', pageW / 2, margem + 7, { align: 'center' });
  docPdf.text('HOSPITAL MUNICIPAL DE ARIQUEMES', pageW / 2, margem + 11, { align: 'center' });
  docPdf.text('UNIDADE DE TERAPIA INTENSIVA (UTI)', pageW / 2, margem + 15, { align: 'center' });

  // Última linha: fonte maior e espaçamento duplo antes
  docPdf.setFontSize(11);
  docPdf.text(`ESCALA DE SERVIÇO ${String(d.titulo).toUpperCase()} - ${MESES_NOME[d.mes - 1]} ${d.ano}`, pageW / 2, margem + 23, { align: 'center' });

  // ---------- TABELA ----------
  const dias = Array.from({ length: d.ultimoDia }, (_, i) => String(i + 1).padStart(2, '0'));
  const dow = dias.map(dd => {
    const dt = new Date(d.ano, d.mes - 1, Number(dd));
    return DIAS_SEMANA_CURTO[dt.getDay()];
  });

  const head = [
    [
      { content: 'NOME DO SERVIDOR', rowSpan: 2, styles: { halign: 'left', valign: 'middle' } },
      { content: 'CONSELHO', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      { content: 'MATRÍCULA', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } },
      ...dias,
      { content: 'CARGA HORÁRIA', rowSpan: 2, styles: { halign: 'center', valign: 'middle' } }
    ],
    dow.map(x => ({ content: x, styles: { halign: 'center', fontSize: 5 } }))
  ];

  const corpo = [];
  const totalCols = 3 + dias.length + 1;

  const linhaTitulo = (txt) => corpo.push([{
    content: txt,
    colSpan: totalCols,
    styles: { fillColor: [91, 155, 213], textColor: [0, 0, 0], fontStyle: 'bold', halign: 'left', fontSize: 7 }
  }]);

  const montarLinha = (item, tipo, permitirFerias = true) => {
    // 🆕 FE/FA/ATM somam a carga do turno substituído; F zera
    const carga = Object.keys(item.dias || {}).reduce(
      (s, dd) => s + horasDiaEscala(item.dias[dd], (item.origens || {})[dd]), 0
    );
    const nomeLimpo = item.nome || '';
    const conselho = item.conselho || '';
    const matricula = item.matricula || '';

    // Detecta período de férias (casa por nome normalizado; a matrícula desempata)
    // Blocado quando permitirFerias === false (linhas de PLANTÕES EXTRAS)
    const chaveNome = permitirFerias ? normalizarBuscaEscala(nomeLimpo) : null;
    const candidatasFerias = permitirFerias
      ? (d.ferias || []).filter(f => normalizarBuscaEscala(f.nome) === chaveNome)
      : [];
    const feriasItem =
      candidatasFerias.find(f => f.matricula && f.matricula === matricula) ||
      (candidatasFerias.length === 1 ? candidatasFerias[0] : null);

    // Se não há férias, monta linha normal
    if (!feriasItem || !feriasItem.inicio || !feriasItem.dias) {
      const linha = [
        { content: nomeLimpo, styles: { fontSize: 6 } },
        { content: conselho, styles: { halign: 'center', fontSize: 6 } },
        { content: matricula, styles: { halign: 'center', fontSize: 6 } }
      ];
      dias.forEach(dd => linha.push({ content: textoCelulaEscala((item.dias || {})[dd]), styles: { halign: 'center', fontSize: 6 } }));
      linha.push({ content: `${carga}h`, styles: { halign: 'center', fontStyle: 'bold', fontSize: 6 } });
      return linha;
    }

    // Com férias: quebra em segmentos (antes | FÉRIAS | depois)
    const [anoF, mesF, diaF] = feriasItem.inicio.split('-').map(Number);
    const diaInicio = diaF;
    const diaFim = Math.min(diaF + Number(feriasItem.dias) - 1, d.ultimoDia);

    const linha = [
      { content: nomeLimpo, styles: { fontSize: 6 } },
      { content: conselho, styles: { halign: 'center', fontSize: 6 } },
      { content: matricula, styles: { halign: 'center', fontSize: 6 } }
    ];

    let cursor = 1;
    while (cursor <= d.ultimoDia) {
      if (cursor === diaInicio) {
        const span = diaFim - diaInicio + 1;
        const ehLic = feriasItem.tipo === 'Licença';
        const motivo = ehLic ? String(feriasItem.motivo || '').trim() : '';
        linha.push({
          content: motivo ? `${ehLic ? 'LICENÇA' : 'FÉRIAS'}\n${motivo}` : (ehLic ? 'LICENÇA' : 'FÉRIAS'),
          colSpan: span,
          styles: {
            halign: 'center',
            valign: 'middle',
            fontSize: motivo ? 5 : 6,
            fontStyle: 'bold',
            fillColor: ehLic ? [233, 226, 246] : [220, 220, 220]
          }
        });
        cursor = diaFim + 1;
      } else {
        const dd = String(cursor).padStart(2, '0');
        linha.push({ content: textoCelulaEscala((item.dias || {})[dd]), styles: { halign: 'center', fontSize: 6 } });
        cursor++;
      }
    }

    linha.push({ content: `${carga}h`, styles: { halign: 'center', fontStyle: 'bold', fontSize: 6 } });
    return linha;
  };

  // Bloco 1: plantonistas
  linhaTitulo(String(d.titulo).toUpperCase());
  d.plantoes
    .sort((a, b) => a.nome.localeCompare(b.nome))
    .forEach(p => corpo.push(montarLinha(p, 'plantao')));

  // Bloco 2: VISITADOR
  if (d.especiais.visitador) {
    linhaTitulo('VISITADOR');
    corpo.push(montarLinha(d.especiais.visitador, 'especial'));
  }

  // Bloco 3: RESPONSÁVEL TÉCNICO
  if (d.especiais.responsavelTecnico) {
    linhaTitulo('RESPONSÁVEL TÉCNICO');
    corpo.push(montarLinha(d.especiais.responsavelTecnico, 'especial'));
  }

  // Bloco 4: GERÊNCIA DE ENFERMAGEM
  if (d.especiais.gerenciaEnfermagem) {
    linhaTitulo('GERÊNCIA DE ENFERMAGEM');
    corpo.push(montarLinha(d.especiais.gerenciaEnfermagem, 'especial'));
  }

  // Bloco 5: GERÊNCIA DE FARMÁCIA
  if (d.especiais.gerenciaFarmacia) {
    linhaTitulo('GERÊNCIA DE FARMÁCIA');
    corpo.push(montarLinha(d.especiais.gerenciaFarmacia, 'especial'));
  }

  // Bloco 6: PLANTÕES EXTRAS (sem tarja de férias)
  linhaTitulo('PLANTÕES EXTRAS');
  if (d.extras.length) {
    d.extras
      .sort((a, b) => a.nome.localeCompare(b.nome))
      .forEach(p => corpo.push(montarLinha(p, 'plantao', false)));
  } else {
    for (let i = 0; i < 3; i++) {
      corpo.push([{ content: '', colSpan: totalCols, styles: { minCellHeight: 5 } }]);
    }
  }

  autoTable(docPdf, {
    startY: margem + 25,
    head,
    body: corpo,
    theme: 'grid',
    styles: { fontSize: 6, cellPadding: 0.6, lineWidth: 0.1, lineColor: [0, 0, 0] },
    headStyles: { fillColor: [157, 195, 230], textColor: [0, 0, 0], fontStyle: 'bold', fontSize: 6, halign: 'center' },
    margin: { left: margem, right: margem },
    tableWidth: pageW - (margem * 2),
    columnStyles: {
      0: { cellWidth: 52 },                // NOME DO SERVIDOR
      1: { cellWidth: 14 },                // CONSELHO
      2: { cellWidth: 14 },                // MATRÍCULA
      [3 + dias.length]: { cellWidth: 16 } // CARGA HORÁRIA
    },
    didParseCell: (data) => {
      const idx = data.column.index;
      const inicioDias = 3;
      const fimDias = 3 + dias.length - 1;
      if (idx < inicioDias || idx > fimDias) return;

      const diaIdx = idx - inicioDias;
      const dd = dias[diaIdx];
      const dowTxt = dow[diaIdx];
      const ehFeriado = (d.feriadosMes || []).includes(dd);
      const ehFimDeSemana = dowTxt === 'DOM' || dowTxt === 'SÁB';

      // ---- Cabeçalho da linha dos dias (segunda linha do thead) ----
      if (data.section === 'head' && data.row.index === 1) {
        if (ehFimDeSemana || ehFeriado) {
          data.cell.styles.fillColor = [120, 160, 200];
        }
        return;
      }

      // ---- Corpo ----
      if (data.section !== 'body') return;
      if (data.cell.colSpan && data.cell.colSpan > 1) return; // preserva FÉRIAS e faixas azuis

      if (ehFimDeSemana || ehFeriado) {
        data.cell.styles.fillColor = ehFeriado && !ehFimDeSemana
          ? [232, 232, 232]   // feriado em dia útil — cinza mais denso
          : [242, 242, 242];  // sábado / domingo — cinza tênue
      }
    }
  });

  // ---------- LEGENDA + TEXTO ----------
  const finalY = docPdf.lastAutoTable.finalY + 5;
  const larguraLegenda = 95; // metade esquerda da página

  docPdf.setFont('helvetica', 'bold');
  docPdf.setFontSize(6);
  docPdf.text('LEGENDA:', margem, finalY);
  docPdf.setFont('helvetica', 'normal');
  LEGENDA_ESCALA.forEach((linha, i) => {
    const linhasQ = docPdf.splitTextToSize(linha, larguraLegenda);
    docPdf.text(linhasQ, margem, finalY + 3 + i * 2.6);
  });

  // Texto de responsabilidade (à direita)
  const larguraTexto = pageW - (margem * 2) - larguraLegenda - 6;
  docPdf.setFont('helvetica', 'normal');
  docPdf.setFontSize(5.5);
  const linhasTexto = docPdf.splitTextToSize(TEXTO_RESPONSABILIDADE, larguraTexto);
  docPdf.text(linhasTexto, margem + larguraLegenda + 6 + (larguraTexto / 2), finalY, { align: 'center' });
};

const GestorDashboard = ({ userProfile }) => {
  const navigate = useNavigate();
  // Controle de navegação principal (hub, indicadores, tendencias, qualidade, auditoria, equipe)
  const [activeView, setActiveView] = useState('hub');
  // Controle de navegação da aba Equipe (menu, acessos, escalas, config)
  const [subViewEquipe, setSubViewEquipe] = useState('menu');
  
  // Controles de Visão e Escala
  const [categoriaAtiva, setCategoriaAtiva] = useState('Médico');
  const [modoVisao, setModoVisao] = useState('dia');
  const [dataSelecionada, setDataSelecionada] = useState(new Date().toISOString().split('T')[0]);
  const [isEditModalOpen, setIsEditModalOpen] = useState(false);
  const [plantaoEditado, setPlantaoEditado] = useState(null);
  const [novoPlantonista, setNovoPlantonista] = useState("");
  const [tipoTrocaPlantao, setTipoTrocaPlantao] = useState('Total');

  // Seletor INDEPENDENTE da exclusão (não usa o tipoTrocaPlantao da troca)
  const [tipoExclusaoPlantao, setTipoExclusaoPlantao] = useState('Total');
  const [mostrarSeletorExclusao, setMostrarSeletorExclusao] = useState(false);  
  const [indicadorTendencia, setIndicadorTendencia] = useState('mortalidade');
  
  // Controles de Dados do Firebase
  const [plantoesDoDia, setPlantoesDoDia] = useState([]);
  const [isLoadingPlantoes, setIsLoadingPlantoes] = useState(false);
  const [plantoesDoMes, setPlantoesDoMes] = useState({});
  const [isLoadingMes, setIsLoadingMes] = useState(false);
  const [consolidadoDia, setConsolidadoDia] = useState({});

  const [modalImpressaoOpen, setModalImpressaoOpen] = useState(false);
  const [escalasParaImprimir, setEscalasParaImprimir] = useState([]);
  const [gerandoPdfEscala, setGerandoPdfEscala] = useState(false);

  const [statusPlantonista, setStatusPlantonista] = useState('Normal'); // 'Normal', 'Falta', 'Atestado'
  const [isExtraModalOpen, setIsExtraModalOpen] = useState(false);
  const [extraTurno, setExtraTurno] = useState('DN');
  const [extraNome, setExtraNome] = useState('');
  const [extrasDoMes, setExtrasDoMes] = useState({});
  const [slotsCruPorDia, setSlotsCruPorDia] = useState({});   // slots crus por dia — base da edição de célula
  const [refreshChave, setRefreshChave] = useState(0);        // 🔄 dispara re-busca mensal + diária após edição
  const [isGerarEscalaModalOpen, setIsGerarEscalaModalOpen] = useState(false);
  const [servidoresGerados, setServidoresGerados] = useState([]);  
  const [visitadorMes, setVisitadorMes] = useState(null);                   // 🆕 { nome, dias } — escala médica
  const [responsavelTecnicoMes, setResponsavelTecnicoMes] = useState(null); // 🆕 { nome, dias } — escala médica  
  const [feriasMes, setFeriasMes] = useState([]);              // 🆕 [{ nome, inicio: 'AAAA-MM-DD', dias: n, criadoEm }]
  const [modalFerias, setModalFerias] = useState(false);       // 🆕 modal de cadastro de férias
  const [formFerias, setFormFerias] = useState({ id: '', nome: '', inicio: dataSelecionada + '-01', qtdDias: 30, tipo: 'Férias' });
  const [gerenciaEnfermagemMes, setGerenciaEnfermagemMes] = useState(null); // 🆕 Gerência de Enfermagem (somente escala de enfermeiros)    
  const [gerenciaFarmaciaMes, setGerenciaFarmaciaMes] = useState(null);

  const [modalRelatorioEscalas, setModalRelatorioEscalas] = useState({ isOpen: false, texto: '' });

  const [checklistsCVCDoMes, setChecklistsCVCDoMes] = useState([]);
  const [checklistSelecionado, setChecklistSelecionado] = useState(null);
  const [modalRelatorioCVC, setModalRelatorioCVC] = useState(false);

  // ===== MANUTENÇÃO CVC =====
  const [manutencaoCVCPacientes, setManutencaoCVCPacientes] = useState([]);
  const [manutencaoCVCPacienteSelecionado, setManutencaoCVCPacienteSelecionado] = useState(null);
  const [manutencaoCVCDias, setManutencaoCVCDias] = useState([]);
  const [manutencaoCVCDiaSelecionado, setManutencaoCVCDiaSelecionado] = useState(null);
  const [manutencaoCVCModalDia, setManutencaoCVCModalDia] = useState(false);

  // ===== MANUTENÇÃO SVD =====
  const [manutencaoSVDPacientes, setManutencaoSVDPacientes] = useState([]);
  const [manutencaoSVDPacienteSelecionado, setManutencaoSVDPacienteSelecionado] = useState(null);
  const [manutencaoSVCDias, setManutencaoSVCDias] = useState([]);
  const [manutencaoSVCDiaSelecionado, setManutencaoSVCDiaSelecionado] = useState(null);
  const [manutencaoSVDModalDia, setManutencaoSVDModalDia] = useState(false);

  // ===== HEMOTRANSFUSÃO =====
  const [hemotransfusoesLista, setHemotransfusoesLista] = useState([]);
  const [hemotransfusaoSelecionada, setHemotransfusaoSelecionada] = useState(null);
  const [modalHemotransfusaoDetalhe, setModalHemotransfusaoDetalhe] = useState(false);

  const [listaCarrinhoEMG, setListaCarrinhoEMG] = useState([]);
  const [mesFiltroCarrinhoEMG, setMesFiltroCarrinhoEMG] = useState(new Date().toISOString().slice(0, 7));
  const [loadingCarrinhoEMG, setLoadingCarrinhoEMG] = useState(false);
  const [modalDetalheCarrinho, setModalDetalheCarrinho] = useState({ isOpen: false, dia: '', registros: [] });

  // ===== GELADEIRA =====
  const [mesFiltroGeladeira, setMesFiltroGeladeira] = useState(() => {
    const agora = new Date();
    return `${agora.getFullYear()}-${String(agora.getMonth() + 1).padStart(2, '0')}`;
  });
  const [listaGeladeira, setListaGeladeira] = useState([]);
  const [loadingGeladeira, setLoadingGeladeira] = useState(true);
  const [modalDetalheGeladeira, setModalDetalheGeladeira] = useState({ isOpen: false, dia: null, registros: [] });
  const [modalRelatorioGeladeira, setModalRelatorioGeladeira] = useState({ isOpen: false, texto: '' });

  // Variáveis para o Módulo de IRAS (CCIH)
  const [formDDD, setFormDDD] = useState({ mes: new Date().toISOString().slice(0,7), atb: '', gramas: '' });
  const [formAlcool, setFormAlcool] = useState({ mes: new Date().toISOString().slice(0,7), ml: '' });
  const [atbGrafico, setAtbGrafico] = useState('Meropenem');
  const [culturasGlobais, setCulturasGlobais] = useState([]);
  const [mesFiltroCultura, setMesFiltroCultura] = useState(new Date().toISOString().slice(0,7));
  const [historicoCCIH, setHistoricoCCIH] = useState([]);

  // ==========================================
  // ÂNCORA DE TEMPO COMPARTILHADA PARA IRAS
  // ==========================================
  const [mesFiltroIrasCompartilhado, setMesFiltroIrasCompartilhado] = useState(new Date().toISOString().slice(0, 7)); // Padrão: Mês Atual (YYYY-MM)

  // ==========================================
  // CONTROLES DA AUDITORIA AUTOMATIZADA (PAV)
  // ==========================================
  const [auditoriasPAV, setAuditoriasPAV] = useState([]);
  const [filtroStatusPAV, setFiltroStatusPAV] = useState('Suspeito'); // 'Suspeito', 'Confirmado' ou 'Descartado'
  const [modalAuditoriaPAV, setModalAuditoriaPAV] = useState(null);

  // ==========================================
  // CONTROLES DE INSERÇÃO MANUAL (PAV)
  // ==========================================
  const [isModalManualPAVOpen, setIsModalManualPAVOpen] = useState(false);
  const [formManualPAV, setFormManualPAV] = useState({
    pacienteId: '', nome: '', leito: '',
    dataRadiologia: '',
    sysFebre: false, dataFebre: '',
    sysLeuco: false, dataLeuco: '',
    sysSensorio: false, dataSensorio: '',
    respSecrecao: false, detSecrecao: '', dataSecrecao: '',
    respTosse: false, dataTosse: '',
    respAusculta: false, dataAusculta: '',
    respTroca: false, detTroca: '', dataTroca: '',
    microCultura: false, germeCultura: '', dataCultura: ''
  });

  const [historicoDensidadePAV, setHistoricoDensidadePAV] = useState([]);
  const [historicoDensidadeITU, setHistoricoDensidadeITU] = useState([]);
  const [historicoDensidadeIPCSC, setHistoricoDensidadeIPCSC] = useState([]);

useEffect(() => {
  const buscarHistorico = async () => {
    if (!db) return;
    const meses = [];
    const hoje = new Date();
    for (let i = 11; i >= 0; i--) {
      const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
      const mesAno = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
      const label = d.toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }).replace('.', '');
      meses.push({ mesAno, label });
    }

    // IPCSL: 1 consulta única por status; atribuição por MÊS DA INFECÇÃO no cliente
    let docsIPCSC = [];
    try {
      const snapIPCSC = await getDocs(query(collection(db, "auditorias_ipcsl"), where("status", "==", "IPCSL")));
      docsIPCSC = snapIPCSC.docs.map(d => d.data());
    } catch (e) { console.error(e); }

    const mesEfetivo = (a) => a?.mesInfeccao
      || (a?.dataInfeccao ? String(a.dataInfeccao).slice(0, 7) : null)
      || a?.mesReferencia || '';

    const resultadoPAV = [];
    const resultadoIPCSC = [];
    const resultadoITU = [];
    for (const { mesAno, label } of meses) {
      const [snapCenso, snapPAV, snapITU] = await Promise.all([
        getDocs(query(collection(db, "censo_diario"), where("data", ">=", `${mesAno}-01`), where("data", "<=", `${mesAno}-31`))),
        getDocs(query(collection(db, "auditorias_pav"), where("mesReferencia", "==", mesAno), where("status", "==", "Confirmado"))),
        getDocs(query(collection(db, "auditorias_itu"), where("mesReferencia", "==", mesAno), where("status", "==", "Confirmado")))
      ]);
      let diasVM = 0, diasCVC = 0, diasSVD = 0;
      snapCenso.forEach(d => {
        const c = d.data();
        diasVM += (Number(c.pacientesEmVM) || 0);
        diasCVC += (Number(c.pacientesComCVC) || 0);
        diasSVD += (Number(c.pacientesComSVD) || 0);
      });

      const casosPAV = snapPAV.size;
      const casosIPCSC = docsIPCSC.filter(a => mesEfetivo(a) === mesAno).length;  // ← mês da infecção
      const casosITU = snapITU.size;

      resultadoPAV.push({ mes: label, di: parseFloat((diasVM > 0 ? (casosPAV / diasVM) * 1000 : 0).toFixed(2)), casos: casosPAV, diasVM });
      resultadoIPCSC.push({ mes: label, di: parseFloat((diasCVC > 0 ? (casosIPCSC / diasCVC) * 1000 : 0).toFixed(2)), casos: casosIPCSC, diasCVC });
      resultadoITU.push({ mes: label, di: parseFloat((diasSVD > 0 ? (casosITU / diasSVD) * 1000 : 0).toFixed(2)), casos: casosITU, diasSVD });
    }
    setHistoricoDensidadePAV(resultadoPAV);
    setHistoricoDensidadeIPCSC(resultadoIPCSC);
    setHistoricoDensidadeITU(resultadoITU);
  };
  buscarHistorico();
}, [db]);

  const [modalRelatorioCarrinho, setModalRelatorioCarrinho] = useState({ isOpen: false, texto: '' });

  // CONTROLES DA AUDITORIA AUTOMATIZADA (IPCS-C)
  const [auditoriasIPCSC, setAuditoriasIPCSC] = useState([]);
  const [filtroStatusIPCSC, setFiltroStatusIPCSC] = useState('Suspeito');
  const [modalAuditoriaIPCSL, setmodalAuditoriaIPCSL] = useState(null);
  const [statusSelecionado, setStatusSelecionado] = useState(""); // classificação final do caso (select do rodapé)

  // ==========================================
  // CONTROLES DE INSERÇÃO MANUAL (IPCS-C)
  // ==========================================
  const [isModalManualIPCSCOpen, setIsModalManualIPCSLOpen] = useState(false);
  const [formManualIPCSC, setFormManualIPCSC] = useState({
    pacienteId: '', nome: '', leito: '',
    dataColeta: '', dataInfeccao: '', germe: '',
    tipoGerme: 'patogeno', // 'patogeno' ou 'comensal'
    multiplasAmostras: false,
    sysFebre: false, dataFebre: '',
    sysCalafrios: false, dataCalafrios: '',
    sysHipotensao: false, dataHipotensao: ''
  });

  // CONTROLES DA AUDITORIA AUTOMATIZADA (ITU-AC)
  const [auditoriasITU, setAuditoriasITU] = useState([]);
  const [filtroStatusITU, setFiltroStatusITU] = useState('Suspeito');
  const [modalAuditoriaITU, setModalAuditoriaITU] = useState(null);

  // ==========================================
  // CONTROLES DE INSERÇÃO MANUAL (ITU-AC)
  // ==========================================
  const [isModalManualITUOpen, setIsModalManualITUOpen] = useState(false);
  const [formManualITU, setFormManualITU] = useState({
    pacienteId: '', nome: '', leito: '',
    dataColeta: '', germe: '', ufc: '', qtdEspecies: 1,
    sysFebre: false, dataFebre: '',
    sysDisuria: false, dataDisuria: '',
    sysDorSupra: false, dataDorSupra: '', // <--- ADICIONADO AQUI
    sysGiordano: false, dataGiordano: ''
  });

  const [mesRelatorioSelecao, setMesRelatorioSelecao] = useState(mesFiltroIrasCompartilhado || new Date().toISOString().slice(0, 7));

  const [modalRelatorioAberto, setModalRelatorioAberto] = useState(false);
  
  // Tabela Oficial OMS (DDD em Gramas para via Parenteral)
  const DDD_OMS = {
    "Ceftriaxona": 2, "Amoxicilina/Clavulanato": 3, "Cefepime": 4, "Oxacilina": 4, 
    "Ampicilina": 2, "Tazocin": 14, "Meropenem": 3, "Clindamicina": 1.8, 
    "Vancomicina": 2, "Fluconazol": 0.2, "Anfotericina B": 0.035, "Amicacina": 1, 
    "Gentamicina": 0.24, "Ciprofloxacino": 0.8, "Levofloxacino": 0.5, 
    "Metronidazol": 1.5, "SMT/TMP": 1.6
  };

  const dataAtual = new Date();
  const mesAtualString = `${dataAtual.getFullYear()}-${String(dataAtual.getMonth() + 1).padStart(2, '0')}`;
  const [mesFiltroOrigem, setMesFiltroOrigem] = useState(mesAtualString);
  const [mesRelatorio, setMesRelatorio] = useState(new Date().toISOString().substring(0, 7));

  // ==========================================
  // ESTADOS DO DOSSIÊ DE AUDITORIA
  // ==========================================
  const [isModalRelatorioOpen, setIsModalRelatorioOpen] = useState(false);
  const [isLoadingRelatorio, setIsLoadingRelatorio] = useState(false);
  
  // NOVOS ESTADOS PARA OS FILTROS
  const [filtroMesRelatorio, setFiltroMesRelatorio] = useState("");
  const [filtroCategoriaRelatorio, setFiltroCategoriaRelatorio] = useState("Todas");
  const [relatorioFechamento, setRelatorioFechamento] = useState({ ocorrencias: [], noturnas: [], extras: [], feriados: [], mes: '' });
  const [modalConferenciaOpen, setModalConferenciaOpen] = useState(false);
  const [gerandoPdf, setGerandoPdf] = useState(false);

  const [modalChecklistOpen, setModalChecklistOpen] = useState(false);
  const [textoChecklist, setTextoChecklist] = useState('');

  const [listaMedicos, setListaMedicos] = useState([]);
  const [listaProfissionais, setListaProfissionais] = useState([]);

  const [loadingGraficos, setLoadingGraficos] = useState(true);

  const [dadosDispositivos, setDadosDispositivos] = useState([]);
  const [dadosDesfechos, setDadosDesfechos] = useState([]);

  const [dataInfeccaoEditavel, setDataInfeccaoEditavel] = useState("");

  const [listaCenso, setListaCenso] = useState([]);

  const [abaIrasAtiva, setAbaIrasAtiva] = useState('geral');

  const [modalHistorico, setModalHistorico] = useState({ isOpen: false, tipo: '', paciente: null });
    // Estados para armazenar os dados vindos do Firebase
  const [historicoData, setHistoricoData] = useState([]);
  const [loadingHistorico, setLoadingHistorico] = useState(false);

  const [auditSAPS3, setAuditSAPS3] = useState(null);
  const [salvandoAuditoria, setSalvandoAuditoria] = useState(false);
  const [refreshTrigger, setRefreshTrigger] = useState(0);

  const [modalFeriadoOpen, setModalFeriadoOpen] = useState(false);
  const [novaDataFeriado, setNovaDataFeriado] = useState('');
  const [novaDescFeriado, setNovaDescFeriado] = useState('');
  const [feriadosAno, setFeriadosAno] = useState([]);
  const [descricoesFeriado, setDescricoesFeriado] = useState({});

  const SAPS3_CAMPOS_AUDITORIA = [
    { key: 'idade', label: 'Idade', tipo: 'select', match: 'Idade', options: [
      { label: '< 40 anos', pontos: 0 },
      { label: '40-59 anos', pontos: 5 },
      { label: '60-69 anos', pontos: 9 },
      { label: '70-79 anos', pontos: 13 },
      { label: '≥ 80 anos', pontos: 18 },
    ]},
    { key: 'comorbidades', label: 'Comorbidades', tipo: 'checkbox', options: [
      { label: 'Câncer Sólido', match: 'Câncer Sólido', pontos: 10 },
      { label: 'Hemato-onco', match: 'Hemato-onco', pontos: 12 },
      { label: 'Cirrose', match: 'Cirrose', pontos: 10 },
      { label: 'AIDS', match: 'AIDS', pontos: 12 },
      { label: 'IC NYHA IV', match: 'IC NYHA IV', pontos: 10 },
      { label: 'Imunossupressão', match: 'Imunossupressão', pontos: 3 },
    ]},
    { key: 'diasHospital', label: 'Internação Pré-UTI', tipo: 'select', match: 'Internação pré-UTI', options: [
      { label: '< 14 dias', pontos: 0 },
      { label: '14-27 dias', pontos: 6 },
      { label: '≥ 28 dias', pontos: 7 },
    ]},
    { key: 'origem', label: 'Origem da Admissão', tipo: 'select', match: 'Origem', options: [
      { label: 'Outros (PS/Sala/CC)', pontos: 0 },
      { label: 'RPA', pontos: 2 },
      { label: 'Enfermaria', pontos: 6 },
    ]},
    { key: 'motivoAdmissao', label: 'Tipo de Admissão', tipo: 'select', match: 'Admissão Cirúrgica', options: [
      { label: 'Clínica', pontos: 0 },
      { label: 'Cirúrgica Eletiva', pontos: -2 },
      { label: 'Cirúrgica de Urgência', pontos: 2 },
    ]},
    { key: 'cirurgiaUrgente', label: 'Cirurgia Urgente', tipo: 'select', match: 'Cirurgia Urgente', options: [
      { label: 'Não', pontos: 0 },
      { label: 'Sim', pontos: 5 },
    ]},
    { key: 'infeccao', label: 'Infecção na Admissão', tipo: 'select', match: 'Infecção', options: [
      { label: 'Não', pontos: 0 },
      { label: 'Sim', pontos: 5 },
    ]},
    { key: 'sitioInfeccao', label: 'Sítio Infeccioso', tipo: 'select', match: 'Sítio Infeccioso', options: [
      { label: 'Nenhum', pontos: 0 },
      { label: 'Respiratório', pontos: 6 },
      { label: 'Outros focos', pontos: 3 },
    ]},
    { key: 'sistemaRazao', label: 'Razão da Admissão', tipo: 'select', match: 'Razão', options: [
      { label: 'Metabólico/Endócrino', pontos: 4 },
      { label: 'Trauma/Outros', pontos: 5 },
      { label: 'Hematológico', pontos: 6 },
      { label: 'Neurológico', pontos: 7 },
      { label: 'Geniturinário/Renal', pontos: 8 },
      { label: 'Cardiovascular', pontos: 10 },
      { label: 'Respiratório', pontos: 10 },
      { label: 'Gastrointestinal/Digestivo', pontos: 12 },
    ]},
    { key: 'glasgow', label: 'Glasgow', tipo: 'select', match: 'Glasgow', options: [
      { label: '15', pontos: 0 },
      { label: '13-14', pontos: 2 },
      { label: '7-12', pontos: 7 },
      { label: '≤ 6', pontos: 15 },
    ]},
    { key: 'bilirrubina', label: 'Bilirrubina Total', tipo: 'select', match: 'Bilirrubina', options: [
      { label: '< 2.0', pontos: 0 },
      { label: '2.0-5.9', pontos: 4 },
      { label: '≥ 6.0', pontos: 5 },
    ]},
    { key: 'creatinina', label: 'Creatinina', tipo: 'select', match: 'Creatinina', options: [
      { label: '< 1.2', pontos: 0 },
      { label: '1.2-1.9', pontos: 2 },
      { label: '2.0-3.4', pontos: 7 },
      { label: '≥ 3.5', pontos: 8 },
    ]},
    { key: 'leucocitos', label: 'Leucócitos', tipo: 'select', match: 'Leucócitos', options: [
      { label: '4.000-19.999', pontos: 0 },
      { label: '< 4.000', pontos: 5 },
      { label: '≥ 20.000', pontos: 3 },
    ]},
    { key: 'ph', label: 'pH Arterial', tipo: 'select', match: 'pH', options: [
      { label: '≥ 7.25', pontos: 0 },
      { label: '< 7.25', pontos: 3 },
    ]},
    { key: 'plaquetas', label: 'Plaquetas', tipo: 'select', match: 'Plaquetas', options: [
      { label: '≥ 100.000', pontos: 0 },
      { label: '50.000-99.999', pontos: 5 },
      { label: '< 50.000', pontos: 8 },
    ]},
    { key: 'pao2fio2', label: 'PaO2/FiO2', tipo: 'select', match: 'PaO2', options: [
      { label: '≥ 250', pontos: 0 },
      { label: '100-249', pontos: 7 },
      { label: '< 100', pontos: 11 },
    ]},
    { key: 'fc', label: 'FC Inicial', tipo: 'select', match: 'FC Inicial', options: [
      { label: '< 120', pontos: 0 },
      { label: '120-159', pontos: 5 },
      { label: '≥ 160', pontos: 7 },
    ]},
    { key: 'pas', label: 'PAS Inicial', tipo: 'select', match: 'PAS Inicial', options: [
      { label: '≥ 120', pontos: 0 },
      { label: '90-119', pontos: 2 },
      { label: '70-89', pontos: 5 },
      { label: '< 70', pontos: 11 },
    ]},
    { key: 'temperatura', label: 'Temperatura Inicial', tipo: 'select', match: 'Temp.', options: [
      { label: '35.0-38.9', pontos: 0 },
      { label: '< 35.0', pontos: 5 },
      { label: '≥ 39.0', pontos: 3 },
    ]},
    { key: 'dva', label: 'Drogas Vasoativas', tipo: 'select', match: 'Vasoativo', options: [
      { label: 'Não', pontos: 0 },
      { label: 'Sim', pontos: 3 },
    ]},
  ];

  // Efeito que dispara a busca no Firebase toda vez que o modal é aberto
  useEffect(() => {
    if (modalHistorico.isOpen && modalHistorico.paciente) {
      const fetchHistorico = async () => {
        setLoadingHistorico(true);
        try {
          // =================================================================
          // 1. NOVA LÓGICA: FISIOTERAPIA (Lê direto do objeto do paciente)
          // =================================================================
          if (modalHistorico.tipo === 'MRC' || modalHistorico.tipo === 'IMS') {
            // Pega o physio do paciente ativo OU do backupProntuario (se for alta)
            const physio = modalHistorico.paciente.physio || modalHistorico.paciente.backupProntuario?.physio || {};
            
            // O IMS pode estar salvo como 'icuMobilityScale' ou 'ims'
            const targetObj = modalHistorico.tipo === 'MRC' 
              ? physio.mrcScore 
              : (physio.icuMobilityScale || physio.ims);
            
            if (targetObj && typeof targetObj === 'object') {
              // Converte o objeto {"01/07/2026": "52"} em um array para o modal
              const dataFormatada = Object.keys(targetObj).map(dataStr => {
                const [dia, mes, ano] = dataStr.split('/');
                return {
                  id: dataStr,
                  // Finge ser um Timestamp do Firebase para o modal não quebrar no .toDate()
                  dataRegistro: { toDate: () => new Date(ano, mes - 1, dia, 12, 0, 0) },
                  risco: modalHistorico.tipo === 'MRC' ? 'Força Muscular' : 'Mobilidade',
                  valor: targetObj[dataStr]
                };
              });
              
              // Ordena da mais recente para a mais antiga
              dataFormatada.sort((a, b) => b.dataRegistro.toDate() - a.dataRegistro.toDate());
              setHistoricoData(dataFormatada);
            } else {
              setHistoricoData([]);
            }
            setLoadingHistorico(false);
            return; // Sai da função para não rodar a busca do Firebase abaixo
          }

          // =================================================================
          // 2. LÓGICA ORIGINAL: BRADEN E MORSE (Busca no Firebase)
          // =================================================================
          // Pega o ID correto do paciente para buscar na coleção
          const idBusca = modalHistorico.paciente.idInternacao || modalHistorico.paciente.id;
          
          // Monta a pesquisa: Busca na coleção "indicadores_performance" onde o ID bate e o tipo é BRADEN ou MORSE
          const q = query(
            collection(db, "indicadores_performance"),
            where("idInternacao", "==", idBusca),
            where("tipo", "==", modalHistorico.tipo.toUpperCase())
          );
          
          const querySnapshot = await getDocs(q);
          const docs = [];
          querySnapshot.forEach((doc) => {
            docs.push({ id: doc.id, ...doc.data() });
          });
          
          // Ordena os resultados da data mais recente para a mais antiga
          docs.sort((a, b) => b.dataRegistro.toDate() - a.dataRegistro.toDate());
          
          setHistoricoData(docs);
        } catch (error) {
          console.error("Erro ao buscar histórico:", error);
        } finally {
          setLoadingHistorico(false);
        }
      };
      
      fetchHistorico();
    }
  }, [modalHistorico]);

  const [dataInicio, setDataInicio] = useState(
    new Date(new Date().setDate(new Date().getDate() - 30)).toISOString().split('T')[0]
  );
  const [dataFim, setDataFim] = useState(
    new Date().toISOString().split('T')[0]
  );

  // =========================================================
  // 1. ESTADOS (useState) - O ALMOXARIFADO
  // =========================================================
  const [leitosConfig, setLeitosConfig] = useState([]);
  const [capacidadeInput, setCapacidadeInput] = useState(10);
  const [isSavingConfig, setIsSavingConfig] = useState(false);

  // BACKUP DE LEITOS
  const [snapshotsLista, setSnapshotsLista] = useState([]);
  const [snapshotSelecionado, setSnapshotSelecionado] = useState('');
  const [restaurarModo, setRestaurarModo] = useState('vazios'); // 'vazios' | 'sobrescrever'
  const [leitoRestaurar, setLeitoRestaurar] = useState('');       // '' = todos
  const [limparLeitoVazio, setLimparLeitoVazio] = useState(false);
  const [isBackingUp, setIsBackingUp] = useState(false);
  const [isRestoring, setIsRestoring] = useState(false);
  const [msgBackup, setMsgBackup] = useState('');
  const [leitosDoSnapshot, setLeitosDoSnapshot] = useState([]); // leitos reais do backup escolhido

  const [listaEventosAdversos, setListaEventosAdversos] = useState([]);
  const [listaHistorico, setListaHistorico] = useState([]);
  const [metricasEquipe, setMetricasEquipe] = useState({
    total: 0, ativos: 0, pendentes: 0, carregando: true
  });

  // ESTADOS DA GESTÃO DE RISCO (NSP) - Exclusivo do Dashboard
  const [abaRiscoAtiva, setAbaRiscoAtiva] = useState('eventos');
  const [listaEventos, setListaEventos] = useState([]);
  const [eventoEmInvestigacao, setEventoEmInvestigacao] = useState(null);
  const [formInvestigacao, setFormInvestigacao] = useState({
    prontuario: '',
    faseCuidado: '',
    fatoresContribuintes: '',
    medidasPreventivas: '',
    statusAnalise: 'Em Análise'
  });

  // ESTADOS DO FILTRO DE DATAS (Padrão: Últimos 30 dias)
  const hoje = new Date();
  const trintaDiasAtras = new Date();
  trintaDiasAtras.setDate(hoje.getDate() - 30);

  const [filtroDataInicio, setFiltroDataInicio] = useState(trintaDiasAtras.toISOString().split('T')[0]);
  const [filtroDataFim, setFiltroDataFim] = useState(hoje.toISOString().split('T')[0]);

  // ESTADOS DAS ESCALAS ASSISTENCIAIS (AUDITORIA)
  const [listaEscalas, setListaEscalas] = useState([]);
  const [modalEscala, setModalEscala] = useState(null);

  const [mesFiltroCVC, setMesFiltroCVC] = useState(new Date().toISOString().slice(0, 7));
  const [acessosMesCVC, setAcessosMesCVC] = useState(null);

  // ===== CHECKLIST SVD =====
  const [mesFiltroSVD, setMesFiltroSVD] = useState(new Date().toISOString().slice(0, 7));
  const [acessosMesSVD, setAcessosMesSVD] = useState(null);
  const [checklistsSVDDoMes, setChecklistsSVDDoMes] = useState([]);
  const [checklistSVDSelecionado, setChecklistSVDSelecionado] = useState(null);
  const [modalRelatorioSVD, setModalRelatorioSVD] = useState(false);  

    // ===== CHECKLIST IOT =====
  const [mesFiltroIOT, setMesFiltroIOT] = useState(new Date().toISOString().slice(0, 7));
  const [checklistsIOTDoMes, setChecklistsIOTDoMes] = useState([]);
  const [metricasIOT, setMetricasIOT] = useState({ totalChecklists: 0, total100Porcento: 0 });
  const [acessosMesIOT, setAcessosMesIOT] = useState(null);
  const [checklistIOTSelecionado, setChecklistIOTSelecionado] = useState(null);
  const [modalRelatorioIOT, setModalRelatorioIOT] = useState(false);

  // =========================================================
  // 2. EFEITOS (useEffect) - OS SINCRONIZADORES (DADOS BRUTOS)
  // =========================================================

  // Sincroniza Leitos (ESSENCIAL: Agora carrega assim que abre o painel)
  useEffect(() => {
    if (!db) return;
    const q = collection(db, "leitos_uti");
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const dados = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setLeitosConfig(dados);
    });
    return () => unsubscribe();
  }, [db]);

  // 🔥 AUTO-CORREÇÃO DE STATUS (Sincroniza Nome vs Status para o Censo)
  useEffect(() => {
    const timeout = setTimeout(() => {
      // Alterado de 'leitos' para 'leitosConfig'
      if (typeof leitosConfig !== 'undefined' && leitosConfig.length > 0) {
        leitosConfig.forEach(async (l) => {
          const temPaciente = !!l.nome && l.nome.trim() !== '';
          // Se tem nome mas o status está Livre, força Ocupado no Firebase
          if (temPaciente && (l.status === 'Livre' || !l.status)) {
            try {
              const docId = l.id.includes('bed_') ? l.id : `bed_${l.id}`;
              await updateDoc(doc(db, 'leitos_uti', docId), { status: 'Ocupado' });
              console.log(`Leito ${docId} corrigido para Ocupado.`);
            } catch (e) {
              console.error("Erro na auto-correção:", e);
            }
          }
        });
      }
    }, 3000);
    return () => clearTimeout(timeout);
  }, [leitosConfig]);

  // Sincroniza Histórico de Internações
  useEffect(() => {
    if (!db) return;
    const q = collection(db, "origens_internacao"); 
    const unsubscribe = onSnapshot(q, (snapshot) => {
      const dados = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
      setListaHistorico(dados);
    });
    return () => unsubscribe();
  }, [db]);

  // BUSCA A EQUIPE DE MÉDICOS NO FIREBASE
  useEffect(() => {
    const carregarEquipeMedica = async () => {
      try {
        // Aponta para a coleção 'profissionais' filtrando apenas por 'Médico'
        // (Ajuste o nome do campo se no seu banco estiver diferente de "categoria" ou "cargo")
        const profRef = collection(db, "profissionais");
        const q = query(profRef, where("categoria", "==", "Médico")); 
        
        const querySnapshot = await getDocs(q);
        const medicosTemp = [];
        
        querySnapshot.forEach((doc) => {
          medicosTemp.push({ id: doc.id, ...doc.data() });
        });

        // Coloca em ordem alfabética para facilitar a busca
        medicosTemp.sort((a, b) => (a.nome || "").localeCompare(b.nome || ""));
        
        setListaMedicos(medicosTemp);
      } catch (error) {
        console.error("Erro ao carregar a lista de médicos:", error);
      }
    };

    carregarEquipeMedica();
  }, []);

 // BUSCA OS EVENTOS ADVERSOS EM TEMPO REAL (Câmera ao Vivo)
  useEffect(() => {
    const unsubscribe = onSnapshot(collection(db, "eventos_adversos"), (snapshot) => {
      const eventosTemp = [];
      
      snapshot.forEach((doc) => {
        // Empacota o documento com o ID para a lista
        eventosTemp.push({ id: doc.id, ...doc.data() });
      });

      // Ordena dos mais recentes para os mais antigos (opcional, mas recomendado)
      eventosTemp.sort((a, b) => new Date(b.dataHoraOcorrencia) - new Date(a.dataHoraOcorrencia));
      
      // A atualização da tela fica FORA do forEach
      setListaEventos(eventosTemp);
      
    }, (error) => {
      console.error("Erro ao sincronizar eventos adversos ao vivo:", error);
    });

    // Quando o senhor trocar de tela, ele desliga o radar para economizar memória e internet
    return () => unsubscribe();
  }, []);

  // Sincroniza Carrinho de EMG (por mês selecionado)
  useEffect(() => {
    if (!db || !mesFiltroCarrinhoEMG) return;
    
    const fetchCarrinhoEMG = async () => {
      setLoadingCarrinhoEMG(true);
      try {
        const [ano, mes] = mesFiltroCarrinhoEMG.split('-');
        const primeiroDia = `${mesFiltroCarrinhoEMG}-01`;
        const ultimoDia = new Date(Number(ano), Number(mes), 0);
        const ultimoDiaStr = `${mesFiltroCarrinhoEMG}-${String(ultimoDia.getDate()).padStart(2, '0')}`;
        
        const q = query(
          collection(db, "carrinho_emg"),
          where("data", ">=", primeiroDia),
          where("data", "<=", ultimoDiaStr)
        );
        
        const snapshot = await getDocs(q);
        const dados = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
        setListaCarrinhoEMG(dados);
      } catch (error) {
        console.error("Erro ao buscar carrinho_emg:", error);
      } finally {
        setLoadingCarrinhoEMG(false);
      }
    };
    
    fetchCarrinhoEMG();
  }, [mesFiltroCarrinhoEMG, db]);

  // BUSCA DADOS DE ESCALAS (ATIVOS E HISTÓRICO COM FILTRO DE DATA)
  useEffect(() => {
    if (abaRiscoAtiva === 'escalas') {
      const buscarAuditoriaEscalas = async () => {
        try {
          // Função ultra-blindada para ler datas do Firebase (Timestamps ou Strings)
          const parseData = (dataStr) => {
            if (!dataStr) return new Date(0);
            if (typeof dataStr.toDate === 'function') return dataStr.toDate();
            if (dataStr.seconds) return new Date(dataStr.seconds * 1000);
            if (typeof dataStr === 'string' && dataStr.includes('/')) {
              const parts = dataStr.split(' ')[0].split('/');
              if (parts.length === 3) return new Date(`${parts[2]}-${parts[1]}-${parts[0]}T12:00:00`);
            }
            return new Date(dataStr);
          };

          // 1. Busca Histórico (ADICIONAMOS A DATA DE SAÍDA)
          const snapHist = await getDocs(collection(db, "internacoes_historico"));
          const historico = snapHist.docs.map(doc => {
            const data = doc.data();
            return {
              id: doc.id,
              idInternacao: data.idInternacao,
              nome: data.nomePaciente || data.nome,
              dataInternacao: data.dataEntrada || data.dataInternacao,
              dataSaida: data.dataSaida || data.dataDesfecho,
              status: 'Alta/Óbito',
              // Puxando do backupProntuario para pacientes de alta:
              admissaoFisioterapia: data.backupProntuario?.admissaoFisioterapia || null,
              physio: data.backupProntuario?.physio || null
            };
          });

          // 2. Busca Ativos
          const snapAtivos = await getDocs(collection(db, "leitos_uti"));
          const ativos = snapAtivos.docs
            .map(doc => ({ id: doc.id, ...doc.data() }))
            .filter(p => p.nome)
            .map(p => ({
              id: p.id,
              idInternacao: p.idInternacao,
              nome: p.nome,
              dataInternacao: p.dataInternacao,
              dataSaida: new Date(),
              status: 'Internado',
              // Puxando direto do leito para pacientes ativos:
              admissaoFisioterapia: p.admissaoFisioterapia || null,
              physio: p.physio || null
            }));

          let todos = [...ativos, ...historico];
          
          const inicio = new Date(`${filtroDataInicio}T00:00:00`);
          const fim = new Date(`${filtroDataFim}T23:59:59`);

          // 4. Filtro principal de exibição na tabela
          todos = todos.filter(pac => {
            const dataPac = parseData(pac.dataInternacao);
            return dataPac >= inicio && dataPac <= fim;
          });

          // =========================================================================
          // 🔥 BUSCA E CRUZAMENTO COM JANELA DE TEMPO
          // =========================================================================
          const snapIndicadores = await getDocs(collection(db, "indicadores_performance"));
          const indicadores = snapIndicadores.docs.map(doc => doc.data());

          const pacientesComEscalas = todos.map(pac => {
            const pacDataInt = parseData(pac.dataInternacao);
            // Se for alta mas não tiver data de saída registrada, usa a data atual como segurança máxima
            const pacDataSai = pac.status === 'Internado' || !pac.dataSaida ? new Date() : parseData(pac.dataSaida);

            // Função interna para achar a escala correta
            const obterEscala = (tipo) => {
              // 1. Filtra as escalas que pertencem a este paciente (por ID ou Nome + Data)
              const escalasDoPaciente = indicadores.filter(ind => {
                if (ind.tipo !== tipo) return false;
                
                // Match Perfeito por ID (Bala de Prata)
                if (ind.idInternacao && pac.idInternacao && String(ind.idInternacao) === String(pac.idInternacao)) {
                  return true;
                }
                
                // Match por Nome + JANELA DE TEMPO (O Segredo!)
                if (ind.nomePaciente === pac.nome) {
                  const dataInd = parseData(ind.dataRegistro || ind.data);
                  
                  // Margem: Considera escalas feitas 1 dia antes da admissão até 1 dia após a saída
                  const inicioJanela = new Date(pacDataInt);
                  inicioJanela.setDate(inicioJanela.getDate() - 1);
                  
                  const fimJanela = new Date(pacDataSai);
                  fimJanela.setDate(fimJanela.getDate() + 1);
                  
                  if (dataInd >= inicioJanela && dataInd <= fimJanela) {
                    return true;
                  }
                }
                return false;
              });

              if (escalasDoPaciente.length === 0) return null;

              // 2. Se achou mais de uma (ex: refez a escala), pega a mais recente!
              escalasDoPaciente.sort((a, b) => parseData(b.dataRegistro || b.data) - parseData(a.dataRegistro || a.data));
              
              return { score: escalasDoPaciente[0].valor, respostas: escalasDoPaciente[0].respostas };
            };

            return {
              ...pac,
              saps3: obterEscala("SAPS 3"),
              braden: obterEscala("BRADEN"),
              morse: obterEscala("MORSE")
            };
          });

          // 5. Ordena do mais recente para o mais antigo na tabela
          pacientesComEscalas.sort((a, b) => parseData(b.dataInternacao) - parseData(a.dataInternacao));
          
          setListaEscalas(pacientesComEscalas);
        } catch (error) {
          console.error("Erro ao buscar auditoria de escalas:", error);
        }
      };
      buscarAuditoriaEscalas();
    }
  }, [abaRiscoAtiva, filtroDataInicio, filtroDataFim, refreshTrigger]);

  // =========================================================
  // BUSCA A EQUIPE MULTIPROFISSIONAL NO FIREBASE (GATILHO AUTOMÁTICO)
  // =========================================================
  useEffect(() => {
    const buscarEquipeMultiprofissional = async () => {
      try {
        const profRef = collection(db, "profissionais");
        const snapshot = await getDocs(profRef);
        const equipe = [];

        snapshot.forEach(doc => {
          const dados = doc.data();
          equipe.push({ id: doc.id, ...dados });
        });

        // Ordena por ordem alfabética para deixar o Select organizado
        equipe.sort((a, b) => (a.nome || '').localeCompare(b.nome || ''));
        setListaProfissionais(equipe);
        
      } catch (error) {
        console.error("Erro ao carregar a equipe multiprofissional:", error);
      }
    };

    // 🚨 AQUI ESTÁ O PASSO 3: O GATILHO QUE DISPARA A FUNÇÃO AO ABRIR O SISTEMA
    buscarEquipeMultiprofissional();
  }, []);

  // =========================================================================
  // QUADRO DE PESSOAL COMPARTILHADO ENTRE CATEGORIAS
  // O técnico de enfermagem também cobre hemodiálise (e vice-versa). Ao
  // adicionar servidor na grade de uma dessas categorias, a lista precisa
  // mostrar as duas — senão o profissional fica invisível na aba "errada".
  // =========================================================================
  const CATEGORIAS_DO_QUADRO = {
    'Téc. Hemodiálise': ['Téc. Hemodiálise', 'Téc. Enfermagem'],
    'Téc. Enfermagem':  ['Téc. Enfermagem', 'Téc. Hemodiálise'],
  };

  const categoriasPermitidas = (catAtiva) => {
    const quadro = CATEGORIAS_DO_QUADRO[catAtiva] || [catAtiva];
    // Regra que já existia: na Farmácia, a Gerência de Farmácia também aparece
    return catAtiva === 'Farmácia' ? [...quadro, 'Gerência de Farmácia'] : quadro;
  };

  // ===== IDENTIDADE DA LINHA DA ESCALA = NOME + MATRÍCULA =====
  // A mesma pessoa pode ter dois contratos (matrículas diferentes) e cada
  // contrato é uma linha legítima. O nome NUNCA carrega dois números.

  // Base do nome sem nenhum dígito:
  // "LUCIANO FOGAÇA DIAS 108278" → "LUCIANO FOGAÇA DIAS"
  const nomeBaseServidor = (nome) => String(nome || '')
    .toUpperCase()
    .replace(/\d+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const identidadeLinha = (valor) => {
    const limpo = String(valor ?? '')
      .toUpperCase()
      .replace(/\[[^\]]*\]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const mat = (limpo.match(/(\d{3,})\s*$/) || [])[1] || '';
    return {
      nome: nomeBaseServidor(limpo).normalize('NFD').replace(/[\u0300-\u036f]/g, '')
        .replace(/[^A-Z ]/g, ' ').replace(/\s+/g, ' ').trim(),
      matricula: mat.replace(/^0+/, '')
    };
  };

  // Rótulo canônico "NOME MATRÍCULA" — sempre uma matrícula só.
  const rotuloServidor = (prof, matriculaForcada = '') => {
    const base = nomeBaseServidor(prof?.nome);
    if (!base) return '';
    const mat = String(matriculaForcada || prof?.matricula || '').replace(/\D/g, '')
      || (String(prof?.nome || '').match(/(\d{3,})\s*$/) || [])[1] || '';
    return mat ? `${base} ${mat}` : base;
  };

  // Um profissional com N matrículas gera N opções (N contratos).
  const opcoesDoProfissional = (prof) => {
    const base = nomeBaseServidor(prof?.nome);
    if (!base) return [];

    const doCampo = Array.isArray(prof?.matriculas) ? prof.matriculas : [];
    const lista = [...new Set(
      [...doCampo, prof?.matricula]
        .map(m => String(m ?? '').replace(/\D/g, ''))
        .filter(Boolean)
    )];

    if (!lista.length) {
      const doNome = (String(prof?.nome || '').match(/(\d{3,})\s*$/) || [])[1] || '';
      return [{ rotulo: doNome ? `${base} ${doNome}` : base, matricula: doNome }];
    }
    return lista.map(m => ({ rotulo: `${base} ${m}`, matricula: m }));
  };

  // Opções do <select>: uma entrada por CONTRATO, sem repetir e sem quem já
  // está na grade com aquela matrícula.
  const opcoesServidor = (catAtiva, jaNaGrade) => {
    const permitidas = categoriasPermitidas(catAtiva);
    const linhasNaGrade = Object.keys(jaNaGrade || {}).map(identidadeLinha);

    const contratoJaExiste = (nome, mat) => linhasNaGrade.some(l => {
      if (l.nome !== nome) return false;
      if (!l.matricula || !mat) return true;
      return l.matricula === String(mat).replace(/^0+/, '');
    });

    const vistos = new Set();
    const saida = [];
    (listaProfissionais || [])
      .filter(p => p && p.nome && permitidas.includes(p.categoria))
      .forEach(prof => {
        opcoesDoProfissional(prof).forEach(op => {
          const id = identidadeLinha(op.rotulo);
          if (!id.nome) return;
          if (contratoJaExiste(id.nome, id.matricula)) return;
          const chave = `${id.nome}|${id.matricula}`;
          if (vistos.has(chave)) return;
          vistos.add(chave);
          saida.push({ id: prof.id, rotulo: op.rotulo, matricula: op.matricula });
        });
      });

    return saida.sort((a, b) => a.rotulo.localeCompare(b.rotulo, 'pt-BR'));
  };

  // Inicializa o formulário de auditoria parseando as respostas existentes
  const inicializarAuditSAPS3 = (respostas) => {
    const form = {};
    SAPS3_CAMPOS_AUDITORIA.forEach(campo => {
      if (campo.tipo === 'checkbox') form[campo.key] = [];
      else form[campo.key] = 0;
    });

    if (!Array.isArray(respostas)) return form;

    respostas.forEach(str => {
      SAPS3_CAMPOS_AUDITORIA.forEach(campo => {
        if (campo.tipo === 'checkbox') {
          campo.options.forEach(opt => {
            if (str.includes(opt.match) && !form[campo.key].includes(opt.match)) {
              form[campo.key].push(opt.match);
            }
          });
        } else if (campo.match && str.includes(campo.match)) {
          const ptsMatch = str.match(/([+-]?\d+)\s*$/);
          if (ptsMatch) form[campo.key] = parseInt(ptsMatch[1]);
        }
      });
    });
    return form;
  };

  // Calcula score, probabilidade e details em tempo real
  const calcularAuditScore = () => {
    if (!auditSAPS3) return { score: 0, prob: '0.0', details: [] };
    let score = 0;
    const details = [];

    SAPS3_CAMPOS_AUDITORIA.forEach(campo => {
      if (campo.tipo === 'checkbox') {
        (auditSAPS3[campo.key] || []).forEach(selectedMatch => {
          const opt = campo.options.find(o => o.match === selectedMatch);
          if (opt) { score += opt.pontos; details.push(`${opt.label}: +${opt.pontos}`); }
        });
      } else {
        const pontos = auditSAPS3[campo.key] ?? 0;
        if (pontos !== 0) {
          score += pontos;
          const opt = campo.options.find(o => o.pontos === pontos);
          if (opt) details.push(`${campo.label}: ${opt.label} (${pontos > 0 ? '+' : ''}${pontos})`);
        }
      }
    });

    const logit = -32.6659 + 7.3068 * Math.log(Math.max(score, 1) + 20.5958);
    const prob = ((Math.exp(logit) / (1 + Math.exp(logit))) * 100).toFixed(1);
    return { score, prob, details };
  };

  const formatarDataHoraBR = (valor) => {
    let d;
    if (valor && typeof valor.toDate === 'function') {
      d = valor.toDate();            // Firestore Timestamp → Date
    } else if (valor instanceof Date) {
      d = valor;
    } else if (typeof valor === 'string' || typeof valor === 'number') {
      d = new Date(valor);
    } else {
      return '';
    }
    if (isNaN(d.getTime())) return '';
    const dd = String(d.getDate()).padStart(2, '0');
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const hh = String(d.getHours()).padStart(2, '0');
    const min = String(d.getMinutes()).padStart(2, '0');
    return `${dd}-${mm}-${d.getFullYear()} ${hh}:${min}`;
  };

  const carregarSnapshots = async () => {
    try {
      const lista = await listarSnapshots();
      setSnapshotsLista(lista);
      if (lista.length > 0) setSnapshotSelecionado(prev => prev || lista[0].id);
    } catch (err) {
      console.error('Erro ao listar backups:', err);
      setMsgBackup('Erro ao listar backups. Verifique o console.');
    }
  };

  const gerarBackupAgora = async () => {
    setIsBackingUp(true);
    setMsgBackup('');
    try {
      await gerarSnapshotLeitos('manual-config');
      await carregarSnapshots();
      setMsgBackup(`Backup gerado em ${formatarDataHoraBR(new Date().toISOString())}`);
    } catch (err) {
      console.error('Erro ao gerar backup:', err);
      setMsgBackup('Erro ao gerar backup. Verifique o console.');
    } finally {
      setIsBackingUp(false);
    }
  };

  const restaurarBackup = async () => {
    if (!snapshotSelecionado) return;
    const sSel = snapshotsLista.find(s => s.id === snapshotSelecionado);
    const horaBackup = formatarDataHoraBR(sSel?.criadoEm);

    const alvoTexto = leitoRestaurar
      ? `APENAS o Leito ${leitoRestaurar.replace('bed_', '')}`
      : 'TODOS os leitos';

    let detalheModo = '';
    if (restaurarModo === 'vazios') {
      detalheModo = 'Somente os campos vazios/faltantes serão preenchidos. Dados atuais NÃO serão sobrescritos.';
    } else if (limparLeitoVazio) {
      detalheModo = 'Os leitos serão SUBSTITUÍDOS pelo conteúdo do backup. Leitos vazios no backup terão o paciente REMOVIDO.';
    } else {
      detalheModo = 'Os leitos serão SUBSTITUÍDOS pelo conteúdo do backup.';
    }

    const aceito = window.confirm(
      `Restaurar ${alvoTexto} a partir do backup de ${horaBackup}?\n\n${detalheModo}`
    );
    if (!aceito) return;

    setIsRestoring(true);
    setMsgBackup('');
    try {
      const restaurados = await restaurarSnapshot(snapshotSelecionado, {
        apenasCamposVazios: restaurarModo === 'vazios',
        leitosAlvo: leitoRestaurar ? [leitoRestaurar] : [],
        substituirLeitoVazio: restaurarModo !== 'vazios' && limparLeitoVazio
      });
      setMsgBackup(`${restaurados.length} leito(s) restaurado(s) a partir de ${horaBackup}`);
    } catch (err) {
      console.error('Erro ao restaurar backup:', err);
      setMsgBackup('Erro ao restaurar. Verifique o console.');
    } finally {
      setIsRestoring(false);
    }
  };
  
  useEffect(() => {
    if (subViewEquipe === 'config') carregarSnapshots();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [subViewEquipe]);

  // Carrega os leitos existentes no snapshot selecionado — o seletor passa a
  // mostrar o que o backup realmente contém, em vez de 12 fixos.
  useEffect(() => {
    let cancelado = false;
    if (!snapshotSelecionado) { setLeitosDoSnapshot([]); return undefined; }
    listarLeitosDoSnapshot(snapshotSelecionado)
      .then(lista => { if (!cancelado) setLeitosDoSnapshot(Array.isArray(lista) ? lista : []); })
      .catch(err => {
        console.error('Erro ao listar leitos do snapshot:', err);
        if (!cancelado) setLeitosDoSnapshot([]);
      });
    return () => { cancelado = true; };
  }, [snapshotSelecionado]);

  // Salva a auditoria no Firebase
  const salvarAuditoriaSAPS3 = async () => {
    if (!auditSAPS3 || !modalEscala?.meta?.id) return;
    setSalvandoAuditoria(true);
    try {
      const { score, prob, details } = calcularAuditScore();
      const meta = modalEscala.meta;
      const collectionName = meta.status === 'Alta/Óbito' ? 'internacoes_historico' : 'leitos_uti';
      const prefix = meta.status === 'Alta/Óbito' ? 'backupProntuario.saps3.' : 'saps3.';

      const updateData = {};
      updateData[`${prefix}isLocked`] = true;
      updateData[`${prefix}lockedScore`] = score;
      updateData[`${prefix}lockedProb`] = prob;
      updateData[`${prefix}lockedDetails`] = details;
      updateData[`${prefix}auditadoPor`] = userProfile?.nome || 'Gestor';
      updateData[`${prefix}auditadoEm`] = new Date().toISOString();

      await updateDoc(doc(db, collectionName, meta.id), updateData);

      if (meta.idInternacao) {
        const q = query(
          collection(db, "indicadores_performance"),
          where("idInternacao", "==", meta.idInternacao),
          where("tipo", "==", "SAPS 3")
        );
        const snap = await getDocs(q);
        for (const d of snap.docs) {
          await updateDoc(doc(db, "indicadores_performance", d.id), {
            valor: score, respostas: details
          });
        }
      }

      setModalEscala(null);
      setAuditSAPS3(null);
      setRefreshTrigger(prev => prev + 1);
    } catch (error) {
      console.error("Erro ao salvar auditoria:", error);
      alert("Erro ao salvar auditoria. Verifique o console.");
    } finally {
      setSalvandoAuditoria(false);
    }
  };

  const mesEfetivoAuditoria = (a) => a?.mesInfeccao
    || (a?.dataInfeccao ? String(a.dataInfeccao).slice(0, 7) : null)
    || a?.mesReferencia || '';

  const imprimirRelatorioCVC = (checklists, mesAno, metricas, acessosMes, casosIPCSL = []) => {
    // Análise das barreiras mais falhas
    const analiseBarreiras = {};
    let totalItens = 0;
    let totalCumpridos = 0;

    checklists.forEach(c => {
      if (!c.itens || !Array.isArray(c.itens)) return;
      c.itens.forEach(item => {
        totalItens++;
        if (item.cumprida) totalCumpridos++;
        
        const nome = item.label || item.key || `Item`;
        if (!analiseBarreiras[nome]) {
          analiseBarreiras[nome] = { total: 0, cumpridas: 0, falhas: 0 };
        }
        analiseBarreiras[nome].total++;
        if (item.cumprida) {
          analiseBarreiras[nome].cumpridas++;
        } else {
          analiseBarreiras[nome].falhas++;
        }
      });
    });

    const barreirasOrdenadas = Object.entries(analiseBarreiras)
      .map(([nome, dados]) => ({
        nome,
        ...dados,
        taxaFalha: dados.total > 0 ? Math.round((dados.falhas / dados.total) * 100) : 0,
      }))
      .sort((a, b) => b.taxaFalha - a.taxaFalha);

    const [ano, mes] = mesAno ? mesAno.split('-') : ['', ''];
    const meses = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
    const nomeMes = meses[parseInt(mes) - 1] || mes;

    const totalChecklists = checklists.length;
    const total100Porcento = checklists.filter(c => c.todasCumpridas).length;
    const cobertura = acessosMes > 0 ? Math.round((totalChecklists / acessosMes) * 100) : 0;
    const conformidadeGeral = totalItens > 0 ? Math.round((totalCumpridos / totalItens) * 100) : 0;

    // Monta as linhas da tabela de barreiras
    const linhasBarreiras = barreirasOrdenadas.map(b => `
      <tr${b.taxaFalha > 0 ? ' style="background-color: #fef2f2;"' : ''}>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; font-weight: 500;">${b.nome}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">${b.total}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">${b.cumpridas}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">${b.falhas}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center; font-weight: bold; color: ${b.taxaFalha > 0 ? '#b91c1c' : '#047857'};">${b.taxaFalha}%</td>
      </tr>
    `).join('');

    // Monta as linhas da tabela de checklists (SEM a coluna Leito)
    const linhasChecklists = checklists.map((c, i) => `
      <tr${i % 2 === 0 ? '' : ' style="background-color: #f8fafc;"'}>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.paciente}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.data?.split('-').reverse().join('/')} ${c.horario || ''}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.tipoCateter}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.localInsercao}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.medico}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center; font-weight: bold; color: ${c.todasCumpridas ? '#047857' : '#b91c1c'};">${c.cumpridas}/${c.total}</td>
      </tr>
    `).join('');

    // ── IPCSL: categorias classificadas ───────────────────────
    const categoriasIPCSL = [
      { id: 'IPCSL',          label: 'IPCSL — relacionada ao cateter' },
      { id: 'NaoRelacionada', label: 'IPCSL — não relacionada ao cateter' },
      { id: 'Importada',      label: 'IPCSL — importada (não contabiliza na UTI)' },
      { id: 'Descartado',     label: 'Descartado' }
    ];
    const mesEfetivo = (a) => a?.mesInfeccao
      || (a?.dataInfeccao ? String(a.dataInfeccao).slice(0, 7) : null)
      || a?.mesReferencia || '';
    const casosDoMes = (casosIPCSL || []).filter(a => mesEfetivo(a) === mesAno);
    const linhasResumoCat = categoriasIPCSL.map(c => `
      <tr>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.label}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center; font-weight: bold;">${casosDoMes.filter(a => a.status === c.id).length}</td>
      </tr>
    `).join('');
    const linhasCasosIPCSL = casosDoMes
      .slice()
      .sort((a, b) => (a.dataInfeccao || '').localeCompare(b.dataInfeccao || ''))
      .map(c => `
      <tr>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.nome}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.dataInfeccao ? c.dataInfeccao.split('-').reverse().join('/') : (c.dataEventoDOE || '').split('-').reverse().join('/')}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.germe || '-'}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">${categoriasIPCSL.find(x => x.id === c.status)?.label || c.status}</td>
      </tr>
    `).join('');

    const dataEmissao = new Date().toLocaleDateString('pt-BR');

    const html = `<!DOCTYPE html>
  <html>
  <head>
    <meta charset="UTF-8">
    <title>Relatório de Checklists CVC - ${nomeMes}/${ano}</title>
    <style>
      @page { margin: 20mm 15mm; }
      * { margin: 0; padding: 0; box-sizing: border-box; }
      body { 
        font-family: Arial, Helvetica, sans-serif; 
        font-size: 12px; 
        color: #1e293b; 
        line-height: 1.5;
        padding: 20px;
      }
      .header {
        text-align: center;
        border-bottom: 2px solid #1e293b;
        padding-bottom: 15px;
        margin-bottom: 20px;
      }
      .header h1 { font-size: 18px; text-transform: uppercase; letter-spacing: 1px; }
      .header p { font-size: 12px; color: #64748b; margin-top: 4px; }
      h2 { 
        font-size: 14px; 
        border-bottom: 1px solid #cbd5e1; 
        padding-bottom: 4px; 
        margin-bottom: 10px; 
        margin-top: 20px; 
      }
      table { width: 100%; border-collapse: collapse; margin-bottom: 15px; }
      th { 
        background-color: #f1f5f9; 
        padding: 8px; 
        text-align: left; 
        font-size: 11px; 
        text-transform: uppercase; 
        letter-spacing: 0.5px;
        border-bottom: 2px solid #cbd5e1;
      }
      th.center { text-align: center; }
      .resumo-table td { padding: 5px 8px; border-bottom: 1px solid #e2e8f0; }
      .resumo-table td:first-child { font-weight: 600; width: 280px; }
      .footer { 
        border-top: 1px solid #cbd5e1; 
        padding-top: 10px; 
        margin-top: 30px; 
        text-align: center; 
        font-size: 10px; 
        color: #94a3b8; 
      }
      @media print {
        body { padding: 0; }
      }
    </style>
  </head>
  <body>
    <div class="header">
      <h1>Relatório de Checklists CVC</h1>
      <p>Período: ${nomeMes} / ${ano} &nbsp;|&nbsp; Emitido em: ${dataEmissao}</p>
    </div>

    <h2>1. Resumo do Período</h2>
    <table class="resumo-table">
      <tr><td>Total de checklists registrados</td><td>${totalChecklists}</td></tr>
      <tr><td>Total de acessos realizados</td><td>${acessosMes}</td></tr>
      <tr><td>Taxa de cobertura</td><td>${cobertura}%</td></tr>
      <tr><td>Checklists com 100% das barreiras</td><td>${total100Porcento} (${totalChecklists > 0 ? Math.round((total100Porcento / totalChecklists) * 100) : 0}%)</td></tr>
      <tr><td>Conformidade geral (itens)</td><td>${conformidadeGeral}% (${totalCumpridos}/${totalItens} itens)</td></tr>
    </table>

    <h2>2. Análise de Barreiras</h2>
    ${barreirasOrdenadas.length > 0 ? `
    <table>
      <thead>
        <tr>
          <th>Barreira</th>
          <th class="center">Total</th>
          <th class="center">Cumpridas</th>
          <th class="center">Falhas</th>
          <th class="center">Taxa de Falha</th>
        </tr>
      </thead>
      <tbody>
        ${linhasBarreiras}
      </tbody>
    </table>
    ` : '<p style="color: #94a3b8; font-style: italic;">Nenhum checklist com itens detalhados registrado no período.</p>'}

    <h2>3. Checklists Registrados</h2>
    ${checklists.length > 0 ? `
    <table>
      <thead>
        <tr>
          <th>Paciente</th>
          <th>Data</th>
          <th>Cateter</th>
          <th>Local</th>
          <th>Médico</th>
          <th class="center">Barreiras</th>
        </tr>
      </thead>
      <tbody>
        ${linhasChecklists}
      </tbody>
    </table>
    ` : '<p style="color: #94a3b8; font-style: italic;">Nenhum checklist registrado no período.</p>'}

    <h2>4. IPCSL — Casos por Categoria</h2>
    <table>
      <thead>
        <tr>
          <th>Categoria</th>
          <th class="center">Quantidade</th>
        </tr>
      </thead>
      <tbody>
        ${linhasResumoCat}
      </tbody>
    </table>

    <h2>5. Casos de IPCSL do Período</h2>
    ${casosDoMes.length > 0 ? `
    <table>
      <thead>
        <tr>
          <th>Paciente</th>
          <th>Data da Infecção</th>
          <th>Germe</th>
          <th>Categoria</th>
        </tr>
      </thead>
      <tbody>
        ${linhasCasosIPCSL}
      </tbody>
    </table>
    ` : '<p style="color: #94a3b8; font-style: italic;">Nenhum caso de IPCSL classificado no período.</p>'}

    <div class="footer">
      <p>Relatório gerado automaticamente pelo sistema de gestão de leitos UTI</p>
      <p>Documento institucional — UTI Municipal de Ariquemes</p>
    </div>

    <script>
      window.onload = function() { window.print(); };
    <\/script>
  </body>
  </html>`;

    const janela = window.open('', '_blank');
    janela.document.write(html);
    janela.document.close();
  };

  const imprimirRelatorioSVD = (checklists, mesAno, metricas, acessosMes) => {
    const analiseItens = {};
    let totalItens = 0;
    let totalCumpridos = 0;

    checklists.forEach(c => {
      if (!c.itens || !Array.isArray(c.itens)) return;
      c.itens.forEach(item => {
        totalItens++;
        if (item.cumprida) totalCumpridos++;
        const nome = item.label || item.key || `Item`;
        if (!analiseItens[nome]) {
          analiseItens[nome] = { total: 0, cumpridas: 0, falhas: 0 };
        }
        analiseItens[nome].total++;
        if (item.cumprida) {
          analiseItens[nome].cumpridas++;
        } else {
          analiseItens[nome].falhas++;
        }
      });
    });

    const itensOrdenados = Object.entries(analiseItens)
      .map(([nome, dados]) => ({
        nome,
        ...dados,
        taxaFalha: dados.total > 0 ? Math.round((dados.falhas / dados.total) * 100) : 0,
      }))
      .sort((a, b) => b.taxaFalha - a.taxaFalha);

    const [ano, mes] = mesAno ? mesAno.split('-') : ['', ''];
    const meses = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
    const nomeMes = meses[parseInt(mes) - 1] || mes;

    const totalChecklists = checklists.length;
    const total100Porcento = checklists.filter(c => c.todasCumpridas).length;
    const cobertura = acessosMes > 0 ? Math.round((totalChecklists / acessosMes) * 100) : 0;
    const conformidadeGeral = totalItens > 0 ? Math.round((totalCumpridos / totalItens) * 100) : 0;

    const linhasItens = itensOrdenados.map(b => `
      <tr${b.taxaFalha > 0 ? ' style="background-color: #fef2f2;"' : ''}>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; font-weight: 500;">${b.nome}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">${b.total}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">${b.cumpridas}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">${b.falhas}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center; font-weight: bold; color: ${b.taxaFalha > 0 ? '#b91c1c' : '#047857'};">${b.taxaFalha}%</td>
      </tr>
    `).join('');

    const linhasChecklists = checklists.map((c, i) => `
      <tr${i % 2 === 0 ? '' : ' style="background-color: #f8fafc;"'}>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.paciente}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.data?.split('-').reverse().join('/')} ${c.horario || ''}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.indicacao}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.enfermeiro}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center; font-weight: bold; color: ${c.todasCumpridas ? '#047857' : '#b91c1c'};">${c.cumpridas}/${c.total}</td>
      </tr>
    `).join('');

    const dataEmissao = new Date().toLocaleDateString('pt-BR');

    const html = `<!DOCTYPE html>
  <html>
  <head>
    <meta charset="UTF-8">
    <title>Relatório de Checklists SVD - ${nomeMes}/${ano}</title>
    <style>
      @page { margin: 20mm 15mm; }
      * { margin: 0; padding: 0; box-sizing: border-box; }
      body { 
        font-family: Arial, Helvetica, sans-serif; 
        font-size: 12px; 
        color: #1e293b; 
        line-height: 1.5;
        padding: 20px;
      }
      .header {
        text-align: center;
        border-bottom: 2px solid #1e293b;
        padding-bottom: 15px;
        margin-bottom: 20px;
      }
      .header h1 { font-size: 18px; text-transform: uppercase; letter-spacing: 1px; }
      .header p { font-size: 12px; color: #64748b; margin-top: 4px; }
      h2 { 
        font-size: 14px; 
        border-bottom: 1px solid #cbd5e1; 
        padding-bottom: 4px; 
        margin-bottom: 10px; 
        margin-top: 20px; 
      }
      table { width: 100%; border-collapse: collapse; margin-bottom: 15px; }
      th { 
        background-color: #f1f5f9; 
        padding: 8px; 
        text-align: left; 
        font-size: 11px; 
        text-transform: uppercase; 
        letter-spacing: 0.5px;
        border-bottom: 2px solid #cbd5e1;
      }
      th.center { text-align: center; }
      .resumo-table td { padding: 5px 8px; border-bottom: 1px solid #e2e8f0; }
      .resumo-table td:first-child { font-weight: 600; width: 280px; }
      .footer { 
        border-top: 1px solid #cbd5e1; 
        padding-top: 10px; 
        margin-top: 30px; 
        text-align: center; 
        font-size: 10px; 
        color: #94a3b8; 
      }
      @media print {
        body { padding: 0; }
      }
    </style>
  </head>
  <body>
    <div class="header">
      <h1>Relatório de Checklists SVD</h1>
      <p>Período: ${nomeMes} / ${ano} &nbsp;|&nbsp; Emitido em: ${dataEmissao}</p>
    </div>

    <h2>1. Resumo do Período</h2>
    <table class="resumo-table">
      <tr><td>Total de checklists registrados</td><td>${totalChecklists}</td></tr>
      <tr><td>Total de sondagens realizadas</td><td>${acessosMes}</td></tr>
      <tr><td>Taxa de cobertura</td><td>${cobertura}%</td></tr>
      <tr><td>Checklists com 100% dos itens</td><td>${total100Porcento} (${totalChecklists > 0 ? Math.round((total100Porcento / totalChecklists) * 100) : 0}%)</td></tr>
      <tr><td>Conformidade geral (itens)</td><td>${conformidadeGeral}% (${totalCumpridos}/${totalItens} itens)</td></tr>
    </table>

    <h2>2. Análise de Itens</h2>
    ${itensOrdenados.length > 0 ? `
    <table>
      <thead>
        <tr>
          <th>Item</th>
          <th class="center">Total</th>
          <th class="center">Cumpridas</th>
          <th class="center">Falhas</th>
          <th class="center">Taxa de Falha</th>
        </tr>
      </thead>
      <tbody>
        ${linhasItens}
      </tbody>
    </table>
    ` : '<p style="color: #94a3b8; font-style: italic;">Nenhum checklist com itens detalhados registrado no período.</p>'}

    <h2>3. Checklists Registrados</h2>
    ${checklists.length > 0 ? `
    <table>
      <thead>
        <tr>
          <th>Paciente</th>
          <th>Leito</th>
          <th>Data</th>
          <th>Indicação</th>
          <th>Enfermeiro(a)</th>
          <th class="center">Itens</th>
        </tr>
      </thead>
      <tbody>
        ${linhasChecklists}
      </tbody>
    </table>
    ` : '<p style="color: #94a3b8; font-style: italic;">Nenhum checklist registrado no período.</p>'}

    <div class="footer">
      <p>Relatório gerado automaticamente pelo sistema de gestão de leitos UTI</p>
      <p>Documento institucional — UTI Municipal de Ariquemes</p>
    </div>

    <script>
      window.onload = function() { window.print(); };
    <\/script>
  </body>
  </html>`;

    const janela = window.open('', '_blank');
    janela.document.write(html);
    janela.document.close();
  };  

  const imprimirRelatorioIOT = (checklists, mesAno, metricas, acessosMes) => {
    // Análise dos itens de conformidade mais falhos
    const analiseItens = {};
    let totalItens = 0;
    let totalCumpridos = 0;

    checklists.forEach(c => {
      if (!c.itens || !Array.isArray(c.itens)) return;
      c.itens.forEach(item => {
        totalItens++;
        if (item.cumprida) totalCumpridos++;
        
        const nome = item.label || item.key || `Item`;
        if (!analiseItens[nome]) {
          analiseItens[nome] = { total: 0, cumpridas: 0, falhas: 0 };
        }
        analiseItens[nome].total++;
        if (item.cumprida) {
          analiseItens[nome].cumpridas++;
        } else {
          analiseItens[nome].falhas++;
        }
      });
    });

    const itensOrdenados = Object.entries(analiseItens)
      .map(([nome, dados]) => ({
        nome,
        ...dados,
        taxaFalha: dados.total > 0 ? Math.round((dados.falhas / dados.total) * 100) : 0,
      }))
      .sort((a, b) => b.taxaFalha - a.taxaFalha);

    const [ano, mes] = mesAno ? mesAno.split('-') : ['', ''];
    const meses = ['Janeiro','Fevereiro','Março','Abril','Maio','Junho','Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'];
    const nomeMes = meses[parseInt(mes) - 1] || mes;

    const totalChecklists = checklists.length;
    const total100Porcento = checklists.filter(c => c.todasCumpridas).length;
    const cobertura = acessosMes > 0 ? Math.round((totalChecklists / acessosMes) * 100) : 0;
    const conformidadeGeral = totalItens > 0 ? Math.round((totalCumpridos / totalItens) * 100) : 0;
    const totalReintubacoes48h = checklists.filter(c => c.reintubacao48h).length;
    const totalVNI = checklists.filter(c => c.vni).length;

    // Monta as linhas da tabela de itens de conformidade
    const linhasItens = itensOrdenados.map(b => `
      <tr${b.taxaFalha > 0 ? ' style="background-color: #fef2f2;"' : ''}>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; font-weight: 500;">${b.nome}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">${b.total}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">${b.cumpridas}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center;">${b.falhas}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center; font-weight: bold; color: ${b.taxaFalha > 0 ? '#b91c1c' : '#047857'};">${b.taxaFalha}%</td>
      </tr>
    `).join('');

    // Monta as linhas da tabela de checklists
    const linhasChecklists = checklists.map((c, i) => `
      <tr${i % 2 === 0 ? '' : ' style="background-color: #f8fafc;"'}>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.paciente}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.data?.split('-').reverse().join('/')} ${c.horario}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.localInsercao}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.tentativa || '-'}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0;">${c.medico}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center; font-weight: bold; color: ${c.todasCumpridas ? '#047857' : '#b91c1c'};">${c.cumpridas}/${c.total}</td>
        <td style="padding: 6px 8px; border-bottom: 1px solid #e2e8f0; text-align: center; font-weight: bold; color: ${c.vni ? '#6d28d9' : '#64748b'};">${c.vni ? 'Sim' : 'Não'}</td>
      </tr>
    `).join('');

    const dataEmissao = new Date().toLocaleDateString('pt-BR');

    const html = `<!DOCTYPE html>
  <html>
  <head>
    <meta charset="UTF-8">
    <title>Relatório de Checklists IOT - ${nomeMes}/${ano}</title>
    <style>
      @page { margin: 20mm 15mm; }
      * { margin: 0; padding: 0; box-sizing: border-box; }
      body { 
        font-family: Arial, Helvetica, sans-serif; 
        font-size: 12px; 
        color: #1e293b; 
        line-height: 1.5;
        padding: 20px;
      }
      .header {
        text-align: center;
        border-bottom: 2px solid #1e293b;
        padding-bottom: 15px;
        margin-bottom: 20px;
      }
      .header h1 { font-size: 18px; text-transform: uppercase; letter-spacing: 1px; }
      .header p { font-size: 12px; color: #64748b; margin-top: 4px; }
      h2 { 
        font-size: 14px; 
        border-bottom: 1px solid #cbd5e1; 
        padding-bottom: 4px; 
        margin-bottom: 10px; 
        margin-top: 20px; 
      }
      table { width: 100%; border-collapse: collapse; margin-bottom: 15px; }
      th { 
        background-color: #f1f5f9; 
        padding: 8px; 
        text-align: left; 
        font-size: 11px; 
        text-transform: uppercase; 
        letter-spacing: 0.5px;
        border-bottom: 2px solid #cbd5e1;
      }
      th.center { text-align: center; }
      .resumo-table td { padding: 5px 8px; border-bottom: 1px solid #e2e8f0; }
      .resumo-table td:first-child { font-weight: 600; width: 280px; }
      .footer { 
        border-top: 1px solid #cbd5e1; 
        padding-top: 10px; 
        margin-top: 30px; 
        text-align: center; 
        font-size: 10px; 
        color: #94a3b8; 
      }
      @media print {
        body { padding: 0; }
      }
    </style>
  </head>
  <body>
    <div class="header">
      <h1>Relatório de Checklists IOT</h1>
      <p>Prevenção de Pneumonia Associada à Ventilação Mecânica (PAV)</p>
      <p>Período: ${nomeMes} / ${ano} &nbsp;|&nbsp; Emitido em: ${dataEmissao}</p>
    </div>

    <h2>1. Resumo do Período</h2>
    <table class="resumo-table">
      <tr><td>Total de checklists registrados</td><td>${totalChecklists}</td></tr>
      <tr><td>Total de intubações realizadas</td><td>${acessosMes}</td></tr>
      <tr><td>Taxa de cobertura</td><td>${cobertura}%</td></tr>
      <tr><td>Checklists com 100% de conformidade</td><td>${total100Porcento} (${totalChecklists > 0 ? Math.round((total100Porcento / totalChecklists) * 100) : 0}%)</td></tr>
      <tr><td>Conformidade geral (itens)</td><td>${conformidadeGeral}% (${totalCumpridos}/${totalItens} itens)</td></tr>
      <tr><td>Reintubações &lt;48h</td><td>${totalReintubacoes48h}</td></tr>
      <tr><td>VNI realizado/considerado</td><td>${totalVNI}</td></tr>
    </table>

    <h2>2. Análise de Conformidade</h2>
    ${itensOrdenados.length > 0 ? `
    <table>
      <thead>
        <tr>
          <th>Item de Boa Prática</th>
          <th class="center">Total</th>
          <th class="center">Cumpridos</th>
          <th class="center">Falhas</th>
          <th class="center">Taxa de Falha</th>
        </tr>
      </thead>
      <tbody>
        ${linhasItens}
      </tbody>
    </table>
    ` : '<p style="color: #94a3b8; font-style: italic;">Nenhum checklist com itens detalhados registrado no período.</p>'}

    <h2>3. Checklists Registrados</h2>
    ${checklists.length > 0 ? `
    <table>
      <thead>
        <tr>
          <th>Paciente</th>
          <th>Data</th>
          <th>Local</th>
          <th>Tentativa</th>
          <th>Médico</th>
          <th class="center">Conformidade</th>
          <th class="center">VNI</th>
        </tr>
      </thead>
      <tbody>
        ${linhasChecklists}
      </tbody>
    </table>
    ` : '<p style="color: #94a3b8; font-style: italic;">Nenhum checklist registrado no período.</p>'}

    <div class="footer">
      <p>Relatório gerado automaticamente pelo sistema de gestão de leitos UTI</p>
      <p>Documento institucional — UTI Municipal de Ariquemes</p>
    </div>

    <script>
      window.onload = function() { window.print(); };
    <\/script>
  </body>
  </html>`;

    const janela = window.open('', '_blank');
    janela.document.write(html);
    janela.document.close();
  };

  const gerarRelatorioEscalas = () => {
    const dataInicio = filtroDataInicio || 'N/I';
    const dataFim = filtroDataFim || 'N/I';
    const totalPacientes = listaEscalas.length;
    const dataGeracao = new Date().toLocaleString('pt-BR');

    // Função auxiliar pra puxar admissionais
    const getAdmissao = (pac, campo) => {
      if (campo === 'saps3') return pac.saps3?.score ?? pac.saps3?.pontuacao;
      if (campo === 'braden') return pac.braden?.score ?? pac.braden?.pontuacao;
      if (campo === 'morse') return pac.morse?.score ?? pac.morse?.pontuacao;
      if (campo === 'mrc') return pac.admissaoFisioterapia?.mrcScore || pac.physio?.mrcScore;
      if (campo === 'ims') return pac.admissaoFisioterapia?.ims || pac.physio?.icuMobilityScale || pac.physio?.ims;
      return null;
    };

    // Escalas com suas configs
    const escalas = [
      { id: 'SAPS 3', campo: 'saps3' },
      { id: 'Braden', campo: 'braden' },
      { id: 'Morse', campo: 'morse' },
      { id: 'MRC', campo: 'mrc' },
      { id: 'IMS', campo: 'ims' },
    ];

    let texto = `RELATORIO DE COBERTURA DAS ESCALAS ASSISTENCIAIS\n`;
    texto += `${'='.repeat(55)}\n\n`;
    texto += `Periodo: ${dataInicio} a ${dataFim}\n`;
    texto += `Total de pacientes no radar: ${totalPacientes}\n`;
    texto += `Gerado em: ${dataGeracao}\n\n`;

    let totalGeralAdmissao = 0;
    let totalGeralPacientes = 0;

    escalas.forEach(esc => {
      let comAdmissao = 0;
      let semAdmissao = 0;
      let pacientesPendentes = [];

      listaEscalas.forEach(pac => {
        const valor = getAdmissao(pac, esc.campo);
        if (valor) {
          comAdmissao++;
        } else {
          semAdmissao++;
          pacientesPendentes.push(pac.nome);
        }
      });

      const cobertura = totalPacientes > 0 ? Math.round((comAdmissao / totalPacientes) * 100) : 0;
      totalGeralAdmissao += comAdmissao;
      totalGeralPacientes += totalPacientes;

      texto += `${esc.id}\n`;
      texto += `${'-'.repeat(30)}\n`;
      texto += `  Pacientes: ${totalPacientes}\n`;
      texto += `  Admissao preenchida: ${comAdmissao}\n`;
      texto += `  Pendente: ${semAdmissao}\n`;
      texto += `  Cobertura: ${cobertura}%\n`;

      if (pacientesPendentes.length > 0) {
        texto += `  Pacientes sem admissao: ${pacientesPendentes.join(', ')}\n`;
      }
      texto += '\n';
    });

    const coberturaMedia = totalGeralPacientes > 0
      ? Math.round((totalGeralAdmissao / (totalGeralPacientes * escalas.length)) * 100)
      : 0;

    texto += `${'='.repeat(55)}\n`;
    texto += `COBERTURA GLOBAL: ${coberturaMedia}%\n`;

    if (coberturaMedia < 70) {
      texto += `AVALIACAO: Cobertura critica. Necessario reforco urgente para preenchimento das escalas admissionais.\n`;
    } else if (coberturaMedia < 90) {
      texto += `AVALIACAO: Cobertura satisfatoria, mas com margem para melhoria. Reforcar preenchimento das escalas pendentes.\n`;
    } else {
      texto += `AVALIACAO: Cobertura excelente. Manter o padrao.\n`;
    }

    setModalRelatorioEscalas({ isOpen: true, texto });
  };

  const imprimirRelatorioEscalas = () => {
    const conteudo = modalRelatorioEscalas.texto;
    const win = window.open('', '_blank');
    win.document.write(`<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><title>Relatorio - Cobertura de Escalas</title>
<style>
  @page { margin: 20mm; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: 'Courier New', Courier, monospace; font-size: 11px; line-height: 1.5; color: #1e293b; padding: 30px; }
  pre { white-space: pre-wrap; word-wrap: break-word; font-family: 'Courier New', Courier, monospace; font-size: 11px; line-height: 1.5; }
  .footer { margin-top: 30px; text-align: center; font-size: 9px; color: #94a3b8; border-top: 1px solid #d1d5db; padding-top: 10px; }
</style></head>
<body>
<pre>${conteudo}</pre>
<div class="footer">Documento gerado automaticamente em ${new Date().toLocaleString('pt-BR')}</div>
</body></html>`);
    win.document.close();
    setTimeout(() => { win.print(); }, 300);
  };

  const abrirAuditoriaEscala = (nomeEscala, nomePaciente, dadosEscala, meta = {}) => {
    if (!dadosEscala) return;
    const novasRespostas = dadosEscala.respostas || dadosEscala.detalhes || dadosEscala;
    setModalEscala({
      titulo: nomeEscala,
      paciente: nomePaciente,
      score: dadosEscala.score ?? dadosEscala.pontuacao ?? dadosEscala.total ?? 'N/D',
      respostas: novasRespostas,
      meta
    });
    if (nomeEscala === 'SAPS 3') {
      setAuditSAPS3(inicializarAuditSAPS3(novasRespostas));
    }
  };

   const abrirHistoricoEscalas = (tipo, paciente) => {
    setModalHistorico({ isOpen: true, tipo, paciente });
  };

  // Calcula a epidemiologia real baseada no que veio do Firebase + NursingDashboard
    const ocorrenciasPorTipo = listaEventos.reduce((acc, evento) => {
      
      // 1. O sistema tenta ler o nome padrão do evento
      let nomeCategoria = evento.tipoEvento || evento.tipo;

      // 2. O PULO DO GATO (Integração com a Enfermagem): 
      // Se não tem nome, mas tem a marcação de 'incidência' do painel de curativos, nós o batizamos corretamente.
      if (!nomeCategoria) {
        if (evento.origem === 'incidencia' || evento.lesao) {
          nomeCategoria = "LPP (Adquirida na UTI)";
        } else {
          nomeCategoria = "Registro Incompleto"; 
        }
      }

      // 3. Soma na contagem
      acc[nomeCategoria] = (acc[nomeCategoria] || 0) + 1;
      return acc;
    }, {});
    
    const dadosCategorias = Object.keys(ocorrenciasPorTipo).map(tipo => ({
      categoria: tipo,
      ocorrencias: ocorrenciasPorTipo[tipo]
    })).sort((a, b) => b.ocorrencias - a.ocorrencias); // Ordena do maior para o menor

    const totalEventos = listaEventos.length;
    const eventosGraves = listaEventos.filter(e => e.grauDano === 'Grave' || e.grauDano === 'Óbito').length;
    const investigacoesPendentes = listaEventos.filter(e => e.statusAnalise === 'Pendente NSP' || e.statusAnalise === 'Em Análise').length;
    const maiorIncidencia = dadosCategorias.length > 0 ? dadosCategorias[0].categoria : 'Nenhum';

// =========================================================
  // 3. CÁLCULOS (useMemo) - A INTELIGÊNCIA (DADOS PROCESSADOS)
  // =========================================================
  
  // =========================================================
  // ALERTAS DO CABEÇALHO (FILTRO DIÁRIO)
  // =========================================================
  const alertasHeader = useMemo(() => {
    // 1. Pega a data de hoje no fuso local para comparação exata
    const hoje = new Date();
    const diaHoje = hoje.getDate();
    const mesHoje = hoje.getMonth();
    const anoHoje = hoje.getFullYear();

    // 2. Filtramos quem bate exatamente com o dia de hoje
    const eventosDeHoje = listaEventosAdversos.filter(evento => {
      // Busca a data de onde quer que ela tenha vindo (Notificação ou Enfermagem)
      const dataBruta = evento.dataHoraOcorrencia || evento.dataEvento || evento.dataRegistro;
      
      if (!dataBruta) return false;
      
      let dataObj;
      
      // Se for um Timestamp nativo do Firebase
      if (dataBruta.toDate) {
        dataObj = dataBruta.toDate();
      } else {
        // Se for uma String (ex: 2026-05-03)
        dataObj = new Date(dataBruta);
      }

      // Se por algum motivo for uma data inválida, ignoramos
      if (isNaN(dataObj.getTime())) return false;

      // 3. Compara cirurgicamente Dia, Mês e Ano (ignora as horas e os problemas de String)
      return (
        dataObj.getDate() === diaHoje &&
        dataObj.getMonth() === mesHoje &&
        dataObj.getFullYear() === anoHoje
      );
    }).length;

    return {
      eventosHoje: eventosDeHoje,
      pendenciasRH: metricasEquipe.pendentes || 0 
    };
  }, [listaEventosAdversos, metricasEquipe.pendentes]);

  // =========================================================================
  // 🛡️ MOTOR DE AUDITORIA E RASTREABILIDADE (GOVERNANÇA CLÍNICA)
  // =========================================================================
  const registarLogAuditoria = async (acao, detalhes, leitoAlvo = "Sistema", pacienteAlvo = "N/A") => {
    try {
      // 1. Identifica quem está a executar a ação (Ajuste para a sua variável de utilizador)
      const nomeUtilizador = userProfile?.nome || "Utilizador Desconhecido";
      const perfilUtilizador = userProfile?.perfil || userProfile?.role || "Sem Perfil";

      // 2. Aponta para a coleção isolada (leve e barata)
      const logsRef = collection(db, "logs_auditoria");

      // 3. Guarda o evento sem atrapalhar o fluxo da aplicação
      await addDoc(logsRef, {
        timestampServidor: serverTimestamp(), // Carimbo de tempo inviolável da Google
        dataLocalFormata: new Date().toLocaleString('pt-PT'), // Para leitura fácil no ecrã
        utilizador: nomeUtilizador,
        perfil: perfilUtilizador,
        leito: leitoAlvo,
        paciente: pacienteAlvo,
        acao: acao,
        detalhes: detalhes
      });
      
      console.log(`[AUDITORIA] Registado com sucesso: ${acao}`);

    } catch (error) {
      // Se a auditoria falhar (ex: falha rápida de rede), não quebra a app
      console.error("Erro ao gravar log de auditoria:", error);
    }
  };

  // ================================================================
  // 🔥 MOTOR OPERACIONAL E FLUXO (ÚLTIMOS 30 DIAS + FILTRO DE MORADOR)
  // ================================================================
  const metricasOperacionais = useMemo(() => {
    // 1. Descobrir a verdadeira capacidade instalada (Ignorando Bloqueados e Moradores)
    const leitosValidos = leitosConfig && leitosConfig.length > 0
      ? leitosConfig.filter(l => !l.bloqueado && !l.ignorarEstatistica).length
      : 10; // Fallback seguro para 10 leitos

    // Trava de segurança: se a UTI inteira for bloqueada, evita divisão por zero na matemática
    const leitosEstatisticos = leitosValidos > 0 ? leitosValidos : 1;

    if (!listaCenso.length && !listaHistorico.length) {
      return { ocupacao: "0.0", giro: "0.0", los: "0.0", saidasTotais: 0 };
    }

    const hoje = new Date();
    const trintaDiasAtras = new Date();
    trintaDiasAtras.setDate(hoje.getDate() - 30);

    const parseData = (dataStr) => {
      if (!dataStr) return null; // null em vez de 1970 — evita LOS gigante
      // Formato brasileiro: DD/MM/AAAA ou DD/MM/AAAA HH:mm
      if (dataStr.includes && dataStr.includes('/')) {
        const parts = dataStr.split(' ')[0].split('/');
        if (parts.length === 3) {
          return new Date(Number(parts[2]), Number(parts[1]) - 1, Number(parts[0]), 12, 0, 0);
        }
      }
      // Formato ISO: AAAA-MM-DD (com ou sem hora) — extrai SÓ a data,
      // para não sofrer o deslocamento de fuso do "new Date()" em datas sem hora
      const m = dataStr.match(/^(\d{4})-(\d{2})-(\d{2})/);
      if (m) {
        return new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), 12, 0, 0);
      }
      return new Date(dataStr);
    };

    // 2. TAXA DE OCUPAÇÃO (Baseado no Censo Diário)
    let totalPacientesDia30d = 0;

    listaCenso.forEach(dia => {
      const dataCenso = parseData(dia.data || dia.idRegistro || dia.id);
      if (dataCenso >= trintaDiasAtras && dataCenso <= hoje) {
        totalPacientesDia30d += (Number(dia.totalLeitosOcupados) || 0);
      }
    });

    // Capacidade da janela de 30 dias usando apenas os leitos QUE PRODUZEM
    const capacidadeInstalada30d = leitosEstatisticos * 30; 
    let ocupacaoCalc = totalPacientesDia30d > 0 ? ((totalPacientesDia30d / capacidadeInstalada30d) * 100).toFixed(1) : "0.0";
    if (parseFloat(ocupacaoCalc) > 100) ocupacaoCalc = "100.0"; // Trava para não ultrapassar 100%

    // 3. GIRO, LOS (Tempo Médio) E SAÍDAS
    let totalSaidas30d = 0;
    let somaDiasInternacao30d = 0;

    listaHistorico.forEach(pac => {
    const dataEntrada = parseData(pac.dataEntrada || pac.dataAdmissao);
    const dataSaida = parseData(pac.dataSaida || pac.dataDesfecho);

    // Ignora registros sem data válida — impede LOS absurdo (ex.: 20 mil dias)
    if (!dataEntrada || !dataSaida || isNaN(dataEntrada) || isNaN(dataSaida)) return;

    // Avalia apenas quem SAIU nos últimos 30 dias
    if (dataSaida >= trintaDiasAtras && dataSaida <= hoje) {
    totalSaidas30d++;

    // DIAS DE INTERNAÇÃO = diferença de DIAS DE CALENDÁRIO + 1
    // (conta o dia da entrada E o dia da saída — internou hoje, saiu hoje = 1)
    // Como ambas as datas estão normalizadas ao meio-dia local, a divisão é exata
    const dias = Math.round((dataSaida - dataEntrada) / (1000 * 60 * 60 * 24)) + 1;
    somaDiasInternacao30d += dias;
    }
    });

    // Giro = Total de Saídas / Leitos Válidos (Mostra a verdadeira rotatividade da equipe)
    const giroCalc = (totalSaidas30d / leitosEstatisticos).toFixed(1);

    // LOS = Soma de dias / Total de Saídas
    const losCalc = totalSaidas30d > 0 ? (somaDiasInternacao30d / totalSaidas30d).toFixed(1) : "0.0";

    return {
      ocupacao: ocupacaoCalc,
      giro: giroCalc,
      los: losCalc,
      saidasTotais: totalSaidas30d,
      pacientesDia: totalPacientesDia30d 
    };
  }, [listaCenso, listaHistorico, leitosConfig]);

  // =========================================================
  // 3. MOTOR DE TENDÊNCIAS (BLINDADO - COM SMR E MORTALIDADE)
  // =========================================================
  const dadosTendencia = useMemo(() => {
    if (!listaCenso || listaCenso.length === 0) return [];

    const readmissoesPorDia = {};
    const admissoesPorDia = {};
    const obitosPorDia = {};
    const saidasPorDia = {};
    const mortPrevistaPorDia = {}; // 💡 NOVO: Guarda o risco do SAPS 3
    
    const safeGetDateMs = (dateVal) => {
      if (!dateVal) return 0;
      const str = String(dateVal).trim();
      if (str.includes('T')) return new Date(str).getTime();
      if (str.includes('/')) {
        const p = str.split('/');
        return new Date(`${p[2]}-${p[1]}-${p[0]}T12:00:00Z`).getTime();
      }
      return new Date(`${str}T12:00:00Z`).getTime();
    };

    const getPadraoDate = (dateVal) => {
      if (!dateVal) return null;
      const str = String(dateVal).trim();
      if (str.includes('T')) return str.substring(0, 10);
      if (str.includes('/')) {
        const p = str.split('/');
        return `${p[2]}-${p[1]}-${p[0]}`;
      }
      return str.substring(0, 10);
    };

    // =========================================================
    // 🔍 1. A CAÇADA AOS ÓBITOS E AO RISCO (Cópia fiel do Card)
    // =========================================================
    if (typeof listaHistorico !== 'undefined') {
      listaHistorico.forEach(doc => {
        const dataSaidaStr = getPadraoDate(doc.dataSaidaISO || doc.dataSaida);
        
        if (dataSaidaStr) {
          saidasPorDia[dataSaidaStr] = (saidasPorDia[dataSaidaStr] || 0) + 1;
          
          // O mesmo leitor de óbitos do Card original
          const statusReal = doc.indicadores?.resultado || doc.desfecho || doc.status || "";
          const desfecho = String(statusReal).toLowerCase();
          const isObito = desfecho.includes('óbito') || desfecho.includes('obito');
          
          if (isObito) {
            obitosPorDia[dataSaidaStr] = (obitosPorDia[dataSaidaStr] || 0) + 1;
          }

          // O mesmo leitor de SAPS do Card original
          const saps3Prob = doc.saps3?.lockedProb || doc.backupProntuario?.saps3?.lockedProb || doc.indicadores?.saps3?.lockedProb;
          
          if (saps3Prob) {
            const probDecimal = parseFloat(saps3Prob) / 100;
            mortPrevistaPorDia[dataSaidaStr] = (mortPrevistaPorDia[dataSaidaStr] || 0) + probDecimal;
          }
        }
      });
    }

    if (typeof listaCenso !== 'undefined') {
      listaCenso.forEach(dia => {
        const dStr = getPadraoDate(dia.data);
        const df = String(dia.desfecho || "").toLowerCase();
        if (dStr && (df.includes('óbito') || df.includes('obito') || Number(dia.obitos) > 0)) {
          obitosPorDia[dStr] = (obitosPorDia[dStr] || 0) + (Number(dia.obitos) > 0 ? Number(dia.obitos) : 1);
        }
      });
    }

    // =========================================================
    // 🔍 2. A CAÇADA ÀS READMISSÕES (Marcando no dia do Retorno)
    // =========================================================
    const porPaciente = {};
    if (typeof listaHistorico !== 'undefined') {
      
      // 🛡️ Função blindada para converter qualquer data do Firebase
      const safeDate = (val) => {
        if (!val) return new Date(0);
        if (typeof val.toDate === 'function') return val.toDate();
        if (val.seconds) return new Date(val.seconds * 1000);
        if (typeof val === 'string' && val.includes('/')) {
          const p = val.split(' ')[0].split('/');
          if (p.length === 3) return new Date(`${p[2]}-${p[1]}-${p[0]}T12:00:00`);
        }
        return new Date(val);
      };

      listaHistorico.forEach(doc => {
        const id = doc.nome || doc.nomePaciente;
        // Agrupa pelo nome, ignorando leitos vazios
        if (id && id !== "Não Informado" && id !== "Paciente Internado") {
          if (!porPaciente[id]) porPaciente[id] = [];
          porPaciente[id].push(doc);
        }
      });

      Object.values(porPaciente).forEach(estadias => {
        if (estadias.length > 1) {
          
          // 1. Ordena cronologicamente caçando a entrada em todas as gavetas possíveis
          estadias.sort((a, b) => {
            const entradaA = a.dataInternacaoISO || a.dataEntrada || a.dataInternacao || a.admissaoMedica?.dataRegistroAdmissao;
            const entradaB = b.dataInternacaoISO || b.dataEntrada || b.dataInternacao || b.admissaoMedica?.dataRegistroAdmissao;
            return safeDate(entradaA).getTime() - safeDate(entradaB).getTime();
          });
          
          for (let i = 1; i < estadias.length; i++) {
            // 2. Pega a saída da internação ANTERIOR
            const saidaAnterior = estadias[i-1].dataSaidaISO || estadias[i-1].dataSaida || estadias[i-1].backupProntuario?.dataSaida;
            if (!saidaAnterior) continue; 
            
            // 3. Pega a entrada da internação ATUAL (A readmissão na UTI)
            const entradaAtual = estadias[i].dataInternacaoISO || estadias[i].dataEntrada || estadias[i].dataInternacao || estadias[i].admissaoMedica?.dataRegistroAdmissao;
            
            const dataAlta = safeDate(saidaAnterior);
            const dataReadmissao = safeDate(entradaAtual);
            
            // Proteção extra: se a data for inválida, pula
            if (dataAlta.getTime() === 0 || dataReadmissao.getTime() === 0) continue;

            // 4. Calcula a diferença em horas absolutas
            const diffHoras = Math.abs((dataReadmissao - dataAlta) / (1000 * 60 * 60));

            // 5. Se voltou em menos de 48h, pinta o ponto no gráfico no DIA DO RETORNO
            if (diffHoras <= 48) {
              const diaRetornoStr = typeof getPadraoDate === 'function' ? getPadraoDate(entradaAtual) : null;
              if (diaRetornoStr) {
                readmissoesPorDia[diaRetornoStr] = (readmissoesPorDia[diaRetornoStr] || 0) + 1;
              }
            }
          }
        }
      });
    }

    // =========================================================
    // 🔍 2.5. A CAÇADA ÀS REINTUBAÇÕES <48H (Checklists IOT)
    // =========================================================
    const iotPorDia = {};
    const reintubacoesPorDia = {};
    const coletarIOT = (historicoIOT) => {
      if (!Array.isArray(historicoIOT)) return;
      historicoIOT.forEach(chk => {
        const dia = getPadraoDate(chk.data);
        if (!dia) return;
        iotPorDia[dia] = (iotPorDia[dia] || 0) + 1;
        if (chk.reintubacao48h) {
          reintubacoesPorDia[dia] = (reintubacoesPorDia[dia] || 0) + 1;
        }
      });
    };
    if (typeof listaHistorico !== 'undefined') {
      listaHistorico.forEach(doc => {
        const backup = doc.backupProntuario || {};
        coletarIOT(backup?.physio?.historicoIOT);
        coletarIOT(doc.physio?.historicoIOT);
      });
    }
    if (typeof leitosConfig !== 'undefined') {
      leitosConfig.forEach(patient => {
        coletarIOT(patient?.physio?.historicoIOT);
      });
    }    

    // =========================================================
    // 📊 3. DESENHANDO A LINHA DO TEMPO (Restaurando Original)
    // =========================================================
    
    // 💡 INTERCEPTADOR MENSAL: Se for Giro ou LOS, muda o eixo X para meses!
    if (['giroLeito', 'los'].includes(indicadorTendencia)) {
      const dadosMensais = {};
      
      if (typeof listaHistorico !== 'undefined') {
        listaHistorico.forEach(doc => {
          const saidaMs = safeGetDateMs(doc.dataSaidaISO || doc.dataSaida);
          if (!saidaMs) return;
          
          const d = new Date(saidaMs);
          const mesAno = `${String(d.getMonth() + 1).padStart(2, '0')}/${d.getFullYear()}`;
          
          if (!dadosMensais[mesAno]) dadosMensais[mesAno] = { altas: 0, somaDias: 0 };
          dadosMensais[mesAno].altas += 1;
          
          const entMs = safeGetDateMs(doc.dataInternacaoISO || doc.dataInternacao || doc.dataEntrada);
          if (entMs) {
            const diasInternado = Math.max(1, (saidaMs - entMs) / (1000 * 60 * 60 * 24));
            dadosMensais[mesAno].somaDias += diasInternado;
          }
        });
      }
      
      // Converte para o formato do gráfico e ordena cronologicamente
      return Object.keys(dadosMensais).sort((a, b) => {
        const [ma, ya] = a.split('/');
        const [mb, yb] = b.split('/');
        return new Date(`${ya}-${ma}-01`).getTime() - new Date(`${yb}-${mb}-01`).getTime();
      }).map(mesAno => {
        const dados = dadosMensais[mesAno];
        let valor = 0;
        if (indicadorTendencia === 'los') {
          valor = dados.altas > 0 ? dados.somaDias / dados.altas : 0;
        } else if (indicadorTendencia === 'giroLeito') {
          valor = dados.altas / (capacidadeInput || 10);
        }
        return {
          name: mesAno, // O Eixo X agora mostrará ex: "05/2026"
          valor: Number(valor.toFixed(1))
        };
      });
    }

    // 1. Recolhe os dias corretos para desenhar o gráfico
    const diasComDados = new Set();
    
    if (typeof listaCenso !== 'undefined') {
      listaCenso.forEach(dia => {
        const dp = getPadraoDate(dia.data);
        if (dp) diasComDados.add(dp);
      });
    }

    // 2. Se for um indicador clínico, "puxa" também os dias que tiveram eventos mas esqueceram do Censo
    if (['mortalidade', 'readmissao', 'smr', 'reintubacao48h'].includes(indicadorTendencia)) {
      Object.keys(obitosPorDia).forEach(d => diasComDados.add(d));
      Object.keys(readmissoesPorDia).forEach(d => diasComDados.add(d));
      Object.keys(iotPorDia).forEach(d => diasComDados.add(d));
    }

    // 3. Filtra pelo calendário selecionado e ordena cronologicamente
    const diasParaRenderizar = Array.from(diasComDados)
      .filter(d => d >= dataInicio && d <= dataFim)
      .sort((a, b) => a.localeCompare(b));

    return diasParaRenderizar.map(dataPadrao => {
      const diaCenso = listaCenso.find(dia => getPadraoDate(dia.data) === dataPadrao) || {};

      let valorCalculado = 0;
      const pacientesOcupando = Number(diaCenso.totalLeitosOcupados) || 0;

      if (indicadorTendencia === 'mortalidade') {
        const obitosNesteDia = obitosPorDia[dataPadrao] || 0;
        const saidasNesteDia = saidasPorDia[dataPadrao] || 1; 
        valorCalculado = obitosNesteDia > 0 ? (obitosNesteDia / saidasNesteDia) * 100 : 0;
        
      } else if (indicadorTendencia === 'readmissao') {
        valorCalculado = readmissoesPorDia[dataPadrao] || 0;
        
      } else if (indicadorTendencia === 'smr') {
        const obitosNesteDia = obitosPorDia[dataPadrao] || 0;
        const mortPrevNesteDia = mortPrevistaPorDia[dataPadrao] || 0;
        valorCalculado = mortPrevNesteDia > 0 ? (obitosNesteDia / mortPrevNesteDia) : 0;

      } else if (indicadorTendencia === 'ocupacao') {
        valorCalculado = ((pacientesOcupando) / (capacidadeInput || 10)) * 100;
        
      } else if (indicadorTendencia === 'identificacao') {
        valorCalculado = pacientesOcupando > 0 ? ((Number(diaCenso.pacientesIdentificados) || 0) / pacientesOcupando) * 100 : 0;
        
      } else if (indicadorTendencia === 'utilizacaoVM') {
        valorCalculado = pacientesOcupando > 0 ? ((Number(diaCenso.pacientesEmVM) || 0) / pacientesOcupando) * 100 : 0;
        
      } else if (indicadorTendencia === 'utilizacaoAcessoCentral') {
        const cvc = Number(diaCenso.pacientesComCVC) || 0;
        const shiley = Number(diaCenso.pacientesComShiley) || 0;
        valorCalculado = pacientesOcupando > 0 ? (Math.min(cvc + shiley, pacientesOcupando) / pacientesOcupando) * 100 : 0;
        
      } else if (indicadorTendencia === 'utilizacaoSVD') {
        valorCalculado = pacientesOcupando > 0 ? ((Number(diaCenso.pacientesComSVD) || 0) / pacientesOcupando) * 100 : 0;

      } else if (indicadorTendencia === 'reintubacao48h') {
        const iotDia = iotPorDia[dataPadrao] || 0;
        const reintDia = reintubacoesPorDia[dataPadrao] || 0;
        valorCalculado = iotDia > 0 ? (reintDia / iotDia) * 100 : 0;
              
      } else {
        valorCalculado = Number(diaCenso[indicadorTendencia]) || 0;
      }

      return {
        name: new Date(dataPadrao + "T12:00:00Z").toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }),
        valor: indicadorTendencia === 'smr' ? Number(Number(valorCalculado).toFixed(2)) : Number(Number(valorCalculado).toFixed(1))
      };
    });
  }, [listaCenso, dataInicio, dataFim, indicadorTendencia, capacidadeInput, typeof listaHistorico !== 'undefined' ? listaHistorico : [], typeof patients !== 'undefined' ? patients : []]);

  // ================================================================
  // 🔥 MOTOR DO MAPA EPIDEMIOLÓGICO CORRIGIDO (RASTREAMENTO MÁXIMO)
  // ================================================================
  const dadosEpidemiologicos = useMemo(() => {
    const todasInternacoes = [...listaHistorico]; 

    const parseData = (dataStr) => {
      if (!dataStr) return new Date();
      if (typeof dataStr.toDate === 'function') return dataStr.toDate();
      if (dataStr.seconds) return new Date(dataStr.seconds * 1000);
      
      if (typeof dataStr === 'string') {
        if (dataStr.includes('/')) {
          const parts = dataStr.split(' ')[0].split('/');
          return new Date(parseInt(parts[2]), parseInt(parts[1]) - 1, parseInt(parts[0]), 12, 0, 0);
        }
        if (dataStr.length >= 10 && dataStr.includes('-')) {
          const parts = dataStr.split('T')[0].split('-');
          return new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]), 12, 0, 0);
        }
      }
      return new Date(dataStr);
    };

    // -------------------------------------------------------------
    // 1. DADOS PARA O GRÁFICO DE PIZZA E TABELA (MÊS SELECIONADO)
    // -------------------------------------------------------------
    const [anoFiltro, mesFiltro] = mesFiltroOrigem.split('-');
    
    let totaisPizza = {};
    let listaTabela = [];

    todasInternacoes.forEach(pac => {
      const dataEntrada = parseData(pac.dataEntrada || pac.dataInternacao);
      if (dataEntrada.getFullYear() === parseInt(anoFiltro) && (dataEntrada.getMonth() + 1) === parseInt(mesFiltro)) {

        // 🔍 DETECTIVE DE PROCEDÊNCIA: Vasculha todas as estruturas possíveis do objeto
        let rawProcedencia = 
          pac.procedencia || 
          pac.origem || 
          pac.admissionData?.origem || 
          pac.admissionData?.procedencia || 
          "";

        // Limpa espaços vazios (como o " " que usamos de gatilho) ou textos inválidos
        let procedencia = String(rawProcedencia).trim();
        if (!procedencia || procedencia.toLowerCase() === "undefined" || procedencia === "null") {
          procedencia = "Não Informada";
        }
        
        // 🎯 Agrupa todas as variações de Ariquemes em uma só
        const chavePizza = procedencia.toLowerCase().includes("ariquemes")
          ? "Ariquemes"
          : procedencia;
        if (!totaisPizza[chavePizza]) totaisPizza[chavePizza] = 0;
        totaisPizza[chavePizza]++;

        listaTabela.push({
          nome: pac.nomePaciente || pac.nome,
          data: dataEntrada.toLocaleDateString('pt-BR'),
          procedencia: procedencia,
          status: pac.status || (pac.dataSaida ? "Alta/Óbito" : "Internado")
        });
      }
    });

    const dadosPizza = Object.keys(totaisPizza).map(key => ({
      name: key,
      value: totaisPizza[key]
    })).sort((a, b) => b.value - a.value);

    // -------------------------------------------------------------
    // 2. DADOS PARA O GRÁFICO DE LINHA (TENDÊNCIA 12 MESES)
    // -------------------------------------------------------------
    const mesesArray = [];
    const agrupamento12m = {};
    const hoje = new Date();

    for (let i = 11; i >= 0; i--) {
      const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
      let mesStr = d.toLocaleString('pt-BR', { month: 'short' });
      mesStr = mesStr.charAt(0).toUpperCase() + mesStr.slice(1, 3);
      const anoStr = d.getFullYear().toString().slice(-2);
      
      const label = `${mesStr}/${anoStr}`;
      mesesArray.push({ label, ano: d.getFullYear(), mes: d.getMonth() + 1 });
      agrupamento12m[label] = { ariquemes: 0, regional: 0, total: 0 };
    }

    todasInternacoes.forEach(pac => {
      const dataEntrada = parseData(pac.dataEntrada || pac.dataInternacao);
      if (dataEntrada.getFullYear() < 2000) return;

      let mesStr = dataEntrada.toLocaleString('pt-BR', { month: 'short' });
      mesStr = mesStr.charAt(0).toUpperCase() + mesStr.slice(1, 3);
      const anoStr = dataEntrada.getFullYear().toString().slice(-2);
      const label = `${mesStr}/${anoStr}`;

      if (agrupamento12m[label]) {
        let rawProcedencia = pac.procedencia || pac.origem || pac.admissionData?.origem || pac.admissionData?.procedencia || "";
        let procedencia = String(rawProcedencia).trim().toLowerCase();
        
        agrupamento12m[label].total++;
        
        if (procedencia.includes("ariquemes")) {
          agrupamento12m[label].ariquemes++;
        } else if (procedencia && procedencia !== "não informada" && procedencia !== "null" && procedencia !== "undefined") {
          agrupamento12m[label].regional++;
        }
      }
    });

    const dadosLinha = mesesArray.map(item => {
      const dados = agrupamento12m[item.label];
      const pctAriquemes = dados.total > 0 ? ((dados.ariquemes / dados.total) * 100).toFixed(1) : 0;
      const pctRegional = dados.total > 0 ? ((dados.regional / dados.total) * 100).toFixed(1) : 0;
      
      return {
        name: item.label,
        "Ariquemes (%)": Number(pctAriquemes),
        "Outros Municípios (%)": Number(pctRegional),
        totalAdmissoes: dados.total
      };
    });

    return { dadosPizza, listaTabela, dadosLinha };
  }, [listaHistorico, mesFiltroOrigem]);

  // Cores dinâmicas para o gráfico de pizza
  const CORES_PIZZA = ['#00205B', '#11CAA0', '#D97706', '#64748B', '#3B82F6', '#8B5CF6', '#EC4899', '#F43F5E'];

  // ================================================================
  // 🔥 MOTOR DO GRÁFICO: SMR DOS ÚLTIMOS 12 MESES (ALINHADO AO FIREBASE)
  // ================================================================
  const dadosSMRAnual = useMemo(() => {
    if (!listaHistorico || listaHistorico.length === 0) return [];

    // Função auxiliar ultra-blindada (Suporta String e Timestamp do Firebase)
    const parseData = (dataStr) => {
      if (!dataStr) return new Date(0);
      if (typeof dataStr.toDate === 'function') return dataStr.toDate(); // Se for Timestamp Firebase
      if (dataStr.seconds) return new Date(dataStr.seconds * 1000);       // Se for objeto de segundos
      if (typeof dataStr === 'string' && dataStr.includes('/')) {
        const parts = dataStr.split(' ')[0].split('/');
        if (parts.length === 3) return new Date(`${parts[2]}-${parts[1]}-${parts[0]}T12:00:00`);
      }
      return new Date(dataStr);
    };

    // 1. Cria o esqueleto dos últimos 12 meses
    const mesesArray = [];
    const agrupamento = {};
    const hoje = new Date();

    for (let i = 11; i >= 0; i--) {
      const d = new Date(hoje.getFullYear(), hoje.getMonth() - i, 1);
      let mesStr = d.toLocaleString('pt-BR', { month: 'short' });
      mesStr = mesStr.charAt(0).toUpperCase() + mesStr.slice(1, 3);
      const anoStr = d.getFullYear().toString().slice(-2);
      
      const label = `${mesStr}/${anoStr}`;
      mesesArray.push(label);
      agrupamento[label] = { esperados: 0, observados: 0 };
    }

    // 2. Distribui os pacientes do Firebase nos meses corretos
    listaHistorico.forEach(pac => {
      // Puxa a data do root ou de dentro do mapa de indicadores
      const dataFinalStr = pac.dataSaida || pac.dataDesfecho || pac.dataEntrada || pac.indicadores?.dataSaida;
      const dataSaida = parseData(dataFinalStr);
      if (dataSaida.getFullYear() < 2000) return;

      let mesStr = dataSaida.toLocaleString('pt-BR', { month: 'short' });
      mesStr = mesStr.charAt(0).toUpperCase() + mesStr.slice(1, 3);
      const anoStr = dataSaida.getFullYear().toString().slice(-2);
      const label = `${mesStr}/${anoStr}`;

      if (agrupamento[label]) {
        // Captura o saps3 direto do root (conforme o print do seu banco)
        const saps3Prob = pac.saps3?.lockedProb || pac.backupProntuario?.saps3?.lockedProb || pac.indicadores?.saps3?.lockedProb;
        if (saps3Prob) {
          // Troca vírgula por ponto para evitar o NaN
          const probDecimal = parseFloat(String(saps3Prob).replace(',', '.'));
          
          if (!isNaN(probDecimal) && probDecimal > 0) {
            agrupamento[label].esperados += (probDecimal / 100);
          }

          // Alinhamento com pac.indicadores.resultado do seu Firebase
          const statusReal = pac.indicadores?.resultado || pac.desfecho || pac.status || "";
          const desfecho = String(statusReal).toLowerCase();
          if (desfecho.includes('óbito') || desfecho.includes('obito')) {
            agrupamento[label].observados += 1;
          }
        }
      }
    });

    // 3. Executa a divisão (SMR)
    return mesesArray.map(mes => {
      const dadosMes = agrupamento[mes];
      let smrCalculado = 0;
      if (dadosMes.esperados > 0) {
        smrCalculado = Number((dadosMes.observados / dadosMes.esperados).toFixed(2));
      }
      return { mes: mes, smr: smrCalculado };
    });

  }, [listaHistorico]);

    const metricasQualidade = useMemo(() => {
    if (!listaCenso.length && !listaHistorico.length) {
      return { taxaReadmissao: "0.0", taxaIdentificacao: "0.0", mortalidadeBruta: "0.0", mortalidadeEsperada: "0.0", smr: "0.00" };
    }

    const hoje = new Date();
    const trintaDiasAtras = new Date();
    trintaDiasAtras.setDate(hoje.getDate() - 30);

    const parseData = (dataStr) => {
      if (!dataStr) return new Date(0);
      if (typeof dataStr.toDate === 'function') return dataStr.toDate();
      if (dataStr.seconds) return new Date(dataStr.seconds * 1000);
      if (typeof dataStr === 'string' && dataStr.includes('/')) {
        const parts = dataStr.split(' ')[0].split('/');
        if (parts.length === 3) return new Date(`${parts[2]}-${parts[1]}-${parts[0]}T12:00:00`);
      }
      return new Date(dataStr);
    };

    // ================================================================
    // 1. MOTOR DE DESFECHOS E SMR (Blindado contra Pacientes Ativos)
    // ================================================================
    let totalDesfechos30d = 0;
    let obitosTotais30d = 0;
    let pacientesComSaps30d = 0;
    let obitosEsperadosSaps30d = 0;
    let obitosObservadosSaps30d = 0;

    listaHistorico.forEach(pac => {
      // 🚨 TRAVA DA AMIB: Se o paciente ainda está na cama, ele NÃO entra nas métricas de desfecho!
      if (pac.status === 'Internado' || (!pac.dataSaidaISO && !pac.dataSaida && !pac.indicadores?.dataSaida)) {
        return; 
      }

      const dataFinalStr = pac.dataSaidaISO || pac.dataSaida || pac.indicadores?.dataSaida;
      const dataPac = parseData(dataFinalStr);
      
      if (dataPac >= trintaDiasAtras && dataPac <= hoje) {
        totalDesfechos30d++; // Agora, só conta as saídas reais (Altas/Óbitos)
        
        const statusReal = pac.indicadores?.resultado || pac.desfecho || pac.status || "";
        const desfecho = String(statusReal).toLowerCase();
        const isObito = desfecho.includes('óbito') || desfecho.includes('obito');
        
        if (isObito) obitosTotais30d++;

        // Extrai o SAPS do Histórico (agora garantido pelo seu botão de alta novo)
        const sapsRaw = pac.indicadores?.mortalidadePrevista || pac.backupProntuario?.saps3?.lockedProb || pac.saps3?.lockedProb;
        
        if (sapsRaw) {
          const probDecimal = parseFloat(String(sapsRaw).replace(',', '.'));
          if (!isNaN(probDecimal) && probDecimal > 0) {
            pacientesComSaps30d++;
            obitosEsperadosSaps30d += (probDecimal / 100);
            if (isObito) obitosObservadosSaps30d++;
          }
        }
      }
    });

    // ================================================================
    // 2. MOTOR DE READMISSÃO E 3. MOTOR DE IDENTIFICAÇÃO (Original)
    // ================================================================
    let contagemReadmissao30d = 0;
    
    const porPaciente = listaHistorico.reduce((acc, doc) => {
      const id = doc.nome;
      if (id && id !== "Não Informado" && id !== "Paciente Internado") {
        if (!acc[id]) acc[id] = [];
        acc[id].push(doc);
      }
      return acc;
    }, {});

    Object.values(porPaciente).forEach(estadias => {
      if (estadias.length > 1) {
        estadias.sort((a, b) => {
           const timeA = parseData(a.dataInternacaoISO || a.dataEntrada).getTime();
           const timeB = parseData(b.dataInternacaoISO || b.dataEntrada).getTime();
           return timeA - timeB;
        });
        
        for (let i = 1; i < estadias.length; i++) {
          const saidaBrutaAnterior = estadias[i-1].dataSaida;
          if (!saidaBrutaAnterior) continue; 
          
          const altaAnterior = parseData(saidaBrutaAnterior);
          const entradaNova = parseData(estadias[i].dataInternacaoISO || estadias[i].dataEntrada);
          const diffHoras = Math.abs((entradaNova - altaAnterior) / (1000 * 60 * 60));

          if (entradaNova >= trintaDiasAtras && entradaNova <= hoje) {
            if (diffHoras <= 48) {
              contagemReadmissao30d++;
            }
          }
        }
      }
    });

    let totalOcupados30d = 0;
    let totalIdentificados30d = 0;
    
    listaCenso.forEach(dia => {
      const dataCenso = parseData(dia.data || dia.idRegistro || dia.id);
      if (dataCenso >= trintaDiasAtras && dataCenso <= hoje) {
        totalOcupados30d += (Number(dia.totalLeitosOcupados) || 0);
        totalIdentificados30d += (Number(dia.pacientesIdentificados) || 0);
      }
    });

    // ================================================================
    // 4. MATEMÁTICA FINAL
    // ================================================================
    const mortalidadeBrutaCalc = totalDesfechos30d > 0 ? ((obitosTotais30d / totalDesfechos30d) * 100).toFixed(1) : "0.0";
    const mortalidadeEsperadaCalc = pacientesComSaps30d > 0 ? ((obitosEsperadosSaps30d / pacientesComSaps30d) * 100).toFixed(1) : "0.0";
    const temObitoComSaps = obitosObservadosSaps30d > 0;
    const smrCalculado = temObitoComSaps && obitosEsperadosSaps30d > 0 
      ? (obitosObservadosSaps30d / obitosEsperadosSaps30d).toFixed(2) 
      : "indisponivel";
    
    const taxaReadmReal = totalDesfechos30d > 0 ? ((contagemReadmissao30d / totalDesfechos30d) * 100).toFixed(1) : "0.0";
    const taxaID30d = totalOcupados30d > 0 ? ((totalIdentificados30d / totalOcupados30d) * 100).toFixed(1) : "0.0";

    return {
      mortalidadeBruta: mortalidadeBrutaCalc,
      mortalidadeEsperada: mortalidadeEsperadaCalc,
      smr: smrCalculado, // ← Agora retorna "indisponivel" em vez de "0.00"
      taxaReadmissao: taxaReadmReal,
      taxaIdentificacao: taxaID30d
    };
  }, [listaCenso, listaHistorico]);

  // 2. MOTOR DE BUSCA E CÁLCULO (Versão Consolidada e Unificada)
  useEffect(() => {
    const carregarIndicadores = async () => {
      try {
        setLoadingGraficos(true);
        const mesAtual = new Date().toISOString().substring(0, 7);
        
        // 🛡️ FUNÇÃO AUXILIAR DE DATA
        const parseDataFuso = (dataStr) => {
          if (!dataStr) return new Date();
          if (typeof dataStr.toDate === 'function') return dataStr.toDate();
          if (dataStr.seconds) return new Date(dataStr.seconds * 1000);
          if (typeof dataStr === 'string') {
            if (dataStr.includes('/')) {
              const parts = dataStr.split(' ')[0].split('/');
              return new Date(parseInt(parts[2]), parseInt(parts[1]) - 1, parseInt(parts[0]), 12, 0, 0);
            }
            if (dataStr.length >= 10 && dataStr.includes('-')) {
              const parts = dataStr.split('T')[0].split('-');
              return new Date(parseInt(parts[0]), parseInt(parts[1]) - 1, parseInt(parts[2]), 12, 0, 0);
            }
          }
          return new Date(dataStr);
        };

        let arrayHistoricoCompleto = [];
        const consolidadoMensal = {};
        let altasMes = 0, obitosMes = 0, somaProbMes = 0, sapsCalculadosMes = 0;
        let somaDiasInternacaoMes = 0, somaLeitosCensoMes = 0, somaIdentificadosCensoMes = 0;
        let diasVMMes = 0, diasCVCMes = 0, diasSVDMes = 0, diasShileyMes = 0;
        let countAlta = 0, countObito = 0, countTransf = 0;
        const historicoPacientes = {}; 
        let readmissoes = 0;

        // --- BUSCAS NO FIREBASE ---
        const leitosSnap = await getDocs(collection(db, "leitos_uti"));
        const historicoSnap = await getDocs(collection(db, "internacoes_historico"));
        const censoSnap = await getDocs(collection(db, "censo_diario"));

        setListaCenso(censoSnap.docs.map(doc => ({ id: doc.id, ...doc.data() })));

        // 1. Processar Leitos Ativos
        leitosSnap.forEach(l => {
          const dadosLeito = l.data();
          const temPacienteReal = dadosLeito.nomePaciente || dadosLeito.nome;
          
          if (temPacienteReal) {
            arrayHistoricoCompleto.push({
              id: l.id,
              nome: temPacienteReal,
              dataEntrada: dadosLeito.dataEntrada || dadosLeito.dataInternacao || dadosLeito.admitidoEm,
              dataInternacaoISO: dadosLeito.dataInternacaoISO || null, // 👈 AGORA ELE PUXA O CARIMBO NOVO!
              dataSaida: null,
              procedencia: String(dadosLeito.procedencia || dadosLeito.origem || "Não Informada").trim(),
              status: "Internado"
            });
          }
        });

        // 2. Processar Histórico
        historicoSnap.forEach((doc) => {
          const h = doc.data();
          let origem = h.procedencia || h.origem || h.backupProntuario?.procedencia || h.backupProntuario?.origem || "Não Informada";

          arrayHistoricoCompleto.push({
            ...h, // 👈 A MÁGICA: Isso puxa TUDO do Firebase (incluindo o backupProntuario e saps3)
            id: doc.id,
            nome: h.nomePaciente || h.nome || h.backupProntuario?.nome || "Não Informado",
            dataEntrada: h.dataEntrada || h.dataInternacao,
            dataInternacaoISO: h.dataInternacaoISO || h.backupProntuario?.dataInternacaoISO || null,
            dataSaida: h.dataSaida,
            procedencia: String(origem).trim(),
            status: h.desfecho || "Alta/Óbito"
          });
          
          if (h.dataSaida) {
            const mesAno = h.dataSaida.substring(0, 7);
            if (!consolidadoMensal[mesAno]) consolidadoMensal[mesAno] = { mes: mesAno, somaLeitos: 0, somaVM: 0, somaID: 0, totalAltas: 0, totalObitos: 0, somaSapsProb: 0, sapsCount: 0 };
            
            consolidadoMensal[mesAno].totalAltas++;
            const foiObito = h.indicadores?.foiObito === 1 || h.indicators?.foiObito === 1;
            if (foiObito) consolidadoMensal[mesAno].totalObitos++;
            const prob = parseFloat(h.indicadores?.mortalidadePrevista || h.indicators?.mortalidadePrevista);
            if (!isNaN(prob) && prob > 0) { consolidadoMensal[mesAno].somaSapsProb += prob; consolidadoMensal[mesAno].sapsCount++; }

            if (mesAno === mesAtual) {
              altasMes++;
              if (foiObito) obitosMes++;
              if (h.dataEntrada && h.dataSaida) {
                let dias = Math.ceil(Math.abs(parseDataFuso(h.dataSaida) - parseDataFuso(h.dataEntrada)) / (1000 * 60 * 60 * 24));
                somaDiasInternacaoMes += (dias === 0 ? 1 : dias);
              }
              if (!isNaN(prob) && prob > 0) { somaProbMes += prob; sapsCalculadosMes++; }
              const desfecho = (h.destino || h.desfecho || '').toLowerCase();
              if (foiObito || desfecho.includes('óbito') || desfecho.includes('obito')) countObito++;
              else if (desfecho.includes('transfer') || desfecho.includes('hosp')) countTransf++;
              else countAlta++;
            }
          }

          if (h.cpf && h.cpf !== "000.000.000-00") {
            if (!historicoPacientes[h.cpf]) historicoPacientes[h.cpf] = [];
            historicoPacientes[h.cpf].push({ entrada: parseDataFuso(h.dataEntrada).getTime(), saida: parseDataFuso(h.dataSaida).getTime() });
          }
        });

        if (typeof setListaHistorico === 'function') setListaHistorico(arrayHistoricoCompleto);

        // 3. Processar Censo e Finalizar
        censoSnap.forEach(doc => {
            const c = doc.data();
            if (c.data) {
                const mesAno = c.data.substring(0, 7);
                if (consolidadoMensal[mesAno]) {
                    consolidadoMensal[mesAno].somaLeitos += (c.totalLeitosOcupados || 0);
                    consolidadoMensal[mesAno].somaVM += (c.pacientesEmVM || 0);
                    consolidadoMensal[mesAno].somaID += (c.pacientesIdentificados || 0);
                }
                if (mesAno === mesAtual) {
                    somaLeitosCensoMes += (c.totalLeitosOcupados || 0);
                    somaIdentificadosCensoMes += (c.pacientesIdentificados || 0);
                    diasVMMes += (c.pacientesEmVM || 0);
                    diasCVCMes += (c.pacientesComCVC || 0);
                    diasSVDMes += (c.pacientesComSVD || 0);
                    diasShileyMes += (c.pacientesComShiley || 0);
                }
            }
        });

        // Atualizações finais de estado... (O restante do seu código original pode ser mantido aqui)
        setDadosDispositivos([{ name: 'VMI', dias: diasVMMes, fill: '#3b82f6' }, { name: 'CVC', dias: diasCVCMes, fill: '#8b5cf6' }, { name: 'SVD', dias: diasSVDMes, fill: '#0ea5e9' }, { name: 'Shiley', dias: diasShileyMes, fill: '#f97316' }]);
        setDadosDesfechos([{ name: 'Alta Hospitalar', value: countAlta, color: '#10b981' }, { name: 'Óbito', value: countObito, color: '#ef4444' }, { name: 'Transferência', value: countTransf, color: '#f59e0b' }].filter(d => d.value > 0));
        setLoadingGraficos(false);
      } catch (error) {
        console.error("Erro:", error);
        setLoadingGraficos(false);
      }
    };
    carregarIndicadores();
  }, []);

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
    });

    return () => unsubscribe();
  }, [db]);

  useEffect(() => {
  if (!db) return;
  const q = collection(db, "censo_diario");
  const unsubscribe = onSnapshot(q, (snapshot) => {
    const dados = snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
    setListaCenso(dados);
  });
  return () => unsubscribe();
}, [db]);

  // Efeito para buscar Alertas do Header (Pendências RH + Eventos Adversos Reais)
  useEffect(() => {
    const buscarAlertasSincronizados = async () => {
      try {
        // --- PARTE 1: PENDÊNCIAS DE RH (PROFISSIONAIS) ---
        const profSnap = await getDocs(collection(db, "profissionais"));
        let countRH = 0;
        profSnap.forEach(doc => {
          const p = doc.data();
          const semVinculo = !p.vinculos || p.vinculos.length === 0;
          const naoAdmin = p.categoria !== "Administrador";
          if ((naoAdmin && semVinculo) || p.status === 'pendente' || p.aprovado === false) {
            countRH++;
          }
        });

        // --- PARTE 2: EVENTOS ADVERSOS (BASEADO NA SUA CONST) ---
        // Pegamos apenas o YYYY-MM-DD de hoje
        const _hoje = new Date();
        const hojeISO = `${_hoje.getFullYear()}-${String(_hoje.getMonth() + 1).padStart(2, '0')}-${String(_hoje.getDate()).padStart(2, '0')}`;
        
        const eventosSnap = await getDocs(collection(db, "eventos_adversos"));
        let countEventosHoje = 0;

        eventosSnap.forEach(doc => {
          const ev = doc.data();
          // Verificamos se a string dataEvento começa com a data de hoje
          if (ev.dataEvento && ev.dataEvento.startsWith(hojeISO)) {
            countEventosHoje++;
          }
        });

      } catch (error) {
        console.error("Erro na sincronização do Header:", error);
      }
    };

    buscarAlertasSincronizados();
    // Dica: Poderia colocar um setInterval aqui se quisesse que o número 
    // mudasse sem precisar dar refresh na página.
  }, []);

  // Carrega os leitos quando o gestor entra na tela de Configuração
  useEffect(() => {
    if (subViewEquipe === 'config' || abaRiscoAtiva === 'checklistCVC') {
      const carregarLeitosConfig = async () => {
        const snap = await getDocs(collection(db, 'leitos_uti'));
        const leitos = [];
        snap.forEach(d => leitos.push({ id: d.id, ...d.data() }));
        
        leitos.sort((a, b) => {
          const numA = parseInt(a.nome?.replace(/\D/g, '')) || 0;
          const numB = parseInt(b.nome?.replace(/\D/g, '')) || 0;
          return numA - numB;
        });
        
        setLeitosConfig(leitos);
        setCapacidadeInput(leitos.length > 0 ? leitos.length : 10);
      };
      carregarLeitosConfig();
    }
  }, [subViewEquipe, abaRiscoAtiva]);

  // Efeito 3: Busca de Métricas da Equipe (Coleção Profissionais)
  useEffect(() => {
    // Só dispara a busca se o gestor estiver na aba 'equipe'
    if (activeView !== 'equipe') return;

    const buscarDadosEquipe = async () => {
      try {
        const profissionaisRef = collection(db, "profissionais");
        const snap = await getDocs(profissionaisRef);

        let total = 0;
        let ativos = 0;
        let pendentes = 0;

        snap.forEach(doc => {
          const p = doc.data();
          total++;
          
          // Verifica se o profissional tem alguma unidade atribuída
          const hasVinculo = p.vinculos && p.vinculos.length > 0;
          // Administradores Globais não precisam de vínculo para estarem ativos
          const isSuperAdmin = p.categoria === "Administrador";
          
          // Lógica de contagem corrigida:
          if (!isSuperAdmin && !hasVinculo) {
            // Se não é admin e não tem UTI atribuída -> Fica retido no RH (Pendente)
            pendentes++;
          } else if (p.status === 'pendente' || p.aprovado === false) {
            // Se a conta em si ainda não foi aprovada
            pendentes++;
          } else if (p.ativo !== false) {
            // Se passou por tudo e NÃO está desativado/excluído -> Está Ativo!
            ativos++;
          }
        });

        setMetricasEquipe({
          total,
          ativos,
          pendentes,
          carregando: false
        });
      } catch (error) {
        console.error("Erro ao buscar profissionais:", error);
        setMetricasEquipe(prev => ({ ...prev, carregando: false }));
      }
    };

    buscarDadosEquipe();
  }, [activeView]);

  // Função para Gerar os Leitos no Firebase
  const salvarConfiguracaoLeitos = async () => {
    setIsSavingConfig(true);
    try {
      const novosLeitos = [...leitosConfig];
      // Vai de 1 até o número que o senhor digitou
      for (let i = 1; i <= capacidadeInput; i++) {
        const bedId = `bed_${i}`;
        const exists = novosLeitos.find(l => l.id === bedId);
        
        // Se o leito não existir, ele cria no banco
        if (!exists) {
          const novoLeito = { 
            nome: "", // <--- CORRIGIDO: NOME DO PACIENTE VAZIO!
            numeroLeito: i, // Campo auxiliar de segurança para sabermos o número
            status: 'Livre', 
            statusInternacao: 'Livre', // Evita conflitos com as métricas de ocupação
            ignorarEstatistica: false, 
            bloqueado: false,
            isIsolamento: false 
          };
          await setDoc(doc(db, 'leitos_uti', bedId), novoLeito, { merge: true });
          novosLeitos.push({ id: bedId, ...novoLeito });
        }
      }
      
      // CORRIGIDO: Reordena e atualiza a tela usando o ID (bed_1, bed_2) e não mais o nome
      novosLeitos.sort((a, b) => {
        const numeroA = parseInt(a.id?.replace('bed_', '')) || 0;
        const numeroB = parseInt(b.id?.replace('bed_', '')) || 0;
        return numeroA - numeroB;
      });

      setLeitosConfig(novosLeitos);
      alert("✅ UTI reconfigurada com sucesso! Leitos sincronizados.");
    } catch (error) {
      console.error("Erro ao criar leitos:", error);
      alert("Erro ao sincronizar com o servidor.");
    }
    setIsSavingConfig(false);
  };

  useEffect(() => {
  if (!mesFiltroCVC || !leitosConfig || leitosConfig.length === 0) {
    setChecklistsCVCDoMes([]);
    return;
  }

  const buscarChecklists = async () => {
      const [ano, mes] = mesFiltroCVC.split('-').map(Number);
      const resultados = [];

      // 1. Busca dos leitos ativos
      leitosConfig.forEach(patient => {
        const bedId = patient.id || patient.nome || 'bed_unknown';
        const historico = patient?.enfermagem?.historicoCVC || [];
        if (!Array.isArray(historico)) return;

        historico.forEach((checklist, idx) => {
          const dataChecklist = checklist.data || '';
          if (!dataChecklist) return;
          
          const partes = dataChecklist.split('-');
          if (partes.length !== 3) return;
          const cAno = parseInt(partes[0]);
          const cMes = parseInt(partes[1]);
          
          if (cAno === ano && cMes === mes) {
            resultados.push({
              id: `${bedId}-${dataChecklist}-${checklist.horario || '00:00'}-${idx}`,
              leito: bedId,
              paciente: patient.nome || patient.admissionData?.nome || 'Não identificado',
              data: dataChecklist,
              horario: checklist.horario || '',
              medico: checklist.medicoResponsavel || 'Não informado',
              tipoCateter: checklist.tipoCateter || 'N/I',
              localInsercao: checklist.localInserção || '',
              indicacao: checklist.indicacao || '',
              passagem: checklist.passagem || '',
              puncaoUnica: checklist.puncaoUnica,
              todasCumpridas: checklist.barreiras?.todasCumpridas || false,
              cumpridas: checklist.barreiras?.cumpridas || 0,
              total: checklist.barreiras?.total || 0,
              itens: checklist.barreiras?.itens || checklist.itens || [],
              dificuldades: checklist.dificuldades || '',
              eventoAdverso: checklist.eventoAdverso || '',
              teveEvento: checklist.teveEventoAdverso || false,
              resumo: checklist.itens?.resumo || checklist.barreiras?.resumo || '',
            });
          }
        });
      });

      // 2. Busca do internacoes_historico
      try {
        const historicoSnap = await getDocs(collection(db, 'internacoes_historico'));
        historicoSnap.forEach(d => {
          const data = d.data();
          const patient = { id: d.id, ...data };
          const backup = data.backupProntuario || {};
          const historico = backup?.enfermagem?.historicoCVC || patient?.enfermagem?.historicoCVC || [];
          if (!Array.isArray(historico)) return;

          historico.forEach((checklist, idx) => {
            const dataChecklist = checklist.data || '';
            if (!dataChecklist) return;
            
            const partes = dataChecklist.split('-');
            if (partes.length !== 3) return;
            const cAno = parseInt(partes[0]);
            const cMes = parseInt(partes[1]);
            
            if (cAno === ano && cMes === mes) {
              resultados.push({
                id: `hist-${d.id}-${dataChecklist}-${checklist.horario || '00:00'}-${idx}`,
                leito: d.id,
                paciente: backup?.nome || backup?.admissionData?.nome || patient.nome || patient.admissionData?.nome || 'Não identificado',
                data: dataChecklist,
                horario: checklist.horario || '',
                medico: checklist.medicoResponsavel || 'Não informado',
                tipoCateter: checklist.tipoCateter || 'N/I',
                localInsercao: checklist.localInserção || '',
                indicacao: checklist.indicacao || '',
                passagem: checklist.passagem || '',
                puncaoUnica: checklist.puncaoUnica,
                todasCumpridas: checklist.barreiras?.todasCumpridas || false,
                cumpridas: checklist.barreiras?.cumpridas || 0,
                total: checklist.barreiras?.total || 0,
                itens: checklist.barreiras?.itens || checklist.itens || [],
                dificuldades: checklist.dificuldades || '',
                eventoAdverso: checklist.eventoAdverso || '',
                teveEvento: checklist.teveEventoAdverso || false,
                resumo: checklist.itens?.resumo || checklist.barreiras?.resumo || '',
              });
            }
          });
        });
      } catch (err) {
        console.error("Erro ao buscar internacoes_historico:", err);
      }

      // Ordena por data e horário (mais recente primeiro)
      resultados.sort((a, b) => {
        if (a.data !== b.data) return b.data.localeCompare(a.data);
        return (b.horario || '').localeCompare(a.horario || '');
      });

      setChecklistsCVCDoMes(resultados);
    };

    buscarChecklists();
  }, [mesFiltroCVC, leitosConfig]);

  useEffect(() => {
    const buscarPacientesCVC = () => {
      const todosPacientes = [...leitosConfig, ...listaHistorico];
      const pacientes = [];

    todosPacientes.forEach(pac => {
      const backup = pac.backupProntuario || {};
      const historicoManutencao = pac.enfermagem?.historicoManutencaoCVC || 
                                  backup?.enfermagem?.historicoManutencaoCVC || [];
      if (!Array.isArray(historicoManutencao) || historicoManutencao.length === 0) return;

        // Pega a data do primeiro checklist (admissão do dispositivo)
        const datas = historicoManutencao
          .filter(m => m.data)
          .map(m => m.data)
          .sort();
        
        if (datas.length === 0) return;

        const dataAdmissao = datas[0];

          // dataSaida pode vir como string "2026-07-24" ou timestamp "2026-07-24T14:10:38.199Z"
          let dataSaida = null;
          if (pac.dataSaida) {
            dataSaida = pac.dataSaida.split('T')[0]; // Pega só a parte da data
          }

        pacientes.push({
          id: pac.id || pac.nome || 'unknown',
          nome: backup?.nome || backup?.admissionData?.nome || pac.nome || pac.admissionData?.nome || 'Não identificado',
          leito: pac.id || pac.nome || 'N/I',
          dataAdmissao,
          dataSaida,
          totalChecklists: historicoManutencao.length,
          ultimoChecklist: datas[datas.length - 1],
        });
      });

      // Ordena por data de admissão (mais recente primeiro)
      pacientes.sort((a, b) => b.dataAdmissao.localeCompare(a.dataAdmissao));
      setManutencaoCVCPacientes(pacientes);
    };

    buscarPacientesCVC();
  }, [leitosConfig, listaHistorico]);

  useEffect(() => {
  if (!mesFiltroIOT || !leitosConfig || leitosConfig.length === 0) {
    setChecklistsIOTDoMes([]);
    return;
  }

  const buscarChecklistsIOT = async () => {
      const [ano, mes] = mesFiltroIOT.split('-').map(Number);
      const resultados = [];

      // 1. Busca dos leitos ativos (physio.historicoIOT)
      leitosConfig.forEach(patient => {
        const bedId = patient.id || patient.nome || 'bed_unknown';
        const historico = patient?.physio?.historicoIOT || [];
        if (!Array.isArray(historico)) return;

        historico.forEach((checklist, idx) => {
          const dataChecklist = checklist.data || '';
          if (!dataChecklist) return;
          
          const partes = dataChecklist.split('-');
          if (partes.length !== 3) return;
          const cAno = parseInt(partes[0]);
          const cMes = parseInt(partes[1]);
          
          if (cAno === ano && cMes === mes) {
            resultados.push({
              id: `${bedId}-${dataChecklist}-${checklist.horario || '00:00'}-${idx}`,
              leito: bedId,
              paciente: patient.nome || patient.admissionData?.nome || 'Não identificado',
              data: dataChecklist,
              horario: checklist.horario || '',
              medico: checklist.medicoResponsavel || 'Não informado',
              tipoCateter: checklist.tipoCateter || 'IOT',
              localInsercao: checklist.localInserção || '',
              indicacao: checklist.indicacao || '',
              passagem: checklist.condicao || '',
              puncaoUnica: checklist.puncaoUnica,
              todasCumpridas: checklist.barreiras?.todasCumpridas || false,
              cumpridas: checklist.barreiras?.cumpridas || 0,
              total: checklist.barreiras?.total || 0,
              itens: checklist.barreiras?.itens || checklist.itens || [],
              dificuldades: checklist.dificuldades || '',
              eventoAdverso: checklist.eventoAdverso || '',
              teveEvento: checklist.teveEventoAdverso || false,
              resumo: checklist.itens?.resumo || checklist.barreiras?.resumo || '',
              // Campos específicos do IOT
              tentativa: checklist.tentativa || '',
              condicao: checklist.condicao || '',
              numeroTubo: checklist.numeroTubo || '',
              rima: checklist.rima || '',
              auditor: checklist.auditor || '',
              informacoesAdicionais: checklist.informacoesAdicionais || '',
              reintubacao48h: checklist.reintubacao48h || false,
              vni: checklist.vni || false,
            });
          }
        });
      });

      // 2. Busca do internacoes_historico
      try {
        const historicoSnap = await getDocs(collection(db, 'internacoes_historico'));
        historicoSnap.forEach(d => {
          const data = d.data();
          const patient = { id: d.id, ...data };
          const backup = data.backupProntuario || {};
          const historico = backup?.physio?.historicoIOT || patient?.physio?.historicoIOT || [];
          if (!Array.isArray(historico)) return;

          historico.forEach((checklist, idx) => {
            const dataChecklist = checklist.data || '';
            if (!dataChecklist) return;
            
            const partes = dataChecklist.split('-');
            if (partes.length !== 3) return;
            const cAno = parseInt(partes[0]);
            const cMes = parseInt(partes[1]);
            
            if (cAno === ano && cMes === mes) {
              resultados.push({
                id: `hist-${d.id}-${dataChecklist}-${checklist.horario || '00:00'}-${idx}`,
                leito: d.id,
                paciente: backup?.nome || backup?.admissionData?.nome || patient.nome || patient.admissionData?.nome || 'Não identificado',
                data: dataChecklist,
                horario: checklist.horario || '',
                medico: checklist.medicoResponsavel || 'Não informado',
                tipoCateter: checklist.tipoCateter || 'IOT',
                localInsercao: checklist.localInserção || '',
                indicacao: checklist.indicacao || '',
                passagem: checklist.condicao || '',
                puncaoUnica: checklist.puncaoUnica,
                todasCumpridas: checklist.barreiras?.todasCumpridas || false,
                cumpridas: checklist.barreiras?.cumpridas || 0,
                total: checklist.barreiras?.total || 0,
                itens: checklist.barreiras?.itens || checklist.itens || [],
                dificuldades: checklist.dificuldades || '',
                eventoAdverso: checklist.eventoAdverso || '',
                teveEvento: checklist.teveEventoAdverso || false,
                resumo: checklist.itens?.resumo || checklist.barreiras?.resumo || '',
                tentativa: checklist.tentativa || '',
                condicao: checklist.condicao || '',
                numeroTubo: checklist.numeroTubo || '',
                rima: checklist.rima || '',
                auditor: checklist.auditor || '',
                informacoesAdicionais: checklist.informacoesAdicionais || '',
                reintubacao48h: checklist.reintubacao48h || false,
                vni: checklist.vni || false,
              });
            }
          });
        });
      } catch (err) {
        console.error("Erro ao buscar internacoes_historico (IOT):", err);
      }

      // Ordena por data e horário (mais recente primeiro)
      resultados.sort((a, b) => {
        if (a.data !== b.data) return b.data.localeCompare(a.data);
        return (b.horario || '').localeCompare(a.horario || '');
      });

      setChecklistsIOTDoMes(resultados);
    };

    buscarChecklistsIOT();
  }, [mesFiltroIOT, leitosConfig]);

  useEffect(() => {
    const total = checklistsIOTDoMes.length;
    const total100 = checklistsIOTDoMes.filter(c => c.todasCumpridas).length;
    setMetricasIOT({ totalChecklists: total, total100Porcento: total100 });
  }, [checklistsIOTDoMes]);

useEffect(() => {
  const buscarPacientesSVD = () => {
    const todosPacientes = [...leitosConfig, ...listaHistorico];
    const pacientes = [];

    todosPacientes.forEach(pac => {
      const backup = pac.backupProntuario || {};
      const historicoManutencao = pac.enfermagem?.historicoManutencaoSVD || 
                                  backup?.enfermagem?.historicoManutencaoSVD || [];
      if (!Array.isArray(historicoManutencao) || historicoManutencao.length === 0) return;

      const datas = historicoManutencao
        .filter(m => m.data)
        .map(m => m.data)
        .sort();

      if (datas.length === 0) return;

      const dataAdmissao = datas[0];

      // dataSaida pode vir como string "2026-07-24" ou timestamp "2026-07-24T14:10:38.199Z"
      let dataSaida = null;
      if (pac.dataSaida) {
        dataSaida = pac.dataSaida.split('T')[0];
      }

      pacientes.push({
        id: pac.id || pac.nome || 'unknown',
        nome: backup?.nome || backup?.admissionData?.nome || pac.nome || pac.admissionData?.nome || 'Não identificado',
        dataAdmissao,
        dataSaida,
        totalChecklists: historicoManutencao.length,
        ultimoChecklist: datas[datas.length - 1],
      });
    });

    pacientes.sort((a, b) => b.dataAdmissao.localeCompare(a.dataAdmissao));
    setManutencaoSVDPacientes(pacientes);
  };

  buscarPacientesSVD();
}, [leitosConfig, listaHistorico]);

  useEffect(() => {
    const buscarGeladeira = async () => {
      if (!mesFiltroGeladeira) return;
      setLoadingGeladeira(true);
      try {
        const q = query(
          collection(db, 'geladeira'),
          where('data', '>=', `${mesFiltroGeladeira}-01`),
          where('data', '<=', `${mesFiltroGeladeira}-31`)
        );
        const snap = await getDocs(q);
        const registros = [];
        snap.forEach(d => registros.push({ id: d.id, ...d.data() }));
        // Ordena por data e horário
        registros.sort((a, b) => {
          if (a.data !== b.data) return a.data.localeCompare(b.data);
          return (a.horario || '').localeCompare(b.horario || '');
        });
        setListaGeladeira(registros);
      } catch (err) {
        console.error('Erro ao buscar geladeira:', err);
        setListaGeladeira([]);
      } finally {
        setLoadingGeladeira(false);
      }
    };
    buscarGeladeira();
  }, [mesFiltroGeladeira]);

useEffect(() => {
  const buscarHemotransfusoes = () => {
    const todosPacientes = [...leitosConfig, ...listaHistorico];
    const registros = [];

    todosPacientes.forEach(pac => {
      const backup = pac.backupProntuario || {};
      const historico = pac.enfermagem?.historicoHemotransfusao || 
                        backup?.enfermagem?.historicoHemotransfusao || [];
      if (!Array.isArray(historico) || historico.length === 0) return;

      // Nome do paciente (com fallback para backupProntuario)
      const nome = backup?.nome || backup?.admissionData?.nome || 
                   pac.nome || pac.admissionData?.nome || 'Não identificado';

      // Data de admissão (raiz do doc no histórico, ou admissionData nos leitos ativos)
      const dataAdmissao = pac.dataEntrada || pac.admissionData?.dataEntrada || 
                           backup?.dataEntrada || historico[0]?.data || null;

      // Data de saída (raiz do doc, pode vir com timestamp)
      let dataSaida = null;
      if (pac.dataSaida) {
        dataSaida = pac.dataSaida.split('T')[0];
      }

      historico.forEach((h, idx) => {
        if (!h.data) return;
        registros.push({
          id: `${pac.id || pac.nome}-${h.data}-${h.horarioInicio || '00:00'}-${idx}`,
          paciente: nome,
          dataAdmissao,
          dataSaida,
          dataHemotransfusao: h.data,
          registro: h,
        });
      });
    });

    // Ordena decrescente pela data da hemotransfusão
    registros.sort((a, b) => b.dataHemotransfusao.localeCompare(a.dataHemotransfusao));
    setHemotransfusoesLista(registros);
  };

  buscarHemotransfusoes();
}, [leitosConfig, listaHistorico]);

  const gerarDiasManutencaoCVC = (paciente) => {
    if (!paciente) return [];

    const dataInicio = new Date(paciente.dataAdmissao + 'T00:00:00');
    const dataFim = paciente.dataSaida 
      ? new Date(paciente.dataSaida + 'T00:00:00')
      : new Date();

    const dias = [];
    const current = new Date(dataInicio);

  // Busca o paciente original comparando por nome (mais confiável que ID)
  const pacienteOriginal = [...leitosConfig, ...listaHistorico].find(p => {
    const nomeP = p.nome || p.admissionData?.nome || '';
    const nomeBackup = p.backupProntuario?.nome || '';
    return nomeP === paciente.nome || nomeBackup === paciente.nome;
  });
  
  const backup = pacienteOriginal?.backupProntuario || {};
  const historicoManutencao = pacienteOriginal?.enfermagem?.historicoManutencaoCVC ||
                              backup?.enfermagem?.historicoManutencaoCVC || [];

    while (current <= dataFim) {
      const dataStr = current.toISOString().split('T')[0];
      
      const manutencoesDoDia = historicoManutencao.filter(m => m.data === dataStr);

      dias.push({
        data: dataStr,
        checklists: [],
        manutencoes: manutencoesDoDia,
        temRegistro: manutencoesDoDia.length > 0,
      });

      current.setDate(current.getDate() + 1);
    }

    return dias;
  };

const gerarDiasManutencaoSVD = (paciente) => {
  if (!paciente) return [];

  const dataInicio = new Date(paciente.dataAdmissao + 'T00:00:00');
  const dataFim = paciente.dataSaida 
    ? new Date(paciente.dataSaida + 'T00:00:00')
    : new Date();

  const dias = [];
  const current = new Date(dataInicio);

  const pacienteOriginal = [...leitosConfig, ...listaHistorico].find(p => {
    const nomeP = p.nome || p.admissionData?.nome || '';
    const nomeBackup = p.backupProntuario?.nome || '';
    return nomeP === paciente.nome || nomeBackup === paciente.nome;
  });

  const backup = pacienteOriginal?.backupProntuario || {};
  const historicoManutencao = pacienteOriginal?.enfermagem?.historicoManutencaoSVD ||
                              backup?.enfermagem?.historicoManutencaoSVD || [];

  while (current <= dataFim) {
    const dataStr = current.toISOString().split('T')[0];

    const manutencoesDoDia = historicoManutencao.filter(m => m.data === dataStr);

    dias.push({
      data: dataStr,
      manutencoes: manutencoesDoDia,
      temRegistro: manutencoesDoDia.length > 0,
    });

    current.setDate(current.getDate() + 1);
  }

  return dias;
};

const abrirModalDiaManutencaoSVD = (paciente, dia) => {
  setManutencaoSVCDiaSelecionado(dia);
  setManutencaoSVDModalDia(true);
};

  const abrirModalDiaManutencaoCVC = (paciente, dia) => {
    setManutencaoCVCDiaSelecionado(dia);
    setManutencaoCVCModalDia(true);
};

  useEffect(() => {
    if (!mesFiltroSVD || !leitosConfig || leitosConfig.length === 0) {
      setChecklistsSVDDoMes([]);
      return;
    }

    const buscarChecklistsSVD = async () => {
      const [ano, mes] = mesFiltroSVD.split('-').map(Number);
      const resultados = [];

      // 1. Leitos ativos
      leitosConfig.forEach(patient => {
        const bedId = patient.id || patient.nome || 'bed_unknown';
        const historico = patient?.enfermagem?.historicoSVD || [];
        if (!Array.isArray(historico)) return;

        historico.forEach((checklist, idx) => {
          const dataChecklist = checklist.data || '';
          if (!dataChecklist) return;
          const partes = dataChecklist.split('-');
          if (partes.length !== 3) return;
          const cAno = parseInt(partes[0]);
          const cMes = parseInt(partes[1]);

          if (cAno === ano && cMes === mes) {
            const itensObj = checklist.itens || {};
            resultados.push({
              id: `svd-${bedId}-${dataChecklist}-${checklist.horario || '00:00'}-${idx}`,
              leito: bedId,
              paciente: patient.nome || patient.admissionData?.nome || 'Não identificado',
              data: dataChecklist,
              horario: checklist.horario || '',
              indicacao: checklist.indicacao || '',
              justificativa: checklist.justificativa || '',
              genero: checklist.genero || '',
              enfermeiro: checklist.enfermeiroResponsavel || 'Não informado',
              todasCumpridas: itensObj.todosCumpridos || false,
              cumpridas: itensObj.cumpridos || 0,
              total: itensObj.total || 0,
              itens: itensObj.lista || [],
              observacao: checklist.observacao || '',
              resumo: itensObj.resumo || '',
            });
          }
        });
      });

      // 2. internacoes_historico
      try {
        const historicoSnap = await getDocs(collection(db, 'internacoes_historico'));
        historicoSnap.forEach(d => {
          const data = d.data();
          const patient = { id: d.id, ...data };
          const backup = data.backupProntuario || {};
          const historico = backup?.enfermagem?.historicoSVD || patient?.enfermagem?.historicoSVD || [];
          if (!Array.isArray(historico)) return;

          historico.forEach((checklist, idx) => {
            const dataChecklist = checklist.data || '';
            if (!dataChecklist) return;
            const partes = dataChecklist.split('-');
            if (partes.length !== 3) return;
            const cAno = parseInt(partes[0]);
            const cMes = parseInt(partes[1]);

            if (cAno === ano && cMes === mes) {
              const itensObj = checklist.itens || {};
              resultados.push({
                id: `svd-hist-${d.id}-${dataChecklist}-${checklist.horario || '00:00'}-${idx}`,
                leito: d.id,
                paciente: backup?.nome || backup?.admissionData?.nome || patient.nome || patient.admissionData?.nome || 'Não identificado',
                data: dataChecklist,
                horario: checklist.horario || '',
                indicacao: checklist.indicacao || '',
                justificativa: checklist.justificativa || '',
                genero: checklist.genero || '',
                enfermeiro: checklist.enfermeiroResponsavel || 'Não informado',
                todasCumpridas: itensObj.todosCumpridos || false,
                cumpridas: itensObj.cumpridos || 0,
                total: itensObj.total || 0,
                itens: itensObj.lista || [],
                observacao: checklist.observacao || '',
                resumo: itensObj.resumo || '',
              });
            }
          });
        });
      } catch (err) {
        console.error("Erro ao buscar internacoes_historico (SVD):", err);
      }

      resultados.sort((a, b) => {
        if (a.data !== b.data) return b.data.localeCompare(a.data);
        return (b.horario || '').localeCompare(a.horario || '');
      });

      setChecklistsSVDDoMes(resultados);
    };

    buscarChecklistsSVD();
  }, [mesFiltroSVD, leitosConfig]);

  const gerarRelatorioMensalCarrinho = () => {
    const [ano, mes] = mesFiltroCarrinhoEMG.split('-').map(Number);
    const diasNoMes = new Date(ano, mes, 0).getDate();
    const nomeMes = new Date(ano, mes - 1).toLocaleString('pt-BR', { month: 'long' });

    // Agrupa registros por dia
    const diasComRegistro = {};
    listaCarrinhoEMG.forEach(reg => {
      if (!diasComRegistro[reg.data]) {
        diasComRegistro[reg.data] = [];
      }
      diasComRegistro[reg.data].push(reg);
    });

    let totalDias0 = 0, totalDias1 = 0, totalDias2 = 0;
    let linhas = [];

    for (let i = 1; i <= diasNoMes; i++) {
      const diaStr = `${mesFiltroCarrinhoEMG}-${String(i).padStart(2, '0')}`;
      const registros = diasComRegistro[diaStr] || [];
      const qtd = registros.length;

      if (qtd === 0) {
        const dataAtual = new Date();
        const dataDia = new Date(ano, mes - 1, i);
        // Só conta como não realizado se não for futuro
        if (dataDia <= dataAtual) {
          totalDias0++;
          linhas.push(`   Dia ${String(i).padStart(2, '0')}/${mesFiltroCarrinhoEMG.slice(5)}: Não realizado`);
        }
      } else if (qtd === 1) {
        totalDias1++;
        const r = registros[0];
        const itensOk = [
          r.laringoscopio === 'Funcionante' || r.laringoscopio === 'Sim',
          r.cardioversor === 'Funcionante' || r.cardioversor === 'Sim',
          r.gelCondutor === 'Funcionante' || r.gelCondutor === 'Sim',
          r.tabua === 'Funcionante' || r.tabua === 'Sim',
        ];
        const okCount = itensOk.filter(Boolean).length;
        linhas.push(`   Dia ${String(i).padStart(2, '0')}/${mesFiltroCarrinhoEMG.slice(5)}: 1 verificação (${okCount}/4 itens OK)`);
        if (!r.laringoscopio || !(r.laringoscopio === 'Funcionante' || r.laringoscopio === 'Sim')) linhas.push(`      - Laringoscópio: ${r.laringoscopio || 'N/I'}`);
        if (!r.cardioversor || !(r.cardioversor === 'Funcionante' || r.cardioversor === 'Sim')) linhas.push(`      - Cardioversor: ${r.cardioversor || 'N/I'}`);
        if (!r.gelCondutor || !(r.gelCondutor === 'Funcionante' || r.gelCondutor === 'Sim')) linhas.push(`      - Gel Condutor: ${r.gelCondutor || 'N/I'}`);
        if (!r.tabua || !(r.tabua === 'Funcionante' || r.tabua === 'Sim')) linhas.push(`      - Tábua: ${r.tabua || 'N/I'}`);
      } else if (qtd >= 2) {
        totalDias2++;
        const todosOk = registros.every(r =>
          ['Funcionante', 'Sim'].includes(r.laringoscopio) &&
          ['Funcionante', 'Sim'].includes(r.cardioversor) &&
          ['Funcionante', 'Sim'].includes(r.gelCondutor) &&
          ['Funcionante', 'Sim'].includes(r.tabua)
        );
        linhas.push(`   Dia ${String(i).padStart(2, '0')}/${mesFiltroCarrinhoEMG.slice(5)}: ${qtd} verificações${todosOk ? ' — Todos os itens OK' : ' — Com pendências'}`);
      }
    }

    const totalDiasUteis = totalDias0 + totalDias1 + totalDias2;
    const adesao = totalDiasUteis > 0 ? Math.round(((totalDias1 + totalDias2) / totalDiasUteis) * 100) : 0;

    let texto = `=== RELATÓRIO MENSAL DE CHECKLIST DO CARRINHO DE EMERGÊNCIA ===\n`;
    texto += `Mês: ${nomeMes.charAt(0).toUpperCase() + nomeMes.slice(1)} de ${ano}\n`;
    texto += `Total de dias no mês: ${diasNoMes}\n`;
    texto += `Gerado em: ${new Date().toLocaleString('pt-BR')}\n\n`;

    texto += `--- RESUMO ---\n`;
    texto += `Dias com 2 verificações: ${totalDias2}\n`;
    texto += `Dias com 1 verificação: ${totalDias1}\n`;
    texto += `Dias sem verificação: ${totalDias0}\n`;
    texto += `Taxa de adesão: ${adesao}%\n\n`;

    texto += `--- DETALHAMENTO POR DIA ---\n`;
    linhas.forEach(l => texto += l + '\n');

    const sugestao = adesao < 80
      ? `\n\nRECOMENDAÇÃO: A taxa de adesão está abaixo de 80%. Reforçar a importância da verificação diária do carrinho de emergência junto à equipe.`
      : adesao < 100
        ? `\n\nRECOMENDAÇÃO: Boa adesão, mas ainda há dias sem verificação. Manter orientação da equipe para atingir 100% de conformidade.`
        : `\n\nAVALIAÇÃO: Adesão total. Consistência exemplar na verificação diária do carrinho de emergência.`;

    texto += sugestao;

    setModalRelatorioCarrinho({ isOpen: true, texto });
  };

  const imprimirRelatorioCarrinho = () => {
    const conteudo = modalRelatorioCarrinho.texto;
    const win = window.open('', '_blank');
    win.document.write(`<!DOCTYPE html>
<html>
<head><meta charset="UTF-8"><title>Relatório Mensal - Carrinho de Emergência</title>
<style>
  @page { margin: 20mm; }
  * { margin: 0; padding: 0; box-sizing: border-box; }
  body { font-family: 'Courier New', Courier, monospace; font-size: 11px; line-height: 1.5; color: #1e293b; padding: 30px; }
  pre { white-space: pre-wrap; word-wrap: break-word; font-family: 'Courier New', Courier, monospace; font-size: 11px; line-height: 1.5; }
  .footer { margin-top: 30px; text-align: center; font-size: 9px; color: #94a3b8; border-top: 1px solid #d1d5db; padding-top: 10px; }
</style></head>
<body>
<pre>${conteudo}</pre>
<div class="footer">Documento gerado automaticamente em ${new Date().toLocaleString('pt-BR')}</div>
</body></html>`);
    win.document.close();
    setTimeout(() => { win.print(); }, 300);
  };

const gerarRelatorioMensalGeladeira = () => {
  if (!mesFiltroGeladeira) return;
  const [ano, mes] = mesFiltroGeladeira.split('-').map(Number);
  const diasNoMes = new Date(ano, mes, 0).getDate();
  const nomeMes = new Date(ano, mes - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' });

  const linhas = [];
  let totalVerificacoes = 0;
  let diasComRegistro = 0;
  let foraDaFaixa = 0;

  for (let dia = 1; dia <= diasNoMes; dia++) {
    const diaStr = `${mesFiltroGeladeira}-${String(dia).padStart(2, '0')}`;
    const registros = listaGeladeira.filter(r => r.data === diaStr);
    const dataBR = `${String(dia).padStart(2, '0')}-${String(mes).padStart(2, '0')}-${ano}`;

    if (registros.length === 0) {
      linhas.push(`${dataBR}  |  NÃO REALIZADO`);
    } else {
      diasComRegistro++;
      registros.forEach(r => {
        totalVerificacoes++;
        const temp = parseFloat(r.temperatura);
        const ok = !isNaN(temp) && temp >= 2 && temp <= 8;
        if (!ok) foraDaFaixa++;
        linhas.push(`${dataBR}  |  ${r.horario || '--:--'}  |  ${r.temperatura || '--'}°C  |  ${ok ? 'OK' : 'FORA DA FAIXA'}  |  ${r.preenchidoPor || 'Não identificado'}`);
      });
    }
  }

  const texto = `RELATÓRIO MENSAL — GELADEIRA
Mês de referência: ${nomeMes}
==============================================

RESUMO:
- Dias com verificação: ${diasComRegistro}/${diasNoMes}
- Total de verificações: ${totalVerificacoes}
- Verificações fora da faixa (2-8°C): ${foraDaFaixa}
- Taxa de cobertura: ${diasNoMes > 0 ? Math.round((diasComRegistro / diasNoMes) * 100) : 0}%

==============================================
DETALHAMENTO DIÁRIO:
${linhas.join('\n')}`;

  setModalRelatorioGeladeira({ isOpen: true, texto });
};

const imprimirRelatorioGeladeira = () => {
  const win = window.open('', '_blank');
  if (!win) return;
  win.document.write(`
    <html>
      <head>
        <title>Relatório Mensal — Geladeira</title>
        <style>
          body { font-family: Arial, sans-serif; padding: 30px; color: #1e293b; }
          h1 { color: #0284c7; font-size: 20px; margin-bottom: 4px; }
          h2 { color: #475569; font-size: 14px; font-weight: normal; margin-top: 0; }
          .resumo { background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 8px; padding: 12px 16px; margin: 16px 0; font-size: 13px; line-height: 1.8; }
          .resumo b { color: #0369a1; }
          table { width: 100%; border-collapse: collapse; font-size: 12px; margin-top: 12px; }
          th { background: #0284c7; color: white; padding: 8px; text-align: left; }
          td { padding: 6px 8px; border-bottom: 1px solid #e2e8f0; }
          .nao-realizado { color: #dc2626; font-weight: bold; }
          .ok { color: #059669; font-weight: bold; }
          .fora { color: #dc2626; font-weight: bold; }
          @media print { body { padding: 10px; } }
        </style>
      </head>
      <body>
        <h1>Relatório Mensal — Geladeira</h1>
        <h2>Mês de referência: ${new Date(Number(mesFiltroGeladeira.split('-')[0]), Number(mesFiltroGeladeira.split('-')[1]) - 1, 1).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' })}</h2>
        <div class="resumo">
          <b>Dias com verificação:</b> ${listaGeladeira.filter((v, i, a) => a.findIndex(r => r.data === v.data) === i).length} dias<br>
          <b>Total de verificações:</b> ${listaGeladeira.length}<br>
          <b>Verificações fora da faixa (2-8°C):</b> ${listaGeladeira.filter(r => { const t = parseFloat(r.temperatura); return isNaN(t) || t < 2 || t > 8; }).length}
        </div>
        <table>
          <thead>
            <tr><th>Data</th><th>Horário</th><th>Temperatura</th><th>Status</th><th>Responsável</th></tr>
          </thead>
          <tbody>
            ${(() => {
              const [ano, mes] = mesFiltroGeladeira.split('-').map(Number);
              const diasNoMes = new Date(ano, mes, 0).getDate();
              let linhas = '';
              for (let dia = 1; dia <= diasNoMes; dia++) {
                const diaStr = `${mesFiltroGeladeira}-${String(dia).padStart(2, '0')}`;
                const regs = listaGeladeira.filter(r => r.data === diaStr);
                const dataBR = `${String(dia).padStart(2, '0')}-${String(mes).padStart(2, '0')}-${ano}`;
                if (regs.length === 0) {
                  linhas += `<tr><td>${dataBR}</td><td colspan="4" class="nao-realizado">NÃO REALIZADO</td></tr>`;
                } else {
                  regs.forEach(r => {
                    const t = parseFloat(r.temperatura);
                    const ok = !isNaN(t) && t >= 2 && t <= 8;
                    linhas += `<tr><td>${dataBR}</td><td>${r.horario || '--:--'}</td><td>${r.temperatura || '--'}°C</td><td class="${ok ? 'ok' : 'fora'}">${ok ? 'OK' : 'FORA DA FAIXA'}</td><td>${r.preenchidoPor || 'Não identificado'}</td></tr>`;
                  });
                }
              }
              return linhas;
            })()}
          </tbody>
        </table>
      </body>
    </html>
  `);
  win.document.close();
  win.print();
};

  // Função para ligar/desligar "Morador" ou "Bloqueado" direto no banco
  const toggleLeitoConfig = async (bedId, campo, valorAtual) => {
    try {
      const leitoRef = doc(db, 'leitos_uti', bedId);
      await updateDoc(leitoRef, { [campo]: !valorAtual });
      // Atualiza a tela instantaneamente
      setLeitosConfig(prev => prev.map(l => l.id === bedId ? { ...l, [campo]: !valorAtual } : l));
    } catch (error) {
      console.error("Erro ao atualizar status do leito:", error);
    }
  };

  const carregarFeriadosDoAno = async (ano) => {
    const set = feriadosNacionaisDoAno(ano);
    try {
      const snap = await getDoc(doc(db, "feriados", String(ano)));
      if (snap.exists()) {
        const dados = snap.data();
        (dados.municipais || []).forEach(d => set.add(d));
      }
    } catch (e) {
      console.warn("[SYS4U] Não foi possível carregar feriados municipais:", e);
    }
    return set;
  };

  const recarregarFeriados = async (ano) => {
    try {
      const snap = await getDoc(doc(db, "feriados", String(ano)));
      if (snap.exists()) {
        const d = snap.data();
        setFeriadosAno(d.municipais || []);
        setDescricoesFeriado(d.descricoes || {});
      } else {
        setFeriadosAno([]);
        setDescricoesFeriado({});
      }
    } catch (e) {
      console.error(e);
    }
  };

  const salvarFeriado = async () => {
    if (!novaDataFeriado) { alert("Informe a data do feriado."); return; }
    const ano = novaDataFeriado.substring(0, 4);
    try {
      const ref = doc(db, "feriados", ano);
      await setDoc(ref, {
        municipais: arrayUnion(novaDataFeriado),
        [`descricoes.${novaDataFeriado}`]: novaDescFeriado.trim() || 'Feriado'
      }, { merge: true });
      setModalFeriadoOpen(false);
      setNovaDataFeriado('');
      setNovaDescFeriado('');
      await recarregarFeriados(ano);
    } catch (e) {
      console.error(e);
      alert("Erro ao salvar o feriado.");
    }
  };

  const removerFeriado = async (dataISO) => {
    const ano = dataISO.substring(0, 4);
    try {
      const ref = doc(db, "feriados", ano);
      const snap = await getDoc(ref);
      if (!snap.exists()) return;
      const atuais = (snap.data().municipais || []).filter(d => d !== dataISO);
      await setDoc(ref, { municipais: atuais }, { merge: true });
      await recarregarFeriados(ano);
    } catch (e) {
      console.error(e);
    }
  };

  // ===== RELATÓRIO DE FECHAMENTO =====
  const buscarDadosRelatorio = async (mesAlvo) => {
    setIsLoadingRelatorio(true);
    try {
      const anoRef = mesAlvo.substring(0, 4);
      const feriadosSet = await carregarFeriadosDoAno(anoRef);

      // Mapa de profissionais (especialidade, categoria) — uma única leitura
      const mapaProf = {};
      const snapProf = await getDocs(collection(db, "profissionais"));
      snapProf.forEach(d => {
        const p = d.data();
        const chave = normalizarBuscaEscala(p.nome || '');
        if (!chave) return;
        mapaProf[chave] = {
          nome: p.nome || '',
          categoria: p.categoria || '',
          especialidade: p.especialidade || '',
          classe: classeTarifaria(p.categoria, p.especialidade)
        };
      });

      // Coleta todos os slots do mês, de todas as classes
      const slotsMes = []; // { ...slot, dia, mesSlug, categoriaCanonica }
      for (const slug of Object.keys(SLUG_CATEGORIA)) {
        const mesRef = doc(db, "escalas", slug, "meses", mesAlvo);
        const snap = await getDoc(mesRef);
        if (!snap.exists()) continue;
        const dadosMes = snap.data();
        const categoriaCanonica = SLUG_CATEGORIA[slug] || dadosMes.categoria || slug;
        const dias = dadosMes.dias || {};
        Object.entries(dias).forEach(([dia, turnosDoDia]) => {
          Object.entries(turnosDoDia || {}).forEach(([turnoId, turno]) => {
            const dataTurno = turno.data || `${mesAlvo}-${dia}`;
            if (!dataTurno.startsWith(mesAlvo)) return;
            slotsMes.push({ ...turno, id: turno.id || turnoId, dia, data: dataTurno, categoriaCanonica });
          });
        });
      }

      // ===== CARGO/POSIÇÃO ESPECIAL (campos-irmãos do "dias") =====
      // Não são coleções paralelas: vivem no mesmo doc do mês.
      const MAPA_CAMPOS_ESPECIAIS = {
        medico: { campo: 'visitador', rotulo: 'Médico Visitador', siglaPadrao: 'V' },
        enfermeiro: { campo: 'gerenciaEnfermagem', rotulo: 'Gerência de Enfermagem', siglaPadrao: 'M' },
        fisioterapeuta: { campo: 'responsavelTecnico', rotulo: 'RT Fisioterapia', siglaPadrao: 'D' },
        farmacia: { campo: 'gerenciaFarmacia', rotulo: 'Gerência de Farmácia', siglaPadrao: 'T' }
      };

      const especiaisMes = []; // { campo, rotulo, dia, data, sigla, nome }
      for (const [slug, cfg] of Object.entries(MAPA_CAMPOS_ESPECIAIS)) {
        const mesRef = doc(db, "escalas", slug, "meses", mesAlvo);
        const snap = await getDoc(mesRef);
        if (!snap.exists()) continue;
        const bloco = snap.data()[cfg.campo];
        if (!bloco) continue;
        const nomeEspecial = bloco.nome || ''; // responsavelTecnico tem nome; os outros podem não ter
        Object.entries(bloco.dias || {}).forEach(([dia, sigla]) => {
          if (!sigla) return;
          especiaisMes.push({
            campo: cfg.campo,
            rotulo: cfg.rotulo,
            dia,
            data: `${mesAlvo}-${dia}`,
            sigla: String(sigla).toUpperCase() || cfg.siglaPadrao,
            nome: nomeEspecial,
            categoriaCanonica: SLUG_CATEGORIA[slug] || slug
          });
        });
      }

      // ---------- SEÇÃO 1: ocorrências ----------
      const ocorrencias = {};
      const garantir = (buscaP, nome, classe) => {
        if (!ocorrencias[buscaP]) {
          ocorrencias[buscaP] = {
            nome: nome.replace(/\[.*?\]/g, '').replace(/\((D|N)\)/g, '').replace(/\/.*$/, '').trim(),
            classe,
            faltas: 0, atestados: 0, fa: 0, fe: 0,
            horasFalta: 0, horasAtestado: 0, horasFA: 0, horasFE: 0
          };
        }
        return ocorrencias[buscaP];
      };

      slotsMes.forEach(s => {
        const nomeStr = String(s.nome || '').toUpperCase();
        const sigla = String(s.sigla || '').toUpperCase();
        const buscaP = s.busca || normalizarBuscaEscala(nomeStr);
        if (!buscaP) return;
        const prof = mapaProf[buscaP] || {};
        const classe = prof.classe || s.categoriaCanonica || '';
        const horas = calcularHorasSigla(s.siglaOriginal || sigla) || (s.horasHerdadas || 0);

        if (nomeStr.includes('[FALTOU]') || sigla === 'F') {
          const o = garantir(buscaP, nomeStr, classe);
          o.faltas += 1;
          o.horasFalta += horas;
          return;
        }
        if (nomeStr.includes('[ATESTADO]') || sigla === 'ATM') {
          const o = garantir(buscaP, nomeStr, classe);
          o.atestados += 1;
          o.horasAtestado += horas;
          return;
        }
        if (sigla === 'FA') {
          const o = garantir(buscaP, nomeStr, classe);
          o.fa += 1;
          o.horasFA += s.horasHerdadas ?? horas;
          return;
        }
        if (sigla === 'FE') {
          const o = garantir(buscaP, nomeStr, classe);
          o.fe += 1;
          o.horasFE += s.horasHerdadas ?? horas;
        }
      });

      // ---------- SEÇÃO 2 e 3/4: horas extras ----------
      const noturnas = {};  // buscaP → { nome, classe, noites, horas }
      const extras = {};    // buscaP → { nome, classe, extras, horas50, horas100, horasTotal, valor }

      slotsMes.forEach(s => {
        const buscaP = s.busca || normalizarBuscaEscala(String(s.nome || ''));
        if (!buscaP) return;
        const prof = mapaProf[buscaP] || {};
        const classe = prof.classe || s.categoriaCanonica || '';
        const nomeStr = String(s.nome || '').toUpperCase();
        const sigla = String(s.sigla || '').toUpperCase();

        // Horas noturnas (regular + extra, todos os servidores)
        const ehOcorrencia = nomeStr.includes('[FALTOU]') || nomeStr.includes('[ATESTADO]')
          || sigla === 'F' || sigla === 'ATM' || sigla === 'FE' || sigla === 'FA';
        if (!ehOcorrencia) {
          let contaNoite = false;
          if (sigla === 'N' || sigla === 'DN') contaNoite = true;
          else if (nomeStr.includes(' / ') && nomeStr.includes('(N)')) contaNoite = true;
          if (contaNoite) {
            if (!noturnas[buscaP]) noturnas[buscaP] = { nome: nomeStr.replace(/\[.*?\]/g, '').replace(/\((D|N)\)/g, '').split('/')[0].trim(), classe, noites: 0, horas: 0 };
            noturnas[buscaP].noites += 1;
            noturnas[buscaP].horas += 8;
          }
        }

        // Extras (somente slots marcados como extra)
        const ehExtra = s.extra === true || String(s.tipo || '') === 'plantao_extra' || nomeStr.includes('[EXTRA]');
        if (!ehExtra) return;
        if (ehOcorrencia) return;

        const frac = fracionarHorasExtras(s.data, (s.horario || '').split(' às ')[0], (s.horario || '').split(' às ')[1], feriadosSet);
        if (!extras[buscaP]) extras[buscaP] = { nome: nomeStr.replace(/\[.*?\]/g, '').trim(), classe, extras: 0, horas50: 0, horas100: 0, horasTotal: 0, valor: 0 };
        extras[buscaP].extras += 1;
        extras[buscaP].horas50 += frac.horas50;
        extras[buscaP].horas100 += frac.horas100;
        extras[buscaP].horasTotal += (frac.horas50 + frac.horas100);
      });

      // Calcula o valor a pagar (apenas classes com tabela PDF)
      Object.values(extras).forEach(e => {
        if (TARIFAS_EXTRAS[e.classe]) {
          e.valor = e.horasTotal * (TARIFAS_EXTRAS[e.classe][24] / 24);
        }
      });

      // Arredondamentos e ordenação
      const arred = (n) => Math.round(n * 100) / 100;
      Object.values(ocorrencias).forEach(o => {
        o.horasFalta = arred(o.horasFalta); o.horasAtestado = arred(o.horasAtestado);
        o.horasFA = arred(o.horasFA); o.horasFE = arred(o.horasFE);
      });
      Object.values(extras).forEach(e => {
        e.horas50 = arred(e.horas50); e.horas100 = arred(e.horas100);
        e.horasTotal = arred(e.horasTotal); e.valor = arred(e.valor);
      });

      setRelatorioFechamento({
        ocorrencias: Object.values(ocorrencias).sort((a, b) => a.nome.localeCompare(b.nome)),
        noturnas: Object.values(noturnas).sort((a, b) => a.nome.localeCompare(b.nome)),
        extras: Object.values(extras).sort((a, b) => a.nome.localeCompare(b.nome)),
        feriados: Array.from(feriadosSet).sort(),
        mes: mesAlvo
      });
    } catch (error) {
      console.error("Erro ao compilar o relatório:", error);
      alert("Erro ao compilar o relatório.");
    } finally {
      setIsLoadingRelatorio(false);
    }
  };

  // ===== GERAÇÃO DO PDF DO FECHAMENTO =====
  const gerarPdfFechamento = () => {
    if (gerandoPdf) return;
    setGerandoPdf(true);
    try {
      const r = relatorioFechamento;
      const docPdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const dataBr = r.mes ? r.mes.split('-').reverse().join('-') : '';
      const agora = new Date();
      const emissao = `${String(agora.getDate()).padStart(2,'0')}-${String(agora.getMonth()+1).padStart(2,'0')}-${agora.getFullYear()} ${String(agora.getHours()).padStart(2,'0')}:${String(agora.getMinutes()).padStart(2,'0')}`;

      const cabecalho = (titulo) => {
        docPdf.setFontSize(14);
        docPdf.setFont('helvetica', 'bold');
        docPdf.text('FECHAMENTO DE ESCALA', 14, 14);
        docPdf.setFontSize(9);
        docPdf.setFont('helvetica', 'normal');
        docPdf.text(`Competência: ${dataBr}`, 14, 20);
        docPdf.text(`Emitido em: ${emissao}`, 14, 25);
        docPdf.setFontSize(11);
        docPdf.setFont('helvetica', 'bold');
        docPdf.text(titulo, 14, 33);
      };

      const moeda = (v) => 'R$ ' + (v || 0).toFixed(2).replace('.', ',');

      let primeira = true;
      const novaPagina = () => {
        if (!primeira) docPdf.addPage();
        primeira = false;
        cabecalho('');
      };

      // ---- SEÇÃO 1 ----
      primeira = true;
      cabecalho('1. OCORRÊNCIAS POR SERVIDOR');
      autoTable(docPdf, {
        startY: 37,
        head: [['Servidor', 'Classe', 'Faltas', 'Horas', 'Atestados', 'Horas', 'Folga Aniv.', 'Horas', 'Feriado Abon.', 'Horas']],
        body: (() => {
          if (!r.ocorrencias.length) return [['Nenhuma ocorrência registrada no mês.', '', '', '', '', '', '', '', '', '']];
          const linhas = [];
          agruparPorClasse(r.ocorrencias).forEach(g => {
            g.itens.forEach(o => {
              linhas.push([
                o.nome, o.classe,
                o.faltas || '-', o.horasFalta ? `${o.horasFalta}h` : '-',
                o.atestados || '-', o.horasAtestado ? `${o.horasAtestado}h` : '-',
                o.fa || '-', o.horasFA ? `${o.horasFA}h` : '-',
                o.fe || '-', o.horasFE ? `${o.horasFE}h` : '-'
              ]);
            });
            const sFalta = g.itens.reduce((s, o) => s + (o.faltas || 0), 0);
            const sHFalta = g.itens.reduce((s, o) => s + (o.horasFalta || 0), 0);
            const sAtest = g.itens.reduce((s, o) => s + (o.atestados || 0), 0);
            const sHAtest = g.itens.reduce((s, o) => s + (o.horasAtestado || 0), 0);
            const sFA = g.itens.reduce((s, o) => s + (o.fa || 0), 0);
            const sHFA = g.itens.reduce((s, o) => s + (o.horasFA || 0), 0);
            const sFE = g.itens.reduce((s, o) => s + (o.fe || 0), 0);
            const sHFE = g.itens.reduce((s, o) => s + (o.horasFE || 0), 0);
            const arred = (n) => Math.round(n * 100) / 100;
            linhas.push([
              '',
              { content: `Subtotal ${g.classe}`, styles: { fontStyle: 'bold', halign: 'right' } },
              { content: sFalta ? String(sFalta) : '-', styles: { fontStyle: 'bold' } },
              { content: sHFalta ? `${arred(sHFalta)}h` : '-', styles: { fontStyle: 'bold' } },
              { content: sAtest ? String(sAtest) : '-', styles: { fontStyle: 'bold' } },
              { content: sHAtest ? `${arred(sHAtest)}h` : '-', styles: { fontStyle: 'bold' } },
              { content: sFA ? String(sFA) : '-', styles: { fontStyle: 'bold' } },
              { content: sHFA ? `${arred(sHFA)}h` : '-', styles: { fontStyle: 'bold' } },
              { content: sFE ? String(sFE) : '-', styles: { fontStyle: 'bold' } },
              { content: sHFE ? `${arred(sHFE)}h` : '-', styles: { fontStyle: 'bold' } }
            ]);
          });
          return linhas;
        })(),
        styles: { fontSize: 7, cellPadding: 1.5 },
        headStyles: { fillColor: [241, 245, 249], textColor: [51, 65, 85], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        margin: { left: 14, right: 14 },
        didParseCell: (data) => {
          if (data.section === 'body' && String(data.row.raw?.[1]?.content || '').startsWith('Subtotal')) {
            data.cell.styles.fillColor = [254, 243, 199];
          }
        }
      });

      // ---- SEÇÃO 2 ----
      docPdf.addPage();
      cabecalho('2. HORAS NOTURNAS (TODOS OS SERVIDORES)');
      autoTable(docPdf, {
        startY: 37,
        head: [['Servidor', 'Classe', 'Noites (N + DN)', 'Horas Noturnas (x8)']],
        body: (() => {
          if (!r.noturnas.length) return [['Nenhum plantão noturno no mês.', '', '', '']];
          const linhas = [];
          agruparPorClasse(r.noturnas).forEach(g => {
            g.itens.forEach(n => {
              linhas.push([n.nome, n.classe, String(n.noites), `${n.horas}h`]);
            });
            const totNoites = g.itens.reduce((s, n) => s + (n.noites || 0), 0);
            const totHoras = g.itens.reduce((s, n) => s + (n.horas || 0), 0);
            linhas.push([
              '',
              { content: `Subtotal ${g.classe}`, styles: { fontStyle: 'bold', halign: 'right' } },
              { content: String(totNoites), styles: { fontStyle: 'bold' } },
              { content: `${totHoras}h`, styles: { fontStyle: 'bold' } }
            ]);
          });
          return linhas;
        })(),
        styles: { fontSize: 7.5, cellPadding: 1.8 },
        headStyles: { fillColor: [224, 231, 255], textColor: [49, 46, 129], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        margin: { left: 14, right: 14 },
        didParseCell: (data) => {
          if (data.section === 'body' && String(data.row.raw?.[1]?.content || '').startsWith('Subtotal')) {
            data.cell.styles.fillColor = [238, 242, 255];
          }
        }
      });

      // ---- SEÇÃO 3 ----
      const lista50 = r.extras.filter(e => !CLASSES_COM_TABELA_PDF.includes(e.classe));
      docPdf.addPage();
      cabecalho('3. HORAS EXTRAS 50% / 100%');
      docPdf.setFontSize(8);
      docPdf.setFont('helvetica', 'italic');
      docPdf.text('Seg-sab: 50% | Domingo e feriados: 100% | Turnos fracionados na virada da meia-noite.', 14, 36);
      autoTable(docPdf, {
        startY: 40,
        head: [['Servidor', 'Classe', 'Extras', 'Horas 50%', 'Horas 100%', 'Total']],
        body: (() => {
          if (!lista50.length) return [['Nenhuma hora extra no mês.', '', '', '', '', '']];
          const linhas = [];
          agruparPorClasse(lista50).forEach(g => {
            g.itens.forEach(e => {
              linhas.push([e.nome, e.classe, String(e.extras), `${e.horas50}h`, `${e.horas100}h`, `${e.horasTotal}h`]);
            });
            const s50 = g.itens.reduce((s, e) => s + (e.horas50 || 0), 0);
            const s100 = g.itens.reduce((s, e) => s + (e.horas100 || 0), 0);
            const sTot = g.itens.reduce((s, e) => s + (e.horasTotal || 0), 0);
            linhas.push([
              '',
              { content: `Subtotal ${g.classe}`, styles: { fontStyle: 'bold', halign: 'right' } },
              '',
              { content: `${Math.round(s50 * 100) / 100}h`, styles: { fontStyle: 'bold' } },
              { content: `${Math.round(s100 * 100) / 100}h`, styles: { fontStyle: 'bold' } },
              { content: `${Math.round(sTot * 100) / 100}h`, styles: { fontStyle: 'bold' } }
            ]);
          });
          return linhas;
        })(),
        styles: { fontSize: 7.5, cellPadding: 1.8 },
        headStyles: { fillColor: [209, 250, 229], textColor: [6, 78, 59], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        margin: { left: 14, right: 14 },
        didParseCell: (data) => {
          if (data.section === 'body' && String(data.row.raw?.[1]?.content || '').startsWith('Subtotal')) {
            data.cell.styles.fillColor = [236, 253, 245];
          }
        }
      });

      // ---- SEÇÃO 4 ----
      const listaPdf = r.extras.filter(e => CLASSES_COM_TABELA_PDF.includes(e.classe));
      const totalGeral = listaPdf.reduce((s, e) => s + (e.valor || 0), 0);
      docPdf.addPage();
      cabecalho('4. CALCULADORA DE PAGAMENTO - PLANTÕES EXTRAS');
      const corpo4 = (() => {
        if (!listaPdf.length) return [['Nenhum extra a pagar no mês.', '', '', '', '', '']];
        const linhas = [];
        agruparPorClasse(listaPdf).forEach(g => {
          g.itens.forEach(e => {
            linhas.push([
              e.nome, e.classe, String(e.extras), `${e.horasTotal}h`,
              moeda(TARIFAS_EXTRAS[e.classe][24] / 24), moeda(e.valor)
            ]);
          });
          const sub = g.itens.reduce((s, e) => s + (e.valor || 0), 0);
          linhas.push([
            '',
            { content: `Subtotal ${g.classe}`, styles: { fontStyle: 'bold', halign: 'right' } },
            '', '', '',
            { content: moeda(sub), styles: { fontStyle: 'bold', textColor: [21, 128, 61] } }
          ]);
        });
        linhas.push([
          '', { content: 'TOTAL GERAL', styles: { fontStyle: 'bold', halign: 'right' } },
          '', '', '',
          { content: moeda(totalGeral), styles: { fontStyle: 'bold', textColor: [30, 64, 175] } }
        ]);
        return linhas;
      })();
      autoTable(docPdf, {
        startY: 37,
        head: [['Servidor', 'Classe', 'Extras', 'Horas', 'Valor/hora', 'Total a pagar']],
        body: corpo4,
        styles: { fontSize: 7.5, cellPadding: 1.8 },
        headStyles: { fillColor: [219, 234, 254], textColor: [30, 58, 138], fontStyle: 'bold' },
        alternateRowStyles: { fillColor: [248, 250, 252] },
        margin: { left: 14, right: 14 },
        didParseCell: (data) => {
          if (data.section !== 'body') return;
          const rotulo = String(data.row.raw?.[1]?.content || '');
          if (rotulo.startsWith('Subtotal')) {
            data.cell.styles.fillColor = [239, 246, 255];
          }
          if (rotulo === 'TOTAL GERAL') {
            data.cell.styles.fillColor = [219, 234, 254];
            data.cell.styles.fontStyle = 'bold';
          }
        }
      });

      // Rodapé com paginação
      const totalPaginas = docPdf.internal.getNumberOfPages();
      for (let p = 1; p <= totalPaginas; p++) {
        docPdf.setPage(p);
        docPdf.setFontSize(7);
        docPdf.setFont('helvetica', 'normal');
        docPdf.setTextColor(120);
        docPdf.text(`Sys4U - Fechamento de Escala - ${dataBr}`, 14, docPdf.internal.pageSize.getHeight() - 7);
        docPdf.text(
          `Página ${p} de ${totalPaginas}`,
          docPdf.internal.pageSize.getWidth() - 14,
          docPdf.internal.pageSize.getHeight() - 7,
          { align: 'right' }
        );
      }

      // Abre em nova aba para visualização (o usuário pode salvar pelo próprio navegador)
      const blobUrl = docPdf.output('bloburl');
      const janela = window.open(blobUrl, '_blank');
      if (!janela) {
        // Bloqueador de pop-up ativo → cai para download
        docPdf.save(`Fechamento_Escala_${r.mes || 'mes'}.pdf`);
      }
    } catch (e) {
      console.error("Erro ao gerar PDF:", e);
      alert("Erro ao gerar o PDF.");
    } finally {
      setGerandoPdf(false);
    }
  };

  const abrirRelatorioMudancas = async () => {
    const mesAtual = dataSelecionada.substring(0, 7);
    setFiltroMesRelatorio(mesAtual);
    setFiltroCategoriaRelatorio("Todas");
    await buscarDadosRelatorio(mesAtual);
    setModalConferenciaOpen(true);
  };

  const salvarPAVManual = async () => {
    if (!formManualPAV.pacienteId) return alert("Selecione um paciente.");
    if (!formManualPAV.dataRadiologia) return alert("O critério radiológico (data) é obrigatório.");

    // Busca o paciente no estado atual
    const p = leitosConfig.find(l => l.id === formManualPAV.pacienteId);
    if (!p) return alert("Erro: Dados do paciente não encontrados.");

    // 💡 A MÁGICA ESTÁ AQUI: Extrai o leito limpíssimo (apenas o número/texto)
    const leitoLimpo = p.id.replace('bed_', '');

    // 🚨 BLOQUEIO DE SEGURANÇA: DATA DE INTUBAÇÃO OU TRAQUEOSTOMIA
    // Aceita TQT direta (mesma regra da varredura automática).
    const dataViaAerea = p.dataIntubacao || p.dataTraqueostomia;
    if (!dataViaAerea || String(dataViaAerea).trim() === '') {
      return alert("❌ Bloqueado: Este paciente não possui data de intubação nem de traqueostomia registrada. Não é possível calcular o tempo de VM.");
    }

    // Contagem de Sinais
    let sysCount = 0; let respCount = 0;
    let evidenciasSys = []; let evidenciasResp = []; let datas = [formManualPAV.dataRadiologia];

    if (formManualPAV.sysFebre && formManualPAV.dataFebre) { sysCount++; evidenciasSys.push(`Febre em ${formManualPAV.dataFebre.split('-').reverse().join('/')}`); datas.push(formManualPAV.dataFebre); }
    if (formManualPAV.sysLeuco && formManualPAV.dataLeuco) { sysCount++; evidenciasSys.push(`Alt. Leucócitos em ${formManualPAV.dataLeuco.split('-').reverse().join('/')}`); datas.push(formManualPAV.dataLeuco); }
    if (formManualPAV.sysSensorio && formManualPAV.dataSensorio) { sysCount++; evidenciasSys.push(`Alt. Sensório (≥70 anos) em ${formManualPAV.dataSensorio.split('-').reverse().join('/')}`); datas.push(formManualPAV.dataSensorio); }

    if (formManualPAV.respSecrecao && formManualPAV.detSecrecao && formManualPAV.dataSecrecao) { respCount++; evidenciasResp.push(`Alt. Secreção (${formManualPAV.detSecrecao}) em ${formManualPAV.dataSecrecao.split('-').reverse().join('/')}`); datas.push(formManualPAV.dataSecrecao); }
    if (formManualPAV.respTosse && formManualPAV.dataTosse) { respCount++; evidenciasResp.push(`Tosse/Dispneia/Taquipneia em ${formManualPAV.dataTosse.split('-').reverse().join('/')}`); datas.push(formManualPAV.dataTosse); }
    if (formManualPAV.respAusculta && formManualPAV.dataAusculta) { respCount++; evidenciasResp.push(`Novos Estertores em ${formManualPAV.dataAusculta.split('-').reverse().join('/')}`); datas.push(formManualPAV.dataAusculta); }
    if (formManualPAV.respTroca && formManualPAV.detTroca && formManualPAV.dataTroca) { respCount++; evidenciasResp.push(`Piora Troca Gasosa (${formManualPAV.detTroca}) em ${formManualPAV.dataTroca.split('-').reverse().join('/')}`); datas.push(formManualPAV.dataTroca); }

    const isMicro = formManualPAV.microCultura && formManualPAV.germeCultura && formManualPAV.dataCultura;
    if (isMicro) datas.push(formManualPAV.dataCultura);

    // Validação de Regra (Microbiológica vs Clínica)
    let aprovado = false;
    let justificativa = "";

    if (isMicro) {
      if (sysCount >= 1 || respCount >= 1) {
        aprovado = true;
        justificativa = "Critério Microbiológico Atendido: Cultura Positiva + 1 Sinal Clínico.";
      } else {
        return alert("Mesmo com cultura positiva, é exigido pelo menos 1 sinal clínico (sistêmico ou respiratório).");
      }
    } else {
      if (sysCount >= 1 && respCount >= 2) {
        aprovado = true;
        justificativa = "Critério Clínico Atendido: 1 Sinal Sistêmico + 2 Sinais Respiratórios.";
      } else {
        return alert("Para PAV Clínica (sem cultura), são exigidos: 1 Sinal Sistêmico E 2 Sinais Respiratórios.");
      }
    }

    // Calcula DOE (Data mais antiga preenchida)
    const timestamps = datas.filter(d => d).map(d => new Date(`${d}T12:00:00`).getTime());
    const dataEventoDOE = new Date(Math.min(...timestamps)).toISOString().split('T')[0];

    // Lógica de Bloqueio VM
    let dataIntStr = String(dataViaAerea).includes('/') ? String(dataViaAerea).split('/').reverse().join('-') : String(dataViaAerea);
    const dataInt = new Date(`${dataIntStr}T12:00:00`);
    const dataEvento = new Date(`${dataEventoDOE}T12:00:00`);
    const diffVM = Math.floor((dataEvento - dataInt) / (1000 * 60 * 60 * 24));
    
    // Verifica se a data de intubação é válida
    if (isNaN(dataInt.getTime())) return alert("❌ Erro: A data de intubação do paciente está em formato inválido.");

    if (diffVM < 2) {
      return alert(`❌ Bloqueado: O paciente foi intubado há apenas ${diffVM} dia(s). A definição de PAV exige que o paciente esteja em VM há pelo menos 2 dias (D3).`);
    }

    if (aprovado) {
      try {
        const mesRef = dataEventoDOE.slice(0, 7);
        const idAuditoria = `${p.cpf || p.id}_pav_${dataEventoDOE}`;
        
        await setDoc(doc(db, "auditorias_pav", idAuditoria), {
          id: idAuditoria, pacienteId: formManualPAV.pacienteId,
          nome: p.nome, leito: leitoLimpo, // Puxando nome do estado e o leito limpo
          mesReferencia: mesRef, dataSuspeita: dataEventoDOE, dataEventoDOE: dataEventoDOE,
          status: formManualPAV.ehImportada ? "Importada" : "Confirmado", 
          evidencias: {
            radiologia: `Sim (Manual) em ${formManualPAV.dataRadiologia.split('-').reverse().join('/')}`,
            sistemicos: evidenciasSys,
            respiratorios: evidenciasResp,
            microbiologia: isMicro ? `${formManualPAV.germeCultura} (Aspirado Traqueal > 10^6)` : "Não aplicado",
            justificativa: `INSERÇÃO MANUAL: ${justificativa}`
          },
          timestampCriacao: new Date().toISOString(),
          inseridoManualmente: true
        });

        alert("PAV registrada com sucesso!");
        setIsModalManualPAVOpen(false);
        carregarAuditoriasPAV();
      } catch (err) { console.error("Erro ao salvar:", err); alert("Erro ao salvar no banco."); }
    }
  };

  const salvarIPCSLManual = async () => {
    if (!formManualIPCSC.pacienteId) return alert("Selecione um paciente.");
    if (!formManualIPCSC.dataColeta) return alert("A data da coleta (D.O.E) é obrigatória.");
    if (!formManualIPCSC.dataInfeccao) return alert("A data da infecção é obrigatória.");
    if (!formManualIPCSC.germe) return alert("Preencha o microrganismo isolado.");

    // 1. Recupera o objeto do paciente completo
    const p = leitosConfig.find(l => l.id === formManualIPCSC.pacienteId);
    if (!p) return alert("Erro: Dados do paciente não encontrados.");

    // 💡 Extrai o leito limpíssimo
    const leitoLimpo = p.id.replace('bed_', '');

    let sysCount = 0;
    let evidenciasSys = [];

    if (formManualIPCSC.sysFebre && formManualIPCSC.dataFebre) { sysCount++; evidenciasSys.push(`Febre em ${formManualIPCSC.dataFebre.split('-').reverse().join('/')}`); }
    if (formManualIPCSC.sysCalafrios && formManualIPCSC.dataCalafrios) { sysCount++; evidenciasSys.push(`Calafrios em ${formManualIPCSC.dataCalafrios.split('-').reverse().join('/')}`); }
    if (formManualIPCSC.sysHipotensao && formManualIPCSC.dataHipotensao) { sysCount++; evidenciasSys.push(`Hipotensão / DVA em ${formManualIPCSC.dataHipotensao.split('-').reverse().join('/')}`); }

    // VALIDAÇÃO ANVISA — agora INFORMATIVA (a validação final é do auditor)
    let justificativa = "";
    if (formManualIPCSC.tipoGerme === 'patogeno') {
      justificativa = "Critério 1: Patógeno reconhecido isolado em hemocultura.";
    } else {
      justificativa = formManualIPCSC.multiplasAmostras
        ? (sysCount > 0
            ? "Critério 2/3: Comensal em múltiplas amostras + Sinal Clínico Sistêmico associado."
            : "Comensal em múltiplas amostras, sem sinal clínico registrado (validação manual do auditor).")
        : "Comensal sem múltiplas amostras marcadas (validação manual do auditor).";
    }

    try {
      // Associação com dispositivo (INFORMATIVA — não bloqueia mais)
      const dataColeta = new Date(`${formManualIPCSC.dataColeta}T12:00:00`);
      const calcularDias = (dataStr, dataRetiradaStr) => {
        if (!dataStr) return -99;
        const d = new Date(`${dataStr.split('/').reverse().join('-')}T12:00:00`);
        const diff = Math.floor((dataColeta - d) / (1000 * 60 * 60 * 24));
        if (dataRetiradaStr) {
          const dRet = new Date(`${dataRetiradaStr.split('/').reverse().join('-')}T12:00:00`);
          const diffRet = Math.floor((dataColeta - dRet) / (1000 * 60 * 60 * 24));
          if (diffRet > 1) return -99;
        }
        return diff;
      };
      const diffCVC = calcularDias(p.enfermagem?.cvcData, p.enfermagem?.cvcRetiradaData);
      const diffShiley = calcularDias(p.enfermagem?.shileyData, p.enfermagem?.shileyRetiradaData);
      const associadoDispositivo = (diffCVC >= 2) || (diffShiley >= 2);

      const dataEventoDOE = formManualIPCSC.dataColeta;
      const dataInfeccao = formManualIPCSC.dataInfeccao;
      const mesRef = dataInfeccao.slice(0, 7); // mês de referência = mês da data da infecção
      const idAuditoria = `${p.cpf || p.id}_ipcsc_${dataEventoDOE}`;

      await setDoc(doc(db, "auditorias_ipcsl", idAuditoria), {
        id: idAuditoria, pacienteId: formManualIPCSC.pacienteId,
        nome: p.nome, leito: leitoLimpo,
        mesReferencia: mesRef, dataSuspeita: dataEventoDOE, dataEventoDOE: dataEventoDOE,
        dataInfeccao: dataInfeccao,
        status: formManualIPCSC.ehImportada ? "Importada" : "IPCSL",
        evidencias: {
          microbiologia: `${formManualIPCSC.germe} (${formManualIPCSC.tipoGerme === 'patogeno' ? 'Patógeno Reconhecido' : 'Comensal em amostras múltiplas'})`,
          sistemicos: evidenciasSys.length > 0 ? evidenciasSys : ['Critério Clínico dispensado (Patógeno Reconhecido)'],
          dispositivo: associadoDispositivo
            ? `CVC/Shiley: Associação confirmada (D${Math.max(diffCVC, diffShiley) + 1} no momento da coleta)`
            : "CVC/Shiley: Sem associação confirmada (validação manual do auditor)",
          justificativa: `INSERÇÃO MANUAL: ${justificativa}`
        },
        timestampCriacao: new Date().toISOString(),
        inseridoManualmente: true
      });

      alert("IPCSL registrada com sucesso!");
      setIsModalManualIPCSLOpen(false);
      carregarAuditoriasIPCSL();
    } catch (err) { console.error("Erro ao salvar:", err); alert("Erro ao salvar no banco."); }
  };

  // Validação visual do lançamento manual
  const camposObrigatoriosManual = formManualIPCSC.pacienteId && formManualIPCSC.dataColeta && formManualIPCSC.dataInfeccao && formManualIPCSC.germe;
  const comensalSemSinal = formManualIPCSC.tipoGerme === 'comensal' && !formManualIPCSC.sysFebre && !formManualIPCSC.sysCalafrios && !formManualIPCSC.sysHipotensao;
  const comensalSemMultiplas = formManualIPCSC.tipoGerme === 'comensal' && !formManualIPCSC.multiplasAmostras;

  const salvarITUManual = async () => {
    if (!formManualITU.pacienteId) return alert("Selecione um paciente.");
    if (!formManualITU.dataColeta) return alert("A data da coleta é obrigatória.");
    if (!formManualITU.germe) return alert("Preencha o microrganismo.");
    
    if (Number(formManualITU.ufc) < 100000) return alert("ITU exige Contagem ≥ 10⁵ UFC/mL.");
    if (Number(formManualITU.qtdEspecies) > 2) return alert("ITU não admite mais de 2 espécies (contaminação).");
    
    let sysCount = 0;
    let evidenciasSys = [];

    if (formManualITU.sysFebre && formManualITU.dataFebre) { sysCount++; evidenciasSys.push(`Febre/Calafrios em ${formManualITU.dataFebre.split('-').reverse().join('/')}`); }
    if (formManualITU.sysDisuria && formManualITU.dataDisuria) { sysCount++; evidenciasSys.push(`Disúria ou Urgência em ${formManualITU.dataDisuria.split('-').reverse().join('/')}`); }
    if (formManualITU.sysDorSupra && formManualITU.dataDorSupra) { sysCount++; evidenciasSys.push(`Dor Suprapúbica em ${formManualITU.dataDorSupra.split('-').reverse().join('/')}`); }
    if (formManualITU.sysGiordano && formManualITU.dataGiordano) { sysCount++; evidenciasSys.push(`Giordano Positivo (Dor Lombar) em ${formManualITU.dataGiordano.split('-').reverse().join('/')}`); }

    if (sysCount === 0) return alert("É obrigatório preencher pelo menos 1 sinal clínico sistêmico (Febre, Disúria, Dor Suprapúbica ou Giordano).");

    const p = leitosConfig.find(l => l.id === formManualITU.pacienteId);
    if (!p) return alert("Erro: Dados do paciente não encontrados.");

    // 💡 Extrai o leito limpíssimo
    const leitoLimpo = p.id.replace('bed_', '');

    if (!p.enfermagem?.svdData) return alert("❌ Bloqueado: Não há registro de SVD para este paciente.");
    
    const dataColeta = new Date(`${formManualITU.dataColeta}T12:00:00`);
    let dSvdStr = p.enfermagem.svdData.includes('/') ? p.enfermagem.svdData.split('/').reverse().join('-') : p.enfermagem.svdData;
    const dSvd = new Date(`${dSvdStr}T12:00:00`);
    const diffSVD = Math.floor((dataColeta - dSvd) / (1000 * 60 * 60 * 24));
    
    if (diffSVD < 2) return alert(`❌ Bloqueado: SVD inserida há apenas ${diffSVD} dia(s). ITU-AC exige > 2 dias.`);

    try {
      const mesRef = formManualITU.dataColeta.slice(0, 7);
      const idAuditoria = `${p.cpf || p.id}_itu_${dataEventoDOE}`;
      
      await setDoc(doc(db, "auditorias_itu", idAuditoria), {
        id: idAuditoria, pacienteId: formManualITU.pacienteId,
        nome: p.nome, leito: leitoLimpo, // Puxando nome do estado e o leito limpo
        mesReferencia: mesRef, dataSuspeita: formManualITU.dataColeta, dataEventoDOE: formManualITU.dataColeta,
        status: formManualITU.ehImportada ? "Importada" : "Confirmado",
        evidencias: {
          microbiologia: `${formManualITU.germe} (${formManualITU.ufc} UFC/mL)`,
          sistemicos: evidenciasSys,
          dispositivo: `SVD inserida em ${p.enfermagem.svdData} (D${diffSVD + 1} no dia da coleta)`,
          justificativa: "INSERÇÃO MANUAL: Critério ANVISA atendido."
        },
        timestampCriacao: new Date().toISOString(),
        inseridoManualmente: true
      });

      alert("ITU-AC registrada com sucesso!");
      setIsModalManualITUOpen(false);
      carregarAuditoriasITU();
    } catch (err) { console.error("Erro:", err); alert("Erro ao salvar no banco."); }
  };

  const gerarDadosRelatorioMensal = async (mesAno) => {
  // Ex: mesAno = "2026-05"
  try {
    const [ano, mes] = mesAno.split('-');
    
    // 1. Pega os Denominadores (Censo)
    const censoRef = collection(db, "censo_diario");
    const qCenso = query(censoRef, where("data", ">=", `${mesAno}-01`), where("data", "<=", `${mesAno}-31`));
    const snapCenso = await getDocs(qCenso);
    
    let totais = { vm: 0, cvc: 0, svd: 0, pacientesDia: 0 };
    snapCenso.forEach(d => {
        const c = d.data();
        totais.vm += (c.pacientesEmVM || 0);
        totais.cvc += (c.pacientesComCVC || 0);
        totais.svd += (c.pacientesComSVD || 0);
        totais.pacientesDia += (c.totalLeitosOcupados || 0);
    });

    // 2. Pega as Infecções Confirmadas
    const auditorias = ["auditorias_pav", "auditorias_ipcsl", "auditorias_itu"];
    let casos = { pav: 0, ipcsc: 0, itu: 0 };
    let perfilMicrobiologico = []; // Aqui guardaremos a resistência

  for (const colecao of auditorias) {
    const statusFilter = colecao === "auditorias_ipcsl" ? "IPCSL" : "Confirmado";
    const qAud = colecao === "auditorias_ipcsl"
      ? query(collection(db, colecao), where("status", "==", statusFilter))
      : query(collection(db, colecao), where("mesReferencia", "==", mesAno), where("status", "==", statusFilter));
    const snap = await getDocs(qAud);

    snap.forEach(d => {
      const docData = d.data();
      // IPCSL: atribui pelo MÊS DA INFECÇÃO (fallback: coleta)
      if (colecao === "auditorias_ipcsl") {
        const mesEf = docData.mesInfeccao
          || (docData.dataInfeccao ? String(docData.dataInfeccao).slice(0, 7) : null)
          || docData.mesReferencia || '';
        if (mesEf !== mesAno) return;
      }
      if (colecao === "auditorias_pav") casos.pav++;
      if (colecao === "auditorias_ipcsl") casos.ipcsc++;
      if (colecao === "auditorias_itu") casos.itu++;

      if (docData.evidencias?.microbiologia) {
        perfilMicrobiologico.push({ origem: colecao, detalhe: docData.evidencias.microbiologia });
      }
    });
  }

    return {
        totais,
        taxas: {
            pav: totais.vm > 0 ? (casos.pav / totais.vm) * 1000 : 0,
            ipcsc: totais.cvc > 0 ? (casos.ipcsc / totais.cvc) * 1000 : 0,
            itu: totais.svd > 0 ? (casos.itu / totais.svd) * 1000 : 0
        },
        perfilMicrobiologico
    };
  } catch (err) {
    console.error("Erro ao processar relatório:", err);
  }
};

  // 1. Função para carregar a coleção imortal
  const carregarAuditoriasPAV = async () => {
    if (!db) return;
    try {
      const querySnapshot = await getDocs(collection(db, "auditorias_pav"));
      const lista = [];
      querySnapshot.forEach((doc) => {
        lista.push({ firebaseId: doc.id, ...doc.data() });
      });
      // Ordena do mais recente para o mais antigo
      lista.sort((a, b) => new Date(b.dataSuspeita) - new Date(a.dataSuspeita));
      setAuditoriasPAV(lista);
    } catch (err) {
      console.error("Erro ao carregar auditorias PAV:", err);
    }
  };

  // 2. Função para o Gestor bater o martelo (Confirmar ou Descartar)
  const atualizarStatusPAV = async (idDocumento, novoStatus) => {
    if (!db) return;
    try {
      // Atualiza o documento no Firebase (Apenas o campo status)
      await setDoc(doc(db, "auditorias_pav", idDocumento), { 
        status: novoStatus,
        dataAuditoria: new Date().toISOString()
      }, { merge: true });
      
      // Atualiza a tela instantaneamente
      setAuditoriasPAV(prev => prev.map(a => a.firebaseId === idDocumento ? { ...a, status: novoStatus } : a));
      setModalAuditoriaPAV(null);
      alert(`✅ Caso classificado como: ${novoStatus}`);
    } catch (err) {
      console.error("Erro ao atualizar PAV:", err);
      alert("Falha ao salvar a decisão.");
    }
  };

  // 3. Função para o Gestor rodar o robô manualmente com Regra ANVISA (DOE e Janela de Infecção)
  const forcarVarreduraManualPAV = async () => {
    if (!db) return alert("Banco de dados não conectado.");
    
    try {
      console.log("🕵️ FORÇANDO VARREDURA MANUAL DE PAV COM JANELA DE INFECÇÃO E D.O.E...");
      const snapshot = await getDocs(collection(db, "leitos_uti"));
      const pacientesAtivos = [];
      
      snapshot.forEach((doc) => {
        const data = doc.data();
        if (data.nome && data.nome.trim() !== '') {
          pacientesAtivos.push({ id: doc.id, leito: doc.id.replace('bed_', ''), ...data });
        }
      });

      // ========================================================
      // MOTOR DE TEMPO: JANELA DE INFECÇÃO (D0 a D-3)
      // ========================================================
      const hoje = new Date();
      const tzOffset = hoje.getTimezoneOffset() * 60000;
      const dataLocal = new Date(hoje.getTime() - tzOffset);

      const datasJanela = [];
      for (let i = 0; i <= 3; i++) {
        const d = new Date(dataLocal.getTime() - i * 86400000);
        datasJanela.push(d.toISOString().split('T')[0]); // Ex: 2026-05-14
      }
      
      const d0 = datasJanela[0];
      const mesCorrente = d0.slice(0, 7);
      
      const datasBR = datasJanela.map(d => d.split('-').reverse().join('/'));
      const datasBRCurtas = datasBR.map(d => d.substring(0, 5));

      let novosCasos = 0;

      for (const p of pacientesAtivos) {
        // Agora aceita tanto a data da Intubação quanto de uma TQT direta
        let dataIntStr = p.dataIntubacao || p.dataTraqueostomia; 
        if (!dataIntStr) continue;
        
        if (dataIntStr.includes('/')) dataIntStr = dataIntStr.split('/').reverse().join('-');
        const dataInt = new Date(`${dataIntStr}T12:00:00`);

        // GATILHO RADIOLÓGICO: Infiltrado Novo no D0
        const radPositivo = p.medical?.novoInfiltrado === 'sim' || p.novoInfiltrado === 'sim';
        if (!radPositivo) continue; 

        let sisPositivo = false;
        let sisEvidencias = [];
        let respCount = 0;
        let respEvidencias = [];
        
        let datasEventosEncontrados = [d0]; 

        // ==================================
        // 1. SINAIS SISTÊMICOS NA JANELA (Leucócitos e Febre)
        // ==================================
        if (p.examHistory) {
          Object.keys(p.examHistory).forEach(dt => {
            if (datasJanela.includes(dt) || datasBR.includes(dt) || datasBRCurtas.includes(dt)) {
              const leucoStr = p.examHistory[dt]?.["Leucócitos"];
              if (leucoStr) {
                const leuco = parseFloat(leucoStr.toString().replace(/\./g, '').replace(',', '.'));
                if (leuco < 4000 || leuco > 12000) {
                  sisPositivo = true;
                  sisEvidencias.push(`Leucócitos (${leuco}) aferidos em ${dt}`);
                  
                  let dtNorm = dt;
                  if (dt.includes('/')) dtNorm = dt.split('/').reverse().join('-');
                  if (dtNorm.length === 5) dtNorm = `${d0.split('-')[0]}-${dtNorm}`;
                  datasEventosEncontrados.push(dtNorm);
                }
              }
            }
          });
        }

        // --- NOVA VARREDURA DE FEBRE ESTRUTURADA E COM DATA ---
        const varrerFebreBH = (blocoBh) => {
            if (!blocoBh || !blocoBh.date || !blocoBh.vitals) return;
            const dataRefUS = blocoBh.date;
            const dataRefBR = dataRefUS.split('-').reverse().join('/');
            
            // Só computa se a febre ocorreu dentro da Janela de 4 dias
            if (datasJanela.includes(dataRefUS)) {
                Object.keys(blocoBh.vitals).forEach(hora => {
                    const tempValue = blocoBh.vitals[hora]["Temp (ºC)"];
                    if (tempValue) {
                        const tempNum = Number(String(tempValue).replace(',', '.'));
                        if (tempNum >= 38.0 || tempNum <= 36.0) { // Febre ou Hipotermia
                            sisPositivo = true;
                            const msg = `Temperatura (${tempNum} ºC) registrada em ${dataRefBR} às ${hora}`;
                            if (!sisEvidencias.includes(msg)) {
                                sisEvidencias.push(msg);
                                datasEventosEncontrados.push(dataRefUS);
                            }
                        }
                    }
                });
            }
        };

        if (p.bh) varrerFebreBH(p.bh);
        if (p.historico_bh && Array.isArray(p.historico_bh)) p.historico_bh.forEach(varrerFebreBH);
        // ------------------------------------------------------

        // ==================================
        // 2. SINAIS RESPIRATÓRIOS NA JANELA
        // ==================================
        const asp = p.physio?.secrecaoAspecto?.toLowerCase() || "";
        const col = p.physio?.secrecaoColoracao?.toLowerCase() || "";
        const qtd = p.physio?.secrecaoQtd?.toLowerCase() || "";
        
        if (asp.includes('espessa') || col.includes('purulenta') || col.includes('esverdeada') || qtd.includes('moderada') || qtd.includes('abundante')) {
          respCount++;
          respEvidencias.push(`Secreção anormal (${asp}/${col}/${qtd}) avaliada em ${datasBR[0]}`);
          datasEventosEncontrados.push(d0);
        }

        if (p.gasometriaHistory) {
          let menorPF = 999;
          let dataMenorPF = "";
          
          Object.keys(p.gasometriaHistory).forEach(colGaso => {
            const isRecente = datasJanela.some(d => colGaso.includes(d)) || datasBR.some(d => colGaso.includes(d)) || datasBRCurtas.some(d => colGaso.includes(d));
            
            if (isRecente) {
              const pf = parseFloat(p.gasometriaHistory[colGaso]?.["P/F"]);
              if (pf && pf <= 240 && pf < menorPF) {
                menorPF = pf;
                dataMenorPF = colGaso;
              }
            }
          });
          
          if (menorPF <= 240) {
            respCount++;
            respEvidencias.push(`Relação P/F baixa (${menorPF}) colhida em ${dataMenorPF}`);
            let dataGasoNorm = d0;
            datasJanela.forEach(dj => { if (dataMenorPF.includes(dj)) dataGasoNorm = dj; });
            datasBR.forEach(dbr => { if (dataMenorPF.includes(dbr)) dataGasoNorm = dbr.split('/').reverse().join('-'); });
            datasEventosEncontrados.push(dataGasoNorm);
          }
        }

        // ==================================
        // 3. DETERMINAÇÃO DA D.O.E. E CRUZAMENTO COM TEMPO DE VM
        // ==================================
        if (sisPositivo && respCount >= 2) {
          
          const timestamps = datasEventosEncontrados.map(d => new Date(`${d}T12:00:00`).getTime()).filter(n => !isNaN(n));
          const dataEventoDOE = new Date(Math.min(...timestamps));
          const dataEventoFormatada = dataEventoDOE.toISOString().split('T')[0];

          // Subtração de datas (Dia do Evento - Dia da Intubação)
          const diffVMnaDOE = Math.floor((dataEventoDOE - dataInt) / (1000 * 60 * 60 * 24));
          let atendeCriterioVM = diffVMnaDOE >= 2;

          if (atendeCriterioVM && p.dataExtubacao) {
            let dataExtStr = p.dataExtubacao;
            if (dataExtStr.includes('/')) dataExtStr = dataExtStr.split('/').reverse().join('-');
            const diffExtDOE = Math.floor((dataEventoDOE - new Date(`${dataExtStr}T12:00:00`)) / (1000 * 60 * 60 * 24));
            if (diffExtDOE > 1) atendeCriterioVM = false; 
          }

          if (atendeCriterioVM) {
            const idAuditoria = `${p.cpf || p.id}_pav_${dataEventoFormatada}`;
            const docAuditoriaRef = doc(db, "auditorias_pav", idAuditoria);
            const audDoc = await getDocs(query(collection(db, "auditorias_pav"), where("id", "==", idAuditoria)));
            
            if (audDoc.empty) {
              await setDoc(docAuditoriaRef, {
                id: idAuditoria,
                pacienteId: p.id,
                cpf: p.cpf || "000.000.000-00",
                nome: p.nome,
                leito: p.leito,
                mesReferencia: mesCorrente,
                dataSuspeita: d0,
                dataEventoDOE: dataEventoFormatada,
                status: "Suspeito",
                evidencias: {
                  radiologia: `Sim (Novo infiltrado / Progressão) avaliado em ${datasBR[0]}`,
                  sistemicos: sisEvidencias,
                  respiratorios: respEvidencias,
                  justificativa: `D.O.E da Infecção: ${dataEventoFormatada.split('-').reverse().join('/')} (Paciente já estava no D${diffVMnaDOE >= 0 ? diffVMnaDOE + 1 : '?'} de VM).`
                },
                timestampCriacao: new Date().toISOString()
              });
              novosCasos++;
            }
          }
        }
      }

      if (novosCasos > 0) {
        alert(`🚨 Varredura concluída! ${novosCasos} novos casos suspeitos de PAV capturados com sucesso.`);
      } else {
        alert("Varredura concluída. Nenhum novo caso preencheu todos os critérios simultâneos (Rx + Sis + Resp) na janela de 4 dias.");
      }
      
      carregarAuditoriasPAV();

    } catch (err) {
      console.error("Erro ao forçar varredura:", err);
      alert("Falha ao varrer os prontuários da UTI.");
    }
  };

  // ========================================================
  // MOTOR DE GRAVAÇÃO: INDICADORES GLOBAIS DA CCIH
  // ========================================================
  const salvarIndicadorGlobal = async (mesReferencia, tipoDado, payload) => {
    // Verifica se o db do Firebase está conectado nesta tela
    if (!db) {
       console.error("Firebase 'db' não encontrado no GestorDashboard.");
       return;
    }

    try {
      const docId = `mes_${mesReferencia}`;
      
      const updateData = {};
      updateData[tipoDado] = payload;

      await setDoc(doc(db, "indicadores_ccih", docId), updateData, { merge: true });
      
      console.log(`[CCIH AUDITORIA]: Indicador ${tipoDado} salvo no mês ${mesReferencia}`);
    } catch (err) { 
      console.error("Erro fatal ao salvar indicador CCIH:", err);
      alert("Aviso: Ocorreu um erro ao gravar o indicador global na nuvem.");
    }
  };

  // ========================================================
  // MOTOR DE GRAVAÇÃO: CLASSIFICAÇÃO IRAS NO PRONTUÁRIO
  // ========================================================
  const classificarCulturaIRAS = async (pacienteId, leito, culturaId, novaClassificacao) => {
    if (!db) return;
    try {
      // 1. Atualiza na coleção IMORTAL da CCIH (Para nunca sumir após a alta)
      await setDoc(doc(db, "culturas_globais", culturaId), { irasAssociada: novaClassificacao }, { merge: true });

      // 2. Tenta atualizar no Prontuário da UTI (Se o paciente ainda estiver internado no momento)
      const paciente = listaCenso.find(p => p.id === pacienteId || p.leito === leito);
      if (paciente && paciente.culturas && paciente.culturas.lista) {
        const culturasAtualizadas = paciente.culturas.lista.map(c => 
          c.id === culturaId ? { ...c, irasAssociada: novaClassificacao } : c
        );

        const pacienteAtualizado = JSON.parse(JSON.stringify(paciente));
        pacienteAtualizado.culturas.lista = culturasAtualizadas;

        let idBruto = pacienteAtualizado.id !== undefined ? pacienteAtualizado.id : pacienteAtualizado.leito;
        const apenasNumero = String(idBruto).replace(/bed_/g, "");
        let numeroFinal = apenasNumero === "0" ? "1" : apenasNumero;
        const docId = `bed_${numeroFinal}`;

        // Salva a etiqueta no prontuário do médico ver na beira do leito
        await setDoc(doc(db, "leitos_uti", docId), pacienteAtualizado, { merge: true });
      }
      
      console.log(`[CCIH]: Cultura classificada como ${novaClassificacao} com sucesso.`);
      carregarCulturasGlobais();
    } catch (err) {
      console.error("Erro ao salvar classificação IRAS:", err);
      alert("Falha ao sincronizar com o banco de dados.");
    }
  };

  const carregarDadosCCIH = async () => {
    if (!db) return;
    try {
      // Puxa os dados simples, sem pedir para o Firebase organizar (burlar a exigência de índice)
      const querySnapshot = await getDocs(collection(db, "indicadores_ccih"));
      let dados = [];
      
      querySnapshot.forEach((doc) => {
        const mesAno = doc.id.replace('mes_', '');
        const [ano, mes] = mesAno.split('-');
        const mesesNomes = ["Jan", "Fev", "Mar", "Abr", "Mai", "Jun", "Jul", "Ago", "Set", "Out", "Nov", "Dez"];
        const labelFormatado = `${mesesNomes[parseInt(mes) - 1]}/${ano.slice(2)}`;
        
        dados.push({
          id: doc.id,
          mesLabel: labelFormatado,
          ...doc.data()
        });
      });
      
      // Organiza do mês mais novo para o mais velho via Javascript
      dados.sort((a, b) => b.id.localeCompare(a.id));
      
      // Pega apenas os últimos 6 meses e inverte para o gráfico desenhar da esquerda (passado) pra direita (presente)
      setHistoricoCCIH(dados.slice(0, 6).reverse());
      
    } catch (err) {
      console.error("Erro ao carregar indicadores:", err);
    }
  };

  // ─────────────────────────────────────────────
  // 🔍 JANELA EPIDEMIOLÓGICA IPCS (montada no modal)
  // ─────────────────────────────────────────────
  const [dadosJanelaIPCS, setDadosJanelaIPCS] = useState(null);

  useEffect(() => {
    if (!modalAuditoriaIPCSL || !db) { setDadosJanelaIPCS(null); return; }
    let cancelado = false;

    const calcularJanela = async () => {
      try {
        const aud = modalAuditoriaIPCSL;
        const dColeta = aud.dataEventoDOE || aud.dataSuspeita;
        if (!dColeta) return;

        // Fallback de tipoCriterio para auditorias antigas (sem o campo)
        let tipo = aud.tipoCriterio;
        if (!tipo) {
          const strMic = String(aud.evidencias?.microbiologia || '').toLowerCase();
          tipo = strMic.includes('comensal') ? 'comensal' : 'patogeno';
        }

        // Paciente (enfermagem CVC/Shiley + BH/histórico)
        let paciente = null;
        if (aud.pacienteId) {
          const snapPac = await getDoc(doc(db, "leitos_uti", aud.pacienteId));
          if (snapPac.exists()) paciente = snapPac.data();
        }

        const norm = (s) => (s && s.includes('/') ? s.split('/').reverse().join('-') : s);
        // Monta a lista ordenada de períodos (histórico + período atual) de um dispositivo
        const periodosDispositivo = (historico, dataIni, dataFim) => {
          const periodos = [];
          (historico || []).forEach(p => {
            const ini = norm(p.inicio);
            const fim = norm(p.fim);
            if (ini) periodos.push({ ini, fim });
          });
          if (dataIni) periodos.push({ ini: norm(dataIni), fim: dataFim ? norm(dataFim) : null });
          periodos.sort((a, b) => a.ini.localeCompare(b.ini));
          return periodos;
        };

        // Para um dia (iso): diz se o dispositivo estava presente e em qual D ele está,
        // retrocedendo pelo histórico enquanto não houver dia inteiro sem o dispositivo
        const usoDispositivo = (periodos, iso) => {
          let idx = -1;
          periodos.forEach((p, i) => {
            if (iso >= p.ini && (!p.fim || iso <= p.fim)) idx = i;
          });
          if (idx === -1) return { presente: false, dia: null };

          // Caminha para trás enquanto não houver "dia inteiro sem dispositivo" entre períodos
          let start = periodos[idx].ini;
          let k = idx;
          while (k > 0) {
            const prev = periodos[k - 1];
            const cur = periodos[k];
            if (prev.fim) {
              const diff = (new Date(`${cur.ini}T12:00:00`) - new Date(`${prev.fim}T12:00:00`)) / 86400000;
              if (diff <= 1) { start = prev.ini; k--; } else break;
            } else break;
          }
          const dia = Math.floor((new Date(`${iso}T12:00:00`) - new Date(`${start}T12:00:00`)) / 86400000) + 1;
          return { presente: true, dia };
        };        
        const cvcIni = norm(paciente?.enfermagem?.cvcData);
        const cvcFim = norm(paciente?.enfermagem?.cvcRetiradaData);
        const shiIni = norm(paciente?.enfermagem?.shileyData);
        const shiFim = norm(paciente?.enfermagem?.shileyRetiradaData);
        // Períodos completos (histórico + atual) para a janela
        const cvcPeriodos = periodosDispositivo(paciente?.enfermagem?.historicoPeriodoCVC, paciente?.enfermagem?.cvcData, paciente?.enfermagem?.cvcRetiradaData);
        const shiPeriodos = periodosDispositivo(paciente?.enfermagem?.historicoPeriodoShiley, paciente?.enfermagem?.shileyData, paciente?.enfermagem?.shileyRetiradaData);
        const dataInternacaoISO = norm(paciente?.dataInternacao);        

        const dataColetaISO = norm(dColeta);
        const central = new Date(`${dataColetaISO}T12:00:00`);
        const paraISO = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

        // D-5 a D+5 (destaque: D-3 a D+3 = janela epidemiológica)
        const linhas = [];
        for (let off = -5; off <= 5; off++) {
          const iso = paraISO(new Date(central.getTime() + off * 86400000));
          const naJanela = off >= -3 && off <= 3;

          // COLUNA ACESSO CENTRAL (CVC e Shiley — 2 tipos, considerando histórico)
          const usoCvc = usoDispositivo(cvcPeriodos, iso);
          const usoShi = usoDispositivo(shiPeriodos, iso);
          const acesso = [];
          if (usoCvc.presente) acesso.push('CVC');
          if (usoShi.presente) acesso.push('Shiley');

          // COLUNA CRITÉRIO
          let criterio = null;
          if (tipo === 'patogeno' && off === 0) criterio = 'Hemocultura +';
          {
            // Sinais clínicos: varre BH/histórico do dia (febre ≥38, PAS ≤90, DVA, calafrios)
            // para TODOS os tipos — visibilidade na auditoria (só é obrigatório p/ comensal na classificação)
            const blocos = [];
            if (paciente?.bh && paciente.bh.date === iso) blocos.push(paciente.bh);
            if (Array.isArray(paciente?.historico_bh)) {
              paciente.historico_bh.forEach((b) => { if (b && b.date === iso) blocos.push(b); });
            }
            const achados = [];
            for (const bloco of blocos) {
              if (!bloco) continue;
              // 📌 CALAFRIOS: campo novo definido — blocoBh.calafrios (boolean)
              if (bloco.calafrios === true) achados.push('Calafrios');
              if (!bloco.vitals) continue;
              Object.keys(bloco.vitals).forEach((hora) => {
                const v = bloco.vitals[hora];
                const t = Number(String(v?.["Temp (ºC)"] ?? '').replace(',', '.'));
                if (t >= 38) achados.push(`Febre ${t.toFixed(1).replace('.', ',')}`);
                const pas = Number(String(v?.["PAS"] ?? '').replace(',', '.'));
                if (pas && pas <= 90) achados.push(`PAS ${pas}`);
                const nora = Number(String(v?.["Noradrenalina"] ?? '').replace(',', '.'));
                if (nora > 0) achados.push('DVA');
              });
            }
            if (achados.length) {
              const sinais = [...new Set(achados)].join(' · ');
              criterio = criterio ? `${criterio} · ${sinais}` : sinais;
            }
          }

          // 📅 DIA DE INTERNAÇÃO (D1, D2...) — baseado em dataInternacao
          let diaInternacao = null;
          if (dataInternacaoISO) {
            const dInt = new Date(`${dataInternacaoISO}T12:00:00`);
            const diffInt = Math.floor((new Date(`${iso}T12:00:00`) - dInt) / 86400000);
            if (diffInt >= 0) diaInternacao = diffInt + 1;
          }

          // 📅 DIA DO CATETER (D1, D2...) — por tipo de acesso, com uso contínuo pelo histórico
          const diaAcesso = [];
          if (usoCvc.presente) diaAcesso.push({ tipo: 'CVC', dia: usoCvc.dia });
          if (usoShi.presente) diaAcesso.push({ tipo: 'Shiley', dia: usoShi.dia });

          linhas.push({ data: iso, naJanela, acesso: acesso.join(' + ') || null, diaAcesso, diaInternacao, criterio });
        }

        // DATA DA INFECÇÃO
        let dataInfeccao = null;
        if (tipo === 'patogeno') {
          dataInfeccao = dataColetaISO; // dia da coleta
        } else {
          const primeiro = linhas.find((l) => l.naJanela && l.criterio); // 1º dado na janela
          dataInfeccao = primeiro ? primeiro.data : null;
        }

        if (!cancelado) {
          setDadosJanelaIPCS({ linhas, dataColetaISO, dataInfeccao, tipo, cvcFim, shiFim });
          setDataInfeccaoEditavel(aud.dataInfeccao || dataInfeccao || "");

          // ⚖️ SUGESTÃO AUTOMÁTICA DE CLASSIFICAÇÃO (cruzamento dos critérios IPCS)
          const linhaD0 = linhas.find(l => l.data === dataColetaISO);
          const diaInternacaoD0 = linhaD0?.diaInternacao ?? null;
          const acessoD0 = linhaD0?.diaAcesso || [];

          // Cateter em uso há >= 3 dias no D0  OU  retirado no dia anterior (dia seguinte à retirada)
          const cateterD3 = acessoD0.some(a => a.dia >= 3);
          const diaAntes = paraISO(new Date(central.getTime() - 86400000));
          const retiradaDiaAnterior = (cvcFim && cvcFim === diaAntes) || (shiFim && shiFim === diaAntes);
          const cateterOK = cateterD3 || retiradaDiaAnterior;

          // Sinais clínicos: febvre/PAS≤90/DVA/calafrios dentro da janela — exigidos SOMENTE p/ comensal
          const sinaisClinicos = linhas.some(l => l.naJanela && l.criterio && /(Febre|PAS|DVA|Calafrios)/.test(l.criterio));
          const clinicoOK = tipo === 'patogeno' || sinaisClinicos;

          let sugestao;
          if (!clinicoOK) {
            sugestao = 'Descartado'; // ex.: comensal 2+ sem sinais clínicos na janela
          } else if (diaInternacaoD0 !== null && diaInternacaoD0 <= 2) {
            sugestao = cateterOK ? 'Importada' : 'NaoRelacionada';
          } else {
            sugestao = cateterOK ? 'IPCSL' : 'NaoRelacionada';
          }
          setStatusSelecionado(sugestao);
        }
      } catch (err) {
        console.error("Erro ao montar janela IPCS:", err);
      }
    };

    calcularJanela();
    return () => { cancelado = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [modalAuditoriaIPCSL?.firebaseId]);

  const carregarAuditoriasIPCSL = async () => {
    if (!db) return;
    try {
      const querySnapshot = await getDocs(collection(db, "auditorias_ipcsl"));
      const lista = [];
      querySnapshot.forEach((doc) => lista.push({ firebaseId: doc.id, ...doc.data() }));
      lista.sort((a, b) => new Date(b.dataSuspeita) - new Date(a.dataSuspeita));
      setAuditoriasIPCSC(lista);
    } catch (err) { console.error("Erro ao carregar IPCS-C:", err); }
  };

  const atualizarStatusIPCSC = async (idDocumento, novoStatus) => {
    if (!db) return;
    try {
      await setDoc(doc(db, "auditorias_ipcsl", idDocumento), { status: novoStatus, dataAuditoria: new Date().toISOString() }, { merge: true });
      setAuditoriasIPCSC(prev => prev.map(a => a.firebaseId === idDocumento ? { ...a, status: novoStatus } : a));
      setmodalAuditoriaIPCSL(null);
      alert(`✅ Caso IPCS-C classificado como: ${novoStatus}`);
    } catch (err) { alert("Falha ao salvar a decisão."); }
  };

  const salvarDataInfeccao = async (idDocumento) => {
    if (!db) return;
    if (!dataInfeccaoEditavel) { alert("Selecione uma data para a infecção."); return; }
    try {
      await setDoc(doc(db, "auditorias_ipcsl", idDocumento), {
        dataInfeccao: dataInfeccaoEditavel,
        mesInfeccao: dataInfeccaoEditavel.slice(0, 7),   // NOVO
        dataInfeccaoManual: true,
        dataInfeccaoAtualizadaEm: new Date().toISOString()
      }, { merge: true });
      setmodalAuditoriaIPCSL(prev => prev ? { ...prev, dataInfeccao: dataInfeccaoEditavel } : prev);
      alert("✅ Data da infecção salva.");
    } catch (err) {
      alert("Falha ao salvar a data da infecção.");
      console.error(err);
    }
  };

  // Busca as culturas imortais no banco de dados
  const carregarCulturasGlobais = async () => {
    if (!db) return;
    try {
      const querySnapshot = await getDocs(collection(db, "culturas_globais"));
      const lista = [];
      querySnapshot.forEach((doc) => {
        lista.push({ ...doc.data(), id: doc.id });
      });
      // Ordena da mais recente para a mais antiga
      lista.sort((a, b) => new Date(b.dataColeta || b.dataResultado) - new Date(a.dataColeta || a.dataResultado));
      setCulturasGlobais(lista);
    } catch (err) {
      console.error("Erro ao carregar culturas globais:", err);
    }
  };

  const carregarAuditoriasITU = async () => {
    if (!db) return;
    try {
      const querySnapshot = await getDocs(collection(db, "auditorias_itu"));
      const lista = [];
      querySnapshot.forEach((doc) => lista.push({ firebaseId: doc.id, ...doc.data() }));
      lista.sort((a, b) => new Date(b.dataSuspeita) - new Date(a.dataSuspeita));
      setAuditoriasITU(lista);
    } catch (err) { console.error("Erro ao carregar ITU:", err); }
  };

  const atualizarStatusITU = async (idDocumento, novoStatus) => {
    if (!db) return;
    try {
      await setDoc(doc(db, "auditorias_itu", idDocumento), { status: novoStatus, dataAuditoria: new Date().toISOString() }, { merge: true });
      setAuditoriasITU(prev => prev.map(a => a.firebaseId === idDocumento ? { ...a, status: novoStatus } : a));
      setModalAuditoriaITU(null);
      alert(`✅ Caso ITU-AC classificado como: ${novoStatus}`);
    } catch (err) { alert("Falha ao salvar a decisão."); }
  };

  useEffect(() => {
    if (activeView === 'qualidade') {
      if (abaIrasAtiva === 'geral') {
        carregarDadosCCIH();
        carregarCulturasGlobais();
      } else if (abaIrasAtiva === 'pav') {
        carregarAuditoriasPAV();
      } else if (abaIrasAtiva === 'ipcsc') {
        carregarAuditoriasIPCSL();
      } else if (abaIrasAtiva === 'itu') {
        carregarAuditoriasITU();
      }
    }
  }, [activeView, abaIrasAtiva, mesFiltroIrasCompartilhado]);

  // =========================================================================
  // CCIH: CLASSIFICAÇÃO DA CULTURA PELO MODAL DE AUDITORIA
  // A classificação saiu da Visão Geral. Agora vive aqui, atrelada ao caso.
  // =========================================================================
  // Formata data ISO (AAAA-MM-DD) para exibição em DD/MM/AAAA.
  // Mantém o mesmo padrão dos cabeçalhos dos modais e do resto do sistema,
  // para não haver dois formatos na mesma tela.
  const fmtDataBR = (iso) => {
    if (!iso) return "—";
    const s = String(iso).trim();
    if (s.includes("/")) return s;                    // já está em BR
    const [a, m, d] = s.slice(0, 10).split("-");
    return a && m && d ? `${d}/${m}/${a}` : s;
  };

  // Localiza a cultura do prontuário que originou o caso auditado.
  // 1º tenta pelo id embutido no idAuditoria (IPCS e ITU carregam o id da cultura)
  // 2º cai para data de coleta + germe
  const localizarCulturaDoCaso = (caso) => {
    if (!caso) return null;
    const pac = leitosConfig.find(l => l.id === caso.pacienteId);
    const lista = pac?.culturas?.lista || [];
    if (lista.length === 0) return null;

    const idAud = String(caso.id || caso.firebaseId || "");
    const porId = lista.find(c => c.id && idAud.includes(c.id));
    if (porId) return porId;

    const dataRef = caso.dataEventoDOE || caso.dataSuspeita || "";
    const germeCaso = String(caso.germe || "").trim().toLowerCase();
    const mesmaData = lista.filter(c => c.dataColeta === dataRef);
    if (mesmaData.length === 1) return mesmaData[0];
    if (germeCaso) {
      const porGerme = mesmaData.find(c => String(c.germe || "").trim().toLowerCase() === germeCaso);
      if (porGerme) return porGerme;
    }
    return mesmaData[0] || null;
  };

  // Grava a classificação APENAS no campo culturas.lista — sem setDoc do
  // prontuário inteiro (o classificarCulturaIRAS antigo reescrevia o paciente
  // todo com o estado em memória e podia ressuscitar dado velho).
  const salvarClassificacaoCultura = async (caso, novaClassificacao) => {
    if (!db || !caso) return;
    const cultura = localizarCulturaDoCaso(caso);
    if (!cultura) return alert("Nenhuma cultura vinculada a este caso para classificar.");
    const pac = leitosConfig.find(l => l.id === caso.pacienteId);
    if (!pac?.culturas?.lista) return alert("Culturas do paciente não encontradas no estado atual.");

    const listaNova = pac.culturas.lista.map(c =>
      c.id === cultura.id ? { ...c, irasAssociada: novaClassificacao } : c
    );

    try {
      // 1) coleção imortal da CCIH
      await setDoc(doc(db, "culturas_globais", cultura.id), { irasAssociada: novaClassificacao }, { merge: true });
      // 2) prontuário: só a lista de culturas
      const docId = String(caso.pacienteId).startsWith("bed_") ? caso.pacienteId : `bed_${caso.pacienteId}`;
      await updateDoc(doc(db, "leitos_uti", docId), { "culturas.lista": listaNova });
      carregarCulturasGlobais();
    } catch (err) {
      console.error("Erro ao classificar cultura:", err);
      alert("Falha ao salvar a classificação da cultura.");
    }
  };

  const salvarNotaCCIH = async (firebaseId, textoNota) => {
    if (!db || !firebaseId) return;
    try {
      await updateDoc(doc(db, "auditorias_iras", firebaseId), { notaCCIH: textoNota });
    } catch (error) {
      console.error("Erro ao salvar nota da CCIH:", error);
    }
  };

  useEffect(() => {
  const processarDadosParaGraficos = async () => {
    try {
      setLoadingGraficos(true);

      // 1. PUXAR DADOS DO CENSO (VM, CVC, SVD, Identificação)
      const censoRef = collection(db, "censo_diario");
      const censoSnap = await getDocs(censoRef);
      
      // 2. PUXAR DADOS DO HISTÓRICO (Mortalidade, SMR)
      const historicoRef = collection(db, "internacoes_historico");
      const historicoSnap = await getDocs(historicoRef);

      const consolidadoMensal = {};

      // --- PROCESSANDO CENSO (Densidades e Identificação) ---
      censoSnap.forEach((doc) => {
        const d = doc.data();
        const mesAno = d.data.substring(0, 7); // Pega "2026-04"

        if (!consolidadoMensal[mesAno]) {
          consolidadoMensal[mesAno] = { 
            mes: mesAno, somaLeitos: 0, somaVM: 0, somaID: 0, 
            totalAltas: 0, totalObitos: 0, somaSapsProb: 0, sapsCount: 0 
          };
        }

        consolidadoMensal[mesAno].somaLeitos += (d.totalLeitosOcupados || 0);
        consolidadoMensal[mesAno].somaVM += (d.pacientesEmVM || 0);
        consolidadoMensal[mesAno].somaID += (d.pacientesIdentificados || 0);
      });

      // --- PROCESSANDO HISTÓRICO (Desfechos e SMR) ---
      historicoSnap.forEach((doc) => {
        const h = doc.data();
        if (h.dataSaida) {
          const mesAno = h.dataSaida.substring(0, 7);
          
          if (!consolidadoMensal[mesAno]) {
            consolidadoMensal[mesAno] = { 
              mes: mesAno, somaLeitos: 0, somaVM: 0, somaID: 0, 
              totalAltas: 0, totalObitos: 0, somaSapsProb: 0, sapsCount: 0 
            };
          }

          consolidadoMensal[mesAno].totalAltas += 1;
          if (h.indicadores?.foiObito === 1) {
            consolidadoMensal[mesAno].totalObitos += 1;
          }

          const prob = parseFloat(h.indicadores?.mortalidadePrevista);
          if (!isNaN(prob) && prob > 0) {
            consolidadoMensal[mesAno].somaSapsProb += prob;
            consolidadoMensal[mesAno].sapsCount += 1;
          }
        }
      });

      // --- CONVERTENDO EM MÉTRICAS FINAIS PARA O GRÁFICO ---
      const listaFinal = Object.values(consolidadoMensal).map(m => {
        const mortalidadeReal = m.totalAltas > 0 ? (m.totalObitos / m.totalAltas) * 100 : 0;
        const mortalidadeEsperada = m.sapsCount > 0 ? (m.somaSapsProb / m.sapsCount) : 0;
        
        return {
          // Formata "2026-04" para "Abr/26" para o gráfico ficar bonito
          name: new Date(m.mes + "-02").toLocaleDateString('pt-BR', { month: 'short', year: '2-digit' }),
          // Densidade de Incidência de VM (padrão ANVISA: por 1000 pacientes-dia)
          vm: m.somaLeitos > 0 ? parseFloat(((m.somaVM / m.somaLeitos) * 1000).toFixed(1)) : 0,
          // SMR
          smr: mortalidadeEsperada > 0 ? parseFloat((mortalidadeReal / mortalidadeEsperada).toFixed(2)) : 0,
          // Taxa de Identificação (%)
          id: m.somaLeitos > 0 ? parseFloat(((m.somaID / m.somaLeitos) * 100).toFixed(0)) : 0,
          // Mortalidade Bruta (%)
          morte: parseFloat(mortalidadeReal.toFixed(1)),
          // Campo técnico para ordenação
          rawDate: m.mes
        };
      });

      // Ordena por data (mais antigo para o mais recente)
      listaFinal.sort((a, b) => a.rawDate.localeCompare(b.rawDate));

      setLoadingGraficos(false);

    } catch (error) {
      console.error("Erro ao processar tendências:", error);
      setLoadingGraficos(false);
    }
  };

  processarDadosParaGraficos();
}, []);

  // Efeito: Buscar Plantões do Dia — NOVA ESTRUTURA escalas/{slug}/meses/{anoMes}
  useEffect(() => {
    if (subViewEquipe !== 'escalas' || modoVisao !== 'dia') return;
    const buscarDados = async () => {
      setIsLoadingPlantoes(true);
      try {
        const anoMes = dataSelecionada.substring(0, 7); // "2026-10"
        const dia = dataSelecionada.split('-')[2];      // "05"

        const categoriasParaLer = categoriaAtiva === 'Visão Geral'
          ? Object.values(SLUG_CATEGORIA) // todas as 10 profissões
          : [categoriaAtiva];

        const resultados = [];
        const agrupadoGeral = {};

        // ===== CARGOS ESPECIAIS (campos-irmãos de "dias") =====
        // Só entram em "Visão Geral" (plantão do dia) — nunca na aba da categoria.
        const CAMPOS_ESPECIAIS = {
          medico:        { campo: 'visitador',           rotulo: 'Médico Visitador',      sigla: 'V' },
          enfermeiro:    { campo: 'gerenciaEnfermagem',  rotulo: 'Gerência de Enfermagem', sigla: 'M' },
          fisioterapeuta:{ campo: 'responsavelTecnico',  rotulo: 'RT Fisioterapia',       sigla: 'RT' },
          farmacia:      { campo: 'gerenciaFarmacia',    rotulo: 'Gerência de Farmácia',  sigla: 'T' }
        };

        for (const catNome of categoriasParaLer) {
          const slug = getSlugCategoria(catNome);
          const mesRef = doc(db, "escalas", slug, "meses", anoMes);
          const snap = await getDoc(mesRef);
          if (!snap.exists()) continue;
          const dadosMes = snap.data();
          const turnosDoDia = dadosMes.dias?.[dia] || {};
          const categoriaCanonica = SLUG_CATEGORIA[slug] || dadosMes.categoria || catNome;

          Object.entries(turnosDoDia).forEach(([idTurno, turno]) => {
            const dados = {
              id: turno.id || idTurno,
              dia,
              ...turno,
              categoria: categoriaCanonica
            };
            if (!dados.sigla) return;
            const nomeEscala = dados.nome || "";
            const ehExclusaoTotal =
              (nomeEscala.includes('[EXCLUÍDO]') || dados.statusAlteracao === 'Excluído') &&
              !nomeEscala.includes(' / ');
            if (ehExclusaoTotal) return;
            resultados.push(dados);
            if (!agrupadoGeral[dados.categoria]) agrupadoGeral[dados.categoria] = [];
            agrupadoGeral[dados.categoria].push(dados);
          });

          // 🔽 Cargo especial do mês (visitador, gerência, RT) — somente na Visão Geral
          const cfg = CAMPOS_ESPECIAIS[slug];
          if (!cfg || categoriaAtiva !== 'Visão Geral') continue;

          const bloco = dadosMes[cfg.campo];
          if (!bloco) continue;

          // Estrutura confirmada: { nome, dias: { "03": "V", ... }, atualizadoEm }
          const siglaDia = bloco.dias?.[dia];
          if (!siglaDia) continue;

          const nomeEspecial = bloco.nome || '';
          if (!nomeEspecial) continue;

          const registro = {
            id: `especial_${cfg.campo}_${dia}`,
            dia,
            nome: nomeEspecial,
            sigla: String(siglaDia).toUpperCase() || cfg.sigla,
            cargo: cfg.rotulo,
            categoria: categoriaCanonica,
            especial: true,
            turno: cfg.rotulo,
            horario: ''
          };
          resultados.push(registro);
          if (!agrupadoGeral[registro.categoria]) agrupadoGeral[registro.categoria] = [];
          agrupadoGeral[registro.categoria].push(registro);
        }

        setPlantoesDoDia(resultados);
        setConsolidadoDia(agrupadoGeral);
        console.log('[SYS4U] consolidadoDia:', JSON.stringify(agrupadoGeral, null, 2));
      } catch (error) {
        console.error("Erro ao buscar dados:", error);
      } finally {
        setIsLoadingPlantoes(false);
      }
    };
    buscarDados();
  }, [dataSelecionada, categoriaAtiva, subViewEquipe, modoVisao, refreshChave]);

  // Efeito: Buscar Grade Mensal — NOVA ESTRUTURA (com separação de EXTRAS para a planilha)
  useEffect(() => {
    if (subViewEquipe !== 'escalas' || modoVisao !== 'mes') return;
    const buscarPlantoesMes = async () => {
      setIsLoadingMes(true);
      try {
        const anoMesAlvo = dataSelecionada.substring(0, 7);
        const slug = getSlugCategoria(categoriaAtiva);
        const mesRef = doc(db, "escalas", slug, "meses", anoMesAlvo);
        const snap = await getDoc(mesRef);
        const dadosMes = snap.exists() ? snap.data() : null;
        // Visitador e Responsável Técnico (somente a escala médica grava estes campos)
        setVisitadorMes(dadosMes?.visitador ?? null);
        setResponsavelTecnicoMes(dadosMes?.responsavelTecnico ?? null);
        setFeriasMes(Array.isArray(dadosMes?.ferias) ? dadosMes.ferias : []);
        setGerenciaEnfermagemMes(dadosMes?.gerenciaEnfermagem ?? null);
        setGerenciaFarmaciaMes(dadosMes?.gerenciaFarmacia ?? null);

        // Mapa cru { dia: { idTurno: slot } } — base para editar células (regulares E extras)
        const slotsCru = {};
        if (snap.exists()) {
          const dias = dadosMes?.dias || {};
          Object.keys(dias)
            .sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
            .forEach((dia) => {
              slotsCru[dia] = dias[dia] || {};
            });
        }
        setSlotsCruPorDia(slotsCru);
        // Decodificação única e centralizada (também usada pelas edições de célula)
        const { regulares, extras } = processarSlotsCru(slotsCru);
        setPlantoesDoMes(regulares);
        setExtrasDoMes(extras);
      } catch (error) {
        console.error("Erro ao buscar a escala do mês:", error);
      } finally {
        setIsLoadingMes(false);
      }
    };
    buscarPlantoesMes();
  }, [dataSelecionada, categoriaAtiva, subViewEquipe, modoVisao, refreshChave]);

  // ======================================================
  // 🧼 LAVA JATO COMPLETO DE TAGS
  // Remove TODAS as tags de ocorrências/trocas anteriores,
  // inclusive [EXTRA] (que antes ficava preso no nome).
  // ======================================================
  const limparNomeTags = (nome) =>
    String(nome || '')
      .replace(/\[FALTOU\]/g, '')
      .replace(/\[ATESTADO\]/g, '')
      .replace(/\[FERIADO\]/g, '')
      .replace(/\[FOLGA ANIVERSARIO\]/g, '')
      .replace(/\[EXCLUÍDO\]/g, '')
      .replace(/\[EXTRA\]/g, '')
      .replace(/\(D\)/g, '')
      .replace(/\(N\)/g, '')
      .split('/')[0]
      .trim();

  const fecharModalEdicao = () => {
    // Reseta a "página" do modal: ao reabrir, volta sempre ao seletor principal
    setMostrarSeletorExclusao(false);
    setTipoExclusaoPlantao('Total');
    setIsEditModalOpen(false);
    setPlantaoEditado(null);
  };

  const abrirModalTroca = (plantaoId, dia, turnoEHorario, nomeAtual, sigla, extra = false) => {
    setPlantaoEditado({
      id: plantaoId,
      dia,
      turno: turnoEHorario,
      nomeAtual: nomeAtual,
      sigla: sigla,
      // 🚩 Detecção dupla: flag do slot OU tag [EXTRA] legada no nome
      extra: extra === true || String(nomeAtual || '').includes('[EXTRA]')
    });

    setNovoPlantonista("");
    setTipoTrocaPlantao('Total'); 
    setStatusPlantonista('Normal'); 
    setIsEditModalOpen(true);
  };


  // ===== CONTAGEM DE PLANTONISTAS POR DIA (D, N, DN) =====
  // Soma regular + extras do mesmo dia. DN conta 1 dia e 1 noite.
  // FE/FA/ATM/F e demais siglas são ignorados.
  const contarPlantonistasDia = (diaStr) => {
    const slots = slotsCruPorDia[diaStr] || {};
    let d = 0, n = 0;
    const vistos = new Set();

    Object.values(slots).forEach(s => {
      if (!s) return;
      const sigla = String(s.sigla || '').toUpperCase();
      const nomeStr = String(s.nome || '').toUpperCase();
      if (!sigla && !nomeStr) return;

      const chave = s.id || `${s.busca || ''}_${sigla}_${nomeStr}`;
      if (vistos.has(chave)) return;
      vistos.add(chave);

      // 🚫 OCORRÊNCIAS NÃO CONTAM — testadas ANTES de qualquer outra regra
      if (nomeStr.includes('[FALTOU]')) return;
      if (nomeStr.includes('[ATESTADO]')) return;
      if (nomeStr.includes('[EXCLUÍDO]')) return;
      if (sigla === 'F' || sigla === 'ATM') return;
      if (sigla === 'FE' || sigla === 'FA') return;

      // 🔀 Slot com nome composto "FULANO (D) / BELTRANO (N)" — conta por período,
      // mas só para quem NÃO está em ocorrência (já filtrado acima)
      if (nomeStr.includes(' / ')) {
        nomeStr.split(' / ').forEach(parte => {
          if (parte.includes('[FALTOU]') || parte.includes('[ATESTADO]') || parte.includes('[EXCLUÍDO]')) return;
          if (parte.includes('(D)')) d += 1;
          if (parte.includes('(N)')) n += 1;
        });
        return;
      }

      // ✅ Somente D, N e DN contam
      if (sigla === 'DN') { d += 1; n += 1; }
      else if (sigla === 'D') { d += 1; }
      else if (sigla === 'N') { n += 1; }
      // Qualquer outra sigla (M, T, V...) ignora
    });

    return { d, n };
  };

  // Texto do cabeçalho: "6D5N" — e verde quando a especialidade é
  // Técnicos em Enfermagem e o dia bate exatamente 6D5N.
  const META_DIA_ESPECIALIDADE = {};
  // (inicialização tolerante a variações)
  const isTecEnfermagem = /t[eé]c.*enfermagem/i.test(categoriaAtiva || '');

  const rotuloPlantonistasDia = (diaStr) => {
    const { d, n } = contarPlantonistasDia(diaStr);
    if (d === 0 && n === 0) return { texto: '', verde: false };
    const texto = `${d}D${n}N`;
    const meta = META_DIA_ESPECIALIDADE[categoriaAtiva];
    const verde = isTecEnfermagem && d === 6 && n === 5;
    return { texto, verde };
  };

  // ===== GERAR ESCALA DO ZERO (merge: nomes entram com células vazias) =====
  const gerarEscalaZero = async () => {
    const nomes = servidoresGerados.map(n => String(n || '').trim()).filter(Boolean);
    if (nomes.length === 0) { alert("Adicione pelo menos um servidor."); return; }
    if (!window.confirm(`Gerar escala de ${categoriaAtiva} para ${dataSelecionada.substring(0, 7)}?\n\nOs nomes selecionados entrarão na grade com células vazias. Os dias já gravados NÃO são alterados (mesclagem).`)) return;

    setIsLoadingMes(true);
    try {
      const anoMes = dataSelecionada.substring(0, 7);
      const dia01 = `${anoMes}-01`;
      const slug = getSlugCategoria(categoriaAtiva);
      const mesRef = doc(db, "escalas", slug, "meses", anoMes);

      const novosSlots = {};
      nomes.forEach(nome => {
        const nomeUpper = nome.toUpperCase();
        if (plantoesDoMes[nomeUpper]) return; // já está na grade → merge não duplica
        const buscaP = normalizarBuscaEscala(nome);
        const idPlaceholder = `${buscaP}_GERADO`;
        novosSlots[idPlaceholder] = {
          id: idPlaceholder,
          seq: 0,
          uid: "",
          busca: buscaP,
          cadastradoEm: new Date().toISOString(),
          categoria: SLUG_CATEGORIA[slug] || categoriaAtiva,
          data: dia01,
          horario: "",
          nome: nomeUpper,
          sigla: "",       // célula vazia — a linha existe, os dias ficam a preencher
          status: "Confirmado",
          tipo: "plantonista",
          turno: "",
          extra: false,
          gerado: true,    // marcador do placeholder que sustenta a linha na grade
          observacao: ""
        };
      });

      if (Object.keys(novosSlots).length === 0) {
        alert("Todos os servidores selecionados já estão na grade deste mês.");
        setIsLoadingMes(false);
        return;
      }

      await setDoc(mesRef, {
        categoria: SLUG_CATEGORIA[slug] || categoriaAtiva,
        ano: parseInt(anoMes.split('-')[0], 10),
        mes: parseInt(anoMes.split('-')[1], 10),
        ultimaAtualizacao: new Date().toISOString(),
        dias: { "01": novosSlots } // merge profundo: adiciona aos slots do dia 01 sem apagar nada
      }, { merge: true });

      setIsGerarEscalaModalOpen(false);
      setServidoresGerados([]);
      setRefreshChave(k => k + 1);
    } catch (error) {
      console.error("Erro ao gerar escala do zero:", error);
      alert("Erro ao gerar a escala. Verifique o console.");
    } finally {
      setIsLoadingMes(false);
    }
  };

  // Verifica se um slot cru pertence a uma pessoa (nome normalizado), tolerando no
  // resíduo apenas tags/períodos conhecidos. Slots compostos ("X (D) / Y (N)") e
  // "(Cobrindo:)" ficam de fora — o nome da outra pessoa sobra no resíduo.
  const slotPertenceAPessoa = (slot, buscaP) => {
    const norm = normalizarBuscaEscala(slot?.nome || '');
    if (!buscaP || !norm.includes(buscaP)) return false;
    const residuo = norm.split(buscaP).join('')
      .replace(/\(D\)/g, '').replace(/\(N\)/g, '')
      .replace(/\[FALTOU\]/g, '').replace(/\[ATESTADO\]/g, '')
      .replace(/\[EXCLU[IÍ]DO\]/g, '').replace(/\[EXTRA\]/g, '')
      .replace(/\(COBRINDO:/g, '')
      .replace(/[()/:.\-\s]/g, '');
    return residuo.length === 0;
  };

  // Horas COMBINADAS: tabela regular (via slots crus) + Visitador + RT + Gerência.
  // FE/FA herdam a carga do turno substituído (resolvida por siglaOriginal);
  // ATM mantém a carga do plantão original; F zera; extras não contam.
  const horasCombinadasPessoa = (nomeExibido) => {
    const buscaP = normalizarBuscaEscala(nomeExibido);
    if (!buscaP) return 0;
    let total = 0;

    // Tabela regular — soma direto dos slots crus (fonte da verdade)
    Object.values(slotsCruPorDia).forEach(slots => {
      Object.values(slots || {}).forEach(s => {
        if (!s || s.extra === true || String(s?.nome || '').includes('[EXTRA]')) return;
        if (s.busca !== buscaP) return;
        const nomeStr = String(s?.nome || '');
        const siglaSlot = String(s?.sigla || '');
        if (!siglaSlot && !nomeStr) return;               // placeholder vazio
        if (nomeStr.includes('[FALTOU]') || siglaSlot === 'F') return;   // falta zera
        if (nomeStr.includes('[ATESTADO]') || siglaSlot === 'ATM'
            || ehAtestadoParcial(siglaSlot, DICIONARIO_SIGLAS_DASH)) {   // atestado (total ou parcial) mantém carga
          total += calcularHorasSigla(s.siglaOriginal || siglaSlot);
          return;
        }
        // FE/FA mantêm a carga do turno substituído (siglaOriginal)
        if (siglaSlot === 'FE' || siglaSlot === 'FA') {
          total += calcularHorasSigla(s.siglaOriginal || '');
          return;
        }
        total += calcularHorasSigla(siglaSlot);
      });
    });

    // Visitador e RT — dias de férias não contam (regra mantida)
    if (visitadorMes?.nome && normalizarBuscaEscala(visitadorMes.nome) === buscaP) {
      const feriasVis = diasDeFerias(visitadorMes.nome);
      const diasValidos = {};
      Object.entries(visitadorMes.dias || {}).forEach(([dia, val]) => {
        // Férias removem a carga do dia; LICENÇA preserva (o dia marcado continua contando)
        if (feriasVis[dia] !== true) diasValidos[dia] = val;
      });
      total += somarHorasMes(diasValidos, visitadorMes.siglaOriginalPorDia);
    }
    if (responsavelTecnicoMes?.nome && normalizarBuscaEscala(responsavelTecnicoMes.nome) === buscaP) {
      const feriasRT = diasDeFerias(responsavelTecnicoMes.nome);
      const diasValidos = {};
      Object.entries(responsavelTecnicoMes.dias || {}).forEach(([dia, val]) => {
        if (feriasRT[dia] !== true) diasValidos[dia] = val;
      });
      total += somarHorasMes(diasValidos, responsavelTecnicoMes.siglaOriginalPorDia);
    }
    // Gerência de Enfermagem — mesma regra do Visitador/RT (férias não contam)
    if (gerenciaEnfermagemMes?.nome && normalizarBuscaEscala(gerenciaEnfermagemMes.nome) === buscaP) {
      const feriasGer = diasDeFerias(gerenciaEnfermagemMes.nome);
      const diasValidosGer = {};
      Object.entries(gerenciaEnfermagemMes.dias || {}).forEach(([dia, val]) => {
        if (feriasGer[dia] !== true) diasValidosGer[dia] = val;
      });
      total += somarHorasMes(diasValidosGer, gerenciaEnfermagemMes.siglaOriginalPorDia);
    }
    return total;
  };

  // =========================================================================
  // ADAPTADOR: registro no formato de diasSemHeranca a partir da grade REGULAR
  // Na regular o turno de origem vive no slot cru (siglaOriginal), não num mapa
  // por dia. Aqui ele é achatado em { dia: siglaOriginal } para reaproveitar
  // diasSemHeranca sem duplicar a regra.
  // =========================================================================
  const registroRegularComOrigem = (nomeExibido, diasDoNome) => {
    const busca = normalizarBuscaEscala(nomeExibido);
    const orig = {};
    if (busca) {
      Object.entries(slotsCruPorDia || {}).forEach(([dia, slots]) => {
        const slot = Object.values(slots || {}).find(s =>
          s
          && s.busca === busca
          && s.extra !== true
          && !String(s.nome || '').includes('[EXTRA]')
        );
        const siglaOrig = String(slot?.siglaOriginal || '').trim().toUpperCase();
        if (siglaOrig) orig[dia] = siglaOrig;
      });
    }
    return { dias: diasDoNome || {}, siglaOriginalPorDia: orig };
  };

  // 🚩 Predicado: o slot é EXTRA? (flag nova OU tag legada no nome)
  const isSlotExtra = (s) =>
    s?.extra === true || String(s?.nome || '').includes('[EXTRA]');

  // ===== SALVAR PERÍODO DE FÉRIAS =====
  // Grava o array de férias no documento do mês E limpa (deleteField) todos os
  // slots da pessoa nos dias cobertos pelo período dentro deste mês
  const salvarFeriasMes = async (novoArray, pessoaAnteriorParaLimpeza, registroAlvo = null) => {
    try {
      const anoMes = dataSelecionada.substring(0, 7);
      const slug = getSlugCategoria(categoriaAtiva);
      const mesRef = doc(db, "escalas", slug, "meses", anoMes);

      // === Limpeza de plantões: qual período aplicar? ===
      // REMOÇÃO (x da lista): pessoaAnteriorParaLimpeza.
      // REGISTRO/EDIÇÃO: registroAlvo (id exato) ou, na falta dele, o último do novoArray.
      const periodoLimpeza = pessoaAnteriorParaLimpeza
        || registroAlvo
        || novoArray[novoArray.length - 1];
      const limparDe = pessoaAnteriorParaLimpeza
        ? pessoaAnteriorParaLimpeza.nome
        : (periodoLimpeza?.nome || '');

      const dadosLimpeza = {}; // { 'dia': { idSlot: deleteField } } por dia afetado
      // 🆕 Ao EDITAR, limpa a UNIÃO do período anterior + o novo (evita buracos).
      // Sem restauração: dias já vazios simplesmente não geram operação.
      const periodosParaLimpar = [];
      if (pessoaAnteriorParaLimpeza) periodosParaLimpar.push(pessoaAnteriorParaLimpeza);
      if (registroAlvo) {
        periodosParaLimpar.push(registroAlvo);
        const anteriorMesmoId = feriasMes.find(f => f.id && f.id === registroAlvo.id);
        if (anteriorMesmoId) periodosParaLimpar.push(anteriorMesmoId);
      }
      if (periodosParaLimpar.length === 0) {
        const ultimo = novoArray[novoArray.length - 1];
        if (ultimo) periodosParaLimpar.push(ultimo);
      }

      // 🆕 LICENÇA PRESERVA OS PLANTÕES: só FÉRIAS removem os slots dos dias
      // cobertos. O filtro é por PERÍODO (e não no início da função) para cobrir
      // a edição Férias → Licença: o período anterior, ainda 'Férias', continua
      // limpando os dias que deixaram de ser férias.
      periodosParaLimpar
        .filter(periodo => periodo && periodo.tipo !== 'Licença')
        .forEach(periodoAlvo => {
        if (!periodoAlvo?.nome || !periodoAlvo?.inicio || !periodoAlvo?.dias) return;
        const buscaP = normalizarBuscaEscala(periodoAlvo.nome);
        const [ano, mes, diaIni] = periodoAlvo.inicio.split('-').map(Number);
        const diasAfetados = new Set();
        for (let i = 0; i < periodoAlvo.dias; i++) {
          const d = new Date(Date.UTC(ano, mes - 1, diaIni + i));
          const anoMesDia = String(d.getUTCFullYear()).padStart(4, '0') + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
          if (anoMesDia === anoMes) diasAfetados.add(String(d.getUTCDate()).padStart(2, '0'));
        }
        diasAfetados.forEach(dia => {
          const slotsDia = slotsCruPorDia[dia] || {};
          const slotsDaPessoa = Object.entries(slotsDia)
            .filter(([, s]) => slotPertenceAPessoa(s, buscaP))
            .filter(([, s]) => String(s?.sigla || '') !== ''); // placeholder vazio fica (sustenta a linha)
          if (slotsDaPessoa.length > 0) {
            dadosLimpeza[dia] = dadosLimpeza[dia] || {};
            slotsDaPessoa.forEach(([id]) => { dadosLimpeza[dia][id] = deleteField(); });
          }
        });
      });

      // Payload único: férias + limpeza de slots (merge preserva o resto do doc)
      const payload = {
        categoria: SLUG_CATEGORIA[slug] || categoriaAtiva,
        ano: parseInt(anoMes.split('-')[0], 10),
        mes: parseInt(anoMes.split('-')[1], 10),
        ferias: novoArray,
        ultimaAtualizacao: new Date().toISOString()
      };
      Object.entries(dadosLimpeza).forEach(([dia, slots]) => {
        payload.dias = payload.dias || {};
        payload.dias[dia] = { ...(payload.dias[dia] || {}), ...slots };
      });
      await setDoc(mesRef, payload, { merge: true });

      // === Atualização local (sem flash) ===
      setFeriasMes(novoArray);
      if (Object.keys(dadosLimpeza).length > 0) {
        const sentinel = deleteField();
        const slotsCruNovo = { ...slotsCruPorDia };
        Object.entries(dadosLimpeza).forEach(([dia, slots]) => {
          slotsCruNovo[dia] = { ...(slotsCruNovo[dia] || {}), ...slots };
          Object.keys(slotsCruNovo[dia]).forEach(id => {
            if (slotsCruNovo[dia][id] === sentinel) delete slotsCruNovo[dia][id];
          });
        });
        setSlotsCruPorDia(slotsCruNovo);
        const { regulares, extras } = processarSlotsCru(slotsCruNovo);
        setPlantoesDoMes(regulares);
        setExtrasDoMes(extras);
      }
    } catch (error) {
      console.error("Erro ao salvar férias:", error);
      alert("Erro ao salvar férias. Verifique o console.");
    }
  };

  const diasDeFerias = (nomeProfissional) => {
    const alvo = normalizarBuscaEscala(nomeProfissional); // inclui a matrícula
    const mapa = {};
    feriasMes
      .filter(f => normalizarBuscaEscala(f.nome) === alvo && f.inicio && f.dias)
      .forEach(periodo => {
        const [ano, mes, diaIni] = periodo.inicio.split('-').map(Number);
        for (let i = 0; i < periodo.dias; i++) {
          const d = new Date(Date.UTC(ano, mes - 1, diaIni + i));
          const anoMesDia = String(d.getUTCFullYear()).padStart(4, '0') + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
          if (anoMesDia !== dataSelecionada.substring(0, 7)) continue;
          const dia = String(d.getUTCDate()).padStart(2, '0');
          mapa[dia] = periodo.tipo === 'Licença' ? 'licenca' : true;
        }
      });
    return mapa;
  };

  // Motivo da licença por dia do mês ('') — paralelo a diasDeFerias.
  // Usado só para EXIBIÇÃO na célula mesclada; não interfere no cálculo.
  const motivoLicencaPorDia = (nomeProfissional) => {
    const alvo = normalizarBuscaEscala(nomeProfissional);
    const mapa = {};
    feriasMes
      .filter(f => f.tipo === 'Licença' && normalizarBuscaEscala(f.nome) === alvo && f.inicio && f.dias)
      .forEach(periodo => {
        const [ano, mes, diaIni] = periodo.inicio.split('-').map(Number);
        for (let i = 0; i < periodo.dias; i++) {
          const d = new Date(Date.UTC(ano, mes - 1, diaIni + i));
          const anoMesDia = String(d.getUTCFullYear()).padStart(4, '0') + '-' + String(d.getUTCMonth() + 1).padStart(2, '0');
          if (anoMesDia !== dataSelecionada.substring(0, 7)) continue;
          const dia = String(d.getUTCDate()).padStart(2, '0');
          mapa[dia] = String(periodo.motivo || '').trim();
        }
      });
    return mapa;
  };

  // ===== SALVAR CAMPOS ESPECIAIS (Visitador / RT / Gerência) =====
  // ⚠️ setDoc com merge faz MERGE PROFUNDO: chaves ausentes NÃO são apagadas do
  // servidor. Para remover dia/limpar tudo é obrigatório deleteField() explícito.
  //
  // FE / FA / ATM preservam a carga do turno que ocupava a célula: ele é
  // guardado em `siglaOriginalPorDia[dia]`. F (falta) zera o dia e não guarda
  // origem. É a única fonte de herança destas tabelas, porque elas guardam
  // apenas a sigla — sem o slot cru da grade regular.
  const SETTERS_ESPECIAIS = {
    visitador: setVisitadorMes,
    responsavelTecnico: setResponsavelTecnicoMes,
    gerenciaEnfermagem: setGerenciaEnfermagemMes,
    gerenciaFarmacia: setGerenciaFarmaciaMes
  };

  // Turno real = sigla que representa carga horária e serve de origem
  const ehTurnoReal = (s) => {
    const u = String(s || '').trim().toUpperCase();
    return !!u && !SIGLAS_QUE_HERDAM.includes(u) && !SIGLAS_QUE_ZERAM.includes(u);
  };

  const salvarEspecial = async (campo, { nome, dia, valor } = {}) => {
    const atual = campo === 'visitador' ? visitadorMes
      : campo === 'responsavelTecnico' ? responsavelTecnicoMes
      : campo === 'gerenciaFarmacia' ? gerenciaFarmaciaMes // 🆕
      : gerenciaEnfermagemMes;
    const setEstado = SETTERS_ESPECIAIS[campo];
    if (!setEstado) return;

    // Apagar o nome limpa o registro inteiro deste campo
    if (nome !== undefined && !String(nome).trim()) {
      const diasLimpos = {};
      Object.keys(atual?.dias || {}).forEach(d => { diasLimpos[d] = deleteField(); });
      const origLimpos = {};
      Object.keys(atual?.siglaOriginalPorDia || {}).forEach(d => { origLimpos[d] = deleteField(); });
      const limpo = {
        nome: '',
        dias: diasLimpos,
        siglaOriginalPorDia: origLimpos,
        atualizadoEm: new Date().toISOString()
      };
      try {
        const anoMes = dataSelecionada.substring(0, 7);
        const slug = getSlugCategoria(categoriaAtiva);
        await setDoc(doc(db, "escalas", slug, "meses", anoMes), {
          categoria: SLUG_CATEGORIA[slug] || categoriaAtiva,
          ano: parseInt(anoMes.split('-')[0], 10),
          mes: parseInt(anoMes.split('-')[1], 10),
          [campo]: limpo
        }, { merge: true });
        setEstado({ nome: '', dias: {}, siglaOriginalPorDia: {} });
      } catch (error) {
        console.error(`Erro ao limpar ${campo}:`, error);
        alert("Erro ao limpar. Verifique o console.");
      }
      return;
    }

    // Versões para o Firebase (podem conter deleteField) e para o estado (limpas)
    const diasNovos = { ...(atual?.dias || {}) };
    const origNovo = { ...(atual?.siglaOriginalPorDia || {}) };
    const estadoDias = { ...(atual?.dias || {}) };
    const estadoOrig = { ...(atual?.siglaOriginalPorDia || {}) };
    let avisoSemHeranca = null;

    if (dia !== undefined) {
      const siglaNova = String(valor || '').trim().toUpperCase();
      const anterior = String(atual?.dias?.[dia] || '').trim().toUpperCase();
      const origAnterior = String(atual?.siglaOriginalPorDia?.[dia] || '').trim().toUpperCase();

      if (!siglaNova) {
        // Célula apagada: limpa sigla e herança
        diasNovos[dia] = deleteField();
        origNovo[dia] = deleteField();
        delete estadoDias[dia];
        delete estadoOrig[dia];
      } else {
        diasNovos[dia] = siglaNova;
        estadoDias[dia] = siglaNova;

        if (SIGLAS_QUE_HERDAM.includes(siglaNova)) {
          // Herda do turno que ocupava a célula. Se a célula já era uma sigla
          // de preservação, mantém a herança anterior (não perde ao regravar).
          const herdado = ehTurnoReal(anterior) ? anterior
            : ehTurnoReal(origAnterior) ? origAnterior
            : '';
          if (herdado) {
            origNovo[dia] = herdado;
            estadoOrig[dia] = herdado;
          } else {
            // Célula vazia / origem inexistente: nada a herdar → 0h
            origNovo[dia] = deleteField();
            delete estadoOrig[dia];
            avisoSemHeranca = `${siglaNova} no dia ${String(dia).padStart(2, '0')}`;
          }
        } else if (SIGLAS_QUE_ZERAM.includes(siglaNova)) {
          // F (falta): zera o dia e não guarda origem
          origNovo[dia] = deleteField();
          delete estadoOrig[dia];
        } else {
          // Turno real: não há mais herança neste dia
          origNovo[dia] = deleteField();
          delete estadoOrig[dia];
        }
      }
    }

    const dados = {
      nome: nome !== undefined ? String(nome).trim().toUpperCase() : String(atual?.nome || ''),
      dias: diasNovos,
      siglaOriginalPorDia: origNovo,
      atualizadoEm: new Date().toISOString()
    };
    if (!dados.nome) { alert("Digite o nome do profissional antes de marcar os dias."); return; }

    try {
      const anoMes = dataSelecionada.substring(0, 7);
      const slug = getSlugCategoria(categoriaAtiva);
      await setDoc(doc(db, "escalas", slug, "meses", anoMes), {
        categoria: SLUG_CATEGORIA[slug] || categoriaAtiva,
        ano: parseInt(anoMes.split('-')[0], 10),
        mes: parseInt(anoMes.split('-')[1], 10),
        [campo]: dados
      }, { merge: true });
      setEstado({ nome: dados.nome, dias: estadoDias, siglaOriginalPorDia: estadoOrig });
      console.log(`✅ ${campo} atualizado no Firebase!`);

      // Sinalização: sigla de preservação sem turno de origem soma 0h
      if (avisoSemHeranca) {
        alert(
          `⚠️ ${campo} — ${avisoSemHeranca}:\n\n` +
          `FE, FA e ATM herdam a carga do turno que estava na célula. Como não ` +
          `havia turno registrado, este dia está somando 0h.\n\n` +
          `Para corrigir: digite o turno real (D, N, DN, M, T, V...) e depois ` +
          `marque a sigla novamente.`
        );
      }
    } catch (error) {
      console.error(`Erro ao salvar ${campo}:`, error);
      alert("Erro ao salvar. Verifique o console.");
    }
  };

  // ===== NAVEGAÇÃO POR SETAS NA GRADE (estilo Excel, ciente de colSpan) =====
  const moverFocoGrade = (e) => {
    const direcoes = { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' };
    const dir = direcoes[e.key];
    if (!dir && e.key !== 'Enter') return;
    const tdAtual = e.currentTarget.closest('td');
    if (!tdAtual) return;
    e.preventDefault();
    const trAtual = tdAtual.parentElement;
    const tbody = trAtual.closest('tbody');
    if (!tbody) return;
    const linhas = Array.from(tbody.querySelectorAll('tr'));
    const idxLinha = linhas.indexOf(trAtual);
    // posição de coluna "pesada": soma o colSpan das células anteriores à atual
    let colPos = 0;
    for (const td of trAtual.children) {
      if (td === tdAtual) break;
      colPos += td.colSpan || 1;
    }
    let tdAlvo = null;
    if (dir === 'left' || dir === 'right') {
      const celulas = Array.from(trAtual.children);
      const idx = celulas.indexOf(tdAtual);
      const passo = dir === 'right' ? 1 : -1;
      for (let j = idx + passo; j >= 0 && j < celulas.length; j += passo) {
        if (celulas[j].querySelector('input, select')) { tdAlvo = celulas[j]; break; }
      }
    } else {
      const novaLinha = linhas[dir === 'down' || !dir ? idxLinha + 1 : idxLinha - 1];
      if (novaLinha) {
        let acc = 0;
        for (const td of novaLinha.children) {
          const largura = td.colSpan || 1;
          if (colPos >= acc && colPos < acc + largura) { tdAlvo = td; break; }
          acc += largura;
        }
        // se caiu numa célula mesclada de férias (sem campo), segue na direção do movimento
        if (tdAlvo && !tdAlvo.querySelector('input, select')) {
          const irmaos = Array.from(novaLinha.children);
          const i0 = irmaos.indexOf(tdAlvo);
          tdAlvo = dir === 'down' || !dir
            ? irmaos.slice(i0 + 1).find(t => t.querySelector('input, select'))
            : irmaos.slice(0, i0).reverse().find(t => t.querySelector('input, select'));
        }
      }
    }
    const campo = tdAlvo?.querySelector('input, select');
    if (campo) { campo.focus(); if (campo.select) campo.select(); }
  };

  // 🆕 Decodifica os slots crus em { regulares, extras } — usada pelo carregamento
  // mensal E pelas edições de célula (atualização local sem piscar a tela)
  const processarSlotsCru = (slotsCru) => {
    const dadosAgrupados = {};
    const dadosExtras = {};
    Object.keys(slotsCru)
      .sort((a, b) => parseInt(a, 10) - parseInt(b, 10))
      .forEach((dia) => {
        Object.values(slotsCru[dia] || {}).forEach((p) => {
          let atribuicoes = [];
          let strNome = String(p.nome ?? '');
          let siglaOriginal = String(p.sigla ?? '');

          const ehExtraSlot = p.extra === true || strNome.includes('[EXTRA]');
          const nomeBase = strNome.replace('[EXTRA]', '').trim();

          if (nomeBase.includes(' / ')) {
            let partes = nomeBase.split(' / ');
            partes.forEach(parte => {
              let match = parte.match(/(.+?)\s*\((D|N)\)/);
              if (match) {
                let nomeExt = match[1].trim();
                let siglaExt = match[2];
                if (nomeExt.includes('[ATESTADO]')) {
                  atribuicoes.push({ nome: nomeExt.replace('[ATESTADO]', '').trim(), sigla: 'ATM' });
                } else if (nomeExt.includes('[FALTOU]')) {
                  // 🆕 Falta parcial → F no período correspondente
                  atribuicoes.push({ nome: nomeExt.replace('[FALTOU]', '').trim(), sigla: 'F' });
                } else if (!nomeExt.includes('[EXCLUÍDO]')) {
                  atribuicoes.push({ nome: nomeExt, sigla: siglaExt });
                }
              }
            });
          } else if (nomeBase.includes('(Cobrindo:')) {
            let match = nomeBase.match(/(.+?)\s*\(Cobrindo:/);
            if (match) atribuicoes.push({ nome: match[1].trim(), sigla: siglaOriginal });
          } else if (nomeBase.includes('[EXCLUÍDO]')) {
            // buraco vazio
            } else if (nomeBase.includes('[ATESTADO]')) {
              atribuicoes.push({ nome: nomeBase.replace('[ATESTADO]', '').trim(), sigla: 'ATM' });
            } else if (nomeBase.includes('[FALTOU]')) {
              // 🆕 Falta total → F na célula inteira
              atribuicoes.push({ nome: nomeBase.replace('[FALTOU]', '').trim(), sigla: 'F' });
            } else {
            atribuicoes.push({ nome: nomeBase, sigla: siglaOriginal });
          }

          const isExtra = ehExtraSlot;
          atribuicoes.forEach(attr => {
            const nomeFinal = attr.nome.toUpperCase();
            if (!nomeFinal) return; // 🛡️ ignora slots órfãos (nome vazio) — não geram linha fantasma            
            const siglaFinal = attr.sigla;
            if (isExtra) {
              if (!dadosExtras[nomeFinal]) dadosExtras[nomeFinal] = {};
              if (!dadosExtras[nomeFinal][dia]) dadosExtras[nomeFinal][dia] = [];
              if (!dadosExtras[nomeFinal][dia].includes(siglaFinal)) dadosExtras[nomeFinal][dia].push(siglaFinal);
              return;
            }
            if (!dadosAgrupados[nomeFinal]) dadosAgrupados[nomeFinal] = {};
            if (!dadosAgrupados[nomeFinal][dia]) dadosAgrupados[nomeFinal][dia] = [];
            if (!dadosAgrupados[nomeFinal][dia].includes(siglaFinal)) dadosAgrupados[nomeFinal][dia].push(siglaFinal);
          });
        });
      });
    const ordemTurnos = { 'M': 1, 'T': 2, 'N': 3, 'D': 4, 'DN': 5, 'V': 6, 'ATM': 7, 'F': 8, 'FE': 9, 'FA': 10 };
    // 🆕 compostas (DATM, NATM...) ficam antes do ATM puro na exibição
    const pesoOrdem = (s) => ordemTurnos[s] || (ehAtestadoParcial(s, DICIONARIO_SIGLAS_DASH) ? 6.5 : 99);
    const ordenar = (dados) => {
      Object.keys(dados).forEach(nome => {
        Object.keys(dados[nome]).forEach(d => {
          dados[nome][d] = dados[nome][d]
            .sort((a, b) => pesoOrdem(a) - pesoOrdem(b))
            .join(' ');
        });
      });
      return Object.keys(dados).sort().reduce((acc, k) => { acc[k] = dados[k]; return acc; }, {});
    };
    return { regulares: ordenar(dadosAgrupados), extras: ordenar(dadosExtras) };
  };
    
  // ===== SALVAR EDIÇÃO DIRETA DE CÉLULA NA TABELA DE EXTRAS (sem flash) =====
  const salvarEdicaoCelulaExtra = async (nomeProfissional, dia, siglasAtuais, novaSigla) => {
    if (novaSigla === siglasAtuais) return;

    const buscaP = normalizarBuscaEscala(nomeProfissional);
    const slotsDia = slotsCruPorDia[dia] || {};

    // Slots extras da pessoa com sigla REAL — o placeholder gerado (sigla '')
    // NUNCA é apagado: é ele que mantém a linha viva com células vazias.
    const slotsAfetados = Object.entries(slotsDia)
      .filter(([, s]) => slotPertenceAPessoa(s, buscaP))
      .filter(([, s]) => isSlotExtra(s))
      .filter(([, s]) => String(s?.sigla || '') !== '');

    if (siglasAtuais && slotsAfetados.length === 0) {
      alert("Este extra tem substituições/ocorrências manuais. Use a vista 'Dia' para editá-lo com segurança.");
      setRefreshChave(k => k + 1);
      return;
    }

    try {
      const anoMes = dataSelecionada.substring(0, 7);
      const slug = getSlugCategoria(categoriaAtiva);
      const mesRef = doc(db, "escalas", slug, "meses", anoMes);

      const dadosGravacao = {};
      // 1. Remove os slots extras antigos que formavam o valor atual da célula
      slotsAfetados.forEach(([id]) => { dadosGravacao[id] = deleteField(); });

      // 2. Grava o novo slot EXTRA determinístico {nome}_EX_{sigla}
      if (novaSigla) {
        const t = DICIONARIO_SIGLAS_DASH[novaSigla] || { nome: novaSigla, inicio: '', fim: '', tipo: 'plantonista' };
        const idNovo = `${buscaP}_EX_${novaSigla}`;
        dadosGravacao[idNovo] = {
          id: idNovo,
          seq: Object.keys(slotsDia).length + 1,
          uid: "",
          busca: buscaP,
          cadastradoEm: new Date().toISOString(),
          categoria: SLUG_CATEGORIA[slug] || categoriaAtiva,
          data: `${anoMes}-${dia}`,
          horario: `${t.inicio} às ${t.fim}`,
          nome: `${nomeProfissional.toUpperCase()} [EXTRA]`,
          sigla: novaSigla,
          status: "Confirmado",
          tipo: t.tipo,
          turno: t.nome,
          extra: true,
          observacao: "",
          editadoNaGrade: true,
          modificadoEm: new Date().toISOString()
        };
      }

      // 🧹 Limpeza: slots sem nome são órfãos (não pertencem a ninguém, só geram
      // linha fantasma) — aproveitam qualquer edição do dia para serem removidos
      Object.entries(slotsDia).forEach(([id, s]) => {
        if (String(s?.nome ?? '').trim() === '') dadosGravacao[id] = deleteField();
      });

      await setDoc(mesRef, {
        ultimaAtualizacao: new Date().toISOString(),
        dias: { [dia]: dadosGravacao }
      }, { merge: true });

      // 🔄 Atualização LOCAL (sem flash): aplica o mesmo payload ao estado e
      // recalcula os agregados — sem loading e sem refetch do mês
      const sentinel = deleteField();
      const slotsCruNovo = {
        ...slotsCruPorDia,
        [dia]: { ...(slotsCruPorDia[dia] || {}), ...dadosGravacao }
      };
      Object.keys(slotsCruNovo[dia]).forEach(id => {
        if (slotsCruNovo[dia][id] === sentinel) delete slotsCruNovo[dia][id];
      });
      setSlotsCruPorDia(slotsCruNovo);
      const { regulares, extras } = processarSlotsCru(slotsCruNovo);
      setPlantoesDoMes(regulares);
      setExtrasDoMes(extras);
    } catch (error) {
      console.error("Erro ao editar célula da tabela de extras:", error);
      alert("Erro ao salvar a edição. Verifique o console.");
      setRefreshChave(k => k + 1); // erro → re-sincroniza com o banco
    }
  };

  // ===== CRIAR LINHA NA TABELA PRINCIPAL (placeholder com células vazias) =====
  const adicionarLinhaRegular = async (nomeProfissional) => {
    if (!nomeProfissional) return;
    const anoMes = dataSelecionada.substring(0, 7);
    const slug = getSlugCategoria(categoriaAtiva);
    const mesRef = doc(db, "escalas", slug, "meses", anoMes);

    // 1. Resolve o cadastro a partir do rótulo recebido (que já traz a matrícula)
    let base = nomeBaseServidor(nomeProfissional);
    const matDoRotulo = identidadeLinha(nomeProfissional).matricula;

    const permitidas = categoriasPermitidas(categoriaAtiva);
    const profBase = (listaProfissionais || []).find(p => {
      if (!p || !permitidas.includes(p.categoria)) return false;
      const id = identidadeLinha(rotuloServidor(p));
      if (id.nome !== identidadeLinha(nomeProfissional).nome) return false;
      return !matDoRotulo || id.matricula === String(matDoRotulo).replace(/^0+/, '');
    });

    // 2. Rede de segurança: se o rótulo veio sem número, busca no cadastro
    let matriculaLinha = matDoRotulo;
    if (!matriculaLinha && profBase) {
      matriculaLinha = String(profBase.matricula || '').replace(/\D/g, '')
        || (Array.isArray(profBase.matriculas)
              ? String(profBase.matriculas[0] || '').replace(/\D/g, '')
              : '');
    }

    // 3. Rótulo final — sempre "NOME MATRÍCULA" quando houver matrícula
    const nomeLinha = matriculaLinha ? `${base} ${matriculaLinha}` : base;
    const buscaP = normalizarBuscaEscala(nomeLinha);
    const idPlaceholder = `${buscaP}_GERADO`;

    try {
      await setDoc(mesRef, {
        categoria: SLUG_CATEGORIA[slug] || categoriaAtiva,
        ano: parseInt(anoMes.split('-')[0], 10),
        mes: parseInt(anoMes.split('-')[1], 10),
        ultimaAtualizacao: new Date().toISOString(),
        dias: { "01": { [idPlaceholder]: {
          id: idPlaceholder,
          seq: 0,
          uid: "",
          busca: buscaP,
          cadastradoEm: new Date().toISOString(),
          categoria: SLUG_CATEGORIA[slug] || categoriaAtiva,
          data: `${anoMes}-01`,
          horario: "",
          nome: nomeLinha,
          matricula: matriculaLinha,
          sigla: "",
          status: "Confirmado",
          tipo: "plantonista",
          turno: "",
          extra: false,
          gerado: true,
          observacao: ""
        } } }
      }, { merge: true });
      setRefreshChave(k => k + 1);
    } catch (error) {
      console.error("Erro ao criar linha na grade principal:", error);
      alert("Erro ao criar a linha. Verifique o console.");
    }
  };

  // ===== EXCLUIR LINHA NA TABELA PRINCIPAL (apaga TODOS os regulares da pessoa no mês) =====
  const excluirLinhaRegular = async (nomeProfissional) => {
    if (!nomeProfissional) return;

    const buscaP = normalizarBuscaEscala(nomeProfissional);
    const anoMes = dataSelecionada.substring(0, 7);
    const slug = getSlugCategoria(categoriaAtiva);
    const mesRef = doc(db, "escalas", slug, "meses", anoMes);

    // Slots REGULARES da pessoa (não-extras) — placeholders gerados incluídos
    const deletions = {};
    let totalSlots = 0;
    Object.entries(slotsCruPorDia).forEach(([dia, slotsDia]) => {
      Object.entries(slotsDia || {}).forEach(([id, s]) => {
        if (slotPertenceAPessoa(s, buscaP) && !isSlotExtra(s)) {
          if (!deletions[dia]) deletions[dia] = {};
          deletions[dia][id] = deleteField();
          totalSlots += 1;
        }
      });
    });

    if (totalSlots === 0) {
      alert(`Nenhum plantão regular de ${nomeProfissional} encontrado neste mês.`);
      return;
    }

    if (!window.confirm(`Remover ${nomeProfissional} da grade mensal de ${dataSelecionada.substring(0, 7)}?\n\n${totalSlots} slot(s) regular(is) serão apagados no mês.\n\n⚠️ Slots com trocas compostas ("X (D) / Y (N)") não são removidos aqui — trate-os pela vista "Dia".`)) return;

    setIsLoadingMes(true);
    try {
      await setDoc(mesRef, { dias: deletions }, { merge: true });
      setRefreshChave(k => k + 1);
    } catch (error) {
      console.error("Erro ao excluir linha da grade principal:", error);
      alert("Erro ao excluir a linha. Verifique o console.");
    } finally {
      setIsLoadingMes(false);
    }
  };

  // ===== CRIAR LINHA NA TABELA DE EXTRAS (placeholder com células vazias) =====
  const adicionarLinhaExtra = async (nomeProfissional) => {
    if (!nomeProfissional) return;
    const anoMes = dataSelecionada.substring(0, 7);
    const slug = getSlugCategoria(categoriaAtiva);
    const mesRef = doc(db, "escalas", slug, "meses", anoMes);

    // 1. Resolve o cadastro a partir do rótulo "NOME MATRÍCULA" recebido
    const base = nomeBaseServidor(nomeProfissional);
    const idRotulo = identidadeLinha(nomeProfissional);
    const matDoRotulo = idRotulo.matricula;

    const permitidas = categoriasPermitidas(categoriaAtiva);
    const profBase = (listaProfissionais || []).find(p => {
      if (!p || !p.nome || !permitidas.includes(p.categoria)) return false;
      const id = identidadeLinha(rotuloServidor(p));
      if (id.nome !== idRotulo.nome) return false;
      return !matDoRotulo || id.matricula === String(matDoRotulo).replace(/^0+/, '');
    });

    // 2. Rede de segurança: rótulo sem número → busca no cadastro
    let matriculaLinha = matDoRotulo;
    if (!matriculaLinha && profBase) {
      matriculaLinha = String(profBase.matricula || '').replace(/\D/g, '')
        || (Array.isArray(profBase.matriculas)
              ? String(profBase.matriculas[0] || '').replace(/\D/g, '')
              : '');
    }

    // 3. Rótulo final — sempre "NOME MATRÍCULA" quando houver matrícula
    const nomeLinha = matriculaLinha ? `${base} ${matriculaLinha}` : base;
    const buscaP = normalizarBuscaEscala(nomeLinha);
    const idPlaceholder = `${buscaP}_EX_GERADO`;

    try {
      await setDoc(mesRef, {
        categoria: SLUG_CATEGORIA[slug] || categoriaAtiva,
        ano: parseInt(anoMes.split('-')[0], 10),
        mes: parseInt(anoMes.split('-')[1], 10),
        ultimaAtualizacao: new Date().toISOString(),
        dias: { "01": { [idPlaceholder]: {
          id: idPlaceholder,
          seq: 0,
          uid: "",
          busca: buscaP,
          cadastradoEm: new Date().toISOString(),
          categoria: SLUG_CATEGORIA[slug] || categoriaAtiva,
          data: `${anoMes}-01`,
          horario: "",
          nome: `${nomeLinha} [EXTRA]`,
          matricula: matriculaLinha,
          sigla: "",       // célula vazia — a linha existe, os dias ficam a preencher
          status: "Confirmado",
          tipo: "plantonista",
          turno: "",
          extra: true,     // 🚩 linha da tabela de EXTRAS
          gerado: true,    // marcador do placeholder que sustenta a linha
          observacao: ""
        } } }
      }, { merge: true });
      setRefreshChave(k => k + 1);
    } catch (error) {
      console.error("Erro ao criar linha extra:", error);
      alert("Erro ao criar a linha. Verifique o console.");
    }
  };

  // ===== EXCLUIR LINHA NA TABELA DE EXTRAS (apaga TODOS os extras da pessoa no mês) =====
  const excluirLinhaExtra = async (nomeProfissional) => {
    if (!nomeProfissional) return;
    if (!window.confirm(`Remover ${nomeProfissional} da tabela de extras de ${dataSelecionada.substring(0, 7)}?\n\nTodos os plantões extras deste servidor no mês serão apagados.`)) return;

    const buscaP = normalizarBuscaEscala(nomeProfissional);
    const anoMes = dataSelecionada.substring(0, 7);
    const slug = getSlugCategoria(categoriaAtiva);
    const mesRef = doc(db, "escalas", slug, "meses", anoMes);

    const deletions = {}; // { dia: { id: deleteField() } }
    Object.entries(slotsCruPorDia).forEach(([dia, slotsDia]) => {
      Object.entries(slotsDia || {}).forEach(([id, s]) => {
        if (slotPertenceAPessoa(s, buscaP) && isSlotExtra(s)) {
          if (!deletions[dia]) deletions[dia] = {};
          deletions[dia][id] = deleteField();
        }
      });
    });

    if (Object.keys(deletions).length === 0) {
      alert("Nenhum extra encontrado para este servidor neste mês.");
      return;
    }

    setIsLoadingMes(true);
    try {
      await setDoc(mesRef, { dias: deletions }, { merge: true });
      setRefreshChave(k => k + 1);
    } catch (error) {
      console.error("Erro ao excluir linha de extras:", error);
      alert("Erro ao excluir a linha. Verifique o console.");
    } finally {
      setIsLoadingMes(false);
    }
  };

  // Duração em horas de uma sigla, pelo dicionário (trata virada de dia, ex. 19:00 às 07:00 = 12h)
  const calcularHorasSigla = (sigla) => {
    if (!sigla) return 0;
    const t = DICIONARIO_SIGLAS_DASH[sigla];
    if (!t?.inicio || !t?.fim) return 0;
    const [hi, mi] = t.inicio.split(':').map(Number);
    const [hf, mf] = t.fim.split(':').map(Number);
    let mins = (hf * 60 + mf) - (hi * 60 + mi);
    if (mins <= 0) mins += 24 * 60;
    return mins / 60;
  };

  // ===== SALVAR EDIÇÃO DIRETA DE CÉLULA NA GRADE MENSAL (estilo Excel, sem flash) =====
  // 🆕 ATM: digitar ATM grava o slot no MESMO formato do modal de ocorrências
  // (nome com tag [ATESTADO] + herança de turno/horário do slot removido) —
  // assim o atestado aparece na vista Dia e decodifica como ATM na grade mensal.
  const salvarEdicaoCelula = async (nomeProfissional, dia, siglasAtuais, novaSigla) => {
    if (novaSigla === siglasAtuais) return;

    const buscaP = normalizarBuscaEscala(nomeProfissional);
    const slotsDia = slotsCruPorDia[dia] || {};

    // Slots crus que produzem o valor DESTA célula: da pessoa, sem ser extra,
    // sem ser placeholder (sigla vazia sustenta a linha gerada)
    const slotsAfetados = Object.entries(slotsDia)
      .filter(([, s]) => slotPertenceAPessoa(s, buscaP))
      .filter(([, s]) => !(s?.extra === true || String(s?.nome || '').includes('[EXTRA]')))
      .filter(([, s]) => !(String(s?.sigla || '') === '' && !String(s?.nome || '').includes('[')));

    // Caso complexo (substituições parciais / cobrindo): o valor vem de slot composto,
    // que não é seguro editar inline → orienta para a vista diária e reverte o campo
    if (siglasAtuais && slotsAfetados.length === 0) {
      alert("Este plantão tem substituições/ocorrências manuais. Use a vista 'Dia' para editá-lo com segurança.");
      setRefreshChave(k => k + 1);
      return;
    }

    try {
      const anoMes = dataSelecionada.substring(0, 7);
      const slug = getSlugCategoria(categoriaAtiva);
      const mesRef = doc(db, "escalas", slug, "meses", anoMes);

      const dadosGravacao = {};
      const slotBase = slotsAfetados.length > 0 ? slotsAfetados[0][1] : null; // 🆕 herança p/ ATM

      // 🆕 Turno REAL de origem, para a herança de carga de FE / FA / ATM.
      // Resolve em CADEIA: se a própria célula já estava em FE/FA/ATM, usa a
      // herança que ela carrega — sem isso, editar FE → FA perderia o turno.
      const SIGLAS_HERANCA = ['FE', 'FA', 'ATM'];
      const siglaDireta = String(slotBase?.sigla || '').trim().toUpperCase();
      const siglaHerdada = String(slotBase?.siglaOriginal || '').trim().toUpperCase();
      const turnoOrigem = (() => {
        if (siglaDireta && siglaDireta !== 'F'
            && !SIGLAS_HERANCA.includes(siglaDireta)
            && DICIONARIO_SIGLAS_DASH[siglaDireta]) return siglaDireta;
        if (siglaHerdada && DICIONARIO_SIGLAS_DASH[siglaHerdada]) return siglaHerdada;
        return '';
      })();

      // Sinalização a disparar depois do salvamento (sigla de herança sem turno)
      let avisoSemHeranca = null;
      // 1. Remove os slots antigos que formavam o valor atual da célula
      slotsAfetados.forEach(([id]) => { dadosGravacao[id] = deleteField(); });

      // 🧹 Limpeza de órfãos ANTES do novo slot (garante que o deleteField
      // nunca sobrescreva o objeto do slot novo no mesmo id)
      Object.entries(slotsDia).forEach(([id, s]) => {
        if (String(s?.nome ?? '').trim() === '') dadosGravacao[id] = deleteField();
      });

      // 2. Grava o novo slot determinístico (célula não-vazia)
      if (novaSigla) {
        const ehParcial = ehAtestadoParcial(novaSigla, DICIONARIO_SIGLAS_DASH);
        const turnoTrabalhado = ehParcial ? novaSigla.slice(0, -3) : '';
        const ehAtestado = novaSigla === 'ATM';
        const ehFalta = novaSigla === 'F';
        const ehFeriado = novaSigla === 'FE';
        const ehFolgaAniv = novaSigla === 'FA';
        const ehHerdaTurno = ehAtestado || ehFalta || ehFeriado || ehFolgaAniv || ehParcial;
        const ehTagNoNome = ehAtestado || ehFalta;   // composta NÃO vira linha própria

        const horasDe = (sg) =>
          DICIONARIO_SIGLAS_DASH[String(sg || '').toUpperCase()]?.horas || 0;

        // 🆕 Atestado parcial precisa de origem e de uma parte trabalhada menor
        // que o plantão. Sem isso não há o que herdar.
        if (ehParcial) {
          if (!turnoOrigem) {
            alert(
              `Atestado parcial (${novaSigla}) precisa do plantão de origem.\n\n` +
              `Digite primeiro o plantão do servidor (D, DN, M...) e depois ${novaSigla}.`
            );
            setRefreshChave(k => k + 1);
            return;
          }
          const hOrig = horasDe(turnoOrigem);
          const hTrab = horasDe(turnoTrabalhado);
          if (!hTrab || hTrab >= hOrig) {
            alert(
              `Atestado parcial inválido: ${turnoTrabalhado} tem ${hTrab}h e o plantão ` +
              `original (${turnoOrigem}) tem ${hOrig}h.\n\n` +
              `A parte trabalhada precisa ser menor que o plantão, senão não sobra ` +
              `período para o atestado.`
            );
            setRefreshChave(k => k + 1);
            return;
          }
        }

        const t = DICIONARIO_SIGLAS_DASH[novaSigla]
          || (ehParcial ? DICIONARIO_SIGLAS_DASH[turnoTrabalhado] : null)
          || {
            nome: ehAtestado ? 'Atestado' : ehFalta ? 'Falta' : ehFeriado ? 'Feriado'
              : ehFolgaAniv ? 'Folga Aniversário' : novaSigla,
            inicio: '', fim: '', tipo: 'plantonista'
          };

        const idNovo = ehAtestado ? `${buscaP}_ATESTADO`
          : ehFalta ? `${buscaP}_FALTOU`
          : `${buscaP}_${novaSigla}`;

        const slotNovo = {
          id: idNovo,
          seq: Object.keys(slotsDia).length + 1,
          uid: slotBase?.uid || "",
          busca: buscaP,
          cadastradoEm: new Date().toISOString(),
          categoria: SLUG_CATEGORIA[slug] || categoriaAtiva,
          data: `${anoMes}-${dia}`,
          // FE/FA/composta gravam a PRÓPRIA sigla → a célula mostra o rótulo
          sigla: ehAtestado ? (slotBase?.sigla || 'ATM') : novaSigla,
          turno: ehParcial ? `${t.nome} + Atestado`
            : ehAtestado ? (slotBase?.turno || 'Atestado')
            : ehFalta ? (slotBase?.turno || 'Falta')
            : ehFeriado ? 'Feriado'
            : ehFolgaAniv ? 'Folga Aniversário'
            : t.nome,
          horario: ehParcial ? (slotBase?.horario || `${t.inicio} às ${t.fim}`)
            : ehAtestado ? (slotBase?.horario || 'Atestado')
            : ehFalta ? (slotBase?.horario || 'Falta')
            : ehHerdaTurno ? (slotBase?.horario || '')
            : `${t.inicio} às ${t.fim}`,
          // SÓ ATM e F ganham tag no nome
          nome: ehTagNoNome
            ? `${nomeProfissional.toUpperCase()} ${ehAtestado ? '[ATESTADO]' : '[FALTOU]'}`
            : nomeProfissional.toUpperCase(),
          status: "Confirmado",
          tipo: ehHerdaTurno ? (slotBase?.tipo || t.tipo) : t.tipo,
          extra: false,
          observacao: "",
          editadoNaGrade: true,
          modificadoEm: new Date().toISOString()
        };

        // Carga original preservada para soma de horas
        if (ehParcial) {
          slotNovo.siglaOriginal = turnoOrigem;
          slotNovo.turnoTrabalhado = turnoTrabalhado;
          slotNovo.statusAlteracao = 'Atestado parcial';
        } else if (ehFeriado || ehFolgaAniv) {
          slotNovo.siglaOriginal = turnoOrigem;
          slotNovo.statusAlteracao = ehFeriado ? 'Feriado' : 'Folga Aniversário';
        } else if (ehTagNoNome) {
          slotNovo.nomeOriginal = slotBase?.nome || nomeProfissional.toUpperCase();
          slotNovo.statusAlteracao = ehAtestado ? 'Atestado' : 'Falta';
          if (ehAtestado) slotNovo.siglaOriginal = turnoOrigem;
        }

        // FE / FA / ATM sem turno de origem somam 0h (a composta é bloqueada acima)
        if ((ehAtestado || ehFeriado || ehFolgaAniv) && !turnoOrigem) {
          avisoSemHeranca = `${novaSigla} no dia ${dia}`;
        }

        dadosGravacao[idNovo] = slotNovo;
      }

      await setDoc(mesRef, {
        ultimaAtualizacao: new Date().toISOString(),
        dias: { [dia]: dadosGravacao }
      }, { merge: true });

      // 🔄 Atualização LOCAL (sem flash): aplica o mesmo payload ao estado e
      // recalcula os agregados — sem loading e sem refetch do mês
      const sentinel = deleteField();
      const slotsCruNovo = {
        ...slotsCruPorDia,
        [dia]: { ...(slotsCruPorDia[dia] || {}), ...dadosGravacao }
      };
      Object.keys(slotsCruNovo[dia]).forEach(id => {
        if (slotsCruNovo[dia][id] === sentinel) delete slotsCruNovo[dia][id];
      });
      setSlotsCruPorDia(slotsCruNovo);
      const { regulares, extras } = processarSlotsCru(slotsCruNovo);
      setPlantoesDoMes(regulares);
      setExtrasDoMes(extras);

      // 🆕 Sinalização explícita: sigla de herança sobre célula vazia → 0h
      if (avisoSemHeranca) {
        alert(
          `⚠️ ${avisoSemHeranca}:\n\n` +
          `FE, FA e ATM herdam a carga do turno que estava na célula. Como ela ` +
          `estava vazia, este dia está somando 0h.\n\n` +
          `Para corrigir: digite o turno real (D, N, DN, M, T...) e depois ` +
          `marque a sigla novamente.`
        );
      }
    } catch (error) {
      console.error("Erro ao editar célula da grade:", error);
      alert("Erro ao salvar a edição. Verifique o console.");
      setRefreshChave(k => k + 1); // erro → re-sincroniza com o banco
    }
  };

  // 🌴 Constrói os segmentos da linha: dias normais + períodos de afastamento contíguos.
  // Cada trecho de férias/licença vira UM segmento → renderiza como UMA célula com colSpan.
  // O mapa pode conter `true` (férias), `'licenca'` (licença) ou `'ferias'`.
  // Segmentos consecutivos do MESMO tipo são fundidos; tipos diferentes quebram o trecho.
  const construirSegmentos = (feriasMap, totalDias) => {
    const tipoDe = (valor) => {
      if (!valor) return null;
      return valor === 'licenca' ? 'licenca' : 'ferias'; // true, 'ferias' e qualquer truthy → férias
    };
    const segs = [];
    let i = 0;
    while (i < totalDias) {
      const tipoAtual = tipoDe(feriasMap[(i + 1).toString().padStart(2, '0')]);
      if (tipoAtual) {
        let len = 1;
        while (
          i + len < totalDias &&
          tipoDe(feriasMap[(i + len + 1).toString().padStart(2, '0')]) === tipoAtual
        ) len++;
        segs.push({ tipo: tipoAtual, inicio: i, len });
        i += len;
      } else {
        segs.push({ tipo: 'dia', i });
        i++;
      }
    }
    return segs;
  };

  // Motivos únicos de um segmento mesclado (seg.inicio é 0-based, seg.len em dias).
  // Licenças consecutivas com motivos diferentes são unidas por " · ".
  const motivosDoSegmento = (mapaMotivos, seg) => {
    const unicos = [];
    for (let k = 0; k < seg.len; k++) {
      const dia = String(seg.inicio + k + 1).padStart(2, '0');
      const m = mapaMotivos?.[dia];
      if (m && !unicos.includes(m)) unicos.push(m);
    }
    return unicos.join(' · ');
  };

  // ===== TARIFAS DE PLANTÃO EXTRA (por hora) =====
  // Valores do PDF; divididos pela carga do plantão para dar R$/hora.
  const TARIFAS_EXTRAS = {
    'Téc. Enfermagem':     { 4: 65.00, 6: 97.50, 8: 130.00, 12: 195.00, 24: 390.00 },
    'Enfermeiro':          { 4: 130.00, 6: 195.00, 8: 260.00, 12: 390.00, 24: 780.00 },
    'Médico':              { 4: 477.10, 6: 715.00, 8: 954.20, 12: 1430.00, 24: 2860.00 }, // clínico geral
    'Médico Especialista': { 4: 607.10, 6: 910.00, 8: 1214.20, 12: 1820.00, 24: 3640.00 }
  };

  const valorHoraExtra = (classe, horas) => {
    const tab = TARIFAS_EXTRAS[classe];
    if (!tab) return 0;
    // tarifa/hora = valor da carga de 24h / 24 (é linear em todas as classes)
    return horas * (tab[24] / 24);
  };
  
  // ===== FRACIONAMENTO DE HORAS EXTRAS NA VIRADA DA MEIA-NOITE =====
  // 50%: seg 00h → sáb 23h59 · 100%: domingo inteiro e feriado inteiro
  const fracionarHorasExtras = (dataISO, inicio, fim, feriadosSet) => {
    const [hi, mi] = String(inicio || '00:00').split(':').map(Number);
    const [hf, mf] = String(fim || '00:00').split(':').map(Number);
    if ([hi, mi, hf, mf].some(n => Number.isNaN(n))) return { horas50: 0, horas100: 0 };

    const inicioMin = hi * 60 + mi;
    let fimMin = hf * 60 + mf;
    if (fimMin <= inicioMin) fimMin += 24 * 60; // atravessa a meia-noite

    const base = new Date(`${dataISO}T00:00:00`);
    const isoLocal = (d) =>
      `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    let horas50 = 0, horas100 = 0;
    let minAtual = inicioMin;
    let restante = fimMin - inicioMin;

    while (restante > 0) {
      const diaOffset = Math.floor(minAtual / (24 * 60));
      const minNoDia = minAtual % (24 * 60);
      const d = new Date(base);
      d.setDate(d.getDate() + diaOffset);
      const isoDia = isoLocal(d);
      const dow = d.getDay(); // 0 = domingo

      const eh100 = feriadosSet.has(isoDia) || dow === 0;
      // consome até o fim da hora corrente (bloco máximo de 60 min)
      const passo = Math.min(60 - (minNoDia % 60), restante);

      if (eh100) horas100 += passo / 60; else horas50 += passo / 60;
      minAtual += passo;
      restante -= passo;
    }
    return { horas50, horas100 };
  };

  // ===== HORAS NOTURNAS =====
  // N = 8h · DN = 8h (contém a noite) · ATM/F/FE/FA não contam
  const horasNoturnasServidor = (buscaP) => {
    let total = 0;
    Object.values(slotsCruPorDia).forEach(slots => {
      Object.values(slots || {}).forEach(s => {
        if (!s || s.busca !== buscaP) return;
        const nomeStr = String(s.nome || '').toUpperCase();
        const sigla = String(s.sigla || '').toUpperCase();
        if (nomeStr.includes('[FALTOU]') || nomeStr.includes('[ATESTADO]')) return;
        if (sigla === 'F' || sigla === 'ATM' || sigla === 'FE' || sigla === 'FA') return;
        if (sigla === 'N' || sigla === 'DN') { total += 8; return; }
        // nome composto "(D) / (N)" → conta só a parte da noite
        if (nomeStr.includes(' / ') && nomeStr.includes('(N)')) total += 8;
      });
    });
    return total;
  };

  const salvarTrocaPlantao = async () => {
    console.log("RAIO-X DO PLANTAO:", plantaoEditado);
    if (!plantaoEditado?.id) return;
    if (statusPlantonista === 'Normal' && !novoPlantonista.trim()) {
      alert("Por favor, selecione o nome do novo plantonista.");
      return;
    }

    // 🚩 Este slot é EXTRA? (flag nova OU tag legada no nome)
    const ehExtra = plantaoEditado.extra === true || String(plantaoEditado.nomeAtual || '').includes('[EXTRA]');

    // ======================================================
    // 1. LAVA JATO COMPLETO — agora remove também [EXTRA]
    // ======================================================
    const nomeLimpo = limparNomeTags(plantaoEditado.nomeAtual);

    let nomeFinal = "";

    // ======================================================
    // 2. REGRA SIMPLIFICADA
    // ======================================================
    if (statusPlantonista === 'Feriado') {
      nomeFinal = `${nomeLimpo} [FERIADO]`;
    } 
    else if (statusPlantonista === 'FolgaAniv') {
      nomeFinal = `${nomeLimpo} [FOLGA ANIVERSARIO]`;
    } 
    else if (statusPlantonista === 'Falta') {
      nomeFinal = `${nomeLimpo} [FALTOU]`;
    } 
    else if (statusPlantonista === 'Atestado') {
      if (tipoTrocaPlantao === 'Dia') nomeFinal = `${nomeLimpo} [ATESTADO] (D) / ${nomeLimpo} (N)`;
      else if (tipoTrocaPlantao === 'Noite') nomeFinal = `${nomeLimpo} (D) / ${nomeLimpo} [ATESTADO] (N)`;
      else nomeFinal = `${nomeLimpo} [ATESTADO]`;
    } 
    else {
      const novo = novoPlantonista.trim();
      if (tipoTrocaPlantao === 'Dia') nomeFinal = `${novo} (D) / ${nomeLimpo} (N)`;
      else if (tipoTrocaPlantao === 'Noite') nomeFinal = `${nomeLimpo} (D) / ${novo} (N)`;
      else nomeFinal = novo; // Total
    }

    // 🚩 EXTRA pós-troca:
    //   • Total (nome simples) → mantém o sufixo [EXTRA] visível
    //   • Parcial (nome composto) → SEM tag no nome (quebraria o parse " / ");
    //     a classificação fica garantida pela flag `extra` gravada abaixo
    if (ehExtra && statusPlantonista === 'Normal' && tipoTrocaPlantao === 'Total') {
      nomeFinal = `${nomeFinal} [EXTRA]`;
    }

    // ======================================================
    // 3. ATUALIZA A TELA
    // ======================================================
    setPlantoesDoDia(listaAnterior => 
      listaAnterior.map(plantao => {
        if (plantao.id === plantaoEditado.id) return { ...plantao, nome: nomeFinal, extra: ehExtra };
        return plantao;
      })
    );

    // ======================================================
    // 4. GRAVA SÓ OS CAMPOS AFETADOS (setDoc + merge profundo)
    // updateDoc com caminho pontilhado ("dias.05.ID.nome") quebra se o ID
    // contiver [ ] . etc. — o setDoc com merge grava apenas este slot,
    // preservando todo o resto do documento mensal.
    // ======================================================
    try {
      const anoMes = dataSelecionada.substring(0, 7);
      const dia = plantaoEditado.dia || dataSelecionada.split('-')[2];
      const slug = getSlugCategoria(categoriaAtiva);
      const mesRef = doc(db, "escalas", slug, "meses", anoMes);
      const idTurno = plantaoEditado.id;

      const camposSlot = {
        nome: nomeFinal,
        nomeOriginal: plantaoEditado.nomeAtual,
        statusAlteracao: statusPlantonista,
        modificadoEm: new Date().toISOString(),
        extra: ehExtra
      };
      // Troca Total "Normal": o slot passa a pertencer ao novo plantonista
      if (statusPlantonista === 'Normal' && tipoTrocaPlantao === 'Total') {
        camposSlot.busca = normalizarBuscaEscala(novoPlantonista.trim());
        camposSlot.uid = ""; // libera o rematch do login para o novo plantonista
      }

      await setDoc(mesRef, {
        dias: { [dia]: { [idTurno]: camposSlot } }
      }, { merge: true });
      console.log("✅ Atualização salva no Firebase com sucesso!");
    } catch (error) {
      console.error("❌ Erro ao salvar troca no Firebase:", error);
      alert("Erro ao salvar a troca. Verifique o console e tente novamente.");
    }

    setIsEditModalOpen(false);
  };

  const adicionarPlantonistaExtra = async () => {
    if (!extraNome.trim()) {
      alert("Por favor, digite o nome do plantonista extra.");
      return;
    }

    let horario, turnoFormatado;
    switch (extraTurno) {
      case 'DN': horario = '07:00 às 07:00'; turnoFormatado = 'Plantão 24h'; break;
      case 'D':  horario = '07:00 às 19:00'; turnoFormatado = 'Plantão Dia'; break;
      case 'N':  horario = '19:00 às 07:00'; turnoFormatado = 'Plantão Noite'; break;
      case 'M':  horario = '07:00 às 13:00'; turnoFormatado = 'Plantão Manhã'; break;
      case 'T':  horario = '13:00 às 19:00'; turnoFormatado = 'Plantão Tarde'; break;
      default:   horario = '07:00 às 19:00'; turnoFormatado = 'Plantão Dia';
    }

    const nomeBase = extraNome.trim().toUpperCase();
    const novoId = `${normalizarBuscaEscala(nomeBase)}_EXTRA_${Date.now()}`;

    // 🆕 Ordena o extra como último card do dia
    const proximoSeq = plantoesDoDia.reduce((m, p) => Math.max(m, p.seq || 0), 0) + 1;

    const novoPlantaoDB = {
      id: novoId,
      uid: "",
      busca: normalizarBuscaEscala(extraNome.trim()),
      cadastradoEm: new Date().toISOString(),
      categoria: categoriaAtiva,
      data: dataSelecionada,
      horario: horario,
      turno: turnoFormatado,
      nome: `${nomeBase} [EXTRA]`,
      sigla: extraTurno,
      status: "Confirmado",
      tipo: "plantao_extra",
      extra: true,        // 🚩 flag — classificação independe da tag no nome
      seq: proximoSeq,    // 🆕 ordem de exibição dentro do dia
      observacao: ""
    };

    // 1. ATUALIZA A TELA INSTANTANEAMENTE
    const diaExtra = dataSelecionada.split('-')[2];
    setPlantoesDoDia([...plantoesDoDia, { id: novoId, dia: diaExtra, ...novoPlantaoDB }]);

    // 2. GRAVA SÓ O TURNO EXTRA (merge profundo preserva os demais dias/turnos)
    try {
      const anoMes = dataSelecionada.substring(0, 7);
      const slug = getSlugCategoria(categoriaAtiva);
      const mesRef = doc(db, "escalas", slug, "meses", anoMes);
      await setDoc(mesRef, {
        categoria: SLUG_CATEGORIA[slug] || categoriaAtiva,
        ano: parseInt(anoMes.split('-')[0], 10),
        mes: parseInt(anoMes.split('-')[1], 10),
        ultimaAtualizacao: new Date().toISOString(),
        dias: { [diaExtra]: { [novoId]: novoPlantaoDB } }
      }, { merge: true });
      console.log("✅ Plantonista Extra gravado no documento mensal!");
    } catch (error) {
      console.error("❌ Erro ao criar Extra no Firebase:", error);
      alert("Erro ao gravar o extra. Verifique o console e tente novamente.");
    }
    setIsExtraModalOpen(false);
    setExtraNome("");
    setExtraTurno("DN");
  };

  const excluirPlantonista = async () => {
    console.log("RAIO-X EXCLUSÃO:", { id: plantaoEditado?.id, sigla: plantaoEditado?.sigla, turno: plantaoEditado?.turno, tipoExclusao: tipoExclusaoPlantao });
    if (!plantaoEditado?.id) return;

    const ehExtra = plantaoEditado.extra === true || String(plantaoEditado.nomeAtual || '').includes('[EXTRA]');
    const ehDN = plantaoEditado.sigla === 'DN';

    // 🧼 Lava jato completo (remove [FALTOU] [ATESTADO] [EXCLUÍDO] [EXTRA] e desmembramentos)
    const nomeLimpo = limparNomeTags(plantaoEditado.nomeAtual);

    // Monta o nome final conforme o período escolhido no seletor
    let nomeFinal;
    if (ehDN && tipoExclusaoPlantao === 'Dia') {
      nomeFinal = `${nomeLimpo} [EXCLUÍDO] (D) / ${nomeLimpo} (N)`;
    } else if (ehDN && tipoExclusaoPlantao === 'Noite') {
      nomeFinal = `${nomeLimpo} (D) / ${nomeLimpo} [EXCLUÍDO] (N)`;
    } else {
      nomeFinal = `${nomeLimpo} [EXCLUÍDO]`; // Total
    }

    const confirmar = window.confirm(
      `Excluir ${plantaoEditado.nomeAtual} da escala de ${plantaoEditado.turno}?\n\nO plantonista será removido da escala e a exclusão registrada no relatório de auditoria.`
    );
    if (!confirmar) return;

    try {
      const anoMes = dataSelecionada.substring(0, 7);
      const dia = plantaoEditado.dia || dataSelecionada.split('-')[2];
      const slug = getSlugCategoria(categoriaAtiva);
      const mesRef = doc(db, "escalas", slug, "meses", anoMes);
      const idTurno = plantaoEditado.id;

      await setDoc(mesRef, {
        dias: { [dia]: { [idTurno]: {
          nome: nomeFinal,
          nomeOriginal: plantaoEditado.nomeAtual,
          statusAlteracao: 'Excluído',
          modificadoEm: new Date().toISOString(),
          extra: ehExtra
        } } }
      }, { merge: true });

      // Exclusão TOTAL: remove o card da escala do dia
      // Exclusão PARCIAL (DN): mantém o card mostrando o período excluído
      if (ehDN && tipoExclusaoPlantao !== 'Total') {
        setPlantoesDoDia(listaAnterior =>
          listaAnterior.map(plantao =>
            plantao.id === plantaoEditado.id ? { ...plantao, nome: nomeFinal } : plantao
          )
        );
      } else {
        setPlantoesDoDia(listaAnterior =>
          listaAnterior.filter(plantao => plantao.id !== plantaoEditado.id)
        );
      }
      console.log("✅ Plantonista excluído da escala com registro de auditoria!");
    } catch (error) {
      console.error("❌ Erro ao excluir plantonista da escala:", error);
      alert("Erro ao excluir o plantonista. Verifique o console.");
      return;
    }

    setMostrarSeletorExclusao(false);
    setIsEditModalOpen(false);
  };

  const salvarInvestigacaoEvento = async () => {
    if (!eventoEmInvestigacao) return;

    try {
      const eventoRef = doc(db, "eventos_adversos", eventoEmInvestigacao.id);
      
      // 1. Atualiza os campos da Gestão/CCIH (incluindo os novos campos de Dano e Impacto)
      await updateDoc(eventoRef, {
        prontuario: formInvestigacao.prontuario || "",
        faseCuidado: formInvestigacao.faseCuidado || "",
        fatoresContribuintes: formInvestigacao.fatoresContribuintes || "",
        medidasPreventivas: formInvestigacao.medidasPreventivas || "",
        statusAnalise: formInvestigacao.statusAnalise || "Em Análise",
        grauDano: formInvestigacao.grauDano || eventoEmInvestigacao.grauDano || "",
        impactoGerado: formInvestigacao.impactoGerado || "",
        dataFechamentoAnalise: formInvestigacao.statusAnalise === 'Concluído' ? new Date().toISOString() : null
      });

      // 2. Atualiza a tela imediatamente (Memória Curta) sem precisar recarregar o banco
      setListaEventos(listaAnterior => 
        listaAnterior.map(ev => 
          ev.id === eventoEmInvestigacao.id 
            ? { 
                ...ev, 
                ...formInvestigacao, 
                // Garante que o grau de dano atualizado reflita imediatamente na cor da barra lateral
                grauDano: formInvestigacao.grauDano || ev.grauDano,
                dataFechamentoAnalise: formInvestigacao.statusAnalise === 'Concluído' ? new Date().toISOString() : null 
              } 
            : ev
        )
      );

      alert("Análise salva com sucesso no Núcleo de Segurança do Paciente.");
      
      // 3. O PULO DO GATO: Esvazia o rascunho e fecha o modal
      setFormInvestigacao({}); 
      setEventoEmInvestigacao(null); 

    } catch (error) {
      console.error("Erro ao salvar investigação:", error);
      alert("Erro ao atualizar o evento no banco de dados.");
    }
  };

  // Monta o texto do checklist (não copia nada)
  const montarTextoChecklist = () => {
    let texto = `*UTI MUNICIPAL*\n${formatarDataBR(dataSelecionada)}\n\n`;

    const mapaCategorias = [
      { titulo: "MÉDICO VISITADOR",     chave: "Médico",            soCargos: true },
      { titulo: "MÉDICO PLANTONISTA",               chave: "Médico",            semCargos: true },
      { titulo: "ENFERMEIRO",           chave: "Enfermeiro" },
      { titulo: "TÉCNICO DE ENFERMAGEM", chave: "Téc. Enfermagem" },
      { titulo: "TÉCNICO HEMODIÁLISE",   chave: "Téc. Hemodiálise" },
      { titulo: "FISIOTERAPEUTA",       chave: "Fisioterapeuta" },
      { titulo: "MOTORISTA",            chave: "Motorista" },
      { titulo: "NUTRICIONISTA",        chave: "Nutricionista" },
      { titulo: "PSICÓLOGO",            chave: "Psicólogo" },
      { titulo: "FONOAUDIÓLOGO",        chave: "Fonoaudiólogo" },
      { titulo: "FARMÁCIA",             chave: "Farmácia" },
      { titulo: "RECEPÇÃO",             chave: "Recepção" }

    ];

    mapaCategorias.forEach(cat => {
      texto += `*${cat.titulo}*\n`;
      const profissionaisRaw = consolidadoDia[cat.chave] || [];
      const ativos = [];

      profissionaisRaw.forEach(p => {
        const ehEspecial = p.especial === true;

        if (cat.soCargos && !ehEspecial) return;   // MÉDICO VISITADOR: só o visitador
        if (cat.semCargos && ehEspecial) return;   // MÉDICO: só o plantonista
        // seções sem marcação: plantonista + gerente, os dois entram

        const strNome = p.nome || "";
        const siglaBase = p.sigla || "";

        if (ehEspecial) {
          ativos.push({ nome: strNome.trim(), sigla: siglaBase, especial: true });
          return;
        }

        if (strNome.includes('[EXTRA]')) {
          ativos.push({ nome: strNome.replace('[EXTRA]', '').trim(), sigla: siglaBase });
        } else if (strNome.includes(' / ')) {
          strNome.split(' / ').forEach(parte => {
            const match = parte.match(/(.+?)\s*\((D|N)\)/);
            if (!match) return;
            const nomeExt = match[1].trim();
            const siglaExt = match[2];
            if (nomeExt.includes('[FALTOU]') || nomeExt.includes('[ATESTADO]')) return;
            ativos.push({ nome: nomeExt, sigla: siglaExt });
          });
        } else if (strNome.includes('(Cobrindo:')) {
          const match = strNome.match(/(.+?)\s*\(Cobrindo:/);
          if (match) ativos.push({ nome: match[1].trim(), sigla: siglaBase });
        } else if (!strNome.includes('[FALTOU]') && !strNome.includes('[ATESTADO]')) {
          ativos.push({ nome: strNome.trim(), sigla: siglaBase });
        }
      });

      // Plantonistas primeiro, cargos especiais depois
      ativos.sort((a, b) => (a.especial ? 1 : 0) - (b.especial ? 1 : 0));

      if (ativos.length === 0) {
        texto += "\n";
      } else {
        ativos.forEach(p => {
          const turno = p.sigla ? ` - ${p.sigla}` : "";
          const primeiroNome = p.nome.split(' ')[0];
          texto += `•\t${primeiroNome}${turno}\n`;
        });
        texto += "\n";
      }
    });

    // Leitos vagos
    let numeroLeitosVagos = 0;
    if (typeof leitosConfig !== 'undefined') {
      numeroLeitosVagos = leitosConfig.filter(l => (!l.nome || l.nome.trim() === '') && !l.bloqueado).length;
    } else if (typeof patients !== 'undefined') {
      numeroLeitosVagos = patients.filter(p => (!p.nome || p.nome.trim() === '') && (p.leito !== 11 || currentRolePerms?.canSeeLeito11)).length;
    }
    texto += `Leitos vagos - ${numeroLeitosVagos} LEITOS`;

    return texto;
  };

  // Extrai a matrícula: procura o ÚLTIMO bloco numérico com 3+ dígitos,
  // ignorando sufixos como (DN), [EXTRA], siglas e espaços extras.
  const extrairMatricula = (nome) => {
    const limpo = String(nome || '')
      .replace(/\[.*?\]/g, ' ')
      .replace(/\(.*?\)/g, ' ')
      .trim();
    const tokens = limpo.split(/\s+/).filter(Boolean);
    for (let i = tokens.length - 1; i >= 0; i--) {
      if (/^\d{3,}$/.test(tokens[i])) return tokens[i];
    }
    return '';
  };

  // Remove matrícula e marcadores do nome
  const limparNomeEscala = (nome) => {
    let s = String(nome || '')
      .replace(/\[.*?\]/g, ' ')          // remove [EXTRA], [FALTOU], etc.
      .replace(/\((Cobrindo:[^)]*)\)/g, ' ')
      .replace(/\(([DN])\)/g, ' ')       // remove (D) e (N) de desmembramento
      .trim();
    // Remove a matrícula (último token numérico com 3+ dígitos)
    s = s.replace(/\s+\d{3,}\s*$/, '').trim();
    // Segunda passada: se sobrou espaço+número no fim após outras limpezas
    s = s.replace(/\s+\d{3,}\s*$/, '').trim();
    return s;
  };

  // Célula composta imprime empilhada: "D" e "ATM" em duas linhas
  const textoCelulaEscala = (sigla) => {
    const partes = partesAtestadoParcial(sigla, HORAS_SIGLA_ESCALA);
    return partes ? `${partes[0]}\nATM` : String(sigla || '');
  };

  // ===== BUSCA DE DADOS PARA IMPRESSÃO DA ESCALA =====
  const buscarDadosImpressao = async (mesAlvo, categorias) => {
    const resultado = {};
    const [anoStr, mesStr] = mesAlvo.split('-');
    const ano = Number(anoStr), mes = Number(mesStr);
    const ultimoDia = new Date(ano, mes, 0).getDate();

    // Mapa de profissionais (conselho + matrícula)
    const mapaProf = {};
    // Feriados completos do ano (nacionais fixos + móveis + municipais do Firestore)
    const feriadosDoMesSet = await carregarFeriadosDoAno(Number(mesAlvo.split('-')[0]));
    const snapProf = await getDocs(collection(db, 'profissionais'));
    snapProf.forEach(d => {
      const p = d.data();
      const nomeBruto = p.nome || '';

      // Matrícula: campo próprio primeiro (é o que o admin digita e o que a
      // sincronização grava), depois a colada no nome. `matriculas` cobre
      // quem tem dois contratos. Sem isso, quem tem nome limpo sai sem número.
      const doCampo = String(p.matricula || '').replace(/\D/g, '');
      const listaCampo = (Array.isArray(p.matriculas) ? p.matriculas : [])
        .map(m => String(m ?? '').replace(/\D/g, '')).filter(Boolean);
      const matricula = doCampo || extrairMatricula(nomeBruto);
      const matriculas = [...new Set([...listaCampo, matricula].filter(Boolean))];

      const registro = {
        nome: nomeBruto,
        conselho: p.numeroConselho || '',
        numeroConselho: p.numeroConselho || '',
        siglaConselho: p.conselho || '',
        matricula,
        matriculas
      };

      // Indexa com o nome COMPLETO (com matrícula) e também SEM a matrícula,
      // porque a escala usa busca com matrícula e o cadastro pode não ter.
      const chaveCompleta = normalizarBuscaEscala(nomeBruto);
      const chaveSemMat = normalizarBuscaEscala(limparNomeEscala(nomeBruto));

      [chaveCompleta, chaveSemMat].forEach(ch => {
        if (!ch) return;
        if (!mapaProf[ch]) mapaProf[ch] = [];
        if (!mapaProf[ch].some(x => x.matricula === matricula)) {
          mapaProf[ch].push(registro);
        }
      });
    });

    for (const catNome of categorias) {
      const slug = getSlugCategoria(catNome);
      const mesRef = doc(db, 'escalas', slug, 'meses', mesAlvo);
      const snap = await getDoc(mesRef);
      if (!snap.exists()) continue;
      const dadosMes = snap.data();

      // ---- Linhas de plantão ----
      const porMatricula = {}; // busca|matricula → linha
      Object.entries(dadosMes.dias || {}).forEach(([dia, turnos]) => {
        Object.values(turnos || {}).forEach(t => {
          const nome = t.nome || '';
          if (!nome || !t.sigla) return;
          if (nome.includes('[EXCLUÍDO]')) return;

          // 🚫 Extras vão somente para a tabela de PLANTÕES EXTRAS
          const ehExtra =
            t.extra === true ||
            t.tipo === 'plantao_extra' ||
            nome.includes('[EXTRA]') ||
            t.statusAlteracao === 'Extra';
          if (ehExtra) return;

          // A matrícula do slot é a fonte de verdade (vem no nome do plantonista)
          const matSlot = extrairMatricula(nome);
          const busca = t.busca || normalizarBuscaEscala(nome);
          if (!busca) return;

          // Procura por: chave com matrícula → chave sem matrícula → fallback
          const buscaSemMat = busca.replace(/\d{3,}$/, '');
          const candidatos = [
            ...(mapaProf[busca] || []),
            ...(mapaProf[buscaSemMat] || []),
            ...(mapaProf[normalizarBuscaEscala(limparNomeEscala(nome))] || [])
          ];

          // Casa primeiro pela matrícula exata; se não achar, fica o único/primeiro
          const prof =
            (matSlot && candidatos.find(p => p.matricula === matSlot)) ||
            (!matSlot && candidatos.length === 1 ? candidatos[0] : null) ||
            candidatos.find(p => p.matricula) ||
            candidatos[0] ||
            {};

          // 🆕 Rótulo e turno de origem do dia (ATM/F pela tag, FE/FA pela sigla)
          const siglaDia = siglaImpressao(t, nome);
          const origemDia = origemImpressao(t, siglaDia);
          const nomeExibicao = limparNomeEscala(removerTagsOcorrencia(nome));

          // Se o slot TEM matrícula, usa ela mesmo sem cadastro correspondente
          const matricula = matSlot || prof.matricula || '';
          const chave = `${normalizarBuscaEscala(nomeExibicao)}|${matricula}`;

          if (!porMatricula[chave]) {
            porMatricula[chave] = {
              nome: nomeExibicao,
              matricula,
              conselho: prof.numeroConselho || prof.conselho || '',
              siglaConselho: prof.siglaConselho || '',
              dias: {},
              origens: {},   // 🆕 turno substituído por dia (FE/FA/ATM)
              extra: t.extra === true || t.tipo === 'plantao_extra'
            };
          }
          porMatricula[chave].dias[dia] = siglaDia;
          if (origemDia) porMatricula[chave].origens[dia] = origemDia;
        });
      });

      // ---- Extras (linha separada) ----
      const extrasPorMatricula = {};
      Object.entries(dadosMes.dias || {}).forEach(([dia, turnos]) => {
        Object.values(turnos || {}).forEach(t => {
          const ehExtra =
            t.extra === true ||
            t.tipo === 'plantao_extra' ||
            (t.nome || '').includes('[EXTRA]') ||
            t.statusAlteracao === 'Extra';
          if (!ehExtra) return;

          const nomeBruto = t.nome || '';
          const mat = extrairMatricula(nomeBruto);
          const nomeLimpo = limparNomeEscala(nomeBruto);
          const chave = `${normalizarBuscaEscala(nomeLimpo)}|${mat}`;

          // Busca o conselho do cadastro (mesma lógica do bloco regular)
          const buscaE = t.busca || normalizarBuscaEscala(nomeLimpo);
          const buscaE_sem = buscaE.replace(/\d{3,}$/, '');
          const cands = [
            ...(mapaProf[buscaE] || []),
            ...(mapaProf[buscaE_sem] || []),
            ...(mapaProf[normalizarBuscaEscala(nomeLimpo)] || [])
          ];
          const profE =
            (mat && cands.find(p => p.matricula === mat)) ||
            cands.find(p => p.matricula) ||
            cands[0] ||
            {};

          const siglaDiaE = siglaImpressao(t, nomeBruto);
          const origemDiaE = origemImpressao(t, siglaDiaE);

          if (!extrasPorMatricula[chave]) {
            extrasPorMatricula[chave] = {
              nome: nomeLimpo,
              matricula: mat,
              conselho: profE.numeroConselho || profE.conselho || '',
              siglaConselho: profE.siglaConselho || '',
              dias: {},
              origens: {}
            };
          }
          extrasPorMatricula[chave].dias[dia] = siglaDiaE;
          if (origemDiaE) extrasPorMatricula[chave].origens[dia] = origemDiaE;
        });
      });

      // ---- Férias / licenças ----
      const ferias = (dadosMes.ferias || []).map(f => {
        // Estrutura vista no Firebase: { id, nome, inicio/dataInicio, dias, tipo, motivo }
        const nomeF = f.nome || f.servidor || '';
        return {
          nome: limparNomeEscala(nomeF),
          nomeBruto: nomeF,
          matricula: extrairMatricula(nomeF) || f.matricula || '',
          inicio: f.inicio || f.dataInicio || f.data || '',
          dias: Number(f.dias || f.quantidadeDias || f.diasFerias || 0),
          tipo: f.tipo === 'Licença' ? 'Licença' : 'Férias',   // 🆕
          motivo: String(f.motivo || '').trim()                // 🆕
        };
      }).filter(f => f.inicio && f.dias > 0);

      // ---- Cargos especiais ----
      const especiais = {};
      ['visitador', 'responsavelTecnico', 'gerenciaEnfermagem', 'gerenciaFarmacia'].forEach(campo => {
        const bloco = dadosMes[campo];
        if (!bloco || !bloco.nome) return;

        const nomeBruto = bloco.nome;
        const matricula = extrairMatricula(nomeBruto);
        const nomeLimpo = limparNomeEscala(nomeBruto);

        const chaveNome = normalizarBuscaEscala(nomeLimpo);
        const candidatos = mapaProf[chaveNome] || mapaProf[normalizarBuscaEscala(nomeBruto)] || [];
        const prof =
          (matricula && candidatos.find(p => p.matricula === matricula)) ||
          candidatos.find(p => p.matricula) ||
          candidatos[0] ||
          {};

        especiais[campo] = {
          nome: nomeLimpo,
          matricula,
          conselho: prof.numeroConselho || prof.conselho || '',
          dias: bloco.dias || {},
          // 🆕 nas tabelas especiais o turno substituído fica neste mapa
          origens: bloco.siglaOriginalPorDia || {}
        };
      });

      resultado[catNome] = {
        titulo: catNome,
        ultimoDia,
        ano, mes,
        plantoes: Object.values(porMatricula),
        extras: Object.values(extrasPorMatricula),
        ferias,
        especiais,
        feriadosMes: feriadosDoMes(ano, mes, feriadosDoMesSet)
      };
    }
    return resultado;
  };

  // Converte a logo importada para base64 (o jsPDF precisa disso)
  const carregarLogoBase64 = async () => {
    try {
      const resp = await fetch(logoAriquemes);
      const blob = await resp.blob();
      return await new Promise((resolve, reject) => {
        const fr = new FileReader();
        fr.onload = () => resolve(fr.result);
        fr.onerror = reject;
        fr.readAsDataURL(blob);
      });
    } catch (e) {
      console.warn('[SYS4U] Logo não carregada:', e);
      return null;
    }
  };

  const gerarPdfEscala = async () => {
    if (!escalasParaImprimir.length) {
      alert('Selecione ao menos uma escala.');
      return;
    }
    setGerandoPdfEscala(true);
    try {
      const mesAlvo = dataSelecionada.substring(0, 7);
      const logoBase64 = await carregarLogoBase64();
      const dados = await buscarDadosImpressao(mesAlvo, escalasParaImprimir);
      const docPdf = new jsPDF({ orientation: 'landscape', unit: 'mm', format: 'a4' });
      const pageW = docPdf.internal.pageSize.getWidth();
      const pageH = docPdf.internal.pageSize.getHeight();
      const margem = 10;

      const chaves = Object.keys(dados);
      chaves.forEach((chave, idx) => {
        if (idx > 0) docPdf.addPage();
        const d = dados[chave];
        montarPaginaEscala(docPdf, d, { pageW, pageH, margem, logoBase64 });
      });

      const blobUrl = docPdf.output('bloburl');
      const janela = window.open(blobUrl, '_blank');
      if (!janela) docPdf.save(`Escala_${mesAlvo}.pdf`);
      setModalImpressaoOpen(false);
    } catch (e) {
      console.error('Erro ao gerar PDF da escala:', e);
      alert('Erro ao gerar o PDF da escala.');
    } finally {
      setGerandoPdfEscala(false);
    }
  };

  // Abre o modal de conferência
  const gerarTextoChecklist = () => {
    setTextoChecklist(montarTextoChecklist());
    setModalChecklistOpen(true);
  };

  // Copia o texto já conferido
  const copiarChecklist = () => {
    navigator.clipboard.writeText(textoChecklist)
      .then(() => {
        setModalChecklistOpen(false);
        alert("Checklist de profissionais copiado com sucesso!");
      })
      .catch(err => console.error("Erro ao copiar: ", err));
  };

  const formatarDataBR = (strData) => {
    if (!strData) return "";
    const [ano, mes, dia] = strData.split('-');
    return `${dia}/${mes}/${ano}`;
  };

  // ==========================================
  // VISÃO 1: HUB PRINCIPAL
  // ==========================================
  const renderHub = () => (
    <div className="animate-fadeIn">
      {/* HEADER DE SINAIS VITAIS - SINCRONIZADO */}
      <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 mb-8 flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        
        {/* TÍTULO COM BOTÃO DE VOLTAR */}
        <div className="flex items-center gap-4">
          <button 
            onClick={() => navigate('/hub')} 
            title="Voltar para Seleção de Setores"
            className="p-3 bg-slate-100 hover:bg-slate-200 rounded-full transition-colors flex items-center justify-center"
          >
            <ArrowLeft size={24} className="text-slate-700" />
          </button>
          <div>
            <h2 className="text-2xl font-bold text-slate-800">Painel do Gestor</h2>
            <p className="text-slate-500 text-sm mt-1">Visão estratégica e monitoramento da UTI</p>
          </div>
        </div>

        {/* CARDS RÁPIDOS */}
        <div className="flex flex-wrap gap-4">

          {/* CARD: OCUPAÇÃO EM TEMPO REAL */}
          {(() => {
            // 1. Filtra a sua capacidade real (ignora moradores e leitos em manutenção)
            const leitosValidos = leitosConfig?.filter(l => !l.bloqueado && !l.ignorarEstatistica) || [];
            const totalValidos = leitosValidos.length > 0 ? leitosValidos.length : 10;
            
            // 2. DIAGNÓSTICO APLICADO: O banco omite a tag "status" quando o leito enche.
            // Agora verificamos o "nome" do paciente e o "statusInternacao".
            const ocupadosAgora = leitosValidos.filter(l => {
              // Critério principal: tem nome de paciente
              const temNome = l.nome && String(l.nome).trim() !== '';
              
              // Só considera status se REALMENTE houver um paciente (status de ocupação válido)
              const statusComPaciente = l.statusInternacao && 
                ['internado', 'ocupado', 'aguardando admissão médica', 'aguardando admisão médica', 'aguardando alta']
                  .includes(String(l.statusInternacao).toLowerCase().trim());
              
              return temNome || (statusComPaciente && temNome === false && l.nome === undefined);
            }).length;
            
            // 3. Matemática exata do momento
            const ocupacaoHoje = Math.round((ocupadosAgora / totalValidos) * 100);

            // 4. Alerta Visual (Design focado em segurança)
            const isLotado = ocupacaoHoje >= 100;
            const isAlerta = ocupacaoHoje >= 80 && ocupacaoHoje < 100;

            const bgClass = isLotado ? "bg-red-50 border-red-200" : isAlerta ? "bg-amber-50 border-amber-200" : "bg-emerald-50 border-emerald-100";
            const textClass = isLotado ? "text-red-800" : isAlerta ? "text-amber-800" : "text-emerald-800";
            const labelClass = isLotado ? "text-red-600" : isAlerta ? "text-amber-600" : "text-emerald-600";

            return (
              <div className={`${bgClass} px-4 py-2.5 rounded-xl border flex flex-col items-center justify-center min-w-[110px] transition-all hover:shadow-md animate-fadeIn`}>
                <span className={`text-[10px] font-bold ${labelClass} uppercase tracking-wider mb-1`}>Ocupação Atual</span>
                <span className={`text-xl font-black ${textClass}`}>
                  {isNaN(ocupacaoHoje) ? '0' : ocupacaoHoje}%
                </span>
                <span className={`text-[8px] font-bold ${labelClass} opacity-75 uppercase tracking-wider mt-0.5`}>
                  Tempo Real
                </span>
              </div>
            );
          })()}
          
          <div className="bg-red-50 px-4 py-2.5 rounded-xl border border-red-100 flex flex-col items-center justify-center min-w-[110px]">
            <span className="text-[10px] font-bold text-red-600 uppercase tracking-wider mb-1">Eventos Hoje</span>
            <span className="text-xl font-black text-red-800">
              {alertasHeader.eventosHoje}
            </span>
          </div>
          
          <div className="bg-amber-50 px-4 py-2.5 rounded-xl border border-amber-100 flex flex-col items-center justify-center min-w-[110px] transition-all hover:shadow-md">
            <span className="text-[10px] font-bold text-amber-600 uppercase tracking-wider mb-1">Pendências RH</span>
            <span className="text-xl font-black text-amber-800">
              {alertasHeader.pendenciasRH}
            </span>
          </div>

        </div>
      </div>

      {/* GRADE DE NAVEGAÇÃO */}
      <div className="grid md:grid-cols-2 gap-6">
        <button onClick={() => setActiveView('indicadores')} className="bg-white p-8 rounded-3xl shadow-sm border-2 border-transparent hover:border-blue-500 hover:shadow-xl transition-all group text-left relative overflow-hidden">
          <div className="absolute top-0 right-0 p-8 opacity-5 group-hover:opacity-10 group-hover:scale-110 transition-all"><BarChart2 size={100} /></div>
          <div className="bg-blue-100 w-14 h-14 rounded-2xl flex items-center justify-center text-blue-600 mb-6"><BarChart2 size={28} /></div>
          <h3 className="text-xl font-bold text-slate-800 mb-2">Inteligência Clínica</h3>
          <p className="text-slate-500 text-sm pr-8">Taxa de mortalidade, SMR, tempo de permanência, densidade de dispositivos e desfechos.</p>
        </button>

        <button onClick={() => { setActiveView('qualidade'); setAbaIrasAtiva('geral'); }} className="bg-white p-8 rounded-3xl shadow-sm border-2 border-transparent hover:border-purple-500 hover:shadow-xl transition-all group text-left relative overflow-hidden">
          <div className="absolute top-0 right-0 p-8 opacity-5 group-hover:opacity-10 group-hover:scale-110 transition-all"><Microscope size={100} /></div>
          <div className="bg-purple-100 w-14 h-14 rounded-2xl flex items-center justify-center text-purple-600 mb-6"><Microscope size={28} /></div>
          <h3 className="text-xl font-bold text-slate-800 mb-2">Controle Microbiológico (IRAS)</h3>
          <p className="text-slate-500 text-sm pr-8">Monitoramento de PAV, IPCSL, ITU-AC, culturas e perfil de resistência.</p>
        </button>

        <button onClick={() => setActiveView('auditoria')} className="bg-white p-8 rounded-3xl shadow-sm border-2 border-transparent hover:border-amber-500 hover:shadow-xl transition-all group text-left relative overflow-hidden">
          <div className="absolute top-0 right-0 p-8 opacity-5 group-hover:opacity-10 group-hover:scale-110 transition-all"><FileCheck size={100} /></div>
          <div className="bg-amber-100 w-14 h-14 rounded-2xl flex items-center justify-center text-amber-600 mb-6"><FileCheck size={28} /></div>
          <h3 className="text-xl font-bold text-slate-800 mb-2">NSP e Auditoria</h3>
          <p className="text-slate-500 text-sm pr-8">Auditoria de Eventos Adversos, Escalas de risco, Adesão a protocolos.</p>
        </button>

        <button onClick={() => setActiveView('equipe')} className="bg-white p-8 rounded-3xl shadow-sm border-2 border-transparent hover:border-emerald-500 hover:shadow-xl transition-all group text-left relative overflow-hidden">
          <div className="absolute top-0 right-0 p-8 opacity-5 group-hover:opacity-10 group-hover:scale-110 transition-all"><Users size={100} /></div>
          <div className="bg-emerald-100 w-14 h-14 rounded-2xl flex items-center justify-center text-emerald-600 mb-6"><Users size={28} /></div>
          <h3 className="text-xl font-bold text-slate-800 mb-2">Gestão de Equipe</h3>
          <p className="text-slate-500 text-sm pr-8">Controle de acessos, aprovação de usuários, perfis de permissão e layout de leitos.</p>
        </button>
      </div>
    </div>
  );

  // ==========================================
  // VISÃO 2: INTELIGÊNCIA CLÍNICA (FOTO)
  // ==========================================
  const renderIndicadores = () => {
    
    return (
      <div className="animate-fadeIn">
        
        {/* Cabeçalho */}
        <div className="flex items-center gap-4 mb-8">
          <button onClick={() => setActiveView('hub')} className="p-2 bg-slate-200 hover:bg-slate-300 rounded-full transition-colors">
            <ArrowLeft size={20} className="text-slate-700" />
          </button>
          <div>
            <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
              <BarChart2 className="text-blue-600" /> Inteligência Clínica e Indicadores
            </h2>
            <p className="text-slate-500 text-sm mt-1">Análise de fluxo, ocupação e desfechos clínicos da unidade.</p>
          </div>
        </div>

        {/* =========================================
            GRUPO 1: INDICADORES OPERACIONAIS E FLUXO 
            ========================================= */}
        <div className="flex items-center gap-3 mb-3">
          <h3 className="text-sm font-bold text-slate-500 uppercase flex items-center gap-2 m-0">
            <Bed size={16} className="text-blue-500" /> Operacional e Fluxo
          </h3>
          <span className="text-[10px] font-bold bg-slate-200 text-slate-600 px-2 py-0.5 rounded-full uppercase tracking-wider">
            Últimos 30 dias
          </span>
        </div>

        <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
          {/* CARD 1: TAXA DE OCUPAÇÃO */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 relative overflow-hidden shadow-sm">
            <span className="text-[10px] font-bold text-slate-400 uppercase">Taxa de Ocupação</span>
            <div className="text-3xl font-black text-slate-800 mt-1">{metricasOperacionais.ocupacao}%</div>
            {/* A barra azul cresce dinamicamente conforme a ocupação */}
            <div className="absolute bottom-0 left-0 h-1.5 transition-all duration-1000 ease-out bg-blue-500" style={{ width: `${metricasOperacionais.ocupacao}%` }}></div>
          </div>
          
          {/* CARD 2: GIRO DE LEITO */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm relative">
            <span className="text-[10px] font-bold text-slate-400 uppercase">Giro de Leito</span>
            <div className="text-3xl font-black text-slate-800 mt-1">{metricasOperacionais.giro}</div>
            <div className="text-[10px] text-slate-400 font-bold mt-1">Saídas / Leito Válido</div>
          </div>

          {/* CARD 3: TEMPO MÉDIO (LOS) */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm relative">
            <span className="text-[10px] font-bold text-slate-400 uppercase">Tempo de Permanência (LOS)</span>
            <div className="text-3xl font-black text-slate-800 mt-1">{metricasOperacionais.los} <span className="text-sm font-normal text-slate-500">dias</span></div>
          </div>

          {/* CARD 4: PACIENTES-DIA */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm relative">
            <span className="text-[10px] font-bold text-slate-400 uppercase">Total Pacientes-Dia</span>
            <div className="text-3xl font-black text-slate-800 mt-1">{metricasOperacionais.pacientesDia}</div>
          </div>
        
        </div>

        {/* =========================================
            GRUPO 2: DESFECHOS CLÍNICOS E SEGURANÇA
            ========================================= */}
        <div className="flex items-center gap-3 mb-3">
          <h3 className="text-sm font-bold text-slate-500 uppercase flex items-center gap-2 m-0">
            <ShieldAlert size={16} className="text-emerald-500" /> Desfechos Clínicos e Qualidade
          </h3>
          <span className="text-[10px] font-bold bg-slate-200 text-slate-600 px-2 py-0.5 rounded-full uppercase tracking-wider">
            Últimos 30 dias
          </span>
        </div>
        
        {metricasQualidade.carregando ? (
           <div className="text-sm text-slate-400 p-4 animate-pulse">Carregando indicadores...</div>
        ) : (
          <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-8">
            
            {/* CARD 1: MORTALIDADE BRUTA */}
            <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200">
              <span className="text-[10px] font-bold text-slate-400 uppercase">Mortalidade Bruta</span>
              <div className="text-3xl font-black text-slate-800 mt-1">{metricasQualidade.mortalidadeBruta}%</div>
              <div className="text-[10px] text-slate-400 font-bold mt-1">Esperada (SAPS 3): {metricasQualidade.mortalidadeEsperada}%</div>
            </div>

            {/* CARD 2: SMR (COR DINÂMICA) */}
            {(() => {
              const smrVal = parseFloat(metricasQualidade.smr);
              
              // 1. Tratamento da falta de dados corrigido!
              const semDados = isNaN(smrVal) || smrVal === "indisponivel" || metricasQualidade.mortalidadeEsperada === "0.0";
              
              if (semDados) {
                return (
                  <div className="p-5 rounded-xl shadow-sm border relative overflow-hidden bg-slate-50/50 border-slate-200">
                    <span className="text-[10px] font-bold uppercase text-slate-500">SMR (SAPS 3)</span>
                    <div className="text-3xl font-black mt-1 text-slate-400">-</div>
                    <div className="absolute bottom-2 right-4 text-[10px] font-bold px-2 py-1 rounded bg-slate-200 text-slate-500">
                      Aguardando Óbitos com SAPS
                    </div>
                  </div>
                );
              }

              // 2. Lógica de cores baseada em performance
              const isExcelente = smrVal < 1.0;
              const isAlerta = smrVal >= 1.0 && smrVal <= 1.2;
              
              const bgClass = isExcelente ? "bg-emerald-50/30 border-emerald-200" : isAlerta ? "bg-amber-50/30 border-amber-200" : "bg-red-50/30 border-red-200";
              const textClass = isExcelente ? "text-emerald-700" : isAlerta ? "text-amber-700" : "text-red-700";
              const badgeBg = isExcelente ? "bg-emerald-100" : isAlerta ? "bg-amber-100" : "bg-red-100";
              const label = isExcelente ? "Salvando Mais!" : isAlerta ? "Dentro do Esperado" : "Acima da Meta";

              return (
                <div className={`p-5 rounded-xl shadow-sm border relative overflow-hidden ${bgClass} animate-fadeIn`}>
                  <span className={`text-[10px] font-bold uppercase ${textClass}`}>SMR (SAPS 3)</span>
                  <div className={`text-3xl font-black mt-1 relative z-10 ${textClass}`}>{smrVal.toFixed(2)}</div>
                  <div className={`absolute bottom-2 right-4 text-[10px] font-bold px-2 py-1 rounded ${badgeBg} ${textClass}`}>
                    {label}
                  </div>
                </div>
              );
            })()}

            {/* CARD 3: READMISSÃO */}
            <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 relative">
              <span className="text-[10px] font-bold text-slate-400 uppercase">Readmissão em 48h</span>
              <div className={`text-3xl font-black mt-1 ${parseFloat(metricasQualidade.taxaReadmissao) > 5 ? "text-red-600" : "text-amber-600"}`}>
                {metricasQualidade.taxaReadmissao}%
              </div>
              <div className="text-[10px] text-slate-400 font-bold mt-1">Alerta se &gt; 5%</div>
            </div>

            {/* CARD 4: IDENTIFICAÇÃO CORRETA */}
            <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 relative overflow-hidden">
              <span className="text-[10px] font-bold text-slate-400 uppercase">Identificação Correta</span>
              <div className={`text-3xl font-black mt-1 relative z-10 ${parseFloat(metricasQualidade.taxaIdentificacao) >= 95 ? "text-emerald-600" : "text-blue-600"}`}>
                {metricasQualidade.taxaIdentificacao}%
              </div>
              <div className="text-[10px] text-slate-400 font-bold mt-1 relative z-10">Meta Interna: 100%</div>
              <div 
                className={`absolute bottom-0 left-0 h-1.5 transition-all duration-1000 ease-out ${parseFloat(metricasQualidade.taxaIdentificacao) >= 95 ? "bg-emerald-400" : "bg-amber-400"}`} 
                style={{ width: `${metricasQualidade.taxaIdentificacao}%` }}
              ></div>
            </div>

          </div>
        )}

        {/* CHAMADA PARA A NOVA ABA DE EPIDEMIOLOGIA */}
        <div onClick={() => setActiveView('epidemiologia')} className="mb-4 bg-teal-800 p-6 rounded-2xl shadow-lg border border-teal-700 cursor-pointer hover:bg-teal-900 hover:shadow-xl transition-all group flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <h3 className="text-xl font-bold text-white flex items-center gap-2 mb-1">
              <MapPin className="text-teal-400" size={24} /> Explorar Mapa Epidemiológico
            </h3>
            <p className="text-teal-100/70 text-sm">Analise a procedência, volume regional e histórico de 12 meses em um relatório exclusivo.</p>
          </div>
          <div className="bg-teal-700 p-3 rounded-full group-hover:translate-x-2 transition-transform">
            <ArrowRight className="text-teal-400" size={24} />
          </div>
        </div>

        {/* CHAMADA PARA TENDÊNCIAS TEMPORAIS */}
        <div onClick={() => setActiveView('tendencias')} className="mb-8 bg-slate-800 p-6 rounded-2xl shadow-lg border border-slate-700 cursor-pointer hover:bg-slate-900 hover:shadow-xl transition-all group flex flex-col md:flex-row items-start md:items-center justify-between gap-4">
          <div>
            <h3 className="text-xl font-bold text-white flex items-center gap-2 mb-1"><TrendingUp className="text-emerald-400" size={24} /> Explorar Gráficos de Tendências Temporais</h3>
            <p className="text-slate-400 text-sm">Analise a evolução histórica da ocupação, mortalidade, dias de VM e outros indicadores ao longo dos meses.</p>
          </div>
          <div className="bg-slate-700 p-3 rounded-full group-hover:translate-x-2 transition-transform"><ArrowRight className="text-emerald-400" size={24} /></div>
        </div>

        {/* SEÇÃO DE GRÁFICOS (RECHARTS) - DADOS REAIS */}
        <div className="grid md:grid-cols-2 gap-6 mb-8">
          
          {/* GRÁFICO 1: DIAS-DISPOSITIVO */}
          <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 h-80 flex flex-col">
            <h3 className="font-bold text-slate-700 mb-4 text-sm uppercase flex items-center gap-2">
              <Activity size={16} className="text-blue-500" /> Total de Dias-Dispositivo (Mês atual)
            </h3>
            <div className="flex-1 w-full">
              {dadosDispositivos.length === 0 || dadosDispositivos.every(d => d.dias === 0) ? (
                <div className="flex items-center justify-center h-full text-slate-400 italic text-xs text-center">
                  Aguardando encerramento do primeiro <br/> censo diário (23:59) para gerar dados.
                </div>
              ) : (
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={dadosDispositivos} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                    <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                    <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                    <RechartsTooltip cursor={{ fill: '#f1f5f9' }} contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }} />
                    <Bar dataKey="dias" radius={[6, 6, 0, 0]} barSize={40} />
                  </BarChart>
                </ResponsiveContainer>
              )}
            </div>
          </div>

          {/* GRÁFICO 2: EVOLUÇÃO DO SMR (LINHA DE TENDÊNCIA) */}
          {(() => {
            // A matemática visual usa os dados reais que vieram do Motor lá de cima
            const dataMax = dadosSMRAnual.length > 0 ? Math.max(...dadosSMRAnual.map(d => d.smr)) : 0;
            const dataMin = dadosSMRAnual.length > 0 ? Math.min(...dadosSMRAnual.map(d => d.smr)) : 0;
            
            const tetoEixoY = Math.max(dataMax, 1.5);

            let gradientOffset = 0;
            if (dataMax <= 1.0) {
              gradientOffset = 0; 
            } else if (dataMin >= 1.0) {
              gradientOffset = 1; 
            } else {
              gradientOffset = (dataMax - 1.0) / (dataMax - dataMin);
            }

            return (
              <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 h-80 flex flex-col">
                <h3 className="font-bold text-slate-700 mb-4 text-sm uppercase flex items-center gap-2">
                  <Activity size={16} className="text-blue-500" /> Evolução do SMR (Últimos 12 Meses)
                </h3>
                <div className="flex-1 w-full">
                  {dadosSMRAnual.length === 0 ? (
                    <div className="flex items-center justify-center h-full text-slate-400 italic text-xs text-center">
                      Carregando histórico ou sem dados suficientes...
                    </div>
                  ) : (
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={dadosSMRAnual} margin={{ top: 15, right: 10, left: -20, bottom: 0 }}>
                        <defs>
                          <linearGradient id="corSMR" x1="0" y1="0" x2="0" y2="1">
                            <stop offset="0%" stopColor="#ef4444" stopOpacity={1} />
                            <stop offset={`${gradientOffset * 100}%`} stopColor="#ef4444" stopOpacity={1} />
                            <stop offset={`${gradientOffset * 100}%`} stopColor="#10b981" stopOpacity={1} />
                            <stop offset="100%" stopColor="#10b981" stopOpacity={1} />
                          </linearGradient>
                        </defs>
                        
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                        <XAxis dataKey="mes" tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} dy={10} />
                        <YAxis domain={[0, Math.ceil(tetoEixoY * 10) / 10]} tick={{ fontSize: 10, fill: '#64748b' }} axisLine={false} tickLine={false} />
                        
                        <RechartsTooltip 
                          contentStyle={{ borderRadius: '8px', border: 'none', boxShadow: '0 4px 6px -1px rgb(0 0 0 / 0.1)' }}
                          formatter={(value) => [Number(value).toFixed(2), "SMR"]}
                          labelStyle={{ fontWeight: 'bold', color: '#334155' }}
                        />

                        <ReferenceLine y={1} stroke="#ef4444" strokeDasharray="4 4" strokeWidth={1}>
                           <Label value="Corte (1.0)" position="insideBottomLeft" fill="#ef4444" fontSize={10} fontWeight="bold" />
                        </ReferenceLine>
                        
                        <Line type="monotone" dataKey="smr" stroke="url(#corSMR)" strokeWidth={3} dot={{ r: 4, strokeWidth: 2, fill: "#fff", stroke: "#64748b" }} activeDot={{ r: 6, strokeWidth: 0, fill: "#3b82f6" }} />
                      </LineChart>
                    </ResponsiveContainer>
                  )}
                </div>
              </div>
            );
          })()}

        </div>
      </div>
    );
  };

  // RELATÓRIO MENSAL INDICADORES DE QUALIDADE - GERAÇÃO E EXPORTAÇÃO //
  const exportarRelatorioMensal = (mesAlvo) => {
    if (!listaCenso || listaCenso.length === 0) {
      return alert("Nenhum dado de censo disponível para gerar o relatório.");
    }

    // 1. Filtragem Atômica do Mês Escolhido (Formato YYYY-MM)
    const censoMes = listaCenso.filter(dia => {
      let dataLimpa = String(dia.data || "").replace(',', '').trim();
      return dataLimpa.includes(mesAlvo);
    });

    const historicoMes = listaHistorico.filter(pac => {
      return pac.dataSaida && pac.dataSaida.substring(0, 7) === mesAlvo;
    });

    // 2. Acumuladores Matemáticos
    let pacienteDias = 0, totalVM = 0, totalCVC = 0, totalSVD = 0, totalShiley = 0, totalID = 0;
    let totalAltas = historicoMes.length;
    let obitosObservados = 0, obitosEsperados = 0, sapsCount = 0;
    let somaLOS = 0, readmissoes48h = 0;

    // A. Processar Censo Diário do Mês
    censoMes.forEach(dia => {
      const ocupados = Number(dia.totalLeitosOcupados) || 0;
      pacienteDias += ocupados;
      totalVM += Number(dia.pacientesEmVM) || 0;
      totalCVC += Number(dia.pacientesComCVC) || 0;
      totalSVD += Number(dia.pacientesComSVD) || 0;
      totalShiley += Number(dia.pacientesComShiley) || 0;
      totalID += Number(dia.pacientesIdentificados) || 0;
    });

    // B. Processar Desfechos do Mês
    historicoMes.forEach(pac => {
      const statusReal = pac.indicadores?.resultado || pac.desfecho || pac.status || "";
      const isObito = String(statusReal).toLowerCase().includes('óbito') || String(statusReal).toLowerCase().includes('obito');
      if (isObito) obitosObservados++;

      const saps3Prob = pac.saps3?.lockedProb || pac.backupProntuario?.saps3?.lockedProb || pac.indicadores?.saps3?.lockedProb;
      if (saps3Prob) {
        obitosEsperados += (parseFloat(saps3Prob) / 100);
        sapsCount++;
      }

      // Cálculo de LOS (Tempo de permanência)
      if (pac.dataEntrada && pac.dataSaida) {
        const inD = new Date(pac.dataEntrada);
        const outD = new Date(pac.dataSaida);
        let dias = Math.ceil(Math.abs(outD - inD) / (1000 * 60 * 60 * 24));
        somaLOS += (dias === 0 ? 1 : dias);
      }
    });

    // C. Cruzamento de Readmissões do Mês
    const porPaciente = listaHistorico.reduce((acc, doc) => {
      if (doc.nome && doc.nome !== "Não Informado") {
        if (!acc[doc.nome]) acc[doc.nome] = [];
        acc[doc.nome].push(doc);
      }
      return acc;
    }, {});

    Object.values(porPaciente).forEach(estadias => {
      if (estadias.length > 1) {
        estadias.sort((a, b) => new Date(a.dataEntrada) - new Date(b.dataEntrada));
        for (let i = 1; i < estadias.length; i++) {
          if (!estadias[i-1].dataSaida) continue;
          const diffHoras = Math.abs((new Date(estadias[i].dataEntrada) - new Date(estadias[i-1].dataSaida)) / (1000 * 60 * 60));
          if (new Date(estadias[i].dataEntrada).toISOString().substring(0, 7) === mesAlvo && diffHoras <= 48) {
            readmissoes48h++;
          }
        }
      }
    });

    // 3. Cálculos Finais Básicos
    const capacidadeUTI = Number(capacidadeInput) || 10;
    const diasNoMes = censoMes.length || 30;
    const leitosDisponiveisPeriodo = capacidadeUTI * diasNoMes;

    const txMortalidade = totalAltas > 0 ? ((obitosObservados / totalAltas) * 100).toFixed(1) : "0.0";
    const smrCalculado = obitosEsperados > 0 ? (obitosObservados / obitosEsperados).toFixed(2) : "0.00";
    const txIdentificacao = pacienteDias > 0 ? ((totalID / pacienteDias) * 100).toFixed(1) : "0.0";
    const txReadmissao = totalAltas > 0 ? ((readmissoes48h / totalAltas) * 100).toFixed(1) : "0.0";

    const usoVM = pacienteDias > 0 ? ((totalVM / pacienteDias) * 100).toFixed(1) : "0.0";
    const usoCVC = pacienteDias > 0 ? ((totalCVC / pacienteDias) * 100).toFixed(1) : "0.0";
    const usoSVD = pacienteDias > 0 ? ((totalSVD / pacienteDias) * 100).toFixed(1) : "0.0";
    const usoShiley = pacienteDias > 0 ? ((totalShiley / pacienteDias) * 100).toFixed(1) : "0.0";

    const txOcupacao = leitosDisponiveisPeriodo > 0 ? ((pacienteDias / leitosDisponiveisPeriodo) * 100).toFixed(1) : "0.0";
    const giroLeito = totalAltas > 0 ? (totalAltas / capacidadeUTI).toFixed(1) : "0.0";
    const losMedio = totalAltas > 0 ? (somaLOS / totalAltas).toFixed(1) : "0.0";

    // 4. Construção Dinâmica do PDF via Instancia Global do jsPDF
    try {
      const doc = new jsPDF();

      // Cabeçalho Clean (Branco com texto escuro e linha de acento verde)
      doc.setFillColor(255, 255, 255);
      doc.rect(0, 0, 210, 35, 'F');
      
      // Linha fina verde esmeralda para dar identidade ao sistema
      doc.setDrawColor(16, 185, 129); // Cor: emerald-500
      doc.setLineWidth(1.2);
      doc.line(15, 32, 195, 32);

      // Textos do Cabeçalho
      doc.setTextColor(30, 41, 59); // Cor: slate-800
      doc.setFont("helvetica", "bold");
      doc.setFontSize(18);
      doc.text("SYS4U - GESTÃO DE INDICADORES", 15, 20);
      
      doc.setFontSize(11);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(100, 116, 139); // Cor: slate-500
      doc.text(`RELATÓRIO DE DESEMPENHO DA UTI - MÊS: ${mesAlvo}`, 15, 28);

      // Função Auxiliar para Criar Tabelas Separadas por Categorias
      const criarTabelaCategoria = (titulo, dados, startY) => {
        doc.setTextColor(30, 41, 59);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(12);
        doc.text(titulo, 15, startY);
        
        autoTable(doc, {
          startY: startY + 4,
          head: [['Indicador Monitorado', 'Resultado Obtido']],
          body: dados,
          theme: 'striped',
          // 💡 Cabeçalho da tabela: Fundo verde muito claro e texto escuro
          headStyles: { fillColor: [209, 250, 229], textColor: [30, 41, 59], fontStyle: 'bold' },
          // 💡 Corpo: Textos nítidos em cinza escuro com espaçamento confortável
          styles: { fontSize: 10, textColor: [51, 65, 85], cellPadding: 4 },
          alternateRowStyles: { fillColor: [248, 250, 252] }, // Linha zebrada leve
          margin: { left: 15, right: 15 }
        });
        return doc.lastAutoTable.finalY + 12;
      };

      // Seção 1: Desfechos Clínicos e Qualidade
      let proximaY = criarTabelaCategoria("1. DESFECHOS CLÍNICOS E QUALIDADE", [
        ["Taxa de Mortalidade Bruta", `${txMortalidade}%`],
        ["SMR (Standardized Mortality Ratio)", `${smrCalculado}`],
        ["Identificação Correta do Paciente", `${txIdentificacao}%`],
        ["Taxa de Readmissão em 48h", `${txReadmissao}%`]
      ], 45);

      // Seção 2: Dispositivos Invasivos (Mantendo as 4 barras separadas)
      proximaY = criarTabelaCategoria("2. DISPOSITIVOS INVASIVOS (% USO DIÁRIO)", [
        ["Taxa de Utilização de Ventilação Mecânica (VM)", `${usoVM}%`],
        ["Taxa de Utilização de Acesso Central (CVC)", `${usoCVC}%`],
        ["Taxa de Utilização de Cateter de Diálise (Shiley)", `${usoShiley}%`],
        ["Taxa de Utilização de Sonda Vesical (SVD)", `${usoSVD}%`]
      ], proximaY);

      // Seção 3: Gestão Operacional Diária
      criarTabelaCategoria("3. GESTÃO OPERACIONAL DIÁRIA", [
        ["Taxa de Ocupação Média", `${txOcupacao}%`],
        ["Giro de Leito (Pacientes/Leito)", `${giroLeito}`],
        ["Tempo Médio de Permanência (LOS)", `${losMedio} Dias`],
        ["Total de Pacientes-Dia no Período", `${pacienteDias} d-p`]
      ], proximaY);

      // Salva o arquivo gerado
      doc.save(`Relatorio_Mensal_UTI_${mesAlvo}.pdf`);
    } catch (err) {
      console.error("Erro ao rodar jsPDF:", err);
      alert("Erro ao formatar PDF. Certifique-se de que o relatório de censo do mês selecionado não esteja vazio.");
    }
  };

  const exportarRelatorioEventos = (mesAlvo) => {
    if (!listaEventos || listaEventos.length === 0) {
      return alert("Nenhum evento adverso registrado para análise.");
    }

    // 1. Filtragem pelo mês escolhido
    const eventosMes = listaEventos.filter(ev => {
      // Garante que pega a data da ocorrência e compara os primeiros 7 dígitos (YYYY-MM)
      if (!ev.dataHoraOcorrencia) return false;
      return ev.dataHoraOcorrencia.substring(0, 7) === mesAlvo;
    });

    if (eventosMes.length === 0) {
      return alert(`Nenhum evento registrado no mês de ${mesAlvo}.`);
    }

    // 2. Acumuladores Matemáticos
    let totais = eventosMes.length;
    let grauLeve = 0, grauModerado = 0, grauGrave = 0, grauObito = 0, grauNenhum = 0;
    let statusPendentes = 0, statusEmAnalise = 0, statusConcluido = 0;
    const contagemTipos = {};

    eventosMes.forEach(ev => {
      // Graus de Dano
      if (ev.grauDano === 'Leve') grauLeve++;
      else if (ev.grauDano === 'Moderado') grauModerado++;
      else if (ev.grauDano === 'Grave') grauGrave++;
      else if (ev.grauDano === 'Óbito') grauObito++;
      else grauNenhum++;

      // Status
      if (ev.statusAnalise === 'Pendente NSP') statusPendentes++;
      else if (ev.statusAnalise === 'Em Análise') statusEmAnalise++;
      else if (ev.statusAnalise === 'Concluído') statusConcluido++;

      // Tipos (Para achar a maior incidência)
      const tipo = ev.tipoEvento || 'Não Especificado';
      contagemTipos[tipo] = (contagemTipos[tipo] || 0) + 1;
    });

    // Ordena os Tipos de Eventos do maior para o menor
    const tiposOrdenados = Object.entries(contagemTipos)
      .sort((a, b) => b[1] - a[1])
      .map(([tipo, qtd]) => [`${tipo}`, `${qtd} ocorrência(s)`]);

    // 3. Construção do PDF (jsPDF)
    try {
      const doc = new jsPDF();

      // Cabeçalho Clean (Branco com texto escuro e linha de acento verde)
      doc.setFillColor(255, 255, 255);
      doc.rect(0, 0, 210, 35, 'F');
      
      // Linha fina verde esmeralda para dar identidade
      doc.setDrawColor(16, 185, 129); // Cor: emerald-500
      doc.setLineWidth(1.2);
      doc.line(15, 32, 195, 32);

      // Textos do Cabeçalho
      doc.setTextColor(30, 41, 59); // Cor: slate-800
      doc.setFont("helvetica", "bold");
      doc.setFontSize(18);
      doc.text("NÚCLEO DE SEGURANÇA DO PACIENTE (NSP)", 15, 20);
      
      doc.setFontSize(11);
      doc.setFont("helvetica", "normal");
      doc.setTextColor(100, 116, 139); // Cor: slate-500
      doc.text(`RELATÓRIO MENSAL DE INCIDENTES - MÊS: ${mesAlvo}`, 15, 28);

      // Função de Tabelas Limpas (Verde Claro)
      const criarTabelaCategoria = (titulo, dados, startY) => {
        doc.setTextColor(30, 41, 59);
        doc.setFont("helvetica", "bold");
        doc.setFontSize(12);
        doc.text(titulo, 15, startY);
        
        autoTable(doc, {
          startY: startY + 4,
          head: [['Métrica', 'Resultado']],
          body: dados,
          theme: 'striped',
          // 💡 Cabeçalho da tabela: Fundo verde muito claro e texto escuro
          headStyles: { fillColor: [209, 250, 229], textColor: [30, 41, 59], fontStyle: 'bold' },
          // 💡 Corpo: Cinza suave, não cansa a vista
          styles: { fontSize: 10, textColor: [51, 65, 85], cellPadding: 4 },
          alternateRowStyles: { fillColor: [248, 250, 252] }, // Linha zebrada bem clara
          margin: { left: 15, right: 15 }
        });
        return doc.lastAutoTable.finalY + 12;
      };

      // Tabela 1: Resumo Geral
      let proximaY = criarTabelaCategoria("1. PANORAMA GERAL DO MÊS", [
        ["Total de Notificações Registradas", `${totais}`],
        ["Investigações Pendentes (Aguardando NSP)", `${statusPendentes}`],
        ["Eventos Em Análise (Ishikawa/5 Porquês)", `${statusEmAnalise}`],
        ["Processos Concluídos/Arquivados", `${statusConcluido}`]
      ], 45); // Começa um pouco mais alto por causa do cabeçalho menor

      // Tabela 2: Estratificação de Dano
      proximaY = criarTabelaCategoria("2. ESTRATIFICAÇÃO POR GRAU DE DANO", [
        ["Nenhum Dano (Near Miss / Incidente sem Dano)", `${grauNenhum}`],
        ["Dano Leve (Sintomas leves, sem intervenção maior)", `${grauLeve}`],
        ["Dano Moderado (Exigiu intervenção ou prolongou internação)", `${grauModerado}`],
        ["Dano Grave / Sentinela (Dano permanente ou risco de vida)", `${grauGrave}`],
        ["Óbito (Evento contribuiu diretamente para a morte)", `${grauObito}`]
      ], proximaY);

      // Tabela 3: Tipologia
      criarTabelaCategoria("3. EPIDEMIOLOGIA (MAIOR INCIDÊNCIA)", tiposOrdenados, proximaY);

      // Salvar PDF
      doc.save(`Relatorio_Seguranca_NSP_${mesAlvo}.pdf`);
    } catch (err) {
      console.error("Erro ao rodar jsPDF:", err);
      alert("Erro ao formatar PDF.");
    }
  };

  // ==========================================
  // VISÃO 2.1: TENDÊNCIAS (FILME) - REAL TIME
  // ==========================================
  const renderTendencias = () => {
  // 1. Mapeamento de configurações (Acesso Central unificado)
  const configIndicadores = {
    mortalidade:      { label: 'Taxa de Mortalidade Bruta (%)', color: '#ef4444' }, 
    smr:              { label: 'SMR (SAPS 3)', color: '#10b981' }, 
    reintubacao48h:  { label: 'Taxa de Reintubação <48h (%)', color: '#f43f5e' },
    identificacao:    { label: 'Identificação Correta do Paciente (%)', color: '#06b6d4' }, 
    utilizacaoVM:     { label: 'Taxa de Utilização de Ventilação Mecânica (%)', color: '#3b82f6' },
    utilizacaoSVD:    { label: 'Taxa de Utilização de SVD (%)', color: '#0ea5e9' },
    utilizacaoAcessoCentral: { label: 'Taxa de Utilização de Acesso Central (%)', color: '#8b5cf6' },
    ocupacao:         { label: 'Taxa de Ocupação (%)', color: '#64748b' },
    readmissao:       { label: 'Readmissão em 48h (Nº Absoluto)', color: '#ef4444' },
    giroLeito:        { label: 'Giro de Leito (Escala Mensal)', color: '#eab308' },
    los:              { label: 'Tempo Médio - LOS (Escala Mensal)', color: '#f59e0b' },
  };

  const configAtual = configIndicadores[indicadorTendencia] || configIndicadores['mortalidade'];

  // Tela de carregamento
  if (loadingGraficos) {
    return (
      <div className="flex flex-col items-center justify-center h-96 bg-white rounded-3xl border border-slate-100 shadow-sm">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-emerald-500 mb-4"></div>
        <p className="text-slate-400 font-medium italic">Sincronizando com a Inteligência da Nuvem...</p>
      </div>
    );
  }

  return (
    <div className="animate-fadeIn max-w-6xl mx-auto">
      {/* CABEÇALHO */}
      <div className="flex items-center gap-4 mb-8">
        <button onClick={() => setActiveView('indicadores')} className="p-2 bg-slate-200 hover:bg-slate-300 rounded-full transition-colors">
          <ArrowLeft size={20} className="text-slate-700" />
        </button>
        <div>
          <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
            <TrendingUp className="text-emerald-600" /> Gráficos de Tendências Reais
          </h2>
          <p className="text-slate-500 text-sm mt-1">Análise histórica personalizada por período.</p>
        </div>
      </div>

      {/* FILTROS E RELATÓRIOS (Com Espaçamento Ajustado) */}
      <div className="bg-white p-5 rounded-2xl shadow-sm border border-slate-200 mb-8 flex flex-col xl:flex-row gap-6 items-center justify-between flex-wrap">
        
        {/* BLOCO ESQUERDO: Filtros do Gráfico */}
        <div className="flex flex-col md:flex-row gap-4 w-full xl:w-auto items-center">
          <div className="flex items-center gap-3 w-full md:w-auto">
            <label className="text-sm font-bold text-slate-500 uppercase whitespace-nowrap">Indicador:</label>
            <select 
              value={indicadorTendencia}
              onChange={(e) => setIndicadorTendencia(e.target.value)}
              className="bg-slate-50 border border-slate-200 p-2.5 rounded-xl text-sm font-bold text-slate-700 outline-none focus:border-emerald-500 min-w-[240px] w-full md:w-auto cursor-pointer"
            >
              <optgroup label="Desfechos Clínicos e Qualidade">
                <option value="mortalidade">Taxa de Mortalidade (%)</option>
                <option value="smr">SMR (SAPS 3)</option>
                <option value="identificacao">Identificação Correta (%)</option>
                <option value="readmissao">Readmissão em 48h (Nº Absoluto)</option>
                <option value="reintubacao48h">Reintubação em 48h (%)</option>
              </optgroup>
              
              <optgroup label="Dispositivos Invasivos (% Uso Diário)">
                <option value="utilizacaoVM">Uso de Ventilação Mecânica (VM)</option>
                <option value="utilizacaoAcessoCentral">Uso de Acesso Central (CVC + Shiley)</option>
                <option value="utilizacaoSVD">Uso de Sonda Vesical (SVD)</option>
              </optgroup>
              
              <optgroup label="Gestão Operacional">
                <option value="ocupacao">Taxa de Ocupação (%)</option>
                <option value="giroLeito">Giro de Leito (Mensal)</option>
                <option value="los">Tempo Médio (LOS Mensal)</option>
              </optgroup>
            </select>
          </div>

          <div className="flex items-center gap-3 bg-slate-50 px-4 py-2.5 rounded-xl border border-slate-200 w-full md:w-auto justify-center">
             <div className="flex items-center gap-2">
               <span className="text-[10px] font-black text-slate-400 uppercase">De:</span>
               <input 
                 type="date" 
                 value={dataInicio} 
                 onChange={(e) => setDataInicio(e.target.value)}
                 className="bg-white border border-slate-200 p-1.5 rounded-lg text-sm font-bold text-slate-700 outline-none focus:border-emerald-500"
               />
             </div>
             <div className="w-px h-6 bg-slate-200 mx-1"></div>
             <div className="flex items-center gap-2">
               <span className="text-[10px] font-black text-slate-400 uppercase">Até:</span>
               <input 
                 type="date" 
                 value={dataFim} 
                 onChange={(e) => setDataFim(e.target.value)}
                 className="bg-white border border-slate-200 p-1.5 rounded-lg text-sm font-bold text-slate-700 outline-none focus:border-emerald-500"
               />
             </div>
          </div>
        </div>
        
        {/* BLOCO DIREITO: Central de Relatórios */}
        <div className="flex items-center gap-4 bg-emerald-50/50 p-3 rounded-xl border border-emerald-100 w-full xl:w-auto justify-between md:justify-end shadow-sm">
          <div className="flex items-center gap-2 pl-2">
            <span className="text-[10px] font-black text-emerald-600 uppercase">Mês do Relatório:</span>
            <input 
              type="month" 
              value={mesRelatorio} 
              onChange={(e) => setMesRelatorio(e.target.value)}
              className="bg-white border border-emerald-200 p-1.5 rounded-lg text-xs font-bold text-emerald-800 outline-none focus:border-emerald-500 cursor-pointer"
            />
          </div>
          <button 
            onClick={() => exportarRelatorioMensal(mesRelatorio)}
            className="bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold px-5 py-2 rounded-lg transition-all flex items-center gap-2 shadow-sm active:scale-95"
          >
            <Download size={16} /> Emitir PDF
          </button>
        </div>
      </div>

      {/* ÁREA DO GRÁFICO */}
      <div className="bg-white p-6 md:p-8 rounded-3xl shadow-sm border border-slate-200 h-[500px] flex flex-col">
        <h3 className="font-black text-slate-800 mb-6 text-lg flex items-center gap-2 uppercase tracking-tight">
          <div className="w-1.5 h-6 bg-emerald-500 rounded-full"></div>
          {configAtual.label}
        </h3>
        
        <div className="flex-1 w-full">
          {dadosTendencia.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-slate-400 italic text-center">
              <Activity size={48} className="mb-4 opacity-20" />
              Nenhum dado encontrado para o período selecionado.
            </div>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dadosTendencia} margin={{ top: 20, right: 30, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#f1f5f9" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#94a3b8', fontWeight: 600 }} dy={15} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#94a3b8', fontWeight: 600 }} dx={-10} />
                <RechartsTooltip contentStyle={{ borderRadius: '16px', border: 'none', boxShadow: '0 10px 15px -3px rgba(0,0,0,0.1)' }} />
                <Line 
                  type="monotone" 
                  dataKey="valor" 
                  stroke={configAtual.color} 
                  strokeWidth={4} 
                  dot={{ r: 6, fill: configAtual.color, stroke: '#fff', strokeWidth: 2 }} 
                  activeDot={{ r: 8 }}
                />
              </LineChart>
            </ResponsiveContainer>
          )}
        </div>
      </div>
    </div>
  );
};

  // ==========================================
  // VISÃO 2.2: MAPA EPIDEMIOLÓGICO E ORIGEM
  // ==========================================
  const renderEpidemiologia = () => {
    return (
      <div className="animate-fadeIn max-w-7xl mx-auto print:m-0 print:p-0">
        
        {/* CABEÇALHO DA TELA (Oculto na Impressão) */}
        <div className="flex flex-col md:flex-row items-start md:items-center justify-between mb-8 gap-4 print:hidden">
          <div className="flex items-center gap-4">
            <button onClick={() => setActiveView('indicadores')} className="p-2 bg-slate-200 hover:bg-slate-300 rounded-full transition-colors">
              <ArrowLeft size={20} className="text-slate-700" />
            </button>
            <div>
              <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
                <MapPin className="text-teal-600" /> Mapa Epidemiológico e Origem
              </h2>
              <p className="text-slate-500 text-sm mt-1">Análise de fluxo regional e complexidade por procedência.</p>
            </div>
          </div>
          
          {/* CONTROLES DO RELATÓRIO */}
          <div className="flex items-center gap-4 bg-white p-3 rounded-xl border border-slate-200 shadow-sm w-full md:w-auto">
            <div className="flex items-center gap-2">
              <span className="text-xs font-bold text-slate-500 uppercase">Mês do Relatório:</span>
              <input 
                type="month" 
                value={mesFiltroOrigem}
                onChange={(e) => setMesFiltroOrigem(e.target.value)}
                className="p-1.5 border border-slate-300 rounded-lg text-xs font-bold text-slate-700 bg-slate-50 outline-none cursor-pointer focus:ring-2 focus:ring-teal-100"
              />
            </div>
            <div className="w-px h-8 bg-slate-200 hidden md:block"></div>
            <button onClick={() => window.print()} className="flex items-center justify-center gap-2 bg-teal-600 hover:bg-teal-700 text-white px-4 py-2 rounded-lg text-sm font-bold transition-colors w-full md:w-auto">
              <Printer size={16} /> Gerar PDF / Imprimir
            </button>
          </div>
        </div>

        {/* CABEÇALHO OFICIAL EXCLUSIVO PARA IMPRESSÃO (Oculto na Tela) */}
        <div className="hidden print:block mb-8 border-b-2 border-slate-800 pb-4">
          <h1 className="text-3xl font-black text-slate-800">Relatório Epidemiológico de UTI</h1>
          <h2 className="text-lg font-bold text-slate-600 mt-1">Referência: {mesFiltroOrigem.split('-').reverse().join('/')}</h2>
          <p className="text-sm text-slate-500 mt-2">Documento gerado eletronicamente em {new Date().toLocaleDateString('pt-BR')}</p>
        </div>

        {/* ÁREA DOS GRÁFICOS */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 mb-8 print:block print:w-full">
          
          {/* GRÁFICO 1: PIZZA */}
          <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col print:border-none print:shadow-none print:mb-8">
            <h4 className="text-xs font-bold text-slate-500 uppercase text-center mb-4">Volume por Origem ({mesFiltroOrigem.split('-').reverse().join('/')})</h4>
            {dadosEpidemiologicos.dadosPizza.length === 0 ? (
              <div className="flex-grow flex items-center justify-center text-sm font-bold text-slate-400 italic">Sem admissões no período.</div>
            ) : (
              <div className="h-[250px] w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={dadosEpidemiologicos.dadosPizza} cx="50%" cy="50%" innerRadius={60} outerRadius={80} paddingAngle={2} dataKey="value">
                      {dadosEpidemiologicos.dadosPizza.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={CORES_PIZZA[index % CORES_PIZZA.length]} />
                      ))}
                    </Pie>
                    <RechartsTooltip formatter={(value) => [`${value} admissões`, 'Volume']} />
                    <Legend layout="horizontal" verticalAlign="bottom" align="center" wrapperStyle={{ fontSize: '11px', fontWeight: 'bold' }} />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            )}
          </div>

          {/* TABELA: LOG DE INTERNAÇÕES */}
          <div className="bg-white p-0 rounded-xl border border-slate-200 shadow-sm col-span-1 lg:col-span-2 flex flex-col overflow-hidden print:border-none print:shadow-none">
            <div className="p-4 bg-slate-50 border-b border-slate-200 print:bg-white">
              <h4 className="text-xs font-bold text-slate-700 uppercase">Log de Admissões do Período</h4>
            </div>
            <div className="overflow-y-auto max-h-[250px] print:max-h-full print:overflow-visible">
              <table className="w-full text-left text-xs border-collapse">
                <thead className="bg-white sticky top-0 z-10 shadow-sm print:shadow-none print:border-b-2 print:border-slate-800">
                  <tr>
                    <th className="p-3 text-slate-500 uppercase tracking-wider border-b border-slate-200">Paciente</th>
                    <th className="p-3 text-slate-500 uppercase tracking-wider border-b border-slate-200 text-center">Data</th>
                    <th className="p-3 text-slate-500 uppercase tracking-wider border-b border-slate-200">Origem</th>
                    <th className="p-3 text-slate-500 uppercase tracking-wider border-b border-slate-200 text-center">Status</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {dadosEpidemiologicos.listaTabela.length === 0 ? (
                    <tr><td colSpan="4" className="p-8 text-center text-slate-400 italic font-bold">Nenhum paciente internado neste mês.</td></tr>
                  ) : (
                    dadosEpidemiologicos.listaTabela.map((pac, i) => (
                      <tr key={i} className="hover:bg-slate-50 transition-colors print:border-b print:border-slate-200">
                        <td className="p-3 font-bold text-slate-700">{pac.nome}</td>
                        <td className="p-3 text-slate-600 text-center">{pac.data}</td>
                        <td className="p-3">
                          <span className={`px-2 py-1 rounded text-[10px] font-bold ${String(pac.procedencia).toLowerCase().includes('ariquemes') ? 'bg-blue-50 text-blue-700' : 'bg-teal-50 text-teal-700'} print:bg-transparent print:p-0 print:text-slate-800`}>
                            {pac.procedencia}
                          </span>
                        </td>
                        <td className="p-3 text-center">
                          <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${pac.status === 'Internado' ? 'bg-amber-100 text-amber-700' : 'bg-slate-200 text-slate-600'} print:bg-transparent print:p-0 print:border print:border-slate-300 print:px-2`}>
                            {pac.status}
                          </span>
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>

        {/* GRÁFICO 2: TENDÊNCIA 12 MESES */}
        <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm print:border-none print:shadow-none print:mt-12 print:break-inside-avoid">
          <div className="flex justify-between items-center mb-6">
            <h4 className="text-sm font-bold text-slate-800 uppercase">Tendência de Ocupação (Últimos 12 Meses)</h4>
            <span className="text-[10px] font-bold bg-blue-50 text-blue-600 px-2 py-1 rounded-full uppercase print:border print:border-blue-200 print:bg-transparent">Distribuição Percentual (%)</span>
          </div>
          <div className="h-[300px] w-full">
            <ResponsiveContainer width="100%" height="100%">
              <LineChart data={dadosEpidemiologicos.dadosLinha} margin={{ top: 10, right: 30, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#E2E8F0" />
                <XAxis dataKey="name" axisLine={false} tickLine={false} tick={{ fontSize: 11, fontWeight: 'bold', fill: '#64748B' }} dy={10} />
                <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748B' }} dx={-10} domain={[0, 100]} />
                <RechartsTooltip />
                <Legend verticalAlign="top" height={36} wrapperStyle={{ fontSize: '12px', fontWeight: 'bold' }} />
                <Line type="monotone" dataKey="Ariquemes (%)" stroke="#00205B" strokeWidth={3} dot={{ r: 4, strokeWidth: 2 }} activeDot={{ r: 6 }} />
                <Line type="monotone" dataKey="Outros Municípios (%)" stroke="#11CAA0" strokeWidth={3} dot={{ r: 4, strokeWidth: 2 }} activeDot={{ r: 6 }} />
              </LineChart>
            </ResponsiveContainer>
          </div>
        </div>

      </div>
    );
  };

  // ==========================================
  // VISÃO 3: CONTROLE MICROBIOLÓGICO E IRAS (CCIH)
  // ==========================================
  const renderQualidade = () => {
    return (
      <div className="animate-fadeIn">
        {/* CABEÇALHO */}
        <div className="flex items-center gap-4 mb-6">
          <button onClick={() => setActiveView('hub')} className="p-2 bg-slate-200 hover:bg-slate-300 rounded-full transition-colors">
            <ArrowLeft size={20} className="text-slate-700" />
          </button>
          <div>
            <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
              <Microscope className="text-purple-600" /> Controle Microbiológico e IRAS
            </h2>
            <p className="text-slate-500 text-sm mt-1">Vigilância epidemiológica, culturas e prevenção de infecções relacionadas à assistência.</p>
          </div>
        </div>

        {/* NAVEGAÇÃO INTERNA (ABAS) */}
        <div className="flex flex-wrap justify-between items-end border-b border-slate-200 mb-6 gap-4">
          
          {/* Container das Abas (à esquerda) */}
          <div className="flex gap-2 overflow-x-auto scrollbar-hide">
            <button 
              onClick={() => setAbaIrasAtiva('geral')}
              className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap ${abaIrasAtiva === 'geral' ? 'border-purple-600 text-purple-700 bg-purple-50/50 rounded-t-xl' : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}
            >
              Visão Geral
            </button>
            <button 
              onClick={() => setAbaIrasAtiva('pav')}
              className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap ${abaIrasAtiva === 'pav' ? 'border-purple-600 text-purple-700 bg-purple-50/50 rounded-t-xl' : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}
            >
              PAV (Pneumonia)
            </button>
            <button 
              onClick={() => setAbaIrasAtiva('ipcsc')}
              className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap ${abaIrasAtiva === 'ipcsc' ? 'border-purple-600 text-purple-700 bg-purple-50/50 rounded-t-xl' : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}
            >
              IPCSL (Corrente Sanguínea)
            </button>
            <button 
              onClick={() => setAbaIrasAtiva('itu')}
              className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap ${abaIrasAtiva === 'itu' ? 'border-purple-600 text-purple-700 bg-purple-50/50 rounded-t-xl' : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}
            >
              ITU-AC (Trato Urinário)
            </button>
          </div>

          {/* Botão e Seletor de Mês Gerar Relatório (à direita) */}
          <div className="mb-2 flex items-center gap-2 bg-slate-100 border border-slate-200 p-1 rounded-xl shadow-sm">
            <input 
              type="month" 
              value={mesRelatorioSelecao} 
              onChange={(e) => setMesRelatorioSelecao(e.target.value)} 
              className="p-2 border border-slate-300 rounded-lg text-xs font-black outline-none bg-white text-slate-700 cursor-pointer"
              title="Escolha o mês do relatório"
            />
            <button 
              onClick={() => setModalRelatorioAberto(true)}
              className="bg-indigo-600 hover:bg-indigo-700 text-white px-4 py-2 rounded-lg flex items-center gap-2 text-xs font-bold shadow-md transition-all whitespace-nowrap h-full"
            >
              <FileText size={14} /> Gerar Relatório ANVISA
            </button>
          </div>
        </div>

        {/* CONTEÚDO DAS ABAS */}
        <div className="bg-white p-8 rounded-xl shadow-sm border border-slate-200 min-h-[400px] flex items-center justify-center">
          
          {/* ========================================= */}
          {/* ABA GERAL */}
          {/* ========================================= */}
          {abaIrasAtiva === 'geral' && (
            <div className="w-full animate-fadeIn space-y-6">
              <div className="grid md:grid-cols-2 gap-4">
                
                {/* GRÁFICO DDD */}
                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col h-80">
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="font-bold text-slate-700 text-sm uppercase flex items-center gap-2">
                      <Activity size={16} className="text-purple-600" /> Densidade de Incidência
                    </h3>
                    <select 
                      className="text-xs p-1 border rounded bg-slate-50 outline-none font-bold text-purple-700"
                      value={atbGrafico || ''}
                      onChange={(e) => setAtbGrafico(e.target.value)}
                    >
                      {Object.keys(DDD_OMS).map(atb => (
                        <option key={atb} value={atb}>{atb}</option>
                      ))}
                    </select>
                  </div>
                  <div className="flex-1 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={historicoCCIH.map(h => ({
                        mes: h.mesLabel,
                        ddd: h[`ddd_${atbGrafico?.replace(/[^a-zA-Z0-9]/g, '_')}`]?.resultadoDI || 0
                      }))} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                        <XAxis dataKey="mes" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                        <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                        <RechartsTooltip contentStyle={{ borderRadius: '8px', border: 'none', fontSize: '12px' }} />
                        <Line type="monotone" dataKey="ddd" name={`DDD/1000 (${atbGrafico})`} stroke="#9333ea" strokeWidth={3} dot={{ r: 4, fill: '#9333ea' }} />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                {/* GRÁFICO ÁLCOOL */}
                <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm flex flex-col h-80">
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="font-bold text-slate-700 text-sm uppercase flex items-center gap-2">
                      <AlertTriangle size={16} className="text-emerald-500" /> Consumo de Álcool Gel
                    </h3>
                    <span className="text-xs font-bold text-slate-400">g/paciente-dia</span>
                  </div>
                  <div className="flex-1 w-full">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={historicoCCIH.map(h => ({
                        mes: h.mesLabel,
                        consumo: h.alcool?.resultadoDensidade || 0
                      }))} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} stroke="#e2e8f0" />
                        <XAxis dataKey="mes" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                        <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#64748b' }} />
                        <RechartsTooltip cursor={{ fill: '#f1f5f9' }} contentStyle={{ borderRadius: '8px', border: 'none', fontSize: '12px' }} />
                        <Bar dataKey="consumo" name="Consumo (g/pac-dia)" fill="#10b981" radius={[4, 4, 0, 0]} barSize={30} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              </div>

              {/* CALCULADORAS */}
              <div className="bg-slate-50 p-5 rounded-xl border border-slate-200 shadow-sm">
                <h3 className="text-sm font-black text-slate-700 uppercase mb-4 flex items-center gap-2">
                  <Activity size={16}/> Lançamento Mensal de Indicadores
                </h3>
                
                <div className="grid md:grid-cols-2 gap-6">
                  {/* CALCULADORA DDD */}
                  <div className="bg-white p-4 rounded-lg border border-purple-200 shadow-sm relative overflow-hidden">
                    <div className="absolute top-0 left-0 w-1 bg-purple-500 h-full"></div>
                    <label className="block text-xs font-bold text-slate-600 mb-3 uppercase">Calcular e Salvar DDD</label>
                    <div className="flex flex-col gap-3">
                      <div className="flex gap-2">
                        <input type="month" value={formDDD.mes || ''} onChange={e => setFormDDD({...formDDD, mes: e.target.value})} className="p-2 border rounded text-xs outline-none bg-slate-50" title="Mês de Referência" />
                        <select value={formDDD.atb || ''} onChange={e => setFormDDD({...formDDD, atb: e.target.value})} className="p-2 border rounded text-xs outline-none flex-1 bg-slate-50">
                          <option value="">Selecione o Antimicrobiano...</option>
                          {Object.keys(DDD_OMS).map(atb => (
                            <option key={atb} value={atb}>{atb} (OMS: {DDD_OMS[atb]}g)</option>
                          ))}
                        </select>
                      </div>
                      
                      <div className="flex gap-2 items-center">
                        <input type="number" value={formDDD.gramas || ''} onChange={e => setFormDDD({...formDDD, gramas: e.target.value})} placeholder="Total (Gramas)" className="p-2 border rounded text-xs outline-none w-32 bg-slate-50" />
                        
                        <button 
                          onClick={async () => {
                            if(!formDDD.atb || !formDDD.gramas) return alert("Preencha o ATB e as gramas.");
                            const padraoOMS = DDD_OMS[formDDD.atb];
                            const pacientesDiaMes = listaCenso
                              .filter(c => {
                                const dataBruta = c.dataCenso || c.data || c.id || "";
                                const dataLimpa = String(dataBruta).replace(',', ''); 
                                return dataLimpa.startsWith(formDDD.mes);
                              })
                              .reduce((acc, c) => acc + (Number(c.totalLeitosOcupados) || 0), 0);
                            
                            if(pacientesDiaMes === 0) return alert(`Atenção: Não há registros de Censo Diário para o mês ${formDDD.mes}. O cálculo exige o denominador de pacientes-dia.`);

                            const dddCalculada = ((Number(formDDD.gramas) / padraoOMS) / pacientesDiaMes) * 1000;
                            await salvarIndicadorGlobal(formDDD.mes, `ddd_${formDDD.atb.replace(/[^a-zA-Z0-9]/g, '_')}`, {
                              gramas: Number(formDDD.gramas),
                              pacientesDia: pacientesDiaMes,
                              resultadoDI: dddCalculada,
                              dataRegistro: new Date().toISOString()
                            });

                            alert(`Salvo com sucesso!\n\nResultado: ${dddCalculada.toFixed(2)} DDD / 1000 pacientes-dia.`);
                            carregarDadosCCIH();
                          }}
                          className="bg-purple-600 hover:bg-purple-700 text-white px-4 py-2 rounded text-xs font-bold transition-colors flex-1"
                        >
                          Calcular e Salvar
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* CALCULADORA DE ÁLCOOL GEL */}
                  <div className="bg-white p-4 rounded-lg border border-emerald-200 shadow-sm relative overflow-hidden">
                    <div className="absolute top-0 left-0 w-1 bg-emerald-500 h-full"></div>
                    <label className="block text-xs font-bold text-slate-600 mb-3 uppercase">Consumo de Álcool Gel</label>
                    <div className="flex flex-col gap-3">
                      <div className="flex gap-2">
                        <input type="month" value={formAlcool.mes || ''} onChange={e => setFormAlcool({...formAlcool, mes: e.target.value})} className="p-2 border rounded text-xs outline-none bg-slate-50" />
                        <input type="number" value={formAlcool.gramas || ''} onChange={e => setFormAlcool({...formAlcool, gramas: e.target.value})} placeholder="Total Ponderado (Gramas)" className="p-2 border rounded text-xs outline-none flex-1 bg-slate-50" />
                      </div>
                      <button 
                        onClick={async () => {
                          if(!formAlcool.gramas) return alert("Preencha o consumo em gramas.");
                          const pacientesDiaMes = listaCenso
                              .filter(c => {
                                const dataBruta = c.dataCenso || c.data || c.id || "";
                                const dataLimpa = String(dataBruta).replace(',', '');
                                return dataLimpa.startsWith(formAlcool.mes);
                              })
                              .reduce((acc, c) => acc + (Number(c.totalLeitosOcupados) || 0), 0);
                              
                          if(pacientesDiaMes === 0) return alert(`Atenção: Não há Censo para o mês ${formAlcool.mes}.`);
                          const consumoDensidade = Number(formAlcool.gramas) / pacientesDiaMes;
                          await salvarIndicadorGlobal(formAlcool.mes, "alcool", {
                            gramas: Number(formAlcool.gramas),
                            pacientesDia: pacientesDiaMes,
                            resultadoDensidade: consumoDensidade,
                            dataRegistro: new Date().toISOString()
                          });

                          alert(`Consumo de álcool salvo!\n\nResultado: ${consumoDensidade.toFixed(1)} g/paciente-dia.`);
                          carregarDadosCCIH();
                        }}
                        className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded text-xs font-bold transition-colors"
                      >
                        Calcular e Salvar
                      </button>
                    </div>
                  </div>
                </div>
              </div>

              {/* TABELA DE CULTURAS */}
              <div className="bg-white rounded-xl border border-slate-200 shadow-sm overflow-hidden mt-6">
                <div className="p-4 bg-slate-800 text-white flex justify-between items-center">
                  <h3 className="font-bold flex items-center gap-2">
                    <Microscope size={18} className="text-purple-400" />
                    Painel de Culturas e Classificação Epidemiológica
                  </h3>
                  <div className="flex items-center gap-2">
                    <span className="text-xs font-bold text-slate-300">Filtrar Mês:</span>
                    <input 
                      type="month" 
                      value={mesFiltroCultura || ''} 
                      onChange={(e) => setMesFiltroCultura(e.target.value)} 
                      className="p-1.5 text-xs text-slate-800 rounded outline-none" 
                    />
                  </div>
                </div>
                
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse">
                    <thead>
                      <tr className="bg-slate-100 text-slate-600 text-[10px] uppercase font-black tracking-wider">
                        <th className="p-3 border-b">Paciente / Leito</th>
                        <th className="p-3 border-b">Material / Data</th>
                        <th className="p-3 border-b">Status / Germe</th>
                        <th className="p-3 border-b">Perfil de Resistência</th>
                        <th className="p-3 border-b text-center">Classificação (ANVISA)</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(() => {
                        const culturasFiltradas = culturasGlobais.filter(c => {
                          const dataRef = c.dataColeta || c.dataResultado || "";
                          return dataRef.startsWith(mesFiltroCultura);
                        });

                        if (culturasFiltradas.length === 0) {
                          return <tr><td colSpan="5" className="p-6 text-center text-slate-400 text-sm italic">Nenhuma cultura registrada neste mês.</td></tr>;
                        }

                        return culturasFiltradas.map((cultura) => (
                          <tr key={cultura.id} className="border-b hover:bg-slate-50 transition-colors">
                            <td className="p-3">
                              <div className="font-bold text-sm text-slate-800 truncate max-w-[150px] uppercase">{cultura.pacienteNome}</div>
                              <div className="text-xs text-slate-500">Leito {cultura.leito}</div>
                            </td>
                            <td className="p-3">
                              <div className="font-bold text-xs text-slate-700 uppercase">{cultura.tipo}</div>
                              <div className="text-[10px] text-slate-500">Coleta: {cultura.dataColeta ? cultura.dataColeta.split('-').reverse().join('/') : 'N/D'}</div>
                            </td>
                            <td className="p-3">
                              {cultura.status === "Positivo" ? (
                                <div>
                                  <span className="text-[10px] font-black bg-red-100 text-red-700 px-2 py-0.5 rounded">POSITIVO</span>
                                  <div className="text-xs font-bold text-slate-800 mt-1">{cultura.germe}</div>
                                </div>
                              ) : cultura.status === "Negativo" ? (
                                <span className="text-[10px] font-black bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded">NEGATIVO</span>
                              ) : (
                                <span className="text-[10px] font-black bg-amber-100 text-amber-700 px-2 py-0.5 rounded">PENDENTE</span>
                              )}
                            </td>
                            <td className="p-3">
                              {cultura.status === "Positivo" && cultura.resistentes && cultura.resistentes.length > 0 ? (
                                <div className="flex flex-wrap gap-1 max-w-[150px]">
                                  {cultura.resistentes.map((atb, idx) => (
                                    <span key={idx} className="bg-red-600 text-white text-[9px] px-1.5 py-0.5 rounded font-bold shadow-sm">{atb}</span>
                                  ))}
                                </div>
                              ) : cultura.status === "Positivo" ? (
                                <span className="text-xs text-slate-400 italic">Sem resistências.</span>
                              ) : (
                                <span className="text-xs text-slate-300">-</span>
                              )}
                            </td>
                            <td className="p-3 text-center">
                              {cultura.status !== "Positivo" ? (
                                <span className="text-[10px] text-slate-300">Não aplicável</span>
                              ) : cultura.irasAssociada ? (
                                <span className="inline-block bg-purple-50 border border-purple-300 text-purple-700 px-2 py-1 rounded text-[10px] font-black uppercase">
                                  {cultura.irasAssociada}
                                </span>
                              ) : (
                                <span className="text-[10px] text-slate-400 italic">
                                  Classificar na aba da IRA
                                </span>
                              )}
                            </td>
                          </tr>
                        ));
                      })()}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}

          {/* ========================================= */}
          {/* ABA PAV */}
          {/* ========================================= */}
          {abaIrasAtiva === 'pav' && (
            <div className="w-full animate-fadeIn space-y-6">
              
              <div className="bg-gradient-to-r from-slate-800 to-slate-900 rounded-xl p-6 text-white shadow-lg flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                  <h3 className="text-xl font-black flex items-center gap-2">
                    <ShieldAlert size={24} className="text-red-400" />
                    Central de Vigilância: PAV
                  </h3>
                  <p className="text-slate-300 text-sm mt-1 max-w-xl">
                    Os prontuários são auditados automaticamente na nuvem todos os dias às 23:59h. 
                    Aqui você gerencia os alertas gerados pelo sistema.
                  </p>
                </div>
                
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2 bg-slate-700/50 p-2 rounded-lg border border-slate-600">
                    <span className="text-xs font-bold text-slate-300">Mês de Análise:</span>
                    <input 
                      type="month" 
                      value={mesFiltroIrasCompartilhado || ''} 
                      onChange={(e) => {
                        setMesFiltroIrasCompartilhado(e.target.value);
                        setTimeout(() => carregarAuditoriasPAV(), 50);
                      }} 
                      className="p-1.5 text-xs text-slate-800 rounded font-bold outline-none bg-white cursor-pointer" 
                    />
                  </div>

                  <div className="flex gap-2">
                    <button 
                      onClick={forcarVarreduraManualPAV}
                      className="bg-red-600 hover:bg-red-500 px-4 py-2 rounded-lg text-sm font-bold shadow transition-all flex items-center gap-2"
                    >
                      <Search size={16} /> Forçar Varredura
                    </button>
                  </div>
                </div>
              </div>

              {/* NAVEGAÇÃO INTERNA PAV + BOTAO MANUAL */}
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-slate-200 pb-2 gap-4">
                <div className="flex gap-2">
                  {[
                    { id: 'Suspeito', label: 'Alerta de Suspeita', color: 'bg-amber-100 text-amber-700' },
                    { id: 'Confirmado', label: 'PAV Confirmada', color: 'bg-red-100 text-red-700' },
                    { id: 'Descartado', label: 'Descartados', color: 'bg-emerald-100 text-emerald-700' }
                  ].map(tab => {
                    const count = auditoriasPAV.filter(a => a.status === tab.id && a.mesReferencia === mesFiltroIrasCompartilhado).length;
                    return (
                      <button
                        key={tab.id}
                        onClick={() => setFiltroStatusPAV(tab.id)}
                        className={`px-4 py-2 rounded-t-lg font-bold text-sm transition-colors flex items-center gap-2 ${filtroStatusPAV === tab.id ? 'bg-white border-t-2 border-l border-r border-slate-200 text-slate-800 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)] relative translate-y-[1px]' : 'bg-slate-50 text-slate-500 hover:bg-slate-100 border-b border-transparent'}`}
                      >
                        {tab.label}
                        <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${tab.color}`}>{count}</span>
                      </button>
                    );
                  })}
                </div>
                <button 
                  onClick={() => setIsModalManualPAVOpen(true)}
                  className="bg-white border-2 border-red-500 text-red-600 hover:bg-red-50 px-4 py-2 rounded-lg text-sm font-bold shadow-sm transition-all flex items-center gap-2"
                >
                  <PlusCircle size={16} /> Lançar PAV Manual
                </button>
              </div>

              {/* LISTA DE CASOS PAV */}
              <div className="grid md:grid-cols-3 gap-4 bg-slate-50/50 p-4 rounded-b-xl border border-t-0 border-slate-200 min-h-[300px]">
                {auditoriasPAV.filter(a => a.status === filtroStatusPAV && a.mesReferencia === mesFiltroIrasCompartilhado).length === 0 ? (
                  <div className="col-span-3 flex flex-col items-center justify-center text-slate-400 py-10">
                    <CheckCircle size={48} className="text-slate-300 mb-3 opacity-50"/>
                    <p className="font-bold">Nenhum caso {filtroStatusPAV.toLowerCase()} neste mês.</p>
                  </div>
                ) : (
                  auditoriasPAV.filter(a => a.status === filtroStatusPAV && a.mesReferencia === mesFiltroIrasCompartilhado).map((caso) => (
                    <div key={caso.firebaseId} className={`bg-white border-2 rounded-xl p-4 shadow-sm relative overflow-hidden transition-all hover:shadow-md ${filtroStatusPAV === 'Suspeito' ? 'border-amber-200' : filtroStatusPAV === 'Confirmado' ? 'border-red-200' : 'border-emerald-200'}`}>
                      <div className={`absolute top-0 left-0 w-2 h-full ${filtroStatusPAV === 'Suspeito' ? 'bg-amber-500' : filtroStatusPAV === 'Confirmado' ? 'bg-red-500' : 'bg-emerald-500'}`}></div>
                      <div className="pl-3 flex flex-col h-full">
                        <div className="flex justify-between items-start mb-2">
                          <span className="text-[10px] font-black text-slate-400 uppercase">Data: {caso.dataSuspeita ? caso.dataSuspeita.split('-').reverse().join('/') : 'N/D'}</span>
                          <span className="text-xs font-bold text-slate-800">Leito {caso.leito}</span>
                        </div>
                        <h4 className="font-bold text-slate-800 text-sm truncate uppercase">{caso.nome}</h4>
                        <p className="text-[10px] text-slate-500 mt-2 mb-4 italic line-clamp-2">{caso.evidencias?.justificativa}</p>
                        
                        <div className="mt-auto pt-4 border-t border-slate-50">
                          <button 
                            onClick={() => setModalAuditoriaPAV(caso)}
                            className={`w-full text-white text-xs font-bold py-2 rounded transition-colors flex items-center justify-center gap-2 ${filtroStatusPAV === 'Suspeito' ? 'bg-slate-800 hover:bg-slate-700' : 'bg-slate-200 text-slate-600 hover:bg-slate-300'}`}
                          >
                            <Search size={14} /> {filtroStatusPAV === 'Suspeito' ? 'Auditar Caso' : 'Ver Detalhes'}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* MODAL DE AUDITORIA PAV (VISUALIZAÇÃO COM ANOTAÇÕES) */}
              {modalAuditoriaPAV && (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
                  <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden animate-slideUp">
                    <div className={`p-4 text-white flex justify-between items-center ${modalAuditoriaPAV.status === 'Suspeito' ? 'bg-slate-800' : modalAuditoriaPAV.status === 'Confirmado' ? 'bg-red-700' : 'bg-emerald-700'}`}>
                      <h2 className="font-black flex items-center gap-2">
                        <ShieldAlert size={20} className="opacity-80" />
                        Prontuário de Auditoria - Leito {modalAuditoriaPAV.leito}
                      </h2>
                      <button onClick={() => setModalAuditoriaPAV(null)} className="text-white/70 hover:text-white transition-colors"><X size={24} /></button>
                    </div>

                    <div className="p-6">
                      <div className="flex justify-between items-start mb-6">
                        <div>
                          <h3 className="font-black text-xl text-slate-800 uppercase">{modalAuditoriaPAV.nome}</h3>
                          <span className="text-xs text-slate-500 font-bold">Data do Alarme: {modalAuditoriaPAV.dataSuspeita?.split('-').reverse().join('/')}</span>
                        </div>
                        <span className={`px-3 py-1 rounded-full text-xs font-black uppercase ${modalAuditoriaPAV.status === 'Suspeito' ? 'bg-amber-100 text-amber-700' : modalAuditoriaPAV.status === 'Confirmado' ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                          {modalAuditoriaPAV.status}
                        </span>
                      </div>
                      
                      <div className="space-y-4">
                        <div className="p-3 bg-blue-50 border border-blue-100 rounded-lg">
                          <h4 className="text-xs font-black text-blue-800 uppercase mb-2">Evidência Radiológica</h4>
                          <p className="text-sm text-blue-900 font-medium">✓ {modalAuditoriaPAV.evidencias?.radiologia || 'N/D'}</p>
                        </div>

                        <div className="grid md:grid-cols-2 gap-4">
                          <div className="p-3 bg-rose-50 border border-rose-100 rounded-lg">
                            <h4 className="text-xs font-black text-rose-800 uppercase mb-2 flex items-center gap-1"><Activity size={12}/> Sinais Sistêmicos</h4>
                            {modalAuditoriaPAV.evidencias?.sistemicos?.length > 0 ? (
                              <ul className="text-xs text-rose-900 font-medium space-y-1 list-disc pl-4">
                                {modalAuditoriaPAV.evidencias.sistemicos.map((e, i) => <li key={i}>{e}</li>)}
                              </ul>
                            ) : <span className="text-xs text-slate-400 italic">Nenhum sinal sistêmico mapeado.</span>}
                          </div>

                          <div className="p-3 bg-cyan-50 border border-cyan-100 rounded-lg">
                            <h4 className="text-xs font-black text-cyan-800 uppercase mb-2 flex items-center gap-1"><Wind size={12}/> Sinais Respiratórios</h4>
                            {modalAuditoriaPAV.evidencias?.respiratorios?.length > 0 ? (
                              <ul className="text-xs text-cyan-900 font-medium space-y-1 list-disc pl-4">
                                {modalAuditoriaPAV.evidencias.respiratorios.map((e, i) => <li key={i}>{e}</li>)}
                              </ul>
                            ) : <span className="text-xs text-slate-400 italic">Nenhum sinal respiratório extra mapeado.</span>}
                          </div>
                        </div>

                        {/* EXIBIÇÃO DA CULTURA SE HOUVER */}
                        {modalAuditoriaPAV.evidencias?.microbiologia && modalAuditoriaPAV.evidencias.microbiologia !== "Não aplicado" && (
                          <div className="p-3 bg-purple-50 border border-purple-100 rounded-lg mt-4">
                            <h4 className="text-xs font-black text-purple-800 uppercase mb-2">Evidência Microbiológica</h4>
                            <p className="text-sm text-purple-900 font-medium">✓ {modalAuditoriaPAV.evidencias.microbiologia}</p>
                          </div>
                        )}
                      </div>

                      {/* CLASSIFICAÇÃO DA CULTURA (ANVISA) — decisão acontece aqui */}
                      <div className="mt-6 bg-purple-50 border border-purple-200 p-3 rounded-lg shadow-sm">
                        <label className="text-xs font-black text-purple-800 uppercase flex items-center gap-1 mb-2">
                          <Microscope size={14} /> Classificação da Cultura (ANVISA)
                        </label>
                        {(() => {
                          const cult = localizarCulturaDoCaso(modalAuditoriaPAV);
                          if (!cult) {
                            return (
                              <p className="text-[11px] text-slate-400 italic">
                                Nenhuma cultura positiva localizada para este caso. Caso clínico sem confirmação microbiológica.
                              </p>
                            );
                          }
                          return (
                            <>
                              <p className="text-[11px] text-purple-900 font-bold mb-2">
                                {cult.tipo || "Cultura"} · {cult.germe || "sem germe"} · coleta {fmtDataBR(cult.dataColeta)}
                              </p>
                              <select
                                value={cult.irasAssociada || ""}
                                onChange={(e) => salvarClassificacaoCultura(modalAuditoriaPAV, e.target.value)}
                                className={`w-full p-2.5 border-2 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-purple-200 transition-all cursor-pointer ${
                                  cult.irasAssociada ? "border-purple-400 bg-white text-purple-800" : "border-amber-300 bg-amber-50 text-amber-700"
                                }`}
                              >
                                <option value="">Não classificado</option>
                                <option value="Colonizacao">Apenas Colonização</option>
                                <option value="PAV">PAV (Pneumonia)</option>
                                <option value="IPCS-C">IPCS-C (Corrente Sanguínea)</option>
                                <option value="ITU-AC">ITU-AC (Trato Urinário)</option>
                                <option value="Outra">Outra</option>
                              </select>
                            </>
                          );
                        })()}
                      </div>

                      {/* NOVO CAMPO DE ANOTAÇÕES DA CCIH */}
                      <div className="mt-6 bg-slate-50 border border-slate-200 p-3 rounded-lg shadow-sm">
                        <label className="text-xs font-black text-slate-500 uppercase flex items-center gap-1 mb-2">
                          <Edit3 size={14} /> Parecer / Justificativa da CCIH:
                        </label>
                        <textarea
                          className="w-full p-2.5 border border-slate-300 rounded-lg text-sm text-slate-700 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 bg-white transition-all resize-none"
                          rows="3"
                          placeholder="Descreva os motivos clínicos para confirmar ou descartar este caso (Ex: Paciente já apresentava infiltrado prévio à intubação)..."
                          defaultValue={modalAuditoriaPAV.notaCCIH || ""}
                          onBlur={(e) => salvarNotaCCIH(modalAuditoriaPAV.firebaseId, e.target.value)}
                        ></textarea>
                        <p className="text-[10px] text-slate-400 mt-1 italic text-right">* A nota é salva automaticamente ao sair do campo.</p>
                      </div>

                      {modalAuditoriaPAV.status === 'Suspeito' && (
                        <div className="mt-6 flex flex-col gap-3 pt-4 border-t border-slate-100">
                          <div className="flex gap-4">
                            <button 
                              onClick={() => {
                                atualizarStatusPAV(modalAuditoriaPAV.firebaseId, 'Confirmado');
                                setModalAuditoriaPAV(null);
                              }} 
                              className="flex-1 bg-red-600 hover:bg-red-700 text-white font-bold py-3 rounded-xl transition-colors flex items-center justify-center gap-2 shadow-sm"
                            >
                              <CheckCircle size={18} /> Confirmar PAV
                            </button>
                            <button 
                              onClick={() => {
                                atualizarStatusPAV(modalAuditoriaPAV.firebaseId, 'Descartado');
                                setModalAuditoriaPAV(null);
                              }} 
                              className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold py-3 rounded-xl transition-colors shadow-sm"
                            >
                              Descartar Suspeita
                            </button>
                          </div>
                          <button 
                            onClick={() => {
                              atualizarStatusPAV(modalAuditoriaPAV.firebaseId, 'Importada');
                              setModalAuditoriaPAV(null);
                            }} 
                            className="w-full bg-amber-600 hover:bg-amber-700 text-white font-bold py-3 rounded-xl transition-colors flex items-center justify-center gap-2 shadow-sm"
                          >
                            <ShieldAlert size={18} /> Registrar como Importada (não contabiliza na UTI)
                          </button>
                        </div>
                      )}
                      {modalAuditoriaPAV.status !== 'Suspeito' && (
                        <div className="mt-6 text-center">
                          <button 
                            onClick={() => {
                              atualizarStatusPAV(modalAuditoriaPAV.firebaseId, 'Suspeito');
                              setModalAuditoriaPAV(null);
                            }}
                            className="text-xs font-bold text-slate-400 hover:text-slate-600 underline transition-colors"
                          >
                            Desfazer auditoria e retornar para Suspeitos
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* MODAL DE INSERÇÃO MANUAL DE PAV */}
              {isModalManualPAVOpen && (
                <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
                  <div className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[95vh] animate-slideUp">
                    
                    <div className="bg-red-600 p-5 flex justify-between items-center text-white shrink-0">
                      <div>
                        <h2 className="font-black text-xl flex items-center gap-2"><PlusCircle size={24} /> Lançamento Manual de PAV</h2>
                        <p className="text-red-100 text-xs mt-1">Preencha os critérios da ANVISA. O sistema fará a validação final (D.O.E).</p>
                      </div>
                      <button onClick={() => setIsModalManualPAVOpen(false)} className="text-red-200 hover:text-white"><X size={28} /></button>
                    </div>

                    <div className="p-6 overflow-y-auto flex-1 bg-slate-50 space-y-6">
                      
                      {/* PACIENTE */}
                      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                        <label className="block text-xs font-black text-slate-500 uppercase mb-2">1. Selecione o Paciente</label>
                        <select 
                          className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg outline-none font-bold text-slate-700 uppercase"
                          value={formManualPAV.pacienteId}
                          onChange={(e) => {
                            const p = leitosConfig.find(l => l.id === e.target.value);
                            if (p) {
                              const leitoCorreto = p.leito || p.id.replace('bed_', '');
                              setFormManualPAV({...formManualPAV, pacienteId: p.id, nome: p.nome, leito: leitoCorreto});
                            }
                          }}
                        >
                          <option value="">-- Selecione o Paciente Internado --</option>
                          {leitosConfig.filter(l => l.nome).map(l => {
                            const leitoCorreto = l.leito || l.id.replace('bed_', '');
                            return (
                              <option key={l.id} value={l.id}>{l.nome} (LEITO {leitoCorreto})</option>
                            );
                          })}
                        </select>
                      </div>

                      {/* RADIOLOGIA */}
                      <div className="bg-white p-4 rounded-xl border-l-4 border-l-blue-500 border-y border-r border-slate-200 shadow-sm">
                        <label className="block text-xs font-black text-blue-600 uppercase mb-2">2. Critério Radiológico (Obrigatório)</label>
                        <div className="flex gap-4 items-center">
                          <span className="text-sm font-bold text-slate-700">Novo Infiltrado ou Progressão de infiltrado existente</span>
                          <input type="date" value={formManualPAV.dataRadiologia} onChange={e => setFormManualPAV({...formManualPAV, dataRadiologia: e.target.value})} className="p-2 border border-slate-200 rounded text-sm outline-none focus:border-blue-500 ml-auto" />
                        </div>
                      </div>

                      <div className="grid md:grid-cols-2 gap-6">
                        {/* SINAIS SISTÊMICOS */}
                        <div className="bg-white p-4 rounded-xl border-t-4 border-t-rose-500 border-x border-b border-slate-200 shadow-sm space-y-4">
                          <label className="block text-xs font-black text-rose-600 uppercase">3. Sinais Sistêmicos</label>
                          <div className="flex flex-col gap-3">
                            <label className="flex items-center justify-between p-2 hover:bg-slate-50 rounded cursor-pointer border border-transparent hover:border-slate-200">
                              <div className="flex items-center gap-2"><input type="checkbox" checked={formManualPAV.sysFebre} onChange={e => setFormManualPAV({...formManualPAV, sysFebre: e.target.checked})} className="w-4 h-4 text-rose-600 rounded focus:ring-rose-500" /><span className="text-sm font-bold text-slate-700">Febre (&gt; 38ºC)</span></div>
                              {formManualPAV.sysFebre && <input type="date" value={formManualPAV.dataFebre} onChange={e => setFormManualPAV({...formManualPAV, dataFebre: e.target.value})} className="p-1 border rounded text-xs ml-2" />}
                            </label>
                            <label className="flex items-center justify-between p-2 hover:bg-slate-50 rounded cursor-pointer border border-transparent hover:border-slate-200">
                              <div className="flex items-center gap-2"><input type="checkbox" checked={formManualPAV.sysLeuco} onChange={e => setFormManualPAV({...formManualPAV, sysLeuco: e.target.checked})} className="w-4 h-4 text-rose-600 rounded focus:ring-rose-500" /><span className="text-sm font-bold text-slate-700">Leucopenia (&lt;4k) ou Leucocitose (&gt;12k)</span></div>
                              {formManualPAV.sysLeuco && <input type="date" value={formManualPAV.dataLeuco} onChange={e => setFormManualPAV({...formManualPAV, dataLeuco: e.target.value})} className="p-1 border rounded text-xs ml-2" />}
                            </label>
                            <label className="flex items-center justify-between p-2 hover:bg-slate-50 rounded cursor-pointer border border-transparent hover:border-slate-200">
                              <div className="flex items-center gap-2"><input type="checkbox" checked={formManualPAV.sysSensorio} onChange={e => setFormManualPAV({...formManualPAV, sysSensorio: e.target.checked})} className="w-4 h-4 text-rose-600 rounded focus:ring-rose-500" /><span className="text-sm font-bold text-slate-700">Alt. Sensório (Pacientes &ge; 70 anos)</span></div>
                              {formManualPAV.sysSensorio && <input type="date" value={formManualPAV.dataSensorio} onChange={e => setFormManualPAV({...formManualPAV, dataSensorio: e.target.value})} className="p-1 border rounded text-xs ml-2" />}
                            </label>
                          </div>
                        </div>

                        {/* SINAIS RESPIRATÓRIOS */}
                        <div className="bg-white p-4 rounded-xl border-t-4 border-t-cyan-500 border-x border-b border-slate-200 shadow-sm space-y-4">
                          <label className="block text-xs font-black text-cyan-600 uppercase">4. Sinais Respiratórios</label>
                          <div className="flex flex-col gap-3">
                            <div className="p-2 border border-slate-100 rounded bg-slate-50/50">
                              <label className="flex items-center justify-between cursor-pointer mb-2">
                                <div className="flex items-center gap-2"><input type="checkbox" checked={formManualPAV.respSecrecao} onChange={e => setFormManualPAV({...formManualPAV, respSecrecao: e.target.checked})} className="w-4 h-4 text-cyan-600 rounded" /><span className="text-sm font-bold text-slate-700">Alt. na Secreção Traqueal</span></div>
                                {formManualPAV.respSecrecao && <input type="date" value={formManualPAV.dataSecrecao} onChange={e => setFormManualPAV({...formManualPAV, dataSecrecao: e.target.value})} className="p-1 border rounded text-xs" />}
                              </label>
                              {formManualPAV.respSecrecao && <input type="text" placeholder="Especifique: Purulenta, aumento de volume..." value={formManualPAV.detSecrecao} onChange={e => setFormManualPAV({...formManualPAV, detSecrecao: e.target.value})} className="w-full p-2 text-xs border rounded outline-none" />}
                            </div>
                            
                            <label className="flex items-center justify-between p-2 hover:bg-slate-50 rounded cursor-pointer border border-transparent hover:border-slate-200">
                              <div className="flex items-center gap-2"><input type="checkbox" checked={formManualPAV.respTosse} onChange={e => setFormManualPAV({...formManualPAV, respTosse: e.target.checked})} className="w-4 h-4 text-cyan-600 rounded" /><span className="text-sm font-bold text-slate-700">Tosse, Dispneia ou Taquipneia</span></div>
                              {formManualPAV.respTosse && <input type="date" value={formManualPAV.dataTosse} onChange={e => setFormManualPAV({...formManualPAV, dataTosse: e.target.value})} className="p-1 border rounded text-xs ml-2" />}
                            </label>

                            <label className="flex items-center justify-between p-2 hover:bg-slate-50 rounded cursor-pointer border border-transparent hover:border-slate-200">
                              <div className="flex items-center gap-2"><input type="checkbox" checked={formManualPAV.respAusculta} onChange={e => setFormManualPAV({...formManualPAV, respAusculta: e.target.checked})} className="w-4 h-4 text-cyan-600 rounded" /><span className="text-sm font-bold text-slate-700">Novos estertores na ausculta</span></div>
                              {formManualPAV.respAusculta && <input type="date" value={formManualPAV.dataAusculta} onChange={e => setFormManualPAV({...formManualPAV, dataAusculta: e.target.value})} className="p-1 border rounded text-xs ml-2" />}
                            </label>

                            <div className="p-2 border border-slate-100 rounded bg-slate-50/50">
                              <label className="flex items-center justify-between cursor-pointer mb-2">
                                <div className="flex items-center gap-2"><input type="checkbox" checked={formManualPAV.respTroca} onChange={e => setFormManualPAV({...formManualPAV, respTroca: e.target.checked})} className="w-4 h-4 text-cyan-600 rounded" /><span className="text-sm font-bold text-slate-700">Piora da Troca Gasosa</span></div>
                                {formManualPAV.respTroca && <input type="date" value={formManualPAV.dataTroca} onChange={e => setFormManualPAV({...formManualPAV, dataTroca: e.target.value})} className="p-1 border rounded text-xs" />}
                              </label>
                              {formManualPAV.respTroca && <input type="text" placeholder="Especifique: Queda na P/F, aumento de FiO2, PEEP..." value={formManualPAV.detTroca} onChange={e => setFormManualPAV({...formManualPAV, detTroca: e.target.value})} className="w-full p-2 text-xs border rounded outline-none" />}
                            </div>
                          </div>
                        </div>
                      </div>

                      {/* MICROBIOLÓGICO */}
                      <div className="bg-purple-50 p-4 rounded-xl border border-purple-200 shadow-sm">
                        <label className="flex items-center justify-between cursor-pointer mb-2">
                          <div className="flex items-center gap-2">
                            <input type="checkbox" checked={formManualPAV.microCultura} onChange={e => setFormManualPAV({...formManualPAV, microCultura: e.target.checked})} className="w-5 h-5 text-purple-600 rounded focus:ring-purple-500" />
                            <span className="text-sm font-black text-purple-800 uppercase">5. Critério Microbiológico (Opcional)</span>
                          </div>
                          {formManualPAV.microCultura && <input type="date" value={formManualPAV.dataCultura} onChange={e => setFormManualPAV({...formManualPAV, dataCultura: e.target.value})} className="p-2 border border-purple-300 rounded text-xs font-bold text-purple-900 bg-white outline-none" />}
                        </label>
                        {formManualPAV.microCultura && (
                          <div className="mt-3 flex flex-col gap-2 pl-7 animate-fadeIn">
                            <span className="text-xs font-bold text-purple-700">Cultura de Aspirado Traqueal &ge; 10⁶ UFC/mL</span>
                            <input type="text" placeholder="Especifique o microrganismo isolado..." value={formManualPAV.germeCultura} onChange={e => setFormManualPAV({...formManualPAV, germeCultura: e.target.value})} className="w-full p-3 bg-white border border-purple-200 rounded-lg outline-none focus:border-purple-500 text-sm font-bold text-slate-700" />
                            <p className="text-[10px] text-purple-600 font-bold mt-1 italic">* Ao preencher este campo, o sistema exigirá apenas 1 sinal clínico (sistêmico ou respiratório) para fechar a PAV.</p>
                          </div>
                        )}
                      </div>

                      {/* PAV IMPORTADA */}
                      <div className="bg-amber-50 p-4 rounded-xl border border-amber-200 shadow-sm">
                        <label className="flex items-center gap-3 cursor-pointer">
                          <input 
                            type="checkbox" 
                            checked={formManualPAV.ehImportada || false}
                            onChange={(e) => setFormManualPAV({...formManualPAV, ehImportada: e.target.checked})}
                            className="w-5 h-5 text-amber-600 rounded focus:ring-amber-500"
                          />
                          <div>
                            <span className="text-sm font-bold text-amber-800">PAV Importada de outra unidade</span>
                            <p className="text-[10px] text-amber-600">Caso registrado em outro serviço. Não entrará na taxa da sua UTI.</p>
                          </div>
                        </label>
                      </div>

                    </div>

                    <div className="bg-slate-100 border-t border-slate-200 p-5 flex justify-end gap-3 shrink-0">
                      <button onClick={() => setIsModalManualPAVOpen(false)} className="px-6 py-3 text-sm font-bold text-slate-500 hover:text-slate-700 transition-colors">Cancelar</button>
                      <button onClick={salvarPAVManual} className="px-8 py-3 bg-red-600 hover:bg-red-700 text-white text-sm font-bold rounded-xl shadow-md transition-colors flex items-center gap-2">
                        <CheckCircle size={18} /> Processar e Salvar PAV
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* GRÁFICO DE DENSIDADE DE INCIDÊNCIA PAV — ÚLTIMOS 12 MESES */}
              <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-200 mt-6">
                <h3 className="text-lg font-bold text-slate-800 mb-1 flex items-center gap-2">
                  <TrendingUp size={20} className="text-teal-600" />
                  Densidade de Incidência de PAV — Últimos 12 Meses
                </h3>
                <p className="text-xs text-slate-500 mb-4">
                  Casos de PAV confirmados por 1.000 dias de ventilação mecânica
                </p>
                {historicoDensidadePAV.length === 0 ? (
                  <div className="h-64 flex items-center justify-center text-slate-400 animate-pulse font-bold">
                    Carregando dados epidemiológicos...
                  </div>
                ) : (
                  <>
                    <ResponsiveContainer width="100%" height={280}>
                      <LineChart data={historicoDensidadePAV} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis 
                          dataKey="mes" 
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          axisLine={{ stroke: '#cbd5e1' }}
                          tickLine={false}
                        />
                        <YAxis 
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          axisLine={false}
                          tickLine={false}
                          label={{ value: 'DI / 1000 dias-VM', angle: -90, position: 'insideLeft', style: { fontSize: 10, fill: '#94a3b8' } }}
                        />
                        <Tooltip
                          contentStyle={{ 
                            backgroundColor: '#1e293b', 
                            border: 'none', 
                            borderRadius: '8px', 
                            fontSize: '12px',
                            color: '#fff'
                          }}
                          labelStyle={{ color: '#94a3b8', fontWeight: 'bold' }}
                          formatter={(value, name) => {
                            if (name === 'di') return [`${value} / 1000 dias-VM`, 'Densidade'];
                            return [value, name];
                          }}
                          labelFormatter={(label) => {
                            const item = historicoDensidadePAV.find(d => d.mes === label);
                            return item ? `${label} | ${item.casos} casos | ${item.diasVM} dias-VM` : label;
                          }}
                        />
                        <Line 
                          type="monotone" 
                          dataKey="di" 
                          stroke="#0d9488" 
                          strokeWidth={3}
                          dot={{ fill: '#0d9488', r: 4 }}
                          activeDot={{ r: 7, fill: '#14b8a6', stroke: '#fff', strokeWidth: 2 }}
                          name="di"
                        />
                      </LineChart>
                    </ResponsiveContainer>

                    {/* RESUMO ESTATÍSTICO */}
                    <div className="flex justify-between items-center mt-4 pt-4 border-t border-slate-100 flex-wrap gap-3">
                      <div className="flex gap-6">
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-bold block">Média 12 meses</span>
                          <span className="text-lg font-black text-slate-700">
                            {(historicoDensidadePAV.reduce((s, d) => s + d.di, 0) / historicoDensidadePAV.length).toFixed(2)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-bold block">Pico</span>
                          <span className="text-lg font-black text-red-500">
                            {Math.max(...historicoDensidadePAV.map(d => d.di)).toFixed(2)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-bold block">Mês atual</span>
                          <span className="text-lg font-black text-teal-600">
                            {historicoDensidadePAV[historicoDensidadePAV.length - 1]?.di.toFixed(2) || '0.00'}
                          </span>
                        </div>
                      </div>
                      <span className="text-[10px] text-slate-400 italic">DI = (Casos Confirmados ÷ Dias de VM) × 1000</span>
                    </div>
                  </>
                )}
              </div>

            </div>
          )}

          {/* ========================================= */}
          {/* ABA IPCS */}
          {/* ========================================= */}
          {abaIrasAtiva === 'ipcsc' && (
            <div className="w-full animate-fadeIn space-y-6">
              
              {/* CABEÇALHO IPCS */}
              <div className="bg-gradient-to-r from-indigo-800 to-indigo-900 rounded-xl p-6 text-white shadow-lg flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                  <h3 className="text-xl font-black flex items-center gap-2">
                    <ShieldAlert size={24} className="text-indigo-400" />
                    Central de Vigilância: IPCSL
                  </h3>
                  <p className="text-indigo-200 text-sm mt-1 max-w-xl">
                    Rastreio inteligente = Hemocultura Positiva + comensais vs. patógenos.
                  </p>
                </div>
                
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2 bg-indigo-700/50 p-2 rounded-lg border border-indigo-600">
                    <span className="text-xs font-bold text-indigo-200">Mês de Análise:</span>
                    <input 
                      type="month" 
                      value={mesFiltroIrasCompartilhado || ''} 
                      onChange={(e) => {
                        setMesFiltroIrasCompartilhado(e.target.value);
                        setTimeout(() => carregarAuditoriasIPCSL(), 50);
                      }} 
                      className="p-1.5 text-xs text-indigo-900 rounded font-bold outline-none bg-white cursor-pointer" 
                    />
                  </div>

                  <div className="flex gap-2">
                    <button 
                      onClick={async () => {
                        if (!db) return alert("Banco não conectado.");
                        try {
                          console.log("🕵️ INICIANDO VARREDURA DE IPCS...");
                          const snapshot = await getDocs(collection(db, "leitos_uti"));
                          const pacientesAtivos = [];
                          snapshot.forEach(doc => { if (doc.data().nome) pacientesAtivos.push({ id: doc.id, leito: doc.id.replace('bed_',''), ...doc.data() }); });

                          const listaComensais = ['staphylococcus coagulase negativo', 'epidermidis', 'hominis', 'haemolyticus', 'saprophyticus', 'corynebacterium', 'bacillus', 'micrococcus', 'propionibacterium', 'cutibacterium'];
                          let novosCasos = 0;

                          for (const p of pacientesAtivos) {
                            if (!p.culturas || !p.culturas.lista) continue;
                            
                            const hemoculturasPositivas = p.culturas.lista.filter(c => c.tipo?.toLowerCase().includes('hemocultura') && c.status === 'Positivo');
                            
                            for (const hemo of hemoculturasPositivas) {
                              if (!hemo.dataColeta) continue;
                              
                              // 1. DATA DA COLETA (O NOVO D0) com trava de fuso horário T12
                              let dColetaStr = hemo.dataColeta.includes('/') ? hemo.dataColeta.split('/').reverse().join('-') : hemo.dataColeta;
                              const dataColetaObj = new Date(`${dColetaStr}T12:00:00`);
                              const mesCorrenteHemo = dColetaStr.slice(0,7);
                              
                              // 2. É COMENSAL OU PATÓGENO RECONHECIDO?
                              const nomeGerme = hemo.germe?.toLowerCase() || "";
                              const isComensal = listaComensais.some(c => nomeGerme.includes(c));
                              
                              let criterioMicrobiologicoAprovado = false;
                              let evidenciasSistemicas = [];

                              if (!isComensal) {
                                // 🎯 IPCSL — CRITÉRIO 1: ≥1 hemocultura positiva para patógeno conhecido (não comensal)
                                criterioMicrobiologicoAprovado = true;
                              } else {
                                // 🎯 IPCSL — CRITÉRIO 2: ≥2 hemoculturas positivas para comensal (amostras múltiplas)
                                if (hemo.amostrasPositivas !== 'multiplas') continue;
                                criterioMicrobiologicoAprovado = true;
                              }

                              if (!criterioMicrobiologicoAprovado) continue;

                              // 3. ASSOCIAÇÃO AO DISPOSITIVO (CVC) — INFORMATIVA (não bloqueia o card)
                              // A classificação (IPCSL/IPCS/descartado) será feita depois; aqui só registramos o contexto
                              let infoDispositivo = "Sem registro de CVC — manter para investigação";
                              if (p.enfermagem?.cvcData) {
                                let dCvcStr = p.enfermagem.cvcData.includes('/') ? p.enfermagem.cvcData.split('/').reverse().join('-') : p.enfermagem.cvcData;
                                const dataCvcObj = new Date(`${dCvcStr}T12:00:00`);
                                const diffCvcColeta = Math.floor((dataColetaObj - dataCvcObj) / (1000 * 60 * 60 * 24));
                                infoDispositivo = `CVC inserido em ${dCvcStr.split('-').reverse().join('/')} (D${diffCvcColeta + 1} no dia da coleta)${diffCvcColeta >= 2 ? '' : ' — CVC recente (< 48h), revisar'}`;
                                if (p.enfermagem.cvcRetiradaData) {
                                  let dCvcRetStr = p.enfermagem.cvcRetiradaData.includes('/') ? p.enfermagem.cvcRetiradaData.split('/').reverse().join('-') : p.enfermagem.cvcRetiradaData;
                                  const diffRetColeta = Math.floor((dataColetaObj - new Date(`${dCvcRetStr}T12:00:00`)) / (1000 * 60 * 60 * 24));
                                  if (diffRetColeta > 1) infoDispositivo = `CVC retirado em ${dCvcRetStr.split('-').reverse().join('/')} (${diffRetColeta} dia(s) antes da coleta) — revisar`;
                                }
                              }

                              // 4. AVISO DE EPISÓDIO (14 DIAS): mesmo paciente com auditoria IPCS
                              //    nos últimos 14 dias → AINDA abre o card, mas sinaliza repetição
                              const snapAuditados = await getDocs(query(collection(db, "auditorias_ipcsl"), where("pacienteId", "==", p.id)));
                              let temAuditoriaRecente = false;
                              let dataAuditoriaRecente = null;
                              snapAuditados.forEach(docAud => {
                                const aud = docAud.data();
                                if (!aud.dataEventoDOE) return;
                                const evStr = aud.dataEventoDOE.includes('/') ? aud.dataEventoDOE.split('/').reverse().join('-') : aud.dataEventoDOE;
                                const evDate = new Date(`${evStr}T12:00:00`);
                                const diffDias = Math.floor((dataColetaObj - evDate) / (1000 * 60 * 60 * 24));
                                if (diffDias >= 0 && diffDias <= 14) {
                                  temAuditoriaRecente = true;
                                  dataAuditoriaRecente = aud.dataEventoDOE;
                                }
                              });

                              const idAuditoria = `${p.cpf || p.id}_ipcsc_${hemo.id || dColetaStr}`;
                              const docRef = doc(db, "auditorias_ipcsl", idAuditoria);
                              const audSnap = await getDoc(docRef);
                              if (!audSnap.exists()) {
                                await setDoc(docRef, {
                                  id: idAuditoria, pacienteId: p.id, nome: p.nome, leito: p.leito, mesReferencia: mesCorrenteHemo,
                                  dataSuspeita: dColetaStr, dataEventoDOE: dColetaStr, status: "Suspeito",
                                  tipoCriterio: isComensal ? "comensal" : "patogeno",
                                  germe: hemo.germe || "",
                                  repeticaoInfeccao: temAuditoriaRecente,
                                  dataEpisodioAnterior: dataAuditoriaRecente,
                                  evidencias: {
                                    microbiologia: `Coleta em: ${dColetaStr.split('-').reverse().join('/')} | ${hemo.germe} (${isComensal ? 'Comensal em 2+ amostras' : 'Patógeno Reconhecido'})`,
                                    sistemicos: ['Critério laboratorial — IPCSL não exige sinais clínicos'],
                                    dispositivo: infoDispositivo,
                                    justificativa: temAuditoriaRecente
                                      ? `Cruzamento automatizado: Hemocultura Positiva (critério IPCSL). ⚠️ ATENÇÃO: há outra IPCS deste paciente dentro do Prazo de Infecção de Repetição (14 dias) — episódio anterior em ${dataAuditoriaRecente}.`
                                      : "Cruzamento automatizado: Hemocultura Positiva (critério IPCSL)."
                                  },
                                  timestampCriacao: new Date().toISOString()
                                });
                                novosCasos++;
                              }
                            }
                          }
                          if (novosCasos > 0) alert(`🚨 ${novosCasos} novos casos suspeitos de IPCS capturados!`);
                          else alert("Nenhum novo caso de IPCS preencheu os critérios de elegibilidade.");
                          carregarAuditoriasIPCSL();
                        } catch (err) { alert("Falha na varredura."); console.error(err); }
                      }}
                      className="bg-indigo-600 hover:bg-indigo-500 px-4 py-2 rounded-lg text-sm font-bold shadow transition-all flex items-center gap-2"
                    >
                      <Search size={16} /> Forçar Varredura
                    </button>
                  </div>
                </div>
              </div>

              {/* NAVEGAÇÃO INTERNA IPCSL + BOTAO MANUAL */}
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-slate-200 pb-2 gap-4">
                <div className="flex gap-2">
                  {[
                    { id: 'Suspeito', label: 'Alerta de Suspeita', color: 'bg-amber-100 text-amber-700' },
                    { id: 'IPCSL', label: 'IPCSL Confirmada', color: 'bg-red-100 text-red-700' },
                    { id: 'NaoRelacionada', label: 'Não Relacionada ao Cateter', color: 'bg-sky-100 text-sky-700' },
                    { id: 'Importada', label: 'Importadas', color: 'bg-orange-100 text-orange-700' },
                    { id: 'Descartado', label: 'Descartados', color: 'bg-emerald-100 text-emerald-700' }
                  ].map(tab => {
                    const count = auditoriasIPCSC.filter(a => a.status === tab.id && mesEfetivoAuditoria(a) === mesFiltroIrasCompartilhado).length;
                    return (
                      <button
                        key={tab.id}
                        onClick={() => setFiltroStatusIPCSC(tab.id)}
                        className={`px-4 py-2 rounded-t-lg font-bold text-sm transition-colors flex items-center gap-2 ${filtroStatusIPCSC === tab.id ? 'bg-white border-t-2 border-l border-r border-slate-200 text-slate-800 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)] relative translate-y-[1px]' : 'bg-slate-50 text-slate-500 hover:bg-slate-100 border-b border-transparent'}`}
                      >
                        {tab.label}
                        <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${tab.color}`}>{count}</span>
                      </button>
                    );
                  })}
                </div>

                {/* BOTÃO DE LANÇAMENTO MANUAL IPCSL */}
                <button 
                  onClick={() => setIsModalManualIPCSLOpen(true)}
                  className="bg-white border-2 border-indigo-500 text-indigo-600 hover:bg-indigo-50 px-4 py-2 rounded-lg text-sm font-bold shadow-sm transition-all flex items-center gap-2"
                >
                  <PlusCircle size={16} /> Lançar IPCSL Manual
                </button>
              </div>

              {/* LISTA DE CASOS IPCSL */}
              <div className="grid md:grid-cols-3 gap-4 bg-slate-50/50 p-4 rounded-b-xl border border-t-0 border-slate-200 min-h-[300px]">
                {auditoriasIPCSC.filter(a => a.status === filtroStatusIPCSC && mesEfetivoAuditoria(a) === mesFiltroIrasCompartilhado).length === 0 ? (
                  <div className="col-span-3 flex flex-col items-center justify-center text-slate-400 py-10">
                    <CheckCircle size={48} className="text-slate-300 mb-3 opacity-50"/>
                    <p className="font-bold">Nenhum caso {filtroStatusIPCSC.toLowerCase()} neste mês.</p>
                  </div>
                ) : (
                  auditoriasIPCSC.filter(a => a.status === filtroStatusIPCSC && mesEfetivoAuditoria(a) === mesFiltroIrasCompartilhado).map((caso) => (
                    <div key={caso.firebaseId} className={`bg-white border-2 rounded-xl p-4 shadow-sm relative overflow-hidden transition-all hover:shadow-md ${filtroStatusIPCSC === 'Suspeito' ? 'border-amber-200' : filtroStatusIPCSC === 'IPCSL' ? 'border-red-200' : filtroStatusIPCSC === 'NaoRelacionada' ? 'border-sky-200' : filtroStatusIPCSC === 'Importada' ? 'border-orange-200' : 'border-emerald-200'}`}>
                      <div className={`absolute top-0 left-0 w-2 h-full ${filtroStatusIPCSC === 'Suspeito' ? 'bg-amber-500' : filtroStatusIPCSC === 'IPCSL' ? 'bg-red-500' : filtroStatusIPCSC === 'NaoRelacionada' ? 'bg-sky-500' : filtroStatusIPCSC === 'Importada' ? 'bg-orange-500' : 'bg-emerald-500'}`}></div>
                      <div className="pl-3 flex flex-col h-full">
                        <div className="flex justify-between items-start mb-2">
                          <span className="text-[10px] font-black text-indigo-500 uppercase">
                            {caso.dataInfeccao ? `Infecção: ${caso.dataInfeccao.split('-').reverse().join('/')}` : `Coleta: ${caso.dataSuspeita?.split('-').reverse().join('/')}`}
                          </span>
                          <span className="text-xs font-bold text-slate-800">Leito {caso.leito}</span>
                        </div>
                        <h4 className="font-bold text-slate-800 text-sm truncate uppercase">{caso.nome}</h4>
                        <p className="text-[10px] text-slate-500 mt-2 mb-4 italic line-clamp-2">{caso.evidencias?.microbiologia}</p>

                        {caso.repeticaoInfeccao === true && (
                          <div className="mb-3 flex items-start gap-2 bg-amber-50 border border-amber-300 rounded-lg p-2.5">
                            <AlertTriangle size={16} className="text-amber-600 mt-0.5 shrink-0" />
                            <div className="text-[10px] text-amber-800 leading-snug">
                              <span className="font-black uppercase">Prazo de Infecção de Repetição</span>
                              <br />
                              Há outra IPCS deste paciente nos últimos 14 dias
                              {caso.dataEpisodioAnterior ? ` (episódio anterior em ${caso.dataEpisodioAnterior.split('-').reverse().join('/')})` : ''}.
                            </div>
                          </div>
                        )}
                        
                        <div className="mt-auto pt-4 border-t border-slate-50">
                          <button 
                            onClick={() => setmodalAuditoriaIPCSL(caso)}
                            className={`w-full text-white text-xs font-bold py-2 rounded transition-colors flex items-center justify-center gap-2 ${filtroStatusIPCSC === 'Suspeito' ? 'bg-indigo-800 hover:bg-indigo-700' : 'bg-blue-600 hover:bg-blue-700'}`}
                          >
                            <Search size={14} /> {filtroStatusIPCSC === 'Suspeito' ? 'Auditar Caso' : 'Ver Detalhes'}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* MODAL DE AUDITORIA IPCS */}
              {modalAuditoriaIPCSL && (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
                  <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden animate-slideUp flex flex-col max-h-[90vh]">
                    <div className={`p-4 text-white flex justify-between items-center ${modalAuditoriaIPCSL.status === 'Suspeito' ? 'bg-indigo-800' : modalAuditoriaIPCSL.status === 'IPCSL' ? 'bg-red-700' : modalAuditoriaIPCSL.status === 'Descartado' ? 'bg-emerald-700' : 'bg-amber-700'}`}>
                      <h2 className="font-black flex items-center gap-2">
                        <ShieldAlert size={20} className="opacity-80" />
                        Auditoria Corrente Sanguínea - Leito {modalAuditoriaIPCSL.leito}
                      </h2>
                      <button onClick={() => setmodalAuditoriaIPCSL(null)} className="text-white/70 hover:text-white transition-colors"><X size={24} /></button>
                    </div>

                    <div className="p-6 overflow-y-auto flex-1 min-h-0">
                      <div className="flex justify-between items-start mb-6">
                        <div>
                          <h3 className="font-black text-xl text-slate-800 uppercase">{modalAuditoriaIPCSL.nome}</h3>
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                            <span className="text-xs text-slate-500 font-bold">Data da Coleta (D.O.E): {modalAuditoriaIPCSL.dataSuspeita?.split('-').reverse().join('/')}</span>
                            <div className="flex items-center gap-2">
                              <span className="text-xs font-black text-slate-600">Data da Infecção:</span>
                              <input
                                type="date"
                                value={dataInfeccaoEditavel}
                                onChange={(e) => setDataInfeccaoEditavel(e.target.value)}
                                className={`px-2 py-1 rounded-lg border text-xs font-black outline-none focus:ring-2 transition-all ${
                                  dataInfeccaoEditavel
                                    ? 'border-red-300 text-red-700 focus:ring-red-200 bg-red-50'
                                    : 'border-amber-300 text-amber-700 focus:ring-amber-200 bg-amber-50'
                                }`}
                              />
                              <button
                                onClick={() => salvarDataInfeccao(modalAuditoriaIPCSL.firebaseId)}
                                className="px-2.5 py-1 rounded-lg bg-red-600 hover:bg-red-700 text-white text-[11px] font-black transition-colors"
                              >
                                Salvar
                              </button>                              
                            </div>
                          </div>
                        </div>
                        <span className={`px-3 py-1 rounded-full text-xs font-black uppercase ${modalAuditoriaIPCSL.status === 'Suspeito' ? 'bg-amber-100 text-amber-700' : modalAuditoriaIPCSL.status === 'IPCSL' ? 'bg-red-100 text-red-700' : modalAuditoriaIPCSL.status === 'Descartado' ? 'bg-emerald-100 text-emerald-700' : 'bg-orange-100 text-orange-700'}`}>
                          {modalAuditoriaIPCSL.status}
                        </span>
                      </div>
                      
                      <div className="space-y-4">
                        <div className="p-3 bg-purple-50 border border-purple-200 rounded-lg">
                          <h4 className="text-xs font-black text-purple-800 uppercase mb-2">Microbiologia (Hemocultura)</h4>
                          <p className="text-sm text-purple-900 font-bold">✓ {modalAuditoriaIPCSL.evidencias?.microbiologia}</p>
                        </div>
                      </div>

                      {/* 📅 TABELA: JANELA EPIDEMIOLÓGICA (D-3 a D+3) */}
                      <div className="mt-6 overflow-hidden rounded-lg border border-slate-200 bg-white shadow-sm">
                        <div className="px-3 py-2 bg-slate-100 border-b border-slate-200 flex flex-wrap items-center justify-between gap-2">
                          <h4 className="text-[11px] font-black text-slate-600 uppercase flex items-center gap-1">
                            <CalendarRange size={12} /> Janela Epidemiológica (D-3 a D+3)
                          </h4>
                          <span className="text-[10px] font-bold text-slate-500">
                            Dia central (coleta): {dadosJanelaIPCS?.dataColetaISO ? dadosJanelaIPCS.dataColetaISO.split('-').reverse().join('/') : '—'}
                          </span>
                        </div>
                        <table className="w-full text-xs">
                          <thead>
                            <tr className="text-[10px] uppercase text-slate-500 bg-slate-50 border-b border-slate-200">
                              <th className="text-left px-3 py-1.5 font-black w-24">Data</th>
                              <th className="text-left px-3 py-1.5 font-black w-32">Acesso Central</th>
                              <th className="text-left px-3 py-1.5 font-black">Critério</th>
                            </tr>
                          </thead>
                          <tbody>
                            {(dadosJanelaIPCS?.linhas || []).map((l, i) => (
                              <tr key={i} className={`border-b border-slate-100 last:border-0 ${l.naJanela ? 'bg-amber-50/60' : ''}`}>
                                <td className={`px-3 py-1.5 font-bold ${l.naJanela ? 'text-amber-900' : 'text-slate-400'}`}>
                                  <div className="flex items-center gap-1.5">
                                    <span>{l.data.split('-').reverse().join('/')}</span>
                                    {l.diaInternacao && (
                                      <span className="inline-block text-[9px] font-black text-slate-500 bg-slate-100 rounded px-1 py-0.5">D{l.diaInternacao}</span>
                                    )}
                                    {l.data === dadosJanelaIPCS?.dataColetaISO && (
                                      <span className="inline-block text-[9px] font-black text-white bg-amber-500 rounded px-1 py-0.5">D0</span>
                                    )}
                                  </div>
                                </td>
                                <td className="px-3 py-1.5">
                                  {l.diaAcesso && l.diaAcesso.length > 0 ? (
                                    <div className="flex flex-wrap gap-1">
                                      {l.diaAcesso.map((a, ai) => (
                                        <span key={ai} className={`inline-block px-1.5 py-0.5 rounded text-[10px] font-black uppercase ${a.tipo === 'CVC' ? 'bg-cyan-100 text-cyan-700' : 'bg-sky-100 text-sky-700'}`}>
                                          {a.tipo} D{a.dia}
                                        </span>
                                      ))}
                                    </div>
                                  ) : (
                                    <span className="text-slate-300">—</span>
                                  )}
                                </td>
                                <td className="px-3 py-1.5 font-medium text-slate-700">
                                  {l.criterio || <span className="text-slate-300">—</span>}
                                  {l.criterio && (
                                    <span className="ml-1.5 inline-block w-1.5 h-1.5 rounded-full bg-red-500 align-middle" title="Critério presente" />
                                  )}
                                </td>
                              </tr>
                            ))}
                            {(!dadosJanelaIPCS || dadosJanelaIPCS.linhas.length === 0) && (
                              <tr>
                                <td colSpan={3} className="px-3 py-4 text-center text-xs text-slate-400 font-bold">Calculando janela epidemiológica...</td>
                              </tr>
                            )}
                          </tbody>
                        </table>
                      </div>

                      {/* NOVO CAMPO DE ANOTAÇÕES DA CCIH (IPCS) */}
                      <div className="mt-6 bg-slate-50 border border-slate-200 p-3 rounded-lg shadow-sm">
                        <label className="text-xs font-black text-slate-500 uppercase flex items-center gap-1 mb-2">
                          <Edit3 size={14} /> Parecer / Justificativa da CCIH:
                        </label>
                        <textarea
                          className="w-full p-2.5 border border-slate-300 rounded-lg text-sm text-slate-700 outline-none focus:border-indigo-500 focus:ring-2 focus:ring-indigo-100 bg-white transition-all resize-none"
                          rows="3"
                          placeholder="Ex: Confirmo infecção por patógeno verdadeiro. / Descarto pois é apenas uma amostra de comensal..."
                          defaultValue={modalAuditoriaIPCSL.notaCCIH || ""}
                          onBlur={(e) => salvarNotaCCIH(modalAuditoriaIPCSL.firebaseId, e.target.value)}
                        ></textarea>
                        <p className="text-[10px] text-slate-400 mt-1 italic text-right">* A nota é salva automaticamente ao sair do campo.</p>
                      </div>

                            {modalAuditoriaIPCSL.status === 'Suspeito' && (
                        <div className="mt-6 flex flex-col gap-3 pt-4 border-t border-slate-100">
                          <div>
                            <label className="text-xs font-black text-slate-500 uppercase mb-2 block flex items-center gap-1">
                              <ShieldAlert size={14} /> Classificação do Caso:
                            </label>
                            <select
                              value={statusSelecionado}
                              onChange={(e) => setStatusSelecionado(e.target.value)}
                              className="w-full p-3 border-2 rounded-xl font-bold text-sm outline-none focus:ring-2 focus:ring-indigo-200 transition-all bg-white"
                            >
                              <option value="IPCSL">IPCSL — relacionada ao cateter</option>
                              <option value="NaoRelacionada">IPCSL — não relacionada ao cateter</option>
                              <option value="Importada">IPCSL importada (não contabiliza na UTI)</option>
                              <option value="Descartado">Descartar suspeita</option>
                            </select>
                            <p className="text-[10px] text-slate-400 mt-1.5 italic">
                              Sugestão gerada automaticamente pelo cruzamento dos critérios (hemocultura, cateter, internação e sinais clínicos). Você pode alterar antes de salvar.
                            </p>
                          </div>

                          <button
                            onClick={async () => {
                              const infec = dataInfeccaoEditavel || dadosJanelaIPCS?.dataInfeccao || "";
                              if (!db) return;
                              try {
                                await setDoc(doc(db, "auditorias_ipcsl", modalAuditoriaIPCSL.firebaseId), {
                                  status: statusSelecionado,
                                  dataInfeccao: infec || null,
                                  mesInfeccao: infec ? infec.slice(0, 7) : null,   // mês da infecção (base ANVISA)
                                  dataAuditoria: new Date().toISOString()
                                }, { merge: true });
                                setAuditoriasIPCSC(prev => prev.map(a => a.firebaseId === modalAuditoriaIPCSL.firebaseId
                                  ? { ...a, status: statusSelecionado, dataInfeccao: infec || null, mesInfeccao: infec ? infec.slice(0, 7) : null }
                                  : a));
                                setmodalAuditoriaIPCSL(null);
                                alert(`✅ Caso classificado como: ${statusSelecionado}`);
                              } catch (err) { alert("Falha ao salvar a classificação."); console.error(err); }
                            }}
                            className="w-full bg-slate-800 hover:bg-slate-700 text-white font-bold py-3 rounded-xl transition-colors flex items-center justify-center gap-2 shadow-sm"
                          >
                            <CheckCircle size={18} /> Salvar Classificação
                          </button>
                        </div>
                      )}
                      {modalAuditoriaIPCSL.status !== 'Suspeito' && (
                        <div className="mt-6 text-center">
                          <button 
                            onClick={() => {
                              atualizarStatusIPCSC(modalAuditoriaIPCSL.firebaseId, 'Suspeito');
                              setmodalAuditoriaIPCSL(null);
                            }}
                            className="text-xs font-bold text-slate-400 hover:text-slate-600 underline transition-colors"
                          >
                            Desfazer auditoria e retornar para Suspeitos
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* MODAL GIGANTE DE INSERÇÃO MANUAL DE IPCS-C */}
              {isModalManualIPCSCOpen && (
                <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
                  <div className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[95vh] animate-slideUp">
                    
                    <div className="bg-indigo-700 p-5 flex justify-between items-center text-white shrink-0">
                      <div>
                        <h2 className="font-black text-xl flex items-center gap-2"><PlusCircle size={24} /> Lançamento Manual de IPCS-C</h2>
                        <p className="text-indigo-200 text-xs mt-1">Preencha os dados da Hemocultura Positiva e sintomas. O sistema valida os Critérios da ANVISA.</p>
                      </div>
                      <button onClick={() => setIsModalManualIPCSLOpen(false)} className="text-indigo-200 hover:text-white"><X size={28} /></button>
                    </div>

                    <div className="p-6 overflow-y-auto flex-1 bg-slate-50 space-y-6">
                      
                      {/* PACIENTE */}
                      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                        <label className="block text-xs font-black text-slate-500 uppercase mb-2">1. Selecione o Paciente</label>
                        <select 
                          className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg outline-none font-bold text-slate-700 uppercase"
                          value={formManualIPCSC.pacienteId}
                          onChange={(e) => {
                            const p = leitosConfig.find(l => l.id === e.target.value);
                            if (p) {
                              const leitoCorreto = p.leito || p.id.replace('bed_', '');
                              setFormManualIPCSC({...formManualIPCSC, pacienteId: p.id, nome: p.nome, leito: leitoCorreto});
                            }
                          }}
                        >
                          <option value="">-- Selecione o Paciente Internado --</option>
                          {leitosConfig.filter(l => l.nome).map(l => {
                            const leitoCorreto = l.leito || l.id.replace('bed_', '');
                            return (
                              <option key={l.id} value={l.id}>{l.nome} (LEITO {leitoCorreto})</option>
                            );
                          })}
                        </select>
                      </div>

                      {/* DADOS DA HEMOCULTURA */}
                      <div className="bg-white p-4 rounded-xl border-l-4 border-l-purple-500 border-y border-r border-slate-200 shadow-sm space-y-4">
                        <h3 className="text-xs font-black text-purple-600 uppercase">2. Dados Microbiológicos (Hemocultura)</h3>
                        
                        <div className="grid md:grid-cols-2 gap-4">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Microrganismo Isolado</label>
                            <input type="text" placeholder="Ex: Klebsiella pneumoniae" value={formManualIPCSC.germe} onChange={e => setFormManualIPCSC({...formManualIPCSC, germe: e.target.value})} className="w-full p-2 border border-slate-200 rounded text-sm outline-none focus:border-purple-500 font-bold" />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Data da Coleta (D.O.E)</label>
                            <input type="date" value={formManualIPCSC.dataColeta} onChange={e => setFormManualIPCSC({...formManualIPCSC, dataColeta: e.target.value})} className="w-full p-2 border border-slate-200 rounded text-sm outline-none focus:border-purple-500 font-bold text-slate-700" />
                          </div>
                        </div>

                        <div>
                          <label className="text-xs font-bold text-slate-600 mb-2 block">Data da Infecção</label>
                          <input
                            type="date"
                            value={formManualIPCSC.dataInfeccao}
                            onChange={(e) => setFormManualIPCSC({ ...formManualIPCSC, dataInfeccao: e.target.value })}
                            className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-indigo-300"
                          />
                          <p className="text-[10px] text-slate-400 mt-1">Define o mês de referência da auditoria.</p>
                        </div>

                        <div className="pt-2">
                          <label className="block text-[10px] font-bold text-slate-500 uppercase mb-2">Classificação do Patógeno (Regra ANVISA)</label>
                          <div className="flex flex-col gap-3">
                            <label className={`p-3 rounded-lg border-2 cursor-pointer transition-all flex items-center gap-3 ${formManualIPCSC.tipoGerme === 'patogeno' ? 'border-purple-500 bg-purple-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                              <input type="radio" value="patogeno" checked={formManualIPCSC.tipoGerme === 'patogeno'} onChange={e => setFormManualIPCSC({...formManualIPCSC, tipoGerme: e.target.value})} className="w-4 h-4 text-purple-600 focus:ring-purple-500" />
                              <div>
                                <div className="font-bold text-sm text-slate-800">Patógeno Reconhecido</div>
                                <div className="text-[10px] text-slate-500 mt-0.5">S. aureus, Enterococcus, Gram-negativos, Candida... (Não exige sinais clínicos).</div>
                              </div>
                            </label>
                            
                            <label className={`p-3 rounded-lg border-2 cursor-pointer transition-all flex flex-col gap-3 ${formManualIPCSC.tipoGerme === 'comensal' ? 'border-amber-500 bg-amber-50' : 'border-slate-200 bg-white hover:bg-slate-50'}`}>
                              <div className="flex items-center gap-3">
                                <input type="radio" value="comensal" checked={formManualIPCSC.tipoGerme === 'comensal'} onChange={e => setFormManualIPCSC({...formManualIPCSC, tipoGerme: e.target.value})} className="w-4 h-4 text-amber-600 focus:ring-amber-500" />
                                <div>
                                  <div className="font-bold text-sm text-slate-800">Comensal de Pele</div>
                                  <div className="text-[10px] text-slate-500 mt-0.5">Coagulase-negativo, Corynebacterium, Bacillus... (Exige múltiplas amostras + Sinais).</div>
                                </div>
                              </div>
                              {formManualIPCSC.tipoGerme === 'comensal' && (
                                <div className="pl-7 animate-fadeIn">
                                  <label className="flex items-center gap-2 cursor-pointer p-2 bg-white rounded border border-amber-200">
                                    <input type="checkbox" checked={formManualIPCSC.multiplasAmostras} onChange={e => setFormManualIPCSC({...formManualIPCSC, multiplasAmostras: e.target.checked})} className="w-4 h-4 text-amber-600 rounded" />
                                    <span className="text-sm font-bold text-amber-900">Confirmo que isolou em DUAS ou mais amostras de sangue na mesma ocasião.</span>
                                  </label>
                                </div>
                              )}
                            </label>
                            {formManualIPCSC.tipoGerme === 'patogeno' ? (
                                <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold rounded-xl px-3 py-2">
                                  ✓ Patógeno reconhecido — critério microbiológico satisfeito.
                                </div>
                              ) : (
                                <div className="space-y-1">
                                  {comensalSemMultiplas && (
                                    <div className="bg-amber-50 border border-amber-200 text-amber-700 text-xs font-bold rounded-xl px-3 py-2">
                                      ⚠️ Para comensais de pele, marque "múltiplas amostras positivas".
                                    </div>
                                  )}
                                  {comensalSemSinal && (
                                    <div className="bg-amber-50 border border-amber-200 text-amber-700 text-xs font-bold rounded-xl px-3 py-2">
                                      ⚠️ Para comensais de pele, preencha ao menos 1 sinal clínico sistêmico (Febre, Calafrios ou Hipotensão).
                                    </div>
                                  )}
                                  {!comensalSemMultiplas && !comensalSemSinal && (
                                    <div className="bg-emerald-50 border border-emerald-200 text-emerald-700 text-xs font-bold rounded-xl px-3 py-2">
                                      ✓ Critérios de comensal preenchidos.
                                    </div>
                                  )}
                                </div>
                              )}
                          </div>
                        </div>
                      </div>

                      {/* SINAIS SISTÊMICOS */}
                      <div className={`bg-white p-4 rounded-xl border-t-4 border-x border-b border-slate-200 shadow-sm space-y-4 transition-all ${formManualIPCSC.tipoGerme === 'patogeno' ? 'opacity-50 border-t-slate-300' : 'border-t-rose-500'}`}>
                        <div className="flex justify-between items-center">
                          <label className={`text-xs font-black uppercase ${formManualIPCSC.tipoGerme === 'patogeno' ? 'text-slate-400' : 'text-rose-600'}`}>3. Sinais Sistêmicos (Janela de 7 Dias)</label>
                          {formManualIPCSC.tipoGerme === 'patogeno' && <span className="text-[10px] bg-slate-200 text-slate-500 px-2 py-0.5 rounded font-bold">Dispensado para Patógenos</span>}
                          {formManualIPCSC.tipoGerme === 'comensal' && <span className="text-[10px] bg-rose-100 text-rose-700 px-2 py-0.5 rounded font-bold">Obrigatório preencher ao menos 1</span>}
                        </div>
                        
                        <div className="flex flex-col gap-3">
                          <label className="flex items-center justify-between p-2 hover:bg-slate-50 rounded cursor-pointer border border-transparent hover:border-slate-200">
                            <div className="flex items-center gap-2"><input type="checkbox" checked={formManualIPCSC.sysFebre} onChange={e => setFormManualIPCSC({...formManualIPCSC, sysFebre: e.target.checked})} className="w-4 h-4 text-rose-600 rounded focus:ring-rose-500" /><span className="text-sm font-bold text-slate-700">Febre (&gt; 38ºC)</span></div>
                            {formManualIPCSC.sysFebre && <input type="date" value={formManualIPCSC.dataFebre} onChange={e => setFormManualIPCSC({...formManualIPCSC, dataFebre: e.target.value})} className="p-1 border rounded text-xs ml-2" />}
                          </label>
                          <label className="flex items-center justify-between p-2 hover:bg-slate-50 rounded cursor-pointer border border-transparent hover:border-slate-200">
                            <div className="flex items-center gap-2"><input type="checkbox" checked={formManualIPCSC.sysCalafrios} onChange={e => setFormManualIPCSC({...formManualIPCSC, sysCalafrios: e.target.checked})} className="w-4 h-4 text-rose-600 rounded focus:ring-rose-500" /><span className="text-sm font-bold text-slate-700">Calafrios</span></div>
                            {formManualIPCSC.sysCalafrios && <input type="date" value={formManualIPCSC.dataCalafrios} onChange={e => setFormManualIPCSC({...formManualIPCSC, dataCalafrios: e.target.value})} className="p-1 border rounded text-xs ml-2" />}
                          </label>
                          <label className="flex items-center justify-between p-2 hover:bg-slate-50 rounded cursor-pointer border border-transparent hover:border-slate-200">
                            <div className="flex items-center gap-2"><input type="checkbox" checked={formManualIPCSC.sysHipotensao} onChange={e => setFormManualIPCSC({...formManualIPCSC, sysHipotensao: e.target.checked})} className="w-4 h-4 text-rose-600 rounded focus:ring-rose-500" /><span className="text-sm font-bold text-slate-700">Hipotensão (PAS &lt; 90) ou Uso de DVA</span></div>
                            {formManualIPCSC.sysHipotensao && <input type="date" value={formManualIPCSC.dataHipotensao} onChange={e => setFormManualIPCSC({...formManualIPCSC, dataHipotensao: e.target.value})} className="p-1 border rounded text-xs ml-2" />}
                          </label>
                        </div>
                      </div>

                      {/* IPCS-C IMPORTADA */}
                      <div className="bg-amber-50 p-4 rounded-xl border border-amber-200 shadow-sm">
                        <label className="flex items-center gap-3 cursor-pointer">
                          <input 
                            type="checkbox" 
                            checked={formManualIPCSC.ehImportada || false}
                            onChange={(e) => setFormManualIPCSC({...formManualIPCSC, ehImportada: e.target.checked})}
                            className="w-5 h-5 text-amber-600 rounded focus:ring-amber-500"
                          />
                          <div>
                            <span className="text-sm font-bold text-amber-800">IPCS-C Importada de outra unidade</span>
                            <p className="text-[10px] text-amber-600">Caso registrado em outro serviço. Não entrará na taxa da sua UTI.</p>
                          </div>
                        </label>
                      </div>

                    </div>

                    <div className="bg-slate-100 border-t border-slate-200 p-5 flex justify-end gap-3 shrink-0">
                      <button
                        onClick={() => setIsModalManualIPCSLOpen(false)}
                        className="px-6 py-3 text-sm font-bold text-slate-600 bg-slate-200 hover:bg-slate-300 rounded-xl transition-colors"
                      >
                        Cancelar
                      </button>
                      <button
                        disabled={!camposObrigatoriosManual}
                        onClick={salvarIPCSLManual}
                        className="flex-1 py-3 bg-green-600 hover:bg-green-700 disabled:bg-slate-300 disabled:cursor-not-allowed text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"
                      >
                        Processar e Salvar IPCSL
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* GRÁFICO DE DENSIDADE DE INCIDÊNCIA IPCSL — ÚLTIMOS 12 MESES */}
              <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-200 mt-6">
                <h3 className="text-lg font-bold text-slate-800 mb-1 flex items-center gap-2">
                  <TrendingUp size={20} className="text-indigo-600" />
                  Densidade de Incidência de IPCSL — Últimos 12 Meses
                </h3>
                <p className="text-xs text-slate-500 mb-4">
                  Casos de IPCSL confirmados por 1.000 dias de cateter central
                </p>
                {historicoDensidadeIPCSC.length === 0 ? (
                  <div className="h-64 flex items-center justify-center text-slate-400 animate-pulse font-bold">
                    Carregando dados epidemiológicos...
                  </div>
                ) : (
                  <>
                    <ResponsiveContainer width="100%" height={280}>
                      <LineChart data={historicoDensidadeIPCSC} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis 
                          dataKey="mes" 
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          axisLine={{ stroke: '#cbd5e1' }}
                          tickLine={false}
                        />
                        <YAxis 
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          axisLine={false}
                          tickLine={false}
                          label={{ value: 'DI / 1000 dias-CVC', angle: -90, position: 'insideLeft', style: { fontSize: 10, fill: '#94a3b8' } }}
                        />
                        <Tooltip
                          contentStyle={{ 
                            backgroundColor: '#1e293b', 
                            border: 'none', 
                            borderRadius: '8px', 
                            fontSize: '12px',
                            color: '#fff'
                          }}
                          labelStyle={{ color: '#94a3b8', fontWeight: 'bold' }}
                          formatter={(value, name) => {
                            if (name === 'di') return [`${value} / 1000 dias-CVC`, 'Densidade'];
                            return [value, name];
                          }}
                          labelFormatter={(label) => {
                            const item = historicoDensidadeIPCSC.find(d => d.mes === label);
                            return item ? `${label} | ${item.casos} casos | ${item.diasCVC} dias-CVC` : label;
                          }}
                        />
                        <Line 
                          type="monotone" 
                          dataKey="di" 
                          stroke="#4f46e5" 
                          strokeWidth={3}
                          dot={{ fill: '#4f46e5', r: 4 }}
                          activeDot={{ r: 7, fill: '#6366f1', stroke: '#fff', strokeWidth: 2 }}
                          name="di"
                        />
                      </LineChart>
                    </ResponsiveContainer>

                    {/* RESUMO ESTATÍSTICO */}
                    <div className="flex justify-between items-center mt-4 pt-4 border-t border-slate-100 flex-wrap gap-3">
                      <div className="flex gap-6">
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-bold block">Média 12 meses</span>
                          <span className="text-lg font-black text-slate-700">
                            {(historicoDensidadeIPCSC.reduce((s, d) => s + d.di, 0) / historicoDensidadeIPCSC.length).toFixed(2)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-bold block">Pico</span>
                          <span className="text-lg font-black text-red-500">
                            {Math.max(...historicoDensidadeIPCSC.map(d => d.di)).toFixed(2)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-bold block">Mês atual</span>
                          <span className="text-lg font-black text-indigo-600">
                            {historicoDensidadeIPCSC[historicoDensidadeIPCSC.length - 1]?.di.toFixed(2) || '0.00'}
                          </span>
                        </div>
                      </div>
                      <span className="text-[10px] text-slate-400 italic">DI = (Casos Confirmados ÷ Dias de CVC) × 1000</span>
                    </div>
                  </>
                )}
              </div>

            </div>
          )}

          {/* ========================================= */}
          {/* ABA ITU-AC */}
          {/* ========================================= */}
          {abaIrasAtiva === 'itu' && (
            <div className="w-full animate-fadeIn space-y-6">
              
              {/* CABEÇALHO ITU-AC */}
              <div className="bg-gradient-to-r from-sky-800 to-sky-900 rounded-xl p-6 text-white shadow-lg flex flex-col md:flex-row md:items-center md:justify-between gap-4">
                <div>
                  <h3 className="text-xl font-black flex items-center gap-2">
                    <Bug size={24} className="text-sky-400" />
                    Central de Vigilância: ITU-AC
                  </h3>
                  <p className="text-sky-200 text-sm mt-1 max-w-xl">
                    Rastreio baseado na Urocultura Positiva (D0). Cruza UFC &ge; 10⁵ (Máx 2 espécies), 
                    sinais sistêmicos (Janela 7D) e uso de Sonda Vesical de Demora (&gt; 2 dias).
                  </p>
                </div>
                
                <div className="flex flex-wrap items-center gap-3">
                  <div className="flex items-center gap-2 bg-sky-700/50 p-2 rounded-lg border border-sky-600">
                    <span className="text-xs font-bold text-sky-200">Mês de Análise:</span>
                    <input 
                      type="month" 
                      value={mesFiltroIrasCompartilhado || ''} 
                      onChange={(e) => {
                        setMesFiltroIrasCompartilhado(e.target.value);
                        setTimeout(() => carregarAuditoriasITU(), 50);
                      }} 
                      className="p-1.5 text-xs text-sky-900 rounded font-bold outline-none bg-white cursor-pointer" 
                    />
                  </div>

                  <div className="flex gap-2">
                    <button 
                      onClick={async () => {
                        if (!db) return alert("Banco não conectado.");
                        try {
                          console.log("🕵️ INICIANDO VARREDURA AMPLA DE ITU-AC...");
                          const snapshot = await getDocs(collection(db, "leitos_uti"));
                          const pacientesAtivos = [];
                          snapshot.forEach(doc => { if (doc.data().nome) pacientesAtivos.push({ id: doc.id, leito: doc.id.replace('bed_',''), ...doc.data() }); });

                          let novosCasos = 0;

                          for (const p of pacientesAtivos) {
                            if (!p.culturas || !p.culturas.lista) continue;
                            
                            const uroculturasPositivas = p.culturas.lista.filter(c => (c.tipo?.toLowerCase().includes('urocultura') || c.tipo?.toLowerCase().includes('urina')) && c.status === 'Positivo');
                            
                            for (const uro of uroculturasPositivas) {
                              if (!uro.dataColeta) continue;

                              let dColetaStr = uro.dataColeta.includes('/') ? uro.dataColeta.split('/').reverse().join('-') : uro.dataColeta;
                              const dataColetaObj = new Date(`${dColetaStr}T12:00:00`);
                              const mesCorrenteUro = dColetaStr.slice(0,7);
                              
                              const ufc = Number(uro.contagemUFC) || 0;
                              const qtdEsp = Number(uro.qtdEspecies) || 1;
                              // Critério ANVISA — mesma regra do lançamento manual
                              if (ufc > 0 && ufc < 100000) continue;
                              if (qtdEsp > 2) continue;

                              // --- CRIAÇÃO DA JANELA DE 7 DIAS (D-3 a D+3) ---
                              const datasJanela = [];
                              for (let i = -3; i <= 3; i++) {
                                const d = new Date(dataColetaObj.getTime() + i * 86400000);
                                datasJanela.push(d.toISOString().split('T')[0]);
                              }

                              // --- 1. TRAVA: VERIFICAÇÃO DE SVD (Obrigatório) ---
                              let associadoSVD = false;
                              let infoSVD = "SVD não registrada ou sem data de inserção clara.";
                              let diffSvdColeta = 0;

                              if (p.enfermagem?.svdData) {
                                let dSvdStr = p.enfermagem.svdData.includes('/') ? p.enfermagem.svdData.split('/').reverse().join('-') : p.enfermagem.svdData;
                                const dataSvdObj = new Date(`${dSvdStr}T12:00:00`);
                                diffSvdColeta = Math.floor((dataColetaObj - dataSvdObj) / (1000 * 60 * 60 * 24));
                                
                                associadoSVD = diffSvdColeta >= 2;

                                if (associadoSVD && p.enfermagem.svdRetiradaData) {
                                  let dSvdRetStr = p.enfermagem.svdRetiradaData.includes('/') ? p.enfermagem.svdRetiradaData.split('/').reverse().join('-') : p.enfermagem.svdRetiradaData;
                                  const diffRetColeta = Math.floor((dataColetaObj - new Date(`${dSvdRetStr}T12:00:00`)) / (1000 * 60 * 60 * 24));
                                  if (diffRetColeta > 1) associadoSVD = false;
                                }
                                infoSVD = `SVD inserida em ${dSvdStr.split('-').reverse().join('/')} (D${diffSvdColeta >= 0 ? diffSvdColeta + 1 : '?' } no dia da coleta)`;
                              }

                              if (!associadoSVD) continue; 

                              // --- 2. EXTRAÇÃO DE FEBRE (TRAVADA NA JANELA DE 7 DIAS) ---
                              let evidenciasSistemicas = [];
                              
                              const varrerFebreBH = (blocoBh) => {
                                if (!blocoBh || !blocoBh.date || !blocoBh.vitals) return;
                                const dataRefUS = blocoBh.date;
                                
                                // A MÁGICA ACONTECE AQUI: Só lê a febre se o dia estiver na janela de infecção!
                                if (datasJanela.includes(dataRefUS)) {
                                  const dataRefBR = dataRefUS.split('-').reverse().join('/');
                                  Object.keys(blocoBh.vitals).forEach(hora => {
                                    const tempValue = blocoBh.vitals[hora]["Temp (ºC)"];
                                    if (tempValue) {
                                      const tempNum = Number(String(tempValue).replace(',', '.'));
                                      if (tempNum >= 38.0) {
                                        const msgFebre = `Febre (${tempNum} ºC) registrada em ${dataRefBR} às ${hora}`;
                                        if (!evidenciasSistemicas.includes(msgFebre)) evidenciasSistemicas.push(msgFebre);
                                      }
                                    }
                                  });
                                }
                              };

                              if (p.bh) varrerFebreBH(p.bh);
                              if (p.historico_bh && Array.isArray(p.historico_bh)) p.historico_bh.forEach(varrerFebreBH);

                              // --- 3. CRIAÇÃO DO CASO SUSPEITO ---
                              const idAuditoria = `${p.cpf || p.id}_itu_${uro.id || dColetaStr}`;
                              const docRef = doc(db, "auditorias_itu", idAuditoria);
                              const audSnap = await getDoc(docRef);
                              
                              if (!audSnap.exists()) {
                                await setDoc(docRef, {
                                  id: idAuditoria, pacienteId: p.id, nome: p.nome, leito: p.leito, mesReferencia: mesCorrenteUro,
                                  dataSuspeita: dColetaStr, dataEventoDOE: dColetaStr, status: "Suspeito",
                                  evidencias: {
                                    microbiologia: `Coleta em: ${dColetaStr.split('-').reverse().join('/')} | ${uro.germe} (UFC: ${ufc || 'Não inf'} | Espécies: ${qtdEsp})`,
                                    sistemicos: evidenciasSistemicas.length > 0 ? evidenciasSistemicas : ["Nenhuma febre >38ºC detectada na janela de 7 dias"],
                                    dispositivo: infoSVD,
                                    justificativa: "Cruzamento automatizado: Urocultura POSITIVA associada a tempo de SVD compatível com ITU-AC."
                                  },
                                  timestampCriacao: new Date().toISOString()
                                });
                                novosCasos++;
                              }
                            }
                          }
                          if (novosCasos > 0) alert(`🚨 ${novosCasos} novos casos suspeitos de ITU-AC capturados!`);
                          else alert("Nenhuma nova suspeita que cumpra os critérios de SVD foi encontrada.");
                          carregarAuditoriasITU();
                        } catch (err) { alert("Falha na varredura."); console.error(err); }
                      }}
                      className="bg-sky-600 hover:bg-sky-500 px-4 py-2 rounded-lg text-sm font-bold shadow transition-all flex items-center gap-2"
                    >
                      <Search size={16} /> Forçar Varredura
                    </button>
                  </div>
                </div>
              </div>

              {/* NAVEGAÇÃO INTERNA ITU-AC + BOTÃO MANUAL */}
              <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center border-b border-slate-200 pb-2 gap-4">
                <div className="flex gap-2">
                  {[
                    { id: 'Suspeito', label: 'Alerta de Suspeita', color: 'bg-amber-100 text-amber-700' },
                    { id: 'Confirmado', label: 'ITU-AC Confirmada', color: 'bg-red-100 text-red-700' },
                    { id: 'Descartado', label: 'Descartados', color: 'bg-emerald-100 text-emerald-700' }
                  ].map(tab => {
                    const count = auditoriasITU.filter(a => a.status === tab.id && a.mesReferencia === mesFiltroIrasCompartilhado).length;
                    return (
                      <button
                        key={tab.id}
                        onClick={() => setFiltroStatusITU(tab.id)}
                        className={`px-4 py-2 rounded-t-lg font-bold text-sm transition-colors flex items-center gap-2 ${filtroStatusITU === tab.id ? 'bg-white border-t-2 border-l border-r border-slate-200 text-slate-800 shadow-[0_-4px_6px_-1px_rgba(0,0,0,0.05)] relative translate-y-[1px]' : 'bg-slate-50 text-slate-500 hover:bg-slate-100 border-b border-transparent'}`}
                      >
                        {tab.label}
                        <span className={`text-[10px] px-1.5 py-0.5 rounded-full ${tab.color}`}>{count}</span>
                      </button>
                    );
                  })}
                </div>

                {/* BOTÃO DE LANÇAMENTO MANUAL ITU-AC */}
                <button 
                  onClick={() => setIsModalManualITUOpen(true)}
                  className="bg-white border-2 border-sky-500 text-sky-600 hover:bg-sky-50 px-4 py-2 rounded-lg text-sm font-bold shadow-sm transition-all flex items-center gap-2"
                >
                  <PlusCircle size={16} /> Lançar ITU Manual
                </button>
              </div>

              {/* LISTA DE CASOS ITU-AC */}
              <div className="grid md:grid-cols-3 gap-4 bg-slate-50/50 p-4 rounded-b-xl border border-t-0 border-slate-200 min-h-[300px]">
                {auditoriasITU.filter(a => a.status === filtroStatusITU && a.mesReferencia === mesFiltroIrasCompartilhado).length === 0 ? (
                  <div className="col-span-3 flex flex-col items-center justify-center text-slate-400 py-10">
                    <CheckCircle size={48} className="text-slate-300 mb-3 opacity-50"/>
                    <p className="font-bold">Nenhum caso {filtroStatusITU.toLowerCase()} neste mês.</p>
                  </div>
                ) : (
                  auditoriasITU.filter(a => a.status === filtroStatusITU && a.mesReferencia === mesFiltroIrasCompartilhado).map((caso) => (
                    <div key={caso.firebaseId} className={`bg-white border-2 rounded-xl p-4 shadow-sm relative overflow-hidden transition-all hover:shadow-md ${filtroStatusITU === 'Suspeito' ? 'border-amber-200' : filtroStatusITU === 'Confirmado' ? 'border-red-200' : 'border-emerald-200'}`}>
                      <div className={`absolute top-0 left-0 w-2 h-full ${filtroStatusITU === 'Suspeito' ? 'bg-amber-500' : filtroStatusITU === 'Confirmado' ? 'bg-red-500' : 'bg-emerald-500'}`}></div>
                      <div className="pl-3 flex flex-col h-full">
                        <div className="flex justify-between items-start mb-2">
                          <span className="text-[10px] font-black text-sky-500 uppercase">Coleta: {caso.dataSuspeita?.split('-').reverse().join('/')}</span>
                          <span className="text-xs font-bold text-slate-800">Leito {caso.leito}</span>
                        </div>
                        <h4 className="font-bold text-slate-800 text-sm truncate uppercase">{caso.nome}</h4>
                        <p className="text-[10px] text-slate-500 mt-2 mb-4 italic line-clamp-2">{caso.evidencias?.microbiologia}</p>
                        
                        <div className="mt-auto pt-4 border-t border-slate-50">
                          <button 
                            onClick={() => setModalAuditoriaITU(caso)}
                            className={`w-full text-white text-xs font-bold py-2 rounded transition-colors flex items-center justify-center gap-2 ${filtroStatusITU === 'Suspeito' ? 'bg-sky-800 hover:bg-sky-700' : 'bg-slate-200 text-slate-600 hover:bg-slate-300'}`}
                          >
                            <Search size={14} /> {filtroStatusITU === 'Suspeito' ? 'Auditar Caso' : 'Ver Detalhes'}
                          </button>
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>

              {/* MODAL DE AUDITORIA ITU-AC */}
              {modalAuditoriaITU && (
                <div className="fixed inset-0 bg-slate-900/60 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
                  <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden animate-slideUp">
                    <div className={`p-4 text-white flex justify-between items-center ${modalAuditoriaITU.status === 'Suspeito' ? 'bg-sky-800' : modalAuditoriaITU.status === 'Confirmado' ? 'bg-red-700' : 'bg-emerald-700'}`}>
                      <h2 className="font-black flex items-center gap-2">
                        <Bug size={20} className="opacity-80" />
                        Auditoria do Trato Urinário - Leito {modalAuditoriaITU.leito}
                      </h2>
                      <button onClick={() => setModalAuditoriaITU(null)} className="text-white/70 hover:text-white transition-colors"><X size={24} /></button>
                    </div>

                    <div className="p-6">
                      <div className="flex justify-between items-start mb-6">
                        <div>
                          <h3 className="font-black text-xl text-slate-800 uppercase">{modalAuditoriaITU.nome}</h3>
                          <span className="text-xs text-slate-500 font-bold">Data da Coleta (D.O.E): {modalAuditoriaITU.dataSuspeita?.split('-').reverse().join('/')}</span>
                        </div>
                        <span className={`px-3 py-1 rounded-full text-xs font-black uppercase ${modalAuditoriaITU.status === 'Suspeito' ? 'bg-amber-100 text-amber-700' : modalAuditoriaITU.status === 'Confirmado' ? 'bg-red-100 text-red-700' : 'bg-emerald-100 text-emerald-700'}`}>
                          {modalAuditoriaITU.status}
                        </span>
                      </div>
                      
                      <div className="space-y-4">
                        <div className="p-3 bg-sky-50 border border-sky-200 rounded-lg">
                          <h4 className="text-xs font-black text-sky-800 uppercase mb-2">Microbiologia (Urocultura)</h4>
                          <p className="text-sm text-sky-900 font-bold">✓ {modalAuditoriaITU.evidencias?.microbiologia}</p>
                        </div>

                        <div className="grid md:grid-cols-2 gap-4">
                          <div className="p-3 bg-rose-50 border border-rose-100 rounded-lg">
                            <h4 className="text-xs font-black text-rose-800 uppercase mb-2 flex items-center gap-1"><Activity size={12}/> Sinais Clínicos (Janela 7D)</h4>
                            <ul className="text-xs text-rose-900 font-medium space-y-1 list-disc pl-4">
                              {modalAuditoriaITU.evidencias?.sistemicos.map((e, i) => <li key={i}>{e}</li>)}
                            </ul>
                          </div>

                          <div className="p-3 bg-indigo-50 border border-indigo-100 rounded-lg">
                            <h4 className="text-xs font-black text-indigo-800 uppercase mb-2 flex items-center gap-1"><Bug size={12}/> Associação ao Dispositivo</h4>
                            <p className="text-xs text-indigo-900 font-medium">{modalAuditoriaITU.evidencias?.dispositivo}</p>
                          </div>
                        </div>
                      </div>

                      {/* CLASSIFICAÇÃO DA CULTURA (ANVISA) — decisão acontece aqui */}
                      <div className="mt-6 bg-purple-50 border border-purple-200 p-3 rounded-lg shadow-sm">
                        <label className="text-xs font-black text-purple-800 uppercase flex items-center gap-1 mb-2">
                          <Microscope size={14} /> Classificação da Cultura (ANVISA)
                        </label>
                        {(() => {
                          const cult = localizarCulturaDoCaso(modalAuditoriaITU);
                          if (!cult) {
                            return (
                              <p className="text-[11px] text-slate-400 italic">
                                Nenhuma cultura positiva localizada para este caso. Caso clínico sem confirmação microbiológica.
                              </p>
                            );
                          }
                          return (
                            <>
                              <p className="text-[11px] text-purple-900 font-bold mb-2">
                                {cult.tipo || "Cultura"} · {cult.germe || "sem germe"} · coleta {fmtDataBR(cult.dataColeta)}
                              </p>
                              <select
                                value={cult.irasAssociada || ""}
                                onChange={(e) => salvarClassificacaoCultura(modalAuditoriaITU, e.target.value)}
                                className={`w-full p-2.5 border-2 rounded-xl text-sm font-bold outline-none focus:ring-2 focus:ring-purple-200 transition-all cursor-pointer ${
                                  cult.irasAssociada ? "border-purple-400 bg-white text-purple-800" : "border-amber-300 bg-amber-50 text-amber-700"
                                }`}
                              >
                                <option value="">Não classificado</option>
                                <option value="Colonizacao">Apenas Colonização</option>
                                <option value="PAV">PAV (Pneumonia)</option>
                                <option value="IPCS-C">IPCS-C (Corrente Sanguínea)</option>
                                <option value="ITU-AC">ITU-AC (Trato Urinário)</option>
                                <option value="Outra">Outra</option>
                              </select>
                            </>
                          );
                        })()}
                      </div>

                      {/* NOVO CAMPO DE ANOTAÇÕES DA CCIH (ITU-AC) */}
                      <div className="mt-6 bg-slate-50 border border-slate-200 p-3 rounded-lg shadow-sm">
                        <label className="text-xs font-black text-slate-500 uppercase flex items-center gap-1 mb-2">
                          <Edit3 size={14} /> Parecer / Justificativa da CCIH:
                        </label>
                        <textarea
                          className="w-full p-2.5 border border-slate-300 rounded-lg text-sm text-slate-700 outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-100 bg-white transition-all resize-none"
                          rows="3"
                          placeholder="Ex: Confirmo infecção por presença de febre associada. / Descarto pois paciente está assintomático (apenas colonização)..."
                          defaultValue={modalAuditoriaITU.notaCCIH || ""}
                          onBlur={(e) => salvarNotaCCIH(modalAuditoriaITU.firebaseId, e.target.value)}
                        ></textarea>
                        <p className="text-[10px] text-slate-400 mt-1 italic text-right">* A nota é salva automaticamente ao sair do campo.</p>
                      </div>

                      {modalAuditoriaITU.status === 'Suspeito' && (
                        <div className="mt-6 flex flex-col gap-3 pt-4 border-t border-slate-100">
                          <div className="flex gap-4">
                            <button 
                              onClick={() => {
                                atualizarStatusITU(modalAuditoriaITU.firebaseId, 'Confirmado');
                                setModalAuditoriaITU(null);
                              }} 
                              className="flex-1 bg-red-600 hover:bg-red-700 text-white font-bold py-3 rounded-xl transition-colors flex items-center justify-center gap-2 shadow-sm"
                            >
                              <CheckCircle size={18} /> Confirmar ITU-AC
                            </button>
                            <button 
                              onClick={() => {
                                atualizarStatusITU(modalAuditoriaITU.firebaseId, 'Descartado');
                                setModalAuditoriaITU(null);
                              }} 
                              className="flex-1 bg-slate-100 hover:bg-slate-200 text-slate-600 font-bold py-3 rounded-xl transition-colors shadow-sm"
                            >
                              Descartar Suspeita
                            </button>
                          </div>
                          <button 
                            onClick={() => {
                              atualizarStatusITU(modalAuditoriaITU.firebaseId, 'Importada');
                              setModalAuditoriaITU(null);
                            }} 
                            className="w-full bg-amber-600 hover:bg-amber-700 text-white font-bold py-3 rounded-xl transition-colors flex items-center justify-center gap-2 shadow-sm"
                          >
                            <ShieldAlert size={18} /> Registrar como Importada (não contabiliza na UTI)
                          </button>
                        </div>
                      )}
                      {modalAuditoriaITU.status !== 'Suspeito' && (
                        <div className="mt-6 text-center">
                          <button 
                            onClick={() => {
                              atualizarStatusITU(modalAuditoriaITU.firebaseId, 'Suspeito');
                              setModalAuditoriaITU(null);
                            }}
                            className="text-xs font-bold text-slate-400 hover:text-slate-600 underline transition-colors"
                          >
                            Desfazer auditoria e retornar para Suspeitos
                          </button>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}

              {/* MODAL GIGANTE DE INSERÇÃO MANUAL DE ITU-AC */}
              {isModalManualITUOpen && (
                <div className="fixed inset-0 bg-slate-900/80 backdrop-blur-sm z-[9999] flex items-center justify-center p-4">
                  <div className="bg-white w-full max-w-4xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[95vh] animate-slideUp">
                    
                    <div className="bg-sky-600 p-5 flex justify-between items-center text-white shrink-0">
                      <div>
                        <h2 className="font-black text-xl flex items-center gap-2"><PlusCircle size={24} /> Lançamento Manual de ITU-AC</h2>
                        <p className="text-sky-100 text-xs mt-1">Insira os dados da Urocultura. O sistema exige a presença de SVD (&gt;2 dias) e Sinais Sistêmicos.</p>
                      </div>
                      <button onClick={() => setIsModalManualITUOpen(false)} className="text-sky-200 hover:text-white"><X size={28} /></button>
                    </div>

                    <div className="p-6 overflow-y-auto flex-1 bg-slate-50 space-y-6">
                      
                      {/* PACIENTE */}
                      <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm">
                        <label className="block text-xs font-black text-slate-500 uppercase mb-2">1. Selecione o Paciente</label>
                        <select 
                          className="w-full p-3 bg-slate-50 border border-slate-200 rounded-lg outline-none font-bold text-slate-700 uppercase"
                          value={formManualITU.pacienteId}
                          onChange={(e) => {
                            const p = leitosConfig.find(l => l.id === e.target.value);
                            if (p) {
                              const leitoCorreto = p.leito || p.id.replace('bed_', '');
                              setFormManualITU({...formManualITU, pacienteId: p.id, nome: p.nome, leito: leitoCorreto});
                            }
                          }}
                        >
                          <option value="">-- Selecione o Paciente Internado --</option>
                          {leitosConfig.filter(l => l.nome).map(l => {
                            const leitoCorreto = l.leito || l.id.replace('bed_', '');
                            return (
                              <option key={l.id} value={l.id}>{l.nome} (LEITO {leitoCorreto})</option>
                            );
                          })}
                        </select>
                      </div>

                      {/* DADOS MICROBIOLÓGICOS */}
                      <div className="bg-white p-4 rounded-xl border-l-4 border-l-sky-500 border-y border-r border-slate-200 shadow-sm space-y-4">
                        <h3 className="text-xs font-black text-sky-600 uppercase">2. Dados Microbiológicos (Urocultura)</h3>
                        
                        <div className="grid md:grid-cols-3 gap-4">
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Microrganismo Isolado</label>
                            <input type="text" placeholder="Ex: E. coli" value={formManualITU.germe} onChange={e => setFormManualITU({...formManualITU, germe: e.target.value})} className="w-full p-2 border border-slate-200 rounded text-sm outline-none focus:border-sky-500 font-bold" />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Contagem (UFC/mL)</label>
                            <input type="number" placeholder="Ex: 100000" value={formManualITU.ufc} onChange={e => setFormManualITU({...formManualITU, ufc: e.target.value})} className="w-full p-2 border border-slate-200 rounded text-sm outline-none focus:border-sky-500 font-bold text-slate-700" />
                          </div>
                          <div>
                            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Nº de Espécies</label>
                            <select value={formManualITU.qtdEspecies} onChange={e => setFormManualITU({...formManualITU, qtdEspecies: Number(e.target.value)})} className="w-full p-2 border border-slate-200 rounded text-sm outline-none focus:border-sky-500 font-bold text-slate-700">
                              <option value={1}>1 espécie isolada</option>
                              <option value={2}>2 espécies isoladas</option>
                              <option value={3}>3 ou mais (Flora Mista)</option>
                            </select>
                          </div>
                        </div>

                        <div>
                          <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Data da Coleta (D.O.E)</label>
                          <input type="date" value={formManualITU.dataColeta} onChange={e => setFormManualITU({...formManualITU, dataColeta: e.target.value})} className="w-full md:w-1/3 p-2 border border-slate-200 rounded text-sm outline-none focus:border-sky-500 font-bold text-slate-700" />
                        </div>
                      </div>

                      {/* SINAIS SISTÊMICOS */}
                      <div className="bg-white p-4 rounded-xl border-t-4 border-t-rose-500 border-x border-b border-slate-200 shadow-sm space-y-4">
                        <div className="flex justify-between items-center">
                          <label className="text-xs font-black uppercase text-rose-600">3. Sinais Clínicos (Janela de 7 Dias)</label>
                          <span className="text-[10px] bg-rose-100 text-rose-700 px-2 py-0.5 rounded font-bold">Obrigatório preencher ao menos 1</span>
                        </div>
                        
                        <div className="flex flex-col gap-3">
                          <label className="flex items-center justify-between p-2 hover:bg-slate-50 rounded cursor-pointer border border-transparent hover:border-slate-200 transition-colors">
                            <div className="flex items-center gap-2">
                              <input type="checkbox" checked={formManualITU.sysFebre} onChange={e => setFormManualITU({...formManualITU, sysFebre: e.target.checked})} className="w-4 h-4 text-rose-600 rounded focus:ring-rose-500" />
                              <span className="text-sm font-bold text-slate-700">Febre (&gt; 38ºC) ou Calafrios</span>
                            </div>
                            {formManualITU.sysFebre && <input type="date" value={formManualITU.dataFebre} onChange={e => setFormManualITU({...formManualITU, dataFebre: e.target.value})} className="p-1 border border-slate-300 rounded text-xs ml-2 outline-none" />}
                          </label>

                          <label className="flex items-center justify-between p-2 hover:bg-slate-50 rounded cursor-pointer border border-transparent hover:border-slate-200 transition-colors">
                            <div className="flex items-center gap-2">
                              <input type="checkbox" checked={formManualITU.sysDisuria} onChange={e => setFormManualITU({...formManualITU, sysDisuria: e.target.checked})} className="w-4 h-4 text-rose-600 rounded focus:ring-rose-500" />
                              <span className="text-sm font-bold text-slate-700">Disúria ou Urgência Miccional</span>
                            </div>
                            {formManualITU.sysDisuria && <input type="date" value={formManualITU.dataDisuria} onChange={e => setFormManualITU({...formManualITU, dataDisuria: e.target.value})} className="p-1 border border-slate-300 rounded text-xs ml-2 outline-none" />}
                          </label>

                          <label className="flex items-center justify-between p-2 hover:bg-slate-50 rounded cursor-pointer border border-transparent hover:border-slate-200 transition-colors">
                            <div className="flex items-center gap-2">
                              <input type="checkbox" checked={formManualITU.sysDorSupra} onChange={e => setFormManualITU({...formManualITU, sysDorSupra: e.target.checked})} className="w-4 h-4 text-rose-600 rounded focus:ring-rose-500" />
                              <span className="text-sm font-bold text-slate-700">Dor Suprapúbica</span>
                            </div>
                            {formManualITU.sysDorSupra && <input type="date" value={formManualITU.dataDorSupra} onChange={e => setFormManualITU({...formManualITU, dataDorSupra: e.target.value})} className="p-1 border border-slate-300 rounded text-xs ml-2 outline-none" />}
                          </label>

                          <label className="flex items-center justify-between p-2 hover:bg-slate-50 rounded cursor-pointer border border-transparent hover:border-slate-200 transition-colors">
                            <div className="flex items-center gap-2">
                              <input type="checkbox" checked={formManualITU.sysGiordano} onChange={e => setFormManualITU({...formManualITU, sysGiordano: e.target.checked})} className="w-4 h-4 text-rose-600 rounded focus:ring-rose-500" />
                              <span className="text-sm font-bold text-slate-700">Sinal de Giordano Positivo (Dor lombar)</span>
                            </div>
                            {formManualITU.sysGiordano && <input type="date" value={formManualITU.dataGiordano} onChange={e => setFormManualITU({...formManualITU, dataGiordano: e.target.value})} className="p-1 border border-slate-300 rounded text-xs ml-2 outline-none" />}
                          </label>
                        </div>
                        <p className="text-[10px] text-slate-400 italic">* Para pacientes sedados ou intubados na UTI, a avaliação da dor costuma ser limitada, tornando a Febre o gatilho principal.</p>
                      </div>

                      {/* ITU-AC IMPORTADA */}
                      <div className="bg-amber-50 p-4 rounded-xl border border-amber-200 shadow-sm">
                        <label className="flex items-center gap-3 cursor-pointer">
                          <input 
                            type="checkbox" 
                            checked={formManualITU.ehImportada || false}
                            onChange={(e) => setFormManualITU({...formManualITU, ehImportada: e.target.checked})}
                            className="w-5 h-5 text-amber-600 rounded focus:ring-amber-500"
                          />
                          <div>
                            <span className="text-sm font-bold text-amber-800">ITU-AC Importada de outra unidade</span>
                            <p className="text-[10px] text-amber-600">Caso registrado em outro serviço. Não entrará na taxa da sua UTI.</p>
                          </div>
                        </label>
                      </div>                      

                    </div>

                    <div className="bg-slate-100 border-t border-slate-200 p-5 flex justify-end gap-3 shrink-0">
                      <button onClick={() => setIsModalManualITUOpen(false)} className="px-6 py-3 text-sm font-bold text-slate-500 hover:text-slate-700 transition-colors">Cancelar</button>
                      <button onClick={salvarITUManual} className="px-8 py-3 bg-sky-600 hover:bg-sky-700 text-white text-sm font-bold rounded-xl shadow-md transition-colors flex items-center gap-2">
                        <CheckCircle size={18} /> Processar e Salvar ITU-AC
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* GRÁFICO DE DENSIDADE DE INCIDÊNCIA ITU-AC — ÚLTIMOS 12 MESES */}
              <div className="bg-white rounded-xl p-6 shadow-sm border border-slate-200 mt-6">
                <h3 className="text-lg font-bold text-slate-800 mb-1 flex items-center gap-2">
                  <TrendingUp size={20} className="text-violet-600" />
                  Densidade de Incidência de ITU-AC — Últimos 12 Meses
                </h3>
                <p className="text-xs text-slate-500 mb-4">
                  Casos de ITU-AC confirmados por 1.000 dias de sonda vesical de demora
                </p>
                {historicoDensidadeITU.length === 0 ? (
                  <div className="h-64 flex items-center justify-center text-slate-400 animate-pulse font-bold">
                    Carregando dados epidemiológicos...
                  </div>
                ) : (
                  <>
                    <ResponsiveContainer width="100%" height={280}>
                      <LineChart data={historicoDensidadeITU} margin={{ top: 10, right: 20, left: 0, bottom: 5 }}>
                        <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" vertical={false} />
                        <XAxis 
                          dataKey="mes" 
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          axisLine={{ stroke: '#cbd5e1' }}
                          tickLine={false}
                        />
                        <YAxis 
                          tick={{ fontSize: 11, fill: '#64748b' }}
                          axisLine={false}
                          tickLine={false}
                          label={{ value: 'DI / 1000 dias-SVD', angle: -90, position: 'insideLeft', style: { fontSize: 10, fill: '#94a3b8' } }}
                        />
                        <Tooltip
                          contentStyle={{ 
                            backgroundColor: '#1e293b', 
                            border: 'none', 
                            borderRadius: '8px', 
                            fontSize: '12px',
                            color: '#fff'
                          }}
                          labelStyle={{ color: '#94a3b8', fontWeight: 'bold' }}
                          formatter={(value, name) => {
                            if (name === 'di') return [`${value} / 1000 dias-SVD`, 'Densidade'];
                            return [value, name];
                          }}
                          labelFormatter={(label) => {
                            const item = historicoDensidadeITU.find(d => d.mes === label);
                            return item ? `${label} | ${item.casos} casos | ${item.diasSVD} dias-SVD` : label;
                          }}
                        />
                        <Line 
                          type="monotone" 
                          dataKey="di" 
                          stroke="#7c3aed" 
                          strokeWidth={3}
                          dot={{ fill: '#7c3aed', r: 4 }}
                          activeDot={{ r: 7, fill: '#8b5cf6', stroke: '#fff', strokeWidth: 2 }}
                          name="di"
                        />
                      </LineChart>
                    </ResponsiveContainer>

                    {/* RESUMO ESTATÍSTICO */}
                    <div className="flex justify-between items-center mt-4 pt-4 border-t border-slate-100 flex-wrap gap-3">
                      <div className="flex gap-6">
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-bold block">Média 12 meses</span>
                          <span className="text-lg font-black text-slate-700">
                            {(historicoDensidadeITU.reduce((s, d) => s + d.di, 0) / historicoDensidadeITU.length).toFixed(2)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-bold block">Pico</span>
                          <span className="text-lg font-black text-red-500">
                            {Math.max(...historicoDensidadeITU.map(d => d.di)).toFixed(2)}
                          </span>
                        </div>
                        <div>
                          <span className="text-[10px] text-slate-400 uppercase font-bold block">Mês atual</span>
                          <span className="text-lg font-black text-violet-600">
                            {historicoDensidadeITU[historicoDensidadeITU.length - 1]?.di.toFixed(2) || '0.00'}
                          </span>
                        </div>
                      </div>
                      <span className="text-[10px] text-slate-400 italic">DI = (Casos Confirmados ÷ Dias de SVD) × 1000</span>
                    </div>
                  </>
                )}
              </div>

            </div>
          )}

        </div>
      </div>
    );
  };

    // ==========================================
    // CÁLCULOS DA ABA CHECKLIST CVC
    // ==========================================
    const calcularMetricasCVC = (mesReferencia) => {
      // Junta pacientes ativos + histórico
      const todosPacientes = [...leitosConfig, ...listaHistorico];
      let totalChecklists = 0;
      let total100Porcento = 0;

      todosPacientes.forEach(pac => {
        const historico = pac.enfermagem?.historicoCVC || 
                          pac.backupProntuario?.enfermagem?.historicoCVC || [];
        historico.forEach(registro => {
          if (registro.data && registro.data.startsWith(mesReferencia)) {
            totalChecklists++;
            if (registro.barreiras?.todasCumpridas) {
              total100Porcento++;
            }
          }
        });
      });

      return { totalChecklists, total100Porcento };
    };

    const metricasCVC = calcularMetricasCVC(mesFiltroCVC);

    // Acessos efetivos = manual se o usuário preencheu; senão usa o total de checklists
    const acessosEfetivos = acessosMesCVC !== null && acessosMesCVC !== undefined
      ? acessosMesCVC
      : (metricasCVC?.totalChecklists ?? 0);

    // Resumo do checklist para o RelatorioANVISA (seção 3.2)
    const checklistResumo = {
      adesao: acessosEfetivos > 0 ? Math.round(((metricasCVC?.totalChecklists ?? 0) / acessosEfetivos) * 100) : 0,
      conformidade: (metricasCVC?.totalChecklists ?? 0) > 0
        ? Math.round(((metricasCVC?.total100Porcento ?? 0) / (metricasCVC?.totalChecklists ?? 1)) * 100)
        : 0,
      totalChecklists: metricasCVC?.totalChecklists ?? 0,
      acessosMes: acessosEfetivos
    };
      
  // ==========================================
  // VISÃO DA GESTÃO DE RISCO E QUALIDADE (NSP)
  // ==========================================
  const renderGestaoRisco = () => {
    // 1. CÁLCULOS QUE ALIMENTAM OS GRÁFICOS (Trazidos da Tela 1)
    
    // Calcula a epidemiologia real (dadosCategorias)
    const ocorrenciasPorTipo = listaEventos.reduce((acc, evento) => {
      let nomeCategoria = evento.tipoEvento || evento.tipo;
      if (!nomeCategoria) {
        if (evento.origem === 'incidencia' || evento.lesao) {
          nomeCategoria = "LPP (Adquirida na UTI)";
        } else {
          nomeCategoria = "Registro Incompleto"; 
        }
      }
      acc[nomeCategoria] = (acc[nomeCategoria] || 0) + 1;
      return acc;
    }, {});
    
    const dadosCategorias = Object.keys(ocorrenciasPorTipo).map(tipo => ({
      categoria: tipo,
      ocorrencias: ocorrenciasPorTipo[tipo]
    })).sort((a, b) => b.ocorrencias - a.ocorrencias);

    // Calcula a linha do tempo (dataTimeline)
    const eventosPorDia = listaEventos.reduce((acc, evento) => {
      if (evento.dataHoraOcorrencia) {
        const data = new Date(evento.dataHoraOcorrencia);
        const chave = data.toISOString().slice(0, 10); // "2026-06-15" ← ordenável
        if (!acc[chave]) {
          acc[chave] = { data, contagem: 0 };
        }
        acc[chave].contagem++;
      }
      return acc;
    }, {});

    const dataTimeline = Object.keys(eventosPorDia)
      .sort() // ISO string "2026-06-15" ordena cronologicamente
      .map(chave => ({
        dia: eventosPorDia[chave].data.toLocaleDateString('pt-BR', { day: '2-digit', month: 'short' }),
        eventos: eventosPorDia[chave].contagem
      }));

  const calcularMetricasSVD = (mesReferencia) => {
    const todosPacientes = [...leitosConfig, ...listaHistorico];
    let totalChecklists = 0;
    let total100Porcento = 0;

    todosPacientes.forEach(pac => {
      const historico = pac.enfermagem?.historicoSVD || 
                        pac.backupProntuario?.enfermagem?.historicoSVD || [];
      
      historico.forEach(registro => {
        if (registro.data && registro.data.startsWith(mesReferencia)) {
          totalChecklists++;
          const itensObj = registro.itens || {};
          if (itensObj.todosCumpridos) {
            total100Porcento++;
          }
        }
      });
    });

    return { totalChecklists, total100Porcento };
  };

  const metricasSVD = calcularMetricasSVD(mesFiltroSVD);

    return (
      <div className="animate-fadeIn">
        {/* CABEÇALHO */}
        <div className="flex items-center gap-4 mb-6">
          <button onClick={() => setActiveView('hub')} className="p-2 bg-slate-200 hover:bg-slate-300 rounded-full transition-colors">
            <ArrowLeft size={20} className="text-slate-700" />
          </button>
          <div>
            <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2">
              <ShieldAlert className="text-red-600" /> Núcleo de Segurança e Gestão de Risco
            </h2>
            <p className="text-slate-500 text-sm mt-1">Análise de incidentes, causas raiz e monitoramento de escalas preditivas.</p>
          </div>
        </div>

        {/* NAVEGAÇÃO INTERNA (ABAS) */}
        <div className="flex gap-2 border-b border-slate-200 mb-6 overflow-x-auto scrollbar-hide">
          <button 
            onClick={() => setAbaRiscoAtiva('eventos')}
            className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap ${abaRiscoAtiva === 'eventos' ? 'border-red-600 text-red-700 bg-red-50/50 rounded-t-xl' : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}
          >
            Eventos Adversos
          </button>
          
          <button 
            onClick={() => setAbaRiscoAtiva('escalas')}
            className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${abaRiscoAtiva === 'escalas' ? 'border-blue-600 text-blue-700 bg-blue-50/50 rounded-t-xl' : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}
          >
            Escalas Assistenciais
          </button>

          {/* CHECKLIST CVC */}
          <button 
            onClick={() => setAbaRiscoAtiva('checklistCVC')}
            className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${abaRiscoAtiva === 'checklistCVC' ? 'border-sky-600 text-sky-700 bg-sky-50/50 rounded-t-xl' : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}
          >
            <Syringe size={18} />
            Checklist CVC
          </button>

          {/* ABA: MANUTENÇÃO CVC */}
          <button 
            onClick={() => setAbaRiscoAtiva('manutencaoCVC')}
            className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${abaRiscoAtiva === 'manutencaoCVC' ? 'border-teal-600 text-teal-700 bg-teal-50/50 rounded-t-xl' : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}
          >
            <Syringe size={18} />
            Manutenção CVC
          </button>

          {/* CHECKLIST SVD */}
          <button 
            onClick={() => setAbaRiscoAtiva('checklistSVD')}
            className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${abaRiscoAtiva === 'checklistSVD' ? 'border-indigo-600 text-indigo-700 bg-indigo-50/50 rounded-t-xl' : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}
          >
            <Droplets size={18} />
            Checklist SVD
          </button>

          {/* ABA: MANUTENÇÃO SVD */}
          <button 
            onClick={() => setAbaRiscoAtiva('manutencaoSVD')}
            className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${abaRiscoAtiva === 'manutencaoSVD' ? 'border-amber-600 text-amber-700 bg-amber-50/50 rounded-t-xl' : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}
          >
            <Droplets size={18} />
            Manutenção SVD
          </button>

          {/* CHECKLIST IOT */}
          <button
            onClick={() => setAbaRiscoAtiva('checklistIOT')}
            className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${abaRiscoAtiva === 'checklistIOT' ? 'border-rose-600 text-rose-700 bg-rose-50/50 rounded-t-xl' : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}
          >
            <Stethoscope size={18} />
            Checklist IOT
          </button>

          {/* 💡 NOVA ABA: CARRINHO EMG */}
          <button 
            onClick={() => setAbaRiscoAtiva('carrinhoEMG')}
            className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${abaRiscoAtiva === 'carrinhoEMG' ? 'border-amber-600 text-amber-700 bg-amber-50/50 rounded-t-xl' : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}
          >
            <Ambulance size={18} />
            Carrinho EMG
          </button>

          {/* ABA: GELADEIRA */}
          <button 
            onClick={() => setAbaRiscoAtiva('geladeira')}
            className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${abaRiscoAtiva === 'geladeira' ? 'border-sky-600 text-sky-700 bg-sky-50/50 rounded-t-xl' : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}
          >
            <Refrigerator size={18} />
            Geladeira
          </button>

          {/* ABA: HEMOTRANSFUSÃO */}
          <button 
            onClick={() => setAbaRiscoAtiva('hemotransfusao')}
            className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${abaRiscoAtiva === 'hemotransfusao' ? 'border-red-600 text-red-700 bg-red-50/50 rounded-t-xl' : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}
          >
            <Droplets size={18} />
            Hemotransfusão
          </button>

          {/* 💡 A NOVA ABA: CAIXA PRETA / AUDITORIA */}
          <button 
            onClick={() => setAbaRiscoAtiva('auditoria')}
            className={`px-6 py-3 text-sm font-bold border-b-2 transition-colors whitespace-nowrap flex items-center gap-2 ${abaRiscoAtiva === 'auditoria' ? 'border-slate-800 text-slate-800 bg-slate-100/80 rounded-t-xl' : 'border-transparent text-slate-500 hover:text-slate-700 hover:bg-slate-50'}`}
          >
            <ShieldAlert size={18} />
            Caixa Preta (Auditoria)
          </button>

        </div>

        {/* ============================================================== */}
        {/* CONTEÚDO: EVENTOS ADVERSOS                                     */}
        {/* ============================================================== */}
        {abaRiscoAtiva === 'eventos' && (
          <div className="space-y-4">
            
            {/* 💡 BARRA DE EXPORTAÇÃO (NSP) */}
            <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200 flex items-center justify-between animate-fadeIn mb-4">
              <div className="flex items-center gap-3">
                <ShieldAlert size={20} className="text-slate-400 hidden sm:block" />
                <div>
                  <h3 className="text-sm font-bold text-slate-700">Relatório Consolidado do NSP</h3>
                  <p className="text-[10px] text-slate-500 font-medium">Exportação epidemiológica padronizada para Diretoria/CCIH.</p>
                </div>
              </div>
              
              <div className="flex items-center gap-4 bg-red-50/50 p-2 rounded-xl border border-red-100 shadow-sm">
                <div className="flex items-center gap-2 pl-2">
                  <span className="text-[10px] font-black text-red-700 uppercase">Mês/Ano:</span>
                  <input 
                    type="month" 
                    value={mesRelatorio} 
                    onChange={(e) => setMesRelatorio(e.target.value)}
                    className="bg-white border border-red-200 p-1.5 rounded-lg text-xs font-bold text-red-800 outline-none focus:border-red-500 cursor-pointer"
                  />
                </div>
                <button 
                  onClick={() => exportarRelatorioEventos(mesRelatorio)}
                  className="bg-red-600 hover:bg-red-700 text-white text-sm font-bold px-4 py-1.5 rounded-lg transition-all flex items-center gap-2 active:scale-95 shadow-sm"
                >
                  <Download size={14} /> Gerar PDF
                </button>
              </div>
            </div>

            {/* KPIs SUPERIORES */}
            <div className="grid grid-cols-2 md:grid-cols-4 gap-4 mb-4">
              <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Total de Notificações</span>
                <div className="text-3xl font-black text-slate-800 mt-1">{totalEventos}</div>
                <div className="text-[10px] text-emerald-500 font-bold mt-1">Notificar é um ato de segurança</div>
              </div>
              <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Eventos Graves / Sentinela</span>
                <div className="text-3xl font-black text-red-600 mt-1">{eventosGraves}</div>
                <div className="text-[10px] text-slate-400 font-bold mt-1">Requer análise raiz imediata</div>
              </div>
              <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Investigações Pendentes</span>
                <div className="text-3xl font-black text-amber-500 mt-1">{investigacoesPendentes}</div>
                <div className="text-[10px] text-slate-400 font-bold mt-1">Aguardando parecer da RT/CCIH</div>
              </div>
              <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Maior Incidência</span>
                <div className="text-xl font-black text-blue-600 mt-1 truncate" title={maiorIncidencia}>{maiorIncidencia}</div>
                <div className="text-[10px] text-slate-400 font-bold mt-1">Foco prioritário para treinamento</div>
              </div>
            </div>

            {/* 🚨 NOVA SESSÃO DOS GRÁFICOS (MOVIDOS PARA CÁ) */}
            <div className="grid md:grid-cols-2 gap-4 mb-4">
              {/* GRÁFICO 1: EPIDEMIOLOGIA DOS EVENTOS */}
              <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 h-80 flex flex-col">
                <h3 className="font-bold text-slate-700 mb-4 text-sm uppercase flex items-center gap-2">
                  <BarChart2 size={16} className="text-blue-500" /> Epidemiologia dos Eventos
                </h3>
                <div className="flex-1 w-full">
                  {dadosCategorias && dadosCategorias.length > 0 ? (
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={dadosCategorias.slice(0, 5)} layout="vertical" margin={{ top: 0, right: 20, left: 30, bottom: 0 }}>
                        <CartesianGrid strokeDasharray="3 3" horizontal={true} vertical={false} stroke="#e2e8f0" />
                        <XAxis type="number" hide />
                        <YAxis type="category" dataKey="categoria" axisLine={false} tickLine={false} tick={{ fontSize: 10, fill: '#475569', fontWeight: 'bold' }} width={110} />
                        <RechartsTooltip cursor={{ fill: '#f1f5f9' }} contentStyle={{ borderRadius: '8px', border: 'none' }} />
                        <Bar dataKey="ocorrencias" name="Nº de Ocorrências" fill="#3b82f6" radius={[0, 4, 4, 0]} barSize={20} />
                      </BarChart>
                    </ResponsiveContainer>
                  ) : (
                    <div className="flex items-center justify-center h-full text-sm text-slate-400 italic">Sem dados suficientes para o gráfico.</div>
                  )}
                </div>
              </div>

              {/* GRÁFICO 2: CURVA DE OCORRÊNCIAS */}
              <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 h-80 flex flex-col">
                <h3 className="font-bold text-slate-700 mb-4 text-sm uppercase flex items-center gap-2">
                  <Activity size={16} className="text-red-500" /> Curva de Ocorrências
                </h3>
                <div className="flex-1 w-full">
                  <ResponsiveContainer width="100%" height="100%">
                    <LineChart data={dataTimeline} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                      <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#e2e8f0" />
                      <XAxis dataKey="dia" axisLine={false} tickLine={false} tick={{ fontSize: 11, fill: '#64748b' }} />
                      <YAxis axisLine={false} tickLine={false} tick={{ fontSize: 12, fill: '#64748b' }} />
                      <RechartsTooltip contentStyle={{ borderRadius: '8px', border: 'none' }} />
                      <Line type="monotone" dataKey="eventos" stroke="#ef4444" strokeWidth={3} dot={{ r: 4, fill: '#ef4444' }} />
                    </LineChart>
                  </ResponsiveContainer>
                </div>
              </div>
            </div>

            {/* LISTA DE NOTIFICAÇÕES (FEED REAL DO FIREBASE) */}
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 h-[400px] flex flex-col overflow-hidden w-full">
              <h3 className="font-bold text-slate-700 mb-4 text-sm uppercase flex items-center gap-2">
                <AlertTriangle size={16} className="text-amber-500" /> Feed de Notificações
              </h3>
              <div className="flex-1 overflow-y-auto pr-2 space-y-3">
                {listaEventos.length === 0 ? (
                  <div className="text-center text-sm text-slate-400 italic py-10">Nenhuma notificação encontrada no sistema.</div>
                ) : (
                  listaEventos.map((evento) => {
                    let corStatus = "bg-slate-100 text-slate-600";
                    if (evento.statusAnalise === 'Pendente NSP') corStatus = "bg-red-100 text-red-700";
                    else if (evento.statusAnalise === 'Em Análise') corStatus = "bg-amber-100 text-amber-700";
                    else if (evento.statusAnalise === 'Concluído') corStatus = "bg-emerald-100 text-emerald-700";

                    let corBarra = "bg-slate-300";
                    if (evento.grauDano === 'Óbito') corBarra = "bg-black";
                    else if (evento.grauDano === 'Grave') corBarra = "bg-red-600";
                    else if (evento.grauDano === 'Moderado') corBarra = "bg-amber-500";
                    else if (evento.grauDano === 'Leve') corBarra = "bg-blue-400";
                    else if (evento.grauDano === 'Nenhum') corBarra = "bg-emerald-400";

                    return (
                      <div key={evento.id} onClick={() => setEventoEmInvestigacao(evento)} className="flex p-3 border border-slate-100 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer">
                        <div className={`w-2 rounded-full mr-3 shrink-0 ${corBarra}`}></div>
                        <div className="flex-1 min-w-0">
                          <div className="flex justify-between items-start mb-1">
                            <span className="text-xs font-black text-slate-800 uppercase truncate pr-2">{evento.tipoEvento}</span>
                            <span className="text-[10px] font-bold text-slate-500 bg-slate-100 px-2 py-0.5 rounded shrink-0">
                              {new Date(evento.dataHoraOcorrencia).toLocaleDateString('pt-BR')}
                            </span>
                          </div>
                          <div className="flex justify-between items-center mt-1">
                            <p className="text-xs text-slate-500">Leito {evento.leitoOcorrencia} ({evento.pacienteIniciais || 'SN'})</p>
                            <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${corStatus}`}>
                              {evento.statusAnalise}
                            </span>
                          </div>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>
            
          </div>
        )}

        {/* ============================================================== */}
        {/* ESTRUTURA PARA AS ESCALAS ASSISTENCIAIS (AUDITORIA)            */}
        {/* ============================================================== */}
        {abaRiscoAtiva === 'escalas' && (
          <div className="bg-white border border-slate-200 rounded-xl shadow-sm overflow-hidden animate-fadeIn">
            <div className="p-5 bg-slate-50 border-b border-slate-200 flex flex-col md:flex-row justify-between items-center gap-4">
              <div>
                <h3 className="text-lg font-black text-slate-800 flex items-center gap-2">
                  <Activity className="text-blue-600" /> Auditoria de Escalas Clínicas
                </h3>
                <p className="text-xs text-slate-500 mt-1">Verificação de conformidade do SAPS 3, Braden e Morse de todas as internações.</p>
              </div>

              {/* O CONTROLE DO FILTRO DE TEMPO */}
              <div className="flex items-center gap-3 bg-white p-2 rounded-lg border border-slate-200 shadow-sm">
                <Filter size={16} className="text-slate-400 ml-2" />
                <span className="text-xs font-bold text-slate-600 uppercase">Período:</span>
                <input 
                  type="date" 
                  value={filtroDataInicio} 
                  onChange={(e) => setFiltroDataInicio(e.target.value)}
                  className="p-1.5 border border-slate-200 rounded text-xs font-bold text-slate-700 outline-none focus:border-blue-500"
                />
                <span className="text-slate-400 text-xs">até</span>
                <input 
                  type="date" 
                  value={filtroDataFim} 
                  onChange={(e) => setFiltroDataFim(e.target.value)}
                  className="p-1.5 border border-slate-200 rounded text-xs font-bold text-slate-700 outline-none focus:border-blue-500"
                />
                <button
                  onClick={gerarRelatorioEscalas}
                  className="flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white font-bold text-xs rounded-lg transition-colors"
                >
                  <FileText size={14} /> Relatório
                </button>
              </div>
            </div>

            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="bg-slate-100 text-xs uppercase tracking-wider text-slate-500 font-bold border-b border-slate-200">
                    <th className="p-4 w-1/6">Paciente / Admissão</th>
                    <th className="p-4 text-center border-l border-slate-200">SAPS 3 (Gravidade)</th>
                    <th className="p-4 text-center border-l border-slate-200">Braden (Lesão)</th>
                    <th className="p-4 text-center border-l border-slate-200">Morse (Queda)</th>
                    <th className="p-4 text-center border-l border-slate-200">MRC (Força)</th>
                    <th className="p-4 text-center border-l border-slate-200">IMS (Mobilidade)</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {listaEscalas.length === 0 ? (
                    <tr><td colSpan="4" className="p-8 text-center text-slate-400 italic">Carregando histórico de internações...</td></tr>
                  ) : (
                    listaEscalas.map((pac, index) => (
                      <tr key={`${pac.id}-${index}`} className="hover:bg-slate-50 transition-colors">
                        
                        {/* COLUNA 1: IDENTIFICAÇÃO */}
                        <td className="p-4">
                          <div className="font-bold text-slate-800 text-sm">{pac.nome}</div>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-xs text-slate-500">{new Date(pac.dataInternacao).toLocaleDateString('pt-BR')}</span>
                            <span className={`text-[9px] font-bold px-2 py-0.5 rounded-full ${pac.status === 'Internado' ? 'bg-blue-100 text-blue-700' : 'bg-slate-200 text-slate-600'}`}>
                              {pac.status}
                            </span>
                          </div>
                        </td>

                        {/* COLUNA 2: SAPS 3 */}
                        <td className="p-4 text-center border-l border-slate-100">
                          {pac.saps3 ? (
                            <div className="flex items-center justify-center gap-2">
                              <span className="font-black text-slate-700 text-lg">{pac.saps3.score ?? pac.saps3.pontuacao ?? '-'}</span>
                              <button onClick={() => abrirAuditoriaEscala('SAPS 3', pac.nome, pac.saps3, { id: pac.id, status: pac.status, idInternacao: pac.idInternacao })} className="p-1.5 bg-blue-50 text-blue-600 hover:bg-blue-600 hover:text-white rounded-lg transition-colors" title="Auditar preenchimento">
                                <Search size={16} />
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-red-500 font-bold bg-red-50 px-2 py-1 rounded">Pendente</span>
                          )}
                        </td>

                        {/* COLUNA 3: BRADEN */}
                        <td className="p-4 text-center border-l border-slate-100">
                          {pac.braden || (pac.enfermagem && pac.enfermagem.escalas_diarias) ? (
                            <div className="flex items-center justify-center gap-2">
                              <span className="font-black text-slate-700 text-lg">{pac.braden?.score ?? pac.braden?.pontuacao ?? '-'}</span>
                              <button onClick={() => abrirAuditoriaEscala('Braden', pac.nome, pac.braden)} className="p-1.5 bg-amber-50 text-amber-600 hover:bg-amber-500 hover:text-white rounded-lg transition-colors" title="Auditar Admissão">
                                <Search size={16} />
                              </button>
                              {/* NOVO BOTÃO DE HISTÓRICO DIÁRIO */}
                              <button onClick={() => abrirHistoricoEscalas('Braden', pac)} className="p-1.5 bg-indigo-50 text-indigo-600 hover:bg-indigo-600 hover:text-white rounded-lg transition-colors" title="Ver Histórico Diário">
                                <History size={16} />
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-red-500 font-bold bg-red-50 px-2 py-1 rounded">Pendente</span>
                          )}
                        </td>

                        {/* COLUNA 4: MORSE */}
                        <td className="p-4 text-center border-l border-slate-100">
                          {pac.morse || (pac.enfermagem && pac.enfermagem.escalas_diarias) ? (
                            <div className="flex items-center justify-center gap-2">
                              <span className="font-black text-slate-700 text-lg">{pac.morse?.score ?? pac.morse?.pontuacao ?? '-'}</span>
                              <button onClick={() => abrirAuditoriaEscala('Morse', pac.nome, pac.morse)} className="p-1.5 bg-emerald-50 text-emerald-600 hover:bg-emerald-600 hover:text-white rounded-lg transition-colors" title="Auditar Admissão">
                                <Search size={16} />
                              </button>
                              {/* NOVO BOTÃO DE HISTÓRICO DIÁRIO */}
                              <button onClick={() => abrirHistoricoEscalas('Morse', pac)} className="p-1.5 bg-indigo-50 text-indigo-600 hover:bg-indigo-600 hover:text-white rounded-lg transition-colors" title="Ver Histórico Diário">
                                <History size={16} />
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-red-500 font-bold bg-red-50 px-2 py-1 rounded">Pendente</span>
                          )}
                        </td>

                        {/* COLUNA 5: MRC (FISIOTERAPIA) */}
                        <td className="p-4 text-center border-l border-slate-100">
                          {pac.admissaoFisioterapia?.mrcScore || pac.physio?.mrcScore ? (
                            <div className="flex items-center justify-center gap-2">
                              <span className="font-black text-slate-700 text-lg">
                                {pac.admissaoFisioterapia?.mrcScore ?? '-'}
                              </span>
                              <button 
                                onClick={() => abrirHistoricoEscalas('MRC', pac)} 
                                className="p-1.5 bg-indigo-50 text-indigo-600 hover:bg-indigo-600 hover:text-white rounded-lg transition-colors" 
                                title="Ver Histórico Diário"
                              >
                                <History size={16} />
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-red-500 font-bold bg-red-50 px-2 py-1 rounded">Pendente</span>
                          )}
                        </td>

                        {/* COLUNA 6: IMS (FISIOTERAPIA) */}
                        <td className="p-4 text-center border-l border-slate-100">
                          {pac.admissaoFisioterapia?.ims || pac.physio?.icuMobilityScale || pac.physio?.ims ? (
                            <div className="flex items-center justify-center gap-2">
                              <span className="font-black text-slate-700 text-lg">
                                {(() => {
                                  const imsValue = pac.admissaoFisioterapia?.ims;
                                  if (!imsValue) return '-';
                                  return typeof imsValue === 'string' ? imsValue.split(' -')[0] : imsValue;
                                })()}
                              </span>
                              <button 
                                onClick={() => abrirHistoricoEscalas('IMS', pac)} 
                                className="p-1.5 bg-indigo-50 text-indigo-600 hover:bg-indigo-600 hover:text-white rounded-lg transition-colors" 
                                title="Ver Histórico Diário"
                              >
                                <History size={16} />
                              </button>
                            </div>
                          ) : (
                            <span className="text-xs text-red-500 font-bold bg-red-50 px-2 py-1 rounded">Pendente</span>
                          )}
                        </td>

                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>

            {/* MODAL: RELATORIO DE COBERTURA DE ESCALAS */}
            {modalRelatorioEscalas.isOpen && (
              <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
                <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden border-4 border-blue-500/20 animate-fade-in">
                  <div className="bg-blue-600 p-5 text-white flex justify-between items-center shrink-0">
                    <div className="flex items-center gap-3">
                      <div className="bg-white/20 p-2 rounded-full"><FileText size={20} /></div>
                      <h2 className="text-lg font-black">Relatorio de Cobertura</h2>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={imprimirRelatorioEscalas} className="bg-emerald-600 hover:bg-emerald-700 px-4 py-2 rounded-xl text-sm font-bold transition-colors">
                        Imprimir / PDF
                      </button>
                      <button onClick={() => setModalRelatorioEscalas({ ...modalRelatorioEscalas, isOpen: false })} className="bg-red-600 hover:bg-red-700 px-4 py-2 rounded-xl text-sm font-bold transition-colors">Fechar</button>
                    </div>
                  </div>
                  <div className="p-6 bg-slate-50 max-h-[70vh] overflow-y-auto">
                    <pre className="text-sm text-slate-700 font-mono whitespace-pre-wrap leading-relaxed">
                      {modalRelatorioEscalas.texto}
                    </pre>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ============================================================== */}
        {/* ABA: CHECKLIST CVC                                              */}
        {/* ============================================================== */}
        {abaRiscoAtiva === 'checklistCVC' && (
          <div className="animate-fadeIn">
            {/* CABEÇALHO COM FILTRO DE MÊS */}
            <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 mb-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-lg font-black text-slate-800 flex items-center gap-2">
                    <Syringe className="text-sky-600" /> Checklist de Inserção CVC
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">Monitoramento de conformidade dos checklists de inserção de CVC/PICC/Shiley.</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-3 bg-slate-50 p-2 rounded-lg border border-slate-200">
                    <span className="text-xs font-bold text-slate-600 uppercase">Mês:</span>
                    <input 
                      type="month" 
                      value={mesFiltroCVC} 
                      onChange={(e) => setMesFiltroCVC(e.target.value)}
                      className="bg-white border border-slate-200 p-1.5 rounded-lg text-xs font-bold text-slate-700 outline-none focus:border-sky-500 cursor-pointer"
                    />
                  </div>
                  <button
                    onClick={() => setModalRelatorioCVC(true)}
                    className="flex items-center gap-1.5 bg-sky-600 hover:bg-sky-700 text-white px-3 py-2 rounded-lg text-xs font-bold transition-colors"
                  >
                    <FileText size={14} /> Relatório
                  </button>
                </div>
              </div>
            </div>

            {/* CARDS DE MÉTRICAS */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
              
              {/* Card 1: Acessos Realizados (Editável Manualmente) */}
              <div className="bg-white p-6 rounded-xl shadow-sm border border-sky-200 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-sky-50 rounded-full -mr-10 -mt-10"></div>
                <div className="relative">
                  <span className="text-[10px] font-bold text-sky-600 uppercase tracking-wider flex items-center gap-1">
                    <Syringe size={14} /> Acessos Realizados
                  </span>
                  <div className="flex items-center gap-3 mt-3">
                    <input 
                      type="number" 
                      min="0"
                      value={acessosMesCVC !== null ? acessosMesCVC : metricasCVC.totalChecklists}
                      onChange={(e) => setAcessosMesCVC(Number(e.target.value))}
                      className="w-24 p-2 text-2xl font-black text-sky-700 bg-sky-50 border-2 border-sky-200 rounded-xl outline-none focus:border-sky-500 text-center"
                    />
                    <span className="text-xs text-slate-400 font-medium">
                      Total de acessos<br/>no mês
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-2 italic">* Campo editável — insira o total real de acessos do mês</p>
                </div>
              </div>

              {/* Card 2: Checklists Preenchidos (Automático) */}
              <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-blue-50 rounded-full -mr-10 -mt-10"></div>
                <div className="relative">
                  <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider flex items-center gap-1">
                    <ClipboardList size={14} /> Checklists Preenchidos
                  </span>
                  <div className="text-4xl font-black text-blue-700 mt-3">
                    {metricasCVC.totalChecklists}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {metricasCVC.totalChecklists === 1 ? '1 checklist' : `${metricasCVC.totalChecklists} checklists`} registrados no mês
                  </p>
                </div>
              </div>

              {/* Card 3: 100% das Barreiras (Automático) */}
              <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-50 rounded-full -mr-10 -mt-10"></div>
                <div className="relative">
                  <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider flex items-center gap-1">
                    <ShieldCheck size={14} /> 100% das Barreiras
                  </span>
                  <div className="flex items-end gap-3 mt-3">
                    <span className="text-4xl font-black text-emerald-700">{metricasCVC.total100Porcento}</span>
                    {metricasCVC.totalChecklists > 0 && (
                      <span className="text-lg font-bold text-emerald-500 mb-1">
                        ({Math.round((metricasCVC.total100Porcento / metricasCVC.totalChecklists) * 100)}%)
                      </span>
                    )}
                  </div>
                  <div className="mt-3 w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                    <div 
                      className="bg-emerald-500 h-2.5 rounded-full transition-all duration-500"
                      style={{ width: `${metricasCVC.totalChecklists > 0 ? (metricasCVC.total100Porcento / metricasCVC.totalChecklists) * 100 : 0}%` }}
                    ></div>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {metricasCVC.totalChecklists > 0 
                      ? `${metricasCVC.total100Porcento} de ${metricasCVC.totalChecklists} checklists cumpriram todos os critérios`
                      : 'Nenhum checklist registrado no período'}
                  </p>
                </div>
              </div>

            </div>

            {/* TAXA DE COBERTURA */}
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
              <h4 className="font-bold text-slate-700 text-sm uppercase flex items-center gap-2 mb-4">
                <BarChart2 size={16} className="text-sky-500" /> Taxa de Cobertura (Checklists × Acessos)
              </h4>
              <p className="text-xs text-slate-500 mb-4">Relação entre checklists preenchidos e o total de acessos realizados no mês.</p>
              
              {metricasCVC.totalChecklists > 0 && (acessosMesCVC ?? metricasCVC.totalChecklists) > 0 ? (
                <div className="space-y-2">
                  <div className="flex justify-between items-end">
                    <span className="text-xs font-bold text-slate-600">Cobertura</span>
                    <span className="text-2xl font-black text-blue-600">
                      {Math.round((metricasCVC.totalChecklists / (acessosMesCVC ?? metricasCVC.totalChecklists)) * 100)}%
                    </span>
                  </div>
                  <div className="w-full bg-slate-100 rounded-full h-5 overflow-hidden">
                    <div 
                      className="bg-gradient-to-r from-blue-400 to-indigo-500 h-5 rounded-full transition-all duration-700"
                      style={{ width: `${Math.min((metricasCVC.totalChecklists / (acessosMesCVC ?? metricasCVC.totalChecklists)) * 100, 100)}%` }}
                    ></div>
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>{metricasCVC.totalChecklists} checklists preenchidos</span>
                    <span>{(acessosMesCVC ?? metricasCVC.totalChecklists)} acessos realizados</span>
                  </div>
                  {(acessosMesCVC ?? metricasCVC.totalChecklists) > metricasCVC.totalChecklists && (
                    <p className="text-[10px] text-amber-600 font-bold mt-2">
                      ⚠️ {(acessosMesCVC ?? metricasCVC.totalChecklists) - metricasCVC.totalChecklists} acessos sem checklist registrado
                    </p>
                  )}
                </div>
              ) : (
                <div className="text-center py-6 text-slate-400 italic text-xs">
                  Aguardando dados de checklists e acessos do mês.
                </div>
              )}
            </div>

            {/* LISTA DE CHECKLISTS DO MÊS */}
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 mt-4">
              <h4 className="font-bold text-slate-700 text-sm uppercase flex items-center gap-2 mb-4">
                <ClipboardList size={16} className="text-sky-500" /> Checklists do Mês
              </h4>
              <p className="text-xs text-slate-500 mb-4">
                {checklistsCVCDoMes.length > 0 
                  ? `${checklistsCVCDoMes.length} checklist(s) registrado(s) em ${mesFiltroCVC}`
                  : 'Nenhum checklist registrado neste mês.'}
              </p>

              {checklistsCVCDoMes.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="text-left p-2 font-bold text-slate-600">Paciente</th>
                        <th className="text-left p-2 font-bold text-slate-600">Data</th>
                        <th className="text-left p-2 font-bold text-slate-600">Horário</th>
                        <th className="text-left p-2 font-bold text-slate-600">Cateter</th>
                        <th className="text-left p-2 font-bold text-slate-600">Local</th>
                        <th className="text-left p-2 font-bold text-slate-600">Médico</th>
                        <th className="text-center p-2 font-bold text-slate-600">Barreiras</th>
                        <th className="text-center p-2 font-bold text-slate-600">100%</th>
                        <th className="text-center p-2 font-bold text-slate-600">VNI</th>
                      </tr>
                    </thead>
                    <tbody>
                      {checklistsCVCDoMes.map((c, idx) => (
                        <tr key={c.id} className={`border-b border-slate-100 hover:bg-slate-50 ${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}`}
                        onClick={() => setChecklistSelecionado(c)}
                        >
                          <td className="p-2 font-semibold text-slate-700">{c.paciente}</td>
                          <td className="p-2 text-slate-700">{c.data}</td>
                          <td className="p-2 text-slate-500">{c.horario}</td>
                          <td className="p-2 text-slate-700">{c.tipoCateter}</td>
                          <td className="p-2 text-slate-500">{c.localInsercao}</td>
                          <td className="p-2 text-slate-700">{c.medico}</td>
                          <td className="p-2 text-center">
                            <span className="font-bold">{c.cumpridas}/{c.total}</span>
                          </td>
                          <td className="p-2 text-center">
                            {c.todasCumpridas ? (
                              <span className="inline-flex items-center gap-1 text-emerald-600 font-bold">
                                <ShieldCheck size={14} /> Sim
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-red-500 font-bold">
                                <X size={14} /> Não
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-center py-8 text-slate-400 italic text-xs">
                  Nenhum checklist de CVC registrado neste período.
                </div>
              )}

            {/* MODAL DE DETALHES DO CHECKLIST */}
            {checklistSelecionado && (
              <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setChecklistSelecionado(null)}>
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                  
                  {/* Cabeçalho */}
                  <div className="p-5 border-b border-slate-200 flex items-center justify-between">
                    <div>
                      <h3 className="font-bold text-slate-800 text-base">Checklist de Inserção CVC</h3>
                      <p className="text-xs text-slate-500 mt-1">
                        {checklistSelecionado.paciente} — {checklistSelecionado.leito}
                      </p>
                    </div>
                    <button onClick={() => setChecklistSelecionado(null)} className="p-1 hover:bg-slate-100 rounded-lg transition-colors">
                      <X size={20} className="text-slate-400" />
                    </button>
                  </div>

                  {/* Informações gerais */}
                  <div className="p-5 border-b border-slate-100">
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="font-bold text-slate-500 block">Data / Horário</span>
                        <span className="text-slate-800">{checklistSelecionado.data} {checklistSelecionado.horario}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Médico Responsável</span>
                        <span className="text-slate-800">{checklistSelecionado.medico}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Tipo de Cateter</span>
                        <span className="text-slate-800">{checklistSelecionado.tipoCateter}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Local de Inserção</span>
                        <span className="text-slate-800">{checklistSelecionado.localInsercao || 'N/I'}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Indicação</span>
                        <span className="text-slate-800">{checklistSelecionado.indicacao || 'N/I'}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Passagem</span>
                        <span className="text-slate-800">{checklistSelecionado.passagem || 'N/I'}</span>
                      </div>
                      {checklistSelecionado.puncaoUnica !== undefined && (
                        <div className="col-span-2">
                          <span className="font-bold text-slate-500 block">Punção Única</span>
                          <span className={`font-bold ${checklistSelecionado.puncaoUnica ? 'text-emerald-600' : 'text-amber-600'}`}>
                            {checklistSelecionado.puncaoUnica ? 'Sim' : 'Não'}
                          </span>
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Lista de barreiras */}
                  <div className="p-5">
                    <div className="flex items-center justify-between mb-3">
                      <h4 className="font-bold text-slate-700 text-xs uppercase">Barreiras</h4>
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                        checklistSelecionado.todasCumpridas 
                          ? 'bg-emerald-100 text-emerald-700' 
                          : 'bg-red-100 text-red-700'
                      }`}>
                        {checklistSelecionado.cumpridas}/{checklistSelecionado.total}
                      </span>
                    </div>

                    {checklistSelecionado.itens && checklistSelecionado.itens.length > 0 ? (
                      <div className="space-y-2">
                        {checklistSelecionado.itens.map((item, i) => (
                          <div key={i} className={`flex items-center gap-3 p-2.5 rounded-lg ${
                            item.cumprida ? 'bg-emerald-50' : 'bg-red-50'
                          }`}>
                            {item.cumprida ? (
                              <div className="w-6 h-6 rounded-full bg-emerald-500 flex items-center justify-center flex-shrink-0">
                                <ShieldCheck size={14} className="text-white" />
                              </div>
                            ) : (
                              <div className="w-6 h-6 rounded-full bg-red-400 flex items-center justify-center flex-shrink-0">
                                <X size={14} className="text-white" />
                              </div>
                            )}
                            <span className={`text-sm ${item.cumprida ? 'text-slate-700' : 'text-red-700 font-medium'}`}>
                              {item.label || item.key || `Item ${i + 1}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-500 leading-relaxed">
                        {checklistSelecionado.resumo || 'Nenhum item disponível.'}
                      </div>
                    )}

                    {checklistSelecionado.dificuldades && (
                      <div className="mt-4 p-3 bg-amber-50 rounded-lg border border-amber-200">
                        <span className="text-xs font-bold text-amber-700 block mb-1">⚠️ Dificuldades</span>
                        <span className="text-xs text-amber-800">{checklistSelecionado.dificuldades}</span>
                      </div>
                    )}
                    {checklistSelecionado.teveEvento && checklistSelecionado.eventoAdverso && (
                      <div className="mt-2 p-3 bg-red-50 rounded-lg border border-red-200">
                        <span className="text-xs font-bold text-red-700 block mb-1">🚨 Evento Adverso</span>
                        <span className="text-xs text-red-800">{checklistSelecionado.eventoAdverso}</span>
                      </div>
                    )}
                  </div>

                  {/* Fechar */}
                  <div className="p-4 border-t border-slate-100 text-center">
                    <button 
                      onClick={() => setChecklistSelecionado(null)}
                      className="px-6 py-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-bold text-slate-600 transition-colors"
                    >
                      Fechar
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Modal de Relatório CVC */}
            {modalRelatorioCVC && (
              <div className="fixed inset-0 z-[9999] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
                <div className="bg-white w-full max-w-4xl h-[90vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-slideUp">
                  <div className="p-4 bg-slate-800 text-white flex justify-between items-center shrink-0">
                    <h2 className="font-bold flex items-center gap-2">
                      <FileText size={20} /> Relatório de Checklists CVC
                    </h2>
                    <div className="flex gap-2">
                        <button 
                          onClick={() => imprimirRelatorioCVC(checklistsCVCDoMes, mesFiltroCVC, metricasCVC, acessosMesCVC ?? metricasCVC.totalChecklists)}
                          className="bg-emerald-600 hover:bg-emerald-700 px-4 py-2 rounded text-sm font-bold transition-colors"
                        >
                          Imprimir / Salvar PDF
                        </button>
                      <button 
                        onClick={() => setModalRelatorioCVC(false)} 
                        className="bg-red-600 hover:bg-red-700 px-4 py-2 rounded text-sm font-bold transition-colors"
                      >
                        Fechar
                      </button>
                    </div>
                  </div>
                  
                  <div className="flex-1 overflow-auto bg-white p-8">
                    <RelatorioChecklistCVC
                      checklists={checklistsCVCDoMes}
                      mesAno={mesFiltroCVC}
                      metricas={metricasCVC}
                      acessosMes={acessosMesCVC ?? metricasCVC.totalChecklists}
                      casosIPCSL={auditoriasIPCSC.filter(a => (a.mesInfeccao || (a.dataInfeccao ? String(a.dataInfeccao).slice(0, 7) : null) || a.mesReferencia) === mesFiltroCVC)}
                    />
                  </div>
                </div>
              </div>
            )}            

            </div>            

          </div>
        )}

        {/* ============================================================== */}
        {/* ABA: MANUTENÇÃO CVC                                            */}
        {/* ============================================================== */}
        {abaRiscoAtiva === 'manutencaoCVC' && (
          <div className="animate-fadeIn">
            {/* CABEÇALHO */}
            <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 mb-4">
              <div className="flex items-center gap-4">
                <div>
                  <h3 className="text-lg font-black text-slate-800 flex items-center gap-2">
                    <Syringe className="text-teal-600" /> Manutenção de CVC
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Acompanhamento diário dos pacientes com CVC/Shiley — admissão, manutenções e retirada.
                  </p>
                </div>
              </div>
            </div>

            {/* LISTA DE PACIENTES */}
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
              <h4 className="font-bold text-slate-700 text-sm uppercase flex items-center gap-2 mb-4">
                <Syringe size={16} className="text-teal-500" /> Pacientes com CVC
              </h4>
              <p className="text-xs text-slate-500 mb-4">
                {manutencaoCVCPacientes.length > 0 
                  ? `${manutencaoCVCPacientes.length} paciente(s) com histórico de CVC`
                  : 'Nenhum paciente com CVC encontrado.'}
              </p>

              {manutencaoCVCPacientes.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="text-left p-2 font-bold text-slate-600">Paciente</th>
                        <th className="text-left p-2 font-bold text-slate-600">Data de Admissão</th>
                        <th className="text-left p-2 font-bold text-slate-600">Data de Saída</th>
                        <th className="text-center p-2 font-bold text-slate-600">Checklists</th>
                        <th className="text-center p-2 font-bold text-slate-600">Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {manutencaoCVCPacientes.map((pac, idx) => (
                        <tr key={pac.id} className={`border-b border-slate-100 ${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}`}>
                          <td className="p-2 font-semibold text-slate-700">{pac.nome}</td>
                          <td className="p-2 text-slate-700">{pac.dataAdmissao?.split('-').reverse().join('/')}</td>
                          <td className="p-2 text-slate-700">{pac.dataSaida ? pac.dataSaida.split('-').reverse().join('/') : '—'}</td>
                          <td className="p-2 text-center">
                            <span className="font-bold">{pac.totalChecklists}</span>
                          </td>
                          <td className="p-2 text-center">
                            <button
                              onClick={() => {
                                const dias = gerarDiasManutencaoCVC(pac);
                                setManutencaoCVCPacienteSelecionado({ ...pac, dias });
                              }}
                              className="bg-teal-600 hover:bg-teal-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold transition-colors"
                            >
                              Ver Dias
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-center py-8 text-slate-400 italic text-xs">
                  Nenhum paciente com CVC encontrado.
                </div>
              )}
            </div>

            {/* MODAL: DIAS DO PACIENTE */}
            {manutencaoCVCPacienteSelecionado && (
              <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setManutencaoCVCPacienteSelecionado(null)}>
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl mx-4 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                  {/* Cabeçalho */}
                  <div className="p-5 border-b border-slate-200 flex items-center justify-between">
                    <div>
                      <h3 className="font-bold text-slate-800 text-base">Acompanhamento Diário</h3>
                      <p className="text-xs text-slate-500 mt-1">
                        {manutencaoCVCPacienteSelecionado.nome} — {manutencaoCVCPacienteSelecionado.leito}
                      </p>
                    </div>
                    <button onClick={() => setManutencaoCVCPacienteSelecionado(null)} className="p-1 hover:bg-slate-100 rounded-lg transition-colors">
                      <X size={20} className="text-slate-400" />
                    </button>
                  </div>

                  {/* Informações do paciente */}
                  <div className="p-5 border-b border-slate-100">
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="font-bold text-slate-500 block">Data de Admissão</span>
                        <span className="text-slate-800">{manutencaoCVCPacienteSelecionado.dataAdmissao?.split('-').reverse().join('/')}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Data de Saída</span>
                        <span className="text-slate-800">{manutencaoCVCPacienteSelecionado.dataSaida ? manutencaoCVCPacienteSelecionado.dataSaida.split('-').reverse().join('/') : 'Ainda internado'}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Total de Dias</span>
                        <span className="text-slate-800">{manutencaoCVCPacienteSelecionado.dias?.length || 0} dias</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Total de Checklists</span>
                        <span className="text-slate-800">{manutencaoCVCPacienteSelecionado.totalChecklists}</span>
                      </div>
                    </div>
                  </div>

                  {/* Lista de dias */}
                  <div className="p-5">
                    <h4 className="font-bold text-slate-700 text-xs uppercase mb-3">Registros Diários</h4>
                    
                    {manutencaoCVCPacienteSelecionado.dias && manutencaoCVCPacienteSelecionado.dias.length > 0 ? (
                      <div className="space-y-1.5 max-h-[50vh] overflow-y-auto">
                        {manutencaoCVCPacienteSelecionado.dias.map((dia, i) => (
                          <button
                            key={i}
                            onClick={() => abrirModalDiaManutencaoCVC(manutencaoCVCPacienteSelecionado, dia)}
                            className={`w-full flex items-center justify-between p-3 rounded-xl border-2 text-xs font-bold transition-all ${
                              dia.temRegistro
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:border-emerald-400'
                                : 'border-red-200 bg-red-50 text-red-600 hover:border-red-400'
                            }`}
                          >
                            <span>{dia.data?.split('-').reverse().join('/')}</span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              dia.temRegistro
                                ? 'bg-emerald-200 text-emerald-800'
                                : 'bg-red-200 text-red-800'
                            }`}>
                              {dia.temRegistro 
                                ? `${dia.manutencoes.length} ${dia.manutencoes.length === 1 ? 'manutenção' : 'manutenções'}`
                                : 'Não realizado'}
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-6 text-slate-400 italic text-xs">
                        Nenhum dia disponível.
                      </div>
                    )}
                  </div>

                  {/* Fechar */}
                  <div className="p-4 border-t border-slate-100 text-center">
                    <button 
                      onClick={() => setManutencaoCVCPacienteSelecionado(null)}
                      className="px-6 py-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-bold text-slate-600 transition-colors"
                    >
                      Fechar
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* MODAL: DETALHES DO DIA */}
            {manutencaoCVCModalDia && manutencaoCVCDiaSelecionado && (
              <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60]" onClick={() => setManutencaoCVCModalDia(false)}>
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                  {/* Cabeçalho */}
                  <div className="p-5 border-b border-slate-200 flex items-center justify-between">
                    <div>
                      <h3 className="font-bold text-slate-800 text-base">Registros do Dia</h3>
                      <p className="text-xs text-slate-500 mt-1">
                        {manutencaoCVCDiaSelecionado.data?.split('-').reverse().join('/')} — {manutencaoCVCPacienteSelecionado?.nome}
                      </p>
                    </div>
                    <button onClick={() => setManutencaoCVCModalDia(false)} className="p-1 hover:bg-slate-100 rounded-lg transition-colors">
                      <X size={20} className="text-slate-400" />
                    </button>
                  </div>

                  <div className="p-5">
                    {manutencaoCVCDiaSelecionado.temRegistro ? (
                      <>
                        {/* Manutenções do dia */}
                        {manutencaoCVCDiaSelecionado.manutencoes?.length > 0 && (
                          <div>
                            <h4 className="font-bold text-slate-700 text-xs uppercase mb-3">Manutenções do Dia</h4>
                            <div className="space-y-2">
                              {manutencaoCVCDiaSelecionado.manutencoes.map((m, i) => (
                                <div key={i} className="p-3 bg-teal-50 rounded-xl border border-teal-200">
                                  <div className="grid grid-cols-2 gap-2 text-xs">
                                    <div>
                                      <span className="font-bold text-slate-500 block">Horário</span>
                                      <span className="text-slate-800">{m.horario || 'N/I'}</span>
                                    </div>
                                    <div>
                                      <span className="font-bold text-slate-500 block">Curativo</span>
                                      <span className="text-slate-800">{m.trocaCurativo || 'N/I'}</span>
                                    </div>
                                    <div>
                                      <span className="font-bold text-slate-500 block">Dispositivo</span>
                                      <span className="text-slate-800">{m.dispositivo || 'N/I'}</span>
                                    </div>
                                    <div>
                                      <span className="font-bold text-slate-500 block">Tipo</span>
                                      <span className="font-bold text-teal-600">{m.motivo?.tipo || m.tipo || 'N/I'}</span>
                                    </div>
                                  </div>
                                </div>
                              ))}
                            </div>
                          </div>
                        )}
                      </>
                    ) : (
                      <div className="text-center py-12">
                        <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-3">
                          <X size={24} className="text-red-500" />
                        </div>
                        <p className="text-sm font-bold text-red-600">Nenhum registro neste dia</p>
                        <p className="text-xs text-slate-400 mt-1">Manutenção não realizada</p>
                      </div>
                    )}
                  </div>

                  {/* Fechar */}
                  <div className="p-4 border-t border-slate-100 text-center">
                    <button 
                      onClick={() => setManutencaoCVCModalDia(false)}
                      className="px-6 py-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-bold text-slate-600 transition-colors"
                    >
                      Fechar
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ============================================================== */}
        {/* ABA: MANUTENÇÃO SVD                                            */}
        {/* ============================================================== */}
        {abaRiscoAtiva === 'manutencaoSVD' && (
          <div className="animate-fadeIn">
            {/* CABEÇALHO */}
            <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 mb-4">
              <div className="flex items-center gap-4">
                <div>
                  <h3 className="text-lg font-black text-slate-800 flex items-center gap-2">
                    <Droplets className="text-amber-600" /> Manutenção de SVD
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Acompanhamento diário dos pacientes com Sonda Vesical de Demora — admissão, manutenções e retirada.
                  </p>
                </div>
              </div>
            </div>

            {/* LISTA DE PACIENTES */}
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
              <h4 className="font-bold text-slate-700 text-sm uppercase flex items-center gap-2 mb-4">
                <Droplets size={16} className="text-amber-500" /> Pacientes com SVD
              </h4>
              <p className="text-xs text-slate-500 mb-4">
                {manutencaoSVDPacientes.length > 0 
                  ? `${manutencaoSVDPacientes.length} paciente(s) com histórico de SVD`
                  : 'Nenhum paciente com SVD encontrado.'}
              </p>

              {manutencaoSVDPacientes.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="text-left p-2 font-bold text-slate-600">Paciente</th>
                        <th className="text-left p-2 font-bold text-slate-600">Data de Admissão</th>
                        <th className="text-left p-2 font-bold text-slate-600">Data de Saída</th>
                        <th className="text-center p-2 font-bold text-slate-600">Manutenções</th>
                        <th className="text-center p-2 font-bold text-slate-600">Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {manutencaoSVDPacientes.map((pac, idx) => (
                        <tr key={pac.id} className={`border-b border-slate-100 ${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}`}>
                          <td className="p-2 font-semibold text-slate-700">{pac.nome}</td>
                          <td className="p-2 text-slate-700">{pac.dataAdmissao?.split('-').reverse().join('/')}</td>
                          <td className="p-2 text-slate-700">{pac.dataSaida ? pac.dataSaida.split('-').reverse().join('/') : '—'}</td>
                          <td className="p-2 text-center">
                            <span className="font-bold">{pac.totalChecklists}</span>
                          </td>
                          <td className="p-2 text-center">
                            <button
                              onClick={() => {
                                const dias = gerarDiasManutencaoSVD(pac);
                                setManutencaoSVDPacienteSelecionado({ ...pac, dias });
                              }}
                              className="bg-amber-600 hover:bg-amber-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold transition-colors"
                            >
                              Ver Dias
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-center py-8 text-slate-400 italic text-xs">
                  Nenhum paciente com SVD encontrado.
                </div>
              )}
            </div>

            {/* MODAL: DIAS DO PACIENTE */}
            {manutencaoSVDPacienteSelecionado && (
              <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setManutencaoSVDPacienteSelecionado(null)}>
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl mx-4 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                  <div className="p-5 border-b border-slate-200 flex items-center justify-between">
                    <div>
                      <h3 className="font-bold text-slate-800 text-base">Acompanhamento Diário</h3>
                      <p className="text-xs text-slate-500 mt-1">
                        {manutencaoSVDPacienteSelecionado.nome}
                      </p>
                    </div>
                    <button onClick={() => setManutencaoSVDPacienteSelecionado(null)} className="p-1 hover:bg-slate-100 rounded-lg transition-colors">
                      <X size={20} className="text-slate-400" />
                    </button>
                  </div>

                  <div className="p-5 border-b border-slate-100">
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="font-bold text-slate-500 block">Data de Admissão</span>
                        <span className="text-slate-800">{manutencaoSVDPacienteSelecionado.dataAdmissao?.split('-').reverse().join('/')}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Data de Saída</span>
                        <span className="text-slate-800">{manutencaoSVDPacienteSelecionado.dataSaida ? manutencaoSVDPacienteSelecionado.dataSaida.split('-').reverse().join('/') : 'Ainda internado'}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Total de Dias</span>
                        <span className="text-slate-800">{manutencaoSVDPacienteSelecionado.dias?.length || 0} dias</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Total de Manutenções</span>
                        <span className="text-slate-800">{manutencaoSVDPacienteSelecionado.totalChecklists}</span>
                      </div>
                    </div>
                  </div>

                  <div className="p-5">
                    <h4 className="font-bold text-slate-700 text-xs uppercase mb-3">Registros Diários</h4>
                    
                    {manutencaoSVDPacienteSelecionado.dias && manutencaoSVDPacienteSelecionado.dias.length > 0 ? (
                      <div className="space-y-1.5 max-h-[50vh] overflow-y-auto">
                        {manutencaoSVDPacienteSelecionado.dias.map((dia, i) => (
                          <button
                            key={i}
                            onClick={() => abrirModalDiaManutencaoSVD(manutencaoSVDPacienteSelecionado, dia)}
                            className={`w-full flex items-center justify-between p-3 rounded-xl border-2 text-xs font-bold transition-all ${
                              dia.temRegistro
                                ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:border-emerald-400'
                                : 'border-red-200 bg-red-50 text-red-600 hover:border-red-400'
                            }`}
                          >
                            <span>{dia.data?.split('-').reverse().join('/')}</span>
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                              dia.temRegistro
                                ? 'bg-emerald-200 text-emerald-800'
                                : 'bg-red-200 text-red-800'
                            }`}>
                              {dia.temRegistro 
                                ? `${dia.manutencoes.length} ${dia.manutencoes.length === 1 ? 'manutenção' : 'manutenções'}`
                                : 'Não realizado'}
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="text-center py-6 text-slate-400 italic text-xs">
                        Nenhum dia disponível.
                      </div>
                    )}
                  </div>

                  <div className="p-4 border-t border-slate-100 text-center">
                    <button 
                      onClick={() => setManutencaoSVDPacienteSelecionado(null)}
                      className="px-6 py-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-bold text-slate-600 transition-colors"
                    >
                      Fechar
                    </button>
                  </div>
                </div>
              </div>
            )}
            {/* MODAL: DETALHES DO DIA */}
            {manutencaoSVDModalDia && manutencaoSVCDiaSelecionado && (
              <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60]" onClick={() => setManutencaoSVDModalDia(false)}>
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                  <div className="p-5 border-b border-slate-200 flex items-center justify-between">
                    <div>
                      <h3 className="font-bold text-slate-800 text-base">Registros do Dia</h3>
                      <p className="text-xs text-slate-500 mt-1">
                        {manutencaoSVCDiaSelecionado.data?.split('-').reverse().join('/')} — {manutencaoSVDPacienteSelecionado?.nome}
                      </p>
                    </div>
                    <button onClick={() => setManutencaoSVDModalDia(false)} className="p-1 hover:bg-slate-100 rounded-lg transition-colors">
                      <X size={20} className="text-slate-400" />
                    </button>
                  </div>

                  <div className="p-5">
                    {manutencaoSVCDiaSelecionado.temRegistro ? (
                      <>
                        <h4 className="font-bold text-slate-700 text-xs uppercase mb-3">Manutenções do Dia</h4>
                        <div className="space-y-2">
                          {manutencaoSVCDiaSelecionado.manutencoes.map((m, i) => (
                          <div key={i} className="p-3 bg-amber-50 rounded-xl border border-amber-200">
                            <div className="grid grid-cols-2 gap-2 text-xs">
                              <div>
                                <span className="font-bold text-slate-500 block">Horário</span>
                                <span className="text-slate-800">{m.horario || 'N/I'}</span>
                              </div>
                              <div>
                                <span className="font-bold text-slate-500 block">Unidade</span>
                                <span className="text-slate-800">{m.unidadeInserção || 'N/I'}</span>
                              </div>
                              <div>
                                <span className="font-bold text-slate-500 block">Tipo de Sonda</span>
                                <span className="text-slate-800">{m.tipoSonda || 'N/I'}</span>
                              </div>
                              <div>
                                <span className="font-bold text-slate-500 block">Itens Cumpridos</span>
                                <span className="text-slate-800">
                                  {m.itens?.cumpridos || 0}/{m.itens?.total || 0}
                                </span>
                              </div>
                            </div>

                            {/* Lista de itens da manutenção */}
                            {m.itens?.lista && m.itens.lista.length > 0 && (
                              <div className="mt-3">
                                <span className="font-bold text-slate-500 block text-[10px] mb-1.5">Itens do Checklist</span>
                                <div className="space-y-1">
                                  {m.itens.lista.map((item, j) => (
                                    <div key={j} className={`flex items-center gap-2 p-1.5 rounded-lg ${
                                      item.cumprida ? 'bg-emerald-50' : 'bg-red-50'
                                    }`}>
                                      {item.cumprida ? (
                                        <div className="w-5 h-5 rounded-full bg-emerald-500 flex items-center justify-center flex-shrink-0">
                                          <ShieldCheck size={12} className="text-white" />
                                        </div>
                                      ) : (
                                        <div className="w-5 h-5 rounded-full bg-red-400 flex items-center justify-center flex-shrink-0">
                                          <X size={12} className="text-white" />
                                        </div>
                                      )}
                                      <span className={`text-xs ${item.cumprida ? 'text-slate-700' : 'text-red-700 font-medium'}`}>
                                        {item.label || item.item || `Item ${j + 1}`}
                                      </span>
                                    </div>
                                  ))}
                                </div>
                              </div>
                            )}

                            {m.observacao && (
                              <div className="mt-2 p-2 bg-white rounded-lg border border-amber-100">
                                <span className="font-bold text-slate-500 block text-[10px]">Observações</span>
                                <span className="text-slate-700">{m.observacao}</span>
                              </div>
                            )}
                          </div>
                          ))}
                        </div>
                      </>
                    ) : (
                      <div className="text-center py-12">
                        <div className="w-16 h-16 bg-red-100 rounded-full flex items-center justify-center mx-auto mb-3">
                          <X size={24} className="text-red-500" />
                        </div>
                        <p className="text-sm font-bold text-red-600">Nenhum registro neste dia</p>
                        <p className="text-xs text-slate-400 mt-1">Manutenção não realizada</p>
                      </div>
                    )}
                  </div>

                  <div className="p-4 border-t border-slate-100 text-center">
                    <button 
                      onClick={() => setManutencaoSVDModalDia(false)}
                      className="px-6 py-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-bold text-slate-600 transition-colors"
                    >
                      Fechar
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ============================================================== */}
        {/* ABA: CHECKLIST SVD                                              */}
        {/* ============================================================== */}
        {abaRiscoAtiva === 'checklistSVD' && (
          <div className="animate-fadeIn">
            {/* CABEÇALHO COM FILTRO DE MÊS */}
            <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 mb-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-lg font-black text-slate-800 flex items-center gap-2">
                    <Droplets className="text-indigo-600" /> Checklist de Inserção SVD
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">Monitoramento de conformidade dos checklists de inserção de Sonda Vesical de Demora.</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-3 bg-slate-50 p-2 rounded-lg border border-slate-200">
                    <span className="text-xs font-bold text-slate-600 uppercase">Mês:</span>
                    <input 
                      type="month" 
                      value={mesFiltroSVD} 
                      onChange={(e) => setMesFiltroSVD(e.target.value)}
                      className="bg-white border border-slate-200 p-1.5 rounded-lg text-xs font-bold text-slate-700 outline-none focus:border-indigo-500 cursor-pointer"
                    />
                  </div>
                  <button
                    onClick={() => setModalRelatorioSVD(true)}
                    className="flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white px-3 py-2 rounded-lg text-xs font-bold transition-colors"
                  >
                    <FileText size={14} /> Relatório
                  </button>
                </div>
              </div>
            </div>

            {/* CARDS DE MÉTRICAS */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
              {/* Card 1: Acessos Realizados */}
              <div className="bg-white p-6 rounded-xl shadow-sm border border-indigo-200 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-indigo-50 rounded-full -mr-10 -mt-10"></div>
                <div className="relative">
                  <span className="text-[10px] font-bold text-indigo-600 uppercase tracking-wider flex items-center gap-1">
                    <Droplets size={14} /> Sondagens Realizadas
                  </span>
                  <div className="flex items-center gap-3 mt-3">
                    <input 
                      type="number" 
                      min="0"
                      value={acessosMesSVD !== null ? acessosMesSVD : metricasSVD.totalChecklists}
                      onChange={(e) => setAcessosMesSVD(Number(e.target.value))}
                      className="w-24 p-2 text-2xl font-black text-indigo-700 bg-indigo-50 border-2 border-indigo-200 rounded-xl outline-none focus:border-indigo-500 text-center"
                    />
                    <span className="text-xs text-slate-400 font-medium">
                      Total de sondagens<br/>no mês
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-2 italic">* Campo editável — insira o total real de sondagens do mês</p>
                </div>
              </div>

              {/* Card 2: Checklists Preenchidos */}
              <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-blue-50 rounded-full -mr-10 -mt-10"></div>
                <div className="relative">
                  <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider flex items-center gap-1">
                    <ClipboardList size={14} /> Checklists Preenchidos
                  </span>
                  <div className="text-4xl font-black text-blue-700 mt-3">
                    {metricasSVD.totalChecklists}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {metricasSVD.totalChecklists === 1 ? '1 checklist' : `${metricasSVD.totalChecklists} checklists`} registrados no mês
                  </p>
                </div>
              </div>

              {/* Card 3: 100% dos Itens */}
              <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-50 rounded-full -mr-10 -mt-10"></div>
                <div className="relative">
                  <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider flex items-center gap-1">
                    <ShieldCheck size={14} /> 100% dos Itens
                  </span>
                  <div className="flex items-end gap-3 mt-3">
                    <span className="text-4xl font-black text-emerald-700">{metricasSVD.total100Porcento}</span>
                    {metricasSVD.totalChecklists > 0 && (
                      <span className="text-lg font-bold text-emerald-500 mb-1">
                        ({Math.round((metricasSVD.total100Porcento / metricasSVD.totalChecklists) * 100)}%)
                      </span>
                    )}
                  </div>
                  <div className="mt-3 w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                    <div 
                      className="bg-emerald-500 h-2.5 rounded-full transition-all duration-500"
                      style={{ width: `${metricasSVD.totalChecklists > 0 ? (metricasSVD.total100Porcento / metricasSVD.totalChecklists) * 100 : 0}%` }}
                    ></div>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {metricasSVD.totalChecklists > 0 
                      ? `${metricasSVD.total100Porcento} de ${metricasSVD.totalChecklists} checklists cumpriram todos os critérios`
                      : 'Nenhum checklist registrado no período'}
                  </p>
                </div>
              </div>
            </div>

            {/* TAXA DE COBERTURA */}
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
              <h4 className="font-bold text-slate-700 text-sm uppercase flex items-center gap-2 mb-4">
                <BarChart2 size={16} className="text-indigo-500" /> Taxa de Cobertura (Checklists × Sondagens)
              </h4>
              <p className="text-xs text-slate-500 mb-4">Relação entre checklists preenchidos e o total de sondagens realizadas no mês.</p>
              {metricasSVD.totalChecklists > 0 && (acessosMesSVD ?? metricasSVD.totalChecklists) > 0 ? (
                <div className="space-y-2">
                  <div className="flex justify-between items-end">
                    <span className="text-xs font-bold text-slate-600">Cobertura</span>
                    <span className="text-2xl font-black text-blue-600">
                      {Math.round((metricasSVD.totalChecklists / (acessosMesSVD ?? metricasSVD.totalChecklists)) * 100)}%
                    </span>
                  </div>
                  <div className="w-full bg-slate-100 rounded-full h-5 overflow-hidden">
                    <div 
                      className="bg-gradient-to-r from-indigo-400 to-violet-500 h-5 rounded-full transition-all duration-700"
                      style={{ width: `${Math.min((metricasSVD.totalChecklists / (acessosMesSVD ?? metricasSVD.totalChecklists)) * 100, 100)}%` }}
                    ></div>
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>{metricasSVD.totalChecklists} checklists preenchidos</span>
                    <span>{(acessosMesSVD ?? metricasSVD.totalChecklists)} sondagens realizadas</span>
                  </div>
                  {(acessosMesSVD ?? metricasSVD.totalChecklists) > metricasSVD.totalChecklists && (
                    <p className="text-[10px] text-amber-600 font-bold mt-2">
                      ⚠️ {(acessosMesSVD ?? metricasSVD.totalChecklists) - metricasSVD.totalChecklists} sondagens sem checklist registrado
                    </p>
                  )}
                </div>
              ) : (
                <div className="text-center py-6 text-slate-400 italic text-xs">
                  Aguardando dados de checklists e sondagens do mês.
                </div>
              )}
            </div>

            {/* LISTA DE CHECKLISTS DO MÊS */}
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 mt-4">
              <h4 className="font-bold text-slate-700 text-sm uppercase flex items-center gap-2 mb-4">
                <ClipboardList size={16} className="text-indigo-500" /> Checklists do Mês
              </h4>
              <p className="text-xs text-slate-500 mb-4">
                {checklistsSVDDoMes.length > 0 
                  ? `${checklistsSVDDoMes.length} checklist(s) registrado(s) em ${mesFiltroSVD}`
                  : 'Nenhum checklist registrado neste mês.'}
              </p>
              {checklistsSVDDoMes.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="text-left p-2 font-bold text-slate-600">Paciente</th>
                        <th className="text-left p-2 font-bold text-slate-600">Data</th>
                        <th className="text-left p-2 font-bold text-slate-600">Horário</th>
                        <th className="text-left p-2 font-bold text-slate-600">Indicação</th>
                        <th className="text-left p-2 font-bold text-slate-600">Enfermeiro(a)</th>
                        <th className="text-center p-2 font-bold text-slate-600">Itens</th>
                        <th className="text-center p-2 font-bold text-slate-600">100%</th>
                      </tr>
                    </thead>
                    <tbody>
                      {checklistsSVDDoMes.map((c, idx) => (
                        <tr key={c.id} className={`border-b border-slate-100 hover:bg-slate-50 cursor-pointer ${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}`}
                        onClick={() => setChecklistSVDSelecionado(c)}
                        >
                          <td className="p-2 font-semibold text-slate-700">{c.paciente}</td>
                          <td className="p-2 text-slate-700">{c.data}</td>
                          <td className="p-2 text-slate-500">{c.horario}</td>
                          <td className="p-2 text-slate-700">{c.indicacao}</td>
                          <td className="p-2 text-slate-700">{c.enfermeiro}</td>
                          <td className="p-2 text-center">
                            <span className="font-bold">{c.cumpridas}/{c.total}</span>
                          </td>
                          <td className="p-2 text-center">
                            {c.todasCumpridas ? (
                              <span className="inline-flex items-center gap-1 text-emerald-600 font-bold">
                                <ShieldCheck size={14} /> Sim
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-red-500 font-bold">
                                <X size={14} /> Não
                              </span>
                            )}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-center py-8 text-slate-400 italic text-xs">
                  Nenhum checklist de SVD registrado neste período.
                </div>
              )}
            </div>

            {/* MODAL DE DETALHES DO CHECKLIST SVD */}
            {checklistSVDSelecionado && (
              <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setChecklistSVDSelecionado(null)}>
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                  {/* Cabeçalho */}
                  <div className="p-5 border-b border-slate-200 flex items-center justify-between">
                    <div>
                      <h3 className="font-bold text-slate-800 text-base">Checklist de Inserção SVD</h3>
                      <p className="text-xs text-slate-500 mt-1">
                        {checklistSVDSelecionado.paciente} — {checklistSVDSelecionado.leito}
                      </p>
                    </div>
                    <button onClick={() => setChecklistSVDSelecionado(null)} className="p-1 hover:bg-slate-100 rounded-lg transition-colors">
                      <X size={20} className="text-slate-400" />
                    </button>
                  </div>
                  {/* Informações gerais */}
                  <div className="p-5 border-b border-slate-100">
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="font-bold text-slate-500 block">Data / Horário</span>
                        <span className="text-slate-800">{checklistSVDSelecionado.data} {checklistSVDSelecionado.horario}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Enfermeiro(a) Responsável</span>
                        <span className="text-slate-800">{checklistSVDSelecionado.enfermeiro}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Indicação</span>
                        <span className="text-slate-800">{checklistSVDSelecionado.indicacao || 'N/I'}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Gênero (tipo de sonda)</span>
                        <span className="text-slate-800">{checklistSVDSelecionado.genero || 'N/I'}</span>
                      </div>
                      {checklistSVDSelecionado.justificativa && (
                        <div className="col-span-2">
                          <span className="font-bold text-slate-500 block">Justificativa</span>
                          <span className="text-slate-800">{checklistSVDSelecionado.justificativa}</span>
                        </div>
                      )}
                    </div>
                  </div>
                  {/* Lista de itens */}
                  <div className="p-5">
                    <div className="flex items-center justify-between mb-3">
                      <h4 className="font-bold text-slate-700 text-xs uppercase">Itens do Procedimento</h4>
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                        checklistSVDSelecionado.todasCumpridas 
                          ? 'bg-emerald-100 text-emerald-700' 
                          : 'bg-red-100 text-red-700'
                      }`}>
                        {checklistSVDSelecionado.cumpridas}/{checklistSVDSelecionado.total}
                      </span>
                    </div>
                    {checklistSVDSelecionado.itens && checklistSVDSelecionado.itens.length > 0 ? (
                      <div className="space-y-2">
                        {checklistSVDSelecionado.itens.map((item, i) => (
                          <div key={i} className={`flex items-center gap-3 p-2.5 rounded-lg ${
                            item.cumprida ? 'bg-emerald-50' : 'bg-red-50'
                          }`}>
                            {item.cumprida ? (
                              <div className="w-6 h-6 rounded-full bg-emerald-500 flex items-center justify-center flex-shrink-0">
                                <ShieldCheck size={14} className="text-white" />
                              </div>
                            ) : (
                              <div className="w-6 h-6 rounded-full bg-red-400 flex items-center justify-center flex-shrink-0">
                                <X size={14} className="text-white" />
                              </div>
                            )}
                            <span className={`text-sm ${item.cumprida ? 'text-slate-700' : 'text-red-700 font-medium'}`}>
                              {item.label || item.key || `Item ${i + 1}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-500 leading-relaxed">
                        {checklistSVDSelecionado.resumo || 'Nenhum item disponível.'}
                      </div>
                    )}
                    {checklistSVDSelecionado.observacao && (
                      <div className="mt-4 p-3 bg-amber-50 rounded-lg border border-amber-200">
                        <span className="text-xs font-bold text-amber-700 block mb-1">📝 Observações</span>
                        <span className="text-xs text-amber-800">{checklistSVDSelecionado.observacao}</span>
                      </div>
                    )}
                  </div>
                  {/* Fechar */}
                  <div className="p-4 border-t border-slate-100 text-center">
                    <button 
                      onClick={() => setChecklistSVDSelecionado(null)}
                      className="px-6 py-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-bold text-slate-600 transition-colors"
                    >
                      Fechar
                    </button>
                  </div>
                </div>
              </div>
            )}

            {/* Modal de Relatório SVD */}
            {modalRelatorioSVD && (
              <div className="fixed inset-0 z-[9999] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
                <div className="bg-white w-full max-w-4xl h-[90vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-slideUp">
                  <div className="p-4 bg-slate-800 text-white flex justify-between items-center shrink-0">
                    <h2 className="font-bold flex items-center gap-2">
                      <FileText size={20} /> Relatório de Checklists SVD
                    </h2>
                    <div className="flex gap-2">
                      <button 
                        onClick={() => imprimirRelatorioSVD(checklistsSVDDoMes, mesFiltroSVD, metricasSVD, acessosMesSVD ?? metricasSVD.totalChecklists)}
                        className="bg-emerald-600 hover:bg-emerald-700 px-4 py-2 rounded text-sm font-bold transition-colors"
                      >
                        Imprimir / Salvar PDF
                      </button>
                      <button 
                        onClick={() => setModalRelatorioSVD(false)} 
                        className="bg-red-600 hover:bg-red-700 px-4 py-2 rounded text-sm font-bold transition-colors"
                      >
                        Fechar
                      </button>
                    </div>
                  </div>
                  <div className="flex-1 overflow-auto bg-white p-8">
                    <RelatorioChecklistSVD 
                      checklists={checklistsSVDDoMes}
                      mesAno={mesFiltroSVD}
                      metricas={metricasSVD}
                      acessosMes={acessosMesSVD ?? metricasSVD.totalChecklists}
                    />
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ============================================================== */}
        {/* ABA: CHECKLIST IOT                                              */}
        {/* ============================================================== */}
        {abaRiscoAtiva === 'checklistIOT' && (
          <div className="animate-fadeIn">
            {/* CABEÇALHO COM FILTRO DE MÊS */}
            <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 mb-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-lg font-black text-slate-800 flex items-center gap-2">
                    <Stethoscope className="text-rose-600" /> Checklist de IOT
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">Monitoramento de conformidade dos checklists de Intubação Orotraqueal — Prevenção de PAV.</p>
                </div>
                <div className="flex items-center gap-2">
                  <div className="flex items-center gap-3 bg-slate-50 p-2 rounded-lg border border-slate-200">
                    <span className="text-xs font-bold text-slate-600 uppercase">Mês:</span>
                    <input 
                      type="month" 
                      value={mesFiltroIOT} 
                      onChange={(e) => setMesFiltroIOT(e.target.value)}
                      className="bg-white border border-slate-200 p-1.5 rounded-lg text-xs font-bold text-slate-700 outline-none focus:border-rose-500 cursor-pointer"
                    />
                  </div>
                  <button
                    onClick={() => setModalRelatorioIOT(true)}
                    className="flex items-center gap-1.5 bg-rose-600 hover:bg-rose-700 text-white px-3 py-2 rounded-lg text-xs font-bold transition-colors"
                  >
                    <FileText size={14} /> Relatório
                  </button>
                </div>
              </div>
            </div>
            {/* CARDS DE MÉTRICAS */}
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4 mb-4">
              {/* Card 1: Intubações Realizadas (Editável Manualmente) */}
              <div className="bg-white p-6 rounded-xl shadow-sm border border-rose-200 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-rose-50 rounded-full -mr-10 -mt-10"></div>
                <div className="relative">
                  <span className="text-[10px] font-bold text-rose-600 uppercase tracking-wider flex items-center gap-1">
                    <Stethoscope size={14} /> Intubações Realizadas
                  </span>
                  <div className="flex items-center gap-3 mt-3">
                    <input 
                      type="number" 
                      min="0"
                      value={acessosMesIOT !== null ? acessosMesIOT : metricasIOT.totalChecklists}
                      onChange={(e) => setAcessosMesIOT(Number(e.target.value))}
                      className="w-24 p-2 text-2xl font-black text-rose-700 bg-rose-50 border-2 border-rose-200 rounded-xl outline-none focus:border-rose-500 text-center"
                    />
                    <span className="text-xs text-slate-400 font-medium">
                      Total de intubações<br/>no mês
                    </span>
                  </div>
                  <p className="text-[10px] text-slate-400 mt-2 italic">* Campo editável — insira o total real de intubações do mês</p>
                </div>
              </div>
              {/* Card 2: Checklists Preenchidos (Automático) */}
              <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-blue-50 rounded-full -mr-10 -mt-10"></div>
                <div className="relative">
                  <span className="text-[10px] font-bold text-blue-600 uppercase tracking-wider flex items-center gap-1">
                    <ClipboardList size={14} /> Checklists Preenchidos
                  </span>
                  <div className="text-4xl font-black text-blue-700 mt-3">
                    {metricasIOT.totalChecklists}
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {metricasIOT.totalChecklists === 1 ? '1 checklist' : `${metricasIOT.totalChecklists} checklists`} registrados no mês
                  </p>
                </div>
              </div>
              {/* Card 3: 100% de Conformidade (Automático) */}
              <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 relative overflow-hidden">
                <div className="absolute top-0 right-0 w-32 h-32 bg-emerald-50 rounded-full -mr-10 -mt-10"></div>
                <div className="relative">
                  <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider flex items-center gap-1">
                    <ShieldCheck size={14} /> 100% de Conformidade
                  </span>
                  <div className="flex items-end gap-3 mt-3">
                    <span className="text-4xl font-black text-emerald-700">{metricasIOT.total100Porcento}</span>
                    {metricasIOT.totalChecklists > 0 && (
                      <span className="text-lg font-bold text-emerald-500 mb-1">
                        ({Math.round((metricasIOT.total100Porcento / metricasIOT.totalChecklists) * 100)}%)
                      </span>
                    )}
                  </div>
                  <div className="mt-3 w-full bg-slate-100 rounded-full h-2.5 overflow-hidden">
                    <div 
                      className="bg-emerald-500 h-2.5 rounded-full transition-all duration-500"
                      style={{ width: `${metricasIOT.totalChecklists > 0 ? (metricasIOT.total100Porcento / metricasIOT.totalChecklists) * 100 : 0}%` }}
                    ></div>
                  </div>
                  <p className="text-xs text-slate-500 mt-1">
                    {metricasIOT.totalChecklists > 0 
                      ? `${metricasIOT.total100Porcento} de ${metricasIOT.totalChecklists} checklists cumpriram todos os critérios`
                      : 'Nenhum checklist registrado no período'}
                  </p>
                </div>
              </div>
            </div>
            {/* TAXA DE COBERTURA */}
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
              <h4 className="font-bold text-slate-700 text-sm uppercase flex items-center gap-2 mb-4">
                <BarChart2 size={16} className="text-rose-500" /> Taxa de Cobertura (Checklists × Intubações)
              </h4>
              <p className="text-xs text-slate-500 mb-4">Relação entre checklists preenchidos e o total de intubações realizadas no mês.</p>
              {metricasIOT.totalChecklists > 0 && (acessosMesIOT ?? metricasIOT.totalChecklists) > 0 ? (
                <div className="space-y-2">
                  <div className="flex justify-between items-end">
                    <span className="text-xs font-bold text-slate-600">Cobertura</span>
                    <span className="text-2xl font-black text-blue-600">
                      {Math.round((metricasIOT.totalChecklists / (acessosMesIOT ?? metricasIOT.totalChecklists)) * 100)}%
                    </span>
                  </div>
                  <div className="w-full bg-slate-100 rounded-full h-5 overflow-hidden">
                    <div 
                      className="bg-gradient-to-r from-blue-400 to-indigo-500 h-5 rounded-full transition-all duration-700"
                      style={{ width: `${Math.min((metricasIOT.totalChecklists / (acessosMesIOT ?? metricasIOT.totalChecklists)) * 100, 100)}%` }}
                    ></div>
                  </div>
                  <div className="flex justify-between text-[10px] text-slate-400">
                    <span>{metricasIOT.totalChecklists} checklists preenchidos</span>
                    <span>{(acessosMesIOT ?? metricasIOT.totalChecklists)} intubações realizadas</span>
                  </div>
                  {(acessosMesIOT ?? metricasIOT.totalChecklists) > metricasIOT.totalChecklists && (
                    <p className="text-[10px] text-amber-600 font-bold mt-2">
                      ⚠️ {(acessosMesIOT ?? metricasIOT.totalChecklists) - metricasIOT.totalChecklists} intubações sem checklist registrado
                    </p>
                  )}
                </div>
              ) : (
                <div className="text-center py-6 text-slate-400 italic text-xs">
                  Aguardando dados de checklists e intubações do mês.
                </div>
              )}
            </div>
            {/* LISTA DE CHECKLISTS DO MÊS */}
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200 mt-4">
              <h4 className="font-bold text-slate-700 text-sm uppercase flex items-center gap-2 mb-4">
                <ClipboardList size={16} className="text-rose-500" /> Checklists do Mês
              </h4>
              <p className="text-xs text-slate-500 mb-4">
                {checklistsIOTDoMes.length > 0 
                  ? `${checklistsIOTDoMes.length} checklist(s) registrado(s) em ${mesFiltroIOT}`
                  : 'Nenhum checklist registrado neste mês.'}
              </p>
              {checklistsIOTDoMes.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="text-left p-2 font-bold text-slate-600">Paciente</th>
                        <th className="text-left p-2 font-bold text-slate-600">Data</th>
                        <th className="text-left p-2 font-bold text-slate-600">Horário</th>
                        <th className="text-left p-2 font-bold text-slate-600">Local</th>
                        <th className="text-left p-2 font-bold text-slate-600">Tentativa</th>
                        <th className="text-left p-2 font-bold text-slate-600">Médico</th>
                        <th className="text-center p-2 font-bold text-slate-600">Conformidade</th>
                        <th className="text-center p-2 font-bold text-slate-600">100%</th>
                        <th className="text-center p-2 font-bold text-slate-600">Reintub. &lt;48h</th>
                      </tr>
                    </thead>
                    <tbody>
                      {checklistsIOTDoMes.map((c, idx) => (
                        <tr key={c.id} className={`border-b border-slate-100 hover:bg-slate-50 ${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}`}
                        onClick={() => setChecklistIOTSelecionado(c)}
                        >
                          <td className="p-2 font-semibold text-slate-700">{c.paciente}</td>
                          <td className="p-2 text-slate-700">{c.data}</td>
                          <td className="p-2 text-slate-500">{c.horario}</td>
                          <td className="p-2 text-slate-500">{c.localInsercao}</td>
                          <td className="p-2 text-slate-500">{c.tentativa}</td>
                          <td className="p-2 text-slate-700">{c.medico}</td>
                          <td className="p-2 text-center">
                            <span className="font-bold">{c.cumpridas}/{c.total}</span>
                          </td>
                          <td className="p-2 text-center">
                            {c.todasCumpridas ? (
                              <span className="inline-flex items-center gap-1 text-emerald-600 font-bold">
                                <ShieldCheck size={14} /> Sim
                              </span>
                            ) : (
                              <span className="inline-flex items-center gap-1 text-red-500 font-bold">
                                <X size={14} /> Não
                              </span>
                            )}
                          </td>
                          <td className="p-2 text-center">
                            {c.reintubacao48h ? (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-red-100 text-red-700">Sim</span>
                            ) : (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">Não</span>
                            )}
                          </td>
                          <td className="p-2 text-center">
                            {c.vni ? (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-violet-100 text-violet-700">Sim</span>
                            ) : (
                              <span className="text-[10px] font-bold px-2 py-0.5 rounded-full bg-slate-100 text-slate-500">Não</span>
                            )}
                          </td>                          
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-center py-8 text-slate-400 italic text-xs">
                  Nenhum checklist de IOT registrado neste período.
                </div>
              )}
            {/* MODAL DE DETALHES DO CHECKLIST */}
            {checklistIOTSelecionado && (
              <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setChecklistIOTSelecionado(null)}>
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg mx-4 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                  {/* Cabeçalho */}
                  <div className="p-5 border-b border-slate-200 flex items-center justify-between">
                    <div>
                      <h3 className="font-bold text-slate-800 text-base">Checklist de IOT</h3>
                      <p className="text-xs text-slate-500 mt-1">
                        {checklistIOTSelecionado.paciente} — {checklistIOTSelecionado.leito}
                      </p>
                    </div>
                    <button onClick={() => setChecklistIOTSelecionado(null)} className="p-1 hover:bg-slate-100 rounded-lg transition-colors">
                      <X size={20} className="text-slate-400" />
                    </button>
                  </div>
                  {/* Informações gerais */}
                  <div className="p-5 border-b border-slate-100">
                    <div className="grid grid-cols-2 gap-3 text-xs">
                      <div>
                        <span className="font-bold text-slate-500 block">Data / Horário</span>
                        <span className="text-slate-800">{checklistIOTSelecionado.data} {checklistIOTSelecionado.horario}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Médico Responsável</span>
                        <span className="text-slate-800">{checklistIOTSelecionado.medico}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Local de Inserção</span>
                        <span className="text-slate-800">{checklistIOTSelecionado.localInsercao || 'N/I'}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Tentativa</span>
                        <span className="text-slate-800">{checklistIOTSelecionado.tentativa || 'N/I'}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Condição</span>
                        <span className="text-slate-800">{checklistIOTSelecionado.condicao || 'N/I'}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Nº do Tubo</span>
                        <span className="text-slate-800">{checklistIOTSelecionado.numeroTubo || 'N/I'}</span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">Reintubação &lt;48h</span>
                        <span className={checklistIOTSelecionado.reintubacao48h ? 'text-red-600 font-bold' : 'text-slate-800'}>
                          {checklistIOTSelecionado.reintubacao48h ? 'Sim' : 'Não'}
                        </span>
                      </div>
                      <div>
                        <span className="font-bold text-slate-500 block">VNI realizado/considerado</span>
                        <span className={checklistIOTSelecionado.vni ? 'text-violet-600 font-bold' : 'text-slate-800'}>
                          {checklistIOTSelecionado.vni ? 'Sim' : 'Não'}
                        </span>
                      </div>                      
                      {checklistIOTSelecionado.auditor && (
                        <div className="col-span-2">
                          <span className="font-bold text-slate-500 block">Auditor do Checklist</span>
                          <span className="text-slate-800">{checklistIOTSelecionado.auditor}</span>
                        </div>
                      )}
                    </div>
                  </div>
                  {/* Lista de itens de conformidade */}
                  <div className="p-5">
                    <div className="flex items-center justify-between mb-3">
                      <h4 className="font-bold text-slate-700 text-xs uppercase">Itens de Conformidade</h4>
                      <span className={`text-xs font-bold px-2 py-0.5 rounded-full ${
                        checklistIOTSelecionado.todasCumpridas 
                          ? 'bg-emerald-100 text-emerald-700' 
                          : 'bg-red-100 text-red-700'
                      }`}>
                        {checklistIOTSelecionado.cumpridas}/{checklistIOTSelecionado.total}
                      </span>
                    </div>
                    {checklistIOTSelecionado.itens && checklistIOTSelecionado.itens.length > 0 ? (
                      <div className="space-y-2">
                        {checklistIOTSelecionado.itens.map((item, i) => (
                          <div key={i} className={`flex items-center gap-3 p-2.5 rounded-lg ${
                            item.cumprida ? 'bg-emerald-50' : 'bg-red-50'
                          }`}>
                            {item.cumprida ? (
                              <div className="w-6 h-6 rounded-full bg-emerald-500 flex items-center justify-center flex-shrink-0">
                                <ShieldCheck size={14} className="text-white" />
                              </div>
                            ) : (
                              <div className="w-6 h-6 rounded-full bg-red-400 flex items-center justify-center flex-shrink-0">
                                <X size={14} className="text-white" />
                              </div>
                            )}
                            <span className={`text-sm ${item.cumprida ? 'text-slate-700' : 'text-red-700 font-medium'}`}>
                              {item.label || item.key || `Item ${i + 1}`}
                            </span>
                          </div>
                        ))}
                      </div>
                    ) : (
                      <div className="text-xs text-slate-500 leading-relaxed">
                        {checklistIOTSelecionado.resumo || 'Nenhum item disponível.'}
                      </div>
                    )}
                    {checklistIOTSelecionado.informacoesAdicionais && (
                      <div className="mt-4 p-3 bg-slate-50 rounded-lg border border-slate-200">
                        <span className="text-xs font-bold text-slate-600 block mb-1">📝 Informações Adicionais</span>
                        <span className="text-xs text-slate-700">{checklistIOTSelecionado.informacoesAdicionais}</span>
                      </div>
                    )}
                  </div>
                  {/* Fechar */}
                  <div className="p-4 border-t border-slate-100 text-center">
                    <button 
                      onClick={() => setChecklistIOTSelecionado(null)}
                      className="px-6 py-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-bold text-slate-600 transition-colors"
                    >
                      Fechar
                    </button>
                  </div>
                </div>
              </div>
            )}
            {/* Modal de Relatório IOT */}
            {modalRelatorioIOT && (
              <div className="fixed inset-0 z-[9999] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
                <div className="bg-white w-full max-w-4xl h-[90vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-slideUp">
                  <div className="p-4 bg-slate-800 text-white flex justify-between items-center shrink-0">
                    <h2 className="font-bold flex items-center gap-2">
                      <FileText size={20} /> Relatório de Checklists IOT
                    </h2>
                    <div className="flex gap-2">
                        <button 
                          onClick={() => imprimirRelatorioIOT(checklistsIOTDoMes, mesFiltroIOT, metricasIOT, acessosMesIOT ?? metricasIOT.totalChecklists)}
                          className="bg-emerald-600 hover:bg-emerald-700 px-4 py-2 rounded text-sm font-bold transition-colors"
                        >
                          Imprimir / Salvar PDF
                        </button>
                      <button 
                        onClick={() => setModalRelatorioIOT(false)} 
                        className="bg-red-600 hover:bg-red-700 px-4 py-2 rounded text-sm font-bold transition-colors"
                      >
                        Fechar
                      </button>
                    </div>
                  </div>
                  <div className="flex-1 overflow-auto bg-white p-8">
                    <RelatorioChecklistIOT 
                      checklists={checklistsIOTDoMes}
                      mesAno={mesFiltroIOT}
                      metricas={metricasIOT}
                      acessosMes={acessosMesIOT ?? metricasIOT.totalChecklists}
                    />
                  </div>
                </div>
              </div>
            )}            
            </div>            
          </div>
        )}        

        {/* ============================================================== */}
        {/* ABA: CARRINHO EMG                                               */}
        {/* ============================================================== */}
        {abaRiscoAtiva === 'carrinhoEMG' && (
          <div className="animate-fadeIn">
            {/* CABEÇALHO */}
            <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 mb-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-lg font-black text-slate-800 flex items-center gap-2">
                    <Ambulance className="text-amber-600" /> Check-list Carrinho de Emergência
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">Monitoramento da verificação diária do carrinho de emergência da UTI.</p>
                </div>
                <div className="flex items-center gap-3 bg-slate-50 p-2 rounded-lg border border-slate-200">
                  <span className="text-xs font-bold text-slate-600 uppercase">Mês:</span>
                  <input 
                    type="month" 
                    value={mesFiltroCarrinhoEMG} 
                    onChange={(e) => setMesFiltroCarrinhoEMG(e.target.value)}
                    className="bg-white border border-slate-200 p-1.5 rounded-lg text-xs font-bold text-slate-700 outline-none focus:border-amber-500 cursor-pointer"
                  />
                  <button
                    onClick={gerarRelatorioMensalCarrinho}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-amber-600 hover:bg-amber-700 text-white font-bold text-xs rounded-lg transition-colors"
                  >
                    <FileText size={14} /> Relatório Mensal
                  </button>
                </div>
              </div>
            </div>

            {/* KPIs */}
            <div className="grid grid-cols-3 gap-4 mb-4">
              <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Dias com checklist</span>
                <div className="text-2xl font-black text-emerald-600 mt-1">{listaCarrinhoEMG.filter((v,i,a) => a.findIndex(r => r.data === v.data) === i).length}</div>
              </div>
              <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Total verificações</span>
                <div className="text-2xl font-black text-amber-600 mt-1">{listaCarrinhoEMG.length}</div>
              </div>
              <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Dias no mês</span>
                <div className="text-2xl font-black text-slate-600 mt-1">
                  {new Date(Number(mesFiltroCarrinhoEMG.split('-')[0]), Number(mesFiltroCarrinhoEMG.split('-')[1]), 0).getDate()}
                </div>
              </div>
            </div>

            {/* CALENDÁRIO */}
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
              {loadingCarrinhoEMG ? (
                <div className="text-center py-12 text-slate-400">
                  <span className="animate-spin inline-block">⏳</span> Carregando...
                </div>
              ) : (
                <>
                  {/* Legenda */}
                  <div className="flex items-center gap-4 mb-4 text-xs">
                    <div className="flex items-center gap-1.5">
                      <div className="w-3 h-3 rounded bg-emerald-100 border border-emerald-300"></div>
                      <span className="text-slate-500 font-medium">2 verificações</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="w-3 h-3 rounded bg-amber-100 border border-amber-300"></div>
                      <span className="text-slate-500 font-medium">1 verificação</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="w-3 h-3 rounded bg-red-100 border border-red-200"></div>
                      <span className="text-slate-500 font-medium">Não realizado</span>
                    </div>
                  </div>

                  {/* Grid do Calendário */}
                  <div className="grid grid-cols-7 gap-1.5">
                    {/* Cabeçalho dos dias da semana */}
                    {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(d => (
                      <div key={d} className="text-center text-[10px] font-bold text-slate-400 uppercase py-2">{d}</div>
                    ))}

                    {/* Dias em branco antes do dia 1 */}
                    {(() => {
                      const [ano, mes] = mesFiltroCarrinhoEMG.split('-').map(Number);
                      const primeiroDiaSemana = new Date(ano, mes - 1, 1).getDay();
                      return Array.from({ length: primeiroDiaSemana }, (_, i) => (
                        <div key={`blank-${i}`} />
                      ));
                    })()}

                    {/* Dias do mês */}
                    {(() => {
                      const [ano, mes] = mesFiltroCarrinhoEMG.split('-').map(Number);
                      const diasNoMes = new Date(ano, mes, 0).getDate();
                      
                      return Array.from({ length: diasNoMes }, (_, i) => {
                        const dia = i + 1;
                        const diaStr = `${mesFiltroCarrinhoEMG}-${String(dia).padStart(2, '0')}`;
                        const registrosHoje = listaCarrinhoEMG.filter(r => r.data === diaStr);
                        const qtd = registrosHoje.length;
                        const isFuture = new Date(diaStr) > new Date();

                        // Função que avalia se UM registro está tudo OK
                        const todosItensOk = (reg) => {
                          const itens = [
                            reg.laringoscopio,
                            reg.cardioversor,
                            reg.gelCondutor,
                            reg.tabua
                          ];
                          // Se algum campo não está preenchido, considera como não ok
                          return itens.every(item => item === 'Funcionante' || item === 'Sim');
                        };

                        // Determina a cor de cada pontinho individualmente
                        const coresPontinhos = registrosHoje.map(reg =>
                          todosItensOk(reg) ? 'bg-emerald-500' : 'bg-amber-500'
                        );

                        // Define fundo do quadrado baseado na quantidade
                        let bgColor, textColor, podeClicar;

                        if (qtd === 2) {
                          bgColor = 'bg-emerald-50 border-emerald-300 hover:bg-emerald-100';
                          textColor = 'text-emerald-700';
                          podeClicar = true;
                        } else if (qtd === 1) {
                          bgColor = 'bg-amber-50 border-amber-300 hover:bg-amber-100';
                          textColor = 'text-amber-700';
                          podeClicar = true;
                        } else if (isFuture) {
                          bgColor = 'bg-white border-slate-100';
                          textColor = 'text-slate-200';
                          podeClicar = false;
                        } else {
                          bgColor = 'bg-red-50 border-red-200';
                          textColor = 'text-red-400';
                          podeClicar = false;
                        }

                        return (
                          <button
                            key={dia}
                            onClick={() => {
                              if (podeClicar) {
                                setModalDetalheCarrinho({ isOpen: true, dia: diaStr, registros: registrosHoje });
                              }
                            }}
                            disabled={!podeClicar}
                            className={`aspect-square rounded-xl border-2 flex flex-col items-center justify-center transition-all ${bgColor} ${podeClicar ? 'cursor-pointer' : 'cursor-default'}`}
                          >
                            <span className={`text-sm font-black ${textColor}`}>
                              {dia}
                            </span>
                            {/* Pontinhos baseados na quantidade + conteúdo */}
                            {qtd > 0 && (
                              <div className="flex gap-0.5 mt-0.5">
                                {coresPontinhos.map((cor, idx) => (
                                  <div key={idx} className={`w-1.5 h-1.5 rounded-full ${cor}`}></div>
                                ))}
                              </div>
                            )}
                          </button>
                        );
                      });
                    })()}
                  </div>

                  {/* Mensagem vazia */}
                  {listaCarrinhoEMG.length === 0 && (
                    <div className="text-center py-6 text-slate-400 italic text-xs mt-4 border-t border-slate-100 pt-4">
                      <Ambulance size={24} className="mx-auto mb-1 text-slate-300" />
                      Nenhuma verificação registrada neste mês.
                    </div>
                  )}
                </>
              )}
            </div>

            {/* MODAL: RELATÓRIO MENSAL CARRINHO DE EMERGÊNCIA */}
            {modalRelatorioCarrinho.isOpen && (
              <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
                <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden border-4 border-amber-500/20 animate-fade-in">
                  <div className="bg-amber-600 p-5 text-white flex justify-between items-center shrink-0">
                    <div className="flex items-center gap-3">
                      <div className="bg-white/20 p-2 rounded-full"><FileText size={20} /></div>
                      <h2 className="text-lg font-black">Relatório Mensal</h2>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={imprimirRelatorioCarrinho} className="bg-emerald-600 hover:bg-emerald-700 px-4 py-2 rounded-xl text-sm font-bold transition-colors">
                        Imprimir / PDF
                      </button>
                      <button onClick={() => setModalRelatorioCarrinho({ ...modalRelatorioCarrinho, isOpen: false })} className="bg-red-600 hover:bg-red-700 px-4 py-2 rounded-xl text-sm font-bold transition-colors">Fechar</button>
                    </div>
                  </div>
                  <div className="p-6 bg-slate-50 max-h-[70vh] overflow-y-auto">
                    <pre className="text-sm text-slate-700 font-mono whitespace-pre-wrap leading-relaxed">
                      {modalRelatorioCarrinho.texto}
                    </pre>
                  </div>
                </div>
              </div>
            )}

          </div>
        )}

        {/*  */}
        {/* ABA: GELADEIRA                                                */}
        {/*  */}
        {abaRiscoAtiva === 'geladeira' && (
          <div className="animate-fadeIn">
            {/* CABEÇALHO */}
            <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 mb-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <h3 className="text-lg font-black text-slate-800 flex items-center gap-2">
                    <Refrigerator className="text-sky-600" /> Check-list Geladeira
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">Monitoramento da verificação diária da temperatura da geladeira da UTI.</p>
                </div>
                <div className="flex items-center gap-3 bg-slate-50 p-2 rounded-lg border border-slate-200">
                  <span className="text-xs font-bold text-slate-600 uppercase">Mês:</span>
                  <input 
                    type="month" 
                    value={mesFiltroGeladeira} 
                    onChange={(e) => setMesFiltroGeladeira(e.target.value)}
                    className="bg-white border border-slate-200 p-1.5 rounded-lg text-xs font-bold text-slate-700 outline-none focus:border-sky-500 cursor-pointer"
                  />
                  <button
                    onClick={gerarRelatorioMensalGeladeira}
                    className="flex items-center gap-1.5 px-3 py-1.5 bg-sky-600 hover:bg-sky-700 text-white font-bold text-xs rounded-lg transition-colors"
                  >
                    <FileText size={14} /> Relatório Mensal
                  </button>
                </div>
              </div>
            </div>

            {/* KPIs */}
            <div className="grid grid-cols-3 gap-4 mb-4">
              <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Dias com verificação</span>
                <div className="text-2xl font-black text-emerald-600 mt-1">{listaGeladeira.filter((v,i,a) => a.findIndex(r => r.data === v.data) === i).length}</div>
              </div>
              <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Total verificações</span>
                <div className="text-2xl font-black text-sky-600 mt-1">{listaGeladeira.length}</div>
              </div>
              <div className="bg-white p-4 rounded-xl shadow-sm border border-slate-200">
                <span className="text-[10px] font-bold text-slate-400 uppercase">Dias no mês</span>
                <div className="text-2xl font-black text-slate-600 mt-1">
                  {new Date(Number(mesFiltroGeladeira.split('-')[0]), Number(mesFiltroGeladeira.split('-')[1]), 0).getDate()}
                </div>
              </div>
            </div>

            {/* CALENDÁRIO */}
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
              {loadingGeladeira ? (
                <div className="text-center py-12 text-slate-400">
                  <span className="animate-spin inline-block">⏳</span> Carregando...
                </div>
              ) : (
                <>
                  {/* Legenda */}
                  <div className="flex items-center gap-4 mb-4 text-xs">
                    <div className="flex items-center gap-1.5">
                      <div className="w-3 h-3 rounded bg-emerald-100 border border-emerald-300"></div>
                      <span className="text-slate-500 font-medium">2+ verificações</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="w-3 h-3 rounded bg-amber-100 border border-amber-300"></div>
                      <span className="text-slate-500 font-medium">1 verificação</span>
                    </div>
                    <div className="flex items-center gap-1.5">
                      <div className="w-3 h-3 rounded bg-red-100 border border-red-200"></div>
                      <span className="text-slate-500 font-medium">Não realizado</span>
                    </div>
                  </div>

                  {/* Grid do Calendário */}
                  <div className="grid grid-cols-7 gap-1.5">
                    {['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'].map(d => (
                      <div key={d} className="text-center text-[10px] font-bold text-slate-400 uppercase py-2">{d}</div>
                    ))}
                    {(() => {
                      const [ano, mes] = mesFiltroGeladeira.split('-').map(Number);
                      const primeiroDiaSemana = new Date(ano, mes - 1, 1).getDay();
                      return Array.from({ length: primeiroDiaSemana }, (_, i) => (
                        <div key={`blank-${i}`} />
                      ));
                    })()}
                    {(() => {
                      const [ano, mes] = mesFiltroGeladeira.split('-').map(Number);
                      const diasNoMes = new Date(ano, mes, 0).getDate();
                      return Array.from({ length: diasNoMes }, (_, i) => {
                        const dia = i + 1;
                        const diaStr = `${mesFiltroGeladeira}-${String(dia).padStart(2, '0')}`;
                        const registrosHoje = listaGeladeira.filter(r => r.data === diaStr);
                        const qtd = registrosHoje.length;
                        const isFuture = new Date(diaStr) > new Date();
                        // Temperatura OK = entre 2°C e 8°C
                        const tempOk = (reg) => {
                          const t = parseFloat(reg.temperatura);
                          return !isNaN(t) && t >= 2 && t <= 8;
                        };
                        const coresPontinhos = registrosHoje.map(reg =>
                          tempOk(reg) ? 'bg-emerald-500' : 'bg-red-500'
                        );
                        let bgColor, textColor, podeClicar;
                        if (qtd >= 2) {
                          bgColor = 'bg-emerald-50 border-emerald-300 hover:bg-emerald-100';
                          textColor = 'text-emerald-700';
                          podeClicar = true;
                        } else if (qtd === 1) {
                          bgColor = 'bg-amber-50 border-amber-300 hover:bg-amber-100';
                          textColor = 'text-amber-700';
                          podeClicar = true;
                        } else if (isFuture) {
                          bgColor = 'bg-white border-slate-100';
                          textColor = 'text-slate-200';
                          podeClicar = false;
                        } else {
                          bgColor = 'bg-red-50 border-red-200';
                          textColor = 'text-red-400';
                          podeClicar = false;
                        }
                        return (
                          <button
                            key={dia}
                            onClick={() => {
                              if (podeClicar) {
                                setModalDetalheGeladeira({ isOpen: true, dia: diaStr, registros: registrosHoje });
                              }
                            }}
                            disabled={!podeClicar}
                            className={`aspect-square rounded-xl border-2 flex flex-col items-center justify-center transition-all ${bgColor} ${podeClicar ? 'cursor-pointer' : 'cursor-default'}`}
                          >
                            <span className={`text-sm font-black ${textColor}`}>{dia}</span>
                            {qtd > 0 && (
                              <div className="flex gap-0.5 mt-0.5">
                                {coresPontinhos.map((cor, idx) => (
                                  <div key={idx} className={`w-1.5 h-1.5 rounded-full ${cor}`}></div>
                                ))}
                              </div>
                            )}
                          </button>
                        );
                      });
                    })()}
                  </div>

                  {/* Mensagem vazia */}
                  {listaGeladeira.length === 0 && (
                    <div className="text-center py-6 text-slate-400 italic text-xs mt-4 border-t border-slate-100 pt-4">
                      <Refrigerator size={24} className="mx-auto mb-1 text-slate-300" />
                      Nenhuma verificação registrada neste mês.
                    </div>
                  )}
                </>
              )}
            </div>

            {/* MODAL: DETALHES DO DIA — GELADEIRA */}
            {modalDetalheGeladeira.isOpen && (
              <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
                <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-sky-500/20 my-auto">
                  <div className="bg-gradient-to-r from-sky-500 to-blue-600 p-5 text-white flex justify-between items-center shrink-0">
                    <div className="flex items-center gap-3">
                      <div className="bg-white/20 p-2 rounded-full"><Refrigerator size={20} /></div>
                      <h2 className="text-lg font-black tracking-wide leading-tight">
                        Verificações de {modalDetalheGeladeira.dia ? new Date(modalDetalheGeladeira.dia + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: 'long' }) : ''}
                      </h2>
                    </div>
                    <button onClick={() => setModalDetalheGeladeira({ ...modalDetalheGeladeira, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
                  </div>

                  <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
                    {modalDetalheGeladeira.registros.length === 0 ? (
                      <div className="text-center py-8 text-slate-400 italic">Nenhum registro para esta data.</div>
                    ) : (
                      modalDetalheGeladeira.registros.map((reg, idx) => {
                        const t = parseFloat(reg.temperatura);
                        const ok = !isNaN(t) && t >= 2 && t <= 8;
                        return (
                          <div key={idx} className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                            <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                              <span className="text-xs font-bold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-full flex items-center gap-1">
                                🧊 Geladeira • 🕐 {reg.horario}
                              </span>
                              <span className="text-xs font-bold text-slate-600">
                                👤 {reg.preenchidoPor || 'Não identificado'}
                              </span>
                            </div>
                            <div className={`p-3 rounded-lg text-sm font-bold flex items-center justify-between ${ok ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                              <span>🌡️ Temperatura:</span>
                              <span className="text-lg font-black">{reg.temperatura || '--'}°C</span>
                            </div>
                            <div className={`text-xs font-bold px-2 py-1 rounded-lg inline-block ${ok ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                              {ok ? '✅ Dentro da faixa (2-8°C)' : '❌ Fora da faixa (2-8°C)'}
                            </div>
                          </div>
                        );
                      })
                    )}

                    <div className="pt-3">
                      <button onClick={() => setModalDetalheGeladeira({ ...modalDetalheGeladeira, isOpen: false })} className="w-full py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">
                        Fechar
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {/* MODAL: RELATÓRIO MENSAL GELADEIRA */}
            {modalRelatorioGeladeira.isOpen && (
              <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
                <div className="bg-white w-full max-w-2xl rounded-3xl shadow-2xl overflow-hidden border-4 border-sky-500/20 animate-fade-in">
                  <div className="bg-sky-600 p-5 text-white flex justify-between items-center shrink-0">
                    <div className="flex items-center gap-3">
                      <div className="bg-white/20 p-2 rounded-full"><FileText size={20} /></div>
                      <h2 className="text-lg font-black">Relatório Mensal</h2>
                    </div>
                    <div className="flex gap-2">
                      <button onClick={imprimirRelatorioGeladeira} className="bg-emerald-600 hover:bg-emerald-700 px-4 py-2 rounded-xl text-sm font-bold transition-colors">
                        Imprimir / PDF
                      </button>
                      <button onClick={() => setModalRelatorioGeladeira({ ...modalRelatorioGeladeira, isOpen: false })} className="bg-red-600 hover:bg-red-700 px-4 py-2 rounded-xl text-sm font-bold transition-colors">Fechar</button>
                    </div>
                  </div>
                  <div className="p-6 bg-slate-50 max-h-[70vh] overflow-y-auto">
                    <pre className="text-sm text-slate-700 font-mono whitespace-pre-wrap leading-relaxed">
                      {modalRelatorioGeladeira.texto}
                    </pre>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/*  */}
        {/* ABA: HEMOTRANSFUSÃO                                        */}
        {/*  */}
        {abaRiscoAtiva === 'hemotransfusao' && (
          <div className="animate-fadeIn">
            {/* CABEÇALHO */}
            <div className="bg-white p-5 rounded-xl shadow-sm border border-slate-200 mb-4">
              <div className="flex items-center gap-4">
                <div>
                  <h3 className="text-lg font-black text-slate-800 flex items-center gap-2">
                    <Droplets className="text-red-600" /> Hemotransfusão
                  </h3>
                  <p className="text-xs text-slate-500 mt-1">
                    Registro das transfusões realizadas — dados da bolsa, dupla checagem e sinais vitais.
                  </p>
                </div>
              </div>
            </div>

            {/* LISTA DE HEMOTRANSFUSÕES */}
            <div className="bg-white p-6 rounded-xl shadow-sm border border-slate-200">
              <h4 className="font-bold text-slate-700 text-sm uppercase flex items-center gap-2 mb-4">
                <Droplets size={16} className="text-red-500" /> Pacientes com Hemotransfusão
              </h4>
              <p className="text-xs text-slate-500 mb-4">
                {hemotransfusoesLista.length > 0 
                  ? `${hemotransfusoesLista.length} hemotransfusão(ões) registrada(s)`
                  : 'Nenhuma hemotransfusão encontrada.'}
              </p>

              {hemotransfusoesLista.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="bg-slate-50 border-b border-slate-200">
                        <th className="text-left p-2 font-bold text-slate-600">Paciente</th>
                        <th className="text-left p-2 font-bold text-slate-600">Data de Admissão</th>
                        <th className="text-left p-2 font-bold text-slate-600">Data de Saída</th>
                        <th className="text-left p-2 font-bold text-slate-600">Data da Hemotransfusão</th>
                        <th className="text-center p-2 font-bold text-slate-600">Ações</th>
                      </tr>
                    </thead>
                    <tbody>
                      {hemotransfusoesLista.map((item, idx) => (
                        <tr key={item.id} className={`border-b border-slate-100 cursor-pointer hover:bg-red-50/40 transition-colors ${idx % 2 === 0 ? 'bg-white' : 'bg-slate-50/50'}`} onClick={() => { setHemotransfusaoSelecionada(item); setModalHemotransfusaoDetalhe(true); }}>
                          <td className="p-2 font-semibold text-slate-700">{item.paciente}</td>
                          <td className="p-2 text-slate-700">{item.dataAdmissao ? item.dataAdmissao.split('-').reverse().join('/') : '—'}</td>
                          <td className="p-2 text-slate-700">{item.dataSaida ? item.dataSaida.split('-').reverse().join('/') : '—'}</td>
                          <td className="p-2 text-slate-700">{item.dataHemotransfusao.split('-').reverse().join('/')}</td>
                          <td className="p-2 text-center">
                            <button
                              onClick={(e) => { e.stopPropagation(); setHemotransfusaoSelecionada(item); setModalHemotransfusaoDetalhe(true); }}
                              className="bg-red-600 hover:bg-red-700 text-white px-3 py-1.5 rounded-lg text-xs font-bold transition-colors"
                            >
                              Ver Checklist
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : (
                <div className="text-center py-8 text-slate-400 italic text-xs">
                  Nenhuma hemotransfusão encontrada.
                </div>
              )}
            </div>

            {/* MODAL: DETALHES DA HEMOTRANSFUSÃO */}
            {modalHemotransfusaoDetalhe && hemotransfusaoSelecionada && (
              <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-[60]" onClick={() => setModalHemotransfusaoDetalhe(false)}>
                <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl mx-4 max-h-[90vh] overflow-y-auto" onClick={e => e.stopPropagation()}>
                  {/* Cabeçalho */}
                  <div className="p-5 border-b border-slate-200 flex items-center justify-between bg-red-700 rounded-t-2xl">
                    <div className="flex items-center gap-3">
                      <div className="bg-white/20 p-2 rounded-full"><Droplets size={18} className="text-white" /></div>
                      <div>
                        <h3 className="font-bold text-white text-base">Checklist de Hemotransfusão</h3>
                        <p className="text-xs text-red-100 mt-0.5">
                          {hemotransfusaoSelecionada.paciente} — {hemotransfusaoSelecionada.dataHemotransfusao.split('-').reverse().join('/')} às {hemotransfusaoSelecionada.registro.horarioInicio || 'N/I'}
                        </p>
                      </div>
                    </div>
                    <button onClick={() => setModalHemotransfusaoDetalhe(false)} className="p-1.5 hover:bg-white/20 rounded-lg transition-colors">
                      <X size={20} className="text-white" />
                    </button>
                  </div>

                  <div className="p-5 space-y-5">
                    {/* DADOS DA BOLSA */}
                    <div>
                      <h4 className="font-bold text-slate-700 text-xs uppercase mb-3">Dados da Bolsa</h4>
                      <div className="grid grid-cols-2 md:grid-cols-3 gap-3 text-xs">
                        <div className="p-3 bg-slate-50 rounded-xl">
                          <span className="font-bold text-slate-500 block">Hemocomponente</span>
                          <span className="text-slate-800 font-semibold">{hemotransfusaoSelecionada.registro.hemocomponente || 'N/I'}</span>
                        </div>
                        <div className="p-3 bg-slate-50 rounded-xl">
                          <span className="font-bold text-slate-500 block">Nº da Bolsa</span>
                          <span className="text-slate-800 font-semibold">{hemotransfusaoSelecionada.registro.numeroBolsa || 'N/I'}</span>
                        </div>
                        <div className="p-3 bg-slate-50 rounded-xl">
                          <span className="font-bold text-slate-500 block">Volume (ml)</span>
                          <span className="text-slate-800 font-semibold">{hemotransfusaoSelecionada.registro.volume || 'N/I'}</span>
                        </div>
                        <div className="p-3 bg-slate-50 rounded-xl">
                          <span className="font-bold text-slate-500 block">Grupo ABO / Rh</span>
                          <span className="text-slate-800 font-semibold">
                            {hemotransfusaoSelecionada.registro.grupoABO || '—'} {hemotransfusaoSelecionada.registro.rh === 'Positivo' ? '+' : hemotransfusaoSelecionada.registro.rh === 'Negativo' ? '−' : ''}
                          </span>
                        </div>
                        <div className="p-3 bg-slate-50 rounded-xl">
                          <span className="font-bold text-slate-500 block">Validade</span>
                          <span className="text-slate-800 font-semibold">{hemotransfusaoSelecionada.registro.validade ? hemotransfusaoSelecionada.registro.validade.split('-').reverse().join('/') : 'N/I'}</span>
                        </div>
                        <div className="p-3 bg-slate-50 rounded-xl">
                          <span className="font-bold text-slate-500 block">Volume Infundido (ml)</span>
                          <span className="text-slate-800 font-semibold">{hemotransfusaoSelecionada.registro.volumeInfundido || 'N/I'}</span>
                        </div>
                      </div>
                    </div>

                    {/* HORÁRIOS */}
                    <div>
                      <h4 className="font-bold text-slate-700 text-xs uppercase mb-3">Horários</h4>
                      <div className="grid grid-cols-2 gap-3 text-xs">
                        <div className="p-3 bg-slate-50 rounded-xl">
                          <span className="font-bold text-slate-500 block">Início</span>
                          <span className="text-slate-800 font-semibold">{hemotransfusaoSelecionada.registro.horarioInicio || 'N/I'}</span>
                        </div>
                        <div className="p-3 bg-slate-50 rounded-xl">
                          <span className="font-bold text-slate-500 block">Término</span>
                          <span className="text-slate-800 font-semibold">{hemotransfusaoSelecionada.registro.horarioTermino || 'N/I'}</span>
                        </div>
                      </div>
                    </div>

                    {/* DUPLA CHECAGEM */}
                    <div>
                      <h4 className="font-bold text-slate-700 text-xs uppercase mb-3">Dupla Checagem de Segurança</h4>
                      <div className="space-y-1.5">
                        {[
                          { key: 'crossmatch', label: 'Teste de compatibilidade (crossmatch) realizado' },
                          { key: 'acessoVenoso', label: 'Acesso venoso calibroso e pérvio' },
                          { key: 'equipoFiltro', label: 'Equipo de infusão com filtro para hemocomponente' }
                        ].map(item => {
                          const cumprido = hemotransfusaoSelecionada.registro.duplaChecagem?.[item.key];
                          return (
                            <div key={item.key} className={`flex items-center gap-2 p-2.5 rounded-xl border ${cumprido ? 'bg-emerald-50 border-emerald-200' : 'bg-red-50 border-red-200'}`}>
                              {cumprido ? (
                                <div className="w-5 h-5 rounded-full bg-emerald-500 flex items-center justify-center flex-shrink-0">
                                  <ShieldCheck size={12} className="text-white" />
                                </div>
                              ) : (
                                <div className="w-5 h-5 rounded-full bg-red-400 flex items-center justify-center flex-shrink-0">
                                  <X size={12} className="text-white" />
                                </div>
                              )}
                              <span className={`text-xs ${cumprido ? 'text-slate-700' : 'text-red-700 font-medium'}`}>{item.label}</span>
                            </div>
                          );
                        })}
                      </div>
                    </div>

                    {/* SINAIS VITAIS */}
                    <div>
                      <h4 className="font-bold text-slate-700 text-xs uppercase mb-3">Sinais Vitais</h4>
                      <div className="overflow-x-auto">
                        <table className="w-full text-xs border-collapse">
                          <thead>
                            <tr className="bg-slate-100">
                              <th className="p-2 font-bold text-slate-600 text-left">Momento</th>
                              <th className="p-2 font-bold text-slate-600">PA</th>
                              <th className="p-2 font-bold text-slate-600">FC</th>
                              <th className="p-2 font-bold text-slate-600">FR</th>
                              <th className="p-2 font-bold text-slate-600">SatO₂</th>
                              <th className="p-2 font-bold text-slate-600">Temp</th>
                            </tr>
                          </thead>
                          <tbody>
                            {[
                              { key: 'pre', label: 'Pré-transfusional' },
                              { key: 'min15', label: '15 min' },
                              { key: 'min30', label: '30 min' },
                              { key: 'min60', label: '1 hora' },
                              { key: 'final', label: 'Final' }
                            ].map(momento => {
                              const sv = hemotransfusaoSelecionada.registro.sinaisVitais?.[momento.key] || {};
                              return (
                                <tr key={momento.key} className="border-b border-slate-100">
                                  <td className="p-2 font-bold text-slate-600 text-left">{momento.label}</td>
                                  <td className="p-2 text-center text-slate-700">{sv.pa || '—'}</td>
                                  <td className="p-2 text-center text-slate-700">{sv.fc || '—'}</td>
                                  <td className="p-2 text-center text-slate-700">{sv.fr || '—'}</td>
                                  <td className="p-2 text-center text-slate-700">{sv.sat || '—'}</td>
                                  <td className="p-2 text-center text-slate-700">{sv.temp || '—'}</td>
                                </tr>
                              );
                            })}
                          </tbody>
                        </table>
                      </div>
                    </div>

                    {/* REAÇÕES ADVERSAS */}
                    {(hemotransfusaoSelecionada.registro.reacao || hemotransfusaoSelecionada.registro.conduta) && (
                      <div>
                        <h4 className="font-bold text-slate-700 text-xs uppercase mb-3">Reações Adversas</h4>
                        <div className="p-3 bg-red-50 rounded-xl border border-red-200 space-y-2 text-xs">
                          {hemotransfusaoSelecionada.registro.reacao && (
                            <div>
                              <span className="font-bold text-slate-500 block">Reação</span>
                              <span className="text-red-700 font-semibold">{hemotransfusaoSelecionada.registro.reacao}</span>
                            </div>
                          )}
                          {hemotransfusaoSelecionada.registro.reacaoDescricao && (
                            <div>
                              <span className="font-bold text-slate-500 block">Descrição</span>
                              <span className="text-slate-700">{hemotransfusaoSelecionada.registro.reacaoDescricao}</span>
                            </div>
                          )}
                          {hemotransfusaoSelecionada.registro.suspendeu && (
                            <div>
                              <span className="font-bold text-slate-500 block">Suspendeu a Transfusão</span>
                              <span className="text-red-700 font-semibold">Sim</span>
                            </div>
                          )}
                          {hemotransfusaoSelecionada.registro.conduta && (
                            <div>
                              <span className="font-bold text-slate-500 block">Conduta</span>
                              <span className="text-slate-700">{hemotransfusaoSelecionada.registro.conduta}</span>
                            </div>
                          )}
                        </div>
                      </div>
                    )}

                    {/* OBSERVAÇÕES */}
                    {hemotransfusaoSelecionada.registro.observacao && (
                      <div>
                        <h4 className="font-bold text-slate-700 text-xs uppercase mb-3">Observações</h4>
                        <div className="p-3 bg-slate-50 rounded-xl border border-slate-200">
                          <span className="text-slate-700 text-xs">{hemotransfusaoSelecionada.registro.observacao}</span>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Fechar */}
                  <div className="p-4 border-t border-slate-100 text-center">
                    <button 
                      onClick={() => setModalHemotransfusaoDetalhe(false)}
                      className="px-6 py-2 bg-slate-100 hover:bg-slate-200 rounded-lg text-xs font-bold text-slate-600 transition-colors"
                    >
                      Fechar
                    </button>
                  </div>
                </div>
              </div>
            )}
          </div>
        )}

        {/* ============================================================== */}
        {/* 💡 AQUI ENTRA A NOSSA NOVA ABA DA CAIXA PRETA / AUDITORIA      */}
        {/* ============================================================== */}
        {abaRiscoAtiva === 'auditoria' && (
          <div className="animate-fadeIn">
             <PainelAuditoriaTab />
          </div>
        )}


        {/* ============================================================== */}
        {/* MODAL DE INVESTIGAÇÃO DE CAUSA RAIZ (CCIH/RT)                  */}
        {/* ============================================================== */}
        {eventoEmInvestigacao && (
          <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4 z-[100]">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-4xl overflow-hidden animate-fadeIn flex flex-col max-h-[95vh]">
              
              {/* CABEÇALHO DO MODAL */}
              <div className="bg-slate-800 p-5 flex justify-between items-center text-white shrink-0">
                <div>
                  <h3 className="font-black text-lg flex items-center gap-2">
                    <ShieldAlert className="text-red-400" /> Investigação de Evento Adverso
                  </h3>
                  <p className="text-slate-300 text-xs mt-1">Auditoria e Validação Exclusiva da Gestão (RT/NSP)</p>
                </div>
                <button onClick={() => { setFormInvestigacao({}); setEventoEmInvestigacao(null); }} className="text-slate-400 hover:text-white p-1 transition-colors">FECHAR</button>
              </div>

              {/* CORPO DO MODAL (DUAS COLUNAS EM TELAS GRANDES) */}
              <div className="p-6 bg-slate-50 flex-1 overflow-y-auto grid md:grid-cols-2 gap-8">
                
                {/* LADO ESQUERDO: O RELATO DA LINHA DE FRENTE (Somente Leitura) */}
                <div className="space-y-4">
                  <h4 className="text-xs font-black text-slate-400 uppercase tracking-wider mb-4 border-b border-slate-200 pb-2">
                    Dados da Ocorrência (Relato Assistencial)
                  </h4>
                  
                  <div className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm space-y-3">
                    <div className="grid grid-cols-2 gap-4">
                      <div><span className="block text-[10px] text-slate-400 font-bold uppercase">Tipo de Evento</span><span className="font-bold text-slate-800 text-sm">{eventoEmInvestigacao.tipoEvento}</span></div>
                      <div><span className="block text-[10px] text-slate-400 font-bold uppercase">Leito / Iniciais</span><span className="font-bold text-slate-800 text-sm">{eventoEmInvestigacao.leitoOcorrencia} ({eventoEmInvestigacao.pacienteIniciais || 'SN'})</span></div>
                      <div className="col-span-2"><span className="block text-[10px] text-slate-400 font-bold uppercase">Data/Hora da Ocorrência</span><span className="font-bold text-slate-800 text-sm">{eventoEmInvestigacao.dataHoraOcorrencia ? new Date(eventoEmInvestigacao.dataHoraOcorrencia).toLocaleString('pt-BR') : 'Data Indisponível'}</span></div>
                    </div>
                  </div>

                  <div className="space-y-3">
                    <div>
                      <span className="block text-xs text-slate-500 font-bold mb-1">Breve Relato do Incidente:</span>
                      <div className="bg-white p-3 rounded-lg border border-slate-200 text-sm text-slate-700 whitespace-pre-wrap">{eventoEmInvestigacao.relatoIncidente || 'Nenhum relato fornecido pela equipe.'}</div>
                    </div>
                    <div>
                      <span className="block text-xs text-slate-500 font-bold mb-1">Ações Imediatas Adotadas:</span>
                      <div className="bg-white p-3 rounded-lg border border-slate-200 text-sm text-slate-700 whitespace-pre-wrap">{eventoEmInvestigacao.acoesImediatas || 'Nenhuma ação descrita pela equipe.'}</div>
                    </div>
                  </div>
                </div>

                {/* LADO DIREITO: FORMULÁRIO DE ANÁLISE DA GESTÃO (Editável) */}
                <div className="space-y-4">
                  <h4 className="text-xs font-black text-slate-400 uppercase tracking-wider mb-4 border-b border-slate-200 pb-2">
                    Classificação e Análise (RT / NSP)
                  </h4>

                  {/* NOVOS CAMPOS EDITÁVEIS: GRAU DO DANO E IMPACTO */}
                  <div className="grid grid-cols-2 gap-4">
                    <div className="col-span-2">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1 flex justify-between">
                        Grau do Dano (Classificação Oficial) <span className="text-blue-500 lowercase font-normal italic">(Auditoria do RT)</span>
                      </label>
                      <select 
                        value={formInvestigacao.grauDano !== undefined ? formInvestigacao.grauDano : (eventoEmInvestigacao.grauDano || '')} 
                        onChange={(e) => setFormInvestigacao({...formInvestigacao, grauDano: e.target.value})}
                        className="w-full p-2 bg-white border border-slate-300 rounded-lg focus:ring-1 focus:ring-blue-500 outline-none text-sm font-bold text-slate-700"
                      >
                        <option value="">Selecione a Gravidade Real...</option>
                        <option value="Nenhum">Sem Dano (Near Miss / Incidente)</option>
                        <option value="Leve">Leve (Sintomas leves, sem intervenção maior)</option>
                        <option value="Moderado">Moderado (Intervenção médica, aumento do tempo de VM/UTI)</option>
                        <option value="Grave">Grave (Intervenção para salvar vida, dano permanente)</option>
                        <option value="Óbito">Óbito</option>
                      </select>
                    </div>

                    <div className="col-span-2">
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Impacto Clínico no Paciente</label>
                      <textarea 
                        rows="2" 
                        value={formInvestigacao.impactoGerado !== undefined ? formInvestigacao.impactoGerado : (eventoEmInvestigacao.impactoGerado || '')} 
                        onChange={(e) => setFormInvestigacao({...formInvestigacao, impactoGerado: e.target.value})}
                        className="w-full p-2 bg-white border border-slate-300 rounded-lg focus:ring-1 focus:ring-blue-500 outline-none text-sm resize-none text-slate-700"
                        placeholder="Edite ou descreva o impacto real (Ex: Necessitou de reintubação, nova linha venosa, etc)..."
                      ></textarea>
                    </div>

                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Nº do Prontuário</label>
                      <input 
                        type="text" value={formInvestigacao.prontuario || ''} onChange={(e) => setFormInvestigacao({...formInvestigacao, prontuario: e.target.value})}
                        className="w-full p-2 bg-white border border-slate-300 rounded-lg focus:ring-1 focus:ring-blue-500 outline-none text-sm font-bold text-slate-700" placeholder="Ex: 123456"
                      />
                    </div>
                    <div>
                      <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Fase do Cuidado</label>
                      <select 
                        value={formInvestigacao.faseCuidado || ''} onChange={(e) => setFormInvestigacao({...formInvestigacao, faseCuidado: e.target.value})}
                        className="w-full p-2 bg-white border border-slate-300 rounded-lg focus:ring-1 focus:ring-blue-500 outline-none text-sm font-bold text-slate-700"
                      >
                        <option value="">Selecione...</option>
                        <option value="Admissão">Admissão</option>
                        <option value="Manutenção/Rotina">Manutenção / Rotina Diária</option>
                        <option value="Realização de Procedimento">Realização de Procedimento</option>
                        <option value="Transporte Intra-hospitalar">Transporte Intra-hospitalar</option>
                        <option value="Alta/Transferência">Alta / Transferência</option>
                      </select>
                    </div>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1 flex justify-between">
                      Fatores Contribuintes / Causa Raiz <span className="text-amber-500 lowercase font-normal italic">(Falha humana, sistema?)</span>
                    </label>
                    <textarea 
                      rows="2" value={formInvestigacao.fatoresContribuintes || ''} onChange={(e) => setFormInvestigacao({...formInvestigacao, fatoresContribuintes: e.target.value})}
                      className="w-full p-2 bg-white border border-slate-300 rounded-lg focus:ring-1 focus:ring-blue-500 outline-none text-sm resize-none text-slate-700"
                      placeholder="Identifique as falhas no processo que permitiram a ocorrência..."
                    ></textarea>
                  </div>

                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1 flex justify-between">
                      Plano de Ação / Medidas Preventivas <span className="text-emerald-500 lowercase font-normal italic">(O que faremos para não repetir?)</span>
                    </label>
                    <textarea 
                      rows="2" value={formInvestigacao.medidasPreventivas || ''} onChange={(e) => setFormInvestigacao({...formInvestigacao, medidasPreventivas: e.target.value})}
                      className="w-full p-2 bg-white border border-slate-300 rounded-lg focus:ring-1 focus:ring-blue-500 outline-none text-sm resize-none text-slate-700"
                      placeholder="Ações de educação, revisão de pops..."
                    ></textarea>
                  </div>

                  <div className="bg-blue-50 p-3 rounded-xl border border-blue-100 mt-2">
                    <label className="block text-xs font-bold text-blue-800 uppercase mb-2">Status da Investigação</label>
                    <div className="flex gap-2">
                      <button 
                        onClick={() => setFormInvestigacao({...formInvestigacao, statusAnalise: 'Em Análise'})}
                        className={`flex-1 py-2 rounded-lg text-xs font-bold border transition-colors ${formInvestigacao.statusAnalise === 'Em Análise' ? 'bg-amber-100 border-amber-300 text-amber-800' : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'}`}
                      >
                        Em Análise
                      </button>
                      <button 
                        onClick={() => setFormInvestigacao({...formInvestigacao, statusAnalise: 'Concluído'})}
                        className={`flex-1 py-2 rounded-lg text-xs font-bold border transition-colors flex items-center justify-center gap-1 ${formInvestigacao.statusAnalise === 'Concluído' ? 'bg-emerald-600 border-emerald-600 text-white shadow-sm' : 'bg-white border-slate-200 text-slate-500 hover:bg-slate-50'}`}
                      >
                        <CheckCircle size={14} /> Fechar Análise
                      </button>
                    </div>
                  </div>

                </div>
              </div>

              {/* RODAPÉ DO MODAL (BOTÃO DE SALVAR) */}
              <div className="bg-slate-100 border-t border-slate-200 p-4 flex justify-end gap-3 shrink-0">
                <button onClick={() => { setFormInvestigacao({}); setEventoEmInvestigacao(null); }} className="px-4 py-2 text-sm font-bold text-slate-500 hover:text-slate-700 transition-colors">
                  Cancelar
                </button>
                <button onClick={salvarInvestigacaoEvento} className="px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold rounded-lg transition-colors shadow-sm">
                  Salvar Investigação
                </button>
              </div>

            </div>
          </div>
        )}

      {/* ======================================================== */}
      {/* MODAL: DETALHES DO CARRINHO EMG POR DIA                  */}
      {/* ======================================================== */}
      {modalDetalheCarrinho.isOpen && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-lg rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-amber-500/20 my-auto">
            <div className="bg-gradient-to-r from-amber-500 to-orange-600 p-5 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Ambulance size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">
                  Verificações de {new Date(modalDetalheCarrinho.dia + 'T12:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: 'long' })}
                </h2>
              </div>
              <button onClick={() => setModalDetalheCarrinho({ ...modalDetalheCarrinho, isOpen: false })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>

            <div className="p-5 space-y-4 max-h-[70vh] overflow-y-auto">
              {modalDetalheCarrinho.registros.length === 0 ? (
                <div className="text-center py-8 text-slate-400 italic">Nenhum registro para esta data.</div>
              ) : (
                modalDetalheCarrinho.registros.map((reg, idx) => (
                  <div key={idx} className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
                    {/* Cabeçalho do registro */}
                    <div className="flex justify-between items-center pb-2 border-b border-slate-200">
                      <span className="text-xs font-bold text-amber-700 bg-amber-50 px-2 py-0.5 rounded-full flex items-center gap-1">
                        🚑 Carrinho {reg.carrinhoNumero || '—'} • 🕐 {reg.horario}
                      </span>
                      <span className="text-xs font-bold text-slate-600">
                        👤 {reg.preenchidoPor || 'Não identificado'}
                      </span>
                    </div>

                    {/* Itens do checklist */}
                    <div className="grid grid-cols-2 gap-2">
                      <div className={`p-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${reg.laringoscopio === 'Funcionante' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                        🔦 Laringoscópio: {reg.laringoscopio === 'Funcionante' ? '✅' : '❌'}
                      </div>
                      <div className={`p-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${reg.cardioversor === 'Funcionante' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                        ⚡ Cardioversor: {reg.cardioversor === 'Funcionante' ? '✅' : '❌'}
                      </div>
                      <div className={`p-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${reg.gelCondutor === 'Sim' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                        🧴 Gel Condutor: {reg.gelCondutor === 'Sim' ? '✅' : '❌'}
                      </div>
                      <div className={`p-2 rounded-lg text-xs font-bold flex items-center gap-1.5 ${reg.tabua === 'Sim' ? 'bg-emerald-50 text-emerald-700' : 'bg-red-50 text-red-700'}`}>
                        🪵 Tábua: {reg.tabua === 'Sim' ? '✅' : '❌'}
                      </div>
                    </div>

                    {/* Lacres */}
                    <div className="flex gap-2 text-[10px] text-slate-500 bg-white rounded-lg p-2 border border-slate-100">
                      <span className="font-bold">🔒 Lacre Carrinho:</span> {reg.lacreCarrinho || '—'}
                      <span className="text-slate-200 mx-1">|</span>
                      <span className="font-bold">🔒 Lacre Caixa:</span> {reg.lacreCaixa || '—'}
                    </div>
                  </div>
                ))
              )}

              <div className="pt-3">
                <button onClick={() => setModalDetalheCarrinho({ ...modalDetalheCarrinho, isOpen: false })} className="w-full py-3 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">
                  Fechar
                </button>
              </div>
            </div>
          </div>
        </div>
      )}



        {/* ============================================================== */}
        {/* MODAL DE AUDITORIA DA ESCALA ESPECÍFICA                        */}
        {/* ============================================================== */}
         {modalEscala && (
          <div className="fixed inset-0 bg-slate-900/70 backdrop-blur-sm flex items-center justify-center p-4 z-[100] animate-fadeIn">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-3xl overflow-hidden flex flex-col max-h-[90vh]">

              {/* HEADER */}
              <div className="bg-slate-800 p-5 flex justify-between items-center text-white shrink-0">
                <div>
                  <h3 className="font-black text-lg flex items-center gap-2">
                    <Activity className="text-blue-400" /> Auditoria: {modalEscala.titulo}
                    {modalEscala.titulo === 'SAPS 3' && (
                      <span className="bg-amber-500 text-white text-[10px] font-black px-2 py-0.5 rounded-full uppercase ml-1">Editável</span>
                    )}
                  </h3>
                  <p className="text-slate-300 text-sm mt-1">Paciente: <span className="font-bold text-white">{modalEscala.paciente}</span></p>
                </div>
                <div className="flex items-center gap-4">
                  {modalEscala.titulo === 'SAPS 3' && auditSAPS3 ? (
                    <>
                      <div className="bg-white/10 px-4 py-2 rounded-lg text-center">
                        <span className="block text-[10px] font-bold text-slate-300 uppercase">Score Original</span>
                        <span className="block text-xl font-black text-slate-400 leading-none line-through">{modalEscala.score}</span>
                      </div>
                      <div className="bg-blue-500 px-4 py-2 rounded-lg text-center">
                        <span className="block text-[10px] font-bold text-blue-100 uppercase">Novo Score</span>
                        <span className="block text-2xl font-black text-white leading-none">{calcularAuditScore().score}</span>
                        <span className="block text-[10px] text-blue-200">Prob: {calcularAuditScore().prob}%</span>
                      </div>
                    </>
                  ) : (
                    <div className="bg-white/10 px-4 py-2 rounded-lg text-center">
                      <span className="block text-[10px] font-bold text-slate-300 uppercase">Score Final</span>
                      <span className="block text-xl font-black text-white leading-none">{modalEscala.score}</span>
                    </div>
                  )}
                  <button onClick={() => { setModalEscala(null); setAuditSAPS3(null); }} className="text-slate-400 hover:text-white transition-colors">
                    <XCircle size={24} />
                  </button>
                </div>
              </div>

              {/* CORPO */}
              <div className="p-6 bg-slate-50 flex-1 overflow-y-auto">

                {/* === MODO AUDITORIA SAPS 3 === */}
                {modalEscala.titulo === 'SAPS 3' && auditSAPS3 ? (
                  <>
                    <h4 className="text-xs font-black text-slate-400 uppercase tracking-wider mb-4 border-b border-slate-200 pb-2">
                      Correção dos Fatores Pontuados — Ajuste cada campo conforme auditoria
                    </h4>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">

                      {SAPS3_CAMPOS_AUDITORIA.map(campo => (
                        <div key={campo.key} className={campo.tipo === 'checkbox' ? 'sm:col-span-2' : ''}>
                          <label className="text-[10px] font-black text-slate-500 uppercase mb-1.5 block">{campo.label}</label>

                          {campo.tipo === 'checkbox' ? (
                            <div className="flex flex-wrap gap-2">
                              {campo.options.map(opt => {
                                const checked = auditSAPS3[campo.key]?.includes(opt.match);
                                return (
                                  <button key={opt.match} type="button" onClick={() => {
                                    setAuditSAPS3(prev => {
                                      const arr = prev[campo.key] || [];
                                      return { ...prev, [campo.key]: checked ? arr.filter(m => m !== opt.match) : [...arr, opt.match] };
                                    });
                                  }} className={`px-3 py-1.5 rounded-lg text-xs font-bold border-2 transition-all ${checked ? 'border-blue-500 bg-blue-50 text-blue-700 shadow-sm' : 'border-slate-200 bg-white text-slate-500 hover:border-blue-200'}`}>
                                    {opt.label} <span className={`font-black ${opt.pontos > 0 ? 'text-red-500' : 'text-emerald-500'}`}>({opt.pontos > 0 ? '+' : ''}{opt.pontos})</span>
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <select
                              value={auditSAPS3[campo.key] ?? 0}
                              onChange={(e) => setAuditSAPS3(prev => ({ ...prev, [campo.key]: parseInt(e.target.value) }))}
                              className="w-full p-2 border border-slate-200 rounded-lg text-sm font-bold text-slate-700 bg-white outline-none focus:ring-2 focus:ring-blue-200"
                            >
                              {campo.options.map(opt => (
                                <option key={opt.label} value={opt.pontos}>
                                  {opt.label} ({opt.pontos > 0 ? '+' : ''}{opt.pontos})
                                </option>
                              ))}
                            </select>
                          )}
                        </div>
                      ))}

                    </div>

                    {/* Prévia dos detalhes recalculados */}
                    <div className="mt-6 p-4 bg-white rounded-xl border border-slate-200">
                      <h5 className="text-[10px] font-black text-slate-400 uppercase mb-2">Detalhes que serão salvos:</h5>
                      <div className="space-y-1">
                        {calcularAuditScore().details.length > 0 ? calcularAuditScore().details.map((d, i) => (
                          <div key={i} className="text-xs text-slate-600 flex justify-between">
                            <span>{d.split(': ')[0]}</span>
                            <span className="font-black">{d.split(': ')[1]}</span>
                          </div>
                        )) : <span className="text-xs text-slate-400 italic">Nenhum fator pontuado (score = 0)</span>}
                      </div>
                    </div>
                  </>

                ) : (
                  /* === MODO SOMENTE LEITURA (Braden, Morse, etc) === */
                  <>
                    <h4 className="text-xs font-black text-slate-400 uppercase tracking-wider mb-4 border-b border-slate-200 pb-2">
                      Detalhamento dos Fatores Assinalados pela Equipe
                    </h4>
                    <div className="space-y-3">
                      {Array.isArray(modalEscala.respostas) ? (
                        modalEscala.respostas.length > 0 ? (
                          modalEscala.respostas.map((item, idx) => {
                            const partes = String(item).split(':');
                            const textoFator = partes[0];
                            const pontuacao = partes[1] ? partes[1].trim() : '';
                            return (
                              <div key={idx} className="bg-white p-3 rounded-lg border border-slate-200 shadow-sm flex justify-between items-center">
                                <span className="text-sm font-bold text-slate-700 flex items-center gap-2">
                                  <CheckCircle size={14} className="text-blue-500" /> {textoFator}
                                </span>
                                {pontuacao && (
                                  <span className={`text-sm font-black px-3 py-1 rounded-md text-right ${pontuacao.includes('-') ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                                    {pontuacao}
                                  </span>
                                )}
                              </div>
                            );
                          })
                        ) : (
                          <div className="text-center text-slate-400 italic p-4">Nenhum fator de gravidade foi pontuado.</div>
                        )
                      ) : (
                        Object.entries(modalEscala.respostas || {}).map(([chave, valor], idx) => {
                          if (chave === 'score' || chave === 'pontuacao' || chave === 'total' || chave === 'data') return null;
                          return (
                            <div key={idx} className="bg-white p-3 rounded-lg border border-slate-200 shadow-sm flex justify-between items-center">
                              <span className="text-sm font-bold text-slate-600 capitalize">{chave.replace(/([A-Z])/g, ' $1').trim()}</span>
                              <span className="text-sm font-black text-slate-800 bg-slate-100 px-3 py-1 rounded-md text-right max-w-[50%]">
                                {typeof valor === 'object' ? JSON.stringify(valor) : String(valor)}
                              </span>
                            </div>
                          );
                        })
                      )}
                    </div>
                  </>
                )}
              </div>

              {/* FOOTER (só para SAPS 3) */}
              {modalEscala.titulo === 'SAPS 3' && auditSAPS3 && (
                <div className="p-4 bg-white border-t border-slate-200 flex justify-between items-center shrink-0">
                  <div className="text-xs text-slate-500">
                    Ao salvar, o score será <span className="font-black text-amber-600">travado</span> e não poderá ser recalculado automaticamente.
                  </div>
                  <div className="flex gap-2">
                    <button onClick={() => { setModalEscala(null); setAuditSAPS3(null); }} className="px-4 py-2 rounded-lg text-sm font-bold text-slate-500 hover:bg-slate-100 transition-colors">
                      Cancelar
                    </button>
                    <button onClick={salvarAuditoriaSAPS3} disabled={salvandoAuditoria} className="px-6 py-2 rounded-lg text-sm font-black text-white bg-blue-600 hover:bg-blue-700 transition-colors disabled:opacity-50 flex items-center gap-2">
                      {salvandoAuditoria ? <><Loader2 className="animate-spin" size={16} /> Salvando...</> : <><CheckCircle size={16} /> Salvar Auditoria</>}
                    </button>
                  </div>
                </div>
              )}
            </div>
          </div>
        )}

      </div>
    );
  };

  // ==========================================
  // VISÃO 5: GESTÃO DE EQUIPE
  // ==========================================
  const renderEquipe = () => {
    
    if (subViewEquipe === 'menu') {
      return (
        <div className="animate-fadeIn">
          <div className="flex items-center gap-4 mb-8">
            <button onClick={() => setActiveView('hub')} className="p-2 bg-slate-200 hover:bg-slate-300 rounded-full transition-colors">
              <ArrowLeft size={20} className="text-slate-700" />
            </button>
            <div>
              <h2 className="text-2xl font-bold text-slate-800 flex items-center gap-2"><Users className="text-emerald-600" /> Gestão de Equipe e Sistema</h2>
              <p className="text-slate-500 text-sm mt-1">Selecione o módulo administrativo que deseja acessar.</p>
            </div>
          </div>

          {/* CARDS DE GESTÃO DE PESSOAL - SINCRONIZADOS */}
          <div className="grid grid-cols-1 md:grid-cols-3 gap-6 mb-8">
            {/* CARD 1: TOTAL */}
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
              <div className="flex justify-between items-start">
                <div>
                  <span className="text-[10px] font-bold text-slate-400 uppercase tracking-wider">Equipe Cadastrada</span>
                  <div className="text-3xl font-black text-slate-800 mt-1">
                    {metricasEquipe.carregando ? <Loader2 className="animate-spin text-slate-300" size={24}/> : metricasEquipe.total}
                  </div>
                </div>
                <div className="bg-slate-100 p-2 rounded-lg text-slate-500">
                  <Users size={20} />
                </div>
              </div>
              <p className="text-[10px] text-slate-400 mt-4 italic">Total de profissionais no banco</p>
            </div>
            
            {/* CARD 2: ATIVOS */}
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-emerald-100 bg-emerald-50/20">
              <div className="flex justify-between items-start">
                <div>
                  <span className="text-[10px] font-bold text-emerald-600 uppercase tracking-wider">Usuários Ativos</span>
                  <div className="text-3xl font-black text-emerald-700 mt-1">
                    {metricasEquipe.carregando ? <Loader2 className="animate-spin text-emerald-300" size={24}/> : metricasEquipe.ativos}
                  </div>
                </div>
                <div className="bg-emerald-100 p-2 rounded-lg text-emerald-600">
                  <CheckCircle size={20} />
                </div>
              </div>
              <p className="text-[10px] text-emerald-600/60 mt-4 font-bold">Com acesso total ao sistema</p>
            </div>
            
            {/* CARD 3: PENDENTES */}
            <div className="bg-white p-6 rounded-2xl shadow-sm border border-amber-100 bg-amber-50/20">
              <div className="flex justify-between items-start">
                <div>
                  <span className="text-[10px] font-bold text-amber-600 uppercase tracking-wider">Pendências RH</span>
                  <div className="text-3xl font-black text-amber-700 mt-1">
                    {metricasEquipe.carregando ? <Loader2 className="animate-spin text-amber-300" size={24}/> : metricasEquipe.pendentes}
                  </div>
                </div>
                <div className="bg-amber-100 p-2 rounded-lg text-amber-600">
                  <AlertCircle size={20} />
                </div>
              </div>
              <p className="text-[10px] text-amber-600/60 mt-4 font-bold">Aguardando revisão ou aprovação</p>
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            <button onClick={() => setSubViewEquipe('acessos')} className="bg-white p-6 rounded-2xl shadow-sm border-2 border-transparent hover:border-emerald-500 hover:shadow-md transition-all group text-left flex flex-col h-full">
              <div className="bg-emerald-100 w-12 h-12 rounded-xl flex items-center justify-center text-emerald-600 mb-4 group-hover:scale-110 transition-transform"><Shield size={24} /></div>
              <h3 className="text-lg font-bold text-slate-800 mb-1">Controle de Perfis</h3>
              <p className="text-slate-500 text-sm flex-grow">Cadastre a equipe, gerencie senhas e defina os acessos e vínculos de cada profissional.</p>
            </button>
            <button onClick={() => setSubViewEquipe('escalas')} className="bg-white p-6 rounded-2xl shadow-sm border-2 border-transparent hover:border-blue-500 hover:shadow-md transition-all group text-left flex flex-col h-full">
              <div className="bg-blue-100 w-12 h-12 rounded-xl flex items-center justify-center text-blue-600 mb-4 group-hover:scale-110 transition-transform"><CalendarDays size={24} /></div>
              <h3 className="text-lg font-bold text-slate-800 mb-1">Gestão de Escalas</h3>
              <p className="text-slate-500 text-sm flex-grow">Monte o espelho de plantão (Médico, Enf e Fisio) e acompanhe trocas.</p>
            </button>
            <button onClick={() => setSubViewEquipe('config')} className="bg-white p-6 rounded-2xl shadow-sm border-2 border-transparent hover:border-slate-500 hover:shadow-md transition-all group text-left flex flex-col h-full">
              <div className="bg-slate-200 w-12 h-12 rounded-xl flex items-center justify-center text-slate-700 mb-4 group-hover:scale-110 transition-transform"><Settings size={24} /></div>
              <h3 className="text-lg font-bold text-slate-800 mb-1">Configurações da UTI</h3>
              <p className="text-slate-500 text-sm flex-grow">Altere o número de leitos, mapeie áreas e ajuste parâmetros gerais.</p>
            </button>
          </div>
        </div>
      );
    }

    if (subViewEquipe === 'acessos') {
      return (
        <div className="animate-fadeIn">
          <div className="flex items-center gap-4 mb-6">
            <button onClick={() => setSubViewEquipe('menu')} className="p-2 bg-slate-200 hover:bg-slate-300 rounded-full transition-colors">
              <ArrowLeft size={20} className="text-slate-700" />
            </button>
            <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2"><Shield className="text-emerald-600" /> Controle de Perfis e Acessos</h2>
          </div>
          <div className="bg-white rounded-xl shadow-sm border border-slate-200 p-4 min-h-[500px]">
            <ModuloAdmin userProfile={userProfile} />
          </div>
        </div>
      );
    }

    if (subViewEquipe === 'escalas') {
      const categorias = [
        { id: 'Visão Geral', icon: <LayoutDashboard size={16} /> },
        { id: 'Médico', icon: <Stethoscope size={16} /> }, 
        { id: 'Enfermeiro', icon: <UserRound size={16} /> },
        { id: 'Téc. Enfermagem', icon: <Thermometer size={16} /> }, 
        { id: 'Téc. Hemodiálise', icon: <Filter size={16} /> }, 
        { id: 'Fisioterapeuta', icon: <Wind size={16} /> },
        { id: 'Fonoaudiólogo', icon: <Mic size={16} /> }, 
        { id: 'Nutricionista', icon: <Leaf size={16} /> },
        { id: 'Psicólogo', icon: <Brain size={16} /> },
        { id: 'Farmácia', icon: <Pill size={16} /> },
        { id: 'Motorista', icon: <Truck size={16} /> },
        { id: 'Central de Nutrição', icon: <UtensilsCrossed size={16} /> },
        { id: 'Administrativo', icon: <ClipboardList size={16} /> },
        { id: 'Recepção', icon: <Users size={16} /> },
      ];

      return (
        <div className="animate-fadeIn pb-12">
          <div className="flex flex-col md:flex-row md:items-center justify-between mb-6 gap-4">
            <div className="flex items-center gap-4">
              <button onClick={() => setSubViewEquipe('menu')} className="p-2 bg-slate-200 hover:bg-slate-300 rounded-full transition-colors">
                <ArrowLeft size={20} className="text-slate-700" />
              </button>
              <div>
                <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2"><CalendarDays className="text-blue-600" /> Escalas de Plantão</h2>
                <p className="text-slate-500 text-sm">Controle diário e mensal das equipes da UTI.</p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => { setEscalasParaImprimir([categoriaAtiva === 'Visão Geral' ? 'Médico' : categoriaAtiva]); setModalImpressaoOpen(true); }}
                className="bg-slate-700 hover:bg-slate-800 text-white px-4 py-2 rounded-xl text-xs font-bold flex items-center gap-2 shadow-sm transition-colors"
                title="Imprimir escalas"
              >
                <Printer size={16} /> Imprimir
              </button>

              <div className="flex items-center gap-2 bg-white p-1 rounded-xl shadow-sm border border-slate-200">
                <input type="date" value={dataSelecionada} onChange={(e) => setDataSelecionada(e.target.value)} className="text-sm font-bold text-slate-700 p-2 outline-none border-r border-slate-100" />
                <button onClick={() => setModoVisao('dia')} className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${modoVisao === 'dia' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-500 hover:bg-slate-50'}`}>DIA</button>
                <button onClick={() => setModoVisao('mes')} className={`px-4 py-2 rounded-lg text-xs font-bold transition-all ${modoVisao === 'mes' ? 'bg-blue-600 text-white shadow-md' : 'text-slate-500 hover:bg-slate-50'}`}>MÊS</button>
              </div>
            </div>   
          </div>

          <div className="flex overflow-x-auto gap-2 mb-6 no-scrollbar pb-2">
            {categorias.map(cat => (
              <button key={cat.id} onClick={() => setCategoriaAtiva(cat.id)} className={`flex items-center gap-2 px-4 py-2 rounded-xl text-sm font-bold whitespace-nowrap transition-all border-2 ${categoriaAtiva === cat.id ? 'bg-white border-blue-500 text-blue-600 shadow-sm' : 'bg-slate-100 border-transparent text-slate-500 hover:bg-slate-200'}`}>
                {cat.icon} {cat.id}
              </button>
            ))}
          </div>

          <div className="space-y-6">
            {categoriaAtiva === 'Visão Geral' ? (
              <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
                 {/* CABEÇALHO ATUALIZADO COM O BOTÃO DE COPIAR */}
                 <div className="bg-slate-800 p-4 text-white font-bold text-sm uppercase tracking-wider flex justify-between items-center">
                   <span>Plantão Consolidado</span>
                   <div className="flex items-center gap-4">
                     <span className="text-blue-400">{formatarDataBR(dataSelecionada)}</span>
                     <button 
                       onClick={gerarTextoChecklist} 
                       className="bg-blue-600 hover:bg-blue-700 text-white px-3 py-1.5 rounded-lg flex items-center gap-2 transition-colors text-xs shadow-sm cursor-pointer"
                       title="Copiar Checklist de Profissionais para o WhatsApp"
                     >
                       <ClipboardCopy size={16} /> Checklist de Profissionais
                     </button>
                   </div>
                 </div>

                 <div className="p-6 grid md:grid-cols-2 lg:grid-cols-3 gap-6">
                    {categorias.filter(c => c.id !== 'Visão Geral').map(cat => {
                      // 1. Pega os profissionais crus
                      const profissionaisRaw = consolidadoDia[cat.id] || [];
                      
                      // 2. O FILTRO DECODIFICADOR (Limpa os dados para a tela principal)
                      let profissionaisAtivos = [];
                      
                      profissionaisRaw.forEach(p => {
                        let strNome = p.nome || "";
                        let siglaBase = p.sigla || "";
                        
                        if (strNome.includes('[EXTRA]')) {
                          profissionaisAtivos.push({ ...p, nome: strNome.replace('[EXTRA]', '').trim() });
                        } else if (strNome.includes(' / ')) {
                          let partes = strNome.split(' / ');
                          partes.forEach((parte, index) => {
                            let match = parte.match(/(.+?)\s*\((D|N)\)/);
                            if (match) {
                              let nomeExt = match[1].trim();
                              let siglaExt = match[2];
                              if (!nomeExt.includes('[FALTOU]') && !nomeExt.includes('[ATESTADO]')) {
                                profissionaisAtivos.push({ ...p, id: `${p.id}_${index}`, nome: nomeExt, sigla: siglaExt });
                              }
                            }
                          });
                        } else if (strNome.includes('(Cobrindo:')) {
                          let match = strNome.match(/(.+?)\s*\(Cobrindo:/);
                          if (match) {
                            profissionaisAtivos.push({ ...p, nome: match[1].trim() });
                          }
                        } else if (strNome.includes('[FALTOU]') || strNome.includes('[ATESTADO]')) {
                          // Oculta do painel consolidado (Escala Descoberta)
                        } else {
                          profissionaisAtivos.push({ ...p, nome: strNome.trim() });
                        }
                      });

                      return (
                        <div key={cat.id} className="p-4 border border-slate-100 rounded-xl bg-slate-50 flex flex-col hover:shadow-md transition-shadow">
                          <h4 className="text-[10px] font-black text-slate-400 uppercase mb-3 flex justify-between items-center">
                            {cat.id} 
                            {profissionaisAtivos.length > 0 && (
                              <span className="bg-emerald-100 text-emerald-700 px-2 py-0.5 rounded-full">
                                {profissionaisAtivos.length}
                              </span>
                            )}
                          </h4>
                          <div className="space-y-2 flex-grow">
                            {profissionaisAtivos.length === 0 ? (
                              <div className="text-[10px] text-red-400 font-bold italic py-2 bg-red-50 p-2 rounded border border-red-100">
                                Nenhum profissional ativo / Escala Descoberta
                              </div>
                            ) : (
                              profissionaisAtivos
                                .sort((a, b) => {
                                  // 1º critério: cargo especial (visitador/gerência/RT) vai por último
                                  const espA = a.especial ? 1 : 0;
                                  const espB = b.especial ? 1 : 0;
                                  if (espA !== espB) return espA - espB;
                                  // 2º critério: Visitador (V) primeiro entre os especiais
                                  if (a.especial && b.especial) {
                                    if (a.sigla === 'V' && b.sigla !== 'V') return -1;
                                    if (b.sigla === 'V' && a.sigla !== 'V') return 1;
                                  }
                                  return 0;
                                })
                                .map(p => {
                                let corBarra = "border-blue-500";
                                let corFundoSigla = "bg-slate-100";
                                let corTextoSigla = "text-slate-500";

                                if (p.especial) {
                                  corBarra = "border-amber-400";
                                  corFundoSigla = "bg-amber-100";
                                  corTextoSigla = "text-amber-700";
                                } else if (p.sigla === 'V') { 
                                  corBarra = "border-emerald-500"; corFundoSigla = "bg-emerald-100"; corTextoSigla = "text-emerald-700";
                                } else if (p.sigla === 'N') { 
                                  corBarra = "border-indigo-500"; corFundoSigla = "bg-indigo-100"; corTextoSigla = "text-indigo-700";
                                }

                                return (
                                  <div key={p.id} className={`bg-white p-2 rounded shadow-sm border-l-4 ${corBarra} flex justify-between items-center`}>
                                    <div className="text-xs font-bold text-slate-700 truncate pr-2" title={p.nome}>{p.nome}</div>
                                    <div className={`text-[9px] font-black px-1.5 py-0.5 rounded ${corFundoSigla} ${corTextoSigla}`}>
                                      {p.sigla}
                                    </div>
                                  </div>
                                );
                              })
                            )}
                          </div>
                        </div>
                      );
                    })}
                 </div>
              </div>
            ) : modoVisao === 'dia' ? (
              <div className="grid md:grid-cols-2 gap-6">
                <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm">
                  
                  {/* CABEÇALHO DA VISTA DIÁRIA */}
                  <div className="flex justify-between items-center mb-4">
                    <h3 className="font-bold text-slate-800">Grade Diária - {categoriaAtiva}</h3>
                    <button
                      onClick={() => setIsExtraModalOpen(true)}
                      className="bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold py-2 px-3 rounded-xl transition-colors shadow-sm flex items-center gap-1.5"
                      title="Adicionar plantonista extra"
                    >
                      <Plus size={14} /> Adicionar Extra
                    </button>
                  </div>

                  <div className="space-y-4">
                    {isLoadingPlantoes && <div className="p-8 text-center text-slate-400 font-bold animate-pulse bg-slate-50 rounded-xl border border-dashed border-slate-200"><Loader2 className="animate-spin inline mr-2" size={20} /> A carregar a escala da base de dados...</div>}
                    {!isLoadingPlantoes && plantoesDoDia.length === 0 && <div className="p-8 text-center text-slate-500 bg-slate-50 rounded-xl border border-dashed border-slate-200">Nenhum profissional escalado para este dia nesta categoria.</div>}
                    {!isLoadingPlantoes && plantoesDoDia.map((plantao) => {
                      // 🛡️ Blindagem: slots sem nome (formato antigo/criação manual) não podem quebrar o render
                      if (!plantao || !plantao.nome) {
                        console.warn('[SYS4U] Slot sem nome ignorado na vista diária:', plantao);
                        return null;
                      }
                      let corBg = 'bg-slate-50'; let corBorder = 'border-slate-100'; let corText = 'text-slate-600';
                      
                      // Ajuste de cores baseado na sigla ou se for EXTRA/FALTA/ATESTADO
                      if (plantao.nome.includes('[FERIADO]')) { corBg = 'bg-cyan-50'; corBorder = 'border-cyan-200'; corText = 'text-cyan-700'; }
                      else if (plantao.nome.includes('[FOLGA ANIVERSARIO]')) { corBg = 'bg-pink-50'; corBorder = 'border-pink-200'; corText = 'text-pink-700'; }
                      else if (plantao.nome.includes('[FALTOU]')) { corBg = 'bg-red-50'; corBorder = 'border-red-200'; corText = 'text-red-600'; }
                      if (plantao.sigla === 'FE') { corBg = 'bg-cyan-50'; corBorder = 'border-cyan-200'; corText = 'text-cyan-700'; }
                      else if (plantao.sigla === 'FA') { corBg = 'bg-pink-50'; corBorder = 'border-pink-200'; corText = 'text-pink-700'; }
                      else if (plantao.nome.includes('[ATESTADO]')) { corBg = 'bg-orange-50'; corBorder = 'border-orange-200'; corText = 'text-orange-600'; }
                      else if (plantao.nome.includes('[EXTRA]') || plantao.extra === true || plantao.sigla === 'V') { corBg = 'bg-emerald-50'; corBorder = 'border-emerald-100'; corText = 'text-emerald-600'; }
                      else if (plantao.sigla === 'N') { corBg = 'bg-indigo-50'; corBorder = 'border-indigo-100'; corText = 'text-indigo-600'; }
                      else if (plantao.sigla?.includes('D') || plantao.sigla?.includes('M') || plantao.sigla?.includes('T')) { corBg = 'bg-blue-50'; corBorder = 'border-blue-100'; corText = 'text-blue-600'; }

                      return (
                        <div key={plantao.id} className={`p-4 ${corBg} border ${corBorder} rounded-xl relative group`}>
                          <span className={`text-[10px] font-bold ${corText} uppercase`}>
                            {plantao.turno || (plantao.sigla ? `Plantão ${plantao.sigla}` : 'Plantão')} ({plantao.horario || '-'})
                          </span>
                          <div className="text-lg font-black text-slate-800 mt-1">{plantao.nome}</div>
                          <button onClick={() => abrirModalTroca(plantao.id, plantao.dia, `${plantao.turno} (${plantao.horario})`, plantao.nome, plantao.sigla, plantao.extra)} className={`absolute top-4 right-4 z-20 p-2 bg-white/50 hover:bg-white rounded-lg shadow-sm ${corText} transition-all cursor-pointer border ${corBorder}`} title="Gerenciar Plantonista">
                            <Settings size={16} />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
                
                {/* COLUNA DIREITA: Importador e Exportador */}
                <div className="flex flex-col gap-6">
                  <ImportadorEscala categoria={categoriaAtiva} />
                  
                  {/* ==========================================
                      BOTÃO DE AUDITORIA: ESCALA EXECUTADA E RELATÓRIO
                      ========================================== */}
                  <div className="bg-slate-800 p-6 rounded-2xl shadow-sm text-white flex flex-col justify-center border border-slate-700 relative overflow-hidden">
                    {/* Elemento visual de fundo */}
                    <div className="absolute -right-4 -top-4 opacity-10">
                      <FileDown size={100} />
                    </div>
                    
                    <h3 className="font-bold text-lg flex items-center gap-2 mb-2 relative z-10">
                      <FileDown className="text-emerald-400" size={20} /> Fechamento de Escala
                    </h3>
                    <p className="text-xs text-slate-300 mb-5 relative z-10">
                      Gere o relatório final de auditoria com as alterações realizadas.
                    </p>
                    
                    <div className="flex flex-col gap-3 relative z-10">
                      <button 
                        onClick={abrirRelatorioMudancas}
                        className="w-full bg-slate-700 hover:bg-slate-600 border border-slate-600 text-slate-200 font-bold py-2.5 px-4 rounded-xl transition-colors shadow-sm flex justify-center items-center gap-2 text-sm"
                      >
                        <ClipboardList size={16} /> Relatório Mensal de Plantões
                      </button>
                      <button
                        onClick={() => { recarregarFeriados(dataSelecionada.substring(0,4)); setModalFeriadoOpen(true); }}
                        className="w-full bg-slate-700 hover:bg-slate-600 border border-slate-600 text-slate-200 font-bold py-2.5 px-4 rounded-xl transition-colors shadow-sm flex justify-center items-center gap-2 text-sm"
                      >
                        <Calendar size={16} /> Cadastrar Feriados
                      </button>
                    </div>
                  </div>
                </div>
                
              </div>
            ) : (
              <div className="bg-white p-6 rounded-2xl border border-slate-200 shadow-sm overflow-x-auto">
                 <div className="flex justify-between items-center mb-4">
                   <h3 className="font-bold text-slate-800">Grade Mensal - {categoriaAtiva}</h3>
                   <div className="flex items-center gap-2">
                     <span className="text-xs font-bold text-slate-500 uppercase">Mês de Referência:</span>
                     <input type="month" value={dataSelecionada.substring(0, 7)} onChange={(e) => setDataSelecionada(e.target.value + "-01")} className="p-2 border border-slate-200 bg-slate-50 rounded-lg text-sm font-bold text-slate-700 outline-none focus:border-blue-500" />
                     <button onClick={() => {
                       // 🚀 Inicia com TODOS os servidores da profissão ativa pré-selecionados
                       const nomesServidores = [...new Set(
                         (listaProfissionais || [])
                           .filter(prof => categoriasPermitidas(categoriaAtiva).includes(prof.categoria) && prof.nome)
                           .map(prof => prof.nome)
                       )];
                       setServidoresGerados(nomesServidores);
                       setIsGerarEscalaModalOpen(true);
                     }} className="text-xs bg-blue-600 text-white px-3 py-1.5 rounded-lg font-bold hover:bg-blue-700 transition-colors" title="Gerar escala do zero para este mês">
                       ⚡ Gerar Escala
                     </button>
                     <button
                      onClick={() => { setFormFerias({ id: '', nome: '', inicio: dataSelecionada + '-01', qtdDias: 30, tipo: 'Férias' }); setModalFerias(true); }}
                      className="p-1.5 border border-sky-300 bg-sky-50 rounded-lg text-xs font-bold text-sky-700 hover:bg-sky-100"
                      title="Registrar férias ou licença de um servidor"
                      >
                      🗓️ Férias / Licença
                      </button>
                   </div>
                 </div>
                 {/* 🆕 Linha separada: Adicionar servidor colado à direita */}
                 <div className="flex justify-end mb-4">
                  <select
                    value=""
                    onChange={(e) => adicionarLinhaRegular(e.target.value)}
                    className="p-1.5 border border-slate-300 bg-white rounded-lg text-xs font-bold text-slate-700 outline-none focus:border-blue-500"
                    title="Adicionar um servidor à grade (linha com células vazias)"
                  >
                    <option value="">＋ Adicionar servidor</option>
                    {opcoesServidor(categoriaAtiva, plantoesDoMes).map((op) => (
                      <option key={`${op.id}-${op.matricula || 'sem'}`} value={op.rotulo}>
                        {op.rotulo}
                      </option>
                    ))}
                  </select>
                 </div>

                 {/* ===== ESCALA REGULAR ===== */}
                 <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-slate-50">
                        <th className="p-2 border border-slate-200 font-bold text-slate-500 text-left">Profissional</th>
                        {[...Array(getDiasNoMes(dataSelecionada.substring(0, 7)))].map((_, i) => {
                          const diaStr = (i + 1).toString().padStart(2, '0');
                          const sem = getDiaSemana(dataSelecionada.substring(0, 7), diaStr);
                          const fimSemana = sem === 'SÁB' || sem === 'DOM';
                          const { d: qtdD, n: qtdN } = contarPlantonistasDia(diaStr);
                          const temPlantonista = qtdD > 0 || qtdN > 0;
                          const metaTecEnf = /t[eé]c.*enfermagem/i.test(categoriaAtiva || '');
                          const atingiuMeta = metaTecEnf && qtdD === 6 && qtdN === 5;
                          return (
                            <th key={i} className={`p-1 border border-slate-200 text-center w-8 ${fimSemana ? 'bg-slate-100' : ''}`}>
                              <div className={`text-[7px] font-bold leading-none ${atingiuMeta ? 'text-emerald-600' : 'text-slate-400'}`}>
                                {temPlantonista ? `${qtdD}D${qtdN}N` : '\u00A0'}
                              </div>
                              <div className={`text-[7px] font-bold uppercase leading-none ${fimSemana ? 'text-red-400' : 'text-slate-400'}`}>{sem}</div>
                              <div className="text-[10px] font-bold text-slate-500 leading-tight">{diaStr}</div>
                            </th>
                          );
                        })}
                        <th className="p-1 border border-slate-200 text-center bg-slate-200 min-w-[44px]">
                          <div className="text-[7px] font-bold uppercase leading-none text-slate-500">Total</div>
                          <div className="text-[10px] font-bold text-slate-700 leading-tight">Horas</div>
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {isLoadingMes && <tr><td colSpan={getDiasNoMes(dataSelecionada.substring(0, 7)) + 2} className="p-8 text-center text-slate-400 font-bold animate-pulse">A carregar e compilar o mês completo...</td></tr>}
                      {!isLoadingMes && Object.keys(plantoesDoMes).length === 0 && <tr><td colSpan={getDiasNoMes(dataSelecionada.substring(0, 7)) + 2} className="p-8 text-center text-slate-400">Nenhum plantão processado para {dataSelecionada.substring(0,7)}.</td></tr>}

                      {!isLoadingMes && Object.entries(plantoesDoMes).map(([nome, dias]) => {
                        const totalHoras = horasCombinadasPessoa(nome);
                        const feriasDias = diasDeFerias(nome);
                        const motivoLic = motivoLicencaPorDia(nome);
                        // FE / FA / ATM sem turno de origem somam 0h — sinaliza
                        const semHerancaReg = diasSemHeranca(registroRegularComOrigem(nome, dias));
                        const diasSemHerancaSet = new Set(semHerancaReg.map(d => d.dia));
                        // Dias de férias/licença cobrem a célula — não sinaliza neles
                        const diasEmFerias = new Set(
                          Object.keys(feriasDias || {}).filter(d => feriasDias[d])
                        );
                        const avisosVisiveis = semHerancaReg.filter(d => !diasEmFerias.has(d.dia));
                        return (
                        <tr key={nome} className="group hover:bg-slate-50/60 border-b border-slate-100 transition-colors">
                          <td className="p-2 border-r border-slate-200 font-bold text-slate-700 whitespace-nowrap text-[10px] uppercase">
                            <div className="flex items-center gap-1">
                              {nome}
                              <button onClick={() => excluirLinhaRegular(nome)} className="p-1 text-slate-300 hover:text-red-500 rounded hover:bg-red-50 opacity-0 group-hover:opacity-100 transition-opacity" title="Remover esta linha e todos os plantões regulares do mês">
                                <X size={12} />
                              </button>
                            </div>
                          </td>
                          {construirSegmentos(feriasDias, getDiasNoMes(dataSelecionada.substring(0, 7))).map((seg) => {
                            // 🌴 Férias/Licença: UMA célula mesclada cobrindo o período
                            if (seg.tipo === 'ferias' || seg.tipo === 'licenca') {
                              const ehLic = seg.tipo === 'licenca';
                              const motivoSeg = ehLic ? motivosDoSegmento(motivoLic, seg) : '';
                              // Dias do segmento que TÊM plantão registrado: as horas são contadas
                              const diasComSigla = ehLic
                                ? Array.from({ length: seg.len }, (_, k) => String(seg.inicio + k + 1).padStart(2, '0'))
                                    .filter(dd => dias[dd])
                                    .map(dd => `${dd}:${dias[dd]}`)
                                : [];
                              return (
                                <td key={`${seg.tipo}-${seg.inicio}`} colSpan={seg.len}
                                    className={`p-0 border-r border-slate-200 text-center align-middle overflow-hidden ${ehLic ? 'bg-violet-100' : 'bg-sky-100'}`}
                                    title={`${seg.len} dia(s) de ${ehLic ? `licença${motivoSeg ? ` (${motivoSeg})` : ''}` : 'férias'}`
                                      + (diasComSigla.length ? ` · horas preservadas: ${diasComSigla.join(', ')}` : '')
                                      + ` — remova o período na lista para editar estes dias`}>
                                  <div className="flex flex-col items-center justify-center leading-[0.95] h-8 px-0.5 overflow-hidden">
                                    <span className={`font-black text-[7px] tracking-tight select-none ${ehLic ? 'text-violet-700' : 'text-sky-700'}`}>
                                      {ehLic ? 'LICENÇA' : 'FÉRIAS'}
                                    </span>
                                    {motivoSeg && (
                                      <span className="text-[6px] font-bold text-violet-600 truncate w-full select-none">
                                        {motivoSeg}
                                      </span>
                                    )}
                                  </div>
                                </td>
                              );
                            }
                       
                            const i = seg.i;
                            const diaStr = (i + 1).toString().padStart(2, '0');
                            const fimSemana = ['SÁB', 'DOM'].includes(getDiaSemana(dataSelecionada.substring(0, 7), diaStr));
                            const sigla = dias[diaStr];
                            const semHerancaCelula = diasSemHerancaSet.has(diaStr);
                            // 🆕 atestado parcial: empilha turno trabalhado + ATM
                            const partesComposta = partesAtestadoParcial(sigla, DICIONARIO_SIGLAS_DASH);
                            let corLetra = 'text-slate-300'; let corFundo = '';
                            if (sigla) {
                              if (sigla === 'FE') { corLetra = 'text-cyan-700'; corFundo = 'bg-cyan-100'; }
                              else if (sigla === 'FA') { corLetra = 'text-pink-700'; corFundo = 'bg-pink-100'; }
                              else if (sigla === 'ATM') { corLetra = 'text-orange-600'; corFundo = 'bg-orange-50'; }
                              else if (sigla === 'F') { corLetra = 'text-red-600'; corFundo = 'bg-red-50'; }
                              else if (sigla.includes('V')) { corLetra = 'text-emerald-700'; corFundo = 'bg-emerald-50'; }
                              else if (sigla.includes('N')) { corLetra = 'text-indigo-700'; corFundo = 'bg-indigo-50'; }
                              else if (sigla.includes('D') || sigla.includes('M') || sigla.includes('T')) { corLetra = 'text-blue-700'; corFundo = 'bg-blue-50'; }
                              else { corLetra = 'text-slate-700'; corFundo = 'bg-slate-50'; }
                            } 
                            // 🌒 Fim de semana: toda a coluna um tom mais escuro
                            if (fimSemana) {
                              corFundo = corFundo
                                .replace('emerald-50', 'emerald-100')
                                .replace('indigo-50', 'indigo-100')
                                .replace('blue-50', 'blue-100')
                                .replace('slate-50', 'slate-100')
                                .replace('red-50', 'red-100');
                              if (!corFundo) corFundo = 'bg-slate-100';
                            }
                            return (
                              <td key={i} className={`p-0 border-r border-slate-200 text-center ${
                                semHerancaCelula ? 'bg-amber-100 ring-2 ring-inset ring-amber-400' : corFundo
                              }`}>
                                <div className="relative w-full h-8 group">
                                  {partesComposta && (
                                    <div className="absolute inset-0 flex flex-col items-center justify-center leading-[0.8] pointer-events-none group-focus-within:hidden">
                                      <span className="text-[7px] font-black">{partesComposta[0]}</span>
                                      <span className="text-[7px] font-black text-orange-600">ATM</span>
                                    </div>
                                  )}
                                  <input
                                    type="text"
                                    key={`${nome}-${diaStr}-${sigla || 'vazio'}-${refreshChave}`}
                                    defaultValue={sigla || ''}
                                    maxLength={6}
                                    onFocus={(e) => {
                                      e.target.dataset.original = String(e.target.value || '').trim().toUpperCase();
                                    }}
                                    onBlur={(e) => {
                                      const digitado = String(e.target.value || '').trim().toUpperCase();
                                      if (digitado === e.target.dataset.original) return;
                                      const especiais = ['FE', 'FA', 'ATM', 'F'];
                                      const valido = !digitado
                                        || especiais.includes(digitado)
                                        || !!DICIONARIO_SIGLAS_DASH[digitado]
                                        || ehAtestadoParcial(digitado, DICIONARIO_SIGLAS_DASH);
                                      if (!valido) {
                                        alert(
                                          `Sigla "${digitado}" inválida.\n\nUse um turno ` +
                                          `(${Object.keys(DICIONARIO_SIGLAS_DASH).join(', ')}), ` +
                                          `${especiais.join(' / ')} ou <turno>ATM (ex.: DATM).`
                                        );
                                        e.target.value = sigla || '';
                                        return;
                                      }
                                      salvarEdicaoCelula(nome, diaStr, sigla, digitado);
                                    }}
                                    onKeyDown={moverFocoGrade}
                                    placeholder="—"
                                    className={`absolute inset-0 w-full h-8 text-center font-black text-xs bg-transparent cursor-text outline-none hover:brightness-95 placeholder:text-slate-300 ${
                                      partesComposta
                                        ? 'text-transparent focus:text-slate-700 focus:bg-white'
                                        : semHerancaCelula ? 'text-amber-700' : corLetra
                                    }`}
                                    title={semHerancaCelula
                                      ? `${String(sigla || '').toUpperCase()} sem turno de origem — este dia soma 0h.`
                                      : partesComposta
                                      ? `${partesComposta[0]} + ATM (atestado parcial) — carga do plantão original mantida`
                                      : 'Digite a sigla e clique fora ou use as setas para navegar (salva automaticamente)'}
                                  />
                                </div>
                              </td>
                            );
                          })}
                          <td className={`p-1 border-l-2 border-l-slate-300 border-r border-slate-200 text-center ${
                            avisosVisiveis.length > 0 ? 'bg-amber-100' : 'bg-slate-100'
                          }`}>
                            <span className={`font-black text-sm inline-flex items-center justify-center gap-0.5 ${
                              avisosVisiveis.length > 0 ? 'text-amber-700'
                              : totalHoras === 144 ? 'text-emerald-600'
                              : totalHoras > 0 ? 'text-slate-800' : 'text-slate-300'
                            }`}>
                              {totalHoras}h
                              {avisosVisiveis.length > 0 && (
                                <span title={`Sem turno de origem (0h): ${avisosVisiveis.map(d => `dia ${d.dia} (${d.sigla})`).join(', ')}`}>
                                  ⚠
                                </span>
                              )}
                            </span>
                          </td>
                        </tr>
                        );
                      })}
                    </tbody>
                 </table>
                 <p className="text-right text-[10px] text-slate-400 mt-4 font-bold uppercase">
                   Total de {Object.keys(plantoesDoMes).length} profissionais com plantões regulares em {dataSelecionada.substring(0,7)}
                 </p>
                 {/* ===== ESCALA DE EXTRAS (seção separada, editável) ===== */}
                 {!isLoadingMes && (
                   <div className="mt-8">
                     <div className="flex justify-between items-center mb-3 pb-2 border-b-2 border-amber-300">
                       <h4 className="font-bold text-amber-700 text-sm flex items-center gap-1">
                         🚩 Plantões Extras — {categoriaAtiva}
                       </h4>
                       <div className="flex items-center gap-2">
                         <span className="text-xs font-bold text-amber-600 uppercase">
                           {Object.keys(extrasDoMes).length} profissional(is) com extras
                         </span>
                        <select
                          value=""
                          onChange={(e) => adicionarLinhaExtra(e.target.value)}
                          className="p-1.5 border border-amber-300 bg-amber-50 rounded-lg text-xs font-bold text-amber-700 outline-none focus:border-amber-500"
                          title="Adicionar um servidor à tabela de extras (linha com células vazias)"
                        >
                          <option value="">＋ Adicionar servidor ao extras</option>
                          {opcoesServidor(categoriaAtiva, extrasDoMes).map((op) => (
                            <option key={`${op.id}-${op.matricula || 'sem'}`} value={op.rotulo}>
                              {op.rotulo}
                            </option>
                          ))}
                        </select>
                       </div>
                     </div>
                     <table className="w-full text-xs border-collapse">
                        <thead>
                          <tr className="bg-amber-50">
                            <th className="p-2 border border-amber-200 font-bold text-amber-700 text-left">Profissional</th>
                            {[...Array(getDiasNoMes(dataSelecionada.substring(0, 7)))].map((_, i) => {
                              const diaStr = (i + 1).toString().padStart(2, '0');
                              const sem = getDiaSemana(dataSelecionada.substring(0, 7), diaStr);
                              const fimSemana = sem === 'SÁB' || sem === 'DOM';
                              return (
                                <th key={i} className={`p-1 border border-amber-200 text-center w-8 ${fimSemana ? 'bg-amber-100' : ''}`}>
                                  <div className={`text-[7px] font-bold uppercase leading-none ${fimSemana ? 'text-red-400' : 'text-amber-400'}`}>{sem}</div>
                                  <div className="text-[10px] font-bold text-amber-600 leading-tight">{diaStr}</div>
                                </th>
                              );
                            })}
                            <th className="p-1 border border-amber-200 text-center bg-amber-200 min-w-[44px]">
                              <div className="text-[7px] font-bold uppercase leading-none text-amber-700">Total</div>
                              <div className="text-[10px] font-bold text-amber-800 leading-tight">Horas</div>
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {Object.keys(extrasDoMes).length === 0 && <tr><td colSpan={getDiasNoMes(dataSelecionada.substring(0, 7)) + 2} className="p-4 text-center text-amber-500 text-xs">Nenhum plantão extra neste mês. Use "＋ Adicionar servidor ao extras" ou importe pela planilha (linha EXTRA).</td></tr>}
                          {Object.entries(extrasDoMes).map(([nome, dias]) => {
                            const totalHoras = somarHorasMes(dias);
                            return (
                            <tr key={nome} className="group hover:bg-amber-50/60 border-b border-amber-100 transition-colors">
                              <td className="p-2 border-r border-amber-200 font-bold text-amber-800 whitespace-nowrap text-[10px] uppercase">
                                <div className="flex items-center gap-1">
                                  {nome}
                                  <button onClick={() => excluirLinhaExtra(nome)} className="p-1 text-slate-300 hover:text-red-500 rounded hover:bg-red-50 opacity-0 group-hover:opacity-100 transition-opacity" title="Remover esta linha e todos os extras do mês">
                                    <X size={12} />
                                  </button>
                                </div>
                              </td>
                              {[...Array(getDiasNoMes(dataSelecionada.substring(0, 7)))].map((_, i) => {
                                const diaStr = (i + 1).toString().padStart(2, '0');
                                const fimSemana = ['SÁB', 'DOM'].includes(getDiaSemana(dataSelecionada.substring(0, 7), diaStr));
                                const sigla = dias[diaStr];
                                let corLetra = 'text-slate-300'; let corFundo = '';
                                if (sigla) {
                                  if (sigla.includes('V')) { corLetra = 'text-emerald-700'; corFundo = 'bg-emerald-50'; }
                                  else if (sigla.includes('N')) { corLetra = 'text-indigo-700'; corFundo = 'bg-indigo-50'; }
                                  else if (sigla.includes('D') || sigla.includes('M') || sigla.includes('T')) { corLetra = 'text-blue-700'; corFundo = 'bg-blue-50'; }
                                  else { corLetra = 'text-amber-700'; corFundo = 'bg-amber-50'; }
                                }
                                // 🌒 Fim de semana: toda a coluna um tom mais escuro
                                if (fimSemana) {
                                  corFundo = corFundo
                                    .replace('emerald-50', 'emerald-100')
                                    .replace('indigo-50', 'indigo-100')
                                    .replace('blue-50', 'blue-100')
                                    .replace('amber-50', 'amber-100')
                                    .replace('slate-50', 'slate-100');
                                  if (!corFundo) corFundo = 'bg-amber-100';
                                }
                                return (
                                  <td key={i} className={`p-0 border-r border-amber-100 text-center ${corFundo}`}>
                                    <input
                                      type="text"
                                      key={`${nome}-${diaStr}-${sigla || 'vazio'}-${refreshChave}`}
                                      defaultValue={sigla || ''}
                                      maxLength={3}
                                      onFocus={(e) => {
                                        e.target.dataset.original = String(e.target.value || '').trim().toUpperCase();
                                      }}
                                      onBlur={(e) => {
                                        const digitado = String(e.target.value || '').trim().toUpperCase();
                                        if (digitado === e.target.dataset.original) return;
                                        salvarEdicaoCelulaExtra(nome, diaStr, sigla, digitado);
                                      }}
                                      onKeyDown={moverFocoGrade}
                                      placeholder="—"
                                      className={`w-full h-8 text-center font-black text-xs bg-transparent cursor-text outline-none hover:brightness-95 placeholder:text-slate-300 ${corLetra}`}
                                      title="Digite a sigla extra e clique fora ou use as setas para navegar (salva automaticamente)"
                                    />
                                  </td>
                                );
                              })}
                              <td className="p-1 border-l-2 border-l-amber-300 border-r border-amber-100 text-center bg-amber-100">
                                <span className={`font-black text-sm ${totalHoras > 0 ? 'text-slate-800' : 'text-slate-300'}`}>
                                  {totalHoras}h
                                </span>
                              </td>
                            </tr>
                            );
                          })}
                        </tbody>
                     </table>
                    {feriasMes.length > 0 && (
                      <div className="mt-4 p-3 bg-sky-50 border border-sky-200 rounded-lg">
                        <h5 className="text-xs font-bold text-sky-700 uppercase mb-2">
                          🗓️ Férias e licenças registradas neste mês — em FÉRIAS os plantões dos dias cobertos são removidos; em LICENÇA as horas são mantidas
                        </h5>
                        <ul className="space-y-1">
                          {[...feriasMes]
                            .sort((a, b) => String(a.inicio).localeCompare(String(b.inicio)))
                            .map((f) => {
                              const ehLicenca = f.tipo === 'Licença';
                              const [aa, mm, dd] = String(f.inicio).split('-');
                              return (
                                <li key={f.id || f.nome} className="flex items-center justify-between text-xs text-slate-600 group">
                                  <span className="flex items-center gap-2 flex-wrap">
                                    <span className={`px-1.5 py-0.5 rounded text-[9px] font-black uppercase ${ehLicenca ? 'bg-violet-200 text-violet-800' : 'bg-sky-200 text-sky-800'}`}>
                                      {ehLicenca ? '⚕️ Licença' : '🌴 Férias'}
                                    </span>
                                    <b>{f.nome}</b>
                                    <span>— {dd}-{mm}-{aa}, {f.dias} dias{f.motivo ? ` · ${f.motivo}` : ''}</span>
                                  </span>
                                  <span className="flex items-center gap-1">
                                    <button
                                      onClick={() => {
                                        setFormFerias({ id: f.id || '', nome: f.nome, inicio: f.inicio, qtdDias: f.dias, tipo: f.tipo || 'Férias', motivo: f.motivo || '' });
                                        setModalFerias(true);
                                      }}
                                      className="p-1 text-slate-300 hover:text-sky-600 rounded hover:bg-sky-100 transition-colors"
                                      title="Editar este período"
                                    >
                                      ✏️
                                    </button>
                                    <button
                                      onClick={() => {
                                        if (!window.confirm(`Remover o período de ${f.nome}?\\n\\nOs plantões já apagados por este período NÃO serão restaurados automaticamente.`)) return;
                                        salvarFeriasMes(feriasMes.filter(x => (x.id || x.nome) !== (f.id || f.nome)), f);
                                      }}
                                      className="p-1 text-slate-300 hover:text-red-500 rounded hover:bg-red-50 transition-colors"
                                      title="Remover este período"
                                    >
                                      <X size={12} />
                                    </button>
                                  </span>
                                </li>
                              );
                            })}
                        </ul>
                      </div>
                    )}
                   </div>
                 )}

                 {/* ===== TABELAS ESPECIAIS: VISITADOR/RT (médicos) e GERÊNCIA DE ENFERMAGEM (enfermeiros) ===== */}
                 {['Médico', 'Enfermeiro', 'Fisioterapeuta', 'Farmácia'].includes(categoriaAtiva) && !isLoadingMes && (
                   <div className="mt-8">
                     <h4 className="font-bold text-slate-600 uppercase text-xs tracking-wide mb-2">
                       {categoriaAtiva === 'Médico' ? 'Visitador e Responsável Técnico' : categoriaAtiva === 'Fisioterapeuta' ? 'RT da Fisioterapia' : categoriaAtiva === 'Farmácia' ? 'Gerência de Farmácia' : 'Gerência de Enfermagem'}
                     </h4>

                     {/* Lista de configs dirigindo a(s) tabela(s) desta categoria */}
                     {(categoriaAtiva === 'Médico'
                       ? [
                           { campo: 'visitador', titulo: 'Visitador', letra: 'V',
                             dados: visitadorMes, salvar: salvarEspecial,
                             bgCell: 'bg-emerald-50', bgCellFS: 'bg-emerald-100' },
                           { campo: 'responsavelTecnico', titulo: 'Responsável Técnico', letra: 'T',
                             dados: responsavelTecnicoMes, salvar: salvarEspecial,
                             bgCell: 'bg-emerald-50', bgCellFS: 'bg-emerald-100' }
                         ]
                       : categoriaAtiva === 'Fisioterapeuta'
                       ? [
                           { campo: 'responsavelTecnico', titulo: 'RT da Fisioterapia', letra: 'T',
                             dados: responsavelTecnicoMes, salvar: salvarEspecial,
                             bgCell: 'bg-sky-50', bgCellFS: 'bg-sky-100' }
                         ]
                       : categoriaAtiva === 'Farmácia'
                       ? [
                           { campo: 'gerenciaFarmacia', titulo: 'Gerência de Farmácia', letra: 'G',
                             dados: gerenciaFarmaciaMes, salvar: salvarEspecial,
                             bgCell: 'bg-teal-50', bgCellFS: 'bg-teal-100' }
                         ]
                       : [
                           { campo: 'gerenciaEnfermagem', titulo: 'Gerência de Enfermagem', letra: 'G',
                             dados: gerenciaEnfermagemMes, salvar: salvarEspecial,
                             bgCell: 'bg-teal-50', bgCellFS: 'bg-teal-100' }
                         ]
                     ).map(cfg => {
                       const totalEsp = horasCombinadasPessoa(cfg.dados?.nome || '');
                       const feriasEsp = diasDeFerias(cfg.dados?.nome || '');
                       const motivoEsp = motivoLicencaPorDia(cfg.dados?.nome || '');
                       const semHerancaEsp = diasSemHeranca(cfg.dados);
                       return (
                         <div key={cfg.campo} className="mb-6">
                           <table className="w-full text-xs border-collapse table-fixed">
                             <thead>
                               <tr className="bg-slate-100">
                                 <th className="p-2 border border-slate-200 w-[240px] text-left text-[10px] uppercase text-slate-500">{cfg.titulo}</th>
                                 {[...Array(getDiasNoMes(dataSelecionada.substring(0, 7)))].map((_, i) => {
                                   const diaStr = (i + 1).toString().padStart(2, '0');
                                   const fimSemana = ['SÁB', 'DOM'].includes(getDiaSemana(dataSelecionada.substring(0, 7), diaStr));
                                   return (
                                     <th key={i} className={`p-1 border border-slate-200 text-center text-[10px] ${fimSemana ? 'bg-slate-200 text-slate-600' : 'text-slate-500'}`}>{i + 1}</th>
                                   );
                                 })}
                                 <th className="p-2 border border-slate-200 w-16 text-center text-[10px] uppercase text-slate-500">Horas</th>
                               </tr>
                             </thead>
                             <tbody>
                               <tr>
                                 {/* Nome: select + X */}
                                 <td className="p-2 border-r border-slate-200 whitespace-nowrap">
                                   <div className="flex items-center gap-1">
                                     <select
                                       value={cfg.dados?.nome || ''}
                                       onChange={(e) => {
                                         const novoNome = String(e.target.value || '').trim().toUpperCase();
                                         if (novoNome === (cfg.dados?.nome || '')) return;
                                         if (!novoNome && cfg.dados?.dias && Object.keys(cfg.dados.dias).length > 0) {
                                           if (!window.confirm('Limpar o nome apaga também todas as marcas de dias deste campo. Continuar?')) return;
                                         }
                                         salvarEspecial(cfg.campo, { nome: novoNome });
                                       }}
                                       className="min-w-[200px] p-1.5 bg-transparent font-bold text-[10px] uppercase text-slate-700 outline-none focus:bg-white focus:ring-1 focus:ring-slate-300 rounded"
                                       title={`Selecione o ${cfg.titulo.toLowerCase()} (o nome gravado inclui a matrícula para somar com a linha regular)`}
                                     >
                                       <option value="">— Selecione o {cfg.titulo.toLowerCase()} —</option>
                                       {listaProfissionais
                                         .filter(prof => (prof.categoria === categoriaAtiva
                                           || (categoriaAtiva === 'Farmácia' && prof.categoria === 'Gerência de Farmácia'))
                                           && prof.nome)
                                         .map((prof) => (
                                           <option key={prof.id} value={prof.nome.toUpperCase()}>{prof.nome.toUpperCase()}</option>
                                         ))}
                                       {cfg.dados?.nome && !listaProfissionais.some(p => p.nome.toUpperCase() === cfg.dados.nome) && (
                                         <option value={cfg.dados.nome}>{cfg.dados.nome}</option>
                                       )}
                                     </select>
                                     <button
                                       onClick={() => {
                                         if (!cfg.dados?.nome) return;
                                         if (cfg.dados?.dias && Object.keys(cfg.dados.dias).length > 0) {
                                           if (!window.confirm(`Limpar a linha do ${cfg.titulo.toLowerCase()}?\n\nO nome e todas as marcas de dias serão apagados.`)) return;
                                         }
                                         salvarEspecial(cfg.campo, { nome: '' });
                                       }}
                                       className="p-1 text-slate-300 hover:text-red-500 rounded hover:bg-red-50 transition-colors"
                                       title="Limpar esta linha (nome e dias)"
                                     >
                                       <X size={12} />
                                     </button>
                                   </div>
                                 </td>

                                 {/* Células de dia — com férias mescladas */}
                                 {construirSegmentos(feriasEsp, getDiasNoMes(dataSelecionada.substring(0, 7))).map((seg) => {
                                   if (seg.tipo === 'ferias' || seg.tipo === 'licenca') {
                                     const ehLic = seg.tipo === 'licenca';
                                     const motivoSeg = ehLic ? motivosDoSegmento(motivoEsp, seg) : '';
                                     const diasComSigla = ehLic
                                       ? Array.from({ length: seg.len }, (_, k) => String(seg.inicio + k + 1).padStart(2, '0'))
                                           .filter(dd => cfg.dados?.dias?.[dd])
                                           .map(dd => `${dd}:${cfg.dados.dias[dd]}`)
                                       : [];
                                     return (
                                       <td key={`${seg.tipo}-${seg.inicio}`} colSpan={seg.len}
                                           className={`p-0 border-r border-slate-200 text-center align-middle overflow-hidden ${ehLic ? 'bg-violet-100' : 'bg-sky-100'}`}
                                           title={`${seg.len} dia(s) de ${ehLic ? `licença${motivoSeg ? ` (${motivoSeg})` : ''}` : 'férias'}`
                                             + (diasComSigla.length ? ` · horas preservadas: ${diasComSigla.join(', ')}` : '')
                                             + ` — remova o período na lista para editar estes dias`}>
                                         <div className="flex flex-col items-center justify-center leading-[0.95] h-8 px-0.5 overflow-hidden">
                                           <span className={`font-black text-[7px] tracking-tight select-none ${ehLic ? 'text-violet-700' : 'text-sky-700'}`}>
                                             {ehLic ? 'LICENÇA' : 'FÉRIAS'}
                                           </span>
                                           {motivoSeg && (
                                             <span className="text-[6px] font-bold text-violet-600 truncate w-full select-none">
                                               {motivoSeg}
                                             </span>
                                           )}
                                         </div>
                                       </td>
                                     );
                                   }
                                   const i = seg.i;
                                   const diaStr = (i + 1).toString().padStart(2, '0');
                                   const fimSemana = ['SÁB', 'DOM'].includes(getDiaSemana(dataSelecionada.substring(0, 7), diaStr));
                                   const marca = cfg.dados?.dias?.[diaStr] || '';
                                   const siglaMarca = String(marca).trim().toUpperCase();
                                   // FE/FA herdam a carga do turno que estava na célula. Sem origem
                                   // registrada o dia soma 0h — sinaliza para não passar em silêncio.
                                   const origemHeranca = String(cfg.dados?.siglaOriginalPorDia?.[diaStr] || '').trim().toUpperCase();
                                   const semHeranca = SIGLAS_QUE_HERDAM.includes(siglaMarca)
                                     && !DICIONARIO_SIGLAS_DASH[origemHeranca];
                                   const corSigla = siglaMarca === 'F' ? 'bg-red-50'
                                     : siglaMarca === 'ATM' ? 'bg-orange-50'
                                     : '';
                                   return (
                                     <td key={i} className={`p-0 border-r border-slate-200 text-center ${
                                       semHeranca
                                         ? 'bg-amber-100 ring-2 ring-inset ring-amber-400'
                                         : marca ? (corSigla || cfg.bgCell) : fimSemana ? cfg.bgCellFS : ''
                                     }`}>
                                       <input
                                         type="text"
                                         key={`${cfg.campo}-${diaStr}-${marca}-${dataSelecionada}`}
                                         defaultValue={marca}
                                         maxLength={3}
                                         onFocus={(e) => {
                                           e.target.dataset.original = String(e.target.value || '').trim().toUpperCase();
                                         }}
                                         onBlur={(e) => {
                                           const digitado = String(e.target.value || '').trim().toUpperCase();
                                           if (digitado === e.target.dataset.original) return;
                                           // Aceita turnos do dicionário + as siglas especiais:
                                           // F = falta (zera) · FE/FA/ATM = preservam a carga anterior.
                                           const SIGLAS_ESPECIAIS = [...SIGLAS_QUE_HERDAM, ...SIGLAS_QUE_ZERAM];
                                           if (digitado && !SIGLAS_ESPECIAIS.includes(digitado) && !DICIONARIO_SIGLAS_DASH[digitado]) {
                                             alert(`Sigla "${digitado}" inválida.\n\nUse um turno (${Object.keys(DICIONARIO_SIGLAS_DASH).join(', ')}) ou ${SIGLAS_ESPECIAIS.join(' / ')}.`);
                                             e.target.value = marca;
                                             return;
                                           }
                                           salvarEspecial(cfg.campo, { dia: diaStr, valor: digitado });
                                         }}
                                         onKeyDown={moverFocoGrade}
                                         placeholder="—"
                                         className={`w-full h-8 text-center font-black text-xs bg-transparent cursor-text outline-none hover:brightness-95 placeholder:text-slate-300 ${
                                           siglaMarca === 'F' ? 'text-red-600'
                                           : siglaMarca === 'ATM' ? 'text-orange-600'
                                           : semHeranca ? 'text-amber-700'
                                           : marca ? 'text-slate-700' : 'text-slate-300'
                                         }`}
                                         title={semHeranca
                                           ? `${siglaMarca} sem turno de origem — este dia soma 0h. Digite o turno real (D, N, M...) e marque ${siglaMarca} novamente.`
                                           : siglaMarca === 'F'
                                           ? 'Falta — este dia não soma horas'
                                           : `Digite "${cfg.letra}" e clique fora ou use as setas para navegar (salva automaticamente)`}
                                       />
                                     </td>
                                   );
                                 })}

                                 {/* Total de horas combinadas (regular + este campo) */}
                                 <td className={`p-0 border-l border-slate-200 text-center font-black text-xs ${
                                   semHerancaEsp.length > 0
                                     ? 'text-amber-600 bg-amber-50'
                                     : totalEsp === 144 ? 'text-green-600 bg-green-50' : 'text-slate-700'
                                 }`}>
                                   <div className="h-8 flex items-center justify-center gap-0.5">
                                     {totalEsp}h
                                     {semHerancaEsp.length > 0 && (
                                       <span title={`FE/FA sem turno de origem (0h): ${semHerancaEsp.map(d => `dia ${d.dia} (${d.sigla})`).join(', ')}`}>
                                         ⚠
                                       </span>
                                     )}
                                   </div>
                                 </td>
                               </tr>
                             </tbody>
                           </table>
                         </div>
                       );
                     })}
                   </div>
                 )}
              </div>
            )}
          </div>

          {/* ============================================== */}
          {/* 1. MODAL DE EDIÇÃO / FALTAS / ATESTADOS          */}
          {/* ============================================== */}
          {isEditModalOpen && plantaoEditado && (
            <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 z-50">
              <div className="bg-white rounded-3xl shadow-2xl w-full max-w-md overflow-hidden animate-fadeIn">
                <div className="bg-slate-800 p-5 flex justify-between items-center text-white">
                  <div><h3 className="font-black text-lg">Gerenciar Plantão</h3><p className="text-slate-300 text-xs">Substituição e Ocorrências</p></div>
                  <button onClick={() => fecharModalEdicao()} className="hover:bg-white/20 p-2 rounded-full transition-colors text-white font-bold">FECHAR</button>
                </div>
                
                <div className="p-6 space-y-4">
                  <div><div className="text-xs font-bold text-slate-400 uppercase">Turno / Plantonista Atual</div><div className="font-bold text-slate-700">{plantaoEditado.turno} - {plantaoEditado.nomeAtual}</div></div>

                  {/* OCULTA AS OCORRÊNCIAS E O SELETOR DE PROFISSIONAL QUANDO O SELETOR DE EXCLUSÃO ESTÁ ABERTO */}
                  {!mostrarSeletorExclusao && (
                    <>                 
                  {/* BOTÕES DE OCORRÊNCIA MÉDICA */}
                  <div className="pt-2 border-t border-slate-100">
                    <label className="block text-sm font-bold text-blue-600 mb-2">O que ocorreu?</label>
                    <div className="flex gap-2">
                      <button onClick={() => setStatusPlantonista('Normal')} className={`flex-1 py-2 text-xs font-bold rounded-lg border ${statusPlantonista === 'Normal' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-500 border-slate-300'}`}>Troca</button>
                      <button onClick={() => setStatusPlantonista('Atestado')} className={`flex-1 py-2 text-xs font-bold rounded-lg border ${statusPlantonista === 'Atestado' ? 'bg-orange-500 text-white border-orange-500' : 'bg-white text-slate-500 border-slate-300'}`}>Atestado</button>
                      <button onClick={() => setStatusPlantonista('Feriado')} className={`flex-1 py-2 text-xs font-bold rounded-lg border ${statusPlantonista === 'Feriado' ? 'bg-cyan-600 text-white border-cyan-600' : 'bg-white text-slate-500 border-slate-300'}`}>Feriado</button>
                      <button onClick={() => setStatusPlantonista('Folga Aniv')} className={`flex-1 py-2 text-xs font-bold rounded-lg border ${statusPlantonista === 'Folga Aniv' ? 'bg-pink-600 text-white border-pink-600' : 'bg-white text-slate-500 border-slate-300'}`}>Folga Aniv</button>
                      <button onClick={() => setStatusPlantonista('Falta')} className={`flex-1 py-2 text-xs font-bold rounded-lg border ${statusPlantonista === 'Falta' ? 'bg-red-600 text-white border-red-600' : 'bg-white text-slate-500 border-slate-300'}`}>Falta</button>
                    </div>
                  </div>

                  {/* LÓGICA DE DESMEMBRAMENTO (Só aparece se for DN e se NÃO for falta) */}
                  {(plantaoEditado.turno === 'DN' || plantaoEditado.turno?.toUpperCase().includes('24H')) && statusPlantonista !== 'Falta' && (
                    <div className="pt-2 border-t border-slate-100 animate-fadeIn">
                      <label className="block text-sm font-bold text-blue-600 mb-2">Qual período?</label>
                      <div className="flex flex-col gap-2">
                        <label className="flex items-center gap-2 text-sm font-bold text-slate-600 cursor-pointer hover:bg-slate-50 p-1 rounded transition-colors"><input type="radio" value="Total" checked={tipoTrocaPlantao === 'Total'} onChange={(e) => setTipoTrocaPlantao(e.target.value)} className="w-4 h-4 text-blue-600 focus:ring-blue-500" /> Plantão Completo</label>
                        <label className="flex items-center gap-2 text-sm font-bold text-slate-600 cursor-pointer hover:bg-slate-50 p-1 rounded transition-colors"><input type="radio" value="Dia" checked={tipoTrocaPlantao === 'Dia'} onChange={(e) => setTipoTrocaPlantao(e.target.value)} className="w-4 h-4 text-blue-600 focus:ring-blue-500" /> Somente Dia (D)</label>
                        <label className="flex items-center gap-2 text-sm font-bold text-slate-600 cursor-pointer hover:bg-slate-50 p-1 rounded transition-colors"><input type="radio" value="Noite" checked={tipoTrocaPlantao === 'Noite'} onChange={(e) => setTipoTrocaPlantao(e.target.value)} className="w-4 h-4 text-blue-600 focus:ring-blue-500" /> Somente Noite (N)</label>
                      </div>
                    </div>
                  )}

                  {/* SELETOR DINÂMICO DE PROFISSIONAL (SÓ APARECE NA TROCA NORMAL) */}
                  {statusPlantonista === 'Normal' && (
                    <div className="pt-2 border-t border-slate-100 animate-fadeIn">
                      <label className="block text-sm font-bold text-blue-600 mb-1">
                        Novo Plantonista Assumindo:
                      </label>
                      <select 
                        value={novoPlantonista} 
                        onChange={(e) => setNovoPlantonista(e.target.value)} 
                        className="w-full p-3 bg-blue-50 border border-blue-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-slate-800 font-bold"
                      >
                        <option value="">Selecione o profissional...</option>
                        
                        {listaProfissionais
                          .filter(prof => {
                            // Na aba Téc. Hemodiálise não há profissionais próprios:
                            // o quadro é coberto pelos Téc. Enfermagem.
                            if (categoriaAtiva === "Téc. Hemodiálise") {
                              return prof.categoria === "Téc. Enfermagem";
                            }
                            return prof.categoria === categoriaAtiva;
                          })
                          .sort((a, b) => String(a.nome || "").localeCompare(String(b.nome || "")))
                          .map((prof) => (
                            <option key={prof.id} value={prof.nome}>
                              {prof.nome}
                            </option>
                          ))}
                      </select>
                    </div>
                  )}
                    </>
                  )}                  
                  {/* SELETOR INDEPENDENTE DE EXCLUSÃO (abre ao clicar em "Excluir da Escala") */}
                  {mostrarSeletorExclusao && (
                    <div className="pt-2 border-t border-slate-100 animate-fadeIn bg-red-50/50 rounded-xl p-3">
                      <label className="block text-sm font-bold text-red-600 mb-2">
                        Excluir qual período?
                      </label>
                      <div className="flex flex-col gap-2">
                        <label className="flex items-center gap-2 text-sm font-bold text-slate-600 cursor-pointer hover:bg-white p-1 rounded transition-colors">
                          <input type="radio" value="Total" checked={tipoExclusaoPlantao === 'Total'} onChange={(e) => setTipoExclusaoPlantao(e.target.value)} className="w-4 h-4 text-red-600 focus:ring-red-500" />
                          Plantão Completo
                        </label>
                        <label className="flex items-center gap-2 text-sm font-bold text-slate-600 cursor-pointer hover:bg-white p-1 rounded transition-colors">
                          <input type="radio" value="Dia" checked={tipoExclusaoPlantao === 'Dia'} onChange={(e) => setTipoExclusaoPlantao(e.target.value)} className="w-4 h-4 text-red-600 focus:ring-red-500" />
                          Somente Dia (D)
                        </label>
                        <label className="flex items-center gap-2 text-sm font-bold text-slate-600 cursor-pointer hover:bg-white p-1 rounded transition-colors">
                          <input type="radio" value="Noite" checked={tipoExclusaoPlantao === 'Noite'} onChange={(e) => setTipoExclusaoPlantao(e.target.value)} className="w-4 h-4 text-red-600 focus:ring-red-500" />
                          Somente Noite (N)
                        </label>
                      </div>
                    </div>
                  )}                  
                </div>

                {/* RODAPÉ — muda conforme o modo. No modo exclusão mostram-se
                    apenas Cancelar / Confirmar Exclusão, escondendo os 3 botões
                    originais (Excluir da Escala, Cancelar, Confirmar Alteração). */}
                {mostrarSeletorExclusao ? (
                  <div className="p-4 bg-red-50 border-t border-red-100 flex items-center justify-between gap-2">
                    <button
                      onClick={() => setMostrarSeletorExclusao(false)}
                      className="px-4 py-2 text-sm font-bold text-slate-600 hover:text-slate-800"
                    >
                      ← Voltar
                    </button>
                    <button
                      onClick={excluirPlantonista}
                      className="px-6 py-2 bg-red-600 hover:bg-red-700 text-white text-sm font-bold rounded-xl transition-colors shadow-sm"
                    >
                      Confirmar Exclusão
                    </button>
                  </div>
                ) : (
                  <div className="p-4 bg-slate-50 border-t border-slate-100 flex items-center justify-between gap-2">
                    <button
                      onClick={() => {
                        setTipoExclusaoPlantao('Total'); // reseta para Total ao abrir
                        setMostrarSeletorExclusao(true);
                      }}
                      className="px-4 py-2 text-sm font-bold text-red-600 hover:bg-red-50 rounded-xl transition-colors border border-red-200"
                    >
                      Excluir da Escala
                    </button>
                    <div className="flex gap-2">
                      <button onClick={() => fecharModalEdicao()} className="px-4 py-2 text-sm font-bold text-slate-500 hover:text-slate-700">Cancelar</button>
                      <button onClick={salvarTrocaPlantao} className="px-6 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-bold rounded-xl transition-colors shadow-sm">Confirmar Alteração</button>
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ============================================== */}
          {/* 2. NOVO: MODAL DE PLANTONISTA EXTRA              */}
          {/* ============================================== */}
          {isExtraModalOpen && (
            <div className="fixed inset-0 bg-slate-900/40 backdrop-blur-sm flex items-center justify-center p-4 z-50">
              <div className="bg-white rounded-3xl shadow-2xl w-full max-w-sm overflow-hidden animate-fadeIn">
                <div className="bg-emerald-600 p-5 flex justify-between items-center text-white">
                  <div><h3 className="font-black text-lg">Adicionar Extra</h3><p className="text-emerald-100 text-xs">Reforço para a UTI</p></div>
                  <button onClick={() => setIsExtraModalOpen(false)} className="hover:bg-black/20 p-2 rounded-full transition-colors text-white font-bold">FECHAR</button>
                </div>
                <div className="p-6 space-y-4">
                  <div>
                    <label className="block text-sm font-bold text-emerald-700 mb-2">Turno do Reforço:</label>
                    <select value={extraTurno} onChange={(e) => setExtraTurno(e.target.value)} className="w-full p-3 bg-emerald-50 border border-emerald-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none font-bold text-slate-700">
                      <option value="DN">DN (24 Horas)</option>
                      <option value="D">D (Somente Dia)</option>
                      <option value="N">N (Somente Noite)</option>
                      <option value="M">M (Somente Manhã — 07h às 13h)</option>
                      <option value="T">T (Somente Tarde — 13h às 19h)</option>
                    </select>
                  </div>
                  <div>
                    {/* Label dinâmica baseada na categoria ativa */}
                    <label className="block text-sm font-bold text-emerald-700 mb-2">
                      Nome do {categoriaAtiva} Extra:
                    </label>
                    <select 
                      value={extraNome} 
                      onChange={(e) => setExtraNome(e.target.value)} 
                      className="w-full p-3 bg-emerald-50 border border-emerald-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none text-slate-800 font-bold"
                    >
                      <option value="">Selecione o reforço...</option>
                      
                      {/* 🔥 Filtra a lista geral pela categoria que o gestor está visualizando */}
                      {listaProfissionais
                        .filter(prof => {
                          const cat = String(prof.categoria || '').trim();
                          const ativa = String(categoriaAtiva || '').trim();
                          if (cat === ativa) return true;
                          // Téc. Hemodiálise puxa também os Téc. Enfermagem (mesmo profissional, habilitação diferente)
                          if (ativa === 'Téc. Hemodiálise') return cat === 'Téc. Enfermagem';
                          return false;
                        })
                        .map((med) => (
                          <option key={med.id} value={med.nome}>{med.nome}</option>
                        ))
                      }
                    </select>
                  </div>
                </div>
                <div className="p-4 bg-slate-50 border-t border-slate-100 flex justify-end gap-2">
                  <button onClick={() => setIsExtraModalOpen(false)} className="px-4 py-2 text-sm font-bold text-slate-500 hover:text-slate-700">Cancelar</button>
                  <button onClick={adicionarPlantonistaExtra} className="px-6 py-2 bg-emerald-600 hover:bg-emerald-700 text-white text-sm font-bold rounded-xl transition-colors shadow-sm">Incluir Extra</button>
                </div>
              </div>
            </div>
          )}
        </div>
      );
    }

    if (subViewEquipe === 'config') {
      return (
        <div className="animate-fadeIn pb-8">
          {/* CABEÇALHO */}
          <div className="flex items-center gap-4 mb-6">
            <button onClick={() => setSubViewEquipe('menu')} className="p-2 bg-slate-200 hover:bg-slate-300 rounded-full transition-colors">
              <ArrowLeft size={20} className="text-slate-700" />
            </button>
            <div>
              <h2 className="text-xl font-bold text-slate-800 flex items-center gap-2">
                <Settings className="text-slate-600" /> Espelho Físico da Unidade
              </h2>
              <p className="text-slate-500 text-sm mt-1">Gere os leitos da UTI e defina regras de bloqueio ou pacientes moradores.</p>
            </div>
          </div>

          <div className="grid md:grid-cols-3 gap-6">
            {/* COLUNA ESQUERDA: GERAÇÃO DE LEITOS */}
            <div className="md:col-span-1 space-y-6">
              <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                <h3 className="font-bold text-slate-800 flex items-center gap-2 border-b border-slate-100 pb-3 mb-4">
                  <Bed className="text-emerald-500" size={20} /> Dimensionamento
                </h3>
                <label className="block text-sm font-bold text-slate-700 mb-2">Capacidade Total (Leitos)</label>
                <div className="flex items-center gap-3">
                  <input 
                    type="number" 
                    value={capacidadeInput} 
                    onChange={(e) => setCapacidadeInput(Number(e.target.value))}
                    className="w-full p-3 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-emerald-500 outline-none font-black text-lg text-slate-800 text-center" 
                  />
                </div>
                <button 
                  onClick={salvarConfiguracaoLeitos} 
                  disabled={isSavingConfig}
                  className="w-full mt-4 bg-slate-800 hover:bg-slate-900 text-white p-3 rounded-xl font-bold transition-colors flex items-center justify-center gap-2"
                >
                  {isSavingConfig ? <Loader2 className="animate-spin" size={18} /> : <Save size={18} />}
                  {isSavingConfig ? "A Sincronizar..." : "Gerar / Atualizar Leitos"}
                </button>
                <p className="text-[10px] text-slate-500 mt-4 leading-relaxed italic">
                  * O sistema apenas adiciona leitos faltantes. Se reduzir a capacidade, os leitos existentes não são deletados para proteger os prontuários; utilize o botão "Bloqueado" para inativá-los.
                </p>
              </div>

              {/* ============================================== */}
              {/* BACKUP E RECUPERAÇÃO DE LEITOS (por horário)   */}
              {/* ============================================== */}
              <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200">
                <h3 className="font-bold text-slate-800 flex items-center gap-2 border-b border-slate-100 pb-3 mb-4">
                  <Database className="text-blue-500" size={20} /> Backup de Leitos
                </h3>

                <button
                  onClick={gerarBackupAgora}
                  disabled={isBackingUp}
                  className="w-full bg-blue-600 hover:bg-blue-700 text-white p-3 rounded-xl font-bold transition-colors flex items-center justify-center gap-2"
                >
                  {isBackingUp ? <Loader2 className="animate-spin" size={18} /> : <Database size={18} />}
                  {isBackingUp ? "A Gerar Backup..." : "Gerar Backup Agora"}
                </button>
                <p className="text-[10px] text-slate-500 mt-2 leading-relaxed italic">
                  Copia o estado atual de todos os leitos para a coleção backup_leitos. Faça antes de qualquer operação arriscada.
                </p>

                <div className="mt-4 border-t border-slate-100 pt-4">
                  <div className="flex items-center justify-between mb-2">
                    <label className="text-sm font-bold text-slate-700 flex items-center gap-1.5">
                      <Clock size={14} className="text-slate-400" /> Restaurar de
                    </label>
                    <button onClick={carregarSnapshots} className="text-[10px] font-bold text-blue-600 hover:text-blue-800 flex items-center gap-1">
                      <RefreshCw size={11} /> Atualizar lista
                    </button>
                  </div>
                  <select
                    value={snapshotSelecionado}
                    onChange={(e) => setSnapshotSelecionado(e.target.value)}
                    className="w-full p-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-blue-500 text-sm font-bold text-slate-700"
                  >
                    {snapshotsLista.length === 0 && <option value="">Nenhum backup encontrado</option>}
                    {snapshotsLista.map(s => (
                      <option key={s.id} value={s.id}>
                        {formatarDataHoraBR(s.criadoEm)}{s.rotulo ? `  (${s.rotulo})` : ''}
                      </option>
                    ))}
                  </select>

                  <select
                    value={leitoRestaurar}
                    onChange={(e) => setLeitoRestaurar(e.target.value)}
                    className="w-full mt-2 p-2.5 bg-slate-50 border border-slate-200 rounded-xl outline-none focus:border-blue-500 text-sm font-bold text-slate-700"
                  >
                    <option value="">Todos os leitos</option>
                    {leitosDoSnapshot.map((l) => (
                      <option key={l.id} value={l.id}>
                        Leito {l.numero}{l.ocupado ? ` — ${l.nome}` : ' (vazio no backup)'}
                      </option>
                    ))}
                    {leitosDoSnapshot.length === 0 && (
                      <option value="" disabled>Selecione um backup para listar os leitos</option>
                    )}
                  </select>

                  <div className="mt-3 space-y-1.5">
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-600 cursor-pointer">
                      <input type="radio" checked={restaurarModo === 'vazios'} onChange={() => setRestaurarModo('vazios')} className="w-3.5 h-3.5 text-blue-600" />
                      Só preencher o que está vazio/faltando (seguro)
                    </label>
                    <label className="flex items-center gap-2 text-xs font-bold text-slate-600 cursor-pointer">
                      <input type="radio" checked={restaurarModo === 'sobrescrever'} onChange={() => setRestaurarModo('sobrescrever')} className="w-3.5 h-3.5 text-blue-600" />
                      Substituir pelo conteúdo do backup (pode apagar dados recentes)
                    </label>
                    {restaurarModo === 'sobrescrever' && (
                      <label className="flex items-center gap-2 text-xs font-bold text-red-600 cursor-pointer pl-5">
                        <input
                          type="checkbox"
                          checked={limparLeitoVazio}
                          onChange={(e) => setLimparLeitoVazio(e.target.checked)}
                          className="w-3.5 h-3.5 accent-red-600"
                        />
                        Remover o paciente se o leito estava vazio no backup
                      </label>
                    )}
                  </div>

                  <button
                    onClick={restaurarBackup}
                    disabled={isRestoring || !snapshotSelecionado}
                    className="w-full mt-3 bg-slate-800 hover:bg-slate-900 disabled:opacity-40 text-white p-3 rounded-xl font-bold transition-colors flex items-center justify-center gap-2"
                  >
                    {isRestoring ? <Loader2 className="animate-spin" size={18} /> : <RotateCcw size={18} />}
                    {isRestoring ? "A Restaurar..." : "Restaurar Backup"}
                  </button>

                  {msgBackup && (
                    <p className="text-xs font-bold text-slate-700 mt-3 bg-slate-50 border border-slate-200 rounded-lg p-2">
                      {msgBackup}
                    </p>
                  )}
                </div>
              </div>
            </div>

            {/* COLUNA DIREITA: GRID DE LEITOS */}
            <div className="md:col-span-2">
              <div className="bg-white p-6 rounded-2xl shadow-sm border border-slate-200 min-h-[400px]">
                <h3 className="font-bold text-slate-800 flex items-center gap-2 border-b border-slate-100 pb-3 mb-6">
                  <Settings className="text-blue-500" size={20} /> Gestão Individual de Leitos
                </h3>
                
                {/* RESUMO RÁPIDO DO ESPELHO */}
                {leitosConfig.length > 0 && (
                  <div className="flex flex-wrap gap-2 mb-6 p-4 bg-slate-50 border border-slate-100 rounded-xl">
                    <div className="bg-white px-3 py-1.5 rounded shadow-sm border border-slate-200 text-xs font-bold text-slate-700">
                      Total Físico: <span className="text-blue-600">{leitosConfig.length}</span>
                    </div>
                    <div className="bg-white px-3 py-1.5 rounded shadow-sm border border-emerald-100 text-xs font-bold text-emerald-700">
                      Operacionais: {leitosConfig.filter(l => !l.bloqueado).length}
                    </div>
                    <div className="bg-white px-3 py-1.5 rounded shadow-sm border border-red-100 text-xs font-bold text-red-700">
                      Bloqueados: {leitosConfig.filter(l => l.bloqueado).length}
                    </div>
                    <div className="bg-white px-3 py-1.5 rounded shadow-sm border border-purple-100 text-xs font-bold text-purple-700">
                      Isolamentos: {leitosConfig.filter(l => l.isIsolamento).length}
                    </div>
                    <div className="bg-white px-3 py-1.5 rounded shadow-sm border border-amber-100 text-xs font-bold text-amber-700">
                      Moradores: {leitosConfig.filter(l => l.ignorarEstatistica).length}
                    </div>
                  </div>
                )}
                {leitosConfig.length === 0 ? (
                  <div className="flex flex-col items-center justify-center h-48 text-slate-400 italic">
                    Nenhum leito gerado. Defina a capacidade ao lado.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                    {[...leitosConfig].sort((a, b) => {
                      // Usa o ID do documento (bed_1, bed_2, ..., bed_10) que nunca muda
                      const numA = parseInt(String(a.id || '').replace(/\D/g, '')) || 999;
                      const numB = parseInt(String(b.id || '').replace(/\D/g, '')) || 999;
                      return numA - numB;
                    }).map(leito => (
                      <div key={leito.id} className={`p-4 rounded-xl border flex flex-col gap-3 transition-colors ${leito.bloqueado ? 'bg-slate-100 border-slate-200 opacity-75' : leito.ignorarEstatistica ? 'bg-amber-50 border-amber-200' : 'bg-white border-slate-200 shadow-sm'}`}>
                        
                        <div className="flex justify-between items-center">
                          <div className="flex items-center gap-2">
                            <h4 className="font-black text-slate-800 flex items-center gap-2">
                              <Bed size={16} className={leito.bloqueado ? 'text-slate-400' : 'text-blue-500'} /> 
                              {leito.nome || (() => {
                                // Extrai o número do ID (ex: "bed_1" → "01")
                                const num = parseInt(String(leito.id || '').replace(/\D/g, '')) || 0;
                                return `Leito ${String(num).padStart(2, '0')}`;
                              })()}
                              {!leito.nome && (
                                <span className="text-[10px] font-bold text-slate-400">(vazio)</span>
                              )}
                            </h4>
                            {/* Badge Visual de Isolamento */}
                            {leito.isIsolamento && (
                              <span className="bg-purple-100 text-purple-700 text-[8px] font-black px-1.5 py-0.5 rounded uppercase">Isolamento</span>
                            )}
                          </div>
                          <span className={`text-[9px] font-black uppercase px-2 py-0.5 rounded ${(!leito.nome || leito.nome.trim() === '') ? 'bg-emerald-100 text-emerald-700' : 'bg-red-100 text-red-700'}`}>
                            {(!leito.nome || leito.nome.trim() === '') ? 'Livre' : (leito.status === 'Morador' ? 'Morador' : 'Ocupado')}
                          </span>
                        </div>

                        <div className="space-y-2 mt-2 pt-2 border-t border-slate-100/50">
                          {/* TOGGLE 1: ISOLAMENTO (NOVO) */}
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-600">Leito de Isolamento</span>
                            <button 
                              onClick={() => toggleLeitoConfig(leito.id, 'isIsolamento', leito.isIsolamento)}
                              className={`w-10 h-5 rounded-full relative transition-colors ${leito.isIsolamento ? 'bg-purple-600' : 'bg-slate-300'}`}
                            >
                              <div className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-transform ${leito.isIsolamento ? 'translate-x-5' : 'translate-x-1'}`}></div>
                            </button>
                          </div>

                          {/* TOGGLE 2: BLOQUEADO */}
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-600">Leito Bloqueado (Manutenção)</span>
                            <button 
                              onClick={() => toggleLeitoConfig(leito.id, 'bloqueado', leito.bloqueado)}
                              className={`w-10 h-5 rounded-full relative transition-colors ${leito.bloqueado ? 'bg-red-500' : 'bg-slate-300'}`}
                            >
                              <div className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-transform ${leito.bloqueado ? 'translate-x-5' : 'translate-x-1'}`}></div>
                            </button>
                          </div>

                          {/* TOGGLE 3: MORADOR */}
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold text-slate-600">Morador (Ignora Estatísticas)</span>
                            <button 
                              onClick={() => toggleLeitoConfig(leito.id, 'ignorarEstatistica', leito.ignorarEstatistica)}
                              className={`w-10 h-5 rounded-full relative transition-colors ${leito.ignorarEstatistica ? 'bg-amber-500' : 'bg-slate-300'}`}
                            >
                              <div className={`w-4 h-4 bg-white rounded-full absolute top-0.5 transition-transform ${leito.ignorarEstatistica ? 'translate-x-5' : 'translate-x-1'}`}></div>
                            </button>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          </div>

        </div>
      );
    }
  };

  // ==========================================
  // RENDERIZAÇÃO PRINCIPAL DO COMPONENTE
  // ==========================================
  return (
    <div className="p-4 md:p-8 min-h-screen bg-slate-50">
      {activeView === 'hub' && renderHub()}
      {activeView === 'indicadores' && renderIndicadores()}
      {activeView === 'tendencias' && renderTendencias()}
      {activeView === 'epidemiologia' && renderEpidemiologia()}
      {activeView === 'qualidade' && renderQualidade()}
      {activeView === 'auditoria' && renderGestaoRisco()} 
      {activeView === 'equipe' && renderEquipe()}

      {/* ===== CONFERÊNCIA DO FECHAMENTO ===== */}
      {modalConferenciaOpen && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-6xl max-h-[92vh] flex flex-col">

            {/* Cabeçalho */}
            <div className="flex justify-between items-center px-6 py-4 border-b border-slate-200">
              <div>
                <h3 className="font-bold text-slate-800 text-lg">Conferência do Fechamento</h3>
                <p className="text-xs text-slate-500">
                  Mês de referência: {relatorioFechamento.mes ? relatorioFechamento.mes.split('-').reverse().join('-') : '—'}
                </p>
              </div>
              <button onClick={() => setModalConferenciaOpen(false)} className="p-2 hover:bg-slate-100 rounded-lg">
                <X size={20} />
              </button>
            </div>

            {/* Conteúdo */}
            <div className="flex-1 overflow-auto px-6 py-4 space-y-8">
              {isLoadingRelatorio && (
                <div className="text-center py-12 text-slate-400 text-sm">Compilando dados…</div>
              )}

              {/* SEÇÃO 1 — OCORRÊNCIAS */}
              {!isLoadingRelatorio && (
                <section>
                  <h4 className="font-bold text-sm text-slate-700 mb-3 uppercase tracking-wide border-l-4 border-orange-400 pl-2">
                    1. Ocorrências por Servidor
                  </h4>
                  {relatorioFechamento.ocorrencias.length === 0 ? (
                    <p className="text-sm text-slate-400 italic">Nenhuma ocorrência registrada no mês.</p>
                  ) : (
                    <div className="space-y-3">
                      {agruparPorClasse(relatorioFechamento.ocorrencias).map(grupo => (
                        <div key={grupo.classe}>
                          <div className="bg-slate-700 text-white text-[11px] font-black uppercase tracking-wide px-2 py-1 rounded-t">
                            {grupo.classe} <span className="font-normal opacity-70">({grupo.itens.length})</span>
                          </div>
                          <table className="w-full text-xs border-collapse">
                            <thead>
                              <tr className="bg-slate-100">
                                <th className="p-2 border border-slate-200 text-left">Servidor</th>
                                <th className="p-2 border border-slate-200 text-center">Faltas</th>
                                <th className="p-2 border border-slate-200 text-center">Horas</th>
                                <th className="p-2 border border-slate-200 text-center">Atestados</th>
                                <th className="p-2 border border-slate-200 text-center">Horas</th>
                                <th className="p-2 border border-slate-200 text-center">Folga Aniv.</th>
                                <th className="p-2 border border-slate-200 text-center">Horas</th>
                                <th className="p-2 border border-slate-200 text-center">Feriado Abon.</th>
                                <th className="p-2 border border-slate-200 text-center">Horas</th>
                              </tr>
                            </thead>
                            <tbody>
                              {grupo.itens.map((o, i) => (
                                <tr key={i} className="hover:bg-slate-50">
                                  <td className="p-2 border border-slate-200 font-bold text-slate-700">{o.nome}</td>
                                  <td className="p-2 border border-slate-200 text-center text-red-600 font-bold">{o.faltas || '—'}</td>
                                  <td className="p-2 border border-slate-200 text-center text-slate-500">{o.horasFalta ? `${o.horasFalta}h` : '—'}</td>
                                  <td className="p-2 border border-slate-200 text-center text-orange-600 font-bold">{o.atestados || '—'}</td>
                                  <td className="p-2 border border-slate-200 text-center text-slate-500">{o.horasAtestado ? `${o.horasAtestado}h` : '—'}</td>
                                  <td className="p-2 border border-slate-200 text-center text-pink-600 font-bold">{o.fa || '—'}</td>
                                  <td className="p-2 border border-slate-200 text-center text-slate-500">{o.horasFA ? `${o.horasFA}h` : '—'}</td>
                                  <td className="p-2 border border-slate-200 text-center text-cyan-600 font-bold">{o.fe || '—'}</td>
                                  <td className="p-2 border border-slate-200 text-center text-slate-500">{o.horasFE ? `${o.horasFE}h` : '—'}</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* SEÇÃO 2 — HORAS NOTURNAS */}
              {!isLoadingRelatorio && (
                <section>
                  <h4 className="font-bold text-sm text-slate-700 mb-3 uppercase tracking-wide border-l-4 border-indigo-400 pl-2">
                    2. Horas Noturnas (todos os servidores)
                  </h4>
                  {relatorioFechamento.noturnas.length === 0 ? (
                    <p className="text-sm text-slate-400 italic">Nenhum plantão noturno no mês.</p>
                  ) : (
                    <div className="space-y-3">
                      {agruparPorClasse(relatorioFechamento.noturnas).map(grupo => (
                        <div key={grupo.classe}>
                          <div className="bg-slate-700 text-white text-[11px] font-black uppercase tracking-wide px-2 py-1 rounded-t">
                            {grupo.classe} <span className="font-normal opacity-70">({grupo.itens.length})</span>
                          </div>
                          <table className="w-full text-xs border-collapse">
                            <thead>
                              <tr className="bg-slate-100">
                                <th className="p-2 border border-slate-200 text-left">Servidor</th>
                                <th className="p-2 border border-slate-200 text-center">Noites (N + DN)</th>
                                <th className="p-2 border border-slate-200 text-center">Horas Noturnas</th>
                              </tr>
                            </thead>
                            <tbody>
                              {grupo.itens.map((n, i) => (
                                <tr key={i} className="hover:bg-slate-50">
                                  <td className="p-2 border border-slate-200 font-bold text-slate-700">{n.nome}</td>
                                  <td className="p-2 border border-slate-200 text-center text-indigo-600 font-bold">{n.noites}</td>
                                  <td className="p-2 border border-slate-200 text-center text-indigo-700 font-bold">{n.horas}h</td>
                                </tr>
                              ))}
                            </tbody>
                          </table>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              )}

              {/* SEÇÃO 3 — HORAS EXTRAS 50/100 */}
              {!isLoadingRelatorio && (() => {
                const lista = relatorioFechamento.extras.filter(e => !CLASSES_COM_TABELA_PDF.includes(e.classe));
                return (
                  <section>
                    <h4 className="font-bold text-sm text-slate-700 mb-3 uppercase tracking-wide border-l-4 border-emerald-400 pl-2">
                      3. Horas Extras 50% / 100%
                    </h4>
                    <p className="text-[11px] text-slate-500 mb-2">
                      Seg–sáb: 50% · Domingo e feriados: 100% · Turnos fracionados na virada da meia-noite.
                    </p>
                    {lista.length === 0 ? (
                      <p className="text-sm text-slate-400 italic">Nenhuma hora extra no mês.</p>
                    ) : (
                      <div className="space-y-3">
                        {agruparPorClasse(lista).map(grupo => (
                          <div key={grupo.classe}>
                            <div className="bg-slate-700 text-white text-[11px] font-black uppercase tracking-wide px-2 py-1 rounded-t">
                              {grupo.classe} <span className="font-normal opacity-70">({grupo.itens.length})</span>
                            </div>
                            <table className="w-full text-xs border-collapse">
                              <thead>
                                <tr className="bg-slate-100">
                                  <th className="p-2 border border-slate-200 text-left">Servidor</th>
                                  <th className="p-2 border border-slate-200 text-center">Extras</th>
                                  <th className="p-2 border border-slate-200 text-center">Horas 50%</th>
                                  <th className="p-2 border border-slate-200 text-center">Horas 100%</th>
                                  <th className="p-2 border border-slate-200 text-center">Total</th>
                                </tr>
                              </thead>
                              <tbody>
                                {grupo.itens.map((e, i) => (
                                  <tr key={i} className="hover:bg-slate-50">
                                    <td className="p-2 border border-slate-200 font-bold text-slate-700">{e.nome}</td>
                                    <td className="p-2 border border-slate-200 text-center">{e.extras}</td>
                                    <td className="p-2 border border-slate-200 text-center text-emerald-600 font-bold">{e.horas50}h</td>
                                    <td className="p-2 border border-slate-200 text-center text-emerald-700 font-bold">{e.horas100}h</td>
                                    <td className="p-2 border border-slate-200 text-center font-black text-slate-800">{e.horasTotal}h</td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        ))}
                      </div>
                    )}
                  </section>
                );
              })()}

              {/* SEÇÃO 4 — CALCULADORA DE PAGAMENTO */}
              {!isLoadingRelatorio && (() => {
                const lista = relatorioFechamento.extras.filter(e => CLASSES_COM_TABELA_PDF.includes(e.classe));
                const totalGeral = lista.reduce((s, e) => s + (e.valor || 0), 0);
                return (
                  <section>
                    <h4 className="font-bold text-sm text-slate-700 mb-3 uppercase tracking-wide border-l-4 border-blue-500 pl-2">
                      4. Calculadora de Pagamento — Plantões Extras
                    </h4>
                    <p className="text-[11px] text-slate-500 mb-2">
                      Tabela oficial por classe · Frações de turno proporcionais à carga.
                    </p>
                    {lista.length === 0 ? (
                      <p className="text-sm text-slate-400 italic">Nenhum extra a pagar no mês.</p>
                    ) : (
                      <div className="space-y-3">
                        {agruparPorClasse(lista).map(grupo => {
                          const subtotal = grupo.itens.reduce((s, e) => s + (e.valor || 0), 0);
                          return (
                            <div key={grupo.classe}>
                              <div className="bg-slate-700 text-white text-[11px] font-black uppercase tracking-wide px-2 py-1 rounded-t">
                                {grupo.classe} <span className="font-normal opacity-70">({grupo.itens.length})</span>
                              </div>
                              <table className="w-full text-xs border-collapse">
                                <thead>
                                  <tr className="bg-slate-100">
                                    <th className="p-2 border border-slate-200 text-left">Servidor</th>
                                    <th className="p-2 border border-slate-200 text-center">Extras</th>
                                    <th className="p-2 border border-slate-200 text-center">Horas</th>
                                    <th className="p-2 border border-slate-200 text-center">Valor/hora</th>
                                    <th className="p-2 border border-slate-200 text-center">Total a pagar</th>
                                  </tr>
                                </thead>
                                <tbody>
                                  {grupo.itens.map((e, i) => (
                                    <tr key={i} className="hover:bg-slate-50">
                                      <td className="p-2 border border-slate-200 font-bold text-slate-700">{e.nome}</td>
                                      <td className="p-2 border border-slate-200 text-center">{e.extras}</td>
                                      <td className="p-2 border border-slate-200 text-center">{e.horasTotal}h</td>
                                      <td className="p-2 border border-slate-200 text-center text-slate-500">
                                        R$ {(TARIFAS_EXTRAS[e.classe][24] / 24).toFixed(2).replace('.', ',')}
                                      </td>
                                      <td className="p-2 border border-slate-200 text-center font-black text-emerald-700">
                                        R$ {(e.valor || 0).toFixed(2).replace('.', ',')}
                                      </td>
                                    </tr>
                                  ))}
                                  <tr className="bg-blue-50">
                                    <td colSpan={4} className="p-2 border border-slate-200 text-right font-bold text-slate-600">
                                      Subtotal {grupo.classe}
                                    </td>
                                    <td className="p-2 border border-slate-200 text-center font-black text-blue-700">
                                      R$ {subtotal.toFixed(2).replace('.', ',')}
                                    </td>
                                  </tr>
                                </tbody>
                              </table>
                            </div>
                          );
                        })}
                        <div className="flex justify-end pt-2 border-t-2 border-slate-300">
                          <div className="bg-blue-600 text-white px-4 py-2 rounded-lg">
                            <span className="text-[11px] font-bold uppercase mr-3">Total Geral</span>
                            <span className="font-black text-lg">R$ {totalGeral.toFixed(2).replace('.', ',')}</span>
                          </div>
                        </div>
                      </div>
                    )}
                  </section>
                );
              })()}
            </div>

            {/* Rodapé */}
            <div className="flex justify-end gap-3 px-6 py-4 border-t border-slate-200 bg-slate-50">
              <button
                onClick={() => setModalConferenciaOpen(false)}
                className="px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-200 rounded-xl transition-colors"
              >
                Fechar
              </button>
              <button
                onClick={gerarPdfFechamento}
                disabled={gerandoPdf || isLoadingRelatorio}
                className="px-5 py-2 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl transition-colors flex items-center gap-2"
              >
                <FileDown size={16} /> {gerandoPdf ? 'Gerando…' : 'Gerar PDF'}
              </button>
            </div>
          </div>
        </div>
      )}

              {/* Modal de Relatório */}
              {modalRelatorioAberto && (
                <div className="fixed inset-0 z-[9999] bg-slate-900/50 backdrop-blur-sm flex items-center justify-center p-4">
                  <div className="bg-white w-full max-w-4xl h-[90vh] rounded-2xl shadow-2xl overflow-hidden flex flex-col animate-slideUp">
                    <div className="p-4 bg-slate-800 text-white flex justify-between items-center shrink-0">
                      <h2 className="font-bold flex items-center gap-2"><FileText size={20}/> Pré-visualização do Relatório ANVISA</h2>
                      <div className="flex gap-2">
                        <button onClick={() => window.print()} className="bg-emerald-600 px-4 py-2 rounded text-sm font-bold">Imprimir / Salvar PDF</button>
                        <button onClick={() => setModalRelatorioAberto(false)} className="bg-red-600 px-4 py-2 rounded text-sm font-bold">Fechar</button>
                      </div>
                    </div>
                    
                    <div className="flex-1 overflow-auto bg-slate-100 p-8">
                      <RelatorioANVISA 
                          db={db} 
                          mesAno={mesRelatorioSelecao} 
                          leitosConfig={leitosConfig}
                          checklistResumo={checklistResumo}
                      />
                    </div>
                  </div>
                </div>
              )}

                  {/* MODAL DE GERAÇÃO DE ESCALA */}
                  {isGerarEscalaModalOpen && (
                    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4" onClick={() => setIsGerarEscalaModalOpen(false)}>
                      <div className="bg-white rounded-2xl w-full max-w-lg p-6 shadow-2xl" onClick={(e) => e.stopPropagation()}>
                        <h3 className="font-bold text-slate-800 text-lg mb-1">⚡ Gerar Escala do Zero</h3>
                        <p className="text-xs text-slate-500 mb-4">{categoriaAtiva} — {dataSelecionada.substring(0, 7)} · Os nomes entram com células vazias; os dias já gravados não são alterados.</p>
                        <div className="space-y-2 mb-4 max-h-64 overflow-y-auto">
                          {servidoresGerados.length === 0 && (
                            <div className="p-4 text-center text-xs text-slate-400 border border-dashed border-slate-200 rounded-xl">Nenhum servidor na lista. Clique em "+ Adicionar servidor".</div>
                          )}
                          {servidoresGerados.map((nome, idx) => (
                            <div key={idx} className="flex items-center gap-2 group">
                              <select
                                value={nome}
                                onChange={(e) => setServidoresGerados(prev => prev.map((n, i) => i === idx ? e.target.value : n))}
                                className="flex-1 p-2.5 bg-slate-50 border border-slate-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none text-sm font-bold text-slate-800"
                              >
                                <option value="">Selecione o servidor...</option>
                                {listaProfissionais
                                  .filter(prof => prof.categoria === categoriaAtiva)
                                  .map((prof) => (
                                    <option key={prof.id} value={prof.nome} disabled={servidoresGerados.includes(prof.nome)}>{prof.nome}</option>
                                  ))}
                              </select>
                              <button onClick={() => setServidoresGerados(prev => prev.filter((_, i) => i !== idx))} className="p-2 text-slate-300 hover:text-red-500 rounded-lg hover:bg-red-50 transition-colors opacity-0 group-hover:opacity-100" title="Remover servidor">
                                <X size={16} />
                              </button>
                            </div>
                          ))}
                        </div>
                        <div className="flex justify-between items-center">
                          <button onClick={() => setServidoresGerados(prev => [...prev, ''])} className="text-xs bg-slate-100 text-slate-600 px-3 py-2 rounded-lg font-bold hover:bg-slate-200">+ Adicionar servidor</button>
                          <div className="flex gap-2">
                            <button onClick={() => setIsGerarEscalaModalOpen(false)} className="text-xs px-4 py-2 rounded-lg font-bold text-slate-500 hover:bg-slate-100">Cancelar</button>
                            <button onClick={gerarEscalaZero} className="text-xs bg-blue-600 text-white px-4 py-2 rounded-lg font-bold hover:bg-blue-700">Gerar Escala</button>
                          </div>
                        </div>
                      </div>
                    </div>
                  )}

      {/* MODAL DE HISTÓRICO DE ESCALAS DIÁRIAS (BUSCANDO DO FIREBASE) */}
      {modalHistorico.isOpen && modalHistorico.paciente && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-4">
          <div className="bg-white w-full max-w-2xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[80vh] animate-fade-in">
            
            <div className="bg-indigo-600 p-4 flex justify-between items-center text-white">
              <div className="flex items-center gap-2">
                <HistoryIcon size={24} />
                <h2 className="text-lg font-black tracking-wide">
                  Histórico Diário - Escala de {modalHistorico.tipo}
                </h2>
              </div>
              <button onClick={() => setModalHistorico({ isOpen: false, tipo: '', paciente: null })} className="p-1 hover:bg-white/20 rounded-lg transition-colors">
                <X size={24} />
              </button>
            </div>

            <div className="p-6 overflow-y-auto bg-slate-50">
              <div className="mb-4">
                <p className="text-sm font-bold text-slate-500 uppercase">Paciente</p>
                <p className="text-lg font-black text-slate-800">{modalHistorico.paciente.nome}</p>
              </div>

              {loadingHistorico ? (
                <div className="text-center p-12 text-slate-500 font-medium flex flex-col items-center justify-center">
                  <div className="animate-spin rounded-full h-10 w-10 border-b-4 border-indigo-600 mb-4"></div>
                  Buscando histórico no banco de dados...
                </div>
              ) : historicoData.length > 0 ? (
                <div className="space-y-3">
                  {historicoData.map(item => (
                    <div key={item.id} className="bg-white p-4 rounded-xl border border-slate-200 shadow-sm flex justify-between items-center">
                      <div className="flex items-center gap-3">
                        <div className="bg-indigo-100 text-indigo-800 px-3 py-1.5 rounded-lg font-bold text-sm">
                          {/* Exibe a data e a hora exata que foi salvo no Firebase */}
                          {item.dataRegistro?.toDate().toLocaleDateString('pt-BR')} às {item.dataRegistro?.toDate().toLocaleTimeString('pt-BR', {hour: '2-digit', minute:'2-digit'})}
                        </div>
                        <div>
                          <p className="text-xs text-slate-500 font-bold uppercase">Risco</p>
                          <p className="text-sm font-black text-slate-800">{item.risco}</p>
                        </div>
                      </div>
                      <div className="text-right">
                        <p className="text-xs text-slate-500 font-bold uppercase">Pontuação</p>
                        <p className="text-2xl font-black text-indigo-600">{item.valor}</p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="text-center p-8 bg-white rounded-xl border border-slate-200">
                  <p className="text-slate-500 font-medium">Nenhum histórico diário registrado para este paciente ainda.</p>
                  <p className="text-xs text-slate-400 mt-2">As avaliações aparecerão aqui conforme a enfermagem preencher o checklist diário.</p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

                 {/* MODAL DE FÉRIAS / LICENÇA */}
                 {modalFerias && (
                   <div className="fixed inset-0 bg-black/50 flex items-center justify-center z-50" onClick={() => setModalFerias(false)}>
                     <div className="bg-white rounded-xl p-6 w-[460px] shadow-2xl" onClick={(e) => e.stopPropagation()}>
                       <h4 className="font-bold text-sky-700 mb-4">
                         {formFerias.id ? '✏️ Editar Férias / Licença' : '🗓️ Registrar Férias / Licença'}
                       </h4>
                       <div className="space-y-3">
                         <div>
                           <label className="text-xs font-bold text-slate-500 uppercase">Tipo de afastamento</label>
                           <div className="flex gap-2 mt-1">
                             {['Férias', 'Licença'].map(t => (
                               <button
                                 key={t}
                                 type="button"
                                 onClick={() => setFormFerias(f => ({ ...f, tipo: t }))}
                                 className={`flex-1 px-3 py-2 rounded-lg text-sm font-bold border transition-colors ${
                                   formFerias.tipo === t
                                     ? (t === 'Férias' ? 'bg-sky-600 text-white border-sky-600' : 'bg-violet-600 text-white border-violet-600')
                                     : 'bg-white text-slate-500 border-slate-300 hover:bg-slate-50'
                                 }`}
                               >
                                 {t === 'Férias' ? '🌴 Férias' : '⚕️ Licença'}
                               </button>
                             ))}
                           </div>
                         </div>
                         <div>
                           <label className="text-xs font-bold text-slate-500 uppercase">Servidor (nome + matrícula)</label>
                           <select
                             value={formFerias.nome}
                             onChange={(e) => setFormFerias(f => ({ ...f, nome: e.target.value }))}
                             className="w-full p-2 border border-slate-300 rounded-lg text-sm"
                           >
                             <option value="">— Selecione —</option>
                             {listaProfissionais
                               .filter(prof => (prof.categoria === categoriaAtiva
                                 || (categoriaAtiva === 'Farmácia' && prof.categoria === 'Gerência de Farmácia'))
                                 && prof.nome)
                               .map((prof) => {
                                 // 🆕 Usa a chave EXATA da grade (NOME + matrícula do Excel),
                                 // que é o valor comparado em diasDeFerias. Se o profissional
                                 // já existe na grade, preenche com o nome + matrícula real;
                                 // senão cai no nome do cadastro (fallback).
                                 const naGrade = Object.keys(plantoesDoMes).find(chave =>
                                   normalizarBuscaEscala(chave).startsWith(normalizarBuscaEscala(prof.nome)));
                                 const rotulo = naGrade || prof.nome.toUpperCase();
                                 return <option key={prof.id} value={rotulo}>{rotulo}</option>;
                               })}
                           </select>
                         </div>
                         <div>
                           <label className="text-xs font-bold text-slate-500 uppercase">Motivo da licença (opcional)</label>
                           <input
                             type="text"
                             value={formFerias.motivo || ''}
                             onChange={(e) => setFormFerias(f => ({ ...f, motivo: e.target.value }))}
                             placeholder={formFerias.tipo === 'Licença' ? 'Ex.: Licença médica, maternidade, luto...' : 'Não se aplica a férias'}
                             disabled={formFerias.tipo !== 'Licença'}
                             className="w-full p-2 border border-slate-300 rounded-lg text-sm disabled:bg-slate-100 disabled:text-slate-400"
                           />
                         </div>
                         <div>
                           <label className="text-xs font-bold text-slate-500 uppercase">Data de início</label>
                           <input
                             type="date"
                             value={formFerias.inicio}
                             onChange={(e) => setFormFerias(f => ({ ...f, inicio: e.target.value }))}
                             className="w-full p-2 border border-slate-300 rounded-lg text-sm"
                           />
                         </div>
                         <div>
                           <label className="text-xs font-bold text-slate-500 uppercase">Quantidade de dias</label>
                           <input
                             type="number"
                             min="1"
                             max="90"
                             value={formFerias.qtdDias}
                             onChange={(e) => setFormFerias(f => ({ ...f, qtdDias: parseInt(e.target.value, 10) || 0 }))}
                             className="w-full p-2 border border-slate-300 rounded-lg text-sm"
                           />
                         </div>
                       </div>
                       <div className="flex justify-end gap-2 mt-5">
                         <button onClick={() => setModalFerias(false)} className="px-4 py-2 text-sm font-bold text-slate-500 hover:bg-slate-100 rounded-lg">Cancelar</button>
                         <button
                           onClick={() => {
                             if (!formFerias.nome || !formFerias.inicio || !formFerias.qtdDias) { alert("Preencha servidor, data de início e dias."); return; }
                             // 🆕 Um registro por ID: permite 2+ períodos da mesma pessoa no mês
                             // (ex.: licença médica + férias). Ao editar, substitui pelo id.
                             const registro = {
                               id: formFerias.id || `ft-${Date.now()}`,
                               nome: formFerias.nome,
                               inicio: formFerias.inicio,
                               dias: formFerias.qtdDias,
                               tipo: formFerias.tipo || 'Férias',
                               ...(formFerias.tipo === 'Licença' && formFerias.motivo ? { motivo: formFerias.motivo } : {}),
                               criadoEm: feriasMes.find(f => f.id === formFerias.id)?.criadoEm || new Date().toISOString()
                             };
                             const novoArray = formFerias.id
                               ? feriasMes.map(f => (f.id === formFerias.id ? registro : f))
                               : [...feriasMes, registro];
                             salvarFeriasMes(novoArray, null, registro);
                             setModalFerias(false);
                           }}
                           className={`px-4 py-2 text-white text-sm font-bold rounded-lg ${formFerias.tipo === 'Licença' ? 'bg-violet-600 hover:bg-violet-700' : 'bg-sky-600 hover:bg-sky-700'}`}
                         >
                           {formFerias.id ? 'Salvar Alteração' : `Salvar ${formFerias.tipo}`}
                         </button>
                       </div>
                     </div>
                   </div>
                 )}

        {/* MODAL DE FERIADOS */}
        {modalFeriadoOpen && (
          <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-xl w-full max-w-lg p-6">
              <div className="flex justify-between items-center mb-4">
                <h3 className="font-bold text-slate-800">Feriados — {dataSelecionada.substring(0,4)}</h3>
                <button onClick={() => setModalFeriadoOpen(false)} className="p-2 hover:bg-slate-100 rounded-lg"><X size={18} /></button>
              </div>

              <div className="flex gap-2 mb-4">
                <input type="date" value={novaDataFeriado} onChange={e => setNovaDataFeriado(e.target.value)}
                  className="border border-slate-300 rounded-lg px-3 py-2 text-sm flex-1" />
                <input type="text" placeholder="Descrição (opcional)" value={novaDescFeriado}
                  onChange={e => setNovaDescFeriado(e.target.value)}
                  className="border border-slate-300 rounded-lg px-3 py-2 text-sm flex-1" />
                <button onClick={salvarFeriado} className="bg-emerald-600 text-white font-bold px-4 rounded-lg text-sm hover:bg-emerald-700">Adicionar</button>
              </div>

              <div className="max-h-72 overflow-auto">
                {feriadosAno.length === 0 && <p className="text-sm text-slate-400 text-center py-4">Nenhum feriado estadual/municipal cadastrado.</p>}
                {[...feriadosAno].sort().map(d => {
                  const [a, m, dia] = d.split('-');
                  return (
                    <div key={d} className="flex justify-between items-center py-2 border-b border-slate-100">
                      <div>
                        <span className="font-bold text-sm text-slate-700">{dia}-{m}-{a}</span>
                        <span className="text-xs text-slate-500 ml-2">{descricoesFeriado[d] || '—'}</span>
                      </div>
                      <button onClick={() => removerFeriado(d)} className="p-1.5 text-slate-300 hover:text-red-500 rounded"><X size={14} /></button>
                    </div>
                  );
                })}
              </div>

              <p className="text-[11px] text-slate-400 mt-4">
                Feriados nacionais já são considerados automaticamente (incluindo Carnaval, Sexta-feira Santa e Corpus Christi).
              </p>
            </div>
          </div>
        )}

      {/* ===== CONFERÊNCIA DO CHECKLIST ===== */}
      {modalChecklistOpen && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-2xl max-h-[90vh] flex flex-col">
            <div className="flex justify-between items-center px-6 py-4 border-b border-slate-200">
              <div>
                <h3 className="font-bold text-slate-800">Conferência do Checklist</h3>
                <p className="text-xs text-slate-500">{formatarDataBR(dataSelecionada)}</p>
              </div>
              <button onClick={() => setModalChecklistOpen(false)} className="p-2 hover:bg-slate-100 rounded-lg">
                <X size={20} />
              </button>
            </div>

            <div className="flex-1 overflow-auto p-6 bg-slate-50">
              <pre className="whitespace-pre-wrap font-mono text-[13px] leading-relaxed text-slate-800 bg-white border border-slate-200 rounded-xl p-4">
                {textoChecklist}
              </pre>
            </div>

            <div className="flex justify-end gap-3 px-6 py-4 border-t border-slate-200 bg-white">
              <button
                onClick={() => setModalChecklistOpen(false)}
                className="px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-100 rounded-xl transition-colors"
              >
                Fechar
              </button>
              <button
                onClick={copiarChecklist}
                className="px-5 py-2 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 rounded-xl transition-colors flex items-center gap-2"
              >
                <ClipboardList size={16} /> Copiar
              </button>
            </div>
          </div>
        </div>
      )}

      {modalImpressaoOpen && (
        <div className="fixed inset-0 bg-black/60 z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md">
            <div className="flex justify-between items-center px-6 py-4 border-b border-slate-200">
              <div>
                <h3 className="font-bold text-slate-800">Imprimir Escalas</h3>
                <p className="text-xs text-slate-500">{formatarDataBR(dataSelecionada)}</p>
              </div>
              <button onClick={() => setModalImpressaoOpen(false)} className="p-2 hover:bg-slate-100 rounded-lg">
                <X size={20} />
              </button>
            </div>

            <div className="p-6 space-y-3 max-h-[60vh] overflow-auto">
              <label className="flex items-center gap-3 p-3 bg-slate-50 rounded-xl cursor-pointer hover:bg-slate-100">
                <input
                  type="checkbox"
                  checked={escalasParaImprimir.length === Object.values(SLUG_CATEGORIA).length}
                  onChange={(e) => {
                    setEscalasParaImprimir(e.target.checked ? Object.values(SLUG_CATEGORIA) : []);
                  }}
                  className="w-4 h-4 accent-blue-600"
                />
                <span className="font-bold text-sm text-slate-700">Todas as escalas</span>
              </label>

              <div className="border-t border-slate-100 pt-3 space-y-2">
                {Object.values(SLUG_CATEGORIA).map(cat => (
                  <label key={cat} className="flex items-center gap-3 p-2 rounded-lg cursor-pointer hover:bg-slate-50">
                    <input
                      type="checkbox"
                      checked={escalasParaImprimir.includes(cat)}
                      onChange={(e) => {
                        setEscalasParaImprimir(prev =>
                          e.target.checked ? [...prev, cat] : prev.filter(c => c !== cat)
                        );
                      }}
                      className="w-4 h-4 accent-blue-600"
                    />
                    <span className="text-sm text-slate-600">{cat}</span>
                  </label>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-3 px-6 py-4 border-t border-slate-200 bg-slate-50">
              <button
                onClick={() => setModalImpressaoOpen(false)}
                className="px-4 py-2 text-sm font-bold text-slate-600 hover:bg-slate-200 rounded-xl"
              >
                Cancelar
              </button>
              <button
                onClick={gerarPdfEscala}
                disabled={gerandoPdfEscala || escalasParaImprimir.length === 0}
                className="px-5 py-2 text-sm font-bold text-white bg-emerald-600 hover:bg-emerald-700 disabled:opacity-50 rounded-xl flex items-center gap-2"
              >
                <Printer size={16} /> {gerandoPdfEscala ? 'Gerando…' : 'Gerar PDF'}
              </button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
};

export default GestorDashboard;