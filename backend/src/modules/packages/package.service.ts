import { PackageRepository } from './package.repository.js';
import type { CreatePackageInput, PackageListQuery, PackageListResult, CreatePackageResult } from './package.types.js';
import { type PackageRow, mapRowToPackage } from './package.entity.js';

function mapRowToPackageResult(row: PackageRow): CreatePackageResult {
  return mapRowToPackage(row);
}

export class PackageService {
  constructor(private readonly repository = new PackageRepository()) {}

  async ensureReady(): Promise<void> {
    await this.repository.ensureSchema();
  }

  async getPackages(query: PackageListQuery): Promise<PackageListResult> {
    return this.repository.findMany(query);
  }

  async getPackageById(id: number): Promise<CreatePackageResult | null> {
    const row = await this.repository.findById(id);
    return row ? mapRowToPackageResult(row) : null;
  }

  async createPackage(input: CreatePackageInput): Promise<CreatePackageResult> {
    const packageCode = input.packageCode?.trim() || (await this.repository.nextPackageCode());
    const row = await this.repository.create({ ...input, packageCode });
    return mapRowToPackageResult(row);
  }

  async updatePackage(id: number, input: CreatePackageInput): Promise<CreatePackageResult | null> {
    const existing = await this.repository.findById(id);
    if (!existing) return null;
    // Keep system-generated code stable; admins don't edit it.
    const row = await this.repository.update(id, {
      ...input,
      packageCode: existing.package_code,
    });
    return row ? mapRowToPackageResult(row) : null;
  }

  async deletePackage(id: number): Promise<{ id: number; deleted: true } | null> {
    const deleted = await this.repository.softDelete(id);
    return deleted ? { id, deleted: true } : null;
  }
}
