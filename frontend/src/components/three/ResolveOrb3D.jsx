import { useEffect, useState } from 'react';

/**
 * Friendly, human-like 3D-style waving robot mascot for Campus Resolve Ledger.
 * - Transparent background (works in both Light and Dark mode)
 * - Rounded white/silver helmet, glossy dark visor, glowing cyan eyes, soft smile
 * - Deep navy torso with circular CRL shield + checkmark badge
 * - One-time 1.6s greeting wave on initial mount, plus brief wave on hover/focus
 * - Static pose when prefers-reduced-motion: reduce is enabled
 */
function ResolveOrb3D({
  size = 'md',
  variant = 'badge',
  active = false,
  unavailable = false,
  waveKey = 0,
  className = '',
}) {
  const [waving, setWaving] = useState(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    return !reduced;
  });

  useEffect(() => {
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return undefined;

    const timer = setTimeout(() => setWaving(false), 1650);
    return () => clearTimeout(timer);
  }, [waveKey]);

  const px =
    variant === 'hero'
      ? 310
      : variant === 'standing'
      ? 76
      : size === 'lg'
      ? 68
      : size === 'sm'
      ? 40
      : 52;

  return (
    <span
      className={`crl-orb-flat crl-robot-mascot ${waving ? 'is-waving' : ''} ${
        active ? 'is-active' : ''
      } ${unavailable ? 'is-unavailable' : ''} ${className}`}
      style={{
        width: variant === 'hero' ? '100%' : `${px}px`,
        maxWidth: variant === 'hero' ? '320px' : `${px}px`,
        height: variant === 'hero' ? 'auto' : `${px}px`,
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        flexShrink: 0,
      }}
      onMouseEnter={() => {
        if (
          typeof window !== 'undefined' &&
          !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        ) {
          setWaving(true);
        }
      }}
      onAnimationEnd={() => setWaving(false)}
      aria-hidden="true"
    >
      <svg
        viewBox="0 0 220 230"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="crl-robot-svg"
      >
        <defs>
          <radialGradient id="crlHelmetGrad" cx="38%" cy="28%" r="68%">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="48%" stopColor="#E8EEF9" />
            <stop offset="82%" stopColor="#B8C5DF" />
            <stop offset="100%" stopColor="#8EA0C4" />
          </radialGradient>
          <linearGradient id="crlVisorGrad" x1="68" y1="54" x2="152" y2="112" gradientUnits="userSpaceOnUse">
            <stop offset="0%" stopColor="#1B2E56" />
            <stop offset="55%" stopColor="#0C1732" />
            <stop offset="100%" stopColor="#050914" />
          </linearGradient>
          <radialGradient id="crlBodyGrad" cx="38%" cy="28%" r="72%">
            <stop offset="0%" stopColor="#2B4485" />
            <stop offset="55%" stopColor="#132046" />
            <stop offset="100%" stopColor="#070D1F" />
          </radialGradient>
          <linearGradient id="crlArmGrad" x1="0" y1="0" x2="1" y2="1">
            <stop offset="0%" stopColor="#FFFFFF" />
            <stop offset="50%" stopColor="#DCE4F2" />
            <stop offset="100%" stopColor="#8E9EB8" />
          </linearGradient>
          <radialGradient id="crlCyanGlow" cx="45%" cy="40%" r="55%">
            <stop offset="0%" stopColor="#A5F3FC" />
            <stop offset="55%" stopColor="#22D3EE" />
            <stop offset="100%" stopColor="#0284C7" />
          </radialGradient>
          <filter id="crlEyeBloom" x="-40%" y="-40%" width="180%" height="180%">
            <feGaussianBlur stdDeviation="2.2" result="blur" />
            <feMerge>
              <feMergeNode in="blur" />
              <feMergeNode in="SourceGraphic" />
            </feMerge>
          </filter>
        </defs>

        {/* Ground shadow */}
        <ellipse cx="110" cy="216" rx="54" ry="8" fill="rgba(15, 23, 42, 0.22)" />

        {/* Relaxed left arm */}
        <g>
          <rect x="48" y="134" width="22" height="46" rx="11" transform="rotate(14 59 157)" fill="url(#crlArmGrad)" />
          <circle cx="52" cy="182" r="10" fill="#CBD5E1" />
        </g>

        {/* Waving right arm (separate group for one-time greeting wave) */}
        <g className="crl-robot-wave-arm">
          <rect x="150" y="96" width="22" height="48" rx="11" transform="rotate(28 161 120)" fill="url(#crlArmGrad)" />
          <circle cx="174" cy="96" r="11" fill="#E2E8F0" />
          <path d="M169 91C172 86 177 86 179 91" stroke="#38BDF8" strokeWidth="2.5" strokeLinecap="round" />
        </g>

        {/* Navy body */}
        <rect x="70" y="124" width="80" height="76" rx="28" fill="url(#crlBodyGrad)" stroke="rgba(148,163,184,0.38)" strokeWidth="2" />
        {/* Feet */}
        <rect x="78" y="192" width="24" height="18" rx="9" fill="#CBD5E1" />
        <rect x="118" y="192" width="24" height="18" rx="9" fill="#CBD5E1" />

        {/* Circular chest badge with CRL shield + checkmark */}
        <circle cx="110" cy="160" r="20" fill="#0F172A" stroke="#38BDF8" strokeWidth="2.2" />
        <path
          d="M110 147L120 151.5V159.5C120 165.8 115.6 171.2 110 173C104.4 171.2 100 165.8 100 159.5V151.5L110 147Z"
          fill="rgba(56, 189, 248, 0.18)"
          stroke="#38BDF8"
          strokeWidth="1.8"
          strokeLinejoin="round"
        />
        <path
          d="M105.5 160L108.8 163.3L115 156.5"
          stroke="#67E8F9"
          strokeWidth="2.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {/* Head / Helmet (slight friendly tilt) */}
        <g transform="rotate(-3 110 78)">
          {/* Antenna */}
          <line x1="110" y1="16" x2="110" y2="30" stroke="#94A3B8" strokeWidth="4" strokeLinecap="round" />
          <circle cx="110" cy="13" r="6" fill={unavailable ? '#94A3B8' : '#38BDF8'} />

          {/* Ear pods */}
          <rect x="44" y="64" width="14" height="30" rx="7" fill="#94A3B8" />
          <rect x="162" y="64" width="14" height="30" rx="7" fill="#94A3B8" />

          {/* Helmet shell */}
          <rect x="52" y="28" width="116" height="96" rx="44" fill="url(#crlHelmetGrad)" stroke="rgba(148,163,184,0.45)" strokeWidth="2" />

          {/* Glossy dark visor */}
          <rect x="65" y="48" width="90" height="60" rx="26" fill="url(#crlVisorGrad)" />
          <path d="M77 56C89 51 112 51 132 56" stroke="rgba(255,255,255,0.22)" strokeWidth="3" strokeLinecap="round" />

          {/* Glowing cyan oval eyes */}
          <g filter={unavailable ? undefined : 'url(#crlEyeBloom)'}>
            <ellipse cx="92" cy="75" rx="7.8" ry="10.8" fill={unavailable ? '#64748B' : 'url(#crlCyanGlow)'} />
            <ellipse cx="128" cy="75" rx="7.8" ry="10.8" fill={unavailable ? '#64748B' : 'url(#crlCyanGlow)'} />
          </g>
          {/* Specular visor glass highlight */}
          <path d="M74 62C84 52 104 49 124 52" stroke="rgba(255,255,255,0.28)" strokeWidth="2.5" strokeLinecap="round" />
          <circle cx="90" cy="71" r="2.4" fill="#E0F2FE" />
          <circle cx="126" cy="71" r="2.4" fill="#E0F2FE" />

          {/* Warm friendly smile */}
          <path
            d="M99 92C104 97 116 97 121 92"
            stroke={unavailable ? '#94A3B8' : '#38BDF8'}
            strokeWidth="3.2"
            strokeLinecap="round"
          />
        </g>
      </svg>
    </span>
  );
}

export default ResolveOrb3D;
