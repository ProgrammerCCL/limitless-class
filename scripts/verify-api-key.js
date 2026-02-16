/**
 * Script สำหรับตรวจสอบว่า API Key มีสิทธิ์เข้าถึง Base หรือไม่
 * 
 * รันด้วย: node scripts/verify-api-key.js
 */

require('dotenv').config({ path: '.env.local' });
const Airtable = require('airtable');

// ตรวจสอบ environment variables
if (!process.env.AIRTABLE_API_KEY) {
  console.error('❌ ไม่พบ AIRTABLE_API_KEY ใน .env.local');
  process.exit(1);
}

if (!process.env.AIRTABLE_BASE_ID) {
  console.error('❌ ไม่พบ AIRTABLE_BASE_ID ใน .env.local');
  process.exit(1);
}

console.log('🔍 กำลังตรวจสอบ API Key และ Base ID...\n');
console.log(`📋 Base ID: ${process.env.AIRTABLE_BASE_ID}`);
console.log(`📋 API Key: ${process.env.AIRTABLE_API_KEY.substring(0, 10)}...\n`);

// Initialize Airtable
const base = new Airtable({
  apiKey: process.env.AIRTABLE_API_KEY,
  requestTimeout: 60000, // เพิ่ม timeout เป็น 60 วินาที
}).base(process.env.AIRTABLE_BASE_ID);

// ทดสอบการเชื่อมต่อ
async function verifyAccess() {
  let retries = 5;
  let lastError;
  
  while (retries > 0) {
    try {
      console.log(`🧪 กำลังทดสอบการเชื่อมต่อกับ Base... (ลองครั้งที่ ${6 - retries}/5)\n`);
      
      // ลองดึงข้อมูลจากตาราง ClassInformation
      const records = await base('ClassInformation')
        .select({
          maxRecords: 1,
        })
        .firstPage();

      console.log('✅ API Key มีสิทธิ์เข้าถึง Base นี้!');
      console.log(`📊 พบ ${records.length} records ในตาราง ClassInformation\n`);
      
      if (records.length > 0) {
        const firstRecord = records[0];
        console.log('📋 ตัวอย่างข้อมูล:');
        console.log('   Record ID:', firstRecord.id);
        console.log('   Fields:', Object.keys(firstRecord.fields));
        if (firstRecord.get('class_name')) {
          console.log('   class_name:', firstRecord.get('class_name'));
        }
      }
      
      console.log('\n💡 API Key นี้สามารถใช้งานได้ ไม่ต้องเปลี่ยน');
      return; // Success, exit function
      
    } catch (error) {
      lastError = error;
      retries--;
      
      // Check if it's a timeout error
      if ((error.code === 'ETIMEDOUT' || error.errno === 'ETIMEDOUT') && retries > 0) {
        console.error(`⏱️  Timeout เกิดขึ้น (เหลือ ${retries} ครั้ง)`);
        console.log('   ⏳ รอ 5 วินาทีแล้วลองอีกครั้ง...\n');
        await new Promise(resolve => setTimeout(resolve, 5000));
        continue;
      }
      
      // If not timeout or no retries left, break and show error
      break;
    }
  }
  
  // If we get here, all retries failed
  if (lastError) {
    console.error('❌ เกิดข้อผิดพลาด:', lastError.message);
    
    if (lastError.error === 'NOT_AUTHORIZED' || lastError.statusCode === 401 || lastError.statusCode === 403) {
      console.error('\n⚠️  API Key ไม่มีสิทธิ์เข้าถึง Base นี้!');
      console.error('\n💡 วิธีแก้ไข:');
      console.error('   1. ไปที่ Airtable (https://airtable.com)');
      console.error('   2. คลิกที่ Profile picture (มุมขวาบน)');
      console.error('   3. เลือก "Developer hub" หรือ "Account"');
      console.error('   4. ไปที่ "Personal access tokens"');
      console.error('   5. สร้าง Token ใหม่หรือแก้ไข Token เดิม');
      console.error('   6. ตรวจสอบว่า Token มีสิทธิ์เข้าถึง Base "limitless class"');
      console.error('   7. Copy Token ใหม่และอัปเดตใน .env.local:');
      console.error('      AIRTABLE_API_KEY=pat...');
    } else if (lastError.error === 'NOT_FOUND' || lastError.statusCode === 404) {
      console.error('\n⚠️  ไม่พบ Table "ClassInformation"');
      console.error('   - ตรวจสอบว่า Base ID ถูกต้อง');
      console.error('   - ตรวจสอบว่าตารางชื่อ "ClassInformation" มีอยู่ใน Base');
    } else if (lastError.code === 'ETIMEDOUT' || lastError.errno === 'ETIMEDOUT') {
      console.error('\n⚠️  เกิดปัญหา network timeout หลังจากลอง 5 ครั้ง');
      console.error('\n🔧 วิธีแก้ไขปัญหา Network Timeout:');
      console.error('   1. ตรวจสอบการเชื่อมต่ออินเทอร์เน็ต');
      console.error('   2. ตรวจสอบ Firewall/VPN ที่อาจบล็อกการเชื่อมต่อ');
      console.error('   3. ลองปิด VPN หรือ Proxy (ถ้ามี)');
      console.error('   4. ตรวจสอบว่า Airtable API ทำงานปกติ: https://status.airtable.com');
      console.error('   5. ลองใช้ network อื่น (เช่น mobile hotspot)');
      console.error('   6. ตรวจสอบ DNS settings');
      console.error('   7. ลองรันอีกครั้งในภายหลัง (อาจเป็นปัญหาชั่วคราวของ Airtable)');
      console.error('\n💡 หมายเหตุ: ปัญหานี้ไม่เกี่ยวกับ API Key');
      console.error('   API Key และ Base ID ดูถูกต้องแล้ว แต่ไม่สามารถเชื่อมต่อได้');
    } else {
      console.error('\n💡 Error details:', JSON.stringify(lastError, null, 2));
    }
    
    process.exit(1);
  }
}

verifyAccess();

