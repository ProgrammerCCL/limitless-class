require('dotenv').config({ path: '.env.local' });
const Airtable = require('airtable');

const base = new Airtable({
  apiKey: process.env.AIRTABLE_API_KEY,
  requestTimeout: 30000,
}).base(process.env.AIRTABLE_BASE_ID || '');

async function listRegistrationFields() {
  try {
    console.log('🔍 กำลังอ่าน field names จากตาราง Registration...\n');
    
    // Try to get records to see field names
    const records = await base('Registration').select({ maxRecords: 10 }).firstPage();
    
    if (records.length > 0) {
      console.log(`✅ พบ ${records.length} records\n`);
      console.log('📋 Field names ที่พบในตาราง Registration:\n');
      
      const firstRecord = records[0];
      const fieldNames = Object.keys(firstRecord.fields);
      
      fieldNames.forEach((fieldName, index) => {
        const value = firstRecord.get(fieldName);
        const valueType = Array.isArray(value) ? 'array' : typeof value;
        console.log(`   ${index + 1}. "${fieldName}" (${valueType})`);
        if (value !== null && value !== undefined) {
          const preview = JSON.stringify(value).substring(0, 50);
          console.log(`      Preview: ${preview}${JSON.stringify(value).length > 50 ? '...' : ''}`);
        }
      });
      
      console.log('\n💡 ใช้ชื่อ field เหล่านี้ในโค้ด API');
    } else {
      console.log('⚠️  ตาราง Registration ยังไม่มี records');
      console.log('💡 กรุณาสร้าง record อย่างน้อย 1 record ใน Airtable ก่อน');
      console.log('💡 หรือตรวจสอบชื่อ field ใน Airtable โดยตรง\n');
      
      // Try to create a test record to see what fields are available
      console.log('🔍 กำลังลองสร้าง test record เพื่อดู field names...\n');
      try {
        // This will fail but will show us what fields are expected
        await base('Registration').create([{
          fields: {
            'test': 'test'
          }
        }]);
      } catch (error) {
        if (error.message && error.message.includes('Unknown field name')) {
          console.log('❌ Error:', error.message);
          console.log('\n💡 กรุณาตรวจสอบชื่อ field ใน Airtable และบอกชื่อ field ที่ถูกต้องมา');
        }
      }
    }
  } catch (error) {
    console.error('❌ Error:', error.message);
    if (error.error === 'NOT_FOUND') {
      console.log('\n💡 ไม่พบตาราง "Registration"');
      console.log('💡 กรุณาตรวจสอบว่า Table name ถูกต้อง');
    }
  }
}

listRegistrationFields();

