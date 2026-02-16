# limitless-class

ระบบลงทะเบียนเรียน Limitless Club

## Features

- ระบบลงทะเบียนเรียน
- บันทึกข้อมูลลง Airtable
- ส่งการแจ้งเตือนผ่าน LINE
- ระบบอนุมัติผ่าน LINE

## Getting started (Local)

### 1) Install dependencies

```bash
pnpm install
```

### 2) Create `.env.local`

- คัดลอกไฟล์ตัวอย่าง:

```bash
copy env.local.example .env.local
```

- จากนั้นกรอกค่าจริงใน `.env.local` (อย่า push ขึ้น git)

### 3) Setup Airtable (optional but recommended)

```bash
pnpm run setup:airtable
pnpm run test:airtable
```

### 4) Run dev server

```bash
pnpm dev
```

## Required environment variables

ดูรายละเอียดตัวแปรทั้งหมดในไฟล์ `env.local.example`

หมายเหตุ:

- **Airtable**: จำเป็นสำหรับการบันทึกข้อมูล/ดึงข้อมูลคลาส
- **LINE**: จำเป็นสำหรับ webhook/แจ้งเตือน/อนุมัติ
- **Cloudinary หรือ Imgur**: สำหรับอัปโหลดใบเสร็จ (ถ้าไม่ตั้งค่า จะอัปโหลดไม่ได้/บาง flow จะข้าม)
- **SMTP**: สำหรับส่งอีเมลอนุมัติ (ถ้าไม่ตั้งค่า ระบบจะข้ามการส่งอีเมล)

## Deploy notes

- โปรเจคนี้อ่านค่า env จาก environment variables (เช่น Vercel) เช่นเดียวกับ `.env.local` ใน local
- ใน `app/api/line-webhook/route.ts` มีลิงก์ `buildRefLink()` ที่เป็น URL แบบ hard-coded หากคุณ deploy โดเมนใหม่ให้แก้ URL ให้ตรงกับระบบของคุณ
