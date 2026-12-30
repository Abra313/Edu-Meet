const corsHeaders = {
  'Access-Control-Allow-Headers': 'content-type, x-paystack-signature',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return response({ error: 'Method not allowed.' }, 405);

  const signature = request.headers.get('x-paystack-signature');
  if (!signature) return response({ error: 'Paystack signature is required.' }, 401);

  const rawBody = await request.text();
  let webhook: { event?: string; data?: { reference?: string } };
  try {
    webhook = JSON.parse(rawBody);
  } catch {
    return response({ error: 'Invalid webhook body.' }, 400);
  }

  if (webhook.event !== 'charge.success' || !webhook.data?.reference) {
    return response({ received: true });
  }

  const reference = webhook.data.reference;
  const targetFunction = reference.startsWith('EMF-')
    ? 'school-invoice-payments'
    : reference.startsWith('EM-')
      ? 'student-access-payments'
      : null;
  if (!targetFunction) return response({ received: true, ignored: true });

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  if (!supabaseUrl) return response({ error: 'Supabase URL is not configured.' }, 500);

  let forwarded: Response;
  try {
    forwarded = await fetch(`${supabaseUrl}/functions/v1/${targetFunction}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-paystack-signature': signature,
      },
      body: rawBody,
    });
  } catch {
    return response({ error: 'Could not forward the Paystack event to its payment handler.' }, 502);
  }

  const forwardedBody = await forwarded.text();
  return new Response(forwardedBody, {
    status: forwarded.status,
    headers: {
      ...corsHeaders,
      'Content-Type': forwarded.headers.get('Content-Type') || 'application/json',
    },
  });
});
