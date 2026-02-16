/**
 * Script สำหรับตรวจสอบ Base ID ที่ตั้งค่าไว้
 * ใช้เมื่อต้องการตรวจสอบว่า Base ID ตรงกับโปรเจคที่ต้องการหรือไม่
 * 
 * รันด้วย: node scripts/check-base-id.js
 */

require('dotenv').config({ path: '.env.local' });

console.log('🔍 กำลังตรวจสอบ Base ID ที่ตั้งค่าไว้...\n');

if (!process.env.AIRTABLE_BASE_ID) {
  console.error('❌ ไม่พบ AIRTABLE_BASE_ID ใน .env.local');
  console.error('\n💡 วิธีตั้งค่า Base ID:');
  console.error('   1. เปิด Airtable Base "limitless class"');
  console.error('   2. ไปที่ Help > API documentation');
  console.error('   3. Copy Base ID (เริ่มต้นด้วย "app...")');
  console.error('   4. เพิ่มในไฟล์ .env.local:');
  console.error('      AIRTABLE_BASE_ID=app...');
  process.exit(1);
}

if (!process.env.AIRTABLE_API_KEY) {
  console.error('❌ ไม่พบ AIRTABLE_API_KEY ใน .env.local');
  process.exit(1);
}

console.log('📋 Base ID ที่ตั้งค่าไว้:', process.env.AIRTABLE_BASE_ID);
console.log('📋 API Key:', process.env.AIRTABLE_API_KEY.substring(0, 10) + '...\n');

console.log('💡 หมายเหตุ:');
console.log('   - Base ID นี้ควรเป็นของโปรเจค "limitless class"');
console.log('   - ถ้า Base ID นี้เป็นของโปรเจค "Queue Master" ต้องเปลี่ยนใหม่');
console.log('\n📝 วิธีหา Base ID ของโปรเจค "limitless class":');
console.log('   1. เปิด Airtable (https://airtable.com)');
console.log('   2. เปิด Base "limitless class"');
console.log('   3. คลิก Help (มุมขวาบน)');
console.log('   4. เลือก "API documentation"');
console.log('   5. Copy Base ID (เริ่มต้นด้วย "app...")');
console.log('   6. เปิดไฟล์ .env.local');
console.log('   7. แก้ไข AIRTABLE_BASE_ID=app... (ใส่ Base ID ใหม่)');
console.log('   8. บันทึกไฟล์และรีสตาร์ท development server\n');

