import React, { useEffect, useMemo, useState } from 'react';
import {
  X, BedDouble, Shuffle, Save, Lock, Sun, Moon, Plus, Minus,
  AlertTriangle, Loader2, Users, CheckCircle2
} from 'lucide-react';
import { doc, getDoc, setDoc } from 'firebase/firestore';
import { db } from '../../config/firebase';
import { ROLE_PERMISSIONS } from '../../config/perfis';

// ============================================================
// CONFIGURAÇÃO
// ============================================================
const COLECAO_ESCALAS = 'escalas';
const SUB_MESES = 'meses';
const DOCS_TEC = ['tec-enfermagem', 'tec-enfermage', 'tecEnfermagem', 'tec_enfermagem'];
const COLECAO_DESIGNACAO = 'designacao_leitos';
const SIGLAS_VALIDAS = ['D', 'N', 'DN'];
const LEITOS_POR_GRUPO = 2;
const PAPEIS_QUE_DESIGNAM = ['Desenvolvedor', 'Gerente de Enfermagem', 'Enfermeiro'];
// ============================================================

const TEC_PENDENTE = { id: '', nome: '', matricula: '', sigla: '', _pendente: true };

const dataISOdeHoje = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

// Exibição sempre DD-MM-AAAA
const formatarBR = (iso) => {
  if (!iso) return '';
  const [a, m, d] = String(iso).slice(0, 10).split('-');
  return `${d}-${m}-${a}`;
};

const normalizarSigla = (v) => String(v ?? '').trim().toUpperCase().replace(/[^A-Z]/g, '');

// O Firestore marca plantão excluído por status E/OU sufixo "[EXCLUÍDO]" no nome
const estaExcluido = (e) => {
  if (!e || typeof e !== 'object') return false;
  const texto = [e.status, e.nome, e.observacao]
    .filter(Boolean)
    .join(' ')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
  return /exclu/.test(texto);
};

const limparNome = (nome) =>
  String(nome || '')
    .replace(/\[\s*exclu[ií]do\s*\]/gi, '')
    .replace(/\s+/g, ' ')
    .trim();

// Identidade da PESSOA, estável entre dias e turnos.
// O campo `id` do Firestore identifica o PLANTÃO (GISELE..._EX_N, ..._DN) e muda
// de um dia para o outro. `busca` é o slug da pessoa e serve como chave.
const idDaPessoa = (e, chaveFallback) => {
  const base = String(e?.busca || e?.nome || chaveFallback || '');
  return base
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^A-Z0-9]/g, '');
};

const embaralhar = (lista) => {
  const a = [...lista];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// Agrupa leitos de 2 em 2, em ordem. 10 leitos → 5 grupos.
const agruparLeitos = (total, porGrupo) => {
  const out = [];
  for (let i = 1; i <= total; i += porGrupo) {
    const leitos = [];
    for (let j = i; j < Math.min(i + porGrupo, total + 1); j++) leitos.push(j);
    out.push(leitos);
  }
  return out;
};

// Aceita formato antigo (objeto único) e novo (array)
const normalizarTurno = (v) => {
  if (!v) return [];
  if (Array.isArray(v)) return v.filter((t) => t && t.id);
  if (typeof v === 'object' && v.id) return [v];
  return [];
};

// ---------- PERMISSÃO ----------
export const acharPerfilNaMatriz = (perfil) => {
  if (!perfil) return '';
  const candidatos = [perfil.perfil, perfil.role, perfil.cargo, perfil.funcao, perfil.tipoUsuario]
    .filter(Boolean)
    .map((v) => String(v).trim());
  if (!candidatos.length) return '';

  for (const c of candidatos) {
    if (ROLE_PERMISSIONS[c]) return c;
  }

  const normaliza = (s) =>
    String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim();
  const alvos = candidatos.map(normaliza);
  return Object.keys(ROLE_PERMISSIONS).find((k) => alvos.includes(normaliza(k))) || '';
};

export const podeEditarDesignacao = (perfil) => {
  const papel = acharPerfilNaMatriz(perfil);
  if (!papel) return false;
  return PAPEIS_QUE_DESIGNAM.includes(papel);
};

// -------------------------------------------------------------

const ModalDesignarLeitos = ({ isOpen, onClose, totalLeitos = 10, userProfile = null }) => {
  const [dataISO, setDataISO] = useState(dataISOdeHoje());
  const [leitosQtd, setLeitosQtd] = useState(Number(totalLeitos) || 10);
  const [carregando, setCarregando] = useState(false);
  const [erro, setErro] = useState('');
  const [dadosMes, setDadosMes] = useState(null);
  const [grupos, setGrupos] = useState([]);
  // ✏️ Edições manuais por leito (chave = número do leito).
  // Sobrepõem o grupo apenas na exibição/salvamento — o grupo (sorteio)
  // continua intacto, e editar o Leito 1 não mexe no Leito 2.
  const [edicoesLeito, setEdicoesLeito] = useState({});
  const [salvando, setSalvando] = useState(false);
  const [salvoEm, setSalvoEm] = useState('');
  const [aviso, setAviso] = useState('');
  const [soConfirmados, setSoConfirmados] = useState(true);

  const podeEditar = podeEditarDesignacao(userProfile);
  const perfilNome = userProfile?.nome || 'Não identificado';

  // ---------- Carga ----------
  useEffect(() => {
    if (!isOpen) return;
    let ativo = true;

    (async () => {
      setCarregando(true);
      setErro('');
      setAviso('');
      try {
        const mes = dataISO.slice(0, 7);
        let achado = null;
        for (const nomeDoc of DOCS_TEC) {
          const snap = await getDoc(doc(db, COLECAO_ESCALAS, nomeDoc, SUB_MESES, mes));
          if (snap.exists()) { achado = snap.data(); break; }
        }
        if (!ativo) return;
        setDadosMes(achado);
        if (!achado) setErro(`Nenhuma escala de técnicos encontrada para o mês ${mes}.`);

        const snapDes = await getDoc(doc(db, COLECAO_DESIGNACAO, dataISO));
        if (!ativo) return;
        if (snapDes.exists() && Array.isArray(snapDes.data().grupos)) {
          setGrupos(snapDes.data().grupos.map((g) => ({
            leitos: Array.isArray(g.leitos) ? g.leitos : [],
            dia: normalizarTurno(g.dia),
            noite: normalizarTurno(g.noite),
          })));
          setEdicoesLeito(
            snapDes.data().leitosIndividuais &&
            typeof snapDes.data().leitosIndividuais === 'object'
              ? snapDes.data().leitosIndividuais
              : {}
          );
          if (snapDes.data().leitosTotal) setLeitosQtd(Number(snapDes.data().leitosTotal));
          setSalvoEm(snapDes.data().atualizadoEm || '');
        } else {
          setGrupos([]);
          setEdicoesLeito({});
          setSalvoEm('');
        }
      } catch (e) {
        if (ativo) setErro('Falha ao ler a escala: ' + (e?.message || 'erro desconhecido'));
      } finally {
        if (ativo) setCarregando(false);
      }
    })();

    return () => { ativo = false; };
  }, [isOpen, dataISO]);

  // ---------- Técnicos escalados NO DIA (só D, N, DN) ----------
  const tecnicosDoDia = useMemo(() => {
    const dias = dadosMes?.dias || {};
    const dia = dias[dataISO.slice(8, 10)] || {};
    const vistos = new Set();
    return Object.entries(dia)
      .map(([idDoc, e]) => ({
        id: idDaPessoa(e, idDoc),        // 🔑 id da PESSOA — casa com listaTecnicos
        idPlantao: e?.id || idDoc,       // id do plantão, só para rastreio
        nome: limparNome(e?.nome),
        matricula: e?.matricula || '',
        sigla: normalizarSigla(e?.sigla),
        status: e?.status || '',
        extra: e?.extra === true,
        excluido: estaExcluido(e),
      }))
      .filter((t) => t.nome && SIGLAS_VALIDAS.includes(t.sigla))
      .filter((t) => !t.excluido)
      .filter((t) => (soConfirmados ? !t.status || /confirmado/i.test(t.status) : true))
      .filter((t) => {
        const chave = `${t.id}|${t.sigla}`;
        if (vistos.has(chave)) return false;
        vistos.add(chave);
        return true;
      })
      .sort((a, b) => a.nome.localeCompare(b.nome));
  }, [dadosMes, dataISO, soConfirmados]);

  const contagem = useMemo(() => ({
    D: tecnicosDoDia.filter((t) => t.sigla === 'D').length,
    N: tecnicosDoDia.filter((t) => t.sigla === 'N').length,
    DN: tecnicosDoDia.filter((t) => t.sigla === 'DN').length,
  }), [tecnicosDoDia]);

  const excluidosNoDia = useMemo(() => {
    const dias = dadosMes?.dias || {};
    const dia = dias[dataISO.slice(8, 10)] || {};
    return Object.values(dia).filter(
      (e) => e && typeof e === 'object' && limparNome(e.nome) && estaExcluido(e)
    ).length;
  }, [dadosMes, dataISO]);

  // ---------- Todos os técnicos do mês (para o select manual) ----------
  const listaTecnicos = useMemo(() => {
    const dias = dadosMes?.dias || {};
    const mapa = new Map();
    Object.values(dias).forEach((diaObj) => {
      if (!diaObj || typeof diaObj !== 'object') return;
      Object.values(diaObj).forEach((e, idx) => {
        if (!e || typeof e !== 'object') return;
        const nome = limparNome(e.nome);
        if (!nome) return;
        if (/^\d/.test(nome)) return;         // placeholders "1. EXTRA TEC. ENF."
        if (estaExcluido(e)) return;
        const chave = idDaPessoa(e, `${nome}-${idx}`);  // 🔑 mesmo id de tecnicosDoDia
        if (!chave) return;
        const registro = {
          id: chave,
          nome,
          matricula: e.matricula || '',
          sigla: normalizarSigla(e.sigla),
          extra: e.extra === true,
        };
        const atual = mapa.get(chave);
        if (!atual) { mapa.set(chave, registro); return; }
        // Mantém o nome do registro com matrícula, se houver
        if (!atual.matricula && registro.matricula) {
          mapa.set(chave, { ...atual, nome: registro.nome, matricula: registro.matricula });
        }
      });
    });
    return [...mapa.values()].sort((a, b) => a.nome.localeCompare(b.nome));
  }, [dadosMes]);

  // ---------- Sorteio ----------
  // Regra: DN ocupa dia E noite do seu grupo (24h).
  // Sobrando técnico para menos vagas, ele REFORÇA o grupo com menor
  // cobertura em vez de ser descartado. Um grupo pode ter mais de um
  // técnico no mesmo turno.
  const randomizar = () => {
    if (!tecnicosDoDia.length) {
      setAviso('Nenhum técnico com sigla D, N ou DN nesta data. Confira a escala.');
      return;
    }
    const base = agruparLeitos(Number(leitosQtd) || 10, LEITOS_POR_GRUPO);
    const novos = base.map((l) => ({ leitos: l, dia: [], noite: [] }));

    const dn = embaralhar(tecnicosDoDia.filter((t) => t.sigla === 'DN'));
    const dSo = embaralhar(tecnicosDoDia.filter((t) => t.sigla === 'D'));
    const nSo = embaralhar(tecnicosDoDia.filter((t) => t.sigla === 'N'));

    // Grupo com menor cobertura total; desempate favorece quem está sem
    // cobertura naquele turno (é o caso do grupo sem técnico de dia).
    const alvoMenosCoberto = (turno) => {
      let melhor = 0;
      let score = Infinity;
      novos.forEach((g, i) => {
        const s = g.dia.length + g.noite.length + g[turno].length * 0.5;
        if (s < score) { score = s; melhor = i; }
      });
      return melhor;
    };

    // 1) DN: um por grupo, nos dois turnos
    const ordem = embaralhar(novos.map((_, i) => i));
    const dnSemGrupo = [];
    dn.forEach((tec, i) => {
      const alvo = ordem[i];
      if (alvo === undefined) { dnSemGrupo.push(tec); return; }
      novos[alvo].dia = [tec];
      novos[alvo].noite = [tec];
    });
    dnSemGrupo.forEach((tec) => {
      const i = alvoMenosCoberto('dia');
      novos[i].dia = [...novos[i].dia, tec];
      novos[i].noite = [...novos[i].noite, tec];
    });

    // 2) D e N
    const distribuir = (lista, turno) => {
      const resta = [...lista];
      embaralhar(novos.map((_, i) => i).filter((i) => novos[i][turno].length === 0))
        .forEach((i) => {
          const tec = resta.shift();
          if (tec) novos[i][turno] = [tec];
        });
      while (resta.length) {
        const tec = resta.shift();
        const i = alvoMenosCoberto(turno);
        novos[i][turno] = [...novos[i][turno], tec];
      }
    };
    distribuir(dSo, 'dia');
    distribuir(nSo, 'noite');

    setGrupos(novos);
    setEdicoesLeito({});   // novo sorteio = descarta edições manuais por leito

    const usados = new Set();
    novos.forEach((g) => {
      g.dia.forEach((t) => usados.add(t.id));
      g.noite.forEach((t) => usados.add(t.id));
    });
    const semLeito = tecnicosDoDia.filter((t) => !usados.has(t.id));
    const semDia = novos.filter((g) => g.dia.length === 0).length;
    const semNoite = novos.filter((g) => g.noite.length === 0).length;

    const partes = [];
    if (semDia) partes.push(`${semDia} grupo(s) sem técnico de dia`);
    if (semNoite) partes.push(`${semNoite} grupo(s) sem técnico à noite`);
    if (semLeito.length) {
      partes.push(`sem leito: ${semLeito.map((t) => `${t.nome} (${t.sigla})`).join(' · ')}`);
    }
    setAviso(partes.length ? partes.join(' — ') : 'Todos os técnicos do dia foram distribuídos.');
  };

  // ---------- Edição manual (por leito) ----------
  // Dados de trabalho de um leito: override manual se existir, senão o grupo.
  const dadosDoLeito = (g, numLeito) => {
    const ov = edicoesLeito[String(numLeito)];
    return {
      dia: Array.isArray(ov?.dia) ? ov.dia : (g.dia || []),
      noite: Array.isArray(ov?.noite) ? ov.noite : (g.noite || []),
    };
  };

  const salvarEdicaoLeito = (g, numLeito, patch) => {
    setEdicoesLeito((prev) => {
      const chave = String(numLeito);
      const atual = prev[chave] || { dia: [...(g.dia || [])], noite: [...(g.noite || [])] };
      return { ...prev, [chave]: { ...atual, ...patch } };
    });
  };

  const alterarTecnico = (idx, numLeito, turno, pos, idTec) => {
    if (!podeEditar) return;
    const g = grupos[idx];
    if (!g) return;
    const tec = listaTecnicos.find((t) => t.id === idTec) || null;
    const { dia, noite } = dadosDoLeito(g, numLeito);
    const lista = [...(turno === 'dia' ? dia : noite)];
    if (!tec) lista.splice(pos, 1);
    else lista[pos] = tec;
    const patch = { [turno]: lista };
    // DN continua ocupando os dois turnos — mas só DESTE leito.
    if (tec && tec.sigla === 'DN') {
      const outroTurno = turno === 'dia' ? 'noite' : 'dia';
      const outra = [...(turno === 'dia' ? noite : dia)];
      if (!outra.some((t) => t.id === tec.id)) {
        outra.push(tec);
        patch[outroTurno] = outra;
      }
    }
    salvarEdicaoLeito(g, numLeito, patch);
  };

  const removerTecnico = (idx, numLeito, turno, pos) => {
    if (!podeEditar) return;
    const g = grupos[idx];
    if (!g) return;
    const { dia, noite } = dadosDoLeito(g, numLeito);
    const lista = turno === 'dia' ? dia : noite;
    const tec = lista[pos];
    const patch = { [turno]: lista.filter((_, j) => j !== pos) };
    if (tec && tec.sigla === 'DN') {
      const outroTurno = turno === 'dia' ? 'noite' : 'dia';
      const outra = turno === 'dia' ? noite : dia;
      patch[outroTurno] = outra.filter((t) => t.id !== tec.id);
    }
    salvarEdicaoLeito(g, numLeito, patch);
  };

  const adicionarTecnico = (idx, numLeito, turno) => {
    if (!podeEditar) return;
    const g = grupos[idx];
    if (!g) return;
    const { dia, noite } = dadosDoLeito(g, numLeito);
    const lista = [...(turno === 'dia' ? dia : noite), { ...TEC_PENDENTE }];
    salvarEdicaoLeito(g, numLeito, { [turno]: lista });
  };

  // ---------- Salvar ----------
  const salvar = async () => {
    if (!podeEditar) return;
    const paraSalvar = (t) => ({
      id: t.id, nome: t.nome, matricula: t.matricula || '', sigla: t.sigla,
    });

    // Base (sorteio) — mantida para não quebrar quem já lê `grupos`
    const limpo = grupos.map((g) => ({
      leitos: g.leitos,
      dia: (g.dia || []).filter((t) => t && t.id),
      noite: (g.noite || []).filter((t) => t && t.id),
    }));

    // Resolvido por leito = grupo + edições manuais
    const leitosIndividuais = {};
    grupos.forEach((g, idx) => {
      (g.leitos || []).forEach((n) => {
        const { dia, noite } = dadosDoLeito(g, n);
        leitosIndividuais[String(n)] = {
          grupo: idx + 1,
          dia: dia.filter((t) => t && t.id).map(paraSalvar),
          noite: noite.filter((t) => t && t.id).map(paraSalvar),
        };
      });
    });

    const algumTecnico = Object.values(leitosIndividuais)
      .some((l) => l.dia.length || l.noite.length);
    if (!limpo.length || !algumTecnico) {
      setAviso('Gere a designação antes de salvar.');
      return;
    }

    setSalvando(true);
    setAviso('');
    try {
      const payload = {
        data: dataISO,
        ano: Number(dataISO.slice(0, 4)),
        mes: dataISO.slice(0, 7),
        leitosTotal: Number(leitosQtd) || 10,
        leitosPorGrupo: LEITOS_POR_GRUPO,
        grupos: limpo.map((g) => ({
          leitos: g.leitos,
          dia: g.dia.map(paraSalvar),
          noite: g.noite.map(paraSalvar),
        })),
        leitosIndividuais,
        atualizadoEm: new Date().toISOString(),
        atualizadoPor: perfilNome,
      };
      await setDoc(doc(db, COLECAO_DESIGNACAO, dataISO), payload, { merge: true });
      setSalvoEm(payload.atualizadoEm);
      setAviso('Designação salva.');
    } catch (e) {
      setAviso('Falha ao salvar: ' + (e?.message || 'erro desconhecido'));
    } finally {
      setSalvando(false);
    }
  };

  if (!isOpen) return null;

  const renderTurno = (g, idx, numLeito, turno) => {
    const lista = dadosDoLeito(g, numLeito)[turno] || [];
    const ehDia = turno === 'dia';
    const reais = lista.filter((t) => t.id).length;
    return (
      <div>
        <p className={`text-[10px] font-bold uppercase mb-0.5 flex items-center gap-1 ${ehDia ? 'text-amber-600' : 'text-blue-700'}`}>
          {ehDia ? <Sun size={11} /> : <Moon size={11} />} {ehDia ? 'Dia' : 'Noite'}
          {reais > 1 && <span className="text-slate-400 font-black">· {reais}</span>}
        </p>
        <div className="space-y-1">
          {lista.map((tec, j) => (
            <div key={`${turno}-${numLeito}-${j}-${tec.id || 'novo'}`} className="flex items-center gap-1">
              <select
                value={tec.id || ''}
                disabled={!podeEditar}
                onChange={(e) => alterarTecnico(idx, numLeito, turno, j, e.target.value)}
                className="flex-1 min-w-0 p-1.5 rounded-lg border border-slate-300 bg-white text-[11px] font-bold text-slate-700 outline-none focus:border-indigo-500 disabled:bg-slate-100 disabled:text-slate-500"
              >
                <option value="">— vazio —</option>
                {tec.id && !listaTecnicos.some((t) => t.id === tec.id) && (
                  <option value={tec.id}>{tec.nome}</option>
                )}
                {listaTecnicos.map((t) => (
                  <option key={t.id} value={t.id}>{t.nome}</option>
                ))}
              </select>
              {podeEditar && lista.length > 1 && (
                <button
                  type="button"
                  onClick={() => removerTecnico(idx, numLeito, turno, j)}
                  className="p-1 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition-colors shrink-0"
                  title="Remover deste turno"
                >
                  <Minus size={12} />
                </button>
              )}
            </div>
          ))}
          {podeEditar && (
            <button
              type="button"
              onClick={() => adicionarTecnico(idx, numLeito, turno)}
              className="w-full py-1 text-[10px] font-bold text-slate-500 hover:text-indigo-700 hover:bg-indigo-50 rounded-lg border border-dashed border-slate-300 flex items-center justify-center gap-1 transition-colors"
            >
              <Plus size={11} /> adicionar técnico
            </button>
          )}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-slate-900/60 backdrop-blur-sm p-2 sm:p-4">
      <div className="bg-white w-full max-w-3xl rounded-2xl shadow-2xl overflow-hidden flex flex-col max-h-[92vh]">

        {/* CABEÇALHO */}
        <div className="bg-gradient-to-r from-indigo-700 to-violet-700 p-4 text-white flex justify-between items-center shrink-0">
          <div className="flex items-center gap-2">
            <BedDouble size={22} />
            <div>
              <h2 className="text-base font-black tracking-wide leading-tight">Designar Leitos</h2>
              <p className="text-[10px] text-indigo-100 font-bold uppercase tracking-wider">
                Distribuição diária dos técnicos de enfermagem
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            {!podeEditar && (
              <span
                className="text-[10px] font-black bg-white/20 px-2 py-1 rounded flex items-center gap-1 uppercase"
                title={acharPerfilNaMatriz(userProfile) || 'perfil não identificado'}
              >
                <Lock size={11} /> {acharPerfilNaMatriz(userProfile) || 'Somente leitura'}
              </span>
            )}
            <button onClick={onClose} className="p-1 hover:bg-white/20 rounded-lg transition-colors">
              <X size={22} />
            </button>
          </div>
        </div>

        {/* FERRAMENTAS */}
        <div className="p-3 bg-slate-50 border-b border-slate-200 shrink-0">
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Data</label>
              <input
                type="date"
                value={dataISO}
                disabled={!podeEditar}
                onChange={(e) => setDataISO(e.target.value)}
                className="w-full p-2 border border-slate-300 rounded-lg text-xs font-bold outline-none focus:border-indigo-500 disabled:bg-slate-100"
              />
              <p className="text-[10px] font-bold text-slate-400 mt-0.5">{formatarBR(dataISO)}</p>
            </div>
            <div>
              <label className="block text-[10px] font-bold text-slate-500 uppercase mb-1">Leitos</label>
              <input
                type="number"
                min={1}
                max={60}
                value={leitosQtd}
                disabled={!podeEditar}
                onChange={(e) => setLeitosQtd(e.target.value)}
                className="w-full p-2 border border-slate-300 rounded-lg text-xs font-bold outline-none focus:border-indigo-500 disabled:bg-slate-100"
              />
              <p className="text-[10px] font-bold text-slate-400 mt-0.5">{LEITOS_POR_GRUPO} por grupo</p>
            </div>
            <div className="flex flex-col justify-end">
              <label className="flex items-center gap-1.5 text-[10px] font-bold text-slate-600 mb-1 cursor-pointer">
                <input
                  type="checkbox"
                  checked={soConfirmados}
                  onChange={(e) => setSoConfirmados(e.target.checked)}
                  className="w-3.5 h-3.5 rounded"
                />
                Só confirmados
              </label>
              <p className="text-[10px] font-bold text-slate-400">
                D: {contagem.D} · N: {contagem.N} · DN: {contagem.DN}
                {excluidosNoDia > 0 && (
                  <span className="text-red-500"> · {excluidosNoDia} excluído(s) ignorado(s)</span>
                )}
              </p>
            </div>
            <div className="flex items-end">
              <button
                type="button"
                onClick={randomizar}
                disabled={!podeEditar || carregando}
                className="w-full py-2 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-black rounded-lg text-xs uppercase tracking-wide flex items-center justify-center gap-1 transition-colors"
              >
                <Shuffle size={14} /> Sortear
              </button>
            </div>
          </div>
        </div>

        {/* CORPO */}
        <div className="p-3 overflow-y-auto space-y-2 bg-white">
          {carregando && (
            <div className="flex items-center justify-center gap-2 py-8 text-slate-500 text-sm font-bold">
              <Loader2 size={18} className="animate-spin" /> Lendo a escala…
            </div>
          )}

          {!carregando && erro && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-xs font-bold text-red-700 flex items-start gap-2">
              <AlertTriangle size={15} className="mt-0.5 shrink-0" /> {erro}
            </div>
          )}

          {!carregando && !erro && grupos.length === 0 && (
            <div className="text-center py-8 text-slate-400">
              <Users size={36} className="mx-auto mb-2 opacity-40" />
              <p className="font-bold text-sm">Nenhuma designação para {formatarBR(dataISO)}.</p>
              <p className="text-xs mt-1">Toque em <b>Sortear</b> para gerar automaticamente.</p>
            </div>
          )}

          {!carregando && grupos.flatMap((g, idx) =>
            (g.leitos || []).map((numLeito) => (
              <div key={`${idx}-${numLeito}`} className="border border-slate-200 rounded-xl overflow-hidden">
                <div className="bg-slate-100 px-3 py-1.5 flex justify-between items-center">
                  <span className="text-[11px] font-black text-slate-700 uppercase tracking-wide">
                    Leito {numLeito}
                  </span>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 p-2">
                  {renderTurno(g, idx, numLeito, 'dia')}
                  {renderTurno(g, idx, numLeito, 'noite')}
                </div>
              </div>
            ))
          )}

          {aviso && (
            <div className={`rounded-lg p-2 text-[11px] font-bold flex items-start gap-1.5 ${
              /salva|distribuídos/i.test(aviso)
                ? 'bg-emerald-50 border border-emerald-200 text-emerald-700'
                : 'bg-amber-50 border border-amber-200 text-amber-800'
            }`}>
              {/salva|distribuídos/i.test(aviso)
                ? <CheckCircle2 size={13} className="mt-0.5 shrink-0" />
                : <AlertTriangle size={13} className="mt-0.5 shrink-0" />}
              {aviso}
            </div>
          )}
        </div>

        {/* RODAPÉ */}
        <div className="p-3 bg-white border-t border-slate-200 shrink-0 space-y-1.5">
          {salvoEm && (
            <p className="text-[10px] font-bold text-slate-400 text-center">
              Última gravação: {new Date(salvoEm).toLocaleString('pt-BR')}
            </p>
          )}
          <div className="flex gap-2">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2.5 bg-slate-200 hover:bg-slate-300 text-slate-700 font-bold rounded-xl text-xs uppercase"
            >
              Fechar
            </button>
            {podeEditar && (
              <button
                type="button"
                onClick={salvar}
                disabled={salvando || !grupos.length}
                className="flex-1 py-2.5 bg-indigo-600 hover:bg-indigo-700 disabled:bg-slate-300 text-white font-black rounded-xl text-xs uppercase tracking-wider flex items-center justify-center gap-1.5 transition-colors"
              >
                {salvando ? <><Loader2 size={14} className="animate-spin" /> Salvando…</> : <><Save size={14} /> Salvar designação</>}
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};

export default ModalDesignarLeitos;