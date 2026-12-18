export interface EmployeeSnapshot {
  id: string;
  name: string;
  role: string | null;
  manualLabor: number | null;
  intelligence: number | null;
  endurance: number | null;
  drugAddiction: number | null;
  boosts: string | null;
  effectiveness: number | null;
  raw: unknown;
}

export interface CompanySnapshot {
  capturedAt: string;
  day: string;
  companyId: string | null;
  companyName: string | null;
  advertisingBudget: number | null;
  stockPrice: number | null;
  stockAmount: number | null;
  stockSold: number | null;
  totalSales: number | null;
  employees: EmployeeSnapshot[];
  raw: unknown;
}
