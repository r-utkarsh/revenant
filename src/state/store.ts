import { create } from 'zustand';

interface RevenantState {
  // Populated in work package B1
  _placeholder: true;
}

export const useRevenantStore = create<RevenantState>(() => ({
  _placeholder: true,
}));
