/**
 * Optional free Google Sheets / CRM Webhook connector.
 * Set GOOGLE_SHEETS_WEBHOOK_URL (e.g., deployed Google Apps Script Web App)
 * to mirror registration and verified payment status updates cleanly into Google Sheets.
 */

export async function syncToGoogleSheetsWebhook(webhookUrl, payload) {
  if (!webhookUrl) {
    return { sent: false, reason: 'not_configured' };
  }
  try {
    const res = await fetch(webhookUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: AbortSignal.timeout(6000)
    });
    return { sent: res.ok, status: res.status };
  } catch (err) {
    return { sent: false, reason: err.message };
  }
}

