export type PackageStatus = 'Active' | 'Inactive';
export type PackageSortBy = 'createdAt' | 'packageName' | 'packageCode' | 'price' | 'durationDays';
export type SortOrder = 'asc' | 'desc';

export interface PackageListQuery {
  page: number;
  limit: number;
  q?: string;
  status?: PackageStatus;
  sortBy: PackageSortBy;
  sortOrder: SortOrder;
}

export interface PackageListItem {
  id: number;
  packageCode: string;
  packageName: string;
  price: number;
  durationDays: number;
  sessionLimit: number | null;
  isUnlimited: boolean;
  color: string;
  description: string;
  status: PackageStatus;
  isDeleted: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface PackageListResult {
  data: PackageListItem[];
  meta: {
    page: number;
    limit: number;
    totalItems: number;
    totalPages: number;
    hasNext: boolean;
    hasPrev: boolean;
  };
}

export interface CreatePackageInput {
  packageCode?: string;
  packageName: string;
  price: number;
  durationDays: number;
  sessionLimit: number | null;
  color: string;
  description?: string;
  status: PackageStatus;
}

export interface CreatePackageResult extends PackageListItem {}
