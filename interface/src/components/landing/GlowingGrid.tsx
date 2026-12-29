'use client';

import { useEffect, useRef } from 'react';

export default function GlowingGrid() {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const mouseRef = useRef({ x: -1000, y: -1000 });

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const dpr = window.devicePixelRatio || 1;
    let width = window.innerWidth;
    let height = window.innerHeight;
    canvas.width = width * dpr;
    canvas.height = height * dpr;
    ctx.scale(dpr, dpr);

    const handleResize = () => {
      width = window.innerWidth;
      height = window.innerHeight;
      canvas.width = width * dpr;
      canvas.height = height * dpr;
      ctx.scale(dpr, dpr);
    };

    const handleMouseMove = (e: MouseEvent) => {
      mouseRef.current = { x: e.clientX, y: e.clientY };
    };

    window.addEventListener('resize', handleResize);
    window.addEventListener('mousemove', handleMouseMove);

    let animationFrameId: number;
    const spacing = 36; // Spacing for clean 2D mesh
    const maxDist = 120; // 120px hover radius

    const render = () => {
      ctx.clearRect(0, 0, width, height);
      const dark = document.documentElement.classList.contains('dark');

      const cols = Math.ceil(width / spacing) + 1;
      const rows = Math.ceil(height / spacing) + 1;

      for (let r = 0; r < rows; r++) {
        for (let c = 0; c < cols; c++) {
          const px = c * spacing;
          const py = r * spacing;

          const dx = px - mouseRef.current.x;
          const dy = py - mouseRef.current.y;
          const dist = Math.sqrt(dx * dx + dy * dy);

          let dotColor = dark ? 'rgba(71, 85, 105, 0.7)' : 'rgba(148, 163, 184, 0.75)';
          let dotRadius = 1.8;

          if (dist < maxDist) {
            const factor = (maxDist - dist) / maxDist;
            const easeFactor = Math.sin(factor * Math.PI / 2);

            // Scale up and turn blue to simulate "rising" up towards viewport
            if (factor > 0.2) {
              dotColor = 'rgba(37, 99, 235, 1.0)'; // Royal Blue 600
              dotRadius = 1.8 + easeFactor * 2.7; // scales up to 4.5px

              // Enable a gorgeous glowing bloom effect for active blue dots
              ctx.shadowBlur = 10;
              ctx.shadowColor = 'rgba(37, 99, 235, 0.85)';
            }
          }

          ctx.beginPath();
          ctx.arc(px, py, dotRadius, 0, Math.PI * 2);
          ctx.fillStyle = dotColor;
          ctx.fill();

          // Reset shadow so standard slate dots remain clean and crisp
          ctx.shadowBlur = 0;
        }
      }

      animationFrameId = requestAnimationFrame(render);
    };

    render();

    return () => {
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('mousemove', handleMouseMove);
      cancelAnimationFrame(animationFrameId);
    };
  }, []);

  return (
    <canvas 
      ref={canvasRef} 
      className="absolute inset-0 w-full h-full z-0 pointer-events-none"
    />
  );
}
