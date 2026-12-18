import crypto from 'node:crypto';
import nodemailer from 'nodemailer';
import { createNotification, db } from './db.ts';

export interface NotificationProviderStatus {
  emailConfigured: boolean;
  emailProvider: 'resend' | 'smtp' | 'none';
  emailFrom: string;
  emailStatusMessage: string;
  smsConfigured: boolean;
  smsProvider: 'twilio' | 'none';
  smsFrom: string;
  smsStatusMessage: string;
}

export interface ChannelDispatchResult {
  channel: 'IN_APP' | 'EMAIL' | 'SMS';
  status: 'DELIVERED_IN_APP' | 'SENT' | 'FAILED' | 'NOT_CONFIGURED' | 'SKIPPED';
  provider: string;
  recipient: string;
  messageId: string;
  errorMessage: string;
}

export function formatLongDate(isoDate: string): string {
  const clean = isoDate.trim().slice(0, 10);
  const dt = new Date(`${clean}T00:00:00.000Z`);
  if (Number.isNaN(dt.getTime())) return isoDate;
  return dt.toLocaleDateString('en-GB', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC',
  });
}

export function getNotificationProviderStatus(): NotificationProviderStatus {
  const resendKey = (process.env.RESEND_API_KEY || '').trim();
  const smtpHost = (process.env.SMTP_HOST || '').trim();
  const smtpUser = (process.env.SMTP_USER || '').trim();
  const smtpPass = (process.env.SMTP_PASS || '').trim();
  const emailFrom = (process.env.EMAIL_FROM || smtpUser || '').trim();

  const twilioSid = (process.env.TWILIO_ACCOUNT_SID || '').trim();
  const twilioToken = (process.env.TWILIO_AUTH_TOKEN || '').trim();
  const twilioFrom = (process.env.TWILIO_FROM_NUMBER || '').trim();

  let emailConfigured = false;
  let emailProvider: 'resend' | 'smtp' | 'none' = 'none';
  let emailStatusMessage =
    'Not configured. Set RESEND_API_KEY or SMTP_HOST, SMTP_USER, SMTP_PASS in environment variables to enable live email delivery.';

  if (resendKey) {
    emailConfigured = true;
    emailProvider = 'resend';
    emailStatusMessage = emailFrom
      ? `Resend API configured (from ${emailFrom}).`
      : 'Resend API configured (set EMAIL_FROM for custom sender address).';
  } else if (smtpHost && smtpUser && smtpPass) {
    emailConfigured = true;
    emailProvider = 'smtp';
    emailStatusMessage = `SMTP relay configured (${smtpHost} as ${smtpUser}).`;
  }

  let smsConfigured = false;
  let smsProvider: 'twilio' | 'none' = 'none';
  let smsStatusMessage =
    'Not configured. Set TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_FROM_NUMBER in environment variables to enable live SMS delivery.';

  if (twilioSid && twilioToken && twilioFrom) {
    smsConfigured = true;
    smsProvider = 'twilio';
    smsStatusMessage = `Twilio SMS configured (sender ${twilioFrom}).`;
  }

  return {
    emailConfigured,
    emailProvider,
    emailFrom: emailFrom || 'noreply@fintrust.local',
    emailStatusMessage,
    smsConfigured,
    smsProvider,
    smsFrom: twilioFrom,
    smsStatusMessage,
  };
}

function logDeliveryAttempt(params: {
  notificationId?: string | null;
  userId: string;
  loanId?: string | null;
  scheduleId?: string | null;
  receiptId?: string | null;
  triggerType: string;
  result: ChannelDispatchResult;
  payloadSummary: string;
}) {
  const id = `DLV-${crypto.randomUUID().slice(0, 8).toUpperCase()}`;
  const now = new Date().toISOString();
  db.prepare(
    `INSERT INTO notification_delivery_logs (
      id, notification_id, user_id, loan_id, schedule_id, receipt_id,
      trigger_type, channel, recipient, provider, status, provider_message_id,
      error_message, payload_summary, created_at
    ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
  ).run(
    id,
    params.notificationId ?? null,
    params.userId,
    params.loanId ?? null,
    params.scheduleId ?? null,
    params.receiptId ?? null,
    params.triggerType,
    params.result.channel,
    params.result.recipient,
    params.result.provider,
    params.result.status,
    params.result.messageId,
    params.result.errorMessage,
    params.payloadSummary.slice(0, 500),
    now
  );
  return id;
}

export async function sendEmailViaConfiguredProvider(params: {
  to: string;
  subject: string;
  text: string;
  html?: string;
  attachment?: { filename: string; content: Buffer; contentType?: string } | null;
}): Promise<ChannelDispatchResult> {
  const status = getNotificationProviderStatus();
  const recipient = params.to.trim();

  if (!recipient || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(recipient)) {
    return {
      channel: 'EMAIL',
      status: 'FAILED',
      provider: status.emailProvider,
      recipient,
      messageId: '',
      errorMessage: 'Valid recipient email address is missing on borrower profile.',
    };
  }

  if (!status.emailConfigured) {
    return {
      channel: 'EMAIL',
      status: 'NOT_CONFIGURED',
      provider: 'none',
      recipient,
      messageId: '',
      errorMessage: status.emailStatusMessage,
    };
  }

  if (status.emailProvider === 'resend') {
    const apiKey = process.env.RESEND_API_KEY!.trim();
    const from = (process.env.EMAIL_FROM || 'FinTrust <onboarding@resend.dev>').trim();
    try {
      const bodyPayload: Record<string, unknown> = {
        from,
        to: [recipient],
        subject: params.subject,
        text: params.text,
      };
      if (params.html) bodyPayload.html = params.html;
      if (params.attachment) {
        bodyPayload.attachments = [
          {
            filename: params.attachment.filename,
            content: params.attachment.content.toString('base64'),
          },
        ];
      }
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${apiKey}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify(bodyPayload),
      });
      const json = (await res.json().catch(() => ({}))) as any;
      if (!res.ok || !json.id) {
        return {
          channel: 'EMAIL',
          status: 'FAILED',
          provider: 'resend',
          recipient,
          messageId: '',
          errorMessage: json?.message || `Resend returned HTTP ${res.status}`,
        };
      }
      return {
        channel: 'EMAIL',
        status: 'SENT',
        provider: 'resend',
        recipient,
        messageId: String(json.id),
        errorMessage: '',
      };
    } catch (err: any) {
      return {
        channel: 'EMAIL',
        status: 'FAILED',
        provider: 'resend',
        recipient,
        messageId: '',
        errorMessage: err?.message || 'Resend email request failed.',
      };
    }
  }

  // SMTP via nodemailer
  try {
    const port = Number(process.env.SMTP_PORT || 587);
    const transporter = nodemailer.createTransport({
      host: process.env.SMTP_HOST!.trim(),
      port: Number.isFinite(port) ? port : 587,
      secure: port === 465,
      auth: {
        user: process.env.SMTP_USER!.trim(),
        pass: process.env.SMTP_PASS!.trim(),
      },
    });
    const info = await transporter.sendMail({
      from: (process.env.EMAIL_FROM || process.env.SMTP_USER!).trim(),
      to: recipient,
      subject: params.subject,
      text: params.text,
      html: params.html,
      attachments: params.attachment
        ? [
            {
              filename: params.attachment.filename,
              content: params.attachment.content,
              contentType: params.attachment.contentType || 'application/pdf',
            },
          ]
        : undefined,
    });
    return {
      channel: 'EMAIL',
      status: 'SENT',
      provider: 'smtp',
      recipient,
      messageId: String(info.messageId || 'smtp-accepted'),
      errorMessage: '',
    };
  } catch (err: any) {
    return {
      channel: 'EMAIL',
      status: 'FAILED',
      provider: 'smtp',
      recipient,
      messageId: '',
      errorMessage: err?.message || 'SMTP delivery failed.',
    };
  }
}

export async function sendSmsViaConfiguredProvider(params: {
  to: string;
  body: string;
}): Promise<ChannelDispatchResult> {
  const status = getNotificationProviderStatus();
  const normalizedPhone = params.to.replace(/[\s()-]/g, '').trim();

  if (!normalizedPhone || normalizedPhone.length < 8) {
    return {
      channel: 'SMS',
      status: 'FAILED',
      provider: status.smsProvider,
      recipient: normalizedPhone || 'missing',
      messageId: '',
      errorMessage: 'Borrower mobile number is missing or invalid for SMS delivery.',
    };
  }

  if (!status.smsConfigured) {
    return {
      channel: 'SMS',
      status: 'NOT_CONFIGURED',
      provider: 'none',
      recipient: normalizedPhone,
      messageId: '',
      errorMessage: status.smsStatusMessage,
    };
  }

  const sid = process.env.TWILIO_ACCOUNT_SID!.trim();
  const token = process.env.TWILIO_AUTH_TOKEN!.trim();
  const from = process.env.TWILIO_FROM_NUMBER!.trim();

  try {
    const form = new URLSearchParams({
      To: normalizedPhone,
      From: from,
      Body: params.body,
    });
    const auth = Buffer.from(`${sid}:${token}`).toString('base64');
    const res = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${encodeURIComponent(sid)}/Messages.json`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${auth}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: form.toString(),
    });
    const json = (await res.json().catch(() => ({}))) as any;
    if (!res.ok || !json.sid) {
      return {
        channel: 'SMS',
        status: 'FAILED',
        provider: 'twilio',
        recipient: normalizedPhone,
        messageId: '',
        errorMessage: json?.message || `Twilio returned HTTP ${res.status}`,
      };
    }
    return {
      channel: 'SMS',
      status: 'SENT',
      provider: 'twilio',
      recipient: normalizedPhone,
      messageId: String(json.sid),
      errorMessage: '',
    };
  } catch (err: any) {
    return {
      channel: 'SMS',
      status: 'FAILED',
      provider: 'twilio',
      recipient: normalizedPhone,
      messageId: '',
      errorMessage: err?.message || 'Twilio SMS request failed.',
    };
  }
}

function getBorrowerContact(userId: string): { email: string; mobileNumber: string; fullName: string } {
  const user = db.prepare('SELECT email, full_name FROM users WHERE id = ?').get(userId) as any;
  const profile = db.prepare('SELECT email, mobile_number, full_name FROM user_profiles WHERE user_id = ?').get(userId) as any;
  return {
    email: (profile?.email || user?.email || '').trim(),
    mobileNumber: (profile?.mobile_number || '').trim(),
    fullName: (profile?.full_name || user?.full_name || 'Borrower').trim(),
  };
}

export async function dispatchMultiChannelNotification(params: {
  userId: string;
  loanId?: string | null;
  scheduleId?: string | null;
  receiptId?: string | null;
  triggerType: 'REMINDER_3DAY' | 'OVERDUE' | 'PAYMENT_CONFIRMATION' | 'RECEIPT' | 'SCHEDULE_UPDATED';
  title: string;
  message: string;
  smsBody: string;
  emailSubject: string;
  type?: 'info' | 'success' | 'warning' | 'error';
  repaymentAmount?: number | null;
  dueDate?: string | null;
  notificationDate?: string | null;
  dedupeKey?: string | null;
  channels?: { inApp?: boolean; email?: boolean; sms?: boolean };
  attachment?: { filename: string; content: Buffer; contentType?: string } | null;
}): Promise<{
  notificationId: string | null;
  deliveries: ChannelDispatchResult[];
}> {
  const useInApp = params.channels?.inApp !== false;
  const useEmail = params.channels?.email !== false;
  const useSms = params.channels?.sms !== false;
  const contact = getBorrowerContact(params.userId);
  const deliveries: ChannelDispatchResult[] = [];

  let notificationId: string | null = null;
  if (useInApp) {
    notificationId = createNotification(params.userId, params.title, params.message, params.type || 'info', {
      loanId: params.loanId,
      scheduleId: params.scheduleId,
      repaymentAmount: params.repaymentAmount,
      dueDate: params.dueDate,
      notificationDate: params.notificationDate,
      dedupeKey: params.dedupeKey,
    });
    const inAppResult: ChannelDispatchResult = {
      channel: 'IN_APP',
      status: 'DELIVERED_IN_APP',
      provider: 'fintrust-in-app',
      recipient: params.userId,
      messageId: notificationId,
      errorMessage: '',
    };
    deliveries.push(inAppResult);
    logDeliveryAttempt({
      notificationId,
      userId: params.userId,
      loanId: params.loanId,
      scheduleId: params.scheduleId,
      receiptId: params.receiptId,
      triggerType: params.triggerType,
      result: inAppResult,
      payloadSummary: `${params.title}: ${params.message}`,
    });
  }

  if (useEmail) {
    const emailResult = await sendEmailViaConfiguredProvider({
      to: contact.email,
      subject: params.emailSubject,
      text: params.message,
      attachment: params.attachment,
    });
    deliveries.push(emailResult);
    logDeliveryAttempt({
      notificationId,
      userId: params.userId,
      loanId: params.loanId,
      scheduleId: params.scheduleId,
      receiptId: params.receiptId,
      triggerType: params.triggerType,
      result: emailResult,
      payloadSummary: params.emailSubject,
    });
  }

  if (useSms) {
    const smsResult = await sendSmsViaConfiguredProvider({
      to: contact.mobileNumber,
      body: params.smsBody,
    });
    deliveries.push(smsResult);
    logDeliveryAttempt({
      notificationId,
      userId: params.userId,
      loanId: params.loanId,
      scheduleId: params.scheduleId,
      receiptId: params.receiptId,
      triggerType: params.triggerType,
      result: smsResult,
      payloadSummary: params.smsBody,
    });
  }

  if (notificationId) {
    const summary = deliveries
      .map((d) => `${d.channel}:${d.status}`)
      .join(' | ');
    db.prepare('UPDATE notifications SET channel_summary = ? WHERE id = ?').run(summary, notificationId);
  }

  return { notificationId, deliveries };
}

/**
 * Checks all unpaid scheduled installments in `repayment_schedules`:
 * - Marks past-due unpaid installments as 'Overdue' and sends an overdue notification (once per due_date).
 * - Sends the exact 3-day reminder when today >= reminder_date and due_date >= today (once per due_date).
 * - Strictly skips any 'Paid' or 'Cancelled' installments or loans with 0 outstanding balance.
 */
export async function processDueRepaymentNotifications(referenceDateIso?: string): Promise<{
  checkedSchedules: number;
  remindersTriggered: number;
  overdueTriggered: number;
  skippedPaid: number;
  details: Array<{ scheduleId: string; loanId: string; action: string; deliveries: ChannelDispatchResult[] }>;
}> {
  const today = (referenceDateIso || new Date().toISOString()).slice(0, 10);
  const now = new Date().toISOString();

  const schedules = db
    .prepare(
      `SELECT s.*, l.status as loan_status, l.outstanding_balance
       FROM repayment_schedules s
       JOIN loans l ON s.loan_id = l.id
       WHERE s.status IN ('Upcoming', 'Pending', 'Overdue')`
    )
    .all() as any[];

  let remindersTriggered = 0;
  let overdueTriggered = 0;
  let skippedPaid = 0;
  const details: Array<{ scheduleId: string; loanId: string; action: string; deliveries: ChannelDispatchResult[] }> = [];

  for (const s of schedules) {
    if (s.loan_status === 'Repaid' || Number(s.outstanding_balance) <= 0) {
      db.prepare(`UPDATE repayment_schedules SET status = 'Paid', updated_at = ? WHERE id = ?`).run(now, s.id);
      skippedPaid += 1;
      continue;
    }

    const amountFormatted = Math.round(Number(s.amount)).toLocaleString('en-IN');
    const dueLong = formatLongDate(s.due_date);

    // 1. Check overdue (due_date < today)
    if (s.due_date < today) {
      if (s.status !== 'Overdue') {
        db.prepare(`UPDATE repayment_schedules SET status = 'Overdue', updated_at = ? WHERE id = ?`).run(now, s.id);
      }
      if (s.overdue_sent_for_due_date !== s.due_date) {
        const msg = `Overdue Alert: Your loan repayment of ₹${amountFormatted} for ${s.loan_id} was due on ${dueLong} and is now overdue. Please pay immediately to maintain your FinTrust credit standing.`;
        const res = await dispatchMultiChannelNotification({
          userId: s.borrower_id,
          loanId: s.loan_id,
          scheduleId: s.id,
          triggerType: 'OVERDUE',
          title: `Overdue Repayment Alert (${s.loan_id})`,
          message: msg,
          emailSubject: `FinTrust Overdue Loan Repayment Alert – ${s.loan_id}`,
          smsBody: `FinTrust Overdue: INR ${amountFormatted} for ${s.loan_id} was due ${s.due_date}. Please pay immediately.`,
          type: 'error',
          repaymentAmount: Number(s.amount),
          dueDate: s.due_date,
          notificationDate: today,
          dedupeKey: `OVERDUE:${s.id}:${s.due_date}`,
        });
        db.prepare(`UPDATE repayment_schedules SET overdue_sent_for_due_date = ?, updated_at = ? WHERE id = ?`).run(
          s.due_date,
          now,
          s.id
        );
        overdueTriggered += 1;
        details.push({ scheduleId: s.id, loanId: s.loan_id, action: 'OVERDUE', deliveries: res.deliveries });
      }
      continue;
    }

    // 2. Check 3-day reminder (today >= reminder_date && due_date >= today)
    if (today >= s.reminder_date && s.reminder_sent_for_due_date !== s.due_date) {
      const reminderMessage = `Dear Borrower, your loan repayment of ₹${amountFormatted} is due on ${dueLong}. Please complete your payment before the due date. Thank you.`;
      const res = await dispatchMultiChannelNotification({
        userId: s.borrower_id,
        loanId: s.loan_id,
        scheduleId: s.id,
        triggerType: 'REMINDER_3DAY',
        title: `Repayment Reminder – Due ${dueLong}`,
        message: reminderMessage,
        emailSubject: `FinTrust Repayment Reminder (${s.loan_id}) – Due ${dueLong}`,
        smsBody: `FinTrust Reminder: INR ${amountFormatted} for ${s.loan_id} is due on ${dueLong}. Pay before due date.`,
        type: 'warning',
        repaymentAmount: Number(s.amount),
        dueDate: s.due_date,
        notificationDate: s.reminder_date,
        dedupeKey: `REMINDER_3DAY:${s.id}:${s.due_date}`,
      });
      db.prepare(`UPDATE repayment_schedules SET reminder_sent_for_due_date = ?, updated_at = ? WHERE id = ?`).run(
        s.due_date,
        now,
        s.id
      );
      remindersTriggered += 1;
      details.push({ scheduleId: s.id, loanId: s.loan_id, action: 'REMINDER_3DAY', deliveries: res.deliveries });
    }
  }

  return {
    checkedSchedules: schedules.length,
    remindersTriggered,
    overdueTriggered,
    skippedPaid,
    details,
  };
}
