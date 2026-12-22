import { FormEvent, useEffect, useState } from 'react';

import { apiFetch, ApiError, type AuthAdmin, type AdminRole, type AdminStatus } from './api';
import { useAuth } from './auth';

type FormState = {
  username: string;
  displayName: string;
  password: string;
  role: AdminRole;
  status: AdminStatus;
};

const emptyForm: FormState = {
  username: '',
  displayName: '',
  password: '',
  role: 'admin',
  status: 'Active',
};

export default function AdminsPage() {
  const { admin: currentAdmin } = useAuth();
  const [items, setItems] = useState<AuthAdmin[]>([]);
  const [message, setMessage] = useState('');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [form, setForm] = useState<FormState>(emptyForm);

  const load = async () => {
    setLoading(true);
    try {
      const payload = await apiFetch<{ data: AuthAdmin[] }>('/admins');
      setItems(payload.data ?? []);
      setMessage('');
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : 'โหลดรายชื่อแอดมินไม่สำเร็จ');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const startCreate = () => {
    setEditingId(null);
    setForm(emptyForm);
  };

  const startEdit = (item: AuthAdmin) => {
    setEditingId(item.id);
    setForm({
      username: item.username,
      displayName: item.displayName,
      password: '',
      role: item.role,
      status: item.status,
    });
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    setSaving(true);
    setMessage(editingId ? 'กำลังบันทึก...' : 'กำลังสร้างแอดมิน...');
    try {
      if (editingId == null) {
        await apiFetch('/admins', {
          method: 'POST',
          body: JSON.stringify({
            username: form.username,
            displayName: form.displayName,
            password: form.password,
            role: form.role,
          }),
        });
        setMessage('สร้างแอดมินสำเร็จ');
      } else {
        await apiFetch(`/admins/${editingId}`, {
          method: 'PUT',
          body: JSON.stringify({
            displayName: form.displayName,
            password: form.password || undefined,
            role: form.role,
            status: form.status,
          }),
        });
        setMessage('บันทึกแอดมินสำเร็จ');
      }
      setForm(emptyForm);
      setEditingId(null);
      await load();
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : 'บันทึกไม่สำเร็จ');
    } finally {
      setSaving(false);
    }
  };

  const onDelete = async (item: AuthAdmin) => {
    if (!window.confirm(`ลบแอดมิน ${item.username} ใช่ไหม?`)) return;
    setMessage('กำลังลบ...');
    try {
      await apiFetch(`/admins/${item.id}`, { method: 'DELETE' });
      setMessage('ลบแอดมินแล้ว');
      if (editingId === item.id) startCreate();
      await load();
    } catch (error) {
      setMessage(error instanceof ApiError ? error.message : 'ลบไม่สำเร็จ');
    }
  };

  return (
    <section className="mx-auto max-w-6xl space-y-6">
      <header>
        <p className="text-sm uppercase tracking-[0.3em] text-cyan-300">Access Control</p>
        <h2 className="mt-2 text-3xl font-semibold text-white">จัดการแอดมิน</h2>
        <p className="mt-2 text-sm text-slate-400">เพิ่ม แก้ไข หรือลบบัญชีผู้ดูแลระบบ Dragon Gym</p>
      </header>

      <div className="grid gap-6 lg:grid-cols-[1.1fr_0.9fr]">
        <div className="rounded-3xl border border-white/10 bg-white/5 p-5">
          <div className="mb-4 flex items-center justify-between gap-3">
            <h3 className="text-lg font-semibold text-white">รายชื่อแอดมิน</h3>
            <button
              type="button"
              onClick={startCreate}
              className="rounded-xl border border-cyan-400/40 px-3 py-2 text-sm text-cyan-200"
            >
              + เพิ่มใหม่
            </button>
          </div>

          {loading ? (
            <p className="text-sm text-slate-400">กำลังโหลด...</p>
          ) : (
            <div className="space-y-3">
              {items.map((item) => (
                <article
                  key={item.id}
                  className="flex flex-col gap-3 rounded-2xl border border-white/10 bg-slate-950/60 p-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div>
                    <p className="font-semibold text-white">
                      {item.displayName}{' '}
                      <span className="text-sm font-normal text-slate-400">@{item.username}</span>
                    </p>
                    <p className="mt-1 text-xs text-slate-400">
                      {item.role} · {item.status}
                      {item.lastLoginAt ? ` · ล็อกอินล่าสุด ${new Date(item.lastLoginAt).toLocaleString('th-TH')}` : ''}
                    </p>
                  </div>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => startEdit(item)}
                      className="rounded-xl border border-white/15 px-3 py-2 text-sm text-slate-200"
                    >
                      แก้ไข
                    </button>
                    <button
                      type="button"
                      onClick={() => void onDelete(item)}
                      disabled={currentAdmin?.id === item.id}
                      className="rounded-xl border border-rose-400/40 px-3 py-2 text-sm text-rose-300 disabled:opacity-40"
                    >
                      ลบ
                    </button>
                  </div>
                </article>
              ))}
              {items.length === 0 ? <p className="text-sm text-slate-400">ยังไม่มีแอดมิน</p> : null}
            </div>
          )}
        </div>

        <form onSubmit={onSubmit} className="rounded-3xl border border-white/10 bg-white/5 p-5 space-y-4">
          <h3 className="text-lg font-semibold text-white">
            {editingId == null ? 'เพิ่มแอดมิน' : `แก้ไขแอดมิน #${editingId}`}
          </h3>

          <label className="block space-y-2">
            <span className="text-sm text-slate-300">ชื่อผู้ใช้</span>
            <input
              value={form.username}
              disabled={editingId != null}
              onChange={(event) => setForm((current) => ({ ...current, username: event.target.value }))}
              className="w-full rounded-xl border border-white/10 bg-slate-900 px-4 py-3 text-white disabled:opacity-60"
              required={editingId == null}
            />
          </label>

          <label className="block space-y-2">
            <span className="text-sm text-slate-300">ชื่อที่แสดง</span>
            <input
              value={form.displayName}
              onChange={(event) => setForm((current) => ({ ...current, displayName: event.target.value }))}
              className="w-full rounded-xl border border-white/10 bg-slate-900 px-4 py-3 text-white"
              required
            />
          </label>

          <label className="block space-y-2">
            <span className="text-sm text-slate-300">
              รหัสผ่าน {editingId != null ? '(เว้นว่างถ้าไม่เปลี่ยน)' : ''}
            </span>
            <input
              type="password"
              value={form.password}
              onChange={(event) => setForm((current) => ({ ...current, password: event.target.value }))}
              className="w-full rounded-xl border border-white/10 bg-slate-900 px-4 py-3 text-white"
              required={editingId == null}
              minLength={editingId == null ? 8 : undefined}
            />
          </label>

          <label className="block space-y-2">
            <span className="text-sm text-slate-300">บทบาท</span>
            <select
              value={form.role}
              onChange={(event) => setForm((current) => ({ ...current, role: event.target.value as AdminRole }))}
              className="w-full rounded-xl border border-white/10 bg-slate-900 px-4 py-3 text-white"
            >
              <option value="admin">admin</option>
              <option value="owner">owner</option>
            </select>
          </label>

          {editingId != null ? (
            <label className="block space-y-2">
              <span className="text-sm text-slate-300">สถานะ</span>
              <select
                value={form.status}
                onChange={(event) =>
                  setForm((current) => ({ ...current, status: event.target.value as AdminStatus }))
                }
                className="w-full rounded-xl border border-white/10 bg-slate-900 px-4 py-3 text-white"
              >
                <option value="Active">Active</option>
                <option value="Disabled">Disabled</option>
              </select>
            </label>
          ) : null}

          <button
            type="submit"
            disabled={saving}
            className="w-full rounded-2xl bg-cyan-400 px-5 py-3 font-semibold text-slate-950 disabled:opacity-50"
          >
            {saving ? 'กำลังบันทึก...' : editingId == null ? 'สร้างแอดมิน' : 'บันทึกการแก้ไข'}
          </button>
          <p className="text-sm text-slate-300">{message}</p>
        </form>
      </div>
    </section>
  );
}
