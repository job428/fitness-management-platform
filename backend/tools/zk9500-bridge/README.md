# ZK9500 Fingerprint Bridge (Dragon Gym)

ตัวกลางบน Windows สำหรับ ZK9500 — แนวเดียวกับ sunmi-scanner-bridge

## ทำไมต้องมี
- หน้าเว็บ production อยู่บน Ubuntu (`https://dragongym.kepsap.com`)
- ZK9500 / ZKFinger SDK ใช้ได้เฉพาะ Windows ที่เสียบเครื่องสแกน
- เบราว์เซอร์เรียก SDK ตรง ๆ ไม่ได้
- Bridge นี้รันบนเครื่อง Windows → เปิด HTTP ที่ `127.0.0.1:18787`
- หน้าเว็บเรียก capture/progress ที่ localhost แล้วส่งผล enroll ไป production API

## ติดตั้ง
1. ติดตั้ง Node.js LTS (ถ้ายังไม่มี)
2. ดับเบิลคลิก `install.cmd` (กด Yes ที่ UAC)
3. ค่า default API: `https://dragongym.kepsap.com/api/v1`
4. ตรวจ health: http://127.0.0.1:18787/api/health

## ใช้งาน
- เปิด `https://dragongym.kepsap.com/fingerprints/enrollment`
- หน้าเว็บจะหา local bridge อัตโนมัติ
- วางนิ้วบน ZK9500 ตามรอบที่กำหนด

## Endpoints
- `GET  /api/health`
- `GET  /api/v1/fingerprints/device/progress`
- `POST /api/v1/fingerprints/device/capture`
- `POST /api/v1/fingerprints/device/raw-capture`

## ถอนการติดตั้ง
รัน `uninstall.ps1` (แอดมิน)

## หมายเหตุ
- ต้องมีไดรเวอร์/ActiveX ZKFinger ตามที่ Zk9500Poc ใช้
- ไม่ต้องเปิด backend fitness ทั้งก้อนบน Windows สำหรับงานสแกน
- ข้อมูลสมาชิก/บันทึก enrollment ยังอยู่ที่ production API
