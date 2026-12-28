import React, { useState, useEffect } from 'react';
import { doc, getDoc, collection, getDocs } from 'firebase/firestore';
import { db } from '../../config/firebase';
import { Filter, Printer, Edit3 } from 'lucide-react';
import { HD_TIMES, HD_SUPPLIES } from '../../constants/clinicalLists';
import { calculateAge, formatDateDDMM, getManausDateStr, safeNumber } from '../../utils/core';

const HemoDashboard = ({
  currentPatient,
  isEditable,
  updateNested,
  patients,
  activeTab,
  setPatients,
  save,
  userProfile,
  handleBlurSave
}) => {
  // ==============================================================
  // --- SEGURANÇA DE ACESSO (PERMISSIVA E BLINDADA) ---
  // ==============================================================
  
  // 1. Puxa o crachá real do usuário com a nossa blindagem dupla
  const userRole = userProfile?.role || userProfile?.perfil;
  const isDev = userRole === "Desenvolvedor";

  // 2. Define quem tem a "chave" de cada metade da aba
  // O Médico diarista/plantonista também costuma poder ajustar prescrições de urgência, mas se o senhor quiser travar SÓ para Nefrologista, basta apagar o '|| userRole === "Médico"'
  const canEditMedical = userRole === "Nefrologista" || userRole === "Médico" || isDev;
  const canEditNursing = userRole === "Téc. em Enf." || userRole === "Enfermeiro" || isDev;

  // 3. Aplica as travas finais: 
  // Só destranca se a tela estiver liberada (isEditable) E o usuário tiver a chave certa
  const lockDoctor = !isEditable || !canEditMedical;
  const lockNursing = !isEditable || !canEditNursing;

  // ==============================================================
  // NEFROLOGISTAS — mesma fonte do select de Nefrologista da Escala
  // (coleção "profissionais", categoria "Nefrologista")
  // ==============================================================
  const [nefros, setNefros] = useState([]);

  useEffect(() => {
    let ativo = true;
    const carregarNefros = async () => {
      try {
        const snap = await getDocs(collection(db, 'profissionais'));
        if (!ativo) return;

        const norm = (s) => String(s || '')
          .toLowerCase()
          .normalize('NFD')
          .replace(/[\u0300-\u036f]/g, '')
          .trim();

        // Só categoria "Nefrologista" (mesmo valor do handleCategoriaChange do moduloadmin)
        const lista = snap.docs
          .map(d => ({ id: d.id, ...d.data() }))
          .filter(p => norm(p.categoria) === 'nefrologista')
          .map(p => ({ id: p.id, nome: String(p.nome || '').trim() }))
          .filter(p => p.nome)
          .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

        setNefros(lista);
      } catch (err) {
        console.warn('[HD] Falha ao carregar nefrologistas:', err);
      }
    };
    carregarNefros();
    return () => { ativo = false; };
  }, []);

  // --- FUNÇÕES INTERNAS DA HEMODIÁLISE ---
  const resetHDMedica = () => {
    if (window.confirm("Deseja realmente apagar a prescrição médica atual de HD?")) {
      const up = [...patients];
      const p = JSON.parse(JSON.stringify(up[activeTab]));
      p.hd_prescricao = {};
      up[activeTab] = p;
      setPatients(up);
      save(p, "Nefrologia: Limpou a Prescrição Médica de HD");
    }
  };

  const resetHDTecnico = () => {
    if (window.confirm("Deseja apagar os controles horários, acessos, insumos e anotações da HD atual?")) {
      const up = [...patients];
      const p = JSON.parse(JSON.stringify(up[activeTab]));
      
      p.hd_monitoramento = {};
      p.hd_acesso = {};
      p.hd_insumos = {};
      p.hd_balanco = {};
      
      // 👇 MÁGICA AQUI: Forçamos o banco de dados a receber os campos vazios para apagar de verdade
      p.hd_anotacoes = { 
        ...p.hd_anotacoes, // Mantém o texto do médico intacto
        inicio: "",
        termino: "",
        texto: "",
        tecnico: ""
      };
      
      up[activeTab] = p;
      setPatients(up);
      save(p, "Equipe HD: Limpou Monitoramento, Acessos, Insumos e Anotações da HD");
    }
  };

  const updateHDMonitoramento = (time, campo, valor) => {
    setPatients(prev => {
      const up = [...prev];
      const p = JSON.parse(JSON.stringify(up[activeTab]));
      if (!p.hd_monitoramento) p.hd_monitoramento = {};
      if (!p.hd_monitoramento[time]) p.hd_monitoramento[time] = {};
      p.hd_monitoramento[time][campo] = valor;
      up[activeTab] = p;
      return up;
    });
  };

  const updateHDBalanco = (campo, valor) => {
    setPatients(prev => {
      const up = [...prev];
      const p = JSON.parse(JSON.stringify(up[activeTab]));
      if (!p.hd_balanco) p.hd_balanco = {};
      p.hd_balanco[campo] = valor;
      up[activeTab] = p;
      return up;
    });
  };

  const toggleHDAcessoCurativo = (item) => {
    setPatients(prev => {
      const up = [...prev];
      const p = JSON.parse(JSON.stringify(up[activeTab]));
      if (!p.hd_acesso) p.hd_acesso = {};
      let curativos = p.hd_acesso.curativo || [];
      if (curativos.includes(item)) {
        curativos = curativos.filter((c) => c !== item);
      } else {
        curativos.push(item);
      }
      p.hd_acesso.curativo = curativos;
      up[activeTab] = p;
      return up;
    });
  };

  const calcularHDEntradas = (p) => {
    let total = 0;
    if (p.hd_monitoramento) {
      Object.values(p.hd_monitoramento).forEach((hora) => {
        total += safeNumber(hora.sf) + safeNumber(hora.gh);
      });
    }
    return total;
  };

  const calcularHDBalancoFinal = (p) => {
    const entradas = calcularHDEntradas(p);
    const uf = safeNumber(p.hd_balanco?.uf_realizada);
    const saldo = entradas - uf;
    return saldo > 0 ? `+${saldo}` : saldo;
  };

  // ==============================================================
  // MONITORAMENTO HD — rótulo da DVA e colunas extras
  // ==============================================================
  const dvaLabel = currentPatient.hd_config?.dvaLabel || "Nora";
  const colunasExtras = currentPatient.hd_config?.colunasExtras || [];
  const camposMonitoramento = ["pa", "pam", "fc", "glic", "ins", "nora", "sf", "gh",
    ...colunasExtras.map(c => c.id)];

  const gravarHDConfig = (patch, descricao) => {
    const up = [...patients];
    const p = JSON.parse(JSON.stringify(up[activeTab]));
    p.hd_config = { ...(p.hd_config || {}), ...patch };
    up[activeTab] = p;
    setPatients(up);
    if (descricao) save(p, descricao);
  };

  const adicionarColunaExtra = () => {
    if (colunasExtras.length >= 3) {
      alert("Máximo de 3 colunas extras.");
      return;
    }
    const novoId = `ext_${Date.now().toString(36)}`;
    gravarHDConfig(
      { colunasExtras: [...colunasExtras, { id: novoId, label: "" }] },
      "HD Controle: Adicionou coluna extra"
    );
  };

  // ==============================================================
  // NAVEGAÇÃO POR TECLADO (MONITORAMENTO HD)
  // ==============================================================
  const handleHDKeyDown = (e, rowIndex, colIndex) => {
    // Só intercepta as setas e o Enter
    if (!["ArrowUp", "ArrowDown", "ArrowLeft", "ArrowRight", "Enter"].includes(e.key)) return;

    e.preventDefault(); // Evita que o cursor ande dentro do texto da célula
    
    let nextRow = rowIndex;
    let nextCol = colIndex;
    
    const maxRow = HD_TIMES.length - 1;
    const maxCol = camposMonitoramento.length - 1;

    // Calcula a próxima coordenada
    if (e.key === "ArrowUp") nextRow = Math.max(0, rowIndex - 1);
    if (e.key === "ArrowDown" || e.key === "Enter") nextRow = Math.min(maxRow, rowIndex + 1);
    if (e.key === "ArrowLeft") nextCol = Math.max(0, colIndex - 1);
    if (e.key === "ArrowRight") nextCol = Math.min(maxCol, colIndex + 1);

    // Busca o input vizinho na tela
    const nextInput = document.querySelector(`input[data-hd-row="${nextRow}"][data-hd-col="${nextCol}"]`);
    
    if (nextInput) {
      nextInput.focus();
      // O setTimeout seleciona o texto para digitar por cima facilmente
      setTimeout(() => nextInput.select(), 10); 
    }
  };

  // ==============================================================
  // GERADOR DE PDF - FICHA DE HEMODIÁLISE (ESTILO PROFISSIONAL)
  // ==============================================================
  const handleCustomPrintHD = async () => {
    const printWindow = window.open("", "_blank");
    
    // Cálculos para o balanço na impressão
    const entradas = calcularHDEntradas(currentPatient);
    const ufRealizada = safeNumber(currentPatient.hd_balanco?.uf_realizada);
    const bhFinal = calcularHDBalancoFinal(currentPatient);
    const age = calculateAge(currentPatient.dataNascimento) || "__";

    // ─── Escala do dia — turno decidido pelo horário de Manaus ───
    const _partes = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'America/Manaus',
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date());
    const _p = (t) => _partes.find(x => x.type === t)?.value;
    const horaManaus = Number(_p('hour') || 0);
    const minManaus  = Number(_p('minute') || 0);
    const agoraMin   = horaManaus * 60 + minManaus;

    // 19:00–06:59 → noturno | 07:00–18:59 → diurno
    const ehNoite = horaManaus >= 19 || horaManaus < 7;

    // Após a meia-noite o plantão noturno ainda é o do dia anterior
    let diaEscalaISO = `${_p('year')}-${_p('month')}-${_p('day')}`;
    if (horaManaus < 7) {
      const d = new Date(`${diaEscalaISO}T12:00:00`);
      d.setDate(d.getDate() - 1);
      diaEscalaISO = d.toLocaleDateString('sv-SE');
    }
    const [anoEsc, mesEsc, diaEsc] = diaEscalaISO.split('-');
    const mesChave = `${anoEsc}-${mesEsc}`;

    // Faixas de cobertura (em minutos do dia) de um registro de escala
    const faixasDoRegistro = (reg) => {
      const m = String(reg.horario || '').match(/(\d{1,2}):(\d{2})\s*(?:às|as|a|-|–)\s*(\d{1,2}):(\d{2})/i);
      if (m) {
        const ini = Number(m[1]) * 60 + Number(m[2]);
        const fim = Number(m[3]) * 60 + Number(m[4]);
        if (fim === ini) return [[0, 1440]];      // 07:00 às 07:00 = 24h
        if (fim > ini) return [[ini, fim]];
        return [[ini, 1440], [0, fim]];           // atravessa a meia-noite
      }
      // Fallback pela sigla: D/M/T/V/M3/M4/T4 = dia; N = noite; DN/2 siglas = 24h
      const sig = String(reg.sigla || '').toUpperCase();
      if (!sig || /DN/.test(sig) || sig.length > 2) return [[0, 1440]];
      if (sig.includes('N')) return [[1140, 1440], [0, 420]];
      return [[420, 1140]];
    };

    const cobreMinuto = (faixas, min) => faixas.some(([a, b]) => min >= a && min < b);
    const sobrepoe = (faixas, ini, fim) => faixas.some(([a, b]) => a < fim && b > ini);

    // Remove sufixos de matrícula e marcações do nome vindo da escala
    // ("LUCIANO FOGAÇA DIAS 11419" → "LUCIANO FOGAÇA DIAS")
    const limparNomeProfissional = (nome, matricula) => {
      let n = String(nome || '').replace(/\s*\[(?:EXCLUÍDO|EXTRA)\]\s*/gi, '').trim();
      const mat = String(matricula || '').trim();
      if (mat) n = n.replace(new RegExp(`\\s*\\b${mat}\\b\\s*$`), '');
      n = n.replace(/\s+\d{3,}\s*$/, '');      // matrícula no fim (3+ dígitos)
      return n.replace(/\s{2,}/g, ' ').trim();
    };

    const lerEscalaDia = async (categoria) => {
      try {
        const snap = await getDoc(doc(db, 'escalas', categoria, 'meses', mesChave));
        if (!snap.exists()) return [];
        const dias = snap.data()?.dias || {};
        const doDia = dias[diaEsc] || dias[String(Number(diaEsc))] || {};

        const base = Object.values(doDia)
          .filter(p => p && p.nome)
          .filter(p => p.status === 'Confirmado')
          .filter(p => p.statusAlteracao !== 'Excluído')
          .filter(p => !/\[EXCLUÍDO\]/i.test(p.nome))
          .filter(p => p.extra !== true)
          .map(p => ({
            nome: limparNomeProfissional(p.nome, p.matricula),
            turno: String(p.turno || '').replace(/^Plantão\s*/i, ''),
            horario: String(p.horario || ''),
            sigla: String(p.sigla || ''),
            tipo: String(p.tipo || ''),
            seq: Number(p.seq) || 0
          }))
          .sort((a, b) => a.seq - b.seq)
          .filter((p, i, arr) => arr.findIndex(x => x.nome === p.nome) === i);

        // Visita médica não assina a ficha — só entra se não houver plantão
        const plantao = base.filter(p => p.tipo !== 'visita');
        const lista = plantao.length ? plantao : base;

        // 1º) quem cobre o minuto atual
        const agora = lista.filter(p => cobreMinuto(faixasDoRegistro(p), agoraMin));
        if (agora.length) return agora;

        // 2º) quem cobre o turno (dia 07–19 / noite 19–07)
        const doTurno = lista.filter(p => ehNoite
          ? (sobrepoe(faixasDoRegistro(p), 1140, 1440) || sobrepoe(faixasDoRegistro(p), 0, 420))
          : sobrepoe(faixasDoRegistro(p), 420, 1140));
        return doTurno.length ? doTurno : lista;
      } catch (err) {
        console.warn('[HD] Falha ao ler a escala:', categoria, err);
        return [];
      }
    };

    const [medicosDia, enfermeirosDia, tecHemoDia] = await Promise.all([
      lerEscalaDia('medico'),
      lerEscalaDia('enfermeiro'),
      lerEscalaDia('tec-hemodialise')
    ]);

    const textoAssinatura = (lista) => {
      if (!lista.length) return '';
      if (lista.length === 1) return lista[0].nome;
      return lista.map(p => `${p.nome}${p.turno ? ` (${p.turno})` : ''}`).join(' / ');
    };

    const nomeMedicoPlantao = textoAssinatura(medicosDia);
    const nomeEnfPlantao    = textoAssinatura(enfermeirosDia);
    const nomeTecHemo       = textoAssinatura(tecHemoDia);

    let html = `<html><head><title>Ficha HD - ${currentPatient.nome || 'Paciente'}</title>
    <style>
      @page { size: A4 portrait; margin: 10mm; }
      body { font-family: Arial, sans-serif; font-size: 9px; margin: 0; padding: 0; color: #000; line-height: 1.2; }
      .header-hosp { text-align: center; font-weight: bold; font-size: 11px; margin-bottom: 10px; text-transform: uppercase; border-bottom: 1px solid #000; padding-bottom: 5px; }
      .patient-info { display: flex; justify-content: space-between; margin-bottom: 10px; font-weight: bold; font-size: 10px; border-bottom: 2px solid #000; padding-bottom: 5px; }
      
      .section-title { background-color: #f1f5f9; font-weight: bold; padding: 4px; border: 1px solid #000; margin-top: 10px; text-transform: uppercase; font-size: 9px; }
      
      table { width: 100%; border-collapse: collapse; margin-bottom: 5px; table-layout: fixed; }
      th, td { border: 1px solid #000; padding: 3px 2px; text-align: center; font-size: 8px; overflow: hidden; }
      th { background-color: #f8fafc; font-weight: bold; }
      
      .label { font-weight: bold; color: #444; margin-right: 3px; }
      .box-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 5px; border: 1px solid #000; padding: 5px; border-top: none; }
      .box-item { font-size: 8px; border-bottom: 1px solid #eee; padding: 2px 0; }
      
      .notes-area { border: 1px solid #000; padding: 8px; min-height: 80px; font-size: 9px; white-space: pre-wrap; margin-top: 5px; }
      .signature-grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 8px; margin-top: 15px; text-align: center; font-size: 7px; }
      .sig-line { border-top: 1px solid #000; margin-top: 25px; padding-top: 2px; }
    </style></head><body>`;

    // Cabeçalho Hospitalar
    html += `<div class="header-hosp">
      UNIDADE DE TERAPIA INTENSIVA - HOSPITAL MUNICIPAL DE ARIQUEMES<br>
      PRESCRIÇÃO E MONITORAMENTO DO TRATAMENTO DIALÍTICO
    </div>`;

    // Identificação do Paciente
    html += `<div class="patient-info">
      <span>PACIENTE: ${currentPatient.nome?.toUpperCase() || "_______________________"}</span>
      <span>IDADE: ${age}a</span>
      <span>LEITO: ${currentPatient.leito}</span>
      <span>DATA: ${formatDateDDMM(getManausDateStr())}</span>
    </div>`;

    // 1. PRESCRIÇÃO MÉDICA
    const pr = currentPatient.hd_prescricao || {};
    html += `<div class="section-title">Prescrição Médica</div>`;
    html += `<div class="box-grid" style="grid-template-columns: repeat(5, 1fr);">
      <div class="box-item"><span class="label">Duração:</span> ${pr.duracao || "-"}</div>
      <div class="box-item"><span class="label">Temp:</span> ${pr.temperatura || "-"}</div>
      <div class="box-item"><span class="label">UF:</span> ${pr.uf || "-"}</div>
      <div class="box-item"><span class="label">Anticoag:</span> ${pr.anticoagulacao || "-"}</div>
      <div class="box-item"><span class="label">Priming:</span> ${pr.priming || "-"}</div>
      <div class="box-item"><span class="label">Sódio:</span> ${pr.sodio || "-"}</div>
      <div class="box-item"><span class="label">Fluxo Sangue:</span> ${pr.fluxo_sangue || "-"}</div>
      <div class="box-item"><span class="label">Fluxo Dialis:</span> ${pr.fluxo_dialisato || "-"}</div>
      <div class="box-item" style="grid-column: span 2;"><span class="label">Dialisador:</span> ${pr.dialisador || "-"}</div>
      <div class="box-item" style="grid-column: span 5;"><span class="label">Obs:</span> ${pr.obs || "-"}</div>
    </div>`;

    // 2. MONITORAMENTO HORÁRIO
    const cabecalhosHD = {
      pa: "PA", pam: "PAM", fc: "FC", glic: "GLIC", ins: "INS",
      nora: dvaLabel, sf: "SF 0,9%", gh: "GH 50%"
    };
    html += `<div class="section-title">Controles de Enfermagem</div>`;
    html += `<table><thead><tr>
      <th style="width: 10%">HORA</th>
      ${camposMonitoramento.map(c => {
        const rot = cabecalhosHD[c] || (colunasExtras.find(x => x.id === c)?.label || "");
        return `<th>${rot}</th>`;
      }).join("")}
    </tr></thead><tbody>`;
    HD_TIMES.forEach(time => {
      const m = currentPatient.hd_monitoramento?.[time] || {};
      html += `<tr>
        <td style="font-weight:bold">${time}</td>
        ${camposMonitoramento.map(c => `<td>${m[c] || ""}</td>`).join("")}
      </tr>`;
    });
    html += `</tbody></table>`;

    // 3. BALANÇO E ACESSO
    html += `<div style="display: grid; grid-template-columns: 1fr 2fr; gap: 10px;">
      <div>
        <div class="section-title">Balanço Hídrico HD</div>
        <div style="border: 1px solid #000; border-top:none; padding: 5px; font-size: 9px;">
          <div style="display:flex; justify-content: space-between; margin-bottom: 4px;"><span class="label">Entradas:</span> <span>${entradas} ml</span></div>
          <div style="display:flex; justify-content: space-between; margin-bottom: 4px;"><span class="label">UF Realizada:</span> <span>${ufRealizada} ml</span></div>
          <div style="display:flex; justify-content: space-between; font-weight:bold; border-top: 1px solid #000; padding-top:4px;">
            <span class="label">BALANÇO FINAL:</span> <span>${bhFinal} ml</span>
          </div>
        </div>
      </div>
      <div>
        <div class="section-title">Acesso Vascular</div>
        <div class="box-grid" style="grid-template-columns: repeat(2, 1fr);">
          <div class="box-item"><span class="label">FAV Local:</span> ${currentPatient.hd_acesso?.fav_local || "-"}</div>
          <div class="box-item"><span class="label">Frêmito:</span> ${currentPatient.hd_acesso?.fremito || "-"}</div>
          <div class="box-item"><span class="label">Catéter:</span> ${currentPatient.hd_acesso?.cateter_tipo || "-"}</div>
          <div class="box-item"><span class="label">Local:</span> ${currentPatient.hd_acesso?.cateter_local || "-"}</div>
          <div class="box-item"><span class="label">Inserção:</span> ${formatDateDDMM(currentPatient.hd_acesso?.insercao) || "-"}</div>
          <div class="box-item"><span class="label">Fluxo:</span> ${currentPatient.hd_acesso?.fluxo || "-"}</div>
          <div class="box-item" style="grid-column: span 2;"><span class="label">Curativo:</span> ${currentPatient.hd_acesso?.curativo?.join(", ") || "-"}</div>
        </div>
      </div>
    </div>`;

    // 4. INSUMOS
    html += `<div class="section-title">Insumos Utilizados</div>`;
    html += `<div class="box-grid" style="grid-template-columns: repeat(4, 1fr);">`;
    HD_SUPPLIES.forEach(item => {
      if (item.id !== "vazio") {
        const qtd = currentPatient.hd_insumos?.[item.id] || "0";
        html += `<div class="box-item"><span class="label">${item.label}:</span> ${qtd}</div>`;
      }
    });
    html += `</div>`;

    // 5. ANOTAÇÕES / EVOLUÇÃO
    html += `<div class="section-title">Evolução de Enfermagem (${currentPatient.hd_anotacoes?.inicio || "--:--"} às ${currentPatient.hd_anotacoes?.termino || "--:--"})</div>`;
    html += `<div class="notes-area">${currentPatient.hd_anotacoes?.texto || "Sem anotações registradas."}</div>`;

    // Rodapé de Assinaturas
    html += `<div class="signature-grid">
      <div class="sig-item"><div class="sig-line"></div>NEFROLOGISTA<br>${limparNomeProfissional(pr.nefro) || ""}</div>
      <div class="sig-item"><div class="sig-line"></div>MÉDICO PLANTONISTA<br>${nomeMedicoPlantao || limparNomeProfissional(pr.medico_plantonista) || ""}</div>
      <div class="sig-item"><div class="sig-line"></div>TÉC. EM HEMODIÁLISE<br>${nomeTecHemo || limparNomeProfissional(pr.tec_nefro) || ""}</div>
      <div class="sig-item"><div class="sig-line"></div>ENFERMAGEM RESP.<br>${nomeEnfPlantao || limparNomeProfissional(currentPatient.hd_anotacoes?.tecnico) || ""}</div>
    </div>`;

    html += `</body></html>`;
    
    printWindow.document.write(html);
    printWindow.document.close();
    
    setTimeout(() => {
      printWindow.focus();
      printWindow.print();
    }, 250);
  };

  return (
    <div className="space-y-4 animate-fadeIn hd-print-container">
      <div className="hidden print:block hd-print-header text-center font-bold mb-4">
        UNIDADE DE TERAPIA INTENSIVA - HOSPITAL MUNICIPAL DE ARIQUEMES<br />
        PREFEITURA MUNICIPAL DE ARIQUEMES<br />
        PRESCRIÇÃO E MONITORAMENTO DO TRATAMENTO DIALÍTICO
      </div>

      <div className="hidden print:flex justify-between border-b-2 border-black pb-1 mb-1 font-bold text-[10px]">
        <span className="flex-1">PACIENTE: {currentPatient.nome?.toUpperCase() || "_______________________"}</span>
        <span className="w-32 text-center">IDADE: {calculateAge(currentPatient.dataNascimento) || "___"}</span>
        <span className="w-32 text-center">LEITO: {currentPatient.leito}</span>
        <span className="w-32 text-right">DATA: {formatDateDDMM(getManausDateStr())}</span>
      </div>

      <div className="flex justify-between items-center print:hidden mb-4">
        <h3 className="text-xl font-bold text-blue-800 flex items-center gap-2">
          <Filter size={20} /> Terapia Renal Substitutiva
        </h3>
        <button
          onClick={handleCustomPrintHD}
          className="bg-blue-600 hover:bg-blue-700 text-white px-5 py-2.5 rounded-xl text-sm font-bold flex items-center gap-2 shadow-lg transition-all active:scale-95"
        >
          <Printer size={18} /> Imprimir
        </button>
      </div>

      {/* SECÇÃO 1: PRESCRIÇÃO MÉDICA */}
      <fieldset disabled={lockDoctor} className="p-4 border rounded-xl bg-blue-50/30 print:border print:p-1 min-w-0 m-0 print:mb-1">
        <div className="flex justify-between items-center mb-3 print:mb-1 gap-3">
          <h4 className="font-bold text-blue-800 text-sm section-title m-0">PRESCRIÇÃO MÉDICA DE HEMODIÁLISE</h4>

          {/* SELECT DO NEFROLOGISTA — grava no mesmo campo que a ficha imprime */}
          <div className="flex items-center gap-2 print:hidden">
            <label className="text-[10px] font-bold text-slate-500 uppercase whitespace-nowrap">Nefrologista:</label>
            <select
              value={currentPatient.hd_prescricao?.nefro || ""}
              onChange={(e) => updateNested("hd_prescricao", "nefro", e.target.value)}
              onBlur={() => handleBlurSave("HD: Selecionou Nefrologista")}
              className="p-2 bg-blue-50 border border-blue-200 rounded-xl focus:ring-2 focus:ring-blue-500 outline-none font-bold text-slate-700 text-xs min-w-[220px]"
            >
              <option value="">Selecione o nefrologista...</option>
              {nefros.map((med) => (
                <option key={med.id} value={med.nome}>{med.nome}</option>
              ))}
              {currentPatient.hd_prescricao?.nefro &&
                !nefros.some(m => m.nome === currentPatient.hd_prescricao.nefro) && (
                  <option value={currentPatient.hd_prescricao.nefro}>
                    {currentPatient.hd_prescricao.nefro}
                  </option>
                )}
            </select>
          </div>

          <button type="button" onClick={resetHDMedica} className="print:hidden text-[10px] bg-red-100 text-red-700 px-3 py-1.5 rounded-lg hover:bg-red-200 font-bold transition-colors shadow-sm" title="Apagar todos os campos médicos">Limpar Prescrição</button>
        </div>
        <div className="grid grid-cols-2 md:grid-cols-4 print:grid-cols-5 gap-4 print:gap-x-2 print:gap-y-1 text-xs print:text-[9px]">
          <div><label className="font-bold text-slate-500 print:text-black">Duração</label><input type="text" className="w-full p-2 print:p-0.5 border rounded" value={currentPatient.hd_prescricao?.duracao || ""} onChange={(e) => updateNested("hd_prescricao", "duracao", e.target.value)} onBlur={() => handleBlurSave("Nefrologia: Editou Duração da HD")} /></div>
          <div><label className="font-bold text-slate-500 print:text-black">Temperatura</label><input type="text" className="w-full p-2 print:p-0.5 border rounded" value={currentPatient.hd_prescricao?.temperatura || ""} onChange={(e) => updateNested("hd_prescricao", "temperatura", e.target.value)} onBlur={() => handleBlurSave("Nefrologia: Editou Temperatura da HD")} /></div>
          <div><label className="font-bold text-slate-500 print:text-black">Ultrafiltração</label><input type="text" className="w-full p-2 print:p-0.5 border rounded" value={currentPatient.hd_prescricao?.uf || ""} onChange={(e) => updateNested("hd_prescricao", "uf", e.target.value)} onBlur={() => handleBlurSave("Nefrologia: Editou Ultrafiltração Prescrita")} /></div>
          <div><label className="font-bold text-slate-500 print:text-black">Anticoagulação</label><input type="text" className="w-full p-2 print:p-0.5 border rounded" value={currentPatient.hd_prescricao?.anticoagulacao || ""} onChange={(e) => updateNested("hd_prescricao", "anticoagulacao", e.target.value)} onBlur={() => handleBlurSave("Nefrologia: Editou Anticoagulação")} /></div>
          <div><label className="font-bold text-slate-500 print:text-black">Desprezar Priming</label><input type="text" className="w-full p-2 print:p-0.5 border rounded" value={currentPatient.hd_prescricao?.priming || ""} onChange={(e) => updateNested("hd_prescricao", "priming", e.target.value)} onBlur={() => handleBlurSave("Nefrologia: Editou Priming")} /></div>
          <div><label className="font-bold text-slate-500 print:text-black">Sódio / Perfil</label><input type="text" className="w-full p-2 print:p-0.5 border rounded" value={currentPatient.hd_prescricao?.sodio || ""} onChange={(e) => updateNested("hd_prescricao", "sodio", e.target.value)} onBlur={() => handleBlurSave("Nefrologia: Editou Perfil de Sódio")} /></div>
          <div><label className="font-bold text-slate-500 print:text-black">Fluxo de Sangue</label><input type="text" className="w-full p-2 print:p-0.5 border rounded" value={currentPatient.hd_prescricao?.fluxo_sangue || ""} onChange={(e) => updateNested("hd_prescricao", "fluxo_sangue", e.target.value)} onBlur={() => handleBlurSave("Nefrologia: Editou Fluxo de Sangue (Qb)")} /></div>
          <div><label className="font-bold text-slate-500 print:text-black">Fluxo Dialisato</label><input type="text" className="w-full p-2 print:p-0.5 border rounded" value={currentPatient.hd_prescricao?.fluxo_dialisato || ""} onChange={(e) => updateNested("hd_prescricao", "fluxo_dialisato", e.target.value)} onBlur={() => handleBlurSave("Nefrologia: Editou Fluxo de Dialisato (Qd)")} /></div>
          <div className="md:col-span-2 print:col-span-1"><label className="font-bold text-slate-500 print:text-black">Dialisador</label><input type="text" className="w-full p-2 print:p-0.5 border rounded" value={currentPatient.hd_prescricao?.dialisador || ""} onChange={(e) => updateNested("hd_prescricao", "dialisador", e.target.value)} onBlur={() => handleBlurSave("Nefrologia: Editou Dialisador")} /></div>
          <div className="md:col-span-2 print:col-span-5"><label className="font-bold text-slate-500 print:text-black">Observação</label><input type="text" className="w-full p-2 print:p-0.5 border rounded" value={currentPatient.hd_prescricao?.obs || ""} onChange={(e) => updateNested("hd_prescricao", "obs", e.target.value)} onBlur={() => handleBlurSave("Nefrologia: Editou Observação Médica da HD")} /></div>
        </div>
      </fieldset>

      {/* SECÇÃO 2: MONITORAMENTO HORÁRIO */}
      <fieldset disabled={lockNursing} className="min-w-0 border-0 p-0 m-0 mt-4">
        <div className="flex justify-between items-center mb-2 print:hidden gap-2">
          <h4 className="font-bold text-slate-700 text-sm flex items-center gap-2">CONTROLES E ANOTAÇÕES DA ENFERMAGEM</h4>
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={adicionarColunaExtra}
              className="text-[10px] bg-blue-100 text-blue-700 px-3 py-1.5 rounded-lg hover:bg-blue-200 font-bold transition-colors shadow-sm"
              title="Adicionar coluna personalizada"
            >
              + Adicionar Coluna
            </button>
            <button type="button" onClick={resetHDTecnico} className="text-[10px] bg-red-100 text-red-700 px-3 py-1.5 rounded-lg hover:bg-red-200 font-bold transition-colors shadow-sm" title="Apagar monitoramento, balanço, acessos e insumos">Limpar Tudo (Técnico)</button>
          </div>
        </div>
        <div className="overflow-x-auto border rounded-xl print:border-none print:mt-2">
          <table className="w-full text-xs text-center border-collapse table-fixed">
            <thead>
              <tr className="bg-slate-200">
                <th className="p-2 print:p-0.5 border w-12 font-bold">HORÁRIO</th>
                <th className="p-2 print:p-0.5 border">PA</th>
                <th className="p-2 print:p-0.5 border">PAM</th>
                <th className="p-2 print:p-0.5 border">FC</th>
                <th className="p-2 print:p-0.5 border">Glic.</th>
                <th className="p-2 print:p-0.5 border">Ins. R</th>

                {/* DVA: seleciona o fármaco da coluna (os valores seguem em m.nora) */}
                <th className="p-2 print:p-0.5 border text-blue-700">
                  <select
                    value={dvaLabel}
                    onChange={(e) => gravarHDConfig({ dvaLabel: e.target.value }, `HD Controle: Alterou DVA para ${e.target.value}`)}
                    className="w-full bg-transparent text-center font-bold text-blue-700 outline-none cursor-pointer print:hidden"
                  >
                    <option value="Nora">Nora</option>
                    <option value="Nipride">Nipride</option>
                    <option value="Tridil">Tridil</option>
                  </select>
                  <span className="hidden print:inline">{dvaLabel}</span>
                </th>

                <th className="p-2 print:p-0.5 border">S.F. 0,9%</th>
                <th className="p-2 print:p-0.5 border text-blue-700">GH 50%</th>

                {/* COLUNAS EXTRAS — nome editável e "×" para remover */}
                {colunasExtras.map((c) => (
                  <th key={c.id} className="p-1 print:p-0.5 border text-blue-700">
                    <div className="flex items-center gap-1">
                      <input
                        type="text"
                        value={c.label || ""}
                        placeholder="Coluna..."
                        onChange={(e) => {
                          const nova = colunasExtras.map(x =>
                            x.id === c.id ? { ...x, label: e.target.value } : x
                          );
                          gravarHDConfig({ colunasExtras: nova });
                        }}
                        onBlur={() => handleBlurSave("HD Controle: Renomeou coluna extra")}
                        className="w-full bg-transparent text-center font-bold outline-none print:hidden"
                      />
                      <span className="hidden print:inline">{c.label}</span>
                      <button
                        type="button"
                        onClick={() => gravarHDConfig(
                          { colunasExtras: colunasExtras.filter(x => x.id !== c.id) },
                          "HD Controle: Removeu coluna extra"
                        )}
                        className="text-red-500 font-bold px-1 print:hidden"
                        title="Remover coluna"
                      >×</button>
                    </div>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {HD_TIMES.map((time, rowIndex) => (
                <tr key={time} className="hover:bg-slate-50">
                  <td className="p-1 print:p-0 border font-bold text-slate-600 bg-slate-50">{time}</td>
                  {camposMonitoramento.map((campo, colIndex) => (
                    <td key={campo} className="p-0 border print:overflow-visible">
                      <input
                        type="text"
                        data-hd-row={rowIndex}
                        data-hd-col={colIndex}
                        className="w-full h-full text-center outline-none bg-transparent focus:bg-blue-50 p-1 print:hidden"
                        value={currentPatient.hd_monitoramento?.[time]?.[campo] || ""}
                        onKeyDown={(e) => handleHDKeyDown(e, rowIndex, colIndex)}
                        onChange={(e) => updateHDMonitoramento(time, campo, e.target.value)}
                        onBlur={() => handleBlurSave(`HD Controle: Editou ${campo.toUpperCase()} às ${time}`)}
                      />
                      <span className="hidden print:block text-center text-[8px] w-full align-middle">
                        {currentPatient.hd_monitoramento?.[time]?.[campo] || ""}
                      </span>
                    </td>
                  ))}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </fieldset>

      {/* LINHA DE ENTRADAS, UF REALIZADA E BH FINAL */}
      <fieldset disabled={lockNursing} className="grid grid-cols-3 gap-4 print:gap-2 print:my-1 mt-4">
        <div className="flex flex-col items-center justify-center bg-green-50 print:bg-white p-2 print:p-0.5 rounded border border-green-200 print:border-black">
          <span className="font-bold text-green-800 print:text-black text-xs print:text-[10px]">ENTRADAS</span>
          <input type="text" readOnly className="w-full bg-transparent border-none print:hidden outline-none text-base text-center font-bold text-green-700 cursor-not-allowed" value={calcularHDEntradas(currentPatient)} title="Soma automática das colunas S.F. 0,9% e GH 50%" />
          <span className="hidden print:inline-block text-[10px] w-full text-center font-bold">{calcularHDEntradas(currentPatient)}</span>
        </div>
        <div className="flex flex-col items-center justify-center bg-orange-50 print:bg-white p-2 print:p-0.5 rounded border border-orange-200 print:border-black shadow-sm">
          <span className="font-bold text-orange-800 print:text-black text-xs print:text-[10px]">UF REALIZADA</span>
          <input 
            type="number" 
            className="w-full bg-white border border-orange-300 print:hidden outline-none text-base text-center font-bold text-orange-700 rounded mt-1 p-1 focus:ring-2 focus:ring-orange-400" 
            value={currentPatient.hd_balanco?.uf_realizada || ""} 
            onChange={(e) => updateHDBalanco("uf_realizada", e.target.value)} 
            onBlur={() => handleBlurSave("HD Balanço: Editou UF Realizada")}
            placeholder="Ex: 2000" 
            title="Ultrafiltração efetivamente realizada pela enfermagem" 
          />
          <span className="hidden print:inline-block text-[10px] w-full text-center font-bold">{currentPatient.hd_balanco?.uf_realizada || ""}</span>
        </div>
        <div className="flex flex-col items-center justify-center bg-blue-50 print:bg-white p-2 print:p-0.5 rounded border border-blue-200 print:border-black">
          <span className="font-bold text-blue-800 print:text-black text-xs print:text-[10px]">BH FINAL</span>
          <input type="text" readOnly className="w-full bg-transparent border-none print:hidden outline-none text-base text-center font-bold text-blue-700 cursor-not-allowed" value={calcularHDBalancoFinal(currentPatient)} title="Entradas Totais subtraídas da UF Realizada" />
          <span className="hidden print:inline-block text-[10px] w-full text-center font-bold">{calcularHDBalancoFinal(currentPatient)}</span>
        </div>
      </fieldset>

      <div className="hidden print:block force-print-break"></div>

      {/* SECÇÃO 3 E 4: ACESSO VASCULAR E INSUMOS */}
      <fieldset disabled={lockNursing} className="flex flex-col md:grid md:grid-cols-2 gap-4 print:grid-cols-2 print:gap-2 w-full overflow-hidden">
        
        {/* BLOCO 1: ACESSO VASCULAR */}
        <div className="border rounded-xl p-4 print:p-2 bg-white w-full">
          <h4 className="font-bold text-slate-700 mb-3 text-sm section-title text-center md:text-left">ACESSO VASCULAR</h4>
          <div className="space-y-3 text-xs w-full">
            
            <div className="flex flex-col sm:grid sm:grid-cols-3 gap-2 items-start sm:items-center">
              <label className="font-bold text-slate-600">FAV</label>
              <select className="w-full sm:col-span-2 p-1.5 border rounded bg-slate-50 outline-none" value={currentPatient.hd_acesso?.fav_local || ""} onChange={(e) => updateNested("hd_acesso", "fav_local", e.target.value)} onBlur={() => handleBlurSave("HD Acesso: Editou Local da FAV")}>
                <option value="">Local...</option><option value="MSD">MSD</option><option value="MSE">MSE</option>
              </select>
            </div>
            
            <div className="grid grid-cols-2 gap-3">
              <div className="flex flex-col sm:flex-row gap-1 sm:gap-2 items-start sm:items-center">
                <label className="font-bold text-slate-600">Frêmito</label>
                <select className="w-full p-1.5 border rounded outline-none" value={currentPatient.hd_acesso?.fremito || ""} onChange={(e) => updateNested("hd_acesso", "fremito", e.target.value)} onBlur={() => handleBlurSave("HD Acesso: Avaliou Frêmito")}><option value="">-</option><option value="SIM">SIM</option><option value="NÃO">NÃO</option></select>
              </div>
              <div className="flex flex-col sm:flex-row gap-1 sm:gap-2 items-start sm:items-center">
                <label className="font-bold text-slate-600">Punção</label>
                <select className="w-full p-1.5 border rounded outline-none" value={currentPatient.hd_acesso?.puncao || ""} onChange={(e) => updateNested("hd_acesso", "puncao", e.target.value)} onBlur={() => handleBlurSave("HD Acesso: Avaliou Punção")}><option value="">-</option><option value="FÁCIL">FÁCIL</option><option value="DIFÍCIL">DIFÍCIL</option></select>
              </div>
            </div>
            
            <hr className="my-2 border-dashed border-slate-200" />
            
            <div className="flex flex-col sm:grid sm:grid-cols-3 gap-2 items-start sm:items-center">
              <label className="font-bold text-slate-600">CATÉTER</label>
              <select className="w-full sm:col-span-2 p-1.5 border rounded bg-slate-50 outline-none" value={currentPatient.hd_acesso?.cateter_tipo || ""} onChange={(e) => updateNested("hd_acesso", "cateter_tipo", e.target.value)} onBlur={() => handleBlurSave("HD Acesso: Selecionou Tipo de Catéter")}>
                <option value="">Tipo...</option><option value="DUPLO LUMEN">DUPLO LUMEN</option><option value="TRIPLO LUMEN">TRIPLO LUMEN</option><option value="PERMICATH">PERMICATH</option>
              </select>
            </div>
            
            <div className="flex flex-col sm:grid sm:grid-cols-3 gap-2 items-start sm:items-center">
              <label className="font-bold text-slate-600">Local</label>
              <select className="w-full sm:col-span-2 p-1.5 border rounded outline-none" value={currentPatient.hd_acesso?.cateter_local || ""} onChange={(e) => updateNested("hd_acesso", "cateter_local", e.target.value)} onBlur={() => handleBlurSave("HD Acesso: Definiu Local do Catéter")}>
                <option value="">-</option><option value="VJID">VJID</option><option value="VJIE">VJIE</option><option value="VSCD">VSCD</option><option value="VSCE">VSCE</option><option value="VFID">VFID</option><option value="VFIE">VFIE</option>
              </select>
            </div>
            
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="font-bold text-slate-600 block mb-1">Inserção</label>
                <input type="date" className="w-full p-1.5 border rounded outline-none" value={currentPatient.hd_acesso?.insercao || ""} onChange={(e) => updateNested("hd_acesso", "insercao", e.target.value)} onBlur={() => handleBlurSave("HD Acesso: Inseriu Data do Catéter")} />
              </div>
              <div>
                <label className="font-bold text-slate-600 block mb-1">Fluxo</label>
                <select className="w-full p-1.5 border rounded outline-none" value={currentPatient.hd_acesso?.fluxo || ""} onChange={(e) => updateNested("hd_acesso", "fluxo", e.target.value)} onBlur={() => handleBlurSave("HD Acesso: Avaliou Fluxo do Catéter")}><option value="">-</option><option value="BOM">BOM</option><option value="RUIM">RUIM</option><option value="AUSENTE">AUSENTE</option></select>
              </div>
            </div>
            
            <div>
              <label className="font-bold text-slate-600 block mb-1">Local Prévio</label>
              <input type="text" className="w-full p-1.5 border rounded outline-none" value={currentPatient.hd_acesso?.previo || ""} onChange={(e) => updateNested("hd_acesso", "previo", e.target.value)} onBlur={() => handleBlurSave("HD Acesso: Editou Local Prévio")} />
            </div>
            
            <hr className="my-2 border-dashed border-slate-200" />
            
            <div>
              <label className="font-bold text-slate-600 block mb-2 text-center md:text-left">Curativo</label>
              <div className="grid grid-cols-2 gap-y-2 gap-x-1 text-[10px]">
                {["Limpo", "Hiperemia", "Secreção Serosa", "Sanguinolenta", "Purulenta", "Sem ponto"].map((c) => (
                  <label key={c} className="flex items-center gap-1.5 cursor-pointer hover:bg-slate-50 p-1 rounded">
                    <input type="checkbox" checked={currentPatient.hd_acesso?.curativo?.includes(c) || false} onChange={() => toggleHDAcessoCurativo(c)} onBlur={() => handleBlurSave(`HD Acesso: Alterou aspecto do Curativo (${c})`)} className="w-3 h-3 text-blue-600" /> 
                    <span className="truncate">{c.toUpperCase()}</span>
                  </label>
                ))}
              </div>
            </div>
            
            <div className="pt-2">
              <label className="font-bold text-slate-600 block mb-1">Intercorrências</label>
              <textarea className="w-full p-2 border rounded h-16 outline-none resize-none" value={currentPatient.hd_acesso?.intercorrencias || ""} onChange={(e) => updateNested("hd_acesso", "intercorrencias", e.target.value)} onBlur={() => handleBlurSave("HD Acesso: Editou Intercorrências do Acesso")}></textarea>
            </div>
          </div>
        </div>

        {/* BLOCO 2: INSUMOS E ANOTAÇÕES */}
        <div className="flex flex-col gap-4 print:gap-2 w-full">
          
          <div className="border rounded-xl p-4 print:p-2 bg-white flex-1 w-full">
            <h4 className="font-bold text-slate-700 mb-3 text-sm section-title text-center md:text-left">INSUMOS</h4>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-4 gap-y-2 text-[10px]">
              {HD_SUPPLIES.map((item) => item.id !== "vazio" ? (
                <div key={item.id} className="flex justify-between items-center border-b pb-1">
                  <span className="truncate pr-2 text-slate-600">{item.label}</span>
                  <input type="number" className="w-12 text-center border rounded outline-none p-0.5 focus:bg-blue-50 focus:border-blue-300" value={currentPatient.hd_insumos?.[item.id] || ""} onChange={(e) => updateNested("hd_insumos", item.id, e.target.value)} onBlur={() => handleBlurSave(`HD Insumos: Alterou Quantidade de ${item.label}`)} />
                </div>
              ) : (<div key="vazio" className="hidden sm:block"></div>))}
            </div>
          </div>
          
          <div className="border rounded-xl p-4 print:p-2 bg-yellow-50/50 flex-1 w-full">
            <h4 className="font-bold text-slate-700 mb-3 text-sm section-title text-center md:text-left">ANOTAÇÕES DE ENFERMAGEM</h4>
            
            <div className="flex flex-col sm:flex-row justify-between gap-3 mb-3 text-xs">
              <div className="flex items-center gap-2 justify-between sm:justify-start w-full sm:w-auto">
                <label className="font-bold text-slate-600">INÍCIO:</label>
                <input type="time" className="p-1.5 border rounded bg-white w-24 text-center outline-none focus:ring-2 focus:ring-blue-200" value={currentPatient.hd_anotacoes?.inicio || ""} onChange={(e) => updateNested("hd_anotacoes", "inicio", e.target.value)} onBlur={() => handleBlurSave("HD Enfermagem: Editou Horário de Início")} />
              </div>
              <div className="flex items-center gap-2 justify-between sm:justify-start w-full sm:w-auto">
                <label className="font-bold text-slate-600">TÉRMINO:</label>
                <input type="time" className="p-1.5 border rounded bg-white w-24 text-center outline-none focus:ring-2 focus:ring-blue-200" value={currentPatient.hd_anotacoes?.termino || ""} onChange={(e) => updateNested("hd_anotacoes", "termino", e.target.value)} onBlur={() => handleBlurSave("HD Enfermagem: Editou Horário de Término")} />
              </div>
            </div>
            
            <textarea className="w-full h-24 p-2 border rounded outline-none text-xs bg-white mb-3 resize-none focus:ring-2 focus:ring-blue-100" placeholder="Evolução de enfermagem..." value={currentPatient.hd_anotacoes?.texto || ""} onChange={(e) => updateNested("hd_anotacoes", "texto", e.target.value)} onBlur={() => handleBlurSave("HD Enfermagem: Editou Anotações/Evolução")}></textarea>
            
            <div className="flex items-center gap-2 text-xs">
              <label className="font-bold text-slate-600 whitespace-nowrap">TÉCNICO(A):</label>
              <input type="text" className="flex-1 min-w-0 p-1 border-b border-slate-300 bg-transparent outline-none focus:border-blue-400" value={currentPatient.hd_anotacoes?.tecnico || ""} onChange={(e) => updateNested("hd_anotacoes", "tecnico", e.target.value)} onBlur={() => handleBlurSave("HD Enfermagem: Editou Nome do Técnico Responsável")} />
            </div>
          </div>
        
        </div>
      </fieldset>

      {/* SECÇÃO 5: ANOTAÇÕES DA NEFROLOGIA */}
      <fieldset disabled={lockDoctor} className="mt-4 p-4 border rounded-xl bg-white shadow-sm print:hidden">
        <h4 className="font-bold text-blue-800 mb-2 text-sm flex items-center gap-2"><Edit3 size={16} /> Anotações da Nefrologia</h4>
        <textarea className="w-full h-24 p-3 border rounded-lg outline-none text-sm bg-slate-50 focus:bg-white transition-colors focus:ring-2 focus:ring-blue-100" placeholder="Evolução diária da nefrologia, intercorrências, ajustes de prescrição..." value={currentPatient.hd_anotacoes?.nefro_texto || ""} onChange={(e) => updateNested("hd_anotacoes", "nefro_texto", e.target.value)} onBlur={() => handleBlurSave("Nefrologia: Editou Anotações Gerais")}></textarea>
      </fieldset>
    </div>
  );
};

export default HemoDashboard;