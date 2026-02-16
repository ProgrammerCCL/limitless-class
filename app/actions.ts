'use server';

import { v2 as cloudinary } from 'cloudinary';
import Airtable from 'airtable';

// Configure Cloudinary
cloudinary.config({
  cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
  api_key: process.env.CLOUDINARY_API_KEY,
  api_secret: process.env.CLOUDINARY_API_SECRET,
});

// Initialize Airtable
const base = new Airtable({
  apiKey: process.env.AIRTABLE_API_KEY,
}).base(process.env.AIRTABLE_BASE_ID || '');

// Update Registration table with Receipt attachment
async function updateRegistrationReceiptByUuid(uuid: string, attachmentData: { url: string; filename: string }[]) {
  const tableName = process.env.AIRTABLE_TABLE_NAME || 'Registration';
  
  console.log('🔍 Looking for UUID:', uuid);
  console.log('📋 Table name:', tableName);
  
  // First, get all records to see what field names exist
  try {
    const allRecords = await base(tableName)
      .select({ maxRecords: 1 })
      .firstPage();
    
    if (allRecords.length > 0) {
      console.log('📋 Available fields:', Object.keys(allRecords[0].fields));
    }
  } catch (err) {
    console.log('⚠️ Could not fetch sample record');
  }
  
  // Try different field name variations for UUID
  const uuidFieldNames = ['uuid', 'UUID', 'Uuid', 'ref_id', 'refId', 'id'];
  let records: Airtable.Records<Airtable.FieldSet> = [];
  let foundFieldName = '';
  
  for (const fieldName of uuidFieldNames) {
    try {
      console.log(`🔍 Trying field name: ${fieldName}`);
      records = await base(tableName)
        .select({
          filterByFormula: `{${fieldName}} = '${uuid}'`,
          maxRecords: 1,
        })
        .firstPage();
      
      if (records.length > 0) {
        foundFieldName = fieldName;
        console.log(`✅ Found record using field name: ${fieldName}`);
        break;
      } else {
        console.log(`⚠️ No records found with ${fieldName} = '${uuid}'`);
      }
    } catch (err: any) {
      console.log(`❌ Field name ${fieldName} error:`, err.message);
    }
  }

  if (records.length === 0) {
    throw new Error('ไม่พบข้อมูลการลงทะเบียน');
  }

  const recordId = records[0].id;

  // Update Receipt field with attachments
  // Airtable Attachment type requires url, and optionally filename, size, type
  await base(tableName).update(recordId, {
    Receipt: attachmentData.map(att => ({
      url: att.url,
      filename: att.filename || `slip_${Date.now()}.jpg`,
    })) as any,
  });

  console.log('✅ Updated Registration receipt for UUID:', uuid);
}

export async function uploadSlips(formData: FormData) {
  const uuid = formData.get('uuid') as string;
  const files = formData.getAll('slips') as File[];

  if (!uuid || files.length === 0) {
    return { success: false, message: 'กรุณาเลือกรูปภาพสลิป' };
  }

  console.log('📤 Uploading slips for UUID:', uuid);
  console.log('📋 Number of files:', files.length);

  try {
    const uploadPromises = files.filter(f => f.size > 0).map(async (file) => {
      const arrayBuffer = await file.arrayBuffer();
      const buffer = Buffer.from(arrayBuffer);
      
      return new Promise<string>((resolve, reject) => {
        cloudinary.uploader.upload_stream(
          { 
            folder: 'slips',
            resource_type: 'auto'
          },
          (error, result) => {
            if (error) {
              console.error('❌ Cloudinary upload error:', error);
              reject(error);
            } else {
              console.log('✅ Cloudinary upload success:', result?.secure_url);
              resolve(result?.secure_url || '');
            }
          }
        ).end(buffer);
      });
    });

    const urls = await Promise.all(uploadPromises);
    const validUrls = urls.filter(Boolean);

    if (validUrls.length === 0) {
      return { success: false, message: 'ไม่สามารถอัปโหลดรูปภาพได้' };
    }

    const attachmentData = validUrls.map((url, index) => ({ 
      url,
      filename: `slip_${Date.now()}_${index}.jpg` 
    }));

    // Update the record in Registration table by uuid
    await updateRegistrationReceiptByUuid(uuid, attachmentData);
    
    return { success: true, message: 'อัปโหลดสลิปเรียบร้อยแล้ว' };
  } catch (error) {
    console.error('❌ Upload slips error:', error);
    return { success: false, message: 'เกิดข้อผิดพลาดในการอัปโหลด หรือไม่พบข้อมูลการลงทะเบียน (UUID)' };
  }
}

