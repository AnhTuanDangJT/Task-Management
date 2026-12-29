'use client';

import { useEffect, useRef, useState } from 'react';
import { MotionConfig, motion, useReducedMotion } from 'framer-motion';

export default function CompanionRobot() {
  const robotRef = useRef<HTMLDivElement>(null);
  const reduceMotion = useReducedMotion();
  const [eyeExpr, setEyeExpr] = useState<'normal' | 'happy' | 'blink'>('normal');
  const [isWaving, setIsWaving] = useState(false);
  const [look, setLook] = useState({ x: 0, y: 0, head: 0 });

  // Eyes and head follow the mouse. The robot is measured on each move, so scrolling and resizing need no extra listeners.
  useEffect(() => {
    const follow = (e: PointerEvent) => {
      const rect = robotRef.current?.getBoundingClientRect();
      if (!rect) return;
      const dx = e.clientX - (rect.left + rect.width / 2);
      const dy = e.clientY - (rect.top + rect.height / 2);
      const angle = Math.atan2(dy, dx);
      const factor = Math.min(Math.hypot(dx, dy), 300) / 300;

      let head = (angle * 180) / Math.PI;
      if (head > 90) head = 180 - head;
      if (head < -90) head = -180 - head;

      setLook({
        x: Math.cos(angle) * 4 * factor,
        y: Math.sin(angle) * 2.5 * factor,
        head: Math.max(-12, Math.min(12, head / 4)),
      });
    };
    window.addEventListener('pointermove', follow);
    return () => window.removeEventListener('pointermove', follow);
  }, []);

  // Blink every few seconds.
  useEffect(() => {
    let reopen: ReturnType<typeof setTimeout>;
    const blink = setInterval(() => {
      setEyeExpr((now) => (now === 'normal' ? 'blink' : now));
      reopen = setTimeout(() => setEyeExpr((now) => (now === 'blink' ? 'normal' : now)), 150);
    }, 4000);
    return () => {
      clearInterval(blink);
      clearTimeout(reopen);
    };
  }, []);

  // Wave now and then, with happy eyes while waving.
  useEffect(() => {
    if (reduceMotion) return;
    let stop: ReturnType<typeof setTimeout>;
    const wave = () => {
      setIsWaving(true);
      setEyeExpr('happy');
      stop = setTimeout(() => {
        setIsWaving(false);
        setEyeExpr('normal');
      }, 1500);
    };
    const first = setTimeout(wave, 4000);
    const again = setInterval(wave, 10000);
    return () => {
      clearTimeout(first);
      clearTimeout(stop);
      clearInterval(again);
    };
  }, [reduceMotion]);

  return (
    <MotionConfig reducedMotion="user">
    <div ref={robotRef} className="w-full h-full select-none relative flex flex-col items-center">
      <motion.div
        animate={{ y: [0, -8, 0] }}
        transition={{ duration: 4.5, repeat: Infinity, ease: "easeInOut" }}
        className="w-full h-full relative"
      >
        <svg viewBox="0 0 100 130" className="w-full h-full drop-shadow-luxury">
          <defs>
            <linearGradient id="bodyGrad" x1="0" y1="0" x2="1" y2="1">
              <stop offset="0%" stopColor="#f8fafc" />
              <stop offset="60%" stopColor="#e2e8f0" />
              <stop offset="100%" stopColor="#cbd5e1" />
            </linearGradient>
            <linearGradient id="metalGrad" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#3b82f6" />
              <stop offset="100%" stopColor="#1d4ed8" />
            </linearGradient>
            <radialGradient id="eyeGlow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#22d3ee" />
              <stop offset="100%" stopColor="#0891b2" stopOpacity="0.2" />
            </radialGradient>
            <filter id="glow">
              <feGaussianBlur stdDeviation="1.5" result="coloredBlur"/>
              <feMerge>
                <feMergeNode in="coloredBlur"/>
                <feMergeNode in="SourceGraphic"/>
              </feMerge>
            </filter>
          </defs>

          <path d="M 50 30 Q 50 15 55 12" stroke="#94a3b8" strokeWidth="2.5" fill="none" />
          <motion.circle 
            cx="55" cy="12" r="3.5" 
            fill="#22d3ee" 
            filter="url(#glow)"
            animate={{ opacity: [0.5, 1, 0.5] }}
            transition={{ duration: 2, repeat: Infinity }}
          />

          <motion.g
            animate={{ 
              x: [0, -3, 0],
              y: [0, 2, 0]
            }}
            transition={{ duration: 3, repeat: Infinity, ease: "easeInOut" }}
          >
            <rect x="18" y="65" width="6" height="12" rx="3" fill="#cbd5e1" />
            <circle cx="21" cy="79" r="3.5" fill="#3b82f6" />
          </motion.g>

          <motion.g
            animate={isWaving ? {
              rotate: [0, -20, 10, -20, 10, 0],
              y: [0, -5, -5, -5, -5, 0],
              x: [0, 2, 2, 2, 2, 0]
            } : {
              x: [0, 3, 0],
              y: [0, 2, 0]
            }}
            transition={isWaving ? { duration: 1.2, ease: "easeInOut" } : { duration: 3, repeat: Infinity, ease: "easeInOut", delay: 0.5 }}
            className="origin-[75px_70px]"
          >
            <rect x="76" y="65" width="6" height="12" rx="3" fill="#cbd5e1" />
            <circle cx="79" cy="79" r="3.5" fill="#3b82f6" />
          </motion.g>

          <g style={{ transform: `rotate(${look.head}deg)`, transformOrigin: '50px 70px', transition: 'transform 0.15s ease-out' }}>
            <rect x="30" y="28" width="40" height="34" rx="16" fill="url(#bodyGrad)" stroke="#94a3b8" strokeWidth="1.5" />
            <rect x="36" y="36" width="28" height="18" rx="8" fill="#0f172a" />
            <path d="M 38 40 Q 50 38 62 40" stroke="#ffffff" strokeWidth="1" strokeLinecap="round" opacity="0.15" fill="none" />
            
            <g style={{ transform: `translate(${look.x}px, ${look.y}px)`, transition: 'transform 0.1s ease-out' }}>
              {eyeExpr === 'normal' && (
                <>
                  <circle cx="45" cy="45" r="3" fill="#22d3ee" filter="url(#glow)" />
                  <circle cx="55" cy="45" r="3" fill="#22d3ee" filter="url(#glow)" />
                </>
              )}
              {eyeExpr === 'happy' && (
                <>
                  <path d="M 42 47 Q 45 42 48 47" stroke="#22d3ee" strokeWidth="2" strokeLinecap="round" fill="none" filter="url(#glow)" />
                  <path d="M 52 47 Q 55 42 58 47" stroke="#22d3ee" strokeWidth="2" strokeLinecap="round" fill="none" filter="url(#glow)" />
                </>
              )}
              {eyeExpr === 'blink' && (
                <>
                  <line x1="42" y1="45" x2="48" y2="45" stroke="#22d3ee" strokeWidth="1.5" strokeLinecap="round" filter="url(#glow)" />
                  <line x1="52" y1="45" x2="58" y2="45" stroke="#22d3ee" strokeWidth="1.5" strokeLinecap="round" filter="url(#glow)" />
                </>
              )}
            </g>

            <rect x="45" y="60" width="10" height="8" rx="2" fill="#64748b" />
            <rect x="26" y="66" width="48" height="42" rx="16" fill="url(#bodyGrad)" stroke="#94a3b8" strokeWidth="1.5" />
            
            <rect x="34" y="74" width="32" height="18" rx="6" fill="#f1f5f9" />
            <circle cx="40" cy="83" r="2" fill="#3b82f6" />
            <circle cx="46" cy="83" r="2" fill="#10b981" />
            <line x1="52" y1="83" x2="62" y2="83" stroke="#cbd5e1" strokeWidth="2" strokeLinecap="round" />
            <path d="M 38 90 L 44 90 L 46 86 L 48 94 L 50 90 L 62 90" stroke="#3b82f6" strokeWidth="1" strokeLinecap="round" strokeLinejoin="round" fill="none" />

            <ellipse cx="50" cy="109" rx="8" ry="3" fill="#64748b" />
            <motion.path 
              d="M 45 111 L 40 123 L 60 123 L 55 111 Z" 
              fill="url(#metalGrad)" 
              filter="url(#glow)"
              opacity="0.8"
              animate={{ 
                scaleY: [1, 1.25, 1],
                y: [0, 0.5, 0]
              }}
              transition={{ duration: 0.8, repeat: Infinity, ease: "easeInOut" }}
              className="origin-top"
            />
          </g>
        </svg>
      </motion.div>
    </div>
    </MotionConfig>
  );
}
