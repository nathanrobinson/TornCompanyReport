export interface EmployeeSnapshot {
  id: string;
  positionId: number | null;
  name: string;
  role: string | null;
  manualLabor: number | null;
  intelligence: number | null;
  endurance: number | null;
  drugAddiction: number | null;
  boosts: EmployeeEffectivenessBoosts | null;
  effectiveness: number | null;
  workingStatsEffectiveness: number | null;
  inactivity: number | null;
  raw: unknown;
}

export interface EmployeeEffectivenessBoosts {
  manager: number | null;
  director: number | null;
  book: number | null;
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
  companyTypeId: number | null;
  companyTypeName: string | null;
  roleRequirements: CompanyRoleRequirement[];
  advertisingBudget: number | null;
  stockPrice: number | null;
  stockAmount: number | null;
  stockSold: number | null;
  totalSales: number | null;
  employees: EmployeeSnapshot[];
  stockItems: StockItemSnapshot[];
  raw: unknown;
}

export interface CompanyRoleRequirement {
  companyTypeId: number;
  companyTypeName: string;
  positionId: number;
  positionName: string;
  requiredManualLabor: number;
  requiredIntelligence: number;
  requiredEndurance: number;
}
