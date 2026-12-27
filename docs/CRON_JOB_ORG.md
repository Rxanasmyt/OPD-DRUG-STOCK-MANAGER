# ตั้งเวลาแจ้งเตือน LINE ให้ตรงเวลาด้วย cron-job.org

ตัวตั้งเวลา (cron) ของ GitHub ในโปรเจกต์นี้ช้าได้ 5–10 ชั่วโมง จึงใช้ **cron-job.org** (ฟรี) ยิงคำสั่งไปสั่งให้ GitHub เริ่มงานตรงเวลาแทน
ตัวตั้งเวลาเดิมของ GitHub ยังอยู่เป็นตัวสำรอง และระบบกันส่งซ้ำในวันเดียวกันให้อัตโนมัติ

เวลาราชการที่ระบบยอมส่ง: **วันทำการ 08:30–16:30 น.** (เสาร์–อาทิตย์ วันหยุดราชการ และนอกเวลานี้ งานจะข้ามเอง แม้ตัวตั้งเวลาจะยิงมาทุกวัน)
วันหยุดพิเศษที่ประกาศเพิ่ม: ใส่ในตัวแปร `HOLIDAYS` ของ GitHub repo (Settings → Variables) คั่นด้วยจุลภาค เช่น `2027-07-20`

## 1) สร้าง token ของ GitHub (ทำเอง ห้ามส่งในแชท)
1. GitHub → รูปโปรไฟล์ → Settings → Developer settings → Personal access tokens → **Fine-grained tokens** → Generate new token
2. Repository access: **Only select repositories** → เลือก `OPD-DRUG-STOCK-MANAGER`
3. Permissions → Repository permissions → **Actions: Read and write** (อย่างอื่นปล่อย No access)
4. ตั้งวันหมดอายุ (เช่น 1 ปี) แล้วจดวันไว้ในปฏิทิน — **ถ้า token หมดอายุ แจ้งเตือนจะหยุดโดยไม่มีเสียง**
5. คัดลอก token เก็บไว้ (ขึ้นต้น `github_pat_...`) วางได้เฉพาะในช่อง header ของ cron-job.org ข้อ 2

## 2) สร้างงานใน cron-job.org (ทำ 4 งาน)
สมัคร/เข้าสู่ระบบที่ cron-job.org → Cronjobs → Create cronjob แล้วตั้งค่าตามตาราง

ทุกงานใช้ค่าเหมือนกัน:
- **Time zone**: `Asia/Bangkok`
- **Request method**: `POST`
- **Advanced → Headers**:
  - `Authorization` : `Bearer <token ของคุณ>`
  - `Accept` : `application/vnd.github+json`
  - `X-GitHub-Api-Version` : `2022-11-28`
  - `Content-Type` : `application/json`
- ผลที่ถูกต้อง: ตอบกลับ **HTTP 204**

| งาน | URL (เปลี่ยนเฉพาะชื่อไฟล์ท้ายสุด) | เวลายิง | Request body |
|---|---|---|---|
| ยาใกล้หมด/ฉุกเฉิน | `https://api.github.com/repos/Rxanasmyt/OPD-DRUG-STOCK-MANAGER/actions/workflows/low-stock-notify.yml/dispatches` | จ–ศ 08:29 | `{"ref":"main","inputs":{"target_time":"08:30"}}` |
| เตือน HOSxP รอบ 1 | `…/workflows/hosxp-reminder.yml/dispatches` | จ–ศ 14:59 | `{"ref":"main","inputs":{"target_time":"15:00","round":"1"}}` |
| เตือน HOSxP รอบ 2 | `…/workflows/hosxp-reminder.yml/dispatches` | จ–ศ 15:59 | `{"ref":"main","inputs":{"target_time":"16:00","round":"2"}}` |
| รายงานคืนยารายเดือน | `…/workflows/monthly-returns-report.yml/dispatches` | วันที่ 1, 2, 3 ของเดือน 08:59 | `{"ref":"main","inputs":{"target_time":"09:00"}}` |

หมายเหตุ:
- งานจะ "รอ" ถึงเวลาเป้าหมายแล้วส่งตรงนาที (ยิง 1 นาทีก่อนเวลา เผื่อ GitHub เริ่มงาน)
- รายงานรายเดือนส่งครั้งเดียวใน "วันทำการแรกของเดือน" (ถ้าวันนั้นส่งไม่สำเร็จ ส่งวันทำการถัดไป) — งาน "ยาใกล้หมด" ที่ยิงทุกเช้าช่วยส่งให้ด้วย เดือนที่ต้นเดือนเป็นวันหยุดยาวจึงไม่หลุด
- เตือน HOSxP จะไม่ส่งถ้าวันนี้ตัดยอดแล้ว และรอบ 2 ข้ามถ้ารอบ 1 เพิ่งส่ง

## 3) ทดสอบ
- ใน cron-job.org กด **Test run** แล้วดูว่าได้ HTTP 204
- GitHub → Actions → เลือกงาน → ต้องมีรันใหม่ขึ้นมา (event: workflow_dispatch) และ log ขึ้น `Waiting … until HH:MM Bangkok time`
- ทดสอบโดยไม่ส่ง LINE: ใส่ `"dry_run":true` ใน inputs (ครั้งเดียว)

## 4) ถ้าไม่ส่ง
- 401/403/404 จาก cron-job.org → token ผิด/หมดอายุ/สิทธิ์ไม่พอ หรือพิมพ์ชื่อ repo/ไฟล์ผิด
- 422 → `inputs` ไม่ตรงกับที่ workflow กำหนด (ดูตารางด้านบน)
- แอปแอดมินจะขึ้นแบนเนอร์แดง "ระบบแจ้งเตือน LINE มีปัญหา" ถ้างานไม่ทำงานเกิน 4 วัน
