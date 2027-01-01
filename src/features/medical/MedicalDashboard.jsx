import React, { useState, useRef, useEffect } from 'react';
import { setDoc, doc, collection, getDocs, query, where, serverTimestamp } from 'firebase/firestore';
import { db } from '../../config/firebase';
import { AlertCircle, Edit3, X, Sparkles, PlusCircle, ClipboardCheck, Loader2, Plus, FileText, Activity, ChevronDown, 
         ChevronRight, HeartPulse, Brain, Clock, Pill, CheckCircle, CheckCircle2, FlaskConical } from 'lucide-react';
import { BH_HOURS, OPCOES_DVA, GLASGOW_AO, GLASGOW_RV, GLASGOW_RM, RASS_OPTS, OPCOES_SEDATIVOS } from '../../constants/clinicalLists';
import { getAutoSOFA2, getSOFAMortality, calculateNoraDose, getBestGlasgowForSOFA, analyzeOliguriaForSOFA, 
         calculateGlasgowTotal, formatDateDDMM, getDaysD0 } from '../../utils/core';
import ModalCulturaRapida from '../../components/ModalCulturaRapida';
import ModalSugestaoATB from "../../components/modals/ModalSugestaoATB";
import ModalAjusteRenalATB from '../../components/modals/ModalAjusteRenalATB';
import SofaDashboard from '../../features/medical/SofaDashboard';
import { ModalPortal } from '../../components/ModuloUTI';
import { salvarHppComorbidades } from '../../utils/prontuarioPermanente';

const formatarDataBR = (dataISO) => {
  if (!dataISO) return "";
  const partes = dataISO.split("-");
  if (partes.length !== 3) return dataISO;
  const [ano, mes, dia] = partes;
  return `${dia}/${mes}/${ano}`;
};

const MedicalDashboard = ({
  currentPatient,
  userProfile,
  isEditable,
  patients,
  activeTab,
  setPatients,
  updateNested,
  updateP,
  handleBlurSave,
  clearDate,
  toggleArrayItem,
  erroEvolucaoIA,
  copyToClipboardFallback,
  abrirChecklistEvolucao,
  isGeneratingAI,
  setShowATBHistoryModal,
  clearAntibiotic,
  updateAntibiotic,
  replaceAntibiotics,
  addAntibiotic,
  removeAntibiotic,
  handleEditAdmission,
  handleNeuroSwitch,
  savePaciente,
  salvarHistoriaClinica
}) => {
  
  // 👇 INJETAMOS O "CÉREBRO" DO BOTÃO AQUI DENTRO:
  const [historyOpen, setHistoryOpen] = useState(false);
  const [showSugestaoModal, setShowSugestaoModal] = useState(false);
  const [modalImagemTorax, setModalImagemTorax] = useState({
    isOpen: false,
    data: '',
    novoInfiltrado: null
  });

  const [modalCulturaRapida, setModalCulturaRapida] = useState(false);

  const [showAjusteRenalModal, setShowAjusteRenalModal] = useState(false);

  // Estado local da História Clínica (digitação instantânea, sem depender do servidor)
  const [historiaLocal, setHistoriaLocal] = useState(currentPatient.historiaClinica || "");
  const historiaTimer = useRef(null);
  const historiaPacienteRef = useRef(currentPatient?.id || currentPatient?.leito || null);

  useEffect(() => {
    const chave = currentPatient?.id || currentPatient?.leito || null;
    if (chave !== historiaPacienteRef.current) {
      historiaPacienteRef.current = chave;
      setHistoriaLocal(currentPatient.historiaClinica || "");
    }
  }, [currentPatient?.id, currentPatient?.leito, currentPatient?.historiaClinica]);

  // MUC — campo independente dentro da História Clínica.
  // Fonte: pacientes/{docId}.medicamentosUsoHabitual (não toca admissionData).
  const [mucLocal, setMucLocal] = useState("");
  const mucTimer = useRef(null);
  const mucPacienteRef = useRef(null);

  const mucCpfRef = useRef(null);

  useEffect(() => {
    let ativo = true;
    clearTimeout(mucTimer.current);
    mucPacienteRef.current = null;
    const cpfBruto = currentPatient?.cpf || currentPatient?.admissionData?.cpf || "";
    const cpf = String(cpfBruto).replace(/\D/g, '');
    if (cpf !== mucCpfRef.current) {
      mucCpfRef.current = cpf;
      setMucLocal("");                     // só limpa ao trocar de paciente
    }
    if (!cpf) {
      console.warn('[SYS4U][MUC] Paciente sem CPF no leito nem na admissão — campo MUC não será carregado.');
      return;
    }
    (async () => {
      try {
        const snap = await getDocs(query(collection(db, 'pacientes'), where('cpf', '==', cpf)));
        if (!ativo) return;
        if (snap.empty) {
          console.warn('[SYS4U][MUC] Nenhum documento em "pacientes" para o CPF', cpf);
          return;
        }
        mucPacienteRef.current = snap.docs[0].id;
        const valor = String(snap.docs[0].data().medicamentosUsoHabitual || '');
        console.log('[SYS4U][MUC] Carregado:', { pacienteDocId: snap.docs[0].id, valor });
        setMucLocal(valor);
      } catch (e) {
        console.warn('[SYS4U] Falha ao ler MUC:', e);
      }
    })();
    return () => { ativo = false; };
  }, [
    currentPatient?.cpf,
    currentPatient?.admissionData?.cpf,
    currentPatient?.idInternacao,
    currentPatient?.dataInternacao
  ]);

  const salvarMuc = async (valor) => {
    const docId = mucPacienteRef.current;
    if (!docId) return;
    try {
      await setDoc(doc(db, 'pacientes', docId), {
        medicamentosUsoHabitual: String(valor || '').trim(),
        atualizadoPor: userProfile?.nome || 'Usuário',
        dataAtualizacao: serverTimestamp()
      }, { merge: true });
    } catch (e) {
      console.warn('[SYS4U] Erro ao salvar MUC:', e);
    }
  };

  const handleMucChange = (e) => {
    const v = e.target.value;
    setMucLocal(v);
    clearTimeout(mucTimer.current);
    mucTimer.current = setTimeout(() => salvarMuc(v), 800);
  };

  const handleMucBlur = () => {
    clearTimeout(mucTimer.current);
    salvarMuc(mucLocal);
  };

  // Evolução da IA é por paciente: mora em medical.evolucaoIA do documento do leito
  const aiEvolution = currentPatient?.medical?.evolucaoIA || "";

  const handleHistoriaChange = (e) => {
    const v = e.target.value;
    setHistoriaLocal(v);                       // atualiza a tela na hora (nunca "apaga")
    clearTimeout(historiaTimer.current);
    historiaTimer.current = setTimeout(() => { // salva 800ms após a última tecla
      updateP("historiaClinica", v);
    }, 800);
  };

  const handleHistoriaBlur = () => {
    clearTimeout(historiaTimer.current);       // flush imediato ao sair do campo
    updateP("historiaClinica", historiaLocal);

    // 🛡️ Grava SÓ o historiaClinica (merge), via função do ModuloUTI
    // (que tem acesso ao db) — sem depender do save() do paciente inteiro.
    if (typeof salvarHistoriaClinica === "function") {
      salvarHistoriaClinica(historiaLocal);
    }

    handleBlurSave("Médico: Editou História Clínica");
  };

  const salvarImagemTorax = () => {
    if (!modalImagemTorax.data || !modalImagemTorax.novoInfiltrado) return;

    // 📅 ÚNICA PERSISTÊNCIA: registra a data SOMENTE quando há novo/progressivo infiltrado (auditoria)
    if (modalImagemTorax.novoInfiltrado === 'sim') {
      const historicoAtual = Array.isArray(currentPatient?.medical?.historicoInfiltrado)
        ? currentPatient.medical.historicoInfiltrado
        : [];
      const novoRegistro = {
        data: modalImagemTorax.data,                 // AAAA-MM-DD (data do exame)
        registradoEm: new Date().toISOString()       // quando foi lançado no sistema
      };
      updateNested("medical", "historicoInfiltrado", [...historicoAtual, novoRegistro]);
    }

    if (typeof handleBlurSave === "function") {
      handleBlurSave(`Medicina: Imagem de tórax em ${modalImagemTorax.data} — novo infiltrado: ${modalImagemTorax.novoInfiltrado}`);
    }

    setModalImagemTorax({ isOpen: false, data: '', novoInfiltrado: null });
  };

const diureseStats = typeof analyzeOliguriaForSOFA === 'function' ? analyzeOliguriaForSOFA(currentPatient) : null;

    const handleApplySugestaoATB = (drugs) => {
    const currentAtbs = currentPatient.antibiotics || [];
    const _hoje = new Date();
    const today = `${_hoje.getFullYear()}-${String(_hoje.getMonth() + 1).padStart(2, '0')}-${String(_hoje.getDate()).padStart(2, '0')}`;
    
    // Mapeia os remédios sugeridos com a dose no nome
    const newAtbs = drugs.map(d => ({
      name: `${d.nome} - ${d.manutencao}`,
      date: today,
      locked: true // Já entra fixado e verdinho!
    }));

    // Filtra as linhas vazias e junta com os novos remédios
    const filteredAtbs = currentAtbs.filter(a => a.name || a.date);
    const updatedAtbs = [...filteredAtbs, ...newAtbs];

    // Garante a linha vazia no final para o médico poder digitar novos depois
    updatedAtbs.push({ name: "", date: "", locked: false });

    // Usa a nova função super-poderosa para injetar a lista inteira de uma vez
    if (replaceAntibiotics) {
      replaceAntibiotics(updatedAtbs);
      setTimeout(() => handleBlurSave("Médico: Aplicou Sugestão de ATB via Assistente"), 300);
    } else {
      alert("Erro: A função replaceAntibiotics não foi passada para o MedicalDashboard.");
    }
  };

  return (
    <fieldset disabled={!isEditable} className="space-y-6 animate-fadeIn min-w-0 border-0 p-0 m-0">
      {/* === DASHBOARD DE GRAVIDADE SOFA-2 (AUTOMATIZADO) === */}
      <SofaDashboard
        patient={currentPatient}
        updateNested={updateNested}
        setPatients={setPatients}
        activeTab={activeTab}
        updateP={updateP}
        userIdentity={userProfile?.perfil || userProfile?.role}
        savePaciente={savePaciente}
      />

      {/* BOTÃO DE REABRIR ADMISSÃO + IMAGEM TÓRAX */}
      <div className="flex justify-end mb-6 print:hidden gap-2">
        {/* NOVO: + CULTURA */}
        <button
          onClick={(e) => {
            e.preventDefault();
            setModalCulturaRapida(true);
          }}
          disabled={!isEditable}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition shadow-sm ${
            !isEditable
              ? "bg-gray-100 text-gray-400 cursor-not-allowed"
              : "bg-orange-50 text-orange-700 hover:bg-orange-100 border border-orange-200"
          }`}
          title="Registrar coleta de cultura (CCIH)"
        >
          <Plus size={16} /> Cultura
        </button>
        {/* NOVO: + IMAGEM TÓRAX */}
        <button
          onClick={(e) => {
            e.preventDefault();
            setModalImagemTorax({ isOpen: true, data: new Date().toISOString().split('T')[0], novoInfiltrado: null });
          }}
          disabled={!isEditable}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition shadow-sm ${
            !isEditable
              ? "bg-gray-100 text-gray-400 cursor-not-allowed"
              : "bg-sky-50 text-sky-700 hover:bg-sky-100 border border-sky-200"
          }`}
          title="Registrar exame de imagem pulmonar e novo infiltrado (critério de PAV)"
        >
          <Plus size={16} /> Imagem Tórax
        </button>

        <button
          onClick={(e) => {
            e.preventDefault();
            if (handleEditAdmission) handleEditAdmission();
          }}
          disabled={!isEditable}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition shadow-sm ${
            !isEditable
              ? "bg-gray-100 text-gray-400 cursor-not-allowed"
              : "bg-indigo-50 text-indigo-700 hover:bg-indigo-100 border border-indigo-200"
          }`}
          title="Reabrir e editar dados da Admissão Médica"
        >
          <Edit3 size={16} /> Ver Admissão Médica
        </button>
      </div>

      {/* ALERTA DE SEPSE */}
      {currentPatient.sofa_data_technical?.sepsis_protocol_active && (
        <div className="bg-red-100 border-2 border-red-500 text-red-800 rounded-xl p-4 flex items-center justify-between mb-8 shadow-sm animate-pulse">
          <div className="flex items-center gap-3">
            <AlertCircle size={28} className="text-red-600" />
            <div>
              <h4 className="font-black uppercase text-sm">Alerta Clínico: Δ SOFA ≥ 2</h4>
              <p className="font-medium text-xs opacity-90">Suspeita de infecção confirmada. <span className="font-bold underline">Sugiro iniciar protocolo de Sepse (Pacote de 1 hora)</span>.</p>
            </div>
          </div>
          <button 
            onClick={() => updateNested("sofa_data_technical", "sepsis_protocol_active", false)}
            className="text-red-400 hover:text-red-700 transition-colors p-2"
            title="Descartar Alerta"
          >
            <X size={24} />
          </button>
        </div>
      )}

      {/* DADOS CLÍNICOS, ORIGEM E DIAGNÓSTICO REORGANIZADOS */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-4 bg-slate-50 p-4 rounded-xl">
        
        {/* 1. DATA DE ADMISSÃO: 1º no Celular | 2º no PC (Direita) */}
        <div className="order-1 md:order-2">
          <label className="text-xs font-bold text-gray-400">Data de Admissão</label>
          <div className="w-full p-2 border border-slate-200 rounded-lg bg-slate-100/50 min-h-[38px] text-sm flex items-center text-slate-500 font-medium">
            {formatarDataBR(currentPatient.dataInternacao) || "Não informada"}
          </div>
        </div>

        {/* 2. PROCEDÊNCIA: 2º no Celular | 1º no PC (Esquerda) */}
        <div className="order-2 md:order-1">
          <label className="text-xs font-bold text-gray-400">Procedência / Origem</label>
          {(() => {
            const origensLista = [
              "Alto Paraíso", "Ariquemes-CDP", "Ariquemes-HMA", "Ariquemes-HMI", "Ariquemes-UPA",
              "Ariquemes-HMS", "Ariquemes-HSF", "Ariquemes-HBJ",
              "Buritis", "Cacaulândia", "Cacoal", "Campo Novo de Rondônia", "Cujubim", 
              "Jaru", "Ji-Paraná", "Machadinho D´Oeste", "Monte Negro", "Ouro Preto D´Oeste", 
              "Porto Velho", "Rio Crespo", "Vale do Anari", "Vilhena"
            ];
            
            const valorAtual = currentPatient.procedencia || currentPatient.origem || "";
            const isOutro = valorAtual && !origensLista.includes(valorAtual) && valorAtual !== " ";

            // 🔥 CORREÇÃO: Removemos o setTimeout e o handleBlurSave daqui!
            // Agora essa função apenas atualiza a tela instantaneamente.
            const handleAlterarSelect = (novoValor) => {
              if (valorAtual && valorAtual !== " " && valorAtual !== novoValor) {
                if (!window.confirm("⚠️ Deseja mesmo alterar a procedência deste paciente? Isso afetará os indicadores epidemiológicos.")) {
                  return; // Aborta
                }
              }
              
              updateP("procedencia", novoValor);
            };

            return (
              <div className="flex flex-col gap-2">
                <select
                  className="w-full p-2 border rounded-lg bg-white outline-none focus:ring-2 focus:ring-indigo-200 text-slate-700 font-semibold"
                  value={isOutro ? "Outro" : valorAtual}
                  onChange={(e) => handleAlterarSelect(e.target.value)}
                  // 🔥 CORREÇÃO: O salvamento no banco de dados acontece no onBlur (quando clica fora)
                  onBlur={(e) => {
                    if (e.target.value && e.target.value !== " " && e.target.value !== "Outro") {
                      handleBlurSave(`Médico: Alterou a procedência para ${e.target.value}`);
                    }
                  }}
                  disabled={!isEditable}
                >
                  <option value="">Selecione...</option>
                  {origensLista.map(o => (
                    <option key={o} value={o}>{o}</option>
                  ))}
                  <option value="Outro">Outro (Digitar)</option>
                </select>

                {/* CAMPO DE TEXTO PARA "OUTRO" */}
                {isOutro && (
                  <input
                    type="text"
                    placeholder="Digite a procedência..."
                    className="w-full p-2 border rounded-lg bg-white outline-none focus:ring-2 focus:ring-indigo-200 text-slate-700 font-semibold animate-fadeIn"
                    value={valorAtual}
                    onChange={(e) => updateP("procedencia", e.target.value)}
                    onBlur={(e) => {
                      if (e.target.value && e.target.value.trim() !== "") {
                        handleBlurSave(`Médico: Alterou a procedência para ${e.target.value}`);
                      }
                    }}
                    disabled={!isEditable}
                  />
                )}
              </div>
            );
          })()}
        </div>

        {/* 3. DIAGNÓSTICO PRINCIPAL: 3º no Celular | 3º no PC (Esquerda) */}
        <div className="order-3 md:order-3">
          <label className="text-xs font-bold text-gray-400">Diagnóstico Principal</label>
          <textarea 
            value={currentPatient.diagnostico || ""} 
            onChange={(e) => updateP("diagnostico", e.target.value)} 
            onBlur={() => handleBlurSave("Médico: Editou Diagnóstico")}
            className="w-full p-2 border rounded-lg h-24 bg-white resize-none outline-none focus:ring-2 focus:ring-teal-100" 
          />
        </div>

        {/* 4. HPP / COMORBIDADES: 4º no Celular | 4º no PC (Direita) */}
        <div className="order-4 md:order-4">
          <label className="text-xs font-bold text-gray-400">HPP / Comorbidades</label>
          <textarea 
            value={currentPatient.comorbidades || ""} 
            onChange={(e) => updateP("comorbidades", e.target.value)} 
            onBlur={(e) => {
              handleBlurSave("Médico: Editou HPP/Comorbidades");
              if (mucPacienteRef.current) {
                salvarHppComorbidades(mucPacienteRef.current, e.target.value, userProfile);
              }
            }}
            className="w-full p-2 border rounded-lg h-24 bg-white resize-none outline-none focus:ring-2 focus:ring-teal-100" 
          />
        </div>
        
      </div>

      {/* HISTÓRIA CLÍNICA */}
      <div className="bg-slate-50 p-4 rounded-xl border border-slate-100 transition-all duration-300">
        <button 
          type="button"
          onClick={() => setHistoryOpen(!historyOpen)} 
          className="flex items-center gap-2 font-bold text-slate-700 w-full text-left hover:text-teal-600 transition-colors outline-none"
        >
          {historyOpen ? <ChevronDown size={20} className="text-teal-600" /> : <ChevronRight size={20} />} 
          História Clínica
        </button>
        
        {historyOpen && (
          <div className="pt-3 animate-fadeIn">
            <textarea 
              value={historiaLocal} 
              onChange={handleHistoriaChange} 
              onBlur={handleHistoriaBlur}
              className="w-full p-3 border border-slate-200 rounded-lg h-32 text-sm bg-white outline-none focus:ring-2 focus:ring-teal-100 resize-none shadow-inner" 
              placeholder="Digite a história clínica detalhada do paciente..." 
            />
            <div className="mt-3">
              <label className="block text-xs font-bold text-slate-500 uppercase mb-1">
                Medicamentos de Uso Habitual
              </label>
              <textarea
                value={mucLocal}
                onChange={handleMucChange}
                onBlur={handleMucBlur}
                className="w-full p-3 border border-slate-200 rounded-lg h-20 text-sm bg-white outline-none focus:ring-2 focus:ring-teal-100 resize-none shadow-inner"
                placeholder="Medicamentos em uso contínuo antes da internação..."
              />
            </div>
          </div>
        )}
      </div>

      {/* CARDIO, RENAL & NEURO */}
      <div className="grid md:grid-cols-2 gap-6">
        
        {/* COLUNA ESQUERDA: Empilha Cardio e Renal para aproveitar o espaço */}
        <div className="flex flex-col gap-6">
          
          {/* --- CARDIOVASCULAR --- */}
          <div className="p-4 border rounded-xl bg-red-50/20">
            <h4 className="font-bold text-red-800 mb-4 flex items-center gap-2"><HeartPulse size={16} /> Cardiovascular</h4>
            <label className="flex items-center gap-2 mb-2 font-bold">
              <input 
                type="checkbox" 
                checked={currentPatient.cardio?.dva || false} 
                onChange={(e) => updateNested("cardio", "dva", e.target.checked)} 
              /> 
              DVA (Drogas Vasoativas)
            </label>
            
            {currentPatient.cardio?.dva && (
              <div className="grid grid-cols-2 gap-2 pl-4">
                {OPCOES_DVA.map((d) => (
                  <label key={d} className="flex items-center gap-1 text-sm cursor-pointer">
                    <input 
                      type="checkbox" 
                      checked={currentPatient.cardio?.drogasDVA?.includes(d) || false} 
                      onChange={(e) => {
                        // Lê de patients[activeTab] (estado mais atual), não da prop defasada.
                        const arrAtual = patients?.[activeTab]?.cardio?.drogasDVA
                          || currentPatient.cardio?.drogasDVA
                          || [];
                        const arr = e.target.checked
                          ? (arrAtual.includes(d) ? arrAtual : [...arrAtual, d])
                          : arrAtual.filter(i => i !== d);
                        updateNested("cardio", "drogasDVA", arr);
                      }} 
                    /> 
                    {d}
                  </label>
                ))}
              </div>
            )}
          </div>

          {/* --- RENAL / FLUIDOS (NOVO - Ocupando o espaço vazio) --- */}
          <div className="p-4 border rounded-xl bg-amber-50/20">
            <h4 className="font-bold text-amber-800 mb-4 flex items-center gap-2">Renal / Fluidos</h4>
            
            <label className="flex items-center gap-2 cursor-pointer group">
              <input 
                type="checkbox" 
                className="w-4 h-4 text-amber-600 rounded border-amber-300 focus:ring-amber-500"
                checked={currentPatient.medical?.hemodialise || currentPatient.enfermagem?.hemodialise || false} 
                onChange={(e) => {
                  const isChecked = e.target.checked;
                  // Atualiza as duas abas simultaneamente!
                  updateNested("medical", "hemodialise", isChecked);
                  updateNested("enfermagem", "hemodialise", isChecked);
                }} 
                onBlur={() => handleBlurSave("Médico: Alterou status de Hemodiálise")}
              />
              <span className="text-sm font-bold text-slate-700 group-hover:text-amber-700 transition-colors">
                Paciente em Hemodiálise (TRS)
              </span>
            </label>

            {/* O PAINEL DE DIURESE AUTOMÁTICO */}
            <div className="mt-4 pt-3 border-t border-amber-200">
              <p className="text-[10px] font-bold text-amber-800 mb-2 uppercase flex items-center gap-1">
                Monitoramento de Diurese
              </p>
              
              {!diureseStats?.hasWeight ? (
                <p className="text-xs text-red-500 font-bold bg-red-50 p-2 rounded border border-red-200">
                  ⚠️ Peso ausente. Insira o peso para calcular o débito urinário.
                </p>
              ) : (
                <div className="grid grid-cols-3 gap-2 text-center">
                  
                  {/* Caixa 6 Horas */}
                  <div className={`p-1.5 rounded-lg border shadow-sm ${diureseStats.oliguria6h ? 'bg-red-50 border-red-300 text-red-700' : 'bg-white border-amber-200 text-amber-700'}`}>
                    <div className="text-[9px] uppercase font-bold opacity-70 mb-0.5">Últimas 6h</div>
                    <div className="text-sm font-black">{diureseStats.ml6}</div>
                    <div className="text-[8px] font-bold uppercase mt-0.5">ml/kg/h</div>
                  </div>
                  
                  {/* Caixa 12 Horas */}
                  <div className={`p-1.5 rounded-lg border shadow-sm ${diureseStats.oliguria12h ? 'bg-red-50 border-red-300 text-red-700' : 'bg-white border-amber-200 text-amber-700'}`}>
                    <div className="text-[9px] uppercase font-bold opacity-70 mb-0.5">Últimas 12h</div>
                    <div className="text-sm font-black">{diureseStats.ml12}</div>
                    <div className="text-[8px] font-bold uppercase mt-0.5">ml/kg/h</div>
                  </div>
                  
                  {/* Caixa 24 Horas */}
                  <div className={`p-1.5 rounded-lg border shadow-sm ${diureseStats.oliguria24h ? 'bg-red-50 border-red-300 text-red-700' : 'bg-white border-amber-200 text-amber-700'}`}>
                    <div className="text-[9px] uppercase font-bold opacity-70 mb-0.5">Últimas 24h</div>
                    <div className="text-sm font-black">{diureseStats.ml24}</div>
                    <div className="text-[8px] font-bold uppercase mt-0.5">ml/kg/h</div>
                  </div>
                  
                </div>
              )}
            </div>
          </div>
          
        </div>

        {/* COLUNA DIREITA: Neurológico ocupa a altura inteira livremente */}
        <div className="p-4 border rounded-xl bg-indigo-50/20">
          <h4 className="font-bold text-indigo-800 mb-4 flex items-center gap-2"><Brain size={16} /> Neurológico</h4>
          
          {/* NOVO CAMPO: Nível de Consciência */}
          <div className="mb-4">
            <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Nível de Consciência</label>
            <input 
              type="text"
              className="w-full p-2 border rounded text-xs bg-white outline-none focus:ring-2 focus:ring-indigo-200" 
              placeholder="LOTE, TORPOROSO, SONOLENTO, SEDADO..." 
              value={currentPatient.neuro?.nivelConsciencia ?? ""} 
              onChange={(e) => updateNested("neuro", "nivelConsciencia", e.target.value)} 
              onBlur={() => handleBlurSave("Médico: Editou Nível de Consciência")}
            />
          </div>
          
          <div className="grid md:grid-cols-3 gap-2 mb-2">
            <select 
              className="p-2 border rounded text-xs" 
              value={currentPatient.neuro?.glasgowAO || ""} 
              onChange={(e) => handleNeuroSwitch("GLASGOW", "glasgowAO", e.target.value)} 
            >
              <option value="">AO</option>
              {GLASGOW_AO.map((o) => <option key={o}>{o}</option>)}
            </select>
            
            <select 
              className="p-2 border rounded text-xs" 
              value={currentPatient.neuro?.glasgowRV || ""} 
              onChange={(e) => handleNeuroSwitch("GLASGOW", "glasgowRV", e.target.value)} 
            >
              <option value="">RV</option>
              {GLASGOW_RV.map((o) => <option key={o}>{o}</option>)}
            </select>
            
            <select 
              className="p-2 border rounded text-xs" 
              value={currentPatient.neuro?.glasgowRM || ""} 
              onChange={(e) => handleNeuroSwitch("GLASGOW", "glasgowRM", e.target.value)} 
            >
              <option value="">RM</option>
              {GLASGOW_RM.map((o) => <option key={o}>{o}</option>)}
            </select>
          </div>
          
          <p className="text-sm font-bold text-blue-600 mb-3 text-right">
            Total Glasgow: {(() => {
              const ao = parseInt(currentPatient.neuro?.glasgowAO) || 0;
              const rm = parseInt(currentPatient.neuro?.glasgowRM) || 0;
              const rvStr = currentPatient.neuro?.glasgowRV || "";
              
              if (!currentPatient.neuro?.glasgowAO && !rvStr && !currentPatient.neuro?.glasgowRM) return "-";
              
              if (rvStr.startsWith("T") || rvStr.startsWith("1 - T")) return `${ao + rm}T`;
              
              const rv = parseInt(rvStr) || 0;
              return ao + rm + rv;
            })()}
          </p>

          <label className="block text-xs font-bold text-gray-500 mb-1">RASS</label>
          <select 
            className="w-full p-2 border rounded mb-3" 
            value={currentPatient.neuro?.rass || ""} 
            onChange={(e) => handleNeuroSwitch("RASS", null, e.target.value)} 
          >
            <option value="">Se Sedado...</option>
            {RASS_OPTS.map((r) => <option key={r}>{r}</option>)}
          </select>

          <label className="flex items-center gap-2 mb-2 font-bold">
            <input 
              type="checkbox" 
              checked={currentPatient.neuro?.sedacao || false} 
              onChange={(e) => updateNested("neuro", "sedacao", e.target.checked)} 
            /> 
            Sedação Contínua
          </label>
          
          {currentPatient.neuro?.sedacao && (
            <div className="pl-6 space-y-3 border-l-2 border-slate-100 animate-fadeIn">
              <div>
                <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Sedativos em uso</label>
                <div className="grid grid-cols-2 gap-1">
                  {OPCOES_SEDATIVOS.map((d) => (
                    <label key={d} className="flex items-center gap-1 text-xs text-slate-700 cursor-pointer hover:bg-slate-50 p-1 rounded">
                      <input 
                        type="checkbox" 
                        className="w-4 h-4 text-slate-800 rounded focus:ring-slate-800"
                        checked={currentPatient.neuro?.drogasSedacao?.includes(d) || false} 
                        onChange={(e) => {
                          // Lê do estado mais atual (patients[activeTab]) — currentPatient
                          // é prop e fica defasado em cliques rápidos em sequência.
                          const arrAtual = patients?.[activeTab]?.neuro?.drogasSedacao
                            || currentPatient.neuro?.drogasSedacao
                            || [];
                          const arr = e.target.checked
                            ? (arrAtual.includes(d) ? arrAtual : [...arrAtual, d])
                            : arrAtual.filter(i => i !== d);
                          updateNested("neuro", "drogasSedacao", arr);
                        }}
                      /> {d}
                    </label>
                  ))}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>

      {/* ATB */}
      <div className="p-4 border border-orange-200 bg-orange-50 rounded-xl">
        <div className="flex justify-between items-center mb-3">
          <h4 className="text-sm font-bold text-orange-700">Prescrição de Antimicrobianos</h4>
          
          <div className="flex gap-2">
            {/* AJUSTE RENAL DE ATB */}
            <button
              onClick={(e) => { e.preventDefault(); setShowAjusteRenalModal(true); }}
              className="text-xs bg-cyan-100 text-cyan-800 px-3 py-1 rounded-lg hover:bg-cyan-200 font-bold flex items-center gap-1 transition-colors shadow-sm border border-cyan-200"
            >
              <FlaskConical size={14} /> Ajuste Renal
            </button>
            {/* NOVO BOTÃO DE SUGESTÃO */}
            <button 
              onClick={(e) => { e.preventDefault(); setShowSugestaoModal(true); }} 
              className="text-xs bg-teal-100 text-teal-800 px-3 py-1 rounded-lg hover:bg-teal-200 font-bold flex items-center gap-1 transition-colors shadow-sm border border-teal-200"
            >
              <Brain size={14} /> Sugestão de ATB
            </button>

            {/* SEU BOTÃO DE HISTÓRICO ORIGINAL */}
            <button 
              onClick={(e) => { 
                e.preventDefault(); 
                if(setShowATBHistoryModal) setShowATBHistoryModal(true);
                else alert("Ferramenta de Histórico não conectada!");
              }} 
              className="text-xs bg-orange-200 text-orange-800 px-2 py-1 rounded hover:bg-orange-300 font-bold flex items-center gap-1 transition-colors"
            >
              <Clock size={14} /> Histórico
            </button>
          </div>
        </div>
        
        {currentPatient.antibiotics?.map((atb, idx) => {
          
          // 👇 CIRURGIA 1: Agora só bloqueia se o botão verde for clicado!
          const isFixed = atb.locked === true;
          const isLastItem = idx === currentPatient.antibiotics.length - 1;

          return (
            <div key={idx} className="w-full">
              <div className="flex flex-wrap md:flex-nowrap gap-2 mb-3 items-stretch">
                {isFixed ? (
                  <>
                    <div className="flex-1 flex items-center px-3 py-2 bg-orange-100/50 border border-orange-200 rounded-lg text-orange-900 font-bold uppercase overflow-hidden shadow-sm">
                      <Pill size={16} className="mr-2 text-orange-500 flex-shrink-0" />
                      <span className="truncate text-xs md:text-sm">{atb.name}</span>
                    </div>
                    <div className="w-[85px] md:w-32 flex items-center justify-center px-1 py-2 bg-orange-50 border border-orange-200 rounded-lg text-xs md:text-sm font-bold text-orange-800 shadow-sm">{atb.date ? formatDateDDMM(atb.date) : "-"}</div>
                    <div className="w-10 md:w-12 flex items-center justify-center text-sm md:text-base font-bold text-orange-600 bg-white rounded-lg border border-orange-200 shadow-sm">{atb.date ? getDaysD0(atb.date) : "-"}</div>
                    
                    {/* 👇 CIRURGIA CORRETIVA: Botão X estrito. Ele SÓ apaga se arquivar no histórico! */}
                    <button 
                      onClick={(e) => { 
                        e.preventDefault(); 
                        if (clearAntibiotic) {
                           // Chama a função principal que arquiva no histórico e depois limpa o campo
                           clearAntibiotic(idx);
                        } else {
                           alert("Aviso: O cabo do Histórico está desconectado. O ATB não foi apagado para não perder o dado!");
                        }
                      }} 
                      className={`flex items-center justify-center text-orange-400 hover:text-white hover:bg-red-500 transition-colors bg-white border border-orange-200 rounded-lg w-10 md:w-10 shadow-sm ${!isEditable ? "hidden" : ""}`} 
                      title="Arquivar no Histórico e Limpar"
                    >
                      <X size={18} strokeWidth={3} />
                    </button>
                  </>
                ) : (
                  <>
                    <div className="flex flex-wrap md:flex-nowrap w-full gap-2">
                      <input 
                        id={`atb-name-${idx}`}
                        type="text" 
                        value={atb.name || ""} 
                        onChange={(e) => updateAntibiotic(idx, "name", e.target.value.toUpperCase())}
                        placeholder={`Novo ATB ${idx + 1}`} 
                        className="w-full md:flex-1 min-w-[100px] p-2 rounded-lg border border-orange-300 focus:border-orange-500 outline-none font-bold text-slate-700 uppercase text-sm" 
                      />

                      <div className="flex w-full md:w-auto gap-2 mt-1 md:mt-0">
                        <input 
                          id={`atb-date-${idx}`}
                          type="date" 
                          value={atb.date || ""} 
                          onChange={(e) => updateAntibiotic(idx, "date", e.target.value)}
                          className="flex-1 md:w-32 p-2 rounded-lg border border-orange-300 focus:border-orange-500 outline-none font-bold text-slate-700 text-sm" 
                        />
                        <div className="hidden md:flex w-12 items-center justify-center font-bold text-orange-300 bg-slate-50 rounded-lg border border-orange-100">-</div>
                        
                        <button 
                          onClick={(e) => { 
                            e.preventDefault(); 
                            if (atb.name && atb.date) { 
                              updateAntibiotic(idx, "locked", true); // já salva a versão exata
                            } else { 
                              alert("Preencha o Nome e a Data do antibiótico para fixá-lo!"); 
                            }
                          }} 
                          className={`flex flex-shrink-0 items-center justify-center w-[42px] md:w-10 h-[42px] md:h-auto text-green-600 hover:text-white hover:bg-green-500 transition-colors bg-green-50 border border-green-200 rounded-lg shadow-sm ${!isEditable ? "hidden" : ""}`} 
                          title="Confirmar e Fixar Antibiótico"
                        >
                          <CheckCircle size={18} strokeWidth={2.5} />
                        </button>

                        {/* 👇 NOVO: BOTÃO DE EXCLUIR A LINHA (Só aparece a partir do 4º item, idx >= 3) */}
                        {idx >= 3 && isEditable && (
                          <button
                            onClick={(e) => {
                              e.preventDefault();
                              if (typeof removeAntibiotic === 'function') {
                                removeAntibiotic(idx);
                              } else {
                                alert("Função de remover não conectada!");
                              }
                            }}
                            className="flex flex-shrink-0 items-center justify-center w-[42px] md:w-10 h-[42px] md:h-auto text-red-400 hover:text-white hover:bg-red-500 transition-colors bg-white border border-red-200 rounded-lg shadow-sm"
                            title="Excluir esta linha extra"
                          >
                            <X size={18} strokeWidth={3} />
                          </button>
                        )}
                      </div>
                    </div>
                  </>
                )}
              </div>

              {!isLastItem && (
                <div className="w-[70%] mx-auto mb-3 border-b border-orange-200/80"></div>
              )}
            </div>
          );
        })}

        {/* 👇 NOVO BOTÃO: Adicionar ATB Extra */}
        {isEditable && (
          <button
            onClick={(e) => {
              e.preventDefault();
              
              if (typeof addAntibiotic === 'function') {
                addAntibiotic(); // Agora a função já salva sozinha!
              } else {
                alert("O botão foi clicado, mas a função 'addAntibiotic' não chegou até aqui.");
              }
            }}
            className="w-full mt-1 py-2 border-2 border-dashed border-orange-300 text-orange-600 rounded-lg text-sm font-bold hover:bg-orange-100 hover:border-orange-500 hover:text-orange-700 transition-colors flex items-center justify-center gap-2"
          >
            <PlusCircle size={16} /> Adicionar ATB Extra
          </button>
        )}

      </div>

      {/* EVOLUÇÃO IA */}
      <div className="bg-white border border-indigo-100 rounded-xl p-4 shadow-sm">
        <div className="flex justify-between items-center mb-3">
          <h3 className="text-sm font-bold text-indigo-800 flex items-center gap-2">
            <Sparkles size={16} /> Evolução Diária (IA)
          </h3>
          <div className="flex gap-2">
            {aiEvolution && (
              <button
                onClick={(e) => {
                  e.preventDefault();
                  copyToClipboardFallback(aiEvolution);
                  handleBlurSave("Médico: Copiou Evolução da IA");
                }}
                className="flex items-center gap-1 bg-white border border-indigo-200 text-indigo-700 px-3 py-1.5 rounded-lg text-xs font-bold shadow-sm hover:bg-indigo-50 transition"
                title="Copiar texto gerado"
              >
                <ClipboardCheck size={14} /> Copiar
              </button>
            )}
            <button
              onClick={(e) => {
                e.preventDefault();
                abrirChecklistEvolucao();
              }}
              className="flex items-center gap-2 bg-indigo-600 text-white px-3 py-1.5 rounded-lg text-xs font-bold shadow hover:bg-indigo-700 transition"
            >
              {isGeneratingAI ? <Loader2 className="animate-spin" size={14} /> : <Sparkles size={14} />} Gerar Evolução
            </button>
          </div>
        </div>

        {erroEvolucaoIA && (
          <p className="text-xs text-red-600 font-bold mb-2">{erroEvolucaoIA}</p>
        )}

        {aiEvolution && (
          <textarea
            className="w-full bg-indigo-50/50 p-3 rounded-lg border border-indigo-100 text-sm text-slate-700 min-h-[150px] outline-none focus:ring-2 focus:ring-indigo-400 resize-y"
            value={aiEvolution}
            onChange={(e) => updateNested("medical", "evolucaoIA", e.target.value)}
            onBlur={() => handleBlurSave("Médico: Editou o campo de Evolução da IA")}
          />
        )}
      </div>

      {/* ======================================================== */}
      {/* MODAL: IMAGEM TÓRAX / NOVO INFILTRADO (PAV)              */}
      {/* ======================================================== */}
      {modalImagemTorax.isOpen && (
        <ModalPortal>
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/70 backdrop-blur-sm p-4 overflow-y-auto">
          <div className="bg-white w-full max-w-md rounded-3xl shadow-2xl overflow-hidden flex flex-col animate-fade-in border-4 border-blue-500/20 my-auto">
            <div className="bg-blue-600 p-5 text-white flex justify-between items-center shrink-0">
              <div className="flex items-center gap-3">
                <div className="bg-white/20 p-2 rounded-full"><Activity size={20} /></div>
                <h2 className="text-lg font-black tracking-wide leading-tight">Imagem de Tórax</h2>
              </div>
              <button onClick={() => setModalImagemTorax({ isOpen: false, data: '', novoInfiltrado: null })} className="p-1.5 hover:bg-white/20 rounded-xl transition-colors"><X size={24} /></button>
            </div>

            <div className="p-6 bg-slate-50 space-y-6 overflow-y-auto max-h-[70vh]">

              {/* DATA DA IMAGEM */}
              <div>
                <label className="text-xs font-bold text-slate-600 mb-2 block text-center">Data do Exame de Imagem</label>
                <input
                  type="date"
                  value={modalImagemTorax.data}
                  onChange={(e) => setModalImagemTorax({ ...modalImagemTorax, data: e.target.value })}
                  className="w-full p-3 bg-white border border-slate-200 rounded-xl text-slate-700 outline-none focus:ring-2 focus:ring-blue-300 font-bold text-center"
                />
              </div>

              {/* PERGUNTA: NOVO INFILTRADO (mesma da evolução médica) */}
              <div className="bg-white p-5 rounded-xl border border-slate-200 shadow-sm border-l-4 border-l-blue-500">
                <h4 className="font-bold text-slate-800 mb-4">
                  Existe um novo infiltrado ou progressão de infiltrado existente?
                </h4>
                <div className="flex gap-4">
                  <button onClick={() => setModalImagemTorax({ ...modalImagemTorax, novoInfiltrado: 'sim' })} className={`flex-1 py-3 rounded-lg border-2 font-bold text-sm transition-all ${modalImagemTorax.novoInfiltrado === 'sim' ? 'bg-red-50 border-red-500 text-red-700' : 'bg-white border-slate-200 text-slate-500 hover:border-red-300'}`}>Sim, novo/progressivo</button>
                  <button onClick={() => setModalImagemTorax({ ...modalImagemTorax, novoInfiltrado: 'nao' })} className={`flex-1 py-3 rounded-lg border-2 font-bold text-sm transition-all ${modalImagemTorax.novoInfiltrado === 'nao' ? 'bg-emerald-50 border-emerald-500 text-emerald-700' : 'bg-white border-slate-200 text-slate-500 hover:border-emerald-300'}`}>Não</button>
                </div>
              </div>

              <div className="flex gap-3 pt-4 border-t border-slate-200 shrink-0">
                <button onClick={() => setModalImagemTorax({ isOpen: false, data: '', novoInfiltrado: null })} className="px-4 py-4 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl transition-colors">Cancelar</button>
                <button disabled={!modalImagemTorax.data || !modalImagemTorax.novoInfiltrado} onClick={salvarImagemTorax} className="flex-1 py-4 bg-blue-600 hover:bg-blue-700 disabled:bg-slate-300 text-white font-black rounded-xl shadow-lg transition-all flex justify-center items-center gap-2 uppercase tracking-wider"><CheckCircle2 size={18} /> Salvar</button>
              </div>
            </div>
          </div>
        </div>
        </ModalPortal>
      )}

      {/* ======================== */}
      {/* MODAL DE SUGESTÃO DE ATB */}
      {/* ======================== */}
      <ModalSugestaoATB 
        isOpen={showSugestaoModal}
        onClose={() => setShowSugestaoModal(false)}
        currentPatient={currentPatient}
        onApply={handleApplySugestaoATB}
      />

      <ModalCulturaRapida
        isOpen={modalCulturaRapida}
        onClose={() => setModalCulturaRapida(false)}
        currentPatient={currentPatient}
        updateNested={updateNested}
      />

      {showAjusteRenalModal && (
        <ModalPortal>
          <ModalAjusteRenalATB
            isOpen={showAjusteRenalModal}
            onClose={() => setShowAjusteRenalModal(false)}
            currentPatient={currentPatient}
          />
        </ModalPortal>
      )}

    </fieldset>
  );
};

export default MedicalDashboard;