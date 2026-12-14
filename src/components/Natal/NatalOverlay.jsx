import React, { useEffect, useRef } from 'react';

const prefereMenosMovimento = () =>
  typeof window !== 'undefined' &&
  window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true;

/**
 * Neve decorativa em tela cheia.
 * - pointer-events-none: nunca bloqueia clique
 * - maskImage: neve "cheia" no topo, desaparece na metade de baixo
 */
export default function NatalOverlay({ zIndex = 70, densidade = 18000 }) {
  const canvasRef = useRef(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas || prefereMenosMovimento()) return;

    const ctx = canvas.getContext('2d');
    let raf = 0, largura = 0, altura = 0, flocos = [], ativo = true;

    const medir = () => {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      largura = window.innerWidth;
      altura = window.innerHeight;
      canvas.width = Math.round(largura * dpr);
      canvas.height = Math.round(altura * dpr);
      canvas.style.width = `${largura}px`;
      canvas.style.height = `${altura}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

      const qtd = Math.max(18, Math.min(140, Math.round((largura * altura) / densidade)));
      flocos = Array.from({ length: qtd }, () => ({
        x: Math.random() * largura,
        y: Math.random() * altura,
        r: 0.8 + Math.random() * 2.2,
        vy: 12 + Math.random() * 34,
        vx: -10 + Math.random() * 20,
        fase: Math.random() * Math.PI * 2,
        op: 0.35 + Math.random() * 0.5
      }));
    };

    medir();
    let ultimo = performance.now();

    const desenhar = (agora) => {
      if (!ativo) return;
      const dt = Math.min((agora - ultimo) / 1000, 0.05);
      ultimo = agora;

      if (!document.hidden) {
        ctx.clearRect(0, 0, largura, altura);
        ctx.fillStyle = '#ffffff';
        for (const f of flocos) {
          f.y += f.vy * dt;
          f.x += (f.vx + Math.sin(agora / 1400 + f.fase) * 12) * dt;
          if (f.y - f.r > altura) { f.y = -f.r * 2; f.x = Math.random() * largura; }
          if (f.x < -f.r) f.x = largura + f.r;
          if (f.x > largura + f.r) f.x = -f.r;
          ctx.globalAlpha = f.op;
          ctx.beginPath();
          ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
          ctx.fill();
        }
        ctx.globalAlpha = 1;
      }
      raf = requestAnimationFrame(desenhar);
    };

    raf = requestAnimationFrame(desenhar);
    window.addEventListener('resize', medir);

    return () => {
      ativo = false;
      cancelAnimationFrame(raf);
      window.removeEventListener('resize', medir);
    };
  }, [densidade]);

  const mascara = 'linear-gradient(to bottom, #000 0%, #000 45%, transparent 85%)';

  return (
    <canvas
      ref={canvasRef}
      aria-hidden="true"
      style={{
        position: 'fixed',
        inset: 0,
        zIndex,
        pointerEvents: 'none',
        maskImage: mascara,
        WebkitMaskImage: mascara
      }}
    />
  );
}