export type FinanceEntryType = 'income' | 'expense';

export interface DateRange {
  from: string;
  to: string;
}

export interface FinanceEntry {
  id: number;
  type: FinanceEntryType;
  category: string;
  title: string;
  amount: number;
  entryDate: string;
  note: string | null;
  createdAt: string;
}

export interface FinanceSummary {
  income: number;
  expense: number;
  profit: number;
  entryCount: number;
}

export interface FinanceOverview {
  range: DateRange;
  summary: FinanceSummary;
  entries: FinanceEntry[];
}

export interface CreateFinanceEntryInput {
  type: FinanceEntryType;
  category: string;
  title: string;
  amount: number;
  entryDate: string;
  note: string | null;
}
