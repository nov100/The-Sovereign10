# The Sovereign

หมากรุกไซไฟนีออน 2.5D (React 19 + Canvas + Vite) แพ็กเป็นแอป Android ด้วย Capacitor

## คำสั่งที่ใช้บ่อย

```bash
npm ci --legacy-peer-deps   # ติดตั้ง (ต้องใช้ Node 24 ขึ้นไป เพราะ Capacitor CLI 9)
npm run dev                 # รันบนเบราว์เซอร์ (พอร์ต 3000)
npm run check               # lint (tsc) + เทสต์ + build
npm test                    # เทสต์กติกา (perft) และบอท
npx cap sync android        # คัดลอกเว็บที่ build แล้วเข้าโปรเจกต์ Android
```

## โครงสร้างหลัก

- `src/engine/rules.ts` กติกาหมากรุกกลาง (ตาเดิน, เข้าป้อม, en passant, เสมอซ้ำ/50 ตา, SAN/FEN/PGN) ใช้ทั้งกระดานและบอท มีเทสต์ perft
- `src/engine/bot.ts` บอท 4 ระดับ (ง่าย/กลาง/ยาก/เซียน) minimax + alpha-beta, quiescence, transposition table, ตำราเปิดเกม
- `src/engine/save.ts` บันทึกเกมที่ค้างไว้ (localStorage)
- `src/components/ChessBoardCanvas.tsx` กระดานและเอฟเฟกต์ทั้งหมด (วาดด้วย Canvas)
- `android/` โปรเจกต์ Android (commit ไว้แล้ว ไม่ต้อง `cap add`)

## Build APK ด้วย GitHub Actions

workflow `.github/workflows/build-apk.yml` จะ lint, เทสต์, build แล้วได้ 2 ไฟล์:

- `The-Sovereign-release-APK` (app-release.apk)
- `The-Sovereign-debug-APK` (app-debug.apk)

ถ้าไม่ตั้ง secrets ไฟล์ release จะเซ็นด้วย debug key (ติดตั้งได้ แต่อัปเดตทับกันข้ามเครื่อง build ที่เซ็นคนละกุญแจไม่ได้)
หากต้องการ release ที่เซ็นด้วยกุญแจของตัวเอง ให้เพิ่ม repository secrets:

| Secret | ความหมาย |
| --- | --- |
| `ANDROID_KEYSTORE_BASE64` | ไฟล์ .keystore เข้ารหัส base64 (`base64 -w0 my.keystore`) |
| `ANDROID_KEYSTORE_PASSWORD` | รหัสผ่าน keystore |
| `ANDROID_KEY_ALIAS` | ชื่อ alias |
| `ANDROID_KEY_PASSWORD` | รหัสผ่านของ key |

เลขเวอร์ชันแอปมาจาก `package.json` และ versionCode มาจากเลขรอบของ workflow
