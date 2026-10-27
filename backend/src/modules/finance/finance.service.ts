import { FinanceRepository } from './finance.repository.js';
import type {
  CreateFinanceEntryInput,
  DateRange,
  FinanceEntry,
  FinanceEntryType,
  FinanceOverview,
} from './finance.types.js';

export class FinanceValidationError extends Error {
  constructor(
    message: string,
    public readonly field: string,
  ) {
    super(message);
    this.name = 'FinanceValidationError';
  }
}

const TYPE_LABELS: Record<FinanceEntryType, string> = {
  income: 'รายรับ',
  expense: 'รายจ่าย',
};

function isValidIsoDay(value: string): boolean {
  return /^\d{4}-\d{2}-\d{2}$/.test(value) && !Number.isNaN(Date.parse(`${value}T00:00:00Z`));
}

export class FinanceService {
  private ready: Promise<void> | null = null;

  constructor(private readonly repository = new FinanceRepository()) {}

  private ensureReady(): Promise<void> {
    if (!this.ready) {
      this.ready = this.repository.ensureSchema().catch((error) => {
        this.ready = null;
        throw error;
      });
    }

    return this.ready;
  }

  async getOverview(range: DateRange, type?: FinanceEntryType): Promise<FinanceOverview> {
    await this.ensureReady();
    const [summary, entries] = await Promise.all([
      this.repository.getSummary(range),
      this.repository.findMany(range, type),
    ]);

    return { range, summary, entries };
  }

  async createEntry(payload: unknown): Promise<FinanceEntry> {
    await this.ensureReady();
    const input = this.parseInput(payload);
    return this.repository.create(input);
  }

  async deleteEntry(id: number): Promise<boolean> {
    await this.ensureReady();
    return this.repository.softDelete(id);
  }

  private parseInput(payload: unknown): CreateFinanceEntryInput {
    if (typeof payload !== 'object' || payload === null) {
      throw new FinanceValidationError('ข้อมูลรายการไม่ถูกต้อง', 'body');
    }

    const body = payload as Record<string, unknown>;
    const rawType = typeof body.type === 'string' ? body.type.trim().toLowerCase() : '';
    if (rawType !== 'income' && rawType !== 'expense') {
      throw new FinanceValidationError('ประเภทต้องเป็นรายรับหรือรายจ่าย', 'type');
    }
    const type = rawType as FinanceEntryType;

    const title = typeof body.title === 'string' ? body.title.trim() : '';
    if (!title) {
      throw new FinanceValidationError(`กรุณาระบุชื่อ${TYPE_LABELS[type]}`, 'title');
    }
    if (title.length > 160) {
      throw new FinanceValidationError('ชื่อรายการยาวเกิน 160 ตัวอักษร', 'title');
    }

    const amount = Number(body.amount);
    if (!Number.isFinite(amount) || amount <= 0 || !Number.isInteger(amount)) {
      throw new FinanceValidationError('จำนวนเงินต้องเป็นตัวเลขจำนวนเต็มมากกว่า 0', 'amount');
    }
    if (amount > 100_000_000) {
      throw new FinanceValidationError('จำนวนเงินสูงเกินกำหนด', 'amount');
    }

    const rawDate = typeof body.date === 'string' ? body.date.trim() : '';
    const entryDate = rawDate || new Date().toISOString().slice(0, 10);
    if (!isValidIsoDay(entryDate)) {
      throw new FinanceValidationError('รูปแบบวันที่ไม่ถูกต้อง (ต้องเป็น YYYY-MM-DD)', 'date');
    }

    const category =
      typeof body.category === 'string' && body.category.trim() ? body.category.trim().slice(0, 64) : 'อื่น ๆ';
    const note =
      typeof body.note === 'string' && body.note.trim() ? body.note.trim().slice(0, 255) : null;

    return { type, category, title, amount, entryDate, note };
  }
}
