import { describe, test } from 'node:test';
import assert from 'node:assert/strict';
import { EmailService, loadEmailConfig } from '../src/services/email.service.js';
import { ExternalRoutingService } from '../src/services/external-routing.service.js';

describe('EmailService & External Referral SMTP Delivery', () => {
  const validEmailEnv = {
    EMAIL_ENABLED: 'true',
    EMAIL_HOST: 'smtp.gmail.com',
    EMAIL_PORT: '587',
    EMAIL_SECURE: 'false',
    EMAIL_USER: 'crl.sender@gmail.com',
    EMAIL_PASS: 'app-password-placeholder',
    EMAIL_FROM: 'Campus Resolve Ledger <crl.sender@gmail.com>',
    EMAIL_REPLY_TO: 'crl.support@gmail.com'
  };

  test('loadEmailConfig reads EMAIL_* variables and supports EMAIL_ENABLED=false', () => {
    const cfg = loadEmailConfig(validEmailEnv);
    assert.equal(cfg.emailEnabled, true);
    assert.equal(cfg.smtpHost, 'smtp.gmail.com');
    assert.equal(cfg.smtpPort, 587);
    assert.equal(cfg.smtpSecure, false);
    assert.equal(cfg.smtpUser, 'crl.sender@gmail.com');
    assert.equal(cfg.from, 'Campus Resolve Ledger <crl.sender@gmail.com>');
    assert.equal(cfg.replyTo, 'crl.support@gmail.com');
    assert.equal(cfg.smtpConfigured, true);

    const disabledCfg = loadEmailConfig({ ...validEmailEnv, EMAIL_ENABLED: 'false' });
    assert.equal(disabledCfg.emailEnabled, false);
    assert.equal(disabledCfg.smtpConfigured, false);
  });

  test('rejects invalid recipient email with 400 Bad Request', async () => {
    const svc = new EmailService({ config: loadEmailConfig(validEmailEnv), transporter: { sendMail: async () => ({}) } });
    await assert.rejects(
      async () => svc.sendExternalReferralEmail({
        to: 'not-an-email',
        complaintCode: 'CMP-2026-TEST01',
        complaintTitle: 'Exam Hall Issue',
        referralSummary: 'Summary details here.',
        departmentName: 'Exam Department'
      }),
      (err) => err.status === 400
    );
  });

  test('rejects missing email configuration or EMAIL_ENABLED=false with 503', async () => {
    const unconfiguredSvc = new EmailService({ config: loadEmailConfig({}) });
    await assert.rejects(
      async () => unconfiguredSvc.sendExternalReferralEmail({
        to: 'exam@college.edu',
        complaintCode: 'CMP-2026-TEST02',
        complaintTitle: 'Exam Hall Issue',
        referralSummary: 'Summary details here.',
        departmentName: 'Exam Department'
      }),
      (err) => err.status === 503
    );

    const disabledSvc = new EmailService({ config: loadEmailConfig({ ...validEmailEnv, EMAIL_ENABLED: 'false' }) });
    await assert.rejects(
      async () => disabledSvc.sendExternalReferralEmail({
        to: 'exam@college.edu',
        complaintCode: 'CMP-2026-TEST02',
        complaintTitle: 'Exam Hall Issue',
        referralSummary: 'Summary details here.',
        departmentName: 'Exam Department'
      }),
      (err) => err.status === 503
    );
  });

  test('sends professional referral email with CRL template and replyTo on valid SMTP acceptance', async () => {
    const sentPayloads = [];
    const mockTransporter = {
      sendMail: async (mail) => {
        sentPayloads.push(mail);
        return { messageId: '<msg-123@smtp.gmail.com>', accepted: [mail.to] };
      }
    };
    const svc = new EmailService({ config: loadEmailConfig(validEmailEnv), transporter: mockTransporter });

    const res = await svc.sendExternalReferralEmail({
      to: 'exam@college.edu',
      complaintCode: 'CMP-2026-EX01',
      complaintTitle: 'Revaluation Result Delay',
      referralSummary: 'Result has not been published after revaluation fee payment.',
      departmentName: 'Exam Department',
      referralReason: 'Requires Exam Section verification.',
      referralDate: '2026-12-15T06:00:00Z',
      portalUrl: 'https://exam.college.edu',
      referralId: 12
    });

    assert.equal(res.provider, 'smtp');
    assert.equal(res.acceptedBySmtp, true);
    assert.equal(res.messageId, '<msg-123@smtp.gmail.com>');
    assert.equal(sentPayloads.length, 1);
    assert.equal(sentPayloads[0].replyTo, 'crl.support@gmail.com');
    assert.match(sentPayloads[0].subject, /CMP-2026-EX01/);
    assert.match(sentPayloads[0].text, /Campus Resolve Ledger/);
    assert.match(sentPayloads[0].text, /Exam Department/);
    assert.match(sentPayloads[0].text, /Requires Exam Section verification/);
    assert.match(sentPayloads[0].text, /crl\.support@gmail\.com/);
  });

  test('handles SMTP authentication failure (EAUTH) and connection failure (ECONNECTION) without leaking secrets', async () => {
    const authFailSvc = new EmailService({
      config: loadEmailConfig(validEmailEnv),
      transporter: {
        sendMail: async () => {
          const e = new Error('Invalid login: 535-5.7.8 Username and Password not accepted');
          e.code = 'EAUTH';
          e.responseCode = 535;
          throw e;
        }
      }
    });

    await assert.rejects(
      async () => authFailSvc.sendExternalReferralEmail({
        to: 'exam@college.edu',
        complaintCode: 'CMP-2026-AUTH',
        complaintTitle: 'Test',
        referralSummary: 'Summary text.',
        departmentName: 'Exam Department'
      }),
      (err) => err.status === 502 && err.message.includes('SMTP authentication failed') && !err.message.includes('app-password-placeholder')
    );

    const connFailSvc = new EmailService({
      config: loadEmailConfig(validEmailEnv),
      transporter: {
        sendMail: async () => {
          const e = new Error('connect ETIMEDOUT');
          e.code = 'ECONNECTION';
          throw e;
        }
      }
    });

    await assert.rejects(
      async () => connFailSvc.sendExternalReferralEmail({
        to: 'placement@college.edu',
        complaintCode: 'CMP-2026-CONN',
        complaintTitle: 'Test',
        referralSummary: 'Summary text.',
        departmentName: 'Placement Department'
      }),
      (err) => err.status === 502 && err.message.includes('Unable to connect to SMTP server')
    );
  });

  test('ExternalRoutingService supports multiple department referrals and blocks duplicate resend to same recipient', async () => {
    let emailAlreadySent = false;
    const sentTo = [];
    const mockPool = {
      query: async (sql) => {
        if (sql.includes('FROM external_referrals er')) {
          return [[{
            id: 44,
            complaint_id: 9,
            complaint_code: 'CMP-2026-PL09',
            complaint_title: 'Placement Portal Issue',
            referral_summary: 'Student unable to upload resume.',
            department_name: 'Placement Department',
            dept_official_email: 'placement@college.edu',
            email_recipient: 'placement@college.edu',
            email_sent_at: emailAlreadySent ? new Date().toISOString() : null,
            portal_url: null,
            created_at: '2026-12-15T06:00:00Z'
          }]];
        }
        if (sql.includes('UPDATE external_referrals')) {
          emailAlreadySent = true;
          return [{ affectedRows: 1 }];
        }
        return [{ insertId: 1 }];
      }
    };

    const mockEmailSvc = new EmailService({
      config: loadEmailConfig(validEmailEnv),
      transporter: {
        sendMail: async (mail) => {
          sentTo.push(mail.to);
          return { messageId: `<msg-${sentTo.length}@smtp.gmail.com>`, accepted: [mail.to] };
        }
      }
    });

    const routing = new ExternalRoutingService(mockPool, mockEmailSvc);
    const faUser = { id: 3, role: 'Faculty Admin' };

    const first = await routing.sendReferralEmail(44, { recipient_email: 'placement@college.edu' }, faUser);
    assert.equal(first.acceptedBySmtp, true);
    assert.equal(sentTo.length, 1);

    // Duplicate send to same recipient is rejected with 409 Conflict
    await assert.rejects(
      async () => routing.sendReferralEmail(44, { recipient_email: 'placement@college.edu' }, faUser),
      (err) => err.status === 409
    );

    // Sending to a different department/recipient email is allowed
    const second = await routing.sendReferralEmail(44, { recipient_email: 'exam@college.edu' }, faUser);
    assert.equal(second.recipient, 'exam@college.edu');
    assert.equal(sentTo.length, 2);
  });
});
