/**
 * Script สำหรับทดสอบการเชื่อมต่อกับตาราง ClassInformation ใน Airtable
 * ใช้เมื่อต้องการตรวจสอบว่า Table name และ Field names ถูกต้องหรือไม่
 * 
 * รันด้วย: node scripts/test-classes-table.js
 */

require('dotenv').config({ path: '.env.local' });
const Airtable = require('airtable');

// ตรวจสอบ environment variables
if (!process.env.AIRTABLE_API_KEY) {
  console.error('❌ ไม่พบ AIRTABLE_API_KEY ใน .env.local');
  console.error('💡 กรุณาสร้างไฟล์ .env.local และเพิ่ม AIRTABLE_API_KEY');
  process.exit(1);
}

if (!process.env.AIRTABLE_BASE_ID) {
  console.error('❌ ไม่พบ AIRTABLE_BASE_ID ใน .env.local');
  console.error('💡 กรุณาสร้างไฟล์ .env.local และเพิ่ม AIRTABLE_BASE_ID');
  process.exit(1);
}

console.log('🚀 กำลังทดสอบการเชื่อมต่อ Airtable...\n');
console.log(`📋 Base ID: ${process.env.AIRTABLE_BASE_ID}`);
console.log(`📋 API Key: ${process.env.AIRTABLE_API_KEY.substring(0, 10)}...\n`);

// Initialize Airtable with longer timeout
const base = new Airtable({
  apiKey: process.env.AIRTABLE_API_KEY,
  requestTimeout: 60000, // 60 seconds timeout
}).base(process.env.AIRTABLE_BASE_ID);

// ทดสอบการอ่านข้อมูลจากตาราง ClassInformation
async function testClassInformationTable() {
  let retries = 5;
  let lastError;
  
  while (retries > 0) {
    try {
      console.log(`🔍 กำลังทดสอบการอ่านข้อมูลจาก Table "ClassInformation"... (ลองครั้งที่ ${6 - retries}/5)\n`);
      
      const records = await base('ClassInformation')
        .select({
          maxRecords: 10,
        })
        .firstPage();

    console.log(`✅ เชื่อมต่อ Airtable สำเร็จ!`);
    console.log(`📊 พบ ${records.length} records ใน Table "ClassInformation"\n`);

    if (records.length > 0) {
      console.log('📋 ตัวอย่างข้อมูล Record แรก:');
      const firstRecord = records[0];
      console.log('   Record ID:', firstRecord.id);
      console.log('   Fields:', Object.keys(firstRecord.fields));
      console.log('\n   ข้อมูลใน Fields:');
      
      Object.keys(firstRecord.fields).forEach(fieldName => {
        const value = firstRecord.get(fieldName);
        const valueType = Array.isArray(value) ? 'array' : typeof value;
        console.log(`   - ${fieldName}: ${valueType} = ${JSON.stringify(value).substring(0, 100)}`);
      });

      // ตรวจสอบ field class_name
      console.log('\n🔍 กำลังตรวจสอบ field "class_name"...');
      const class_name = firstRecord.get('class_name');
      if (class_name) {
        console.log(`   ✅ พบ field "class_name": "${class_name}"`);
      } else {
        console.log('   ⚠️  ไม่พบ field "class_name"');
        console.log('   💡 ลองตรวจสอบชื่อ field ใน Airtable ว่าตรงกับ "class_name" หรือไม่');
        console.log('   💡 ชื่อ field อาจเป็น: "Class Name", "className", "ชื่อคลาส" หรือชื่ออื่น');
      }

      console.log('\n📋 รายชื่อคลาสทั้งหมด:');
      records.forEach((record, index) => {
        const class_name = record.get('class_name') || record.get('Class Name') || record.get('className') || 'ไม่มีชื่อ';
        console.log(`   ${index + 1}. ${class_name}`);
      });
    } else {
      console.log('⚠️  ตาราง "ClassInformation" ว่างเปล่า (ยังไม่มี records)');
    }

      console.log('\n🎉 ทุกอย่างทำงานได้ปกติ!');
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
    console.error('📋 Error details:', JSON.stringify(lastError, null, 2));
    
    if (lastError.error === 'NOT_FOUND' || lastError.statusCode === 404) {
      console.error('\n💡 คำแนะนำ:');
      console.error('   - ตรวจสอบว่า Base ID ถูกต้อง');
      console.error('   - ตรวจสอบว่า Table "ClassInformation" มีอยู่ใน Base นี้');
      console.error('   - ชื่อ Table ต้องตรงกันทุกตัวอักษร (Case-sensitive)');
      console.error('   - ลองตรวจสอบชื่อ Table ใน Airtable ว่าตรงกับ "ClassInformation" หรือไม่');
    } else if (lastError.error === 'AUTHENTICATION_REQUIRED' || lastError.statusCode === 401 || lastError.statusCode === 403) {
      console.error('\n💡 คำแนะนำ:');
      console.error('   - ตรวจสอบว่า API Key ถูกต้อง');
      console.error('   - ตรวจสอบว่า API Key มีสิทธิ์เข้าถึง Base นี้');
      console.error('   - ถ้าใช้ Personal Access Token ตรวจสอบว่า Token มีสิทธิ์เข้าถึง Base นี้');
    } else if (lastError.code === 'ETIMEDOUT' || lastError.errno === 'ETIMEDOUT') {
      console.error('\n💡 เกิดปัญหา network timeout หลังจากลอง 5 ครั้ง');
      console.error('\n🔧 วิธีแก้ไขปัญหา Network Timeout:');
      console.error('   1. ตรวจสอบการเชื่อมต่ออินเทอร์เน็ต');
      console.error('   2. ตรวจสอบ Firewall/VPN ที่อาจบล็อกการเชื่อมต่อ');
      console.error('   3. ลองปิด VPN หรือ Proxy (ถ้ามี)');
      console.error('   4. ตรวจสอบว่า Airtable API ทำงานปกติ: https://status.airtable.com');
      console.error('   5. ลองใช้ network อื่น (เช่น mobile hotspot)');
      console.error('   6. ตรวจสอบ DNS settings');
      console.error('   7. ลองรันอีกครั้งในภายหลัง (อาจเป็นปัญหาชั่วคราวของ Airtable)');
    } else {
      console.error('\n💡 Error Code:', lastError.error || lastError.code);
      console.error('💡 Status Code:', lastError.statusCode);
    }
    
    process.exit(1);
  }
}

testClassInformationTable();

