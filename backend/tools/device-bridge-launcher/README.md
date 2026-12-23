# Dragon Gym — Device Bridge Launcher

ตรวจ **ZK9500 bridge** + **Sunmi scanner bridge** ก่อนเปิดเว็บ

## ใช้ยังไง
1. ดับเบิลคลิก `DragonGym-DeviceCheck.cmd`
2. อ่านสถานะ / รหัส error
3. (ถ้าต้องการ) กด **พยายามเริ่ม Bridge**
4. กด **ตกลง · เปิดเว็บ** → เปิด Google Chrome ที่ `https://dragongym.kepsap.com/`

## รหัส error

### ZK9500
| รหัส | ความหมาย |
| --- | --- |
| ZK-OK | พร้อม |
| ZK-E01 | ยังไม่พบชุดติดตั้ง bridge |
| ZK-E02 | ไม่พบ Zk9500Poc.exe |
| ZK-E03 | ยังไม่เสียบ USB ZK9500 |
| ZK-E04 | health ตอบแต่ pocFound=false |
| ZK-E05 | service name ผิด |
| ZK-E06 | health JSON ผิดรูป |
| ZK-E07 | bridge ไม่รันที่ :18787 |

### Sunmi
| รหัส | ความหมาย |
| --- | --- |
| SM-OK | พร้อม |
| SM-E01 | ยังไม่พบชุดติดตั้ง |
| SM-E02 | ไม่พบ SunmiInterception.exe |
| SM-E03 | ยังไม่มี interception.sys (driver) |
| SM-E04 | ยังไม่เสียบ USB Sunmi |
| SM-E05 | โปรเซสไม่ทำงาน |
| SM-E06 | API ยังชี้ localhost:4000 |

### อื่น ๆ
| รหัส | ความหมาย |
| --- | --- |
| CHR-OK | พบ Chrome |
| CHR-E01 | ไม่พบ Chrome (จะเปิดด้วย default browser) |

ปุ่ม **คัดลอกรหัส/รายงาน** สำหรับส่งมาวิเคราะห์
