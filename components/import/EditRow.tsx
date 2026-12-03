import React, { useState } from 'react';
import { TransactionType } from '../../types';
import CategoryPicker from '../home/CategoryPicker';
import { categoryIcon } from '../../utils/categoryIcon';
import type { ImportModel } from './useImport';
import { useProfiles } from '../../context/ProfilesContext';
import { useWallet } from '../../context/WalletContext';
import { fieldLabel } from '../../services/ledger/fields';

/** Changing one row before it's imported: payee, amount, direction, category and day. */
const EditRow: React.FC<{ m: ImportModel }> = ({ m }) => {
    const [picker, setPicker] = useState(false);
  // A business's wallet offers its own categories first (from 1.13.0).
  const business = useProfiles().activeProfile?.type === 'business';
  const { cancelEdit, editingTx, saveEdit, setEditingTx } = m;
  const { book, ownFields, addOwnField } = useWallet();
  if (!editingTx) return null;
  return (
    <div className="fixed inset-0 bg-black/50 flex items-end justify-center z-[100]" onClick={cancelEdit}>
        <div 
            className="bg-white w-full max-w-[430px] rounded-t-[32px] px-6 pt-6 pb-[calc(1.5rem_+_var(--sab))] animate-slide-up"
            onClick={e => e.stopPropagation()}
        >
            <div className="flex justify-between items-center mb-6">
                <h3 className="text-lg font-display font-bold text-premium-charcoal">Edit transaction</h3>
                <button type="button" onClick={cancelEdit} aria-label="Close without changing it" className="w-8 h-8 rounded-full bg-gray-100 flex items-center justify-center">
                    <span className="material-symbols-outlined text-muted-taupe" aria-hidden="true">close</span>
                </button>
            </div>

            {/* Merchant Name */}
            <div className="mb-4">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-muted-taupe mb-2">Merchant</label>
                <input
                    type="text"
                    value={editingTx.merchant}
                    onChange={e => setEditingTx({...editingTx, merchant: e.target.value})}
                    className="w-full px-4 py-3 rounded-2xl border border-gray-200 bg-gray-50 text-premium-charcoal font-medium focus:outline-none focus:border-sage"
                    placeholder="Merchant name"
                    title="Merchant name"
                    aria-label="Merchant name"
                />
            </div>

            {/* Amount */}
            <div className="mb-4">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-muted-taupe mb-2">Amount</label>
                <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-taupe">₹</span>
                    <input
                        type="number"
                        step="0.01"
                        min="0"
                        value={editingTx.amount}
                        onChange={e => setEditingTx({...editingTx, amount: Math.round(Math.abs(parseFloat(e.target.value) || 0) * 100) / 100})}
                        className="w-full pl-8 pr-4 py-3 rounded-2xl border border-gray-200 bg-gray-50 text-premium-charcoal font-medium focus:outline-none focus:border-sage"
                        placeholder="Amount"
                        title="Amount"
                        aria-label="Amount"
                    />
                </div>
            </div>

            {/* Type Toggle */}
            <div className="mb-4">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-muted-taupe mb-2">Type</label>
                <div className="flex gap-2">
                    <button
                        onClick={() => setEditingTx({...editingTx, type: TransactionType.EXPENSE})}
                        className={`flex-1 py-3 rounded-2xl font-semibold transition-all ${editingTx.type === TransactionType.EXPENSE ? 'bg-rose text-white' : 'bg-gray-100 text-muted-taupe'}`}
                    >
                        Expense
                    </button>
                    <button
                        onClick={() => setEditingTx({...editingTx, type: TransactionType.INCOME})}
                        className={`flex-1 py-3 rounded-2xl font-semibold transition-all ${editingTx.type === TransactionType.INCOME ? 'bg-sage text-white' : 'bg-gray-100 text-muted-taupe'}`}
                    >
                        Income
                    </button>
                </div>
            </div>

            {/* Category: the picker, Income, Expense and Transfer, A to Z, with search (3 Dec 2026 review) */}
            <div className="mb-4">
                <span id="row-category-label" className="block text-[10px] font-bold uppercase tracking-wider text-muted-taupe mb-2">Category</span>
                <button
                    type="button"
                    onClick={() => setPicker(true)}
                    aria-labelledby="row-category-label"
                    aria-describedby="row-category-value"
                    className="w-full flex items-center gap-2.5 px-4 py-3 rounded-2xl border border-premium-charcoal/[0.08] bg-white text-left text-[14px] text-premium-charcoal focus:outline-none focus:ring-2 focus:ring-sage/30"
                >
                    <span className="material-symbols-outlined text-[18px] text-sage" aria-hidden="true">{categoryIcon(editingTx.category)}</span>
                    <span id="row-category-value" className="flex-1 min-w-0 truncate">{editingTx.category || 'Choose a category'}</span>
                    <span className="material-symbols-outlined text-[20px] text-muted-taupe" aria-hidden="true">expand_more</span>
                </button>
                {picker && (
                    <CategoryPicker
                        value={editingTx.field}
                        business={business}
                        out={editingTx.type === TransactionType.EXPENSE}
                        own={ownFields}
                        onAddOwn={addOwnField}
                        onPick={code => {
                            const f = book.chart.get(code);
                            setEditingTx({ ...editingTx, field: code, fieldPicked: true, category: f ? fieldLabel(f) : editingTx.category });
                            setPicker(false);
                        }}
                        onClose={() => setPicker(false)}
                    />
                )}
            </div>

            {/* Date */}
            <div className="mb-6">
                <label className="block text-[10px] font-bold uppercase tracking-wider text-muted-taupe mb-2">Date</label>
                <input
                    type="date"
                    value={editingTx.date}
                    onChange={e => setEditingTx({...editingTx, date: e.target.value})}
                    className="w-full px-4 py-3 rounded-2xl border border-gray-200 bg-gray-50 text-premium-charcoal font-medium focus:outline-none focus:border-sage"
                    placeholder="Date"
                    title="Date"
                    aria-label="Date"
                />
            </div>

            {/* Save Button */}
            <button
                onClick={saveEdit}
                className="w-full bg-sage text-white font-semibold py-4 rounded-[24px] shadow-soft active:scale-[0.99] transition-transform flex items-center justify-center gap-2"
            >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">check</span>
                Save changes
            </button>
        </div>
    </div>
  );
};

export default EditRow;
