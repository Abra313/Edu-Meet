import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type, x-paystack-signature',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});
const platformFeeKobo = 50000;

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

type PaymentAttempt = {
  reference: string;
  school_id: string;
  parent_id: string;
  student_id: string;
  feature: 'id_card' | 'results';
  scope_key: string;
  amount_kobo: number;
  school_amount_kobo: number;
  platform_amount_kobo: number;
  subaccount_code: string | null;
  status: string;
  paid_at: string | null;
};
type PaymentDatabase = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          school_id: string;
          role: string;
          status: string | null;
          full_name: string | null;
          email: string | null;
          linked_student_admission_numbers: string[] | null;
          linked_student_admission_number: string | null;
          admission_number: string | null;
        };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: [];
      };
      school_workspaces: {
        Row: { school_id: string; data: Record<string, unknown> };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: [];
      };
      school_paystack_accounts: {
        Row: { school_id: string; subaccount_code: string | null; status: string };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: [];
      };
      student_results: {
        Row: { id: string; school_id: string; student_id: string; term: string; session: string; status: string };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: [];
      };
      school_access_payments: {
        Row: PaymentAttempt;
        Insert: {
          reference: string;
          school_id: string;
          parent_id: string;
          student_id: string;
          feature: 'id_card' | 'results';
          scope_key: string;
          amount_kobo: number;
          school_amount_kobo: number;
          platform_amount_kobo: number;
          currency: string;
          subaccount_code: string | null;
        };
        Update: Partial<PaymentAttempt>;
        Relationships: [];
      };
      school_paid_access_grants: {
        Row: {
          school_id: string;
          student_id: string;
          parent_id: string;
          feature: 'id_card' | 'results';
          scope_key: string;
          amount_kobo: number;
          currency: string;
          payment_reference: string;
        };
        Insert: {
          school_id: string;
          student_id: string;
          parent_id: string;
          feature: 'id_card' | 'results';
          scope_key: string;
          amount_kobo: number;
          currency: string;
          payment_reference: string;
        };
        Update: Partial<{
          school_id: string;
          student_id: string;
          parent_id: string;
          feature: 'id_card' | 'results';
          scope_key: string;
          amount_kobo: number;
          currency: string;
          payment_reference: string;
        }>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: Record<string, never>;
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
type AdminClient = SupabaseClient<PaymentDatabase>;

function toKobo(value: unknown, label: string): number {
  const amountText = String(value ?? 0).trim();
  if (!/^\d+(?:\.\d{1,2})?$/.test(amountText)) {
    throw new Error(`${label} must be a valid amount in naira, with up to two decimal places.`);
  }
  const [naira, kobo = ''] = amountText.split('.');
  const amountKobo = Number(naira) * 100 + Number(kobo.padEnd(2, '0') || 0);
  if (!Number.isSafeInteger(amountKobo) || amountKobo > 2_147_433_647) {
    throw new Error(`${label} is above the supported maximum.`);
  }
  return amountKobo;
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

async function settleVerifiedPayment(
  adminClient: AdminClient,
  secret: string,
  reference: string,
) {
  const { data: attempt, error: attemptError } = await adminClient
    .from('school_access_payments')
    .select('*')
    .eq('reference', reference)
    .maybeSingle();
  if (attemptError) throw new Error(`Could not load the payment record. ${attemptError.message}`);
  if (!attempt) throw new Error('The payment reference was not found.');
  if (attempt.status === 'paid') return { paid: true, reference };
  if (attempt.status !== 'pending' && attempt.status !== 'expired') return { paid: false, reference };

  const providerData = await paystackRequest(`/transaction/verify/${encodeURIComponent(reference)}`, secret);
  if (providerData.reference !== reference
    || providerData.status !== 'success'
    || Number(providerData.amount) !== Number(attempt.amount_kobo)
    || providerData.currency !== 'NGN') {
    if (providerData.status === 'failed' || providerData.status === 'abandoned') {
      const { error: updateError } = await adminClient
        .from('school_access_payments')
        .update({ status: 'failed' })
        .eq('reference', reference)
        .eq('status', 'pending');
      if (updateError) throw new Error(`Could not record the failed payment. ${updateError.message}`);
    }
    return { paid: false, reference };
  }

  const { error: grantError } = await adminClient
    .from('school_paid_access_grants')
    .upsert({
      school_id: attempt.school_id,
      student_id: attempt.student_id,
      parent_id: attempt.parent_id,
      feature: attempt.feature,
      scope_key: attempt.scope_key,
      amount_kobo: attempt.amount_kobo,
      currency: 'NGN',
      payment_reference: attempt.reference,
    }, { onConflict: 'school_id,student_id,feature,scope_key', ignoreDuplicates: true });
  if (grantError) throw new Error(`Payment succeeded, but access could not be recorded. ${grantError.message}`);

  const { error: paidError } = await adminClient
    .from('school_access_payments')
    .update({ status: 'paid', paid_at: new Date().toISOString() })
    .eq('reference', reference)
    .in('status', ['pending', 'expired']);
  if (paidError) throw new Error(`Payment succeeded, but its status could not be saved. ${paidError.message}`);
  return { paid: true, reference };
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
  if (!paystackSecret) return response({ error: 'Paystack is not configured yet. Ask the administrator to configure the payment service.' }, 503);

  const adminClient = createClient<PaymentDatabase>(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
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
      await settleVerifiedPayment(adminClient, paystackSecret, webhook.data.reference);
      return response({ received: true });
    } catch (error) {
      return response({ error: error instanceof Error ? error.message : 'Could not process the Paystack webhook.' }, 500);
    }
  }

  const accessToken = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!accessToken) return response({ error: 'Sign in as the linked parent to continue.' }, 401);
  const { data: authData, error: authError } = await adminClient.auth.getUser(accessToken);
  if (authError || !authData.user) return response({ error: 'Your sign-in session is invalid or expired. Sign in again.' }, 401);

  const { data: requester, error: profileError } = await adminClient
    .from('profiles')
    .select('id,school_id,role,status,full_name,email,linked_student_admission_numbers,linked_student_admission_number')
    .eq('id', authData.user.id)
    .maybeSingle();
  if (profileError) return response({ error: `Could not verify the parent account. ${profileError.message}` }, 500);
  if (!requester || requester.role !== 'parent' || String(requester.status || '').toLowerCase() !== 'active') {
    return response({ error: 'Only an active parent account can pay for student access.' }, 403);
  }

  let body: Record<string, unknown>;
  try { body = await request.json(); } catch { return response({ error: 'Invalid payment request.' }, 400); }
  const action = String(body.action || '');
  if (action === 'verify') {
    const reference = String(body.reference || '').trim();
    if (!reference) return response({ error: 'Payment reference is required.' }, 400);
    const { data: payment, error: paymentError } = await adminClient
      .from('school_access_payments')
      .select('parent_id')
      .eq('reference', reference)
      .maybeSingle();
    if (paymentError) return response({ error: `Could not load the payment. ${paymentError.message}` }, 500);
    if (!payment || payment.parent_id !== requester.id) return response({ error: 'This payment does not belong to your parent account.' }, 403);
    try {
      const result = await settleVerifiedPayment(adminClient, paystackSecret, reference);
      return response(result);
    } catch (error) {
      return response({ error: error instanceof Error ? error.message : 'Could not verify the payment.' }, 502);
    }
  }
  if (action !== 'initialize') return response({ error: 'Choose a valid payment action.' }, 400);

  const feature = String(body.feature || '');
  if (feature !== 'id_card' && feature !== 'results') return response({ error: 'Choose a valid student feature.' }, 400);
  const admissionNumber = String(body.studentAdmissionNumber || '').trim().toUpperCase();
  if (!admissionNumber) return response({ error: 'Choose a linked student.' }, 400);
  const linkedAdmissions = new Set([
    ...(Array.isArray(requester.linked_student_admission_numbers) ? requester.linked_student_admission_numbers : []),
    requester.linked_student_admission_number || '',
  ].map((value) => String(value).trim().toUpperCase()).filter(Boolean));
  if (!linkedAdmissions.has(admissionNumber)) return response({ error: 'This student is not linked to your parent account.' }, 403);

  const { data: student, error: studentError } = await adminClient
    .from('profiles')
    .select('id,admission_number,status')
    .eq('school_id', requester.school_id)
    .eq('role', 'student')
    .eq('admission_number', admissionNumber)
    .maybeSingle();
  if (studentError) return response({ error: `Could not verify the selected student. ${studentError.message}` }, 500);
  if (!student || student.status !== 'Active') return response({ error: 'The selected student account is missing or inactive.' }, 404);

  let scopeKey = 'once';
  let term = '';
  let session = '';
  if (feature === 'results') {
    term = String(body.term || '').trim();
    session = String(body.session || '').trim();
    if (!term || !session || term.length > 50 || session.length > 50) {
      return response({ error: 'Choose a valid term and academic session.' }, 400);
    }
    scopeKey = `${session}:${term}`;
    const { data: publishedResult, error: resultError } = await adminClient
      .from('student_results')
      .select('id')
      .eq('school_id', requester.school_id)
      .eq('student_id', student.id)
      .eq('term', term)
      .eq('session', session)
      .eq('status', 'published')
      .limit(1)
      .maybeSingle();
    if (resultError) return response({ error: `Could not verify that this result has been released. ${resultError.message}` }, 500);
    if (!publishedResult) return response({ error: 'This result has not been released yet. No payment was taken.' }, 409);
  }

  const { data: existingGrant, error: grantLookupError } = await adminClient
    .from('school_paid_access_grants')
    .select('payment_reference')
    .eq('school_id', requester.school_id)
    .eq('student_id', student.id)
    .eq('feature', feature)
    .eq('scope_key', scopeKey)
    .maybeSingle();
  if (grantLookupError) return response({ error: `Could not check existing access. ${grantLookupError.message}` }, 500);
  if (existingGrant) return response({ alreadyPaid: true, reference: existingGrant.payment_reference });

  const { data: workspace, error: workspaceError } = await adminClient
    .from('school_workspaces')
    .select('data')
    .eq('school_id', requester.school_id)
    .maybeSingle();
  if (workspaceError) return response({ error: `Could not load school access pricing. ${workspaceError.message}` }, 500);
  const workspaceData = isRecord(workspace?.data) ? workspace.data : {};
  const profile = isRecord(workspaceData.profile) ? workspaceData.profile : {};

  let schoolAmountKobo: number;
  try {
    schoolAmountKobo = toKobo(feature === 'id_card' ? profile.idCardPrice : profile.resultAccessPrice, 'School access price');
  } catch (error) {
    return response({ error: error instanceof Error ? error.message : 'The school access price is invalid.' }, 409);
  }
  let subaccountCode = '';
  if (schoolAmountKobo > 0) {
    const { data: paystackAccount, error: paystackAccountError } = await adminClient
      .from('school_paystack_accounts')
      .select('subaccount_code,status')
      .eq('school_id', requester.school_id)
      .maybeSingle();
    if (paystackAccountError) {
      return response({ error: `Could not load the school Paystack account. ${paystackAccountError.message}` }, 500);
    }
    if (paystackAccount?.status === 'active') subaccountCode = String(paystackAccount.subaccount_code || '').trim();
  }
  if (schoolAmountKobo > 0 && !/^ACCT_[A-Za-z0-9]+$/.test(subaccountCode)) {
    return response({ error: 'The school must add its Paystack subaccount code before collecting a school access fee.' }, 409);
  }

  const { error: expiredError } = await adminClient
    .from('school_access_payments')
    .update({ status: 'expired' })
    .eq('school_id', requester.school_id)
    .eq('student_id', student.id)
    .eq('feature', feature)
    .eq('scope_key', scopeKey)
    .eq('status', 'pending')
    .lt('created_at', new Date(Date.now() - 30 * 60 * 1000).toISOString());
  if (expiredError) return response({ error: `Could not refresh an expired payment attempt. ${expiredError.message}` }, 500);

  const reference = `EM-${crypto.randomUUID()}`;
  const amountKobo = platformFeeKobo + schoolAmountKobo;
  const { error: insertError } = await adminClient.from('school_access_payments').insert({
    reference,
    school_id: requester.school_id,
    parent_id: requester.id,
    student_id: student.id,
    feature,
    scope_key: scopeKey,
    amount_kobo: amountKobo,
    school_amount_kobo: schoolAmountKobo,
    platform_amount_kobo: platformFeeKobo,
    currency: 'NGN',
    subaccount_code: subaccountCode || null,
  });
  if (insertError) {
    if (insertError.code === '23505') return response({ error: 'A payment is already in progress for this student and access period. Complete it or try again in 30 minutes.' }, 409);
    return response({ error: `Could not start the payment. ${insertError.message}` }, 500);
  }

  const origin = request.headers.get('origin') || '';
  let callbackUrl: string;
  try {
    const callbackOrigin = new URL(origin);
    if (callbackOrigin.protocol !== 'https:' && callbackOrigin.hostname !== 'localhost') {
      throw new Error('The payment return address is not secure.');
    }
    const callback = new URL('/', callbackOrigin.origin);
    callback.searchParams.set('access_payment', '1');
    callback.searchParams.set('page', feature === 'results' ? 'results' : 'home');
    callbackUrl = callback.toString();
  } catch {
    await adminClient.from('school_access_payments').update({ status: 'failed' }).eq('reference', reference);
    return response({ error: 'Could not validate the payment return address.' }, 400);
  }

  try {
    const paystackBody: Record<string, unknown> = {
      email: authData.user.email || requester.email,
      amount: amountKobo,
      reference,
      currency: 'NGN',
      callback_url: callbackUrl,
      metadata: {
        school_id: requester.school_id,
        student_admission_number: admissionNumber,
        feature,
        scope_key: scopeKey,
      },
    };
    if (schoolAmountKobo > 0) {
      paystackBody.subaccount = subaccountCode;
      paystackBody.transaction_charge = platformFeeKobo;
      paystackBody.bearer = 'account';
    }
    const initialized = await paystackRequest('/transaction/initialize', paystackSecret, {
      method: 'POST',
      body: JSON.stringify(paystackBody),
    });
    if (!initialized.authorization_url) throw new Error('Paystack did not return a checkout link.');
    return response({ authorizationUrl: initialized.authorization_url, reference });
  } catch (error) {
    const { error: updateError } = await adminClient
      .from('school_access_payments')
      .update({ status: 'failed' })
      .eq('reference', reference)
      .eq('status', 'pending');
    if (updateError) console.error('Could not mark an uninitialized access payment as failed.', updateError);
    return response({ error: error instanceof Error ? error.message : 'Could not start the Paystack payment.' }, 502);
  }
});
