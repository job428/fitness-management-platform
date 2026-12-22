# AGENTS.md — Dragon Gym / Fitness Management Platform

> **อ่านไฟล์นี้ก่อนเริ่มงานทุกครั้ง**  
> เอกสารกลางสำหรับ agent หลายตัวที่ช่วย dev ระบบนี้ร่วมกัน  
> อัปเดตล่าสุด: 2026-12-22

ถ้าข้อมูลใน `SYSTEM_ARCHITECTURE.md` ขัดกับไฟล์นี้ **ให้ยึดไฟล์นี้** (architecture เดิมยังไม่ทันตามฟีเจอร์ใหม่)

---

## 1) โปรเจกต์คืออะไร

ระบบจัดการฟิตเนส **Dragon Gym**

| รายการ | ค่า |
| --- | --- |
| โปรเจกต์ | `fitness-management-platform` (monorepo) |
| Production URL | https://dragongym.kepsap.com |
| Path บนเซิร์ฟเวอร์ | `/root/openclaw/workspace/fitness-management-platform` |
| Frontend | React + Vite + TypeScript + Tailwind |
| Backend | Node.js + Express + TypeScript |
| DB | MySQL (`fitness_platform`) |
| Process manager | PM2: `fitness-backend` (port 4000), `fitness-frontend` (`vite preview` port 4173) |
| Reverse proxy | Nginx → `/api/*` → `:4000`, `/` → `:4173` |

---

## 2) โครงสร้างโฟลเดอร์สำคัญ

```text
fitness-management-platform/
  AGENTS.md                 ← ไฟล์นี้ (แหล่งความจริงสำหรับ agent)
  SYSTEM_ARCHITECTURE.md    ← สถาปัตยกรรมเก่า (บางส่วนล้าสมัย)
  TUNNEL.md                 ← โน้ต Tailscale/Windows funnel (dev)
  backend/
    src/
      app.ts                ← mount routes + auth middleware
      config/env.ts
      db/mysql.ts
      modules/
        auth/               ← login, session, admin CRUD
        members/
        packages/
        memberships/
        checkins/
        fingerprints/       ← ZK9500 + enrollments
        line-registration/  ← LIFF สมัคร + อนุมัติ
        line/               ← rich menu link/unlink helpers
        qrcodes/
        scanner/            ← SSE เหตุการณ์สแกน
        settings/           ← LINE OA / payment settings
        reports/
        finance/
        events/
  frontend/
    src/
      App.tsx               ← admin shell + members UI ใหญ่
      LoginPage.tsx
      AdminsPage.tsx
      auth.tsx / api.ts
      LineRegisterPage.tsx / LineCheckInPage.tsx
      CustomerCheckInPage.tsx / ZktSimplePage.tsx
      FingerprintEnrollmentPage.tsx
      ...
```

---

## 3) Auth / สิทธิ์ (สำคัญมาก)

### พฤติกรรม
- หน้า admin ต้องล็อกอินที่ `/login`
- Token เก็บใน `localStorage` key `fitness.admin.token`
- ส่ง `Authorization: Bearer <token>`
- SSE ใช้ `?access_token=` ได้ (เพราะ EventSource ใส่ header ไม่ได้)
- Bootstrap owner ครั้งแรกจาก env:
  - `ADMIN_BOOTSTRAP_USERNAME` (default `admin`)
  - `ADMIN_BOOTSTRAP_PASSWORD`

### API auth
- `POST /api/v1/auth/login`
- `POST /api/v1/auth/logout`
- `GET  /api/v1/auth/me`
- `GET/POST/PUT/DELETE /api/v1/admins`

### Public endpoints (ไม่ต้องล็อกอิน)
กำหนดใน `backend/src/modules/auth/auth.middleware.ts`

- LINE register/config/qr submit
- QR redeem
- check-in create/preview
- fingerprint device/scan endpoints (คีออสก์)
- scanner-events stream/post
- auth login/status

### หน้าที่เป็น public ฝั่ง UI
- `/liff/register`, `/liff/checkin`
- `/customer-checkin`
- `/checkin/kiosk`, `/zkt-test`, `/sunmi-test`

**อย่าบังคับ login กับหน้าคีออสก์/LIFF**

---

## 4) ฟีเจอร์ที่มีแล้ว (สรุป)

### 4.1 Admin console (ล็อกอินแล้ว)
| เมนู | Route | สถานะ |
| --- | --- | --- |
| Dashboard | `/` | มี UI (ตัวเลขบางส่วนยัง mock) |
| สมาชิก | `/members` | CRUD จริง + รายการรออนุมัติ LINE อยู่ด้านบนตาราง + ปุ่มไป enroll ลายนิ้วมือรายคน |
| แพ็กเกจสมาชิก | `/packages` | CRUD จริง |
| มอบแพ็กเกจ | `/assign-membership` | สร้าง membership จริง |
| เช็กอิน | `/checkin` | มอนิเตอร์สแกน/ประวัติ |
| คีออสก์เช็กอิน | `/checkin/kiosk` | หน้าคีออสก์ยังเข้า URL ตรงได้ / มีลิงก์ใต้เมนูเช็กอินเป็น “หน้าจอเช็กอินลูกค้า”; เมนูคีออสก์กับ ZKT Test เอาออกจาก sidebar แล้ว |
| ลงทะเบียนลายนิ้วมือ | `/fingerprints/enrollment` | enroll ZK9500 (เข้าจากปุ่มในหน้ารายการสมาชิก ไม่มีเมนูแยกแล้ว) |
| QR เข้าใช้ฟิตเนส | `/member-qr` | ออก QR ใช้ครั้งเดียว |
| อนุมัติสมาชิก LINE | `/line-payments` | หน้ายังมี route อยู่ แต่เอาเมนูออกแล้ว — อนุมัติจากหน้ารายการสมาชิกแทน |
| รายงาน | `/reports` | overview + CSV + รายรับ/รายจ่าย |
| ตั้งค่า | `/settings` | LINE token/LIFF/Rich Menu/บัญชีรับเงิน |
| แอดมิน | `/admins` | เพิ่ม/แก้/ลบแอดมิน |

Badge ตัวเลขแดงจำนวนรออนุมัติ โชว์ที่เมนู **สมาชิก** และ **อนุมัติสมาชิก LINE**

### 4.2 LINE LIFF
- สมัครสมาชิก: อัปโหลด avatar + สลิป (ย่อรูปฝั่ง browser ก่อนส่ง)
- เมื่ออนุมัติ: สร้าง member + membership + ผูก Rich Menu 2 + พาไป enroll ลายนิ้วมือ
- เช็กอินผ่าน LIFF: ออก QR ให้พนักงานสแกน
- ลบสมาชิก: ปลด Rich Menu + release registration ให้สมัครใหม่ได้

### 4.3 Check-in / Fingerprint / QR
- Check-in ด้วยสมาชิก / QR redeem / ลายนิ้วมือ
- ZK9500: Linux API host สามารถ bridge ไป Windows device (`FINGERPRINT_DEVICE_BRIDGE_URL`)
- Local bridge ที่ Windows มักอยู่ `http://127.0.0.1:18787`
- หน้าจอลูกค้า `/customer-checkin` ฟัง `scanner-events` แบบ SSE

### 4.4 Reports / Finance
- รายงานภาพรวม + export CSV
- บันทึกรายรับ/รายจ่าย

---

## 5) API map (prefix `/api/v1`)

### Auth
- `POST /auth/login` `POST /auth/logout` `GET /auth/me` `GET /auth/status`
- `GET/POST /admins` `PUT/DELETE /admins/:id`

### Core
- `CRUD /members`
- `CRUD /packages`
- `CRUD /memberships` + `GET /members/:memberId/memberships/current`
- `GET/POST /checkins` + `GET /checkins/preview/:memberId`

### LINE registration
- Public: `GET /line-registration/config` `POST /line-registration` `POST /line-registration/qr`
- Admin: `GET /line-registration` `POST .../approve|reject` `DELETE .../:id` `GET .../stream` (SSE)

### Fingerprints / QR / Scanner
- `POST /fingerprints/scan` `POST /fingerprints/device/*` `GET/POST/DELETE /fingerprints/enrollments*`
- `POST /members/:memberId/qr-code` `POST /qr-codes/redeem` (QR **ใช้ซ้ำได้** จนกว่าหมดอายุ 3 ชม.; สแกนซ้ำใน 5 นาทีไม่สร้างเช็กอินซ้ำ)
- `GET /scanner-events/stream` `POST /scanner-events` (SSE ต้อง payload เล็ก; ตัด avatar ออกตอน publish แล้ว เพราะเคยทำให้ `/checkin` ได้ 502)
- `POST /scanner-events/fingerprint` (public) ให้หน้า customer-checkin แจ้งผลสแกนนิ้วไปจอแอดมิน `/checkin` ด้วย เพราะ local Windows bridge ไม่ผ่าน Linux publish
- `GET /kiosk/members/:id/card` (public) สำหรับดึงรูป/ชื่อมาโชว์บนจอเช็กอินหลังสแกน
- หน้า `/customer-checkin` แสดงสถานะแยก: เครื่องอ่านลายนิ้วมือ + เครื่องอ่าน QR Code

### Settings / Reports / Finance
- `GET/PUT /settings/line` + rich-menu create/image/reset
- `GET /reports/overview` `GET /reports/export`
- `GET/POST /finance` `DELETE /finance/:id`

Health (นอก v1 auth): `GET /api/health` `GET /api/health/db`

---

## 6) Deploy / รันบนเครื่องนี้

```bash
cd /root/openclaw/workspace/fitness-management-platform
npm run build
pm2 restart fitness-backend fitness-frontend
```

- Backend รันจาก `backend/dist/server.js`
- Frontend production เสิร์ฟด้วย `npx vite preview --host 0.0.0.0 --port 4173`
- Env จริงอยู่ที่ `backend/.env` (อย่า commit ความลับ)
- Nginx `client_max_body_size 12m` สำหรับอัปโหลดรูปสมัคร
- Express JSON limit `12mb`

### Git state หมายเหตุ
ตอนสร้างเอกสารนี้ working tree มีงาน auth/avatar/LINE ที่ยังไม่ commit (detached HEAD จาก `prod-2026-12-09` / `origin/master` ที่ `005f8d4`)  
อย่า rebase/reset ทิ้งงานเหล่านี้โดยไม่ถามเจ้าของระบบ

---

## 7) ข้อควรรู้ / กับดัก

1. **รูปสมัคร LINE ต้องถูกย่อที่ frontend** (`LineRegisterPage` compress แบบ iterative)  
   - avatar เก็บใน `line_registrations.avatar_data_url` แล้วย้ายไป `members.avatar_url` ตอน approve  
   - `members.avatar_url` ต้องเป็น `LONGTEXT` (เคยพังเพราะ `VARCHAR(255)`)
2. **อย่าส่งรูปใหญ่ใน SSE** — event emit ตัด slip ออกแล้ว; รายการ admin ยังได้ slip สำหรับตรวจ
3. **Cache** — list pending ใส่ `Cache-Control: no-store` แล้ว; ฝั่ง client ควร `cache: 'no-store'`
4. **ลบสมาชิก** จะ `unlinkRichMenu` + `releaseLineRegistrationForMember`  
   ถ้าไม่ทำ LINE จะขึ้น “ลงทะเบียนแล้ว” ตอนสมัครใหม่
5. **คีออสก์/LIFF เป็น public** — อย่าเอา auth ไปปิด
6. `SYSTEM_ARCHITECTURE.md` ยังพูดว่า fingerprint ยังไม่ทำ → **ไม่จริงแล้ว** มี fingerprints + ZK9500 bridge แล้ว
7. Dashboard ยังมีตัวเลข mock บางส่วน — members/packages/checkin หลักใช้ของจริง
8. Phone validation สมาชิกอนุญาต `0` + 8–11 หลัก (รองรับเบอร์ยาวขึ้น)

---

## 8) หน้าตา flow หลัก

```text
ลูกค้า LINE
  → LIFF /liff/register (avatar+slip)
  → admin อนุมัติ (/members หรือ /line-payments)
  → สร้าง member + membership + rich menu
  → enroll fingerprint
  → เข้าฟิตเนสด้วยลายนิ้วมือ / QR / หน้า customer-checkin
```

```text
Admin
  → /login
  → จัดการสมาชิก แพ็กเกจ รายงาน ตั้งค่า LINE แอดมิน
```

---

## 9) ไฟล์ที่มักต้องแก้ตามงาน

| งาน | ไฟล์หลัก |
| --- | --- |
| Auth / กัน API | `backend/src/modules/auth/*`, `backend/src/app.ts`, `frontend/src/auth.tsx`, `frontend/src/api.ts` |
| สมาชิก UI | `frontend/src/App.tsx` (MembersPage) |
| สมัคร LINE | `frontend/src/LineRegisterPage.tsx`, `backend/src/modules/line-registration/*` |
| ลายนิ้วมือ | `frontend/src/FingerprintEnrollmentPage.tsx`, `frontend/src/fingerprintDevice.ts`, `backend/src/modules/fingerprints/*` |
| คีออสก์ลูกค้า | `frontend/src/CustomerCheckInPage.tsx`, `frontend/src/main.tsx` |
| ตั้งค่า LINE | `frontend/src/SettingsPage.tsx`, `backend/src/modules/settings/*` |
| สิทธิ์ public/private | `backend/src/modules/auth/auth.middleware.ts` |

---

## 10) กฎทำงานร่วมกันสำหรับ agent

1. อ่านไฟล์นี้ก่อน แล้วค่อยลงมือ
2. เปลี่ยนพฤติกรรม auth/public endpoint ต้องอัปเดตไฟล์นี้
3. เพิ่มโมดูลใหม่ → เพิ่มในหมวด module + API map
4. Deploy แล้วให้จดคำสั่งที่ใช้จริงไว้ใน PR/สรุปงาน
5. ไม่ใส่ secret/token จริงลงเอกสาร
6. งานเสี่ยง (ลบข้อมูลสมาชิกจริง, เปลี่ยน nginx/pm2 วงกว้าง) ต้องเตือนผู้ใช้ก่อนถ้ายังไม่ได้รับคำสั่งชัด

---

## 11) สถานะงานล่าสุด (2026-12-22)

เสร็จแล้วในรอบนี้:
- ระบบ login + CRUD admin
- กัน API admin ด้วย session token
- badge จำนวนรออนุมัติที่เมนู
- ย่อรูปตอนสมัคร LINE + ขยาย nginx/body limit
- เก็บ avatar ตอนสมัคร/อนุมัติ (แก้ LONGTEXT)
- ย้ายตารางรออนุมัติขึ้นเหนือรายการสมาชิก
- ลบการ์ดสรุป “รออนุมัติจาก LINE” ที่ซ้ำ

ค้าง/น่าทำต่อ (ยังไม่ล็อก):
- commit งาน auth/avatar ที่ยัง uncommitted
- อัปเดต `SYSTEM_ARCHITECTURE.md` ให้ตรงของจริง
- Dashboard ให้ดึงสถิติจริงทั้งหมด
- บังคับเปลี่ยนรหัส bootstrap ตอน login แรก

## Packages duration UX (2026-12-22)
- Create/edit: choose รายวัน / รายเดือน / รายปี first.
- Daily: enter duration days.
- Monthly/Yearly: pick start (default today) + end date; backend still stores durationDays.
- Package codes remain system-generated and hidden from admin UI.

## Member form + visit-days (2026-12-22)
- Package sessionLimit = จำนวนวันใช้งาน (not visit count). Same Bangkok day check-in does not decrement twice.
- Add-member form: hide memberCode + branch; package dropdown loads Active packages from API and assigns membership on create.
