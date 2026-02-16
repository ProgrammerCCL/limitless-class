import { NextRequest, NextResponse } from 'next/server';
import Airtable from 'airtable';

// Force dynamic rendering for this route
export const dynamic = 'force-dynamic';

// Initialize Airtable
const base = new Airtable({
  apiKey: process.env.AIRTABLE_API_KEY,
  requestTimeout: 60000,
}).base(process.env.AIRTABLE_BASE_ID || '');

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { uuid, slipImage, fileName } = body;

    // Validate required fields
    if (!uuid) {
      return NextResponse.json(
        { error: 'ไม่พบ UUID ของการลงทะเบียน' },
        { status: 400 }
      );
    }

    if (!slipImage) {
      return NextResponse.json(
        { error: 'กรุณาแนบสลิป' },
        { status: 400 }
      );
    }

    console.log('📤 Uploading slip for UUID:', uuid);
    console.log('📋 Slip image length:', slipImage?.length || 0);

    // Upload to Cloudinary using API Key and Secret
    let slipUrl = '';
    const CLOUDINARY_CLOUD_NAME = process.env.CLOUDINARY_CLOUD_NAME;
    const CLOUDINARY_API_KEY = process.env.CLOUDINARY_API_KEY;
    const CLOUDINARY_API_SECRET = process.env.CLOUDINARY_API_SECRET;

    console.log('🔍 Cloudinary config:', {
      hasCloudName: !!CLOUDINARY_CLOUD_NAME,
      hasApiKey: !!CLOUDINARY_API_KEY,
      hasApiSecret: !!CLOUDINARY_API_SECRET,
    });

    if (CLOUDINARY_CLOUD_NAME && CLOUDINARY_API_KEY && CLOUDINARY_API_SECRET) {
      try {
        // Generate signature for signed upload
        const timestamp = Math.round(Date.now() / 1000);
        const publicId = `slip_${Date.now()}_${Math.random().toString(36).substring(7)}`;
        
        // Create signature string
        const crypto = await import('crypto');
        const signatureString = `public_id=${publicId}&timestamp=${timestamp}${CLOUDINARY_API_SECRET}`;
        const signature = crypto.createHash('sha1').update(signatureString).digest('hex');

        // Prepare form data
        const formData = new FormData();
        formData.append('file', slipImage);
        formData.append('public_id', publicId);
        formData.append('timestamp', timestamp.toString());
        formData.append('api_key', CLOUDINARY_API_KEY);
        formData.append('signature', signature);

        const cloudinaryResponse = await fetch(
          `https://api.cloudinary.com/v1_1/${CLOUDINARY_CLOUD_NAME}/image/upload`,
          {
            method: 'POST',
            body: formData,
          }
        );

        if (cloudinaryResponse.ok) {
          const cloudinaryData = await cloudinaryResponse.json();
          slipUrl = cloudinaryData.secure_url;
          console.log('✅ Slip uploaded to Cloudinary:', slipUrl);
        } else {
          console.error('❌ Cloudinary upload failed:', await cloudinaryResponse.text());
        }
      } catch (cloudinaryError) {
        console.error('❌ Cloudinary error:', cloudinaryError);
      }
    }

    // If Cloudinary fails, try Imgur
    if (!slipUrl && process.env.IMGUR_CLIENT_ID) {
      try {
        // Extract base64 data
        const base64Data = slipImage.replace(/^data:image\/\w+;base64,/, '');
        
        const imgurResponse = await fetch('https://api.imgur.com/3/image', {
          method: 'POST',
          headers: {
            Authorization: `Client-ID ${process.env.IMGUR_CLIENT_ID}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            image: base64Data,
            type: 'base64',
          }),
        });

        if (imgurResponse.ok) {
          const imgurData = await imgurResponse.json();
          slipUrl = imgurData.data.link;
          console.log('✅ Slip uploaded to Imgur:', slipUrl);
        } else {
          console.error('❌ Imgur upload failed:', await imgurResponse.text());
        }
      } catch (imgurError) {
        console.error('❌ Imgur error:', imgurError);
      }
    }

    if (!slipUrl) {
      return NextResponse.json(
        { error: 'ไม่สามารถอัพโหลดสลิปได้' },
        { status: 500 }
      );
    }

    // Update Airtable - find record by UUID and update slip URL
    const tableName = process.env.AIRTABLE_TABLE_NAME || 'Registration';
    
    try {
      // Find the record with this UUID - try different field name variations
      let records: Airtable.Records<Airtable.FieldSet> = [];
      const uuidFieldNames = ['uuid', 'UUID', 'Uuid'];
      
      for (const fieldName of uuidFieldNames) {
        try {
          records = await base(tableName)
            .select({
              filterByFormula: `{${fieldName}} = '${uuid}'`,
              maxRecords: 1,
            })
            .firstPage();
          if (records.length > 0) {
            console.log(`✅ Found record using field name: ${fieldName}`);
            break;
          }
        } catch (err: any) {
          console.log(`⚠️ Field name ${fieldName} failed:`, err.message);
        }
      }

      if (records.length > 0) {
        const recordId = records[0].id;
        
        // Update the record with slip URL (Receipt field is attachment type)
        await base(tableName).update(recordId, {
          Receipt: [{ url: slipUrl, filename: `slip_${Date.now()}.jpg` }] as any,
        });
        
        console.log('✅ Airtable record updated with slip URL');
      } else {
        console.warn('⚠️ No record found with UUID:', uuid);
      }
    } catch (airtableError) {
      console.error('❌ Airtable update error:', airtableError);
      // Don't fail the request - slip was uploaded successfully
    }

    return NextResponse.json({
      success: true,
      slipUrl,
      message: 'อัพโหลดสลิปสำเร็จ',
    });

  } catch (error) {
    console.error('❌ Upload slip error:', error);
    return NextResponse.json(
      { error: 'เกิดข้อผิดพลาดในการอัพโหลดสลิป' },
      { status: 500 }
    );
  }
}

