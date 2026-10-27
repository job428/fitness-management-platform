import liff from '@line/liff';

export async function getLineUserId(liffId: string): Promise<string> {
  if (!liffId) throw new Error('ยังไม่ได้ตั้งค่า LIFF ID');
  await liff.init({ liffId });
  if (!liff.isLoggedIn()) { liff.login(); throw new Error('กำลังเปิดหน้าเข้าสู่ระบบ LINE'); }
  const profile = await liff.getProfile();
  return profile.userId;
}

/**
 * ปิดหน้าต่าง LIFF ทั้งหน้า แล้วกลับไปที่หน้าแชทของ LINE OA
 * นอก LINE (เช่นเปิดในเบราว์เซอร์) จะพยายามปิดแท็บแทน
 */
export function closeLiffWindow(): void {
  try {
    if (liff.isInClient()) {
      liff.closeWindow();
      return;
    }
  } catch {
    // liff ยังไม่ถูก init -> ใช้ทางเลือกด้านล่างแทน
  }
  window.close();
}
