# Public URL (ถาวร) สำหรับเทส LINE LIFF / Webhook

ใช้ **Tailscale Funnel** แทน ngrok — URL ไม่เปลี่ยนทุกครั้งที่รีสตาร์ท และไม่มีหน้าเตือนคั่นแบบ ngrok ฟรี

## URL ปัจจุบัน

```
https://laptop-un35vkg2.tailcac7ad.ts.net
```

ชี้ไปที่ `http://127.0.0.1:5173` (Vite dev server) และ `/api/*` ถูก proxy ไป backend `:4000` ตามปกติ

## คำสั่งที่ใช้

```bash
# เปิด tunnel (ครั้งเดียว ตั้งค่าแล้วจำไว้ในตัวเครื่อง)
tailscale funnel --bg 5173

# ดูสถานะ
tailscale funnel status

# ปิด
tailscale funnel --https=443 off
```

## LINE Console ที่ต้องตั้ง (ทำครั้งเดียว)

LIFF อยู่บน LINE Login channel `2011806440` (คนละตัวกับ Messaging API `2011806320`)

| LIFF ID | ใช้ทำอะไร | Endpoint URL |
| --- | --- | --- |
| `2011806440-sEauuBzH` | สมัครสมาชิก | `https://laptop-un35vkg2.tailcac7ad.ts.net/liff/register` |
| `2011806440-S5PMPngW` | เช็คอิน | `https://laptop-un35vkg2.tailcac7ad.ts.net/liff/checkin` |

## Auto-start หลังรีบูต (ตั้งไว้แล้ว)

เมื่อล็อกอิน Windows จะมีตัวเรียกอัตโนมัติทำงาน 3 อย่างตามลำดับ:

1. `MySQL` (3306) — ถ้ายังไม่ทำงานจะเปิด `mysqld.exe` ด้วย `my.ini` ของ WAMP ให้ (WAMP ไม่ได้ตั้ง autostart เอง)
2. `backend` (4000) — `scripts/run-backend.cmd`
3. `frontend` (5173) — `scripts/run-frontend.cmd`

ถ้าพอร์ตใดทำงานอยู่แล้วจะข้าม ไม่เปิดซ้ำ

- ตัวเรียก: `%APPDATA%\Microsoft\Windows\Start Menu\Programs\Startup\fitness-platform-dev.vbs`
- ตัวหลัก: `scripts/start-dev.ps1`
- log: `scripts/logs/start-dev.log`, `backend.log`, `frontend.log`

ทดสอบแล้วจริง: ปิด node ทั้ง backend/frontend → รันสคริปต์ → ระบบกลับมาใน ~30 วิ และสแกนเช็กอินผ่าน URL ถาวรได้ตามปกติ

> หมายเหตุ: ใช้ Startup folder แทน Scheduled Task เพราะสร้าง task แบบ onlogon ต้องสิทธิ์ admin

## ข้อควรรู้


- ต้องเปิดเครื่องนี้ทิ้งไว้ + Tailscale service ทำงาน (autostart) + `npm run dev` ที่ `frontend/` รันอยู่
- ถ้าเปลี่ยนชื่อเครื่องหรือย้าย tailnet URL จะเปลี่ยน (แก้ที่ `CORS_ORIGIN` ใน `backend/.env` ด้วย)
- `backend/.env` อนุญาต origin ของ `*.ts.net`, `*.ngrok-free.app`, `*.ngrok-free.dev` ไว้แล้วสำหรับช่วงพัฒนา
