import { doc, getDoc } from 'firebase/firestore';
import { db } from '../config/firebase'; 

// A "Lista VIP" da UTI
const PERFIS_EXCECAO = [
  "RT Médico",
  "Nefrologista",
  "Gerente de Enfermagem",
  "RT da Fisioterapia",
  "CCIH UTI",
  "CCIH Geral",
  "Diretor Administrativo",
  "Desenvolvedor",
  "Nutricionista",
];

// =========================================================================
// PERFIL → LISTA DE ESCALAS QUE ESSE PERFIL PODE OCUPAR
// Um perfil pode estar escalado em mais de uma profissão: o mesmo técnico de
// enfermagem cobre plantão regular (tec-enfermagem) e hemodiálise
// (tec-hemodialise). A catraca precisa consultar TODAS as escalas do perfil,
// senão o plantão de HD fica invisível para quem tem perfil de enfermagem.
// Os slugs batem com o CATEGORIA_SLUGS do ImportadorEscala.
// =========================================================================
const PERFIL_SLUGS = {
  'Médico': ['medico'],
  'Médico Plantonista': ['medico'],
  'Enfermeiro': ['enfermeiro'],
  'Téc. em Enf.': ['tec-enfermagem', 'tec-hemodialise'],
  'Téc. Enfermagem': ['tec-enfermagem', 'tec-hemodialise'],
  'Téc. Hemodiálise': ['tec-hemodialise', 'tec-enfermagem'],
  'Fisioterapeuta': ['fisioterapeuta'],
  'Fonoaudiólogo': ['fonoaudiologo'],
  'Nutricionista': ['nutricionista'],
  'Psicólogo': ['psicologo'],
  'Motorista': ['motorista'],
  'Recepção': ['recepcao'],
  'Central de Nutrição': ['central-nutricao'],
  'Administrativo': ['administrativo'],
  'Farmácia': ['farmacia'],
};

// Chave tolerante: acha o perfil mesmo com acento, ponto ou caixa diferente,
// para não depender de o texto em `usuarios.perfil` ser idêntico ao daqui.
const chavePerfil = (v) => String(v ?? '')
  .toUpperCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
  .replace(/[^A-Z0-9 ]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

const PERFIL_INDEX = Object.fromEntries(
  Object.entries(PERFIL_SLUGS).map(([perfil, slugs]) => [chavePerfil(perfil), slugs])
);

const resolverSlugsDoPerfil = (perfil) =>
  PERFIL_SLUGS[perfil] || PERFIL_INDEX[chavePerfil(perfil)] || null;

// Helper: Calcula a janela de acesso (-1h antes, +1h depois) com base na sigla
const verificarJanelaDeTempo = (dataPlantao, sigla, dataHoraAtual) => {
  // Tabela Cronológica Oficial da UTI
  const regras = {
    'D':  { startH: 6,  endH: 20, daysAdd: 0 }, // Plantão Dia (07h-19h): Acesso 06h às 20h
    'N':  { startH: 18, endH: 8,  daysAdd: 1 }, // Plantão Noite (19h-07h): Acesso 18h às 08h do dia seguinte
    'DN': { startH: 6,  endH: 8,  daysAdd: 1 }, // Plantão 24h (07h-07h): Acesso 06h às 08h do dia seguinte
    'M':  { startH: 6,  endH: 14, daysAdd: 0 }, // Manhã (07h-13h): Acesso 06h às 14h
    'T':  { startH: 12, endH: 20, daysAdd: 0 }, // Tarde (13h-19h): Acesso 12h às 20h
    'V':  { startH: 6,  endH: 14, daysAdd: 0 }  // Visita (07h-13h): Acesso 06h às 14h
  };

  const regra = regras[sigla];
  if (!regra) return true; // Failsafe para caso a coordenação crie uma sigla nova não mapeada

  const [ano, mes, dia] = dataPlantao.split('-').map(Number);
  
  // O JavaScript gerencia automaticamente viradas de mês/ano ao somar dias
  const inicioAcesso = new Date(ano, mes - 1, dia, regra.startH, 0, 0);
  const fimAcesso = new Date(ano, mes - 1, dia + regra.daysAdd, regra.endH, 0, 0);

  return dataHoraAtual >= inicioAcesso && dataHoraAtual <= fimAcesso;
};

// =========================================================================
// NORMALIZAÇÃO E MATCH DE IDENTIDADE — SOMENTE UID E NOME
// =========================================================================
const normalizarNome = (v) => String(v ?? '')
  .toUpperCase()
  .normalize('NFD').replace(/[\u0300-\u036f]/g, '')            // remove acentos
  .replace(/\[(EXTRA|FALTOU|ATESTADO|FERIAS|FÉRIAS|LICENCA|LICENÇA|SUBSTITUTO)\]/gi, ' ')
  .replace(/\b(DR|DRA|ENF|ENFA|TEC|TECN|FT|FISIO|PROF|SR|SRA)\.?\b/g, ' ')
  // ⚠️ O importador COLA a matrícula no nome ("LUCIANO FOGAÇA DIAS 108278").
  // Esta linha é o que faz o nome casar: remove dígitos e pontuação.
  .replace(/[^A-Z ]/g, ' ')
  .replace(/\s+/g, ' ')
  .trim();

// Match de nome SEGURO: exige igualdade ou o nome menor inteiro como bloco de
// palavras (mín. 2 tokens). Sem o includes() bidirecional antigo, que deixava
// "SILVA" casar com "JOAO DA SILVA".
const nomesCorrespondem = (a, b) => {
  if (!a || !b) return false;
  if (a === b) return true;
  const menor = a.length <= b.length ? a : b;
  const maior = a.length <= b.length ? b : a;
  if (menor.split(' ').filter(Boolean).length < 2) return false;
  const escapado = menor.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(`\\b${escapado}\\b`).test(maior);
};

// Data ISO (AAAA-MM-DD) → DD/MM/AAAA
const dataParaExibicao = (iso) => {
  const s = String(iso ?? '').slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}$/.test(s) ? s.split('-').reverse().join('/') : s;
};

// =========================================================================
// IDENTIDADE FORTE: MATRÍCULA + NOME COM TOLERÂNCIA DE GRAFIA
// O importador cola a matrícula no fim do nome ("JOSE CARLOS INACIO TEXEIRA
// 17267"). Ela sobrevive a erro de digitação do nome — é a chave determinística.
// =========================================================================
const extrairMatriculaDeNome = (v) => {
  const m = String(v ?? '').match(/(\d{3,})\s*$/);
  return m ? m[1] : '';
};

const normalizarMatricula = (v) =>
  String(v ?? '').replace(/\D/g, '').replace(/^0+/, '');

const PARTICULAS = new Set(['DE', 'DA', 'DO', 'DAS', 'DOS', 'E']);

const tokensNome = (nomeNormalizado) =>
  String(nomeNormalizado || '').split(' ').filter(t => t && !PARTICULAS.has(t));

// Distância de edição — sem dependência externa
const distanciaEdicao = (a, b) => {
  if (a === b) return 0;
  const m = a.length, n = b.length;
  if (!m) return n;
  if (!n) return m;
  let anterior = Array.from({ length: n + 1 }, (_, i) => i);
  for (let i = 1; i <= m; i++) {
    const atual = [i];
    for (let j = 1; j <= n; j++) {
      const custo = a[i - 1] === b[j - 1] ? 0 : 1;
      atual[j] = Math.min(anterior[j] + 1, atual[j - 1] + 1, anterior[j - 1] + custo);
    }
    anterior = atual;
  }
  return anterior[n];
};

// Token equivalente tolerando erro do Excel:
// TEXEIRA × TEIXEIRA (1 letra) · INACIO × INÁCIO (acento já normalizado)
const tokensEquivalentes = (a, b) => {
  if (a === b) return true;
  const menor = Math.min(a.length, b.length);
  if (menor <= 3) return false;          // iniciais/siglas exigem exatidão
  const dist = distanciaEdicao(a, b);
  return menor >= 8 ? dist <= 2 : dist <= 1;
};

// Nome compatível: TODOS os tokens do nome menor têm correspondente no maior,
// ignorando partículas (DE/DA/DO...) e tolerando 1–2 letras de erro.
const nomesCompativeis = (a, b) => {
  const ta = tokensNome(a), tb = tokensNome(b);
  if (!ta.length || !tb.length) return false;
  const [curto, longo] = ta.length <= tb.length ? [ta, tb] : [tb, ta];
  const usados = new Set();
  for (const t of curto) {
    const idx = longo.findIndex((u, i) => !usados.has(i) && tokensEquivalentes(t, u));
    if (idx === -1) return false;
    usados.add(idx);
  }
  return true;
};

// Quanto dois nomes se parecem (0 a 1) — usado só no diagnóstico da mensagem
const pontuacaoNome = (a, b) => {
  const ta = tokensNome(a), tb = tokensNome(b);
  if (!ta.length || !tb.length) return 0;
  const acertos = ta.filter(t => tb.some(u => tokensEquivalentes(t, u))).length;
  return acertos / Math.max(ta.length, tb.length);
};

export const verificarCatraca = async (userProfile) => {
  if (!userProfile || !userProfile.nome) {
    return { liberado: false, motivo: "Perfil incompleto. Entre em contato com a administração." };
  }

  // 1º FILTRO: Exceções da Gestão / Consultores
  if (PERFIS_EXCECAO.includes(userProfile.perfil)) {
    return { liberado: true, motivo: `Acesso liberado (Exceção: ${userProfile.perfil})` };
  }

  const now = new Date();

  // Determina a profissão (slug) do usuário a partir do perfil
  const slugsUsuario = resolverSlugsDoPerfil(userProfile.perfil);
  if (!slugsUsuario || slugsUsuario.length === 0) {
    return { liberado: false, motivo: "Profissão não reconhecida no cadastro. Entre em contato com a administração." };
  }

  // Meses a consultar: mês atual + mês anterior (plantões N/DN cruzam meia-noite)
  const hoje = new Date(now);
  const ontem = new Date(now);
  ontem.setDate(ontem.getDate() - 1);

  const formatarData = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  const formatarAnoMes = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;

  const dataHojeStr = formatarData(hoje);
  const dataOntemStr = formatarData(ontem);
  const anoMesHoje = formatarAnoMes(hoje);
  const anoMesOntem = formatarAnoMes(ontem);
  const mesRefs = [...new Set([anoMesHoje, anoMesOntem])]; // dedupe se for o mesmo mês

  let plantonistaEncontradoEJanelaAtiva = false;
  let turnosAchados = [];

  const uidUsuario = userProfile.uid || null;
  const nomeBanco  = normalizarNome(userProfile.nome);
  // Matrícula do usuário: campo próprio (preferencial) ou colada no nome.
  // `usuarios.vinculos` é array de STRINGS ("UTI Adulto"), então não tem
  // matrícula por vínculo — o topo do documento é a fonte.
  const matriculasUsuario = [...new Set([
    normalizarMatricula(userProfile.matricula),
    normalizarMatricula(extrairMatriculaDeNome(userProfile.nome)),
  ].filter(Boolean))];

  // Nomes vistos nos plantões de hoje/ontem — usados no diagnóstico da negativa
  const nomesNaEscala = new Set();
  const divergenciasIdentidade = [];

  // Monta todas as combinações escala × mês. Ex.: técnico de enfermagem em
  // novembro → tec-enfermagem/2026-11, tec-enfermagem/2026-10,
  // tec-hemodialise/2026-11, tec-hemodialise/2026-10. Basta UM turno válido
  // em qualquer par para liberar a entrada.
  const alvos = [];
  slugsUsuario.forEach((slug) => {
    mesRefs.forEach((anoMes) => alvos.push({ slug, anoMes }));
  });

  try {
    for (const { slug, anoMes } of alvos) {
      const mesRef = doc(db, "escalas", slug, "meses", anoMes);
      const snap = await getDoc(mesRef);
      if (!snap.exists()) continue; // profissão/mês ainda não importado

      const dias = snap.data().dias || {};

      // Percorre todos os dias do mês
      Object.entries(dias).forEach(([dia, turnosDoDia]) => {
        Object.values(turnosDoDia || {}).forEach((turno) => {
          if (!turno || !turno.sigla) return;
          // padStart evita "2026-11-1" (não casa com "2026-11-01")
          const dataTurno = turno.data || `${anoMes}-${String(dia).padStart(2, '0')}`;

          // Considera apenas ONTEM e HOJE (mesmo critério da versão antiga)
          if (dataTurno !== dataHojeStr && dataTurno !== dataOntemStr) return;

          const nomeTurnoBruto = String(turno.nome || '');
          if (nomeTurnoBruto) nomesNaEscala.add(nomeTurnoBruto);

          // Cascata de identidade: UID → MATRÍCULA → NOME exato → NOME tolerante
          let corresponde = false;

          // 1) UID — chave absoluta, quando preenchido no slot
          if (uidUsuario && turno.uid && String(turno.uid) === String(uidUsuario)) {
            corresponde = true;
          }

          // 2) MATRÍCULA — imune a erro de grafia do nome (TEXEIRA × TEIXEIRA).
          //    Exige nomes minimamente compatíveis: matrícula sozinha não libera
          //    acesso, para o caso de matrícula repetida em outro cadastro.
          if (!corresponde && matriculasUsuario.length && nomeTurnoBruto) {
            const matTurno = normalizarMatricula(extrairMatriculaDeNome(nomeTurnoBruto));
            if (matTurno && matriculasUsuario.includes(matTurno)) {
              const nomeTurnoNorm = normalizarNome(nomeTurnoBruto);
              const nomeBate = nomesCorrespondem(nomeBanco, nomeTurnoNorm)
                || nomesCompativeis(nomeBanco, nomeTurnoNorm);
              if (nomeBate) {
                corresponde = true;
              } else if (!divergenciasIdentidade.length) {
                divergenciasIdentidade.push(
                  `matrícula ${matTurno} está na escala como "${nomeTurnoBruto}", ` +
                  `mas seu cadastro é "${userProfile.nome}"`
                );
              }
            }
          }

          // 3) NOME exato normalizado → 4) NOME com tolerância (DE/DA, 1–2 letras)
          if (!corresponde && nomeTurnoBruto) {
            const nomeTurnoNorm = normalizarNome(nomeTurnoBruto);
            if (nomesCorrespondem(nomeBanco, nomeTurnoNorm)) {
              corresponde = true;
            } else if (nomesCompativeis(nomeBanco, nomeTurnoNorm)) {
              corresponde = true;
            }
          }

          if (!corresponde) return;

          if (verificarJanelaDeTempo(dataTurno, turno.sigla, now)) {
            plantonistaEncontradoEJanelaAtiva = true;
          } else {
            turnosAchados.push(`${turno.sigla} (Data base: ${dataParaExibicao(dataTurno)})`);
          }
        });
      });
    }

    if (plantonistaEncontradoEJanelaAtiva) {
      return { liberado: true, motivo: "Acesso liberado: Profissional validado no horário de plantão." };
    } else if (turnosAchados.length > 0) {
      return { liberado: false, motivo: `Acesso Negado: Plantão detectado, porém fora da janela de tolerância (-1h a +1h). Turnos: ${turnosAchados.join(', ')}` };
    } else {
      // Matrícula encontrada, mas nome divergente
      if (divergenciasIdentidade.length > 0) {
        return {
          liberado: false,
          motivo: `Acesso Negado: encontramos sua matrícula na escala, porém com nome divergente — ${divergenciasIdentidade[0]}. Comunique a coordenação para corrigir o cadastro.`
        };
      }

      // Nome parecido na escala de hoje/ontem (provável erro de grafia)
      const sugestao = [...nomesNaEscala]
        .filter(Boolean)
        .map(bruto => ({ bruto, norm: normalizarNome(bruto) }))
        .filter(({ norm }) => norm && norm !== nomeBanco)
        .sort((a, b) => pontuacaoNome(nomeBanco, b.norm) - pontuacaoNome(nomeBanco, a.norm))[0];

      if (sugestao && pontuacaoNome(nomeBanco, sugestao.norm) >= 0.6) {
        return {
          liberado: false,
          motivo: `Acesso Negado: não encontramos seu plantão hoje. Existe na escala de hoje/ontem o nome "${sugestao.bruto}", parecido com o do seu cadastro (${userProfile.nome}). Provável divergência de grafia — comunique a coordenação.`
        };
      }

      return { liberado: false, motivo: "Acesso Negado: Você não possui plantão escalado ou ativo no momento." };
    }
  } catch (error) {
    console.error("Erro na catraca de acesso cronológica:", error);
    return { liberado: false, motivo: "Erro ao consultar a validação cronológica. Comunique a coordenação." };
  }
};