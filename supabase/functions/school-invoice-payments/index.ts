import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-paystack-signature',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const platformFeeKobo = 5000;

type InvoicePayment = {
  id: string;
  school_id: string;
  invoice_id: string;
  parent_id: string;
  reference: string;
  receipt_number: string | null;
  principal_amount_kobo: number;
  platform_fee_kobo: number;
  gross_amount_kobo: number;
  payment_method: string;
  status: string;
  checkout_url: string | null;
};
type InvoiceDatabase = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          school_id: string;
          role: string;
          status: string | null;
          email: string | null;
        };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: [];
      };
      school_fee_invoices: {
        Row: {
          id: string;
          school_id: string;
          parent_id: string;
          invoice_number: string;
          session: string;
          term: string;
          total_amount: number;
          currency: string;
        };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: [];
      };
      school_fee_invoice_payments: {
        Row: InvoicePayment;
        Insert: Record<string, unknown>;
        Update: Partial<InvoicePayment>;
        Relationships: [];
      };
      school_paystack_accounts: {
        Row: { school_id: string; subaccount_code: string | null; status: string };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      reserve_school_fee_invoice_payment: {
        Args: {
          target_invoice_id: string;
          target_parent_id: string;
          target_reference: string;
          target_principal_amount_kobo: number;
        };
        Returns: Record<string, unknown>;
      };
      complete_school_fee_invoice_payment: {
        Args: { target_reference: string };
        Returns: Record<string, unknown>;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
type AdminClient = SupabaseClient<InvoiceDatabase>;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function toKobo(value: unknown): number {
  const amountText = String(value ?? '').trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(amountText)) {
    throw new Error('Enter a valid payment amount with up to two decimal places.');
  }
  const [naira, kobo = ''] = amountText.split('.');
  const amountKobo = Number(naira) * 100 + Number(kobo.padEnd(2, '0') || 0);
  if (!Number.isSafeInteger(amountKobo) || amountKobo <= 0 || amountKobo > 2_147_483_647) {
    throw new Error('The payment amount is outside the supported range.');
  }
  return amountKobo;
}

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

async function paystackRequest(path: string, secret: string, init?: RequestInit) {
  const result = await fetch(`https://api.paystack.co${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${secret}`,
      'Content-Type': 'application/json',
      ...init?.headers,
    },
  });
  const body = await result.json().catch(() => null);
  if (!result.ok || !body?.status) {
    throw new Error(body?.message || `Paystack request failed with status ${result.status}.`);
  }
  return body.data;
}

async function validWebhookSignature(rawBody: string, signature: string, secret: string) {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-512' },
    false,
    ['sign'],
  );
  const digest = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(rawBody)));
  const expected = Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
  if (signature.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= expected.charCodeAt(index) ^ signature.charCodeAt(index);
  }
  return difference === 0;
}

async function settlePayment(adminClient: AdminClient, secret: string, reference: string) {
  const { data: payment, error: paymentError } = await adminClient
    .from('school_fee_invoice_payments')
    .select('*')
    .eq('reference', reference)
    .maybeSingle();
  if (paymentError) throw new Error(`Could not load the invoice payment. ${paymentError.message}`);
  if (!payment) throw new Error('The payment reference was not found.');
  if (payment.status === 'paid') return { paid: true, reference, receiptNumber: payment.receipt_number };
  if (payment.status !== 'pending') return { paid: false, reference };

  const providerData = await paystackRequest(`/transaction/verify/${encodeURIComponent(reference)}`, secret);
  if (providerData.reference !== reference) return { paid: false, reference };
  if (providerData.status === 'failed' || providerData.status === 'abandoned') {
    const { error } = await adminClient
      .from('school_fee_invoice_payments')
      .update({ status: 'failed' })
      .eq('reference', reference)
      .eq('status', 'pending');
    if (error) throw new Error(`Could not record the failed payment. ${error.message}`);
    return { paid: false, reference };
  }
  if (providerData.status !== 'success') return { paid: false, reference };
  if (Number(providerData.amount) !== Number(payment.gross_amount_kobo) || providerData.currency !== 'NGN') {
    return { paid: false, reference };
  }

  const { data, error } = await adminClient.rpc('complete_school_fee_invoice_payment', {
    target_reference: reference,
  });
  if (error) throw new Error(`Could not update the invoice balance. ${error.message}`);
  if (!data?.paid && data?.overpaid) {
    return { paid: false, overpaid: true, reference };
  }
  return { paid: Boolean(data?.paid), reference, receiptNumber: data?.receiptNumber };
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return response({ error: 'Method not allowed.' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const paystackSecret = Deno.env.get('PAYSTACK_SECRET_KEY');
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return response({ error: 'Supabase payment service is not configured.' }, 500);
  }
  if (!paystackSecret) {
    return response({ error: 'Paystack is not configured yet. Ask the administrator to configure the payment service.' }, 503);
  }

  const adminClient = createClient<InvoiceDatabase>(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const paystackSignature = request.headers.get('x-paystack-signature');
  if (paystackSignature) {
    const rawBody = await request.text();
    if (!await validWebhookSignature(rawBody, paystackSignature, paystackSecret)) {
      return response({ error: 'Invalid Paystack webhook signature.' }, 401);
    }
    let webhook: { event?: string; data?: { reference?: string } };
    try { webhook = JSON.parse(rawBody); } catch { return response({ error: 'Invalid webhook body.' }, 400); }
    if (webhook.event !== 'charge.success' || !webhook.data?.reference) return response({ received: true });
    try {
      await settlePayment(adminClient, paystackSecret, webhook.data.reference);
      return response({ received: true });
    } catch (error) {
      return response({ error: error instanceof Error ? error.message : 'Could not process the Paystack webhook.' }, 500);
    }
  }

  const accessToken = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!accessToken) return response({ error: 'Sign in as the linked parent to continue.' }, 401);
  const { data: authData, error: authError } = await adminClient.auth.getUser(accessToken);
  if (authError || !authData.user) return response({ error: 'Your sign-in session is invalid or expired. Sign in again.' }, 401);

  const { data: parent, error: parentError } = await adminClient
    .from('profiles')
    .select('id,school_id,role,status,email')
    .eq('id', authData.user.id)
    .maybeSingle();
  if (parentError) return response({ error: `Could not verify the parent account. ${parentError.message}` }, 500);
  if (!parent || parent.role !== 'parent' || String(parent.status || '').toLowerCase() !== 'active') {
    return response({ error: 'Only an active parent account can pay school invoices.' }, 403);
  }

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return response({ error: 'Invalid payment request.' }, 400); }
  const action = String(body.action || '');
  if (action === 'verify') {
    const reference = String(body.reference || '').trim();
    if (!reference) return response({ error: 'Payment reference is required.' }, 400);
    const { data: payment, error } = await adminClient
      .from('school_fee_invoice_payments')
      .select('parent_id')
      .eq('reference', reference)
      .maybeSingle();
    if (error) return response({ error: `Could not load the payment. ${error.message}` }, 500);
    if (!payment || payment.parent_id !== parent.id) {
      return response({ error: 'This payment does not belong to your parent account.' }, 403);
    }
    try {
      const result = await settlePayment(adminClient, paystackSecret, reference);
      return response(result);
    } catch (error) {
      return response({ error: error instanceof Error ? error.message : 'Could not verify the payment.' }, 502);
    }
  }
  if (action !== 'initialize') return response({ error: 'Choose a valid payment action.' }, 400);

  const invoiceId = String(body.invoiceId || '').trim();
  if (!invoiceId) return response({ error: 'Choose a school invoice.' }, 400);
  let principalAmountKobo: number;
  try { principalAmountKobo = toKobo(body.amount); } catch (error) {
    return response({ error: error instanceof Error ? error.message : 'Enter a valid payment amount.' }, 400);
  }

  const { data: invoice, error: invoiceError } = await adminClient
    .from('school_fee_invoices')
    .select('id,school_id,parent_id,invoice_number,total_amount,currency')
    .eq('id', invoiceId)
    .eq('school_id', parent.school_id)
    .eq('parent_id', parent.id)
    .maybeSingle();
  if (invoiceError) return response({ error: `Could not load the school invoice. ${invoiceError.message}` }, 500);
  if (!invoice) return response({ error: 'This invoice is not available to your parent account.' }, 404);

  const { data: paystackAccount, error: paystackAccountError } = await adminClient
    .from('school_paystack_accounts')
    .select('subaccount_code,status')
    .eq('school_id', parent.school_id)
    .maybeSingle();
  if (paystackAccountError) return response({ error: `Could not load the school Paystack account. ${paystackAccountError.message}` }, 500);
  const subaccountCode = paystackAccount?.status === 'active'
    ? String(paystackAccount.subaccount_code || '').trim()
    : '';
  if (!/^ACCT_[A-Za-z0-9]+$/.test(subaccountCode)) {
    return response({ error: 'The school has not configured its Paystack payout account yet. Contact the school administrator.' }, 409);
  }

  const { data: pendingPayment, error: pendingError } = await adminClient
    .from('school_fee_invoice_payments')
    .select('reference,principal_amount_kobo,gross_amount_kobo,checkout_url,status')
    .eq('invoice_id', invoice.id)
    .eq('parent_id', parent.id)
    .eq('status', 'pending')
    .maybeSingle();
  if (pendingError) return response({ error: `Could not check pending invoice payments. ${pendingError.message}` }, 500);
  if (pendingPayment) {
    try {
      const previous = await settlePayment(adminClient, paystackSecret, pendingPayment.reference);
      if (previous.paid) return response({ ...previous, alreadyPaid: true });
    } catch (error) {
      return response({ error: error instanceof Error ? error.message : 'Could not check the pending payment.' }, 502);
    }
    const { data: latestPending, error: latestError } = await adminClient
      .from('school_fee_invoice_payments')
      .select('checkout_url,status')
      .eq('reference', pendingPayment.reference)
      .maybeSingle();
    if (latestError) return response({ error: `Could not reload the pending payment. ${latestError.message}` }, 500);
    if (latestPending?.status === 'pending') {
      if (!latestPending.checkout_url) return response({ error: 'A payment is already in progress. Please retry shortly or contact the school administrator.' }, 409);
      return response({ authorizationUrl: latestPending.checkout_url, reference: pendingPayment.reference });
    }
  }

  const reference = `EMF-${crypto.randomUUID()}`;
  const { data: reservation, error: reserveError } = await adminClient.rpc('reserve_school_fee_invoice_payment', {
    target_invoice_id: invoice.id,
    target_parent_id: parent.id,
    target_reference: reference,
    target_principal_amount_kobo: principalAmountKobo,
  });
  if (reserveError) {
    const message = reserveError.message || 'Could not reserve this invoice payment.';
    return response({ error: message }, reserveError.code === '23505' || /balance|in progress|greater than/i.test(message) ? 409 : 500);
  }

  const origin = request.headers.get('origin') || '';
  let callbackUrl: string;
  try {
    const callbackOrigin = new URL(origin);
    if (callbackOrigin.protocol !== 'https:' && callbackOrigin.hostname !== 'localhost') {
      throw new Error('The payment return address is not secure.');
    }
    const callback = new URL('/', callbackOrigin.origin);
    callback.searchParams.set('invoice_payment', '1');
    callback.searchParams.set('page', 'home');
    callbackUrl = callback.toString();
  } catch {
    await adminClient.from('school_fee_invoice_payments')
      .update({ status: 'failed' })
      .eq('reference', reference)
      .eq('status', 'pending');
    return response({ error: 'Could not validate the payment return address.' }, 400);
  }

  try {
    const initialized = await paystackRequest('/transaction/initialize', paystackSecret, {
      method: 'POST',
      body: JSON.stringify({
        email: authData.user.email || parent.email,
        amount: reservation.grossAmountKobo,
        reference,
        currency: 'NGN',
        callback_url: callbackUrl,
        subaccount: subaccountCode,
        transaction_charge: platformFeeKobo,
        bearer: 'account',
        metadata: {
          invoice_id: invoice.id,
          invoice_number: invoice.invoice_number,
          parent_id: parent.id,
          fee_amount_kobo: reservation.principalAmountKobo,
          platform_fee_kobo: platformFeeKobo,
        },
      }),
    });
    if (!initialized.authorization_url) throw new Error('Paystack did not return a checkout link.');
    const { error: urlError } = await adminClient
      .from('school_fee_invoice_payments')
      .update({ checkout_url: initialized.authorization_url })
      .eq('reference', reference)
      .eq('status', 'pending');
    if (urlError) throw new Error(`Could not save the payment link. ${urlError.message}`);
    return response({ authorizationUrl: initialized.authorization_url, reference });
  } catch (error) {
    const { error: updateError } = await adminClient
      .from('school_fee_invoice_payments')
      .update({ status: 'failed' })
      .eq('reference', reference)
      .eq('status', 'pending');
    if (updateError) console.error('Could not mark an uninitialized invoice payment as failed.', updateError);
    return response({ error: error instanceof Error ? error.message : 'Could not start the Paystack payment.' }, 502);
  }
});
