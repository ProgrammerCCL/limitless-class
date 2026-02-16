import { NextRequest, NextResponse } from 'next/server';
import Airtable from 'airtable';
import { randomUUID } from 'crypto';

// Force dynamic rendering for this route
export const dynamic = 'force-dynamic';

// Initialize Airtable with longer timeout
const base = new Airtable({
  apiKey: process.env.AIRTABLE_API_KEY,
  requestTimeout: 60000, // 60 seconds
}).base(process.env.AIRTABLE_BASE_ID || '');

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const {
      students, // array of student data
      selectedPayer, // name of person who paid
      selectedPhone, // phone of person who paid (first student)
      selectedSale, // name of sale person
      totalPrice, // total price
      receiptFile, // base64 image data (optional)
      discountCode, // discount code (optional)
      discountAmount, // discount amount (optional)
    } = body;

    // Validate required fields
    if (!students || students.length === 0) {
      return NextResponse.json(
        { error: 'ไม่มีข้อมูลผู้ลงทะเบียน' },
        { status: 400 }
      );
    }

    if (!selectedPayer) {
      return NextResponse.json(
        { error: 'กรุณาเลือกผู้จ่ายเงิน' },
        { status: 400 }
      );
    }

    // receiptFile is now optional - no validation required

    // Generate UUID
    const uuid = randomUUID();

    // Upload receipt to Cloudinary first
    let receiptUrl = '';
    if (receiptFile && receiptFile.base64) {
      try {
        const CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME;
        const CLOUDINARY_API_KEY = process.env.CLOUDINARY_API_KEY;
        const CLOUDINARY_API_SECRET = process.env.CLOUDINARY_API_SECRET;

        if (CLOUDINARY_CLOUD_NAME && CLOUDINARY_API_KEY && CLOUDINARY_API_SECRET) {
          const uploadUrl = `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`;
          const timestamp = Math.round(new Date().getTime() / 1000);
          
          // Generate signature
          const { createHash } = await import('crypto');
          const signatureString = `timestamp=${timestamp}${CLOUDINARY_API_SECRET}`;
          const signature = createHash('sha1').update(signatureString).digest('hex');
          
          const params = new URLSearchParams();
          params.append('file', `data:${receiptFile.type || 'image/jpeg'};base64,${receiptFile.base64}`);
          params.append('timestamp', timestamp.toString());
          params.append('api_key', CLOUDINARY_API_KEY);
          params.append('signature', signature);

          const cloudinaryResponse = await fetch(uploadUrl, {
            method: 'POST',
            body: params,
          });

          const cloudinaryData = await cloudinaryResponse.json();
          if (cloudinaryResponse.ok && cloudinaryData.secure_url) {
            receiptUrl = cloudinaryData.secure_url;
          }
        }
      } catch (uploadError) {
        console.error('Error uploading receipt to Cloudinary:', uploadError);
        // Continue even if upload fails
      }
    }

    // Prepare receipt attachment for Airtable
    const receiptAttachment = receiptUrl ? [{ url: receiptUrl }] : [];

    // Get current date/time
    const now = new Date();
    const createAt = now.toISOString();

    // 1. Create record in Registration table
    // Try multiple field name variations based on common Airtable naming patterns
    const tryFieldNames = async (fieldVariations: string[], value: any) => {
      for (const fieldName of fieldVariations) {
        try {
          const testRecord = await base('Registration').create([
            {
              fields: {
                [fieldName]: value,
              },
            },
          ]);
          // If successful, delete test record and return field name
          await base('Registration').destroy([testRecord[0].id]);
          return fieldName;
        } catch (error: any) {
          if (error.error === 'UNKNOWN_FIELD_NAME') {
            continue; // Try next variation
          }
          throw error; // Other errors should be thrown
        }
      }
      return null;
    };

    // Common field name variations to try
    const nameFieldVariations = [
      'A name regis',  // Try with space instead of underscore first
      'A name_regis',
      'name_regis',
      'name regis',
      'Name Regis',
      'Name',
      'Payer Name',
      'payer_name',
      'A name_regis',  // Original
    ];

    const qtyFieldVariations = [
      '# qty',
      '#qty',
      'qty',
      'Qty',
      'Quantity',
      'quantity',
    ];

    const createAtFieldVariations = [
      'create_at',
      'create at',
      'Create At',
      'created_at',
      'Created At',
      'createdAt',
    ];

    const receiptFieldVariations = [
      'Receipt',
      'receipt',
      'Receipt Image',
      'receipt_image',
    ];

    const priceFieldVariations = [
      '$ Total Price',
      '$ TotalPrice',
      'Total Price',
      'total_price',
      'TotalPrice',
      'Price',
    ];

    const statusFieldVariations = [
      'Status',
      'status',
      'status_regis',
      'Status Regis',
    ];

    const saleFieldVariations = [
      'name_sale',
      'name sale',
      'Name Sale',
      'Sale Name',
    ];

    // Function to find correct field name by trying variations
    const findFieldName = async (variations: string[], testValue: any): Promise<string | null> => {
      for (const fieldName of variations) {
        try {
          // Try to create a test record with this field
          const testRecord = await base('Registration').create([
            {
              fields: {
                uuid: uuid, // Always include uuid as it's likely correct
                [fieldName]: testValue,
              },
            },
          ]);
          // If successful, delete test record and return field name
          await base('Registration').destroy([testRecord[0].id]);
          return fieldName;
        } catch (error: any) {
          if (error.error === 'UNKNOWN_FIELD_NAME' && error.message.includes(fieldName)) {
            continue; // This field name is wrong, try next
          }
          // If error is about uuid or other field, this field name might be correct
          if (error.error !== 'UNKNOWN_FIELD_NAME' || !error.message.includes(fieldName)) {
            // This field name might be correct, but another field is wrong
            // Try to clean up if record was created
            try {
              const records = await base('Registration').select({
                filterByFormula: `{uuid} = "${uuid}"`,
                maxRecords: 1
              }).firstPage();
              if (records.length > 0) {
                await base('Registration').destroy([records[0].id]);
              }
            } catch {}
            return fieldName; // Assume this field name is correct
          }
        }
      }
      return null;
    };

    // Build registration fields - try most common field name first
    // If it fails, error message will tell us which field is wrong
    const registrationFields: Record<string, any> = {
      uuid: uuid,
      // Try 'A name regis' with space first (most likely based on Airtable UI)
      'A name regis': selectedPayer,
      'Phone_regis': selectedPhone || '',
      '# qty': students.length,
      'create_at': createAt,
      '$ Total Price': totalPrice,
      'Status': 'Pending',
      'name_sale': selectedSale || '',
    };

    if (receiptAttachment.length > 0) {
      registrationFields['Receipt'] = receiptAttachment;
    }

    let registrationRecord;
    let lastError: any = null;
    
    // Try creating with different field name variations
    // Note: "A" and "#" in Airtable UI are field type indicators, not part of the field name
    // So "A uuid" means field name is "uuid" with type "Single line text"
    // And "# qty" means field name is "qty" with type "Number"
    const fieldNameAttempts = [
      { uuid: 'uuid', name: 'name_regis', qty: 'qty', receipt: 'Receipt', price: 'Total Price', status: 'Status' },
      { uuid: 'uuid', name: 'name regis', qty: 'qty', receipt: 'Receipt', price: 'Total Price', status: 'Status' },
      { uuid: 'uuid', name: 'name_regis', qty: 'qty', receipt: 'Receipt', price: '$ Total Price', status: 'Status' },
      { uuid: 'A uuid', name: 'A name_regis', qty: '# qty', receipt: 'Receipt', price: 'Total Price', status: 'Status' },
      { uuid: 'uuid', name: 'A name_regis', qty: 'qty', receipt: 'Receipt', price: 'Total Price', status: 'Status' },
    ];

    // Retry logic for timeout errors
    const createWithRetry = async (fields: Record<string, any>, maxRetries = 3) => {
      let retries = maxRetries;
      while (retries > 0) {
        try {
          return await base('Registration').create([
            {
              fields: fields,
            },
          ]);
        } catch (error: any) {
          retries--;
          // If it's a timeout error and we have retries left, wait and retry
          if ((error?.code === 'ETIMEDOUT' || error?.errno === 'ETIMEDOUT' || error?.type === 'system') && retries > 0) {
            console.log(`Timeout error, retrying... (${maxRetries - retries}/${maxRetries})`);
            await new Promise(resolve => setTimeout(resolve, 2000)); // Wait 2 seconds before retry
            continue;
          }
          throw error; // Re-throw if not timeout or no retries left
        }
      }
      throw new Error('Max retries exceeded');
    };

    for (const attempt of fieldNameAttempts) {
      try {
        const fields: Record<string, any> = {
          [attempt.uuid]: uuid,
          [attempt.name]: selectedPayer,
          'Phone_regis': selectedPhone || '',
          [attempt.qty]: students.length,
          'create_at': createAt,
          [attempt.price]: totalPrice,
          [attempt.status]: 'Pending',
        };

        if (receiptAttachment.length > 0) {
          fields[attempt.receipt] = receiptAttachment;
        }

        registrationRecord = await createWithRetry(fields);
        
        // Success! Break out of loop
        break;
      } catch (createError: any) {
        lastError = createError;
        // If we get UNKNOWN_FIELD_NAME error, try next variation
        if (createError.error === 'UNKNOWN_FIELD_NAME') {
          const errorField = createError.message.match(/Unknown field name: "([^"]+)"/)?.[1];
          console.log(`Field name "${errorField}" not found, trying next variation...`);
          continue; // Try next field name variation
        }
        // If it's a timeout error, try next field name variation
        if (createError?.code === 'ETIMEDOUT' || createError?.errno === 'ETIMEDOUT' || createError?.type === 'system') {
          console.log('Timeout error, trying next field name variation...');
          continue; // Try next field name variation
        }
        // Other errors should be thrown
        throw createError;
      }
    }

    // If all attempts failed, return helpful error
    if (!registrationRecord) {
      if (lastError) {
        const errorField = lastError.message.match(/Unknown field name: "([^"]+)"/)?.[1];
        return NextResponse.json(
          {
            error: 'ชื่อ field ใน Airtable ไม่ถูกต้อง',
            details: lastError.message,
            problematicField: errorField,
            hint: `กรุณาตรวจสอบชื่อ field "${errorField}" ในตาราง Registration ใน Airtable`,
            hint2: 'กรุณาบอกชื่อ field ที่ถูกต้องมา หรือตรวจสอบว่า field names ใน Airtable ตรงกับที่ระบุไว้หรือไม่',
            triedVariations: fieldNameAttempts.map(a => a.name),
          },
          { status: 422 }
        );
      }
      return NextResponse.json(
        {
          error: 'ไม่สามารถสร้าง record ใน Registration table ได้',
        },
        { status: 500 }
      );
    }

    const registrationId = registrationRecord[0].id;

    // Parse selectedDateTime like:
    // - "2025/12/20 09.00 - 16.30"
    // - "2025-12-20 09:00 - 16:30"
    // We store BillingInformation.date as a DateTime (start time) when available.
    const parseSelectedDateTimeToIso = (selectedDateTime?: string): string | undefined => {
      if (!selectedDateTime) return undefined;

      const dateMatch = selectedDateTime.match(/(\d{4})[\/\-](\d{1,2})[\/\-](\d{1,2})/);
      if (!dateMatch) return undefined;

      const year = dateMatch[1];
      const month = dateMatch[2].padStart(2, '0');
      const day = dateMatch[3].padStart(2, '0');
      const ymd = `${year}-${month}-${day}`;

      // Try to extract start time (accept 09.00 or 09:00)
      const timeMatch = selectedDateTime.match(/(\d{1,2})[.:](\d{2})\s*-\s*(\d{1,2})[.:](\d{2})/);
      if (!timeMatch) {
        // Date-only (Airtable Date field accepts YYYY-MM-DD)
        return ymd;
      }

      const startHour = timeMatch[1].padStart(2, '0');
      const startMin = timeMatch[2].padStart(2, '0');
      // Store in Asia/Bangkok (+07:00) then convert to ISO for Airtable API
      const iso = new Date(`${ymd}T${startHour}:${startMin}:00+07:00`).toISOString();
      return iso;
    };

    // 2. Create records in BillingInformation table for each student
    // Each student gets their own record, but all share the same uuid from Registration
    const billingRecords = students.map((student: any) => {
      const classDate = parseSelectedDateTimeToIso(student.selectedDateTime);

      return {
        fields: {
          uuid: uuid, // Same uuid for all students in the same registration
          full_name_certificate: `${student.firstName} ${student.lastName}`,
          phone_num: student.phone || '',
          name_class: student.selectedClassName || '',
          ...(classDate && { date: classDate }),
          user_email: student.email || '',
          name_sale: selectedSale || '',
        },
      };
    });

    // Batch create billing records (Airtable allows up to 10 records per batch)
    // With retry logic for timeout errors
    const createBillingWithRetry = async (batch: any[], maxRetries = 3) => {
      let retries = maxRetries;
      while (retries > 0) {
        try {
          return await base('BillingInformation').create(batch);
        } catch (error: any) {
          retries--;
          // If it's a timeout error and we have retries left, wait and retry
          if ((error?.code === 'ETIMEDOUT' || error?.errno === 'ETIMEDOUT' || error?.type === 'system') && retries > 0) {
            console.log(`Timeout error creating billing records, retrying... (${maxRetries - retries}/${maxRetries})`);
            await new Promise(resolve => setTimeout(resolve, 2000)); // Wait 2 seconds before retry
            continue;
          }
          throw error; // Re-throw if not timeout or no retries left
        }
      }
      throw new Error('Max retries exceeded');
    };

    const batchSize = 10;
    const billingPromises = [];
    for (let i = 0; i < billingRecords.length; i += batchSize) {
      const batch = billingRecords.slice(i, i + batchSize);
      billingPromises.push(createBillingWithRetry(batch));
    }

    await Promise.all(billingPromises);

    // 3. Send LINE notification with approval buttons
    console.log('\n' + '='.repeat(60));
    console.log('📱 LINE Notification Process Started');
    console.log('='.repeat(60));
    
    const lineChannelAccessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
    const lineGroupId = process.env.LINE_GROUP_ID;
    const lineUserId = process.env.LINE_USER_ID;
    const lineTo = lineGroupId || lineUserId;

    console.log('🔍 Checking LINE credentials...');
    console.log(`   LINE_CHANNEL_ACCESS_TOKEN: ${lineChannelAccessToken ? '✅ Set (' + lineChannelAccessToken.substring(0, 20) + '...)' : '❌ Not set'}`);
    console.log(`   LINE_GROUP_ID: ${lineGroupId ? '✅ Set (' + lineGroupId + ')' : '❌ Not set'}`);
    console.log(`   LINE_USER_ID: ${lineUserId ? '✅ Set (' + lineUserId + ')' : '❌ Not set'}`);

    if (!lineChannelAccessToken) {
      console.error('❌ LINE_CHANNEL_ACCESS_TOKEN is not configured in environment variables');
      console.error('💡 Please set LINE_CHANNEL_ACCESS_TOKEN in Vercel environment variables');
    }

    if (!lineTo) {
      console.error('❌ LINE target is not configured (missing LINE_GROUP_ID and LINE_USER_ID)');
      console.error('💡 Please set LINE_GROUP_ID (recommended) or LINE_USER_ID in Vercel environment variables');
    }

    if (lineChannelAccessToken && lineTo) {
      try {
        console.log('✅ LINE credentials found, preparing message...');
        
        // Format registration summary message
        let lineMessage = `📚 การลงทะเบียนเรียนใหม่\n\n`;
        lineMessage += `👤 ผู้จ่ายเงิน: ${selectedPayer}\n`;
        lineMessage += `👥 จำนวนผู้เรียน: ${students.length} คน\n`;
        lineMessage += `💰 ราคารวม: ${totalPrice.toLocaleString('th-TH')} บาท\n`;
        
        if (selectedSale) {
          lineMessage += `👨‍💼 Sale: ${selectedSale}\n`;
        }
        
        lineMessage += `\n📋 รายชื่อผู้เรียน:\n`;
        students.forEach((student: any, index: number) => {
          lineMessage += `${index + 1}. ${student.firstName} ${student.lastName}\n`;
          lineMessage += `   📧 อีเมล: ${student.email || '-'}\n`;
          lineMessage += `   📚 คลาส: ${student.selectedClassName || '-'}\n`;
          if (student.selectedDateTime) {
            lineMessage += `   📅 วันที่: ${student.selectedDateTime}\n`;
          }
          lineMessage += `\n`;
        });
        
        lineMessage += `🆔 UUID: ${uuid}\n`;
        lineMessage += `⏰ เวลาที่ทำรายการ: ${new Date().toLocaleString('th-TH')}\n`;
        lineMessage += `\n🔗 ลิงก์ดำเนินการ:\nhttps://limitless-app-s2.vercel.app/create/id?refid=${encodeURIComponent(uuid)}\n`;

        console.log('📝 Message prepared, length:', lineMessage.length, 'characters');

        // Prepare LINE message with approval buttons
        const linePayload: any = {
          to: lineTo,
          messages: [
            {
              type: 'text',
              text: lineMessage,
            },
          ],
        };

        // Add receipt image if available
        if (receiptUrl) {
          console.log('📷 Adding receipt image to LINE message:', receiptUrl);
          linePayload.messages.push({
            type: 'image',
            originalContentUrl: receiptUrl,
            previewImageUrl: receiptUrl,
          });
        }

        // Add template message with approve/cancel buttons
        linePayload.messages.push({
          type: 'template',
          altText: 'กรุณาเลือกอนุมัติหรือยกเลิกการลงทะเบียน',
          template: {
            type: 'buttons',
            text: 'กรุณาเลือกอนุมัติหรือยกเลิกการลงทะเบียน',
            actions: [
              {
                type: 'postback',
                label: '✅ อนุมัติ',
                data: `action=approve_registration&recordId=${registrationId}&uuid=${uuid}`,
                displayText: 'อนุมัติการลงทะเบียน',
              },
              {
                type: 'postback',
                label: '❌ ยกเลิก',
                data: `action=cancel_registration&recordId=${registrationId}&uuid=${uuid}`,
                displayText: 'ยกเลิกการลงทะเบียน',
              },
            ],
          },
        });

        console.log('📤 Sending LINE message to:', lineUserId);
        console.log('📦 Payload messages count:', linePayload.messages.length);
        console.log('📋 Postback data for approve:', `action=approve_registration&recordId=${registrationId}&uuid=${uuid}`);

        // Send to LINE Messaging API - use await to catch errors properly
        const lineResponse = await fetch('https://api.line.me/v2/bot/message/push', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${lineChannelAccessToken}`,
          },
          body: JSON.stringify(linePayload),
        });

        const lineData = await lineResponse.json();

        if (!lineResponse.ok) {
          console.error('❌ LINE Messaging API error:');
          console.error('   Status:', lineResponse.status, lineResponse.statusText);
          console.error('   Response:', JSON.stringify(lineData, null, 2));
          console.error('   Error details:', lineData.message || 'Unknown error');
        } else {
          console.log('✅ LINE notification sent successfully!');
          console.log('   Response:', JSON.stringify(lineData, null, 2));
        }
      } catch (lineError: any) {
        // Log error but don't fail the registration
        console.error('❌ Error sending LINE notification:');
        console.error('   Error type:', lineError?.constructor?.name || typeof lineError);
        console.error('   Error message:', lineError?.message || String(lineError));
        console.error('   Error stack:', lineError?.stack || 'No stack trace');
        console.error('   Full error:', JSON.stringify(lineError, Object.getOwnPropertyNames(lineError), 2));
      }
    } else {
      console.warn('⚠️ LINE credentials not configured - skipping LINE notification');
      console.warn('💡 To enable LINE notifications, set LINE_CHANNEL_ACCESS_TOKEN and LINE_USER_ID in Vercel environment variables');
    }
    
    console.log('='.repeat(60));
    console.log('📱 LINE Notification Process Completed');
    console.log('='.repeat(60) + '\n');

    // อัพเดท uses_count ใน discount_codes table ถ้ามีการใช้รหัสส่วนลด
    if (discountCode && discountCode.trim()) {
      try {
        console.log(`🎟️ Updating discount code usage: ${discountCode}`);
        
        // ค้นหารหัสส่วนลด
        const discountRecords = await base('discount_codes').select({
          filterByFormula: `{uuid} = "${discountCode.trim()}"`,
          maxRecords: 1,
        }).firstPage();

        if (discountRecords.length > 0) {
          const discountRecord = discountRecords[0];
          const currentUsesCount = (discountRecord.fields['uses_count'] as number) || 0;
          const newUsesCount = currentUsesCount + 1;

          // อัพเดท uses_count
          await base('discount_codes').update([
            {
              id: discountRecord.id,
              fields: {
                uses_count: newUsesCount,
              },
            },
          ]);

          console.log(`✅ Discount code ${discountCode} usage updated: ${currentUsesCount} → ${newUsesCount}`);
        } else {
          console.warn(`⚠️ Discount code ${discountCode} not found in Airtable`);
        }
      } catch (discountError: any) {
        // ไม่ให้ error นี้ทำให้ registration fail
        console.error('❌ Error updating discount code usage:', discountError);
        console.error('   This error will not prevent registration from completing');
      }
    }

    return NextResponse.json(
      {
        success: true,
        message: 'บันทึกข้อมูลสำเร็จ',
        registrationId: registrationId,
        uuid: uuid,
        studentsCount: students.length,
        billingRecordsCount: billingRecords.length,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('Error registering:', error);
    
    // Handle timeout errors specifically
    if (error?.code === 'ETIMEDOUT' || error?.errno === 'ETIMEDOUT' || error?.type === 'system') {
      return NextResponse.json(
        {
          error: 'การเชื่อมต่อกับ Airtable หมดเวลา',
          details: 'กรุณาลองใหม่อีกครั้ง หรือตรวจสอบการเชื่อมต่ออินเทอร์เน็ต',
          hint: 'การเชื่อมต่อใช้เวลานานเกินไป อาจเป็นเพราะ network หรือ Airtable API ช้า',
        },
        { status: 504 }
      );
    }
    
    return NextResponse.json(
      {
        error: 'ไม่สามารถบันทึกข้อมูลได้',
        details: error instanceof Error ? error.message : 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ',
      },
      { status: 500 }
    );
  }
}

