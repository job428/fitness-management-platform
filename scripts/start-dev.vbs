' ตัวเรียก start-dev.ps1 แบบไม่มีหน้าต่างเด้ง (ใช้กับ Scheduled Task ตอนล็อกอิน)
Dim sh, script
Set sh = CreateObject("WScript.Shell")
script = "C:\Users\Asus\Documents\Programming\Doing\Dev\fitness-management-platform\scripts\start-dev.ps1"
sh.Run "powershell.exe -NoProfile -ExecutionPolicy Bypass -WindowStyle Hidden -File """ & script & """", 0, False
