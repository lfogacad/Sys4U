import { useEffect, useRef } from 'react';

// Chave onde fica o timestamp do último momento de atividade
const STORAGE_KEY = 'sys4u_last_activity';
// Chave onde fica o timestamp do LOGIN (base da expiração absoluta)
const LOGIN_KEY = 'sys4u_login_at';
// Chave de controle do aviso de 5 min (evita reabrir o alerta em loop)
const WARNED_KEY = 'sys4u_warned_3h';

// ── Memória de MÓDULO (não vai para o localStorage) ──────────────
// Serve para não deslogar o usuário na corrida em que o onAuthStateChanged
// dispara ANTES do markLogin(). Como não é persistida, ao reabrir o app
// (página nova) o valor é 0 — e a checagem de sessão vencida roda na hora.
let ultimoLoginEm = 0;
let loginEmAndamentoAte = 0;
const JANELA_LOGIN_MS = 15000;

// Chamar no INÍCIO do handleLogin, antes do signInWithEmailAndPassword.
export const marcarLoginIniciado = () => {
  loginEmAndamentoAte = Date.now() + JANELA_LOGIN_MS;
};

const emFluxoDeLogin = () => {
  const agora = Date.now();
  if (loginEmAndamentoAte && agora < loginEmAndamentoAte) return true;
  if (ultimoLoginEm && agora - ultimoLoginEm < JANELA_LOGIN_MS) return true;
  return false;
};

// Atualiza o "último momento de atividade"
export const touchActivity = () => {
  try {
    localStorage.setItem(STORAGE_KEY, String(Date.now()));
  } catch (e) { /* modo privado — ignora */ }
};

// Registra o momento do login (chamar logo após autenticar com sucesso)
export const markLogin = () => {
  try {
    const agora = Date.now();
    localStorage.setItem(LOGIN_KEY, String(agora));
    localStorage.setItem(STORAGE_KEY, String(agora));
    localStorage.removeItem(WARNED_KEY);
    ultimoLoginEm = agora;
    loginEmAndamentoAte = 0;
  } catch (e) { /* ignora */ }
};

// Limpa os marcadores de sessão (chamar no logout)
export const clearSession = () => {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(LOGIN_KEY);
    localStorage.removeItem(WARNED_KEY);
  } catch (e) { /* ignora */ }
  // Reseta a janela de login em memória. Sem isto, um login NEGADO (catraca)
  // deixaria emFluxoDeLogin() verdadeiro por até 15s e suprimiria a checagem
  // imediata de um próximo login legítimo.
  loginEmAndamentoAte = 0;
};

// Retorna true se a sessão está expirada por inatividade.
// Proteção anti-loop: loginAt = 0 (sem registro) NUNCA é tratado como
// sessão expirada — é primeiro acesso neste dispositivo, então registra
// o login agora e considera válido. Sem isso, o usuário é deslogado
// imediatamente após entrar (o onAuthStateChanged dispara antes do markLogin
// do handleLogin, lendo o login_at antigo da sessão anterior).
export const isSessionExpired = (timeoutMs) => {
  try {
    // 1) Sem registro de atividade → sessão nova, registra e NÃO desloga
    const last = parseInt(localStorage.getItem(STORAGE_KEY) || '0', 10);
    if (!last) {
      markLogin();
      return false;
    }

    // 2) Sem registro de login → sessão nova, registra e NÃO desloga
    const loginAt = getLoginAt();
    if (!loginAt) {
      markLogin();
      return false;
    }

    // 3) Login_at no FUTURO (relógio do dispositivo atrasado/ajustado) →
    //    não desloga; o relógio vai alcançar naturalmente
    if (loginAt > Date.now()) {
      markLogin();
      return false;
    }

    // 4) Verificação normal de inatividade
    return Date.now() - last > timeoutMs;
  } catch (e) {
    return false; // localStorage indisponível → não desloga por falha técnica
  }
};

// Timestamp do login (0 se não registrado)
export const getLoginAt = () => {
  try {
    return parseInt(localStorage.getItem(LOGIN_KEY) || '0', 10);
  } catch (e) {
    return 0;
  }
};

// Quanto falta para o limite absoluto (ms). Negativo = já passou.
export const msRestantesAbsoluto = (absTimeoutMs) => {
  const loginAt = getLoginAt();
  if (!loginAt) return Infinity;
  return (loginAt + absTimeoutMs) - Date.now();
};

// Reinicia APENAS o relógio absoluto (usuário pediu "continuar" no aviso)
export const renovarSessaoAbsoluta = () => {
  try {
    localStorage.setItem(LOGIN_KEY, String(Date.now()));
    localStorage.removeItem(WARNED_KEY);
  } catch (e) { /* ignora */ }
};

/**
 * useIdleLogout
 * @param {Function} onLogout          callback de logout
 * @param {boolean}  enabled           ativa/desativa o hook
 * @param {number}   timeoutMs         inatividade até deslogar (padrão 2h)
 * @param {Object}   options
 * @param {number}   options.checkIntervalMs     intervalo de checagem (padrão 60s)
 * @param {number}   options.absoluteTimeoutMs   logout absoluto (padrão 3h)
 * @param {number}   options.warnBeforeMs        aviso prévio (padrão 5min)
 * @param {Function} options.onWarn              callback do aviso
 */
const useIdleLogout = (
  onLogout,
  enabled = true,
  timeoutMs = 2 * 60 * 60 * 1000,
  options = {}
) => {
  const {
    checkIntervalMs = 60 * 1000,
    absoluteTimeoutMs = 3 * 60 * 60 * 1000,
    warnBeforeMs = 5 * 60 * 1000,
    onWarn = null
  } = options;

  const onLogoutRef = useRef(onLogout);
  onLogoutRef.current = onLogout;

  const onWarnRef = useRef(onWarn);
  onWarnRef.current = onWarn;

  // Evita disparar o logout mais de uma vez
  const disparadoRef = useRef(false);

  useEffect(() => {
    if (!enabled) return;

    // Reseta SEMPRE que o efeito monta — inclusive após retorno do background
    disparadoRef.current = false;

    // ---------- verificação central ----------
    // Tenta deslogar e, se falhar, rearma a flag para não travar a sessão.
    const executarLogout = async (motivo) => {
      if (disparadoRef.current) return;
      disparadoRef.current = true;
      try {
        await onLogoutRef.current(motivo);
      } catch (e) {
        // Falhou (rede, signOut travado). Rearma para tentar de novo
        // na próxima checagem, em vez de deixar a sessão presa.
        console.error('[SYS4U] Falha ao deslogar, será retentado:', e);
        disparadoRef.current = false;
      }
    };

    const verificar = () => {
      if (disparadoRef.current) return;

      const restanteAbs = msRestantesAbsoluto(absoluteTimeoutMs);

      // 1) Expiração absoluta
      if (restanteAbs <= 0) {
        executarLogout('absoluto');
        return;
      }

      // 2) Aviso prévio (só se ainda há tempo)
      if (restanteAbs > 0 && restanteAbs <= warnBeforeMs) {
        let jaAvisou = false;
        try {
          jaAvisou = localStorage.getItem(WARNED_KEY) === String(getLoginAt());
        } catch (e) { /* ignora */ }

        if (!jaAvisou && onWarnRef.current) {
          try {
            localStorage.setItem(WARNED_KEY, String(getLoginAt()));
          } catch (e) { /* ignora */ }
          onWarnRef.current(Math.ceil(restanteAbs / 60000));
        }
      }

      // 3) Inatividade
      if (isSessionExpired(timeoutMs)) {
        executarLogout('inatividade');
      }
    };

    // ---------- timers ----------
    let idleTimer = null;

    const resetTimer = () => {
      touchActivity();
      if (idleTimer) clearTimeout(idleTimer);
      idleTimer = setTimeout(verificar, timeoutMs);
    };

    const events = ['mousemove', 'mousedown', 'keydown', 'click', 'scroll', 'touchstart'];

    events.forEach(ev =>
      window.addEventListener(ev, resetTimer, { passive: true })
    );
    // 🚨 CHECAGEM IMEDIATA NA MONTAGEM (substitui a carência de 5s).
    // Roda ANTES do resetTimer(): resetTimer() chama touchActivity(), que
    // gravaria "atividade agora" e mascararia a sessão já vencida — era
    // por isso que ao reabrir o app só o limite absoluto deslogava.
    // Só é pulada quando há um login acontecendo NESTA página.
    if (!emFluxoDeLogin()) verificar();

    // Se a sessão estava vencida, o timer de inatividade não é rearmado.
    if (!disparadoRef.current) resetTimer();

    // ---------- retorno ao app (crucial no mobile) ----------
    const aoVoltar = () => {
      if (document.visibilityState === 'visible') verificar();
    };

    const aoGanharFoco = () => verificar();

    // O bfcache restaura a página com o React intacto. Sempre revalidar.
    const aoPageshow = (ev) => {
      if (ev.persisted) disparadoRef.current = false; // sessão restaurada, permite nova tentativa
      verificar();
    };

    document.addEventListener('visibilitychange', aoVoltar);
    window.addEventListener('focus', aoGanharFoco);
    window.addEventListener('pageshow', aoPageshow);

    // Checagem periódica. Roda mesmo com a aba oculta — no mobile os timers
    // longos são pausados em background, então também usamos um intervalo
    // curto (checkIntervalMs) para garantir que ao menos um disparo ocorra.
    const intervalo = setInterval(() => {
      verificar();   // sem a guarda de visibilityState
    }, checkIntervalMs);

    return () => {
      events.forEach(ev => window.removeEventListener(ev, resetTimer));
      document.removeEventListener('visibilitychange', aoVoltar);
      window.removeEventListener('focus', aoGanharFoco);
      window.removeEventListener('pageshow', aoPageshow);
      if (idleTimer) clearTimeout(idleTimer);
      clearInterval(intervalo);
    };
  }, [enabled, timeoutMs, checkIntervalMs, absoluteTimeoutMs, warnBeforeMs]);
};

export default useIdleLogout;