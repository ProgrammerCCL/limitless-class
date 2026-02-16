import { NextRequest, NextResponse } from 'next/server';
import Airtable from 'airtable';

// Force dynamic rendering for this route
export const dynamic = 'force-dynamic';

// Initialize Airtable with timeout configuration
const base = new Airtable({
  apiKey: process.env.AIRTABLE_API_KEY,
  requestTimeout: 30000, // 30 seconds timeout
}).base(process.env.AIRTABLE_BASE_ID || '');

export async function GET(request: NextRequest) {
  try {
    // Verify Base ID is set
    if (!process.env.AIRTABLE_BASE_ID) {
      return NextResponse.json(
        { 
          error: 'AIRTABLE_BASE_ID ไม่ได้ตั้งค่า',
          details: 'กรุณาตั้งค่า AIRTABLE_BASE_ID ใน .env.local'
        },
        { status: 500 }
      );
    }

    console.log('Fetching from Base ID:', process.env.AIRTABLE_BASE_ID);
    console.log('Table name: ClassInformation');

    // Query classes from ClassInformation table
    let records;
    let retries = 3;
    let lastError;
    
    while (retries > 0) {
      try {
        // Try using firstPage() first (simpler, faster)
        // Remove sort to reduce complexity
        records = await base('ClassInformation')
          .select({
            maxRecords: 100,
          })
          .firstPage();
        console.log(`Successfully fetched ${records.length} records`);
        break; // Success, exit retry loop
      } catch (error: any) {
        lastError = error;
        retries--;
        
        // If it's a timeout error and we have retries left, wait and retry
        if ((error?.code === 'ETIMEDOUT' || error?.errno === 'ETIMEDOUT') && retries > 0) {
          console.log(`Retry attempt ${3 - retries + 1}/3 after timeout...`);
          await new Promise(resolve => setTimeout(resolve, 2000)); // Wait 2 seconds
          continue;
        }
        
        // If it's not a timeout or no retries left, throw the error
        throw error;
      }
    }
    
    if (!records) {
      throw lastError;
    }

    // Extract class names and log them
    console.log('\n=== ข้อมูลที่ดึงมาจาก Airtable ===');
    console.log(`จำนวน records ทั้งหมด: ${records.length}\n`);
    
    records.forEach((record, index) => {
      const class_name = record.get('class_name') as string || '';
      const recordId = record.id;
      
      console.log(`Record ${index + 1}:`);
      console.log(`  - ID: ${recordId}`);
      console.log(`  - class_name: "${class_name}"`);
      console.log(`  - Fields ทั้งหมด:`, Object.keys(record.fields));
      console.log('');
    });

    // Extract class names, prices, discounts, and images
    const classes = records.map(record => {
      const imageAttachments = record.get('image') as any[];
      let imageUrl: string | undefined;
      
      // Get image URL from attachment
      if (imageAttachments && Array.isArray(imageAttachments) && imageAttachments.length > 0) {
        const firstAttachment = imageAttachments[0];
        if (typeof firstAttachment === 'object' && firstAttachment !== null) {
          imageUrl = firstAttachment.url || firstAttachment.thumbnails?.large?.url || firstAttachment.thumbnails?.small?.url;
        }
      }
      
      const price = record.get('price') as number || 0;
      const discount = record.get('discount') as number || 0;
      const finalPrice = Math.max(0, price - discount); // ราคาหลังหักส่วนลด
      
      // ดึงข้อมูลวันที่และเวลา
      const date = record.get('date') as string || '';
      const startTime = record.get('start_time') as string || '';
      const endTime = record.get('end_time') as string || '';
      
      return {
        id: record.id,
        class_name: record.get('class_name') as string || '',
        price: price,
        discount: discount,
        finalPrice: finalPrice,
        imageUrl: imageUrl,
        date: date,
        startTime: startTime,
        endTime: endTime,
      };
    }).filter(cls => cls.class_name);

    // Sort by class_name after fetching (client-side sort)
    classes.sort((a, b) => a.class_name.localeCompare(b.class_name));

    console.log(`\n=== สรุป ===`);
    console.log(`พบ class_name ทั้งหมด: ${classes.length} รายการ`);
    classes.forEach((cls, index) => {
      console.log(`  ${index + 1}. ${cls.class_name} (ID: ${cls.id})`);
    });
    console.log('');

    // Return classes data
    return NextResponse.json(
      { 
        classes,
        count: classes.length,
      },
      { status: 200 }
    );
  } catch (error: any) {
    console.error('Error fetching classes:', error);
    
    // Handle specific Airtable errors
    if (error?.error === 'NOT_AUTHORIZED' || error?.statusCode === 403) {
      return NextResponse.json(
        { 
          error: 'ไม่ได้รับอนุญาตให้เข้าถึง Airtable',
          details: 'กรุณาตรวจสอบว่า Personal Access Token มีสิทธิ์เข้าถึง Base นี้'
        },
        { status: 403 }
      );
    }
    
    if (error?.error === 'NOT_FOUND' || error?.message?.includes('does not exist')) {
      return NextResponse.json(
        { 
          error: 'ไม่พบ Table "ClassInformation"',
          details: 'กรุณาตรวจสอบว่า Table "ClassInformation" มีอยู่ใน Airtable Base นี้'
        },
        { status: 404 }
      );
    }
    
    return NextResponse.json(
      { 
        error: 'ไม่สามารถดึงข้อมูลคลาสได้',
        details: error instanceof Error ? error.message : 'เกิดข้อผิดพลาดที่ไม่ทราบสาเหตุ'
      },
      { status: 500 }
    );
  }
}

