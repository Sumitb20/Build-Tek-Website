/**
 * BuildTek Events — Optional Free Google Sheets Auto-Sync Script
 *
 * Setup (2 minutes, $0 cost):
 * 1. Create a Google Sheet with columns:
 *    Registration ID | Action | Event | Partner ID | Partner Name | Referral Code |
 *    First Touch Code | Full Name | Work Email | Phone | Organization | Job Title |
 *    Country | Pass Tier | Payment Status | Amount Paid | Currency | Transaction ID |
 *    UTM Source | UTM Medium | UTM Campaign | UTM Content | Registered At | Updated At
 * 2. Open Extensions -> Apps Script and paste this file.
 * 3. Click Deploy -> New deployment -> Web app -> Execute as: Me -> Who has access: Anyone.
 * 4. Copy the Web App URL into GOOGLE_SHEETS_WEBHOOK_URL in your server .env file.
 */

function doPost(e) {
  try {
    var data = JSON.parse(e.postData.contents || '{}');
    var reg = data.registration || {};
    var ss = SpreadsheetApp.getActiveSpreadsheet();
    var sheet = ss.getSheetByName('Referrals') || ss.getSheets()[0];

    var row = [
      reg.id || '',
      data.action || '',
      reg.event_id || '',
      reg.partner_id || '',
      reg.partner_name_snapshot || '',
      reg.referral_code || '',
      reg.first_touch_code || '',
      reg.full_name || '',
      reg.work_email || '',
      reg.phone || '',
      reg.organization || '',
      reg.job_title || '',
      reg.country || '',
      reg.pass_tier || '',
      reg.payment_status || '',
      reg.amount_paid || 0,
      reg.currency || 'USD',
      reg.transaction_id || '',
      reg.utm_source || '',
      reg.utm_medium || '',
      reg.utm_campaign || '',
      reg.utm_content || '',
      reg.registered_at || '',
      new Date().toISOString()
    ];

    var rows = sheet.getDataRange().getValues();
    var existingRowIdx = -1;
    for (var i = 1; i < rows.length; i++) {
      if (String(rows[i][0]) === String(reg.id || '')) {
        existingRowIdx = i + 1;
        break;
      }
    }

    if (existingRowIdx > 0) {
      sheet.getRange(existingRowIdx, 1, 1, row.length).setValues([row]);
    } else {
      sheet.appendRow(row);
    }

    return ContentService
      .createTextOutput(JSON.stringify({ ok: true }))
      .setMimeType(ContentService.MimeType.JSON);
  } catch (err) {
    return ContentService
      .createTextOutput(JSON.stringify({ ok: false, error: String(err) }))
      .setMimeType(ContentService.MimeType.JSON);
  }
}

