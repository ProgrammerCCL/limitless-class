import { NextRequest, NextResponse } from 'next/server';
import crypto from 'crypto';
import Airtable from 'airtable';
import nodemailer from 'nodemailer';

// Force dynamic rendering for webhook
export const dynamic = 'force-dynamic';

// Simple in-memory storage for User IDs
// In production, you should use a database
let storedUserIds: Set<string> = new Set();

// Initialize Airtable for updating booking status
const airtableBase = new Airtable({
  apiKey: process.env.AIRTABLE_API_KEY,
  requestTimeout: 30000,
}).base(process.env.AIRTABLE_BASE_ID || '');

interface LineWebhookEvent {
  type: string;
  source: {
    type: string;
    userId?: string;
    groupId?: string;
  };
  message?: {
    type: string;
    text?: string;
  };
  timestamp: number;
}

interface LineWebhookBody {
  events: LineWebhookEvent[];
}

function buildRefLink(uuid: string) {
  return `https://limitless-app-s2.vercel.app/create/id?refid=${encodeURIComponent(uuid)}`;
}

function isLikelyEmail(email: string) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

async function sendApprovalEmailsForUuid(uuid: string) {
  const SMTP_HOST = process.env.SMTP_HOST;
  const SMTP_PORT = process.env.SMTP_PORT;
  const SMTP_USER = process.env.SMTP_USER;
  const SMTP_PASS = process.env.SMTP_PASS;
  const SMTP_FROM = process.env.SMTP_FROM;

  console.log('📧 Email notification: preparing to send approval emails');
  console.log(`   uuid=${uuid}`);
  console.log(`   SMTP_HOST=${SMTP_HOST ? '✅ set' : '❌ not set'}`);
  console.log(`   SMTP_PORT=${SMTP_PORT ? '✅ set' : '❌ not set'}`);
  console.log(`   SMTP_USER=${SMTP_USER ? '✅ set' : '❌ not set'}`);
  console.log(`   SMTP_PASS=${SMTP_PASS ? '✅ set' : '❌ not set'}`);
  console.log(`   SMTP_FROM=${SMTP_FROM ? '✅ set' : '❌ not set'}`);

  if (!SMTP_HOST || !SMTP_PORT || !SMTP_USER || !SMTP_PASS || !SMTP_FROM) {
    console.warn('⚠️ Email notification skipped: SMTP env vars are not fully configured');
    return { sent: 0, skipped: true, reason: 'smtp_not_configured' as const };
  }

  const refLink = buildRefLink(uuid);

  // Find recipients from BillingInformation by uuid
  const billingRecords = await airtableBase('BillingInformation')
    .select({
      filterByFormula: `{uuid} = "${uuid}"`,
      maxRecords: 200,
    })
    .all();

  const recipients = new Map<string, { full_name_certificate?: string }>();
  for (const record of billingRecords) {
    const email = (record.get('user_email') as string) || '';
    const full_name_certificate = (record.get('full_name_certificate') as string) || '';
    const normalized = email.trim().toLowerCase();
    if (!normalized) continue;
    if (!isLikelyEmail(normalized)) continue;
    if (!recipients.has(normalized)) {
      recipients.set(normalized, { full_name_certificate: full_name_certificate || undefined });
    }
  }

  const toList = Array.from(recipients.entries()).map(([email, meta]) => ({ email, full_name_certificate: meta.full_name_certificate }));
  console.log(`📧 Email notification: BillingInformation records=${billingRecords.length}, uniqueRecipients=${toList.length}`);

  if (toList.length === 0) {
    console.warn('⚠️ Email notification skipped: no valid recipients found in BillingInformation.user_email');
    return { sent: 0, skipped: true, reason: 'no_recipients' as const };
  }

  const transporter = nodemailer.createTransport({
    host: SMTP_HOST,
    port: Number(SMTP_PORT),
    secure: Number(SMTP_PORT) === 465, // true for 465, false for other ports
    auth: {
      user: SMTP_USER,
      pass: SMTP_PASS,
    },
  });

  // Verify SMTP (helps diagnose Vercel issues)
  try {
    await transporter.verify();
    console.log('📧 Email notification: SMTP verify ✅');
  } catch (e: any) {
    console.error('📧 Email notification: SMTP verify ❌', e?.message || e);
    throw e;
  }

  const subject = 'ยืนยันการลงทะเบียน (Approved)';

  const sendResults = await Promise.allSettled(
    toList.map(({ email, full_name_certificate }) => {
      const greeting = full_name_certificate ? `สวัสดีคุณ ${full_name_certificate}` : 'สวัสดีครับ/ค่ะ';
      const text = `${greeting}\n\nรายการลงทะเบียนของคุณได้รับการอนุมัติเรียบร้อยแล้ว\n\nลิงก์สำหรับดำเนินการต่อ:\n${refLink}\n\nขอบคุณครับ/ค่ะ`;
      const html = `
        <div style="font-family: ui-sans-serif, system-ui, -apple-system, Segoe UI, Roboto, Helvetica, Arial;">
          <p>${greeting}</p>
          <p>รายการลงทะเบียนของคุณได้รับการอนุมัติเรียบร้อยแล้ว</p>
          <p><strong>ลิงก์สำหรับดำเนินการต่อ:</strong><br/>
            <a href="${refLink}">${refLink}</a>
          </p>
          <p>ขอบคุณครับ/ค่ะ</p>
        </div>
      `.trim();

      return transporter.sendMail({
        from: SMTP_FROM,
        to: email,
        subject,
        text,
        html,
      });
    })
  );

  const sent = sendResults.filter((r) => r.status === 'fulfilled').length;
  const failed = sendResults.filter((r) => r.status === 'rejected').length;
  if (failed > 0) {
    console.error(`📧 Email notification: sent=${sent}, failed=${failed}`);
    sendResults.forEach((r, idx) => {
      if (r.status === 'rejected') {
        console.error(`  - failed[${idx}]:`, (r.reason as any)?.message || r.reason);
      }
    });
  } else {
    console.log(`📧 Email notification: sent=${sent}, failed=0 ✅`);
  }

  return { sent, failed, skipped: false as const };
}

// Verify webhook signature from LINE
function verifySignature(body: string, signature: string, channelSecret: string): boolean {
  const hash = crypto
    .createHmac('sha256', channelSecret)
    .update(body)
    .digest('base64');
  return hash === signature;
}

export async function POST(request: NextRequest) {
  try {
    const channelSecret = process.env.LINE_CHANNEL_SECRET;
    
    if (!channelSecret) {
      console.error('LINE_CHANNEL_SECRET is not set');
      return NextResponse.json(
        { error: 'LINE_CHANNEL_SECRET is not configured' },
        { status: 500 }
      );
    }

    // Get raw body for signature verification
    const rawBody = await request.text();
    const signature = request.headers.get('x-line-signature');

    // Verify signature
    if (signature && !verifySignature(rawBody, signature, channelSecret)) {
      console.error('Invalid webhook signature');
      return NextResponse.json(
        { error: 'Invalid signature' },
        { status: 401 }
      );
    }

    const body: LineWebhookBody = JSON.parse(rawBody);

    // Handle webhook events
    console.log(`\n${'='.repeat(60)}`);
    console.log(`📨 WEBHOOK RECEIVED - ${new Date().toISOString()}`);
    console.log(`📨 Total events: ${body.events.length}`);
    console.log(`${'='.repeat(60)}\n`);
    
    for (const event of body.events) {
      console.log(`📥 Processing LINE webhook event: ${event.type}`);
      console.log(`📥 Event details:`, JSON.stringify(event, null, 2));

      // Command: reply groupId for setting LINE_GROUP_ID
      if (event.type === 'message' && event.message?.type === 'text') {
        const text = (event.message.text || '').trim();
        if (text.toLowerCase() === 'creatus_code') {
          const replyToken = (event as any).replyToken as string | undefined;
          const channelAccessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;
          const groupId = event.source?.groupId;
          const sourceType = event.source?.type;

          console.log(`🔐 creatus_code received. sourceType=${sourceType}, groupId=${groupId || '(none)'}`);

          if (replyToken && channelAccessToken) {
            const messageText =
              sourceType === 'group' && groupId
                ? `✅ พบ Group ID แล้ว\n\nLINE_GROUP_ID=${groupId}\n\nนำค่านี้ไปใส่ใน Vercel Environment Variables (LINE_GROUP_ID) แล้ว Redeploy`
                : `⚠️ คำสั่งนี้ต้องพิมพ์ใน "กลุ่ม" ที่มีบอทอยู่เท่านั้น เพื่อดึง Group ID`;

            try {
              await fetch('https://api.line.me/v2/bot/message/reply', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${channelAccessToken}`,
                },
                body: JSON.stringify({
                  replyToken,
                  messages: [{ type: 'text', text: messageText }],
                }),
              });
            } catch (replyError) {
              console.error('Error replying creatus_code message:', replyError);
            }
          } else {
            console.warn('⚠️ Cannot reply creatus_code (missing replyToken or LINE_CHANNEL_ACCESS_TOKEN)');
          }

          // Stop processing this event further
          continue;
        }
      }

      // Handle message events to extract User ID
      if (event.type === 'message' && event.source.userId) {
        const userId = event.source.userId;
        const userType = event.source.type; // 'user' or 'group'
        
        console.log(`📝 User ID detected: ${userId} (Type: ${userType})`);
        
        // Store User ID
        storedUserIds.add(userId);
        console.log(`\n✅ LINE User ID: ${userId} (เก็บไว้ในระบบแล้ว)`);
        console.log(`\n📋 User IDs ที่เก็บไว้: ${Array.from(storedUserIds).join(', ')}`);
        console.log(`\n💡 คุณสามารถดู User IDs ได้ที่: /api/line-users`);
        console.log(`\nหรือคัดลอก User ID นี้ไปใส่ในไฟล์ .env:`);
        console.log(`LINE_USER_ID=${userId}\n`);

        // Optional: Reply to confirm
        if (event.message?.type === 'text') {
          const replyToken = (event as any).replyToken;
          const channelAccessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;

          if (replyToken && channelAccessToken) {
            try {
              await fetch('https://api.line.me/v2/bot/message/reply', {
                method: 'POST',
                headers: {
                  'Content-Type': 'application/json',
                  'Authorization': `Bearer ${channelAccessToken}`,
                },
                body: JSON.stringify({
                  replyToken,
                  messages: [
                    {
                      type: 'text',
                      text: `✅ ระบบได้รับ User ID ของคุณแล้ว!\n\nUser ID: ${userId}\n\nกรุณาคัดลอก User ID นี้ไปใส่ในไฟล์ .env ของระบบ:\nLINE_USER_ID=${userId}`,
                    },
                  ],
                }),
              });
            } catch (replyError) {
              console.error('Error replying to LINE message:', replyError);
            }
          }
        }
      }

      // Handle follow event (when user adds LINE OA as friend)
      if (event.type === 'follow' && event.source.userId) {
        const userId = event.source.userId;
        
        // Store User ID
        storedUserIds.add(userId);
        console.log(`\n✅ New user followed: ${userId} (เก็บไว้ในระบบแล้ว)`);
        console.log(`\n📋 User IDs ที่เก็บไว้: ${Array.from(storedUserIds).join(', ')}`);
        console.log(`\n💡 คุณสามารถดู User IDs ได้ที่: /api/line-users`);
        console.log(`\nหรือคัดลอก User ID นี้ไปใส่ในไฟล์ .env:`);
        console.log(`LINE_USER_ID=${userId}\n`);

        const replyToken = (event as any).replyToken;
        const channelAccessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;

        if (replyToken && channelAccessToken) {
          try {
            await fetch('https://api.line.me/v2/bot/message/reply', {
              method: 'POST',
              headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${channelAccessToken}`,
              },
              body: JSON.stringify({
                replyToken,
                messages: [
                  {
                    type: 'text',
                    text: `สวัสดีครับ! ขอบคุณที่เพิ่ม LINE OA นี้เป็นเพื่อน\n\nระบบจะส่งการแจ้งเตือนการจองห้องซ้อมดนตรีมาที่นี่\n\nUser ID: ${userId}`,
                  },
                ],
              }),
            });
          } catch (replyError) {
            console.error('Error replying to follow event:', replyError);
          }
        }
      }

      // Handle postback event (when user clicks button)
      if (event.type === 'postback') {
        console.log('🔘 Postback event detected!');
        const postbackData = (event as any).postback?.data;
        const replyToken = (event as any).replyToken;
        const channelAccessToken = process.env.LINE_CHANNEL_ACCESS_TOKEN;

        console.log(`📦 Postback data: ${postbackData}`);
        console.log(`🔑 Reply token: ${replyToken ? 'Present' : 'Missing'}`);
        console.log(`🔑 Channel access token: ${channelAccessToken ? 'Present' : 'Missing'}`);

        if (postbackData && replyToken && channelAccessToken) {
          try {
            // Parse postback data: action=approve&recordId=xxx or action=approve_registration&recordId=xxx&uuid=xxx
            const params = new URLSearchParams(postbackData);
            const action = params.get('action');
            const recordId = params.get('recordId');
            const uuid = params.get('uuid');

            console.log(`📥 Parsed postback: action=${action}, recordId=${recordId}, uuid=${uuid}`);

            if (action && recordId) {
              let newStatus: string;
              let statusMessage: string;
              let tableName: string;

              // Handle booking actions (old system)
              if (action === 'approve') {
                newStatus = 'Confirmed';
                statusMessage = '✅ อนุมัติการจองเรียบร้อยแล้ว';
                tableName = process.env.AIRTABLE_TABLE_NAME || 'Bookings';
              } else if (action === 'cancel') {
                newStatus = 'Cancelled';
                statusMessage = '❌ ยกเลิกการจองเรียบร้อยแล้ว';
                tableName = process.env.AIRTABLE_TABLE_NAME || 'Bookings';
              }
              // Handle registration actions (new system)
              else if (action === 'approve_registration') {
                newStatus = 'Confirmed';
                statusMessage = '✅ อนุมัติการลงทะเบียนเรียบร้อยแล้ว';
                tableName = 'Registration';
              } else if (action === 'cancel_registration') {
                newStatus = 'Cancelled';
                statusMessage = '❌ ยกเลิกการลงทะเบียนเรียบร้อยแล้ว';
                tableName = 'Registration';
              } else {
                console.error('Unknown action:', action);
                return NextResponse.json({ success: false, error: 'Unknown action' }, { status: 400 });
              }

              console.log(`🔄 Attempting to update ${tableName} record ${recordId} to status: ${newStatus}`);

              // Try to read the record first to see actual field names
              let actualStatusField: string | null = null;
              try {
                const record = await airtableBase(tableName).find(recordId);
                const fieldNames = Object.keys(record.fields);
                console.log(`📋 Available fields in ${tableName}:`, fieldNames);
                
                // Find status field
                for (const fieldName of fieldNames) {
                  const lowerField = fieldName.toLowerCase();
                  if (lowerField.includes('status')) {
                    actualStatusField = fieldName;
                    console.log(`✅ Found status field: "${fieldName}"`);
                    break;
                  }
                }
              } catch (readError: any) {
                console.error('Error reading record:', readError);
                // Continue with variations if read fails
              }

              // Update status in Airtable
              // Use "Status" directly as seen in the Airtable UI
              const statusField = 'Status';
              
              console.log(`🔄 Updating ${tableName} record ${recordId} with field "${statusField}" to value "${newStatus}"`);
              
              try {
                const updateResult = await airtableBase(tableName).update([
                  {
                    id: recordId,
                    fields: {
                      [statusField]: newStatus,
                    },
                  },
                ]);
                
                console.log(`✅ Successfully updated ${tableName} record ${recordId}`);
                console.log(`📊 Update result:`, JSON.stringify(updateResult[0].fields, null, 2));
                
                // Verify the update
                const verifyRecord = await airtableBase(tableName).find(recordId);
                const currentStatus = verifyRecord.get(statusField);
                console.log(`✅ Verified: Current status is now "${currentStatus}"`);
                
                if (currentStatus !== newStatus) {
                  console.warn(`⚠️ Warning: Status mismatch! Expected "${newStatus}" but got "${currentStatus}"`);
                }

                // Email notification disabled - only update Airtable status
                console.log('📧 Email notification is disabled. Only Airtable status updated.');

                // If it's a registration, also update BillingInformation records with the same uuid
                if ((action === 'approve_registration' || action === 'cancel_registration') && uuid) {
                  try {
                    // Find all BillingInformation records with this uuid
                    const billingRecords = await airtableBase('BillingInformation')
                      .select({
                        filterByFormula: `{uuid} = "${uuid}"`,
                      })
                      .all();

                    if (billingRecords.length > 0) {
                      // Update all billing records (if there's a status field, otherwise skip)
                      // Note: BillingInformation might not have Status field, so we'll just log it
                      console.log(`📋 Found ${billingRecords.length} BillingInformation records with uuid ${uuid}`);
                    }
                  } catch (billingError) {
                    console.error('Error updating BillingInformation:', billingError);
                    // Don't fail the whole operation if BillingInformation update fails
                  }
                }

                // Reply to LINE user
                await fetch('https://api.line.me/v2/bot/message/reply', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${channelAccessToken}`,
                  },
                  body: JSON.stringify({
                    replyToken,
                    messages: [
                      {
                        type: 'text',
                        text: statusMessage,
                      },
                    ],
                  }),
                });
              } catch (updateError: any) {
                console.error(`❌ Error updating Airtable:`, updateError);
                console.error(`❌ Error details:`, JSON.stringify(updateError, null, 2));
                
                // Try alternative field names if "Status" fails
                if (updateError.error === 'UNKNOWN_FIELD_NAME') {
                  console.log(`⚠️ Field "Status" not found, trying alternatives...`);
                  const alternatives = ['status', 'Status Regis', 'status_regis'];
                  
                  for (const altField of alternatives) {
                    try {
                      await airtableBase(tableName).update([
                        {
                          id: recordId,
                          fields: {
                            [altField]: newStatus,
                          },
                        },
                      ]);
                      console.log(`✅ Updated using alternative field "${altField}"`);
                      
                      // Reply success to LINE user
                      await fetch('https://api.line.me/v2/bot/message/reply', {
                        method: 'POST',
                        headers: {
                          'Content-Type': 'application/json',
                          'Authorization': `Bearer ${channelAccessToken}`,
                        },
                        body: JSON.stringify({
                          replyToken,
                          messages: [
                            {
                              type: 'text',
                              text: statusMessage,
                            },
                          ],
                        }),
                      });
                      return; // Exit early if successful
                    } catch (altError: any) {
                      console.error(`❌ Alternative field "${altField}" also failed:`, altError.message);
                    }
                  }
                }
                
                // Reply error to LINE user
                await fetch('https://api.line.me/v2/bot/message/reply', {
                  method: 'POST',
                  headers: {
                    'Content-Type': 'application/json',
                    'Authorization': `Bearer ${channelAccessToken}`,
                  },
                  body: JSON.stringify({
                    replyToken,
                    messages: [
                      {
                        type: 'text',
                        text: '❌ เกิดข้อผิดพลาดในการอัพเดทสถานะ กรุณาลองอีกครั้ง',
                      },
                    ],
                  }),
                });
              }
            }
          } catch (postbackError) {
            console.error('Error processing postback:', postbackError);
          }
        }
      }
    }

    return NextResponse.json({ success: true }, { status: 200 });
  } catch (error: any) {
    console.error('Error processing LINE webhook:', error);
    return NextResponse.json(
      { error: 'Error processing webhook' },
      { status: 500 }
    );
  }
}

// LINE requires GET endpoint for webhook verification
export async function GET(request: NextRequest) {
  return NextResponse.json({ 
    message: 'LINE Webhook endpoint is active',
    timestamp: new Date().toISOString()
  });
}

