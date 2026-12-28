import React from 'react';

/**
 * Subtle yantra/mandala line-mark (inline SVG, no assets).
 * Concentric circles + 8-petal lotus + inner square — reads as an
 * engineering diagram at low opacity, not decoration.
 */
export default function MandalaMark({ size = 320, opacity = 0.08, className = '' }) {
  const petals = Array.from({ length: 8 }, (_, i) => (i * 360) / 8);
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 200 200"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
      opacity={opacity}
      className={className}
      aria-hidden="true"
      focusable="false"
    >
      <circle cx="100" cy="100" r="96" />
      <circle cx="100" cy="100" r="84" strokeDasharray="2 5" />
      <circle cx="100" cy="100" r="68" />
      {petals.map((deg) => (
        <path
          key={deg}
          d="M100 38 C112 56 112 74 100 88 C88 74 88 56 100 38 Z"
          transform={`rotate(${deg} 100 100)`}
        />
      ))}
      <circle cx="100" cy="100" r="34" />
      <rect x="76" y="76" width="48" height="48" transform="rotate(45 100 100)" />
      <circle cx="100" cy="100" r="14" />
      <circle cx="100" cy="100" r="3" fill="currentColor" />
    </svg>
  );
}
