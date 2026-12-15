/**
 * Logo.jsx — product brand mark.
 * Enterprise-style mark: deep-navy rounded tile with a geometric shield monogram
 * (outer shield outline, inner faceted core and a cyan "verified" node), plus an
 * optional wordmark "IEC 62443 Compliance Audit Tool". Works on light & dark.
 */
import { useId } from 'react';

export const PRODUCT_NAME = 'IEC 62443 Compliance Audit Tool';

export default function Logo({ size = 32, withWordmark = true, wordmarkClass = '' }) {
  // Unique per instance: a shared id breaks the gradient when another copy is hidden (display:none).
  const uid = useId().replace(/:/g, '');
  const tile = `logo-tile-${uid}`;
  const core = `logo-core-${uid}`;
  return (
    <span className="inline-flex items-center gap-2.5 select-none min-w-0">
      <svg width={size} height={size} viewBox="0 0 40 40" fill="none" aria-hidden="true" className="shrink-0">
        <defs>
          <linearGradient id={tile} x1="0" y1="0" x2="40" y2="40" gradientUnits="userSpaceOnUse">
            <stop stopColor="#1E3A8A" />
            <stop offset="1" stopColor="#0B1736" />
          </linearGradient>
          <linearGradient id={core} x1="13" y1="11" x2="27" y2="29" gradientUnits="userSpaceOnUse">
            <stop stopColor="#60A5FA" />
            <stop offset="1" stopColor="#2563EB" />
          </linearGradient>
        </defs>
        {/* tile */}
        <rect x="1" y="1" width="38" height="38" rx="9" fill={`url(#${tile})`} />
        <rect x="1.5" y="1.5" width="37" height="37" rx="8.5" stroke="white" strokeOpacity="0.14" />
        {/* shield outline */}
        <path d="M20 7.5 30.5 11.4v7.3c0 6.4-4.3 10.9-10.5 13.8-6.2-2.9-10.5-7.4-10.5-13.8v-7.3L20 7.5Z"
          stroke="white" strokeWidth="1.8" strokeLinejoin="round" />
        {/* faceted core */}
        <path d="M20 12.2 26.2 14.6v4.3c0 3.9-2.5 6.7-6.2 8.6-3.7-1.9-6.2-4.7-6.2-8.6v-4.3L20 12.2Z"
          fill={`url(#${core})`} />
        <path d="M20 12.2v15.3c3.7-1.9 6.2-4.7 6.2-8.6v-4.3L20 12.2Z" fill="white" fillOpacity="0.18" />
        {/* verified node */}
        <circle cx="30.5" cy="11.4" r="3.1" fill="#22D3EE" stroke="#0B1736" strokeWidth="1.6" />
      </svg>
      {withWordmark && (
        <span className={`truncate leading-none text-[15px] sm:text-[16px] tracking-tight text-[#0F172A] dark:text-[#E8EAED] ${wordmarkClass}`}>
          <span className="font-bold">IEC 62443</span>{' '}
          <span className="font-medium text-slate-600 dark:text-slate-300">Compliance Audit Tool</span>
        </span>
      )}
    </span>
  );
}
