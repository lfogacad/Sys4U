// ==============================================================
// AJUSTE RENAL DE ANTIMICROBIANOS — dados clínicos + Cockcroft-Gault
// --------------------------------------------------------------
// Faixas em mL/min (CrCl). min inclusivo, max exclusivo.
// A dose de ATAQUE nunca é ajustada — apenas a de manutenção.
// Em TRRC (hemodiafiltração contínua) estas faixas NÃO valem.
// ==============================================================

export const calcularCockcroftGault = ({ idade, peso, creatinina, sexo }) => {
  const i = Number(idade);
  const p = Number(peso);
  const c = Number(String(creatinina ?? '').replace(',', '.'));
  if (!Number.isFinite(i) || i <= 0 || i > 120) return null;
  if (!Number.isFinite(p) || p <= 0 || p > 400) return null;
  if (!Number.isFinite(c) || c <= 0 || c > 30) return null;
  let crCl = ((140 - i) * p) / (72 * c);
  const s = String(sexo || '').trim().toLowerCase();
  if (s.startsWith('f') || s === 'mulher') crCl *= 0.85;
  return Math.round(crCl * 10) / 10;
};

export const classificarFuncaoRenal = (crCl) => {
  if (crCl == null) return { rotulo: 'Sem clearance', cor: 'slate' };
  if (crCl >= 90) return { rotulo: 'Função renal normal', cor: 'emerald' };
  if (crCl >= 60) return { rotulo: 'Disfunção leve', cor: 'lime' };
  if (crCl >= 30) return { rotulo: 'Disfunção moderada', cor: 'amber' };
  if (crCl >= 15) return { rotulo: 'Disfunção grave', cor: 'orange' };
  return { rotulo: 'Falência renal', cor: 'red' };
};

export const acharFaixa = (droga, crCl) => {
  if (!droga || !Array.isArray(droga.faixas) || crCl == null) return null;
  return droga.faixas.find((f) => crCl >= f.min && crCl < (f.max ?? Infinity)) || null;
};

export const calcularDoseAbsoluta = (peso, mgPorKg) => {
  const p = Number(peso);
  if (!Number.isFinite(p) || p <= 0 || !Array.isArray(mgPorKg)) return '';
  const arred = (v) => Math.round(v / 10) * 10;
  const a = arred(mgPorKg[0] * p);
  const b = arred(mgPorKg[1] * p);
  return a === b ? `${a} mg` : `${a} a ${b} mg`;
};

export const ANTIMICROBIANOS = [
  {
    id: 'ceftriaxona',
    nome: 'Ceftriaxona',
    classe: 'Cefalosporina de 3ª geração',
    ajuste: false,
    doseHabitual: '1 a 2 g IV a cada 24 h (até 2 g a cada 12 h em meningite)',
    nota: 'Eliminação predominantemente biliar. Não requer ajuste por função renal, inclusive em diálise. Em insuficiência hepática grave somada à renal, considerar redução.',
  },
  {
    id: 'amox_clav',
    nome: 'Amoxicilina/Clavulanato',
    classe: 'Penicilina + inibidor de beta-lactamase',
    ajuste: true,
    unidade: 'dose pelo componente amoxicilina',
    faixas: [
      { min: 30, max: Infinity, dose: '500/125 mg VO 8/8 h ou 875/125 mg VO 12/12 h (IV: 1 g/200 mg 8/8 h)' },
      { min: 10, max: 30, dose: '500/125 mg VO a cada 12 h (dose máxima nesta faixa)' },
      { min: 0, max: 10, dose: '500/125 mg VO a cada 24 h' },
    ],
    dialise: '500/125 mg a cada 24 h, com dose suplementar após a sessão.',
  },
  {
    id: 'cefepime',
    nome: 'Cefepime',
    classe: 'Cefalosporina de 4ª geração',
    ajuste: true,
    faixas: [
      { min: 60, max: Infinity, dose: '2 g IV a cada 8 h' },
      { min: 30, max: 60, dose: '2 g IV a cada 12 h' },
      { min: 11, max: 30, dose: '2 g IV a cada 24 h' },
      { min: 0, max: 11, dose: '1 g IV a cada 24 h' },
    ],
    dialise: '1 g IV a cada 24 h, administrado após a sessão.',
    nota: 'Ataque de 2 g independente da função renal. Risco de neurotoxicidade por acúmulo (encefalopatia, mioclonias, convulsões) — se o paciente rebaixar o nível de consciência sem outra causa, é o primeiro a suspeitar.',
  },
  {
    id: 'oxacilina',
    nome: 'Oxacilina',
    classe: 'Penicilina antiestafilocócica',
    ajuste: false,
    doseHabitual: '2 g IV a cada 4 h (8 a 12 g/dia)',
    nota: 'Eliminação hepática. Não requer ajuste por função renal.',
  },
  {
    id: 'ampicilina',
    nome: 'Ampicilina',
    classe: 'Aminopenicilina',
    ajuste: true,
    faixas: [
      { min: 50, max: Infinity, dose: '1 a 2 g IV a cada 4 a 6 h' },
      { min: 30, max: 50, dose: '1 a 2 g IV a cada 6 a 8 h' },
      { min: 15, max: 30, dose: '0,5 a 1 g IV a cada 8 a 12 h' },
      { min: 0, max: 15, dose: '0,5 g IV a cada 12 a 24 h' },
    ],
    dialise: '1 a 2 g IV a cada 24 h, com dose após a sessão.',
  },
  {
    id: 'tazocin',
    nome: 'Tazocin (Piperacilina/Tazobactam)',
    classe: 'Penicilina + inibidor de beta-lactamase',
    ajuste: true,
    faixas: [
      { min: 40, max: Infinity, dose: '4,5 g IV a cada 6 h' },
      { min: 20, max: 40, dose: '3,375 g IV a cada 6 h' },
      { min: 0, max: 20, dose: '2,25 g IV a cada 6 h' },
    ],
    dialise: '2,25 g IV a cada 8 h + 0,75 g após a sessão.',
    nota: 'Infusão estendida (3 a 4 h) melhora o tempo acima da CIM e é preferível em paciente grave.',
  },
  {
    id: 'meropenem',
    nome: 'Meropenem',
    classe: 'Carbapenêmico',
    ajuste: true,
    faixas: [
      { min: 50, max: Infinity, dose: '1 g IV a cada 8 h (2 g 8/8 h em SNC ou infecção grave)' },
      { min: 26, max: 50, dose: '1 g IV a cada 12 h' },
      { min: 10, max: 26, dose: '0,5 g IV a cada 12 h' },
      { min: 0, max: 10, dose: '0,5 g IV a cada 24 h' },
    ],
    dialise: '0,5 g IV a cada 24 h, após a sessão.',
    nota: 'Em infecção do SNC manter a dose alta mesmo com função renal reduzida. Infusão estendida de 3 h é preferível em UTI.',
  },
  {
    id: 'clindamicina',
    nome: 'Clindamicina',
    classe: 'Lincosamida',
    ajuste: false,
    doseHabitual: '600 a 900 mg IV a cada 8 h',
    nota: 'Metabolismo hepático. Não requer ajuste por função renal.',
  },
  {
    id: 'vancomicina',
    nome: 'Vancomicina',
    classe: 'Glicopeptídeo',
    ajuste: true,
    pesoBase: true,
    mgPorKg: [15, 20],
    faixas: [
      { min: 90, max: Infinity, dose: '15 a 20 mg/kg IV a cada 8 a 12 h' },
      { min: 50, max: 90, dose: '15 a 20 mg/kg IV a cada 12 a 24 h' },
      { min: 20, max: 50, dose: '15 a 20 mg/kg IV a cada 24 h' },
      { min: 0, max: 20, dose: 'Dose única de 15 a 20 mg/kg; redosar guiado por nível sérico' },
    ],
    dialise: 'Ataque de 15 a 20 mg/kg; manutenção guiada por nível (ex.: 1 g após cada sessão).',
    nota: 'Ataque NUNCA é reduzido. Meta AUC24/MIC 400 a 600 (vale 15 a 20 para infecção grave). IMC ≥ 30: usar peso ajustado. Nunca dose fixa de 1 g em ataque.',
  },
  {
    id: 'fluconazol',
    nome: 'Fluconazol',
    classe: 'Azol',
    ajuste: true,
    faixas: [
      { min: 50, max: Infinity, dose: '400 a 800 mg/dia (dose plena)' },
      { min: 0, max: 50, dose: '50% da dose: 200 a 400 mg/dia' },
    ],
    dialise: '50% da dose, administrada após a sessão.',
  },
  {
    id: 'anfotericina_b',
    nome: 'Anfotericina B',
    classe: 'Polieno',
    ajuste: false,
    doseHabitual: 'Desoxicolato 0,7 a 1 mg/kg/dia; formulação lipossomal 3 a 5 mg/kg/dia',
    nota: 'Não há ajuste de dose por função renal — o problema é a nefrotoxicidade, não o acúmulo. Monitorar creatinina, potássio e magnésio diariamente. Preferir formulação lipossomal em disfunção renal instalada.',
  },
  {
    id: 'amicacina',
    nome: 'Amicacina',
    classe: 'Aminoglicosídeo',
    ajuste: true,
    pesoBase: true,
    mgPorKg: [15, 20],
    faixas: [
      { min: 60, max: Infinity, dose: '15 a 20 mg/kg IV a cada 24 h' },
      { min: 40, max: 60, dose: '15 a 20 mg/kg IV a cada 36 h' },
      { min: 25, max: 40, dose: '15 a 20 mg/kg IV a cada 48 h' },
      { min: 10, max: 25, dose: '15 a 20 mg/kg IV a cada 72 h (ou 7,5 mg/kg a cada 24 h)' },
      { min: 0, max: 10, dose: '7,5 mg/kg; redosar guiado por nível sérico', mgPorKg: [7.5, 7.5] },
    ],
    dialise: '5 a 7,5 mg/kg após a sessão.',
    nota: 'Ataque pleno, uma vez por dia. Evitar associação com outros nefrotóxicos. Em terapia prolongada, monitorar função auditiva.',
  },
  {
    id: 'gentamicina',
    nome: 'Gentamicina',
    classe: 'Aminoglicosídeo',
    ajuste: true,
    pesoBase: true,
    mgPorKg: [5, 7],
    faixas: [
      { min: 60, max: Infinity, dose: '5 a 7 mg/kg IV a cada 24 h' },
      { min: 40, max: 60, dose: '5 a 7 mg/kg IV a cada 36 h' },
      { min: 25, max: 40, dose: '5 a 7 mg/kg IV a cada 48 h' },
      { min: 10, max: 25, dose: '5 a 7 mg/kg IV a cada 72 h (ou 2 mg/kg a cada 24 h)' },
      { min: 0, max: 10, dose: '2 mg/kg; redosar guiado por nível sérico', mgPorKg: [2, 2] },
    ],
    dialise: '1 a 2 mg/kg após a sessão.',
  },
  {
    id: 'ciprofloxacino',
    nome: 'Ciprofloxacino',
    classe: 'Fluoroquinolona',
    ajuste: true,
    faixas: [
      { min: 30, max: Infinity, dose: '400 mg IV a cada 8 a 12 h (VO: 500 a 750 mg 12/12 h)' },
      { min: 0, max: 30, dose: '400 mg IV a cada 12 h (VO: 500 mg a cada 12 h)' },
    ],
    dialise: 'Mesma faixa de CrCl < 30, administrada após a sessão.',
  },
  {
    id: 'levofloxacino',
    nome: 'Levofloxacino',
    classe: 'Fluoroquinolona',
    ajuste: true,
    faixas: [
      { min: 50, max: Infinity, dose: '500 a 750 mg IV/VO a cada 24 h' },
      { min: 20, max: 50, dose: 'Ataque de 500 a 750 mg, depois 250 mg a cada 24 h' },
      { min: 0, max: 20, dose: 'Ataque de 500 a 750 mg, depois 250 mg a cada 48 h' },
    ],
    dialise: 'Ataque pleno, depois 250 mg a cada 48 h; considerar suplemento após a sessão.',
  },
  {
    id: 'metronidazol',
    nome: 'Metronidazol',
    classe: 'Nitroimidazol',
    ajuste: false,
    doseHabitual: '500 mg IV a cada 8 h',
    nota: 'Metabolismo hepático. Não requer ajuste por função renal. Em insuficiência hepática grave, considerar redução.',
  },
  {
    id: 'smt_tmp',
    nome: 'SMT/TMP (Sulfametoxazol/Trimetoprima)',
    classe: 'Sulfonamida + trimetoprima',
    ajuste: true,
    unidade: 'dose pelo componente trimetoprima',
    faixas: [
      { min: 30, max: Infinity, dose: '800/160 mg VO a cada 12 h (PCP: 15 a 20 mg/kg/dia de TMP)' },
      { min: 15, max: 30, dose: '50% da dose: 400/80 a 800/160 mg a cada 12 a 24 h' },
      { min: 0, max: 15, dose: 'Evitar; se indispensável, 25 a 50% da dose a cada 24 h' },
    ],
    dialise: '400/80 mg a cada 24 h após a sessão, ou 50% de suplemento pós-diálise.',
    nota: 'Vigiar hipercalemia, cristalúria (hidratar) e mielotoxicidade. Interage com varfarina e aumenta potássio.',
  },
  {
    id: 'polimixina_b',
    nome: 'Polimixina B',
    classe: 'Polimixina',
    ajuste: false,
    doseHabitual: '1,5 a 2,5 mg/kg/dia IV divididos a cada 12 h (ataque de 2 a 2,5 mg/kg)',
    nota: 'Depuração NÃO renal — não precisa de ajuste por clearance. Não confundir com o colistimetato de sódio (CMS), que é de eliminação renal e exige ajuste por função renal. Nefrotoxicidade e bloqueio neuromuscular são dependentes de dose, não de acúmulo.',
  },
  {
    id: 'azitromicina',
    nome: 'Azitromicina',
    classe: 'Macrolídeo',
    ajuste: false,
    doseHabitual: '500 mg IV/VO a cada 24 h',
    nota: 'Eliminação predominantemente biliar. Não requer ajuste por função renal.',
  },
];