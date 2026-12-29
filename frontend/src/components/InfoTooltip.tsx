import React from 'react';
import { Info } from 'lucide-react';

interface InfoTooltipProps {
  text: string;
  className?: string;
}

export const InfoTooltip: React.FC<InfoTooltipProps> = ({ text, className = '' }) => {
  return (
    <span className={`relative inline-flex items-center group ${className}`}>
      <button
        type="button"
        aria-label={text}
        className="text-slate-400 hover:text-clinical-600 dark:hover:text-clinical-400 focus:outline-none p-0.5 rounded"
      >
        <Info className="w-3.5 h-3.5" />
      </button>
      <span
        role="tooltip"
        className="pointer-events-none opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity duration-150 absolute bottom-full left-1/2 -translate-x-1/2 mb-1.5 w-64 px-2.5 py-2 rounded-lg bg-slate-900 dark:bg-slate-800 text-white text-[11px] font-normal leading-snug shadow-lg border border-slate-700 z-50"
      >
        {text}
      </span>
    </span>
  );
};
