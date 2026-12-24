import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

type AccountStatus = 'creating' | 'active' | 'failed';
type PaystackBank = {
  name: string;
  code: string;
  active?: boolean;
};
type SchoolAccount = {
  school_id: string;
  subaccount_code: string | null;
  status: AccountStatus;
  settlement_bank_code: string | null;
  settlement_bank_name: string | null;
  account_name: string | null;
  account_number_last4: string | null;
};
type SetupDatabase = {
  public: {
    Tables: {
      profiles: {
        Row: {
          id: string;
          school_id: string;
          role: string;
          status: string | null;
          full_name: string;
          email: string;
          phone: string | null;
        };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: [];
      };
      schools: {
        Row: { id: string; name: string; phone: string | null };
        Insert: Record<string, unknown>;
        Update: Record<string, unknown>;
        Relationships: [];
      };
      school_paystack_accounts: {
        Row: SchoolAccount;
        Insert: Record<string, unknown>;
        Update: Partial<SchoolAccount>;
        Relationships: [];
      };
    };
    Views: Record<string, never>;
    Functions: {
      reserve_school_paystack_subaccount_setup: {
        Args: {
          target_school_id: string;
          target_admin_id: string;
          target_bank_code: string;
          target_bank_name: string;
          target_account_name: string;
          target_account_number_last4: string;
        };
        Returns: Record<string, unknown>;
      };
      complete_school_paystack_subaccount_setup: {
        Args: {
          target_school_id: string;
          target_admin_id: string;
          target_subaccount_code: string;
        };
        Returns: string;
      };
      fail_school_paystack_subaccount_setup: {
        Args: { target_school_id: string; target_admin_id: string };
        Returns: undefined;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
};
type SetupClient = SupabaseClient<SetupDatabase>;

class PaystackRejectedError extends Error {}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === 'object' && !Array.isArray(value));
}

function response(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function validateBankDetails(bankCode: string, accountNumber: string) {
  if (!/^[A-Za-z0-9_-]{1,30}$/.test(bankCode)) {
    throw new Error('Select a valid Nigerian bank.');
  }
  if (!/^\d{10}$/.test(accountNumber)) {
    throw new Error('Enter the 10-digit Nigerian bank account number.');
  }
}

async function paystackRequest(path: string, secret: string, init?: RequestInit): Promise<unknown> {
  let result: Response;
  try {
    result = await fetch(`https://api.paystack.co${path}`, {
      ...init,
      headers: {
        Authorization: `Bearer ${secret}`,
        'Content-Type': 'application/json',
        ...init?.headers,
      },
    });
  } catch (error) {
    throw new Error(`Could not reach Paystack. ${error instanceof Error ? error.message : 'Try again later.'}`);
  }

  let body: unknown = null;
  try {
    body = await result.json();
  } catch {
    throw new Error(`Paystack returned an invalid response (HTTP ${result.status}).`);
  }
  if (!result.ok || !isRecord(body) || body.status !== true) {
    const message = isRecord(body) && typeof body.message === 'string'
      ? body.message
      : `Paystack request failed with status ${result.status}.`;
    throw new PaystackRejectedError(message);
  }
  return body.data;
}

async function getBanks(secret: string): Promise<PaystackBank[]> {
  const data = await paystackRequest('/bank?country=nigeria&use_cursor=false&perPage=100', secret);
  if (!Array.isArray(data)) throw new Error('Paystack returned an invalid bank list.');
  return data
    .filter((bank): bank is Record<string, unknown> => isRecord(bank)
      && typeof bank.name === 'string'
      && typeof bank.code === 'string'
      && bank.active !== false)
    .map((bank) => ({
      name: String(bank.name),
      code: String(bank.code),
      active: typeof bank.active === 'boolean' ? bank.active : undefined,
    }));
}

async function resolveAccount(secret: string, bankCode: string, accountNumber: string) {
  const query = new URLSearchParams({ account_number: accountNumber, bank_code: bankCode });
  const data = await paystackRequest(`/bank/resolve?${query.toString()}`, secret);
  if (!isRecord(data) || typeof data.account_name !== 'string' || !data.account_name.trim()) {
    throw new Error('Paystack could not verify that bank account.');
  }
  return data.account_name.trim();
}

function apiStatusFor(error: unknown) {
  if (error instanceof PaystackRejectedError) return 422;
  if (error instanceof Error && /already configured|already in progress/i.test(error.message)) return 409;
  return 500;
}

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return response({ error: 'Method not allowed.' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const paystackSecret = Deno.env.get('PAYSTACK_SECRET_KEY');
  if (!supabaseUrl || !serviceRoleKey) {
    return response({ error: 'Supabase payment service is not configured.' }, 500);
  }
  if (!paystackSecret) {
    return response({ error: 'Paystack is not configured yet. Ask the administrator to configure the payment service.' }, 503);
  }

  const adminClient = createClient<SetupDatabase>(supabaseUrl, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const accessToken = request.headers.get('Authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!accessToken) return response({ error: 'Sign in as the school administrator to continue.' }, 401);
  const { data: authData, error: authError } = await adminClient.auth.getUser(accessToken);
  if (authError || !authData.user) {
    return response({ error: 'Your sign-in session is invalid or expired. Sign in again.' }, 401);
  }

  const { data: admin, error: adminError } = await adminClient
    .from('profiles')
    .select('id,school_id,role,status,full_name,email,phone')
    .eq('id', authData.user.id)
    .maybeSingle();
  if (adminError) return response({ error: `Could not verify the administrator account. ${adminError.message}` }, 500);
  if (!admin || admin.role !== 'admin' || String(admin.status || '').toLowerCase() !== 'active') {
    return response({ error: 'Only an active school administrator can manage the Paystack account.' }, 403);
  }

  let body: Record<string, unknown>;
  try {
    const parsed: unknown = await request.json();
    if (!isRecord(parsed)) return response({ error: 'Invalid Paystack setup request.' }, 400);
    body = parsed;
  } catch {
    return response({ error: 'Invalid Paystack setup request.' }, 400);
  }

  const action = String(body.action || '');
  if (action === 'banks') {
    try {
      return response({ banks: await getBanks(paystackSecret) });
    } catch (error) {
      return response({ error: error instanceof Error ? error.message : 'Could not load Nigerian banks.' }, apiStatusFor(error));
    }
  }

  const bankCode = String(body.bankCode || '').trim();
  const accountNumber = String(body.accountNumber || '').trim();
  try {
    validateBankDetails(bankCode, accountNumber);
  } catch (error) {
    return response({ error: error instanceof Error ? error.message : 'Enter valid bank details.' }, 400);
  }

  if (action === 'verify') {
    try {
      const bank = (await getBanks(paystackSecret)).find((item) => item.code === bankCode);
      if (!bank) return response({ error: 'Select an active Nigerian bank from the list.' }, 400);
      const accountName = await resolveAccount(paystackSecret, bankCode, accountNumber);
      return response({ accountName, bankName: bank.name });
    } catch (error) {
      return response({ error: error instanceof Error ? error.message : 'Could not verify this bank account.' }, apiStatusFor(error));
    }
  }

  if (action !== 'create') return response({ error: 'Choose a valid Paystack setup action.' }, 400);

  const { data: school, error: schoolError } = await adminClient
    .from('schools')
    .select('id,name,phone')
    .eq('id', admin.school_id)
    .maybeSingle();
  if (schoolError) return response({ error: `Could not load the school profile. ${schoolError.message}` }, 500);
  if (!school) return response({ error: 'The school account was not found.' }, 404);

  let bank: PaystackBank;
  let accountName: string;
  try {
    const banks = await getBanks(paystackSecret);
    const selectedBank = banks.find((item) => item.code === bankCode);
    if (!selectedBank) return response({ error: 'Select an active Nigerian bank from the list.' }, 400);
    bank = selectedBank;
    accountName = await resolveAccount(paystackSecret, bankCode, accountNumber);
  } catch (error) {
    return response({ error: error instanceof Error ? error.message : 'Could not verify this bank account.' }, apiStatusFor(error));
  }

  const { data: reservation, error: reserveError } = await adminClient.rpc('reserve_school_paystack_subaccount_setup', {
    target_school_id: admin.school_id,
    target_admin_id: admin.id,
    target_bank_code: bank.code,
    target_bank_name: bank.name,
    target_account_name: accountName,
    target_account_number_last4: accountNumber.slice(-4),
  });
  if (reserveError) {
    const status = /already configured|already in progress/i.test(reserveError.message) ? 409 : 500;
    return response({ error: reserveError.message || 'Could not reserve school Paystack setup.' }, status);
  }
  if (isRecord(reservation) && reservation.alreadyConfigured === true) {
    return response({ alreadyConfigured: true, subaccountCode: reservation.subaccountCode });
  }

  const contactName = admin.full_name.trim() || school.name;
  const contactEmail = authData.user.email || admin.email;
  const contactPhone = admin.phone?.trim() || school.phone?.trim() || '';
  let remoteSubaccountCode = '';
  try {
    const created = await paystackRequest('/subaccount', paystackSecret, {
      method: 'POST',
      body: JSON.stringify({
        business_name: school.name,
        settlement_bank: bank.code,
        account_number: accountNumber,
        percentage_charge: 0,
        primary_contact_email: contactEmail,
        primary_contact_name: contactName,
        ...(contactPhone ? { primary_contact_phone: contactPhone } : {}),
        metadata: { school_id: admin.school_id },
      }),
    });
    if (!isRecord(created) || typeof created.subaccount_code !== 'string') {
      throw new Error('Paystack created a subaccount but returned no subaccount code. Contact support before retrying.');
    }
    remoteSubaccountCode = created.subaccount_code;

    const { data: savedCode, error: saveError } = await adminClient.rpc('complete_school_paystack_subaccount_setup', {
      target_school_id: admin.school_id,
      target_admin_id: admin.id,
      target_subaccount_code: remoteSubaccountCode,
    });
    if (saveError || savedCode !== remoteSubaccountCode) {
      throw new Error(`Paystack created subaccount ${remoteSubaccountCode}, but Edu-Meet could not save it. Contact support with this code before retrying.`);
    }
    return response({
      alreadyConfigured: false,
      subaccountCode: savedCode,
      accountName,
      bankName: bank.name,
      accountNumberLast4: accountNumber.slice(-4),
      status: 'active',
    });
  } catch (error) {
    if (!remoteSubaccountCode && error instanceof PaystackRejectedError) {
      const { error: failError } = await adminClient.rpc('fail_school_paystack_subaccount_setup', {
        target_school_id: admin.school_id,
        target_admin_id: admin.id,
      });
      if (failError) {
        console.error('Could not mark Paystack account setup as failed.', failError);
        return response({
          error: 'Paystack rejected the subaccount request, but Edu-Meet could not clear its pending setup. Contact support before retrying.',
        }, 502);
      }
    }
    const message = error instanceof Error ? error.message : 'Could not create the school Paystack subaccount.';
    const safeMessage = remoteSubaccountCode
      ? message
      : error instanceof PaystackRejectedError
        ? message
        : `${message} The setup remains marked in progress; contact support before retrying to avoid creating a duplicate subaccount.`;
    return response({
      error: safeMessage,
    }, error instanceof PaystackRejectedError ? 422 : 502);
  }
});
