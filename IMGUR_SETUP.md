# Imgur setup (IMGUR_CLIENT_ID)

โปรเจคนี้มี endpoint `POST /api/upload` สำหรับอัปโหลดรูปไปที่ Imgur โดยใช้ `IMGUR_CLIENT_ID`

## ขั้นตอนสร้าง Client ID

1) สมัคร/ล็อกอิน Imgur
2) ไปที่หน้า “Register an application”
   - ถ้าหาไม่เจอ ให้เริ่มจากหน้า Account settings แล้วมองหาเมนู Applications
3) เลือก Authorization type เป็น **Anonymous usage without user authorization** (โดยทั่วไปเพียงพอสำหรับ Client-ID)
4) กรอกชื่อแอปและข้อมูลตามต้องการ แล้วกดสร้าง
5) คัดลอกค่า **Client ID**

## ตั้งค่าในโปรเจค

1) สร้างไฟล์ `.env.local` จาก `env.local.example`
2) ใส่ค่า:

```txt
IMGUR_CLIENT_ID=xxxxxxxxxxxxxxxx
```

## ทดสอบ

- รัน `pnpm dev`
- เรียกใช้งานฟังก์ชันอัปโหลดใบเสร็จ/รูปในหน้าเว็บ (ระบบจะเรียก `/api/upload`)

หมายเหตุ:
- ถ้าตั้งค่า Cloudinary (`CLOUDINARY_*`) ไว้ครบ ระบบจะพยายามอัปโหลดขึ้น Cloudinary เป็นหลักในบาง flow
- ถ้า Imgur “over capacity” ระบบจะตอบกลับ `503` และให้ลองใหม่ภายหลัง


