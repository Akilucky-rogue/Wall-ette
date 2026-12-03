import React, { useState } from 'react';
import { useWallet } from '../../context/WalletContext';
import { useBackHandler } from '../../utils/backStack';

/**
 * Account › Danger zone › Clear all history (1.15.0; until then in Vault's
 * entries): every entry goes once you type DELETE. Local state clears at
 * once; the cloud's copies go in the background, so the dialog doesn't wait
 * for the network.
 */
const ClearHistory: React.FC<{ onClose: () => void; onCleared: () => void }> = ({ onClose, onCleared }) => {
  const { clearAllTransactions } = useWallet();
  const [typed, setTyped] = useState('');
  const ready = typed.trim().toUpperCase() === 'DELETE';
  useBackHandler(true, onClose);

  const clear = () => {
    if (!ready) return;
    void clearAllTransactions();
    onCleared();
  };

  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center px-4 pt-[calc(1rem_+_var(--sat))] pb-[calc(1rem_+_var(--sab))] bg-rose/10 backdrop-blur-md" onClick={onClose}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="clear-history-title"
        aria-describedby="clear-history-text"
        className="bg-white rounded-[32px] p-6 w-full max-w-[320px] shadow-2xl border-2 border-rose/20 animate-slide-up"
        onClick={e => e.stopPropagation()}
      >
        <div className="flex flex-col items-center text-center">
          <div className="w-14 h-14 bg-rose-light text-rose rounded-full flex items-center justify-center mb-4 animate-pulse">
            <span className="material-symbols-outlined text-[32px]" aria-hidden="true">warning</span>
          </div>
          <h3 id="clear-history-title" className="text-rose font-display text-xl font-bold mb-2">Clear all history?</h3>
          <p id="clear-history-text" className="text-premium-charcoal text-xs mb-4 leading-relaxed font-medium">
            This will permanently delete <span className="underline decoration-rose">ALL</span> transactions. This action is irreversible.
          </p>

          <label htmlFor="clear-history-input" className="text-[10px] text-muted-taupe uppercase tracking-widest mb-2">Type "DELETE" to confirm</label>
          <input
            id="clear-history-input"
            type="text"
            value={typed}
            onChange={e => setTyped(e.target.value)}
            onKeyDown={e => { if (e.key === 'Enter') clear(); }}
            autoComplete="off"
            autoCapitalize="characters"
            className="w-full bg-zen-bg border border-rose/20 rounded-xl px-4 py-3 text-center text-sm font-bold text-rose outline-none focus:ring-2 focus:ring-rose/30 mb-6 uppercase"
            placeholder="DELETE"
          />

          <div className="flex gap-3 w-full">
            <button
              onClick={onClose}
              className="flex-1 py-3 rounded-2xl text-[13px] font-semibold bg-white border border-premium-charcoal/[0.08] text-premium-charcoal hover:bg-gray-50 transition-colors"
            >
              Cancel
            </button>
            <button
              onClick={clear}
              disabled={!ready}
              className="flex-1 py-3 rounded-2xl text-[13px] font-semibold bg-rose text-white shadow-soft hover:bg-rose/90 transition-colors disabled:opacity-50 disabled:cursor-not-allowed"
            >
              Clear all
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};

export default ClearHistory;
