/**
 * Optional server-side Google Analytics 4 Measurement Protocol helper.
 * Fires ONLY for server-verified purchase/refund events when GA4_API_SECRET is configured.
 * Strictly strips all PII (never transmits names, emails, phones, or LinkedIn URLs).
 */

export async function sendGa4ServerEvent({
  measurementId,
  apiSecret,
  clientId,
  eventName,
  params = {}
}) {
  if (!measurementId || !apiSecret) {
    return { sent: false, reason: 'missing_ga4_api_secret' };
  }
  const safeClientId = String(clientId || `srv.${Date.now()}`).replace(/[^a-zA-Z0-9._-]/g, '');

  // Strict PII whitelist filter
  const sanitizedParams = {};
  const allowedKeys = [
    'currency',
    'value',
    'transaction_id',
    'partner_id',
    'partner_name',
    'referral_code',
    'utm_source',
    'utm_medium',
    'utm_campaign',
    'utm_content',
    'event_slug',
    'pass_tier',
    'payment_status',
    'registration_id'
  ];

  for (const key of allowedKeys) {
    if (params[key] !== undefined && params[key] !== null && params[key] !== '') {
      sanitizedParams[key] = params[key];
    }
  }
  if (Array.isArray(params.items)) {
    sanitizedParams.items = params.items.slice(0, 5).map((item) => ({
      item_id: String(item.item_id || ''),
      item_name: String(item.item_name || ''),
      price: Number(item.price || 0),
      quantity: Number(item.quantity || 1)
    }));
  }

  const endpoint = `https://www.google-analytics.com/mp/collect?measurement_id=${encodeURIComponent(
    measurementId
  )}&api_secret=${encodeURIComponent(apiSecret)}`;

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        client_id: safeClientId,
        non_personalized_ads: true,
        events: [
          {
            name: eventName,
            params: sanitizedParams
          }
        ]
      }),
      signal: AbortSignal.timeout(5000)
    });
    return { sent: res.ok, status: res.status };
  } catch (err) {
    return { sent: false, reason: err.message };
  }
}

