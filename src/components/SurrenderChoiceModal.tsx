import React, { useEffect } from 'react';
import { Flag, RotateCcw } from 'lucide-react';

interface SurrenderChoiceModalProps {
  isOpen: boolean;
  onSurrenderRound: () => void;
  onSurrenderMatch: () => void;
  onCancel: () => void;
}

export const SurrenderChoiceModal: React.FC<SurrenderChoiceModalProps> = ({
  isOpen,
  onSurrenderRound,
  onSurrenderMatch,
  onCancel,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, onCancel]);

  if (!isOpen) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/72"
      role="dialog"
      aria-modal="true"
      aria-labelledby="surrender-choice-title"
      data-testid="surrender-choice-modal"
      onClick={onCancel}
    >
      <div
        className="emerald-modal-frameless w-full max-w-xs rounded-3xl p-5 sm:p-6 text-center"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto w-11 h-11 rounded-full bg-[#2a1513] border border-[#6b342e]/80 flex items-center justify-center mb-3">
          <Flag className="w-5 h-5 text-[#fca5a5]" aria-hidden="true" />
        </div>

        <h2
          id="surrender-choice-title"
          className="font-display text-2xl font-bold gold-title-text"
        >
          Сдаться?
        </h2>

        <div className="mt-5 flex flex-col gap-2.5">
          <button
            type="button"
            data-testid="surrender-round-btn"
            onClick={onSurrenderRound}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full emerald-pill-active font-bold text-sm transition-all cursor-pointer active:scale-[0.98]"
          >
            <RotateCcw className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Сдать раунд</span>
          </button>

          <button
            type="button"
            data-testid="surrender-match-btn"
            onClick={onSurrenderMatch}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-full border border-[#6b342e]/85 bg-[#2a1513] hover:bg-[#3a1c19] text-[#fca5a5] font-bold text-sm transition-all cursor-pointer active:scale-[0.98]"
          >
            <Flag className="w-4 h-4 shrink-0" aria-hidden="true" />
            <span>Сдать партию</span>
          </button>
        </div>
      </div>
    </div>
  );
};
