# ZK9500 Fingerprint Bridge (Dragon Gym)

ตัวกลางบน Windows สำหรับ ZK9500 — แยกจาก sunmi-scanner-bridge

## ทำไมต้องมี
- หน้าเว็บ production อยู่บน Ubuntu (`https://dragongym.kepsap.com`)
- ZK9500 / ZKFinger SDK ใช้ได้เฉพาะ Windows ที่เสียบเครื่องสแกน
- เบราว์เซอร์เรียก SDK ตรง ๆ ไม่ได้
- Bridge นี้รันบนเครื่อง Windows → เปิด HTTP ที่ `127.0.0.1:18787`
- หน้าเว็บเรียก capture/scan ที่ localhost แล้วส่งผล enroll/check-in ไป production API

## ติดตั้ง
1. ติดตั้ง Node.js LTS (ถ้ายังไม่มี)
2. แตกโฟลเดอร์นี้ไว้ถาวร เช่น `C:\Zk9500Bridge`
3. ดับเบิลคลิก `install.cmd` (กด Yes ที่ UAC)
4. ค่า default API: `https://dragongym.kepsap.com/api/v1`
5. ตรวจ health: http://127.0.0.1:18787/api/health

## ใช้งาน
- Enrollment: `https://dragongym.kepsap.com/fingerprints/enrollment` (นิ้วที่ 1/2/3)
- Kiosk: `https://dragongym.kepsap.com/customer-checkin`
- หน้าเว็บหา local bridge อัตโนมัติ (ต้อง Allow local network ถ้า Chrome ถาม)
- วางนิ้วบน ZK9500 — ปี๊บ/ไฟเขียวเฉพาะตอนวางนิ้วหรือสำเร็จ (ไม่กระพริบตอนว่าง)

## Endpoints
- `GET  /api/health`
- `GET  /api/v1/fingerprints/device/progress`
- `POST /api/v1/fingerprints/device/capture`
- `POST /api/v1/fingerprints/device/raw-capture`
- `POST /api/v1/fingerprints/device/scan` (ดึง templates จาก production แล้ว identify + check-in)

## พฤติกรรมล่าสุด
- Enrollment preempt kiosk scan ที่ค้างอยู่
- Device lock ระหว่าง enroll (kiosk หยุดชั่วคราว)
- Identify threshold ต่ำลงเพื่อ match ดีขึ้น
- CORS + Private Network Access สำหรับ production HTTPS → localhost

## ถอนการติดตั้ง
รัน `uninstall.ps1` (แอดมิน)

## หมายเหตุ
- ต้องมีไดรเวอร์/ActiveX ZKFinger ตามที่ Zk9500Poc ใช้
- ไม่ต้องเปิด backend fitness ทั้งก้อนบน Windows สำหรับงานสแกน
- ข้อมูลสมาชิก/บันทึก enrollment ยังอยู่ที่ production API
