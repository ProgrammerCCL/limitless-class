import { NextRequest, NextResponse } from 'next/server';
import Airtable from 'airtable';

export const dynamic = 'force-dynamic';

// Initialize Airtable
const base = new Airtable({
  apiKey: process.env.AIRTABLE_API_KEY,
  requestTimeout: 60000, // 60 seconds
}).base(process.env.AIRTABLE_BASE_ID || '');

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { code } = body;

    if (!code || typeof code !== 'string' || !code.trim()) {
      return NextResponse.json(
        { valid: false, error: 'กรุณากรอกรหัสส่วนลด' },
        { status: 400 }
      );
    }

    const discountCode = code.trim();

    // ค้นหารหัสส่วนลดใน Airtable
    try {
      const records = await base('discount_codes').select({
        filterByFormula: `{uuid} = "${discountCode}"`,
        maxRecords: 1,
      }).firstPage();

      if (records.length === 0) {
        return NextResponse.json(
          { valid: false, error: 'รหัสส่วนลดไม่ถูกต้อง' },
          { status: 200 }
        );
      }

      const record = records[0];
      const fields = record.fields;

      // Debug: Log field values
      console.log('🔍 Discount code fields:', {
        uuid: fields['uuid'],
        is_active: fields['is_active'],
        is_available: fields['is_available'],
        remaining_uses: fields['remaining_uses'],
        uses_count: fields['uses_count'],
        max_uses: fields['max_uses'],
        discount_amount: fields['discount_amount'],
      });

      // ตรวจสอบว่า is_active = true (รองรับทั้ง boolean และ number จาก formula)
      const isActiveValue = fields['is_active'];
      const isActive = isActiveValue === true || isActiveValue === 1 || isActiveValue === '1';
      console.log(`🔍 is_active check: ${isActiveValue} (type: ${typeof isActiveValue}) => ${isActive}`);
      if (!isActive) {
        return NextResponse.json(
          { valid: false, error: 'รหัสส่วนลดนี้ถูกปิดการใช้งาน' },
          { status: 200 }
        );
      }

      // ตรวจสอบว่า is_available = true (remaining_uses > 0)
      // Formula field ใน Airtable จะคืนค่าเป็น number (1 = TRUE, 0 = FALSE)
      const isAvailableValue = fields['is_available'];
      const remainingUses = (fields['remaining_uses'] as number) || 0;
      const isAvailable = isAvailableValue === true || isAvailableValue === 1 || isAvailableValue === '1' || (typeof remainingUses === 'number' && remainingUses > 0);
      console.log(`🔍 is_available check: ${isAvailableValue} (type: ${typeof isAvailableValue}) => ${isAvailable}`);
      console.log(`🔍 remaining_uses: ${remainingUses}`);
      if (!isAvailable) {
        return NextResponse.json(
          { valid: false, error: 'รหัสส่วนลดนี้ถูกใช้ครบจำนวนแล้ว' },
          { status: 200 }
        );
      }

      // ดึง discount_amount
      const discountAmount = fields['discount_amount'] || 0;

      return NextResponse.json({
        valid: true,
        discount_amount: discountAmount,
        record_id: record.id,
      });
    } catch (airtableError: any) {
      console.error('Airtable error:', airtableError);
      
      // ถ้าเป็น field name error ให้ลอง field names อื่นๆ
      if (airtableError.error === 'INVALID_FILTER_BY_FORMULA' || airtableError.message?.includes('Unknown field')) {
        // ลอง field names อื่นๆ
        const fieldNameAttempts = ['uuid', 'UUID', 'code', 'Code', 'discount_code', 'Discount Code'];
        
        for (const fieldName of fieldNameAttempts) {
          try {
            const records = await base('discount_codes').select({
              filterByFormula: `{${fieldName}} = "${discountCode}"`,
              maxRecords: 1,
            }).firstPage();

            if (records.length > 0) {
              const record = records[0];
              const fields = record.fields;

              // ตรวจสอบ is_active (ลองหลายชื่อ field) - รองรับทั้ง boolean และ number
              const isActiveValue = fields['is_active'] || fields['Is Active'] || fields['isActive'];
              const isActive = isActiveValue === true || isActiveValue === 1 || isActiveValue === '1';
              if (!isActive) {
                return NextResponse.json(
                  { valid: false, error: 'รหัสส่วนลดนี้ถูกปิดการใช้งาน' },
                  { status: 200 }
                );
              }

              // ตรวจสอบ is_available (ลองหลายชื่อ field) - รองรับทั้ง boolean และ number
              const isAvailableValue = fields['is_available'] || fields['Is Available'] || fields['isAvailable'];
              const remainingUses = (fields['remaining_uses'] || fields['Remaining Uses'] || fields['remainingUses'] || 0) as number;
              const isAvailable = isAvailableValue === true || isAvailableValue === 1 || isAvailableValue === '1' || (typeof remainingUses === 'number' && remainingUses > 0);
              if (!isAvailable) {
                return NextResponse.json(
                  { valid: false, error: 'รหัสส่วนลดนี้ถูกใช้ครบจำนวนแล้ว' },
                  { status: 200 }
                );
              }

              // ดึง discount_amount (ลองหลายชื่อ field)
              const discountAmount = fields['discount_amount'] || fields['Discount Amount'] || fields['discountAmount'] || 0;

              return NextResponse.json({
                valid: true,
                discount_amount: discountAmount,
                record_id: record.id,
              });
            }
          } catch (err) {
            continue;
          }
        }
      }

      return NextResponse.json(
        { valid: false, error: 'เกิดข้อผิดพลาดในการเช็ครหัสส่วนลด' },
        { status: 500 }
      );
    }
  } catch (error) {
    console.error('Error checking discount code:', error);
    return NextResponse.json(
      { valid: false, error: 'เกิดข้อผิดพลาดในการเช็ครหัสส่วนลด' },
      { status: 500 }
    );
  }
}

