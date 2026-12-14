import React, { useId } from 'react';

/**
 * Logo com gorro de Natal no CANTO SUPERIOR DIREITO da imagem.
 * O arquivo da logo não é alterado — o gorro é um SVG sobreposto.
 * Use SEMPRE no lugar do <img> do logo, nunca no <div> das letras.
 */
export default function LogoNatal({
  src,
  alt = 'Logo',
  size = 64,
  className = '',
  girar = 18,
  escala = 0.6,
  offsetX = 34,
  offsetY = -42,
  onError
}) {
  const gid = `gorroNatal-${useId().replace(/:/g, '')}`;

  return (
    <span
      className={`relative inline-flex shrink-0 ${className}`}
      style={{ width: size, height: size }}
    >
      <img
        src={src}
        alt={alt}
        className="w-full h-full object-contain"
        draggable={false}
        onError={onError}
      />

      <svg
        viewBox="0 0 100 92"
        aria-hidden="true"
        style={{
          position: 'absolute',
          right: 0,
          top: 0,
          width: size * escala,
          transform: `translate(${offsetX}%, ${offsetY}%) rotate(${girar}deg)`,
          transformOrigin: 'bottom left',
          filter: 'drop-shadow(0 2px 3px rgba(0,0,0,0.28))',
          pointerEvents: 'none'
        }}
      >
        <defs>
          <linearGradient id={gid} x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#e63946" />
            <stop offset="100%" stopColor="#b21e2e" />
          </linearGradient>
        </defs>

        {/* corpo do gorro */}
        <path
          d="M88 80 C88 44 76 22 54 22 C36 22 24 32 12 26 C22 38 28 56 28 80 Z"
          fill={`url(#${gid})`}
        />
        {/* sombra interna (volume) */}
        <path
          d="M28 80 C28 56 22 38 12 26 C18 40 22 58 22 80 Z"
          fill="#8f1724"
          opacity="0.45"
        />
        {/* barra branca */}
        <rect x="16" y="70" width="80" height="16" rx="8" fill="#ffffff" />
        <rect
          x="16" y="70" width="80" height="16" rx="8"
          fill="none" stroke="#e2e8f0" strokeWidth="1"
        />
        {/* pompom */}
        <circle cx="14" cy="24" r="12" fill="#ffffff" />
        <circle cx="14" cy="24" r="12" fill="none" stroke="#e2e8f0" strokeWidth="1" />
      </svg>
    </span>
  );
}