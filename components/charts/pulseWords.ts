import { createContext, useContext } from 'react';
import { PULSE_WORDS, type PulseWords } from '../../services/pulseAnalysis';

/**
 * Pulse's words for its charts (from 1.13.0): a person's wallet by default,
 * a business's inside Pulse when one is open (components/pulse/SpendAnalysis.tsx).
 */
export const PulseWordsContext = createContext<PulseWords>(PULSE_WORDS.personal);
export const usePulseWords = (): PulseWords => useContext(PulseWordsContext);
