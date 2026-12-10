import { useEffect, useRef, useState } from 'react';
import { ShieldCheck } from 'lucide-react';

/**
 * Interactive Fluid Water-Ripple & Caustic Accountability Canvas.
 * Replaces static 3D rotation with:
 * - Real-time mouse-reactive water ripples & click splashes
 * - Layered ocean-teal/cyan caustic sine waves
 * - Floating glassmorphic role nodes with gentle buoyancy
 * - Automatic prefers-reduced-motion & IntersectionObserver pause
 */
function AccountabilityScene3D({ className = '', height = 420 }) {
  const canvasRef = useRef(null);
  const containerRef = useRef(null);
  const [fallbackMode, setFallbackMode] = useState(false);

  useEffect(() => {
    const canvas = canvasRef.current;
    const container = containerRef.current;
    if (!canvas || !container) return undefined;

    const ctx = canvas.getContext?.('2d');
    if (!ctx) {
      setFallbackMode(true);
      return undefined;
    }

    const reducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;

    const nodes = [
      { label: 'Ledger Core', rx: 0.5, ry: 0.48, r: 16, color: '#38bdf8', phase: 0, core: true },
      { label: 'Student', rx: 0.2, ry: 0.28, r: 9, color: '#60a5fa', phase: 0.8 },
      { label: 'Faculty', rx: 0.8, ry: 0.28, r: 9, color: '#818cf8', phase: 1.6 },
      { label: 'Faculty Admin', rx: 0.22, ry: 0.72, r: 9, color: '#22d3ee', phase: 2.4 },
      { label: 'HOD', rx: 0.78, ry: 0.72, r: 10, color: '#2dd4bf', phase: 3.2 },
      { label: 'Management', rx: 0.5, ry: 0.16, r: 9, color: '#a78bfa', phase: 4.0 },
      { label: 'System Admin', rx: 0.5, ry: 0.82, r: 9, color: '#38bdf8', phase: 4.8 },
    ];

    const links = [
      [0, 1], [0, 2], [0, 3], [0, 4], [0, 5], [0, 6],
      [1, 3], [3, 4], [4, 2], [4, 5], [5, 4],
    ];

    const ripples = [];
    let rafId = null;
    let isVisible = true;
    let time = 0;
    let pointer = { x: 0.5, y: 0.5, active: false };
    let lastRippleAt = 0;

    const addRipple = (x, y, maxR = 140, strength = 0.7) => {
      ripples.push({ x, y, r: 6, maxR, alpha: strength });
      if (ripples.length > 18) ripples.shift();
    };

    const resize = () => {
      const rect = container.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(260, Math.floor(rect.width));
      const h = Math.max(240, Math.floor(rect.height));
      canvas.width = w * dpr;
      canvas.height = h * dpr;
      canvas.style.width = `${w}px`;
      canvas.style.height = `${h}px`;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    const drawFrame = () => {
      const w = canvas.clientWidth || 480;
      const h = canvas.clientHeight || height;
      ctx.clearRect(0, 0, w, h);

      // Deep ocean fluid backdrop
      const bg = ctx.createRadialGradient(
        w * pointer.x,
        h * pointer.y,
        20,
        w * 0.5,
        h * 0.5,
        Math.max(w, h) * 0.8
      );
      bg.addColorStop(0, 'rgba(20, 184, 166, 0.22)');
      bg.addColorStop(0.45, 'rgba(14, 165, 233, 0.14)');
      bg.addColorStop(1, 'rgba(6, 13, 31, 0.94)');
      ctx.fillStyle = bg;
      ctx.fillRect(0, 0, w, h);

      // Animated water caustic waves
      for (let layer = 0; layer < 4; layer++) {
        ctx.beginPath();
        const baseY = h * (0.32 + layer * 0.16);
        const amp = 10 + layer * 4;
        const freq = 0.012 - layer * 0.0015;
        for (let x = 0; x <= w; x += 10) {
          const distMouse = pointer.active ? Math.exp(-Math.abs(x - w * pointer.x) / 140) * 10 : 0;
          const y =
            baseY +
            Math.sin(x * freq + time * (1.1 + layer * 0.25) + layer) * amp +
            Math.cos(x * freq * 0.6 - time * 0.8) * (amp * 0.45) -
            distMouse;
          if (x === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.strokeStyle = `rgba(45, 212, 191, ${0.18 - layer * 0.03})`;
        ctx.lineWidth = 1.5;
        ctx.stroke();
      }

      // Interactive water ripples
      for (let i = ripples.length - 1; i >= 0; i--) {
        const rp = ripples[i];
        rp.r += 2.2;
        rp.alpha *= 0.972;
        if (rp.r >= rp.maxR || rp.alpha <= 0.02) {
          ripples.splice(i, 1);
          continue;
        }
        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(56, 189, 248, ${rp.alpha.toFixed(3)})`;
        ctx.lineWidth = 1.6;
        ctx.stroke();

        ctx.beginPath();
        ctx.arc(rp.x, rp.y, rp.r * 0.68, 0, Math.PI * 2);
        ctx.strokeStyle = `rgba(45, 212, 191, ${(rp.alpha * 0.55).toFixed(3)})`;
        ctx.lineWidth = 1;
        ctx.stroke();
      }

      // Buoyant node coordinates
      const pts = nodes.map((n) => {
        const bobX = reducedMotion ? 0 : Math.cos(time * 0.9 + n.phase) * 7;
        const bobY = reducedMotion ? 0 : Math.sin(time * 1.2 + n.phase) * 8;
        const pullX = pointer.active ? (pointer.x - n.rx) * 16 : 0;
        const pullY = pointer.active ? (pointer.y - n.ry) * 16 : 0;
        return {
          ...n,
          px: w * n.rx + bobX + pullX,
          py: h * n.ry + bobY + pullY,
        };
      });

      // Flowing water-current links
      links.forEach(([a, b]) => {
        const p1 = pts[a];
        const p2 = pts[b];
        const grad = ctx.createLinearGradient(p1.px, p1.py, p2.px, p2.py);
        grad.addColorStop(0, 'rgba(56, 189, 248, 0.32)');
        grad.addColorStop(1, 'rgba(45, 212, 191, 0.32)');
        ctx.beginPath();
        ctx.moveTo(p1.px, p1.py);
        ctx.lineTo(p2.px, p2.py);
        ctx.strokeStyle = grad;
        ctx.lineWidth = 1.3;
        ctx.stroke();
      });

      // Draw role nodes + glass pills
      pts.forEach((p) => {
        const glow = ctx.createRadialGradient(p.px, p.py, 2, p.px, p.py, p.r * 2.5);
        glow.addColorStop(0, p.color);
        glow.addColorStop(1, 'rgba(14, 165, 233, 0)');
        ctx.fillStyle = glow;
        ctx.beginPath();
        ctx.arc(p.px, p.py, p.r * 2.5, 0, Math.PI * 2);
        ctx.fill();

        ctx.beginPath();
        ctx.arc(p.px, p.py, p.r * 0.72, 0, Math.PI * 2);
        ctx.fillStyle = p.color;
        ctx.fill();

        ctx.font = p.core ? '600 12px Inter, system-ui, sans-serif' : '500 11px Inter, system-ui, sans-serif';
        const tw = ctx.measureText(p.label).width;
        const pw = tw + 16;
        const ph = 22;
        const bx = p.px - pw / 2;
        const by = p.py + p.r + 6;
        ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
        ctx.strokeStyle = 'rgba(56, 189, 248, 0.35)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.roundRect?.(bx, by, pw, ph, 999) ?? ctx.rect(bx, by, pw, ph);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#e2e8f0';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(p.label, p.px, by + ph / 2);
      });
    };

    const tick = () => {
      if (!isVisible) return;
      if (!reducedMotion) time += 0.025;
      drawFrame();
      if (!reducedMotion) rafId = requestAnimationFrame(tick);
    };

    const onPointerMove = (e) => {
      const rect = container.getBoundingClientRect();
      const x = e.clientX - rect.left;
      const y = e.clientY - rect.top;
      pointer = { x: x / Math.max(rect.width, 1), y: y / Math.max(rect.height, 1), active: true };
      const now = performance.now();
      if (!reducedMotion && now - lastRippleAt > 90) {
        addRipple(x, y, 110, 0.45);
        lastRippleAt = now;
      }
    };

    const onPointerDown = (e) => {
      const rect = container.getBoundingClientRect();
      addRipple(e.clientX - rect.left, e.clientY - rect.top, 180, 0.85);
    };

    const onPointerLeave = () => {
      pointer.active = false;
    };

    resize();
    if (!reducedMotion) addRipple((container.clientWidth || 400) * 0.5, (container.clientHeight || 360) * 0.5, 160, 0.6);
    drawFrame();
    if (!reducedMotion) rafId = requestAnimationFrame(tick);

    const observer =
      typeof IntersectionObserver !== 'undefined'
        ? new IntersectionObserver(
            (entries) => {
              isVisible = Boolean(entries[0]?.isIntersecting);
              if (isVisible && !reducedMotion && !rafId) rafId = requestAnimationFrame(tick);
              if (!isVisible && rafId) {
                cancelAnimationFrame(rafId);
                rafId = null;
              }
            },
            { threshold: 0.1 }
          )
        : null;
    observer?.observe(container);

    window.addEventListener('resize', resize);
    container.addEventListener('pointermove', onPointerMove);
    container.addEventListener('pointerdown', onPointerDown);
    container.addEventListener('pointerleave', onPointerLeave);

    return () => {
      if (rafId) cancelAnimationFrame(rafId);
      observer?.disconnect();
      window.removeEventListener('resize', resize);
      container.removeEventListener('pointermove', onPointerMove);
      container.removeEventListener('pointerdown', onPointerDown);
      container.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [height]);

  return (
    <div
      ref={containerRef}
      className={`crl-scene-3d ${className}`}
      style={{
        position: 'relative',
        width: '100%',
        height: `${height}px`,
        borderRadius: '22px',
        overflow: 'hidden',
        background: 'radial-gradient(circle at 50% 45%, rgba(20, 184, 166, 0.2), rgba(6, 13, 31, 0.96))',
        border: '1px solid rgba(56, 189, 248, 0.25)',
        boxShadow: '0 24px 60px rgba(2, 6, 23, 0.55)',
      }}
      aria-label="Interactive Fluid Campus Accountability Ledger"
    >
      {fallbackMode ? (
        <div
          style={{
            height: '100%',
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '10px',
            color: '#e2e8f0',
          }}
        >
          <ShieldCheck size={40} color="#38bdf8" />
          <strong>Campus Accountability Ledger</strong>
        </div>
      ) : (
        <canvas ref={canvasRef} style={{ display: 'block', width: '100%', height: '100%', cursor: 'pointer' }} />
      )}
    </div>
  );
}

export default AccountabilityScene3D;
