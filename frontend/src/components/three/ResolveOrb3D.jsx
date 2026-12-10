import { useState } from 'react';
import { Sparkles } from 'lucide-react';

/**
 * Resolve AI 3D Robot Mascot.
 * Supports both compact badge mode and uncropped standing 3D-animated character mode.
 */
function ResolveOrb3D({
  size = 'md',
  variant = 'badge',
  active = false,
  unavailable = false,
  className = '',
}) {
  const [imgFailed, setImgFailed] = useState(false);

  if (variant === 'standing') {
    return (
      <span
        className={`crl-orb-flat crl-bot-standing ${active ? 'is-active' : ''} ${
          unavailable ? 'is-unavailable' : ''
        } ${className}`}
        aria-hidden="true"
      >
        {!imgFailed ? (
          <img
            src="/assets/resolve-ai-bot.jpg"
            alt="Resolve AI Standing Robot"
            onError={() => setImgFailed(true)}
            className="crl-bot-standing-img"
          />
        ) : (
          <span className="crl-bot-standing-fallback">
            <Sparkles size={26} />
          </span>
        )}
        <span className="crl-bot-floor-shadow" />
      </span>
    );
  }

  const px = size === 'lg' ? 68 : size === 'sm' ? 38 : 48;
  const iconSize = size === 'lg' ? 26 : size === 'sm' ? 16 : 20;

  return (
    <span
      className={`crl-orb-flat crl-bot-avatar ${active ? 'is-active' : ''} ${
        unavailable ? 'is-unavailable' : ''
      } ${className}`}
      style={{
        display: 'inline-flex',
        alignItems: 'center',
        justifyContent: 'center',
        width: `${px}px`,
        height: `${px}px`,
        borderRadius: '50%',
        overflow: 'hidden',
        background: unavailable
          ? 'linear-gradient(135deg, rgba(100,116,139,0.28), rgba(71,85,105,0.28))'
          : 'linear-gradient(135deg, #0ea5e9, #14b8a6)',
        color: '#ffffff',
        border: unavailable ? '1.5px solid rgba(148,163,184,0.45)' : '2px solid rgba(56, 189, 248, 0.75)',
        boxShadow: unavailable ? 'none' : '0 10px 24px rgba(14, 165, 233, 0.35)',
        flexShrink: 0,
      }}
      aria-hidden="true"
    >
      {!imgFailed ? (
        <img
          src="/assets/resolve-ai-bot.jpg"
          alt="Resolve AI Robot"
          onError={() => setImgFailed(true)}
          style={{
            width: '100%',
            height: '100%',
            objectFit: 'cover',
            objectPosition: '36% 42%',
            transform: 'scale(1.18)',
            display: 'block',
          }}
        />
      ) : (
        <Sparkles size={iconSize} />
      )}
    </span>
  );
}

export default ResolveOrb3D;
