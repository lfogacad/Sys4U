import React, { useEffect } from 'react';
import { Wind, X, Shield, Activity, ClipboardCheck, FileText, Lock } from 'lucide-react';
import { ICU_MOBILITY_SCALE, SUPORTE_RESP_OPTS, MODOS_VM, ASPECTO_SECRECAO, COLORACAO_SECRECAO, QTD_SECRECAO } from '../../constants/clinicalLists';

const PhysioAdmissionModal = ({
  showPhysioModal,
  setShowPhysioModal,
  activeTab,
  physioData,
  setPhysioData,
  handleFinalizePhysioAdmission,
  handleSyncGasometriaAdmissao,
  isReadOnly
}) => {

  // Log de diagnóstico: uma vez por abertura do modal, só em desenvolvimento.
  // No corpo do componente ele rodava a cada re-render (o modal re-renderiza
  // muitas vezes ao abrir, e o setPhysioData da P/F adiciona mais renders),
  // segurando o objeto inteiro no console. A dependência é a ABERTURA + leito,
  // não o `physioData` — que muda a cada tecla e voltaria a poluir.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    if (!showPhysioModal) return;
    console.log("[PhysioAdmissionModal] aberto", {
      leito: activeTab,
      expansibilidadeTipo: physioData?.expansibilidadeTipo,
      auscultaPulmonar: physioData?.auscultaPulmonar,
      tosse: physioData?.tosse,
      secrecao: physioData?.secrecao,
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [showPhysioModal, activeTab]);

  // Cálculo automático da P/F sempre que PaO2 ou FiO2 mudam
  useEffect(() => {
    const pao2 = parseFloat(physioData.gaso_PaO2?.replace(',', '.'));
    const fio2 = parseFloat(physioData.gaso_FiO2?.replace(',', '.'));
    
    if (!isNaN(pao2) && !isNaN(fio2) && fio2 > 0) {
      const pf = pao2 / (fio2 / 100);
      const pfArredondado = Math.round(pf);
      
      // Só atualiza se o valor calculado for diferente do atual
      if (physioData.gaso_PF !== String(pfArredondado)) {
        setPhysioData(prev => ({ ...prev, gaso_PF: String(pfArredondado) }));
      }
    }
  }, [physioData.gaso_PaO2, physioData.gaso_FiO2, setPhysioData]);
  
  return (
    <div className="fixed inset-0 bg-slate-900/80 z-[80] flex items-center justify-center p-2 md:p-4 animate-fadeIn overflow-y-auto">
      <div className="bg-white rounded-2xl w-full max-w-4xl max-h-[95vh] overflow-y-auto flex flex-col shadow-2xl">
        <div className={`p-4 text-white flex justify-between items-center sticky top-0 z-10 shadow ${isReadOnly ? 'bg-slate-700' : 'bg-cyan-600'}`}>
          <h3 className="font-bold flex items-center gap-2 text-lg">
            {isReadOnly ? <Lock size={20} /> : <Wind size={20} />} 
            Admissão Fisioterapêutica (Leito {activeTab + 1})
            {isReadOnly && <span className="ml-2 text-xs bg-slate-800 px-2 py-1 rounded-full uppercase tracking-wider">Imutável (Apenas Leitura)</span>}
          </h3>
          <button onClick={() => setShowPhysioModal(false)} className="hover:bg-black/20 p-1 rounded transition-colors">
            <X size={20} />
          </button>
        </div>

        <div className={`p-6 space-y-5 text-sm bg-slate-50 ${isReadOnly ? 'opacity-90 pointer-events-none' : ''}`}>
          
          {/* ============================================================ */}
          {/* BLOCO 1: AVALIAÇÃO RESPIRATÓRIA */}
          {/* ============================================================ */}
          <div className="bg-white p-5 border border-sky-100 rounded-xl shadow-sm">
            <h4 className="font-bold text-sky-800 text-xs uppercase mb-4 flex items-center gap-2 border-b border-sky-100 pb-3">
              <Activity size={15} className="text-sky-600" /> Avaliação Respiratória
            </h4>
            
            {/* Expansibilidade Torácica */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Expansibilidade Torácica</label>
                <select
                  className="w-full p-2 border border-slate-200 rounded-lg bg-white text-xs text-slate-700 outline-none focus:ring-2 focus:ring-sky-200"
                  value={physioData.expansibilidadeTipo || ""}
                  onChange={(e) => setPhysioData({ ...physioData, expansibilidadeTipo: e.target.value })}
                  disabled={isReadOnly}
                >
                  <option value="">Simetria...</option>
                  <option value="Simétrica">Simétrica</option>
                  <option value="Assimétrica">Assimétrica</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">&nbsp;</label>
                <select
                  className="w-full p-2 border border-slate-200 rounded-lg bg-white text-xs text-slate-700 outline-none focus:ring-2 focus:ring-sky-200"
                  value={physioData.expansibilidadePredominio || ""}
                  onChange={(e) => setPhysioData({ ...physioData, expansibilidadePredominio: e.target.value })}
                  disabled={isReadOnly}
                >
                  <option value="">Predomínio...</option>
                  <option value="Costal">Costal</option>
                  <option value="Abdominal">Abdominal</option>
                  <option value="Misto">Misto</option>
                </select>
              </div>
            </div>

            {/* Ausculta Pulmonar */}
            <div className="mb-4">
              <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Ausculta Pulmonar</label>
              <textarea
                className="w-full p-3 border border-slate-200 rounded-lg bg-white text-xs text-slate-700 outline-none focus:ring-2 focus:ring-sky-200 resize-y h-16 leading-relaxed"
                value={physioData.auscultaPulmonar || ""}
                onChange={(e) => setPhysioData({ ...physioData, auscultaPulmonar: e.target.value })}
                disabled={isReadOnly}
              />
            </div>

            {/* Tosse e Secreção */}
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mb-4">
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Tosse</label>
                <select
                  className="w-full p-2 border border-slate-200 rounded-lg bg-white text-xs text-slate-700 outline-none focus:ring-2 focus:ring-sky-200"
                  value={physioData.tosse || ""}
                  onChange={(e) => setPhysioData({ ...physioData, tosse: e.target.value })}
                  disabled={isReadOnly}
                >
                  <option value="">Selecione...</option>
                  <option value="Eficaz">Eficaz</option>
                  <option value="Ineficaz">Ineficaz</option>
                  <option value="Ausente">Ausente</option>
                </select>
              </div>
            </div>

            {/* Secreção */}
            <div className="mb-4 p-3 bg-slate-50 border border-slate-200 rounded-lg">
              <label className="flex items-center gap-2 mb-2 text-xs text-slate-700 font-bold cursor-pointer">
                <input type="checkbox" checked={physioData.secrecao || false} onChange={(e) => setPhysioData({ ...physioData, secrecao: e.target.checked })} disabled={isReadOnly} />
                Secreção Presente?
              </label>
              {physioData.secrecao && (
                <div className="grid grid-cols-3 gap-2 mt-3 animate-fadeIn">
                  <select className="p-2 border rounded bg-white text-xs" value={physioData.secrecaoAspecto || ""} onChange={(e) => setPhysioData({ ...physioData, secrecaoAspecto: e.target.value })} disabled={isReadOnly}>
                    <option value="">Aspecto...</option>
                    {ASPECTO_SECRECAO.map((a) => (<option key={a}>{a}</option>))}
                  </select>
                  <select className="p-2 border rounded bg-white text-xs" value={physioData.secrecaoColoracao || ""} onChange={(e) => setPhysioData({ ...physioData, secrecaoColoracao: e.target.value })} disabled={isReadOnly}>
                    <option value="">Coloração...</option>
                    {COLORACAO_SECRECAO.map((c) => (<option key={c}>{c}</option>))}
                  </select>
                  <select className="p-2 border rounded bg-white text-xs" value={physioData.secrecaoQtd || ""} onChange={(e) => setPhysioData({ ...physioData, secrecaoQtd: e.target.value })} disabled={isReadOnly}>
                    <option value="">Qtd...</option>
                    {QTD_SECRECAO.map((q) => (<option key={q}>{q}</option>))}
                  </select>
                </div>
              )}
            </div>

            {/* Sinais de Desconforto Respiratório */}
            <div className="p-3 bg-amber-50/50 border border-amber-100 rounded-lg">
              <label className="flex items-center gap-2 mb-2 text-xs font-bold text-amber-800 cursor-pointer">
                <input type="checkbox" checked={physioData.desconfortoRespiratorio || false} onChange={(e) => setPhysioData({ ...physioData, desconfortoRespiratorio: e.target.checked })} disabled={isReadOnly} />
                Sinais de Desconforto Respiratório
              </label>
              {physioData.desconfortoRespiratorio && (
                <div className="grid grid-cols-2 gap-2 mt-3 animate-fadeIn">
                  {[
                    "Retração supraclavicular",
                    "Batimento de asa de nariz",
                    "Tiragem intercostal",
                    "Tiragem subcostal",
                    "Respiração paradoxal",
                    "Uso da musculatura abdominal na expiração"
                  ].map((sinal) => (
                    <label key={sinal} className="flex items-center gap-2 text-[11px] font-semibold text-amber-900 cursor-pointer hover:bg-amber-100/50 p-1 rounded transition-colors">
                      <input type="checkbox" className="w-3.5 h-3.5 text-amber-600 rounded focus:ring-amber-500" checked={Array.isArray(physioData.sinaisDesconforto) && physioData.sinaisDesconforto.includes(sinal)} onChange={() => {
                        const current = Array.isArray(physioData.sinaisDesconforto) ? physioData.sinaisDesconforto : [];
                        const updated = current.includes(sinal) ? current.filter(s => s !== sinal) : [...current, sinal];
                        setPhysioData({ ...physioData, sinaisDesconforto: updated });
                      }} disabled={isReadOnly} />
                      {sinal}
                    </label>
                  ))}
                </div>
              )}
            </div>
          </div>

          {/* ============================================================ */}
          {/* BLOCO 2: AVALIAÇÃO MUSCULOESQUELÉTICA */}
          {/* ============================================================ */}
          <div className="bg-white p-5 border border-emerald-100 rounded-xl shadow-sm">
            <h4 className="font-bold text-emerald-800 text-xs uppercase mb-4 flex items-center gap-2 border-b border-emerald-100 pb-3">
              <Activity size={15} className="text-emerald-600" /> Avaliação Musculoesquelética
            </h4>
            
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Tônus Muscular</label>
                <select
                  className="w-full p-2 border border-slate-200 rounded-lg bg-white text-xs text-slate-700 outline-none focus:ring-2 focus:ring-emerald-200"
                  value={physioData.tonusMuscular || ""}
                  onChange={(e) => setPhysioData({ ...physioData, tonusMuscular: e.target.value })}
                  disabled={isReadOnly}
                >
                  <option value="">Selecione...</option>
                  <option value="Normotônico">Normotônico</option>
                  <option value="Hipotônico">Hipotônico</option>
                  <option value="Hipertônico">Hipertônico</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Amplitude de Movimento</label>
                <select
                  className="w-full p-2 border border-slate-200 rounded-lg bg-white text-xs text-slate-700 outline-none focus:ring-2 focus:ring-emerald-200"
                  value={physioData.amplitudeMovimento || ""}
                  onChange={(e) => {
                    setPhysioData({ ...physioData, amplitudeMovimento: e.target.value });
                    if (e.target.value !== "Reduzida") {
                      setPhysioData(prev => ({ ...prev, amplitudeDescricao: "" }));
                    }
                  }}
                  disabled={isReadOnly}
                >
                  <option value="">Selecione...</option>
                  <option value="Preservada">Preservada</option>
                  <option value="Reduzida">Reduzida</option>
                </select>
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Retrações Musculares</label>
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer mt-4">
                  <input type="checkbox" checked={physioData.retracoesMusculares || false} onChange={(e) => setPhysioData({ ...physioData, retracoesMusculares: e.target.checked })} disabled={isReadOnly} />
                  Presentes
                </label>
              </div>
            </div>

            {physioData.amplitudeMovimento === "Reduzida" && (
              <div className="mt-4 animate-fadeIn">
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Articulações comprometidas</label>
                <textarea
                  className="w-full p-3 border border-slate-200 rounded-lg bg-white text-xs text-slate-700 outline-none focus:ring-2 focus:ring-emerald-200 resize-y h-16"
                  value={physioData.amplitudeDescricao || ""}
                  onChange={(e) => setPhysioData({ ...physioData, amplitudeDescricao: e.target.value })}
                  disabled={isReadOnly}
                  placeholder="Relacione as articulações com ADM reduzida..."
                />
              </div>
            )}
          </div>

          {/* ============================================================ */}
          {/* BLOCO 3: ESCALAS FUNCIONAIS */}
          {/* ============================================================ */}
          <div className="bg-white p-5 border border-purple-100 rounded-xl shadow-sm">
            <h4 className="font-bold text-purple-800 text-xs uppercase mb-4 flex items-center gap-2 border-b border-purple-100 pb-3">
              <Activity size={15} className="text-purple-600" /> Escalas Funcionais
            </h4>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-bold text-purple-700 mb-1">
                  Escore MRC (0-60) <span className="text-red-500 ml-0.5">*</span>
                </label>
                <input
                  type="number" min="0" max="60"
                  className="w-full p-2 border border-purple-200 rounded-lg bg-white text-xs text-center font-bold text-purple-900 outline-none focus:ring-2 focus:ring-purple-200 disabled:bg-slate-100 disabled:text-slate-400 disabled:cursor-not-allowed"
                  placeholder="Soma MRC..."
                  value={physioData.mrcScore || ""}
                  onChange={(e) => setPhysioData({ ...physioData, mrcScore: e.target.value })}
                  disabled={isReadOnly || !!physioData.mrcNaoAvaliavel}
                />
                <label className="mt-2 flex items-center gap-2 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={!!physioData.mrcNaoAvaliavel}
                    disabled={isReadOnly}
                    onChange={(e) => {
                      const marcado = e.target.checked;
                      setPhysioData({ ...physioData, mrcNaoAvaliavel: marcado, mrcScore: marcado ? "" : physioData.mrcScore });
                    }}
                    className="w-4 h-4 accent-purple-600"
                  />
                  <span className="text-xs font-semibold text-purple-700">Não avaliável (sedação, não colaboração etc.)</span>
                </label>
              </div>
              <div>
                <label className="block text-xs font-bold text-purple-700 mb-1">
                  ICU Mobility Scale (IMS) <span className="text-red-500 ml-0.5">*</span>
                </label>
                <select
                  className="w-full p-2 border border-purple-200 rounded-lg bg-white text-xs font-bold text-purple-900 outline-none focus:ring-2 focus:ring-purple-200"
                  value={physioData.ims || ""}
                  onChange={(e) => setPhysioData({ ...physioData, ims: e.target.value })}
                  disabled={isReadOnly}
                >
                  <option value="">Selecione...</option>
                  {ICU_MOBILITY_SCALE.map((scale) => (
                    <option key={scale} value={scale}>{scale}</option>
                  ))}
                </select>
              </div>
            </div>
          </div>

          {/* ============================================================ */}
          {/* BLOCO 4: SUPORTE VENTILATÓRIO (mantido igual) */}
          {/* ============================================================ */}
          <div className="bg-white p-5 border border-cyan-100 rounded-xl shadow-sm">
            <h4 className="font-bold text-cyan-800 text-xs uppercase mb-4 flex items-center gap-2 border-b border-cyan-100 pb-3">
              <Wind size={15} className="text-cyan-600" /> Suporte Ventilatório <span className="text-red-500 text-lg leading-none">*</span>
            </h4>
            <select
              className="w-full p-2 border rounded mb-3 bg-white outline-none focus:ring-2 focus:ring-cyan-200 text-xs font-bold text-slate-700"
              value={physioData.suporte || ""}
              onChange={(e) => setPhysioData({ ...physioData, suporte: e.target.value, parametro: "" })}
              disabled={isReadOnly}
            >
              <option value="">Selecione o suporte...</option>
              {SUPORTE_RESP_OPTS.map((o) => (
                <option key={o}>{o}</option>
              ))}
            </select>
            {(physioData.suporte === "Cateter Nasal" || physioData.suporte === "Máscara não reinalante" || physioData.suporte === "Macronebulização por TQT") && (
              <div className="mb-3 animate-fadeIn">
                <label className="text-[10px] font-bold text-slate-500 uppercase">Fluxo de O2 (L/min)</label>
                <input type="text" className="w-full p-2 border rounded bg-slate-50 text-xs" value={physioData.fluxo || ""} onChange={(e) => setPhysioData({ ...physioData, fluxo: e.target.value })} disabled={isReadOnly}/>
              </div>
            )}
            {physioData.suporte === "Venturi" && (
              <div className="mb-3 animate-fadeIn">
                <label className="text-[10px] font-bold text-slate-500 uppercase">FiO2 (%)</label>
                <input type="number" className="w-full p-2 border rounded bg-slate-50 text-xs" value={physioData.fiO2 || ""} onChange={(e) => setPhysioData({ ...physioData, fiO2: e.target.value })} disabled={isReadOnly}/>
              </div>
            )}
            {physioData.suporte === "VNI" && (
              <div className="grid grid-cols-2 gap-2 mb-3 animate-fadeIn">
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase">Modo (CPAP/BIPAP)</label>
                  <select className="w-full p-2 border rounded bg-slate-50 text-xs" value={physioData.parametro || ""} onChange={(e) => setPhysioData({ ...physioData, parametro: e.target.value })} disabled={isReadOnly}>
                    <option value="">...</option>
                    <option value="CPAP">CPAP</option>
                    <option value="BIPAP">BIPAP</option>
                  </select>
                </div>
                <div>
                  <label className="text-[10px] font-bold text-slate-500 uppercase">FiO2 (%)</label>
                  <input type="number" className="w-full p-2 border rounded bg-slate-50 text-xs" value={physioData.fiO2 || ""} onChange={(e) => setPhysioData({ ...physioData, fiO2: e.target.value })} disabled={isReadOnly}/>
                </div>
              </div>
            )}
            {physioData.suporte === "VM" && (
              <div className="mb-3 animate-fadeIn">
                <div className="grid grid-cols-3 gap-2 mb-3 p-3 bg-slate-100 rounded-xl border border-slate-200 shadow-inner">
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Data Intubação</label>
                    <input type="date" className="w-full p-2 border rounded bg-white text-xs" value={physioData.dataIntubacao || ""} onChange={(e) => setPhysioData({ ...physioData, dataIntubacao: e.target.value })} disabled={isReadOnly}/>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Nº TOT</label>
                    <input type="number" step="0.5" className="w-full p-2 border rounded bg-white text-xs text-center" placeholder="Ex: 8.0" value={physioData.totNumero || ""} onChange={(e) => setPhysioData({ ...physioData, totNumero: e.target.value })} disabled={isReadOnly}/>
                  </div>
                  <div>
                    <label className="text-[10px] font-bold text-slate-500 uppercase">Rima (cm)</label>
                    <input type="number" className="w-full p-2 border rounded bg-white text-xs text-center" placeholder="Ex: 22" value={physioData.totRima || ""} onChange={(e) => setPhysioData({ ...physioData, totRima: e.target.value })} disabled={isReadOnly}/>
                  </div>
                </div>
                <div className="grid grid-cols-4 md:grid-cols-8 gap-2">
                  <div className="col-span-2">
                    <label className="text-[9px] font-bold text-slate-500 uppercase">Modo</label>
                    <select className="w-full p-1.5 border rounded bg-slate-50 text-xs" value={physioData.parametro || ""} onChange={(e) => setPhysioData({ ...physioData, parametro: e.target.value })} disabled={isReadOnly}>
                      <option value="">...</option>
                      {MODOS_VM && MODOS_VM.map((m) => (
                        <option key={m} value={m}>{m}</option>
                      ))}
                    </select>
                  </div>
                  <div className="col-span-2">
                    {physioData.parametro === "VCV" ? (
                      <div className="animate-fadeIn">
                        <label className="text-[9px] font-bold uppercase text-blue-600">Vt (ml)</label>
                        <input type="number" className="w-full p-1.5 border rounded bg-blue-50 text-xs text-center font-bold text-blue-700" value={physioData.volCorrente || ""} onChange={(e) => setPhysioData({ ...physioData, volCorrente: e.target.value })} disabled={isReadOnly}/>
                      </div>
                    ) : physioData.parametro === "PCV" ? (
                      <div className="animate-fadeIn">
                        <label className="text-[9px] font-bold uppercase text-orange-600">PC (cmH2O)</label>
                        <input type="number" className="w-full p-1.5 border rounded bg-orange-50 text-xs text-center font-bold text-orange-700" value={physioData.pressaoControlada || ""} onChange={(e) => setPhysioData({ ...physioData, pressaoControlada: e.target.value })} disabled={isReadOnly}/>
                      </div>
                    ) : physioData.parametro === "PSV" ? (
                      <div className="animate-fadeIn">
                        <label className="text-[9px] font-bold uppercase text-green-600">PS (cmH2O)</label>
                        <input type="number" className="w-full p-1.5 border rounded bg-green-50 text-xs text-center font-bold text-green-700" value={physioData.pressaoSuporte || ""} onChange={(e) => setPhysioData({ ...physioData, pressaoSuporte: e.target.value })} disabled={isReadOnly}/>
                      </div>
                    ) : (
                      <div>
                        <label className="text-[9px] font-bold text-slate-400 uppercase">Parâmetro</label>
                        <input type="text" disabled className="w-full p-1.5 border rounded bg-slate-100 text-xs cursor-not-allowed text-center" />
                      </div>
                    )}
                  </div>

                  <div>
                    <label className="text-[9px] font-bold text-slate-500 uppercase">PEEP</label>
                    <input type="number" className="w-full p-1.5 border rounded bg-slate-50 text-xs text-center" placeholder="cmH2O" value={physioData.peep || ""} onChange={(e) => setPhysioData({ ...physioData, peep: e.target.value })} disabled={isReadOnly} />
                  </div>
                  <div>
                    <label className="text-[9px] font-bold text-slate-500 uppercase">FiO₂ (%)</label>
                    <input type="number" className="w-full p-1.5 border rounded bg-slate-50 text-xs text-center" placeholder="%" value={physioData.fiO2 || ""} onChange={(e) => setPhysioData({ ...physioData, fiO2: e.target.value })} disabled={isReadOnly} />
                  </div>
                  <div>
                    <label className="text-[9px] font-bold text-slate-500 uppercase">FR</label>
                    <input type="number" className="w-full p-1.5 border rounded bg-slate-50 text-xs text-center" placeholder="irpm" value={physioData.fr || ""} onChange={(e) => setPhysioData({ ...physioData, fr: e.target.value })} disabled={isReadOnly} />
                  </div>
                  <div>
                    <label className="text-[9px] font-bold text-slate-500 uppercase">T. Ins</label>
                    <input type="number" step="0.1" className="w-full p-1.5 border rounded bg-slate-50 text-xs text-center" placeholder="s" value={physioData.tIns || ""} onChange={(e) => setPhysioData({ ...physioData, tIns: e.target.value })} disabled={isReadOnly} />
                  </div>
                  <div>
                    <label className="text-[9px] font-bold text-slate-500 uppercase">I:E</label>
                    <input type="text" className="w-full p-1.5 border rounded bg-slate-50 text-xs text-center" placeholder="1:2" value={physioData.relIE || ""} onChange={(e) => setPhysioData({ ...physioData, relIE: e.target.value })} disabled={isReadOnly} />
                  </div>
                </div>
              </div>
            )}

            {/* Dispositivos da Via Aérea */}
            <div className="grid grid-cols-3 gap-2 mt-4 p-3 bg-slate-50 rounded-lg border border-slate-200">
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Filtro HMEF</label>
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={physioData.filtroHMEF || false} onChange={(e) => setPhysioData({ ...physioData, filtroHMEF: e.target.checked })} disabled={isReadOnly} />
                  Instalado
                </label>
                {physioData.filtroHMEF && (
                  <input type="date" className="w-full p-1.5 border rounded bg-white text-xs mt-2" value={physioData.dataHMEF || ""} onChange={(e) => setPhysioData({ ...physioData, dataHMEF: e.target.value })} disabled={isReadOnly} />
                )}
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Sist. Fechado Aspiração</label>
                <label className="flex items-center gap-2 text-xs font-bold text-slate-700 cursor-pointer">
                  <input type="checkbox" checked={physioData.sistemaFechado || false} onChange={(e) => setPhysioData({ ...physioData, sistemaFechado: e.target.checked })} disabled={isReadOnly} />
                  Instalado
                </label>
                {physioData.sistemaFechado && (
                  <input type="date" className="w-full p-1.5 border rounded bg-white text-xs mt-2" value={physioData.dataSFA || ""} onChange={(e) => setPhysioData({ ...physioData, dataSFA: e.target.value })} disabled={isReadOnly} />
                )}
              </div>
              <div>
                <label className="text-[10px] font-bold text-slate-500 uppercase mb-1 block">Pressão do Cuff</label>
                <input type="number" className="w-full p-1.5 border rounded bg-white text-xs text-center" placeholder="cmH2O" value={physioData.cuff || ""} onChange={(e) => setPhysioData({ ...physioData, cuff: e.target.value })} disabled={isReadOnly} />
              </div>
            </div>
          </div>

          {/* --- GASOMETRIA DE ADMISSÃO --- */}
          <div className="bg-white p-5 border border-cyan-200 rounded-xl shadow-sm">
            <div className="flex flex-col md:flex-row justify-between md:items-center mb-6 gap-2">
              <label className="font-bold text-[#006680] text-xs uppercase flex items-center gap-2">
                <Activity size={14} className="text-[#d93838]" strokeWidth={2.5} /> GASOMETRIA DE ADMISSÃO
              </label>
              <div className="flex items-center gap-3 bg-red-50/50 px-3 py-2 rounded-xl border border-red-100">
                <span className="text-xs font-bold text-[#c02b2b] uppercase flex items-center gap-1">
                  Horário: 
                  {["gaso_pH", "gaso_pCO2", "gaso_PaO2", "gaso_BE", "gaso_HCO3", "gaso_SatO2", "gaso_FiO2"].some(k => physioData[k]) && !physioData.gasoHora && (
                    <span className="text-red-500 text-lg leading-none">*</span>
                  )}
                </span>
                <input 
                  type="time" 
                  className={`p-1.5 border rounded-lg bg-white text-xs font-bold transition-all outline-none text-slate-700 shadow-sm ${
                    ["gaso_pH", "gaso_pCO2", "gaso_PaO2", "gaso_BE", "gaso_HCO3", "gaso_SatO2", "gaso_FiO2"].some(k => physioData[k]) && !physioData.gasoHora 
                    ? 'border-red-500 ring-2 ring-red-200 text-red-700' 
                    : 'border-slate-200 focus:ring-1 focus:ring-red-300'
                  }`} 
                  value={physioData.gasoHora || ""} 
                  onChange={(e) => setPhysioData({ ...physioData, gasoHora: e.target.value })} 
                  onBlur={(e) => !isReadOnly && handleSyncGasometriaAdmissao && handleSyncGasometriaAdmissao({ ...physioData, gasoHora: e.target.value })} 
                  disabled={isReadOnly}
                />
              </div>
            </div>
            
            <div className="grid grid-cols-4 md:grid-cols-8 gap-3">
              {[{id: "gaso_pH", label: "pH"}, {id: "gaso_pCO2", label: "pCO2"}, {id: "gaso_PaO2", label: "PaO2"}, {id: "gaso_BE", label: "BE"}, 
                {id: "gaso_HCO3", label: "HCO3"}, {id: "gaso_SatO2", label: "SatO2"}, {id: "gaso_FiO2", label: "FiO2"}, {id: "gaso_PF", label: "P/F"}].map(param => (
                <div key={param.id} className="flex flex-col">
                  <span className="text-[11px] font-semibold text-slate-600 text-center mb-1.5">{param.label}</span>
                  {param.id === "gaso_PF" ? (
                    <input 
                      type="text" 
                      className="w-full p-2 border border-slate-200 rounded-lg bg-slate-50 text-xs text-center font-bold text-slate-700 shadow-sm" 
                      value={physioData.gaso_PF || ""} 
                      disabled={true}
                    />
                  ) : (
                    <input 
                      type="text" 
                      className="w-full p-2 border border-slate-200 rounded-lg bg-slate-50 text-xs text-center text-slate-700 outline-none focus:ring-2 focus:ring-cyan-200 transition-shadow shadow-sm" 
                      value={physioData[param.id] || ""} 
                      onChange={(e) => setPhysioData({ ...physioData, [param.id]: e.target.value })} 
                      onBlur={(e) => !isReadOnly && handleSyncGasometriaAdmissao && handleSyncGasometriaAdmissao({ ...physioData, [param.id]: e.target.value })} 
                      disabled={isReadOnly}
                    />
                  )}
                </div>
              ))}
            </div>
            
            <p className="text-right text-[11px] italic text-[#7a9bb8] mt-3 pr-1">
              * Preencha o horário para salvar na tabela geral.
            </p>
          </div>

          {/* ============================================================ */}
          {/* BLOCO 6: CONDUTAS FISIOTERAPÊUTICAS */}
          {/* ============================================================ */}
          <div className="bg-white p-5 border border-teal-100 rounded-xl shadow-sm">
            <h4 className="font-bold text-teal-800 text-xs uppercase mb-4 flex items-center gap-2 border-b border-teal-100 pb-3">
              <ClipboardCheck size={15} className="text-teal-600" /> Condutas Fisioterapêuticas
            </h4>
            <textarea
              className="w-full p-3 border border-teal-200 rounded-lg bg-white text-xs text-slate-700 outline-none focus:ring-2 focus:ring-teal-200 resize-y h-32 leading-relaxed"
              value={physioData.condutas || ""}
              onChange={(e) => setPhysioData({ ...physioData, condutas: e.target.value })}
              disabled={isReadOnly}
              placeholder="• Monitorização contínua de sinais vitais e vigilância respiratória;
• Posicionamento funcional e terapêutico em leito com cabeceira a 30° a 45º;
• Avaliação de mecânica ventilatória e parâmetros do ventilador."
            />
          </div>

        </div>

        {/* ============================================================== */}
        {/* RODAPÉ DO MODAL (BOTÕES)                                       */}
        {/* ============================================================== */}
        <div className="p-4 bg-slate-100 border-t flex flex-col-reverse sm:flex-row justify-end gap-3 sticky bottom-0 z-10">
          <button onClick={() => setShowPhysioModal(false)} className="px-6 py-3 rounded-xl font-bold text-slate-600 hover:bg-slate-200 transition-colors w-full sm:w-auto">
            {isReadOnly ? "Fechar" : "Cancelar"}
          </button>
          
          {/* BOTÃO DE SALVAR (Inteligente e com trava de segurança) */}
          {!isReadOnly && (() => {
            // Verifica se os campos vitais estão preenchidos
            const hasMrc = !!physioData.mrcNaoAvaliavel || (physioData.mrcScore !== "" && physioData.mrcScore !== undefined && physioData.mrcScore !== null);
            const hasIms = physioData.ims !== "" && physioData.ims !== undefined;
            const hasSuporte = physioData.suporte !== "" && physioData.suporte !== undefined;
            
            const isFormValid = hasMrc && hasIms && hasSuporte;
            
            // Texto dinâmico para orientar a equipe
            let btnText = "Finalizar e Gerar Texto";
            if (!isFormValid) {
              const missing = [];
              if (!hasMrc) missing.push("MRC");
              if (!hasIms) missing.push("IMS");
              if (!hasSuporte) missing.push("Suporte");
              btnText = `Preencha: ${missing.join(", ")}`;
            }

            return (
              <button 
                onClick={handleFinalizePhysioAdmission} 
                disabled={!isFormValid}
                className={`px-6 py-3 rounded-xl font-bold text-white shadow-lg transition-colors flex items-center justify-center gap-2 w-full sm:w-auto ${
                  isFormValid 
                    ? "bg-cyan-600 hover:bg-cyan-700 cursor-pointer" 
                    : "bg-slate-400 cursor-not-allowed opacity-70"
                }`}
                title={!isFormValid ? "Preenchimento obrigatório pendente" : "Finalizar Admissão"}
              >
                {!isFormValid ? <Lock size={18} /> : <FileText size={18} />}
                {btnText}
              </button>
            );
          })()}
        </div>
      </div>
    </div>
  );
};

export default PhysioAdmissionModal;