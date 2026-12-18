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
  inactivity: number | null;
  raw: unknown;
}

export interface StockItemSnapshot {
  name: string;
  cost: number | null;
  inStock: number | null;
  onOrder: number | null;
  price: number | null;
  rrp: number | null;
  soldAmount: number | null;
  soldWorth: number | null;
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
  stockItems: StockItemSnapshot[];
  raw: unknown;
}
