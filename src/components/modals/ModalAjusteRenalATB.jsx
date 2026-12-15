import React, { useMemo, useState } from 'react';
import { X, FlaskConical, AlertTriangle, ShieldCheck, Syringe } from 'lucide-react';
import {
  ANTIMICROBIANOS,
  calcularCockcroftGault,
  classificarFuncaoRenal,
  acharFaixa,
  calcularDoseAbsoluta,
} from '../../config/ajusteRenalATB';

// ---------- leitura tolerante dos dados do prontuário ----------

const numero = (v) => {
  if (v === null || v === undefined || v === '') return null;
  const n = Number(String(v).replace(',', '.').replace(/[^\d.\-]/g, ''));
  return Number.isFinite(n) ? n : null;
};

const acharPorRegex = (obj, regex) => {
  if (!obj || typeof obj !== 'object') return null;
  for (const [k, v] of Object.entries(obj)) {
    if (regex.test(String(k))) {
      const n = numero(v);
      if (n !== null && n > 0) return { chave: k, valor: n };
    }
  }
  return null;
};

const idadeDe = (dataNascimento) => {
  if (!dataNascimento) return null;
  const s = String(dataNascimento).trim();
  let d = null;
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    d = new Date(s.slice(0, 10) + 'T12:00:00');
  } else if (/^\d{2}[\/\-]\d{2}[\/\-]\d{4}$/.test(s)) {
    const [dd, mm, aa] = s.split(/[\/\-]/);
    d = new Date(`${aa}-${mm}-${dd}T12:00:00`);
  }
  if (!d || isNaN(d.getTime())) return null;
  const hoje = new Date();
  let anos = hoje.getFullYear() - d.getFullYear();
  const m = hoje.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && hoje.getDate() < d.getDate())) anos -= 1;
  return anos > 0 && anos < 120 ? anos : null;
};

const formatarData = (valor) => {
  if (!valor) return '';
  const s = String(valor).trim();
  if (/^\d{4}-\d{2}-\d{2}/.test(s)) {
    const [a, m, d] = s.slice(0, 10).split('-');
    return `${d}-${m}-${a}`;
  }
  return s;
};

const lerDadosRenais = (p) => {
  const vazio = { peso: null, creatinina: null, crCl: null, idade: null, sexo: '', dataCreat: '' };
  if (!p) return vazio;

  // 1) Clearance já calculado no prontuário
  let crCl = null;
  for (const k of ['clearance', 'clearence', 'clCr', 'crCl', 'clearanceCreatinina', 'tfg']) {
    const n = numero(p[k]);
    if (n !== null && n > 0) { crCl = n; break; }
  }

  // 2) Creatinina nos exames (hoje, ontem, anteontem)
  let creatinina = null;
  let dataCreat = '';
  const labs = p.labs || {};
  for (const dia of ['today', 'yesterday', 'dayBefore']) {
    const bloco = labs[dia];
    const achado = acharPorRegex(bloco, /creatinina|^cr(eat)?$/i);
    if (achado) {
      creatinina = achado.valor;
      dataCreat = bloco?.date || '';
      break;
    }
  }
  if (creatinina === null) {
    for (const k of ['creatinina', 'creat']) {
      const n = numero(p[k]);
      if (n !== null && n > 0) { creatinina = n; break; }
    }
  }

  // 3) Peso
  let peso = numero(p.peso);
  if (peso === null) peso = numero(p.nutri?.peso);
  if (peso === null) peso = numero(p.nutri?.pesoPredito);

  return {
    peso,
    creatinina,
    crCl,
    idade: idadeDe(p.dataNascimento),
    sexo: p.sexo || '',
    dataCreat,
  };
};

// -------------------------------------------------------------

const ModalAjusteRenalATB = ({ isOpen, onClose, currentPatient }) => {
  const [drogaId, setDrogaId] = useState('');
  const [pesoManual, setPesoManual] = useState('');
  const [creatManual, setCreatManual] = useState('');

  const dados = useMemo(() => lerDadosRenais(currentPatient), [currentPatient]);

  const pesoFinal = numero(pesoManual) ?? dados.peso;
  const creatFinal = numero(creatManual) ?? dados.creatinina;

  const crClFinal = dados.crCl ?? calcularCockcroftGault({
    idade: dados.idade,
    peso: pesoFinal,
    creatinina: creatFinal,
    sexo: dados.sexo,
  });

  const classificacao = classificarFuncaoRenal(crClFinal);
  const droga = ANTIMICROBIANOS.find((d) => d.id === drogaId) || null;
  const faixa = droga && droga.ajuste ? acharFaixa(droga, crClFinal) : null;

  const mostrarPeso = !dados.crCl && dados.peso === null;
  const mostrarCreat = !dados.crCl && dados.creatinina === null;
  const faltaIdade = !dados.crCl && dados.idade === null;

  const cores = {
    slate: 'bg-slate-100 text-slate-700 border-slate-300',
    emerald: 'bg-emerald-50 text-emerald-700 border-emerald-300',
    lime: 'bg-lime-50 text-lime-700 border-lime-300',
    amber: 'bg-amber-50 text-amber-700 border-amber-300',
    orange: 'bg-orange-50 text-orange-700 border-orange-300',
    red: 'bg-red-50 text-red-700 border-red-300',
  };

  if (!isOpen) return null;

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-2 sm:p-4">
      <div className="bg-white w-full max-w-lg rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">

        {/* CABEÇALHO */}
        <div className="bg-gradient-to-r from-cyan-700 to-teal-700 p-4 text-white flex justify-between items-center shrink-0">
          <div className="flex items-center gap-2">
            <FlaskConical size={22} />
            <div>
              <h2 className="text-base font-black tracking-wide leading-tight">Ajuste Renal de ATB</h2>
              <p className="text-[10px] text-cyan-100 font-bold uppercase tracking-wider">Dose por clearance de creatinina</p>
            </div>
          </div>
          <button onClick={onClose} className="p-1 hover:bg-white/20 rounded-lg transition-colors">
            <X size={22} />
          </button>
        </div>

        <div className="p-4 overflow-y-auto space-y-4 bg-slate-50">

          {/* PAINEL DE CLEARANCE */}
          <div className={`rounded-xl border-2 p-3 ${cores[classificacao.cor]}`}>
            <div className="flex justify-between items-start gap-3">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-wider opacity-80">Clearance estimado</p>
                <p className="text-3xl font-black leading-none mt-1">
                  {crClFinal != null ? crClFinal : '—'}
                  {crClFinal != null && <span className="text-xs font-bold ml-1">mL/min</span>}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs font-black uppercase">{classificacao.rotulo}</p>
                <p className="text-[10px] font-bold opacity-70 mt-1">
                  {dados.crCl ? 'Lido do prontuário' : (crClFinal != null ? 'Cockcroft-Gault' : 'Faltam dados')}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-1.5 mt-3 text-[10px] font-bold">
              <span className="bg-white/70 px-2 py-0.5 rounded">
                Idade: {dados.idade ?? '—'}
              </span>
              <span className="bg-white/70 px-2 py-0.5 rounded">
                Peso: {pesoFinal ?? '—'} kg
              </span>
              <span className="bg-white/70 px-2 py-0.5 rounded">
                Cr: {creatFinal ?? '—'} mg/dL
              </span>
              <span className="bg-white/70 px-2 py-0.5 rounded">
                Sexo: {dados.sexo || '—'}
              </span>
              {dados.dataCreat && (
                <span className="bg-white/70 px-2 py-0.5 rounded">
                  Cr de {formatarData(dados.dataCreat)}
                </span>
              )}
            </div>
          </div>

          {/* CAMPOS FALTANTES — só o que falta */}
          {(mostrarPeso || mostrarCreat || faltaIdade) && (
            <div className="bg-white border border-slate-200 rounded-xl p-3 space-y-2">
              <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">
                Dados ausentes no prontuário — preencha para calcular
              </p>
              <div className="grid grid-cols-2 gap-2">
                {mostrarPeso && (
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Peso (kg)</label>
                    <input
                      type="number"
                      inputMode="decimal"
                      value={pesoManual}
                      onChange={(e) => setPesoManual(e.target.value)}
                      placeholder="ex.: 70"
                      className="w-full p-2 border border-slate-300 rounded-lg text-sm font-bold outline-none focus:border-teal-500"
                    />
                  </div>
                )}
                {mostrarCreat && (
                  <div>
                    <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Creatinina (mg/dL)</label>
                    <input
                      type="number"
                      inputMode="decimal"
                      value={creatManual}
                      onChange={(e) => setCreatManual(e.target.value)}
                      placeholder="ex.: 1,4"
                      className="w-full p-2 border border-slate-300 rounded-lg text-sm font-bold outline-none focus:border-teal-500"
                    />
                  </div>
                )}
              </div>
              {faltaIdade && (
                <p className="text-[11px] font-bold text-red-600 flex items-center gap-1">
                  <AlertTriangle size={12} /> Data de nascimento ausente no prontuário — Cockcroft-Gault não pode ser calculado.
                </p>
              )}
            </div>
          )}

          {/* SELEÇÃO DO ATB */}
          <div>
            <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Antimicrobiano</label>
            <select
              value={drogaId}
              onChange={(e) => setDrogaId(e.target.value)}
              className="w-full p-3 border-2 border-slate-300 rounded-xl text-sm font-bold text-slate-700 bg-white outline-none focus:border-teal-500"
            >
              <option value="">— Selecione o antimicrobiano —</option>
              {ANTIMICROBIANOS.map((d) => (
                <option key={d.id} value={d.id}>{d.nome}</option>
              ))}
            </select>
          </div>

          {/* RESULTADO */}
          {droga && (
            <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="bg-slate-100 px-3 py-2 flex justify-between items-center">
                <div>
                  <p className="text-sm font-black text-slate-800">{droga.nome}</p>
                  <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">{droga.classe}</p>
                </div>
                {droga.ajuste ? (
                  <span className="text-[10px] font-black bg-amber-100 text-amber-800 px-2 py-1 rounded uppercase">Ajustar</span>
                ) : (
                  <span className="text-[10px] font-black bg-emerald-100 text-emerald-800 px-2 py-1 rounded uppercase flex items-center gap-1">
                    <ShieldCheck size={11} /> Sem ajuste
                  </span>
                )}
              </div>

              <div className="p-3 space-y-2">
                {!droga.ajuste && (
                  <>
                    <p className="text-sm font-bold text-slate-700 flex items-start gap-1.5">
                      <Syringe size={14} className="text-teal-600 mt-0.5 shrink-0" />
                      {droga.doseHabitual}
                    </p>
                    <p className="text-[11px] text-slate-600 leading-relaxed">{droga.nota}</p>
                  </>
                )}

                {droga.ajuste && crClFinal == null && (
                  <p className="text-sm font-bold text-red-600 flex items-center gap-1.5">
                    <AlertTriangle size={14} /> Informe os dados ausentes para definir a faixa de dose.
                  </p>
                )}

                {droga.ajuste && crClFinal != null && !faixa && (
                  <p className="text-sm font-bold text-red-600 flex items-center gap-1.5">
                    <AlertTriangle size={14} /> Clearance fora das faixas cadastradas.
                  </p>
                )}

                {droga.ajuste && faixa && (
                  <>
                    <div className="bg-teal-50 border border-teal-200 rounded-lg p-3">
                      <p className="text-[10px] font-bold text-teal-700 uppercase tracking-wider mb-1">
                        Dose ajustada — CrCl {crClFinal} mL/min
                      </p>
                      <p className="text-sm font-black text-teal-900 leading-snug">{faixa.dose}</p>
                      {droga.pesoBase && pesoFinal && (
                        <p className="text-xs font-bold text-teal-800 mt-1">
                          Para {pesoFinal} kg: {calcularDoseAbsoluta(pesoFinal, faixa.mgPorKg || droga.mgPorKg)}
                        </p>
                      )}
                    </div>

                    {droga.unidade && (
                      <p className="text-[10px] font-bold text-slate-500 uppercase">Dose calculada pelo componente: {droga.unidade}</p>
                    )}

                    {droga.nota && (
                      <p className="text-[11px] text-slate-600 leading-relaxed">{droga.nota}</p>
                    )}

                    {droga.dialise && (
                      <div className="bg-slate-50 border border-slate-200 rounded-lg p-2">
                        <p className="text-[10px] font-bold text-slate-500 uppercase tracking-wider">Hemodiálise intermitente</p>
                        <p className="text-[11px] font-bold text-slate-700 mt-0.5">{droga.dialise}</p>
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          )}

          {/* AVISOS FIXOS */}
          <div className="bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-1.5">
            <p className="text-[11px] font-bold text-amber-900 flex items-start gap-1.5">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              A dose de ATAQUE nunca é ajustada por função renal — apenas a de manutenção.
            </p>
            <p className="text-[11px] font-bold text-amber-900 flex items-start gap-1.5">
              <AlertTriangle size={13} className="mt-0.5 shrink-0" />
              Em TRRC (hemodiafiltração contínua) estas faixas NÃO valem: as doses se aproximam das de função renal normal. Use meropenem 1 g 8/8 h, pip/tazo 4,5 g 6/6 h e vancomicina guiada por nível.
            </p>
          </div>

          <p className="text-[10px] text-slate-400 leading-relaxed text-center">
            Cockcroft-Gault com peso real. IMC ≥ 30: usar peso ajustado. Confirmar sempre com o protocolo institucional.
          </p>
        </div>

        {/* RODAPÉ */}
        <div className="p-3 bg-white border-t border-slate-200 shrink-0">
          <button
            type="button"
            onClick={onClose}
            className="w-full py-3 bg-slate-800 hover:bg-slate-900 text-white font-black rounded-xl shadow-lg transition-all uppercase tracking-wider"
          >
            Fechar
          </button>
        </div>
      </div>
    </div>
  );
};

export default ModalAjusteRenalATB;