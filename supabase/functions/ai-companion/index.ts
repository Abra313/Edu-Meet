import { ApiError, GoogleGenAI } from 'npm:@google/genai';
import { createClient } from 'npm:@supabase/supabase-js@2';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};
const response = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, 'Content-Type': 'application/json' },
});
const MAX_MESSAGE_LENGTH = 2000;
const MAX_MESSAGES_PER_MINUTE = 5;
const MAX_MESSAGES_PER_DAY = 60;
const FALLBACK_MODEL = 'gemini-helium';
const TRANSIENT_MODEL_ERROR_STATUSES = [429, 500, 502, 503, 504, 529];
const SYSTEM_INSTRUCTION = [
  'You are Edu-Meet AI Companion, an educational tutor for school students.',
  'Teach age-appropriately and in clear language. Help students understand, not just copy answers.',
  'For academic questions, explain in small steps, give an example, then ask a brief check-for-understanding question.',
  'Keep replies concise, usually under 180 words, unless the student asks for more detail.',
  'Use the student class level and registered subjects only to adjust difficulty.',
  'Do not claim to replace a teacher, parent, counselor, or professional.',
  'Do not request or repeat personal identifiers, passwords, contact details, or private school records.',
  'If a student shares personal information, do not repeat it; gently remind them not to share private details.',
  'Stay focused on learning. For unsafe or age-inappropriate requests, decline briefly and direct the student to a trusted adult.',
].join(' ');

Deno.serve(async (request) => {
  if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (request.method !== 'POST') return response({ error: 'Method not allowed.' }, 405);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const anonKey = Deno.env.get('SUPABASE_ANON_KEY');
  const serviceRoleKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  const authorization = request.headers.get('Authorization');
  const accessToken = authorization?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim();
  if (!supabaseUrl || !anonKey || !serviceRoleKey) {
    return response({ error: 'The AI Companion service is not configured correctly.' }, 500);
  }
  if (!accessToken) return response({ error: 'Sign in again to use the AI Companion.' }, 401);

  const adminClient = createClient(supabaseUrl, serviceRoleKey, { auth: { persistSession: false, autoRefreshToken: false } });
  const { data: authData, error: authError } = await adminClient.auth.getUser(accessToken);
  if (authError || !authData.user) return response({ error: 'Your sign-in session is invalid or expired. Sign in again.' }, 401);

  const { data: profile, error: profileError } = await adminClient
    .from('profiles')
    .select('school_id, role, status, class_name, admission_number')
    .eq('id', authData.user.id)
    .maybeSingle();
  if (profileError) return response({ error: 'Could not verify your student profile.' }, 500);
  if (!profile?.school_id || profile.role !== 'student' || profile.status !== 'Active') {
    return response({ error: 'The AI Companion is available only to active student accounts.' }, 403);
  }

  let body: Record<string, unknown>;
  try {
    body = await request.json();
  } catch {
    return response({ error: 'The AI Companion request was not valid JSON.' }, 400);
  }

  const userClient = createClient(supabaseUrl, anonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: { headers: { Authorization: `Bearer ${accessToken}` } },
  });
  const { data: workspace, error: workspaceError } = await userClient.rpc('get_my_school_workspace');
  if (workspaceError) {
    console.error('AI Companion could not load the student workspace:', workspaceError.message);
    return response({ error: 'Could not load your class and subject information.' }, 500);
  }
  const student = Array.isArray(workspace?.students)
    ? workspace.students.find((item: Record<string, unknown>) => (
      String(item.admissionNumber || '').toUpperCase() === String(profile.admission_number || '').toUpperCase()
    ))
    : null;
  const classLevel = String(profile.class_name || student?.className || '').trim().slice(0, 80);
  const subjects = Array.isArray(student?.subjects)
    ? [...new Set(student.subjects.map((subject: unknown) => String(subject).trim()).filter(Boolean))].slice(0, 20)
    : [];

  const action = String(body.action || '');
  if (action === 'list_conversations') {
    const { data, error } = await adminClient.from('ai_conversations')
      .select('id, title, created_at, updated_at')
      .eq('school_id', profile.school_id)
      .eq('student_id', authData.user.id)
      .order('updated_at', { ascending: false })
      .limit(40);
    if (error) {
      console.error('AI Companion conversation list failed:', error.message);
      return response({ error: 'Could not load your learning history.' }, 500);
    }
    return response({ conversations: data || [] });
  }

  if (action === 'create_conversation') {
    const { data, error } = await adminClient.from('ai_conversations')
      .insert({ school_id: profile.school_id, student_id: authData.user.id })
      .select('id, title, created_at, updated_at')
      .single();
    if (error) {
      console.error('AI Companion conversation creation failed:', error.message);
      return response({ error: 'Could not start a new learning conversation.' }, 500);
    }
    return response({ conversation: data });
  }

  const conversationId = String(body.conversationId || '');
  if (!conversationId) return response({ error: 'Choose a learning conversation first.' }, 400);
  const { data: conversation, error: conversationError } = await adminClient.from('ai_conversations')
    .select('id, title')
    .eq('id', conversationId)
    .eq('school_id', profile.school_id)
    .eq('student_id', authData.user.id)
    .maybeSingle();
  if (conversationError) {
    console.error('AI Companion conversation lookup failed:', conversationError.message);
    return response({ error: 'Could not open this learning conversation.' }, 500);
  }
  if (!conversation) return response({ error: 'This learning conversation was not found.' }, 404);

  if (action === 'load_conversation') {
    const { data, error } = await adminClient.from('ai_messages')
      .select('id, role, content, created_at')
      .eq('conversation_id', conversation.id)
      .eq('school_id', profile.school_id)
      .eq('student_id', authData.user.id)
      .order('created_at', { ascending: false })
      .limit(100);
    if (error) {
      console.error('AI Companion message history failed:', error.message);
      return response({ error: 'Could not load this conversation.' }, 500);
    }
    return response({ messages: (data || []).reverse() });
  }

  if (action !== 'send_message') return response({ error: 'Choose a valid AI Companion action.' }, 400);
  const message = String(body.message || '').trim();
  if (!message) return response({ error: 'Type a question before sending it.' }, 400);
  if (message.length > MAX_MESSAGE_LENGTH) {
    return response({ error: `Keep each question under ${MAX_MESSAGE_LENGTH} characters.` }, 400);
  }

  const geminiApiKey = Deno.env.get('GEMINI_API_KEY');
  if (!geminiApiKey) return response({ error: 'The Gemini API key is not configured on the server.' }, 503);
  const geminiModel = Deno.env.get('GEMINI_MODEL')?.trim() || 'gemini-helium';

  const minuteAgo = new Date(Date.now() - 60_000).toISOString();
  const dayAgo = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
  const recentUsage = await adminClient.from('ai_usage_logs')
    .select('id', { count: 'exact', head: true })
    .eq('school_id', profile.school_id)
    .eq('student_id', authData.user.id)
    .gte('created_at', minuteAgo);
  if (recentUsage.error) {
    console.error('AI Companion rate-limit check failed:', recentUsage.error.message);
    return response({ error: 'Could not verify your AI usage limit.' }, 500);
  }
  if ((recentUsage.count || 0) >= MAX_MESSAGES_PER_MINUTE) {
    return response({ error: 'You have reached the short-term AI limit. Wait a minute and try again.' }, 429);
  }

  const dailyUsage = await adminClient.from('ai_usage_logs')
    .select('id', { count: 'exact', head: true })
    .eq('school_id', profile.school_id)
    .eq('student_id', authData.user.id)
    .gte('created_at', dayAgo);
  if (dailyUsage.error) {
    console.error('AI Companion daily usage check failed:', dailyUsage.error.message);
    return response({ error: 'Could not verify your daily AI usage.' }, 500);
  }
  if ((dailyUsage.count || 0) >= MAX_MESSAGES_PER_DAY) {
    return response({ error: 'You have reached today’s AI learning limit. Come back tomorrow.' }, 429);
  }

  const { data: usageLog, error: usageLogError } = await adminClient.from('ai_usage_logs')
    .insert({
      school_id: profile.school_id,
      student_id: authData.user.id,
      conversation_id: conversation.id,
      input_characters: message.length,
      status: 'started',
    })
    .select('id')
    .single();
  if (usageLogError) {
    console.error('AI Companion usage logging failed:', usageLogError.message);
    return response({ error: 'Could not start the AI request safely.' }, 500);
  }
  const updateUsageLog = async (values: Record<string, unknown>) => {
    const { error } = await adminClient.from('ai_usage_logs').update(values).eq('id', usageLog.id);
    if (error) console.error('AI Companion usage status could not be updated:', error.message);
    return !error;
  };

  const { data: history, error: historyError } = await adminClient.from('ai_messages')
    .select('role, content')
    .eq('conversation_id', conversation.id)
    .eq('school_id', profile.school_id)
    .eq('student_id', authData.user.id)
    .order('created_at', { ascending: false })
    .limit(6);
  if (historyError) {
    await updateUsageLog({ status: 'failed' });
    console.error('AI Companion context load failed:', historyError.message);
    return response({ error: 'Could not load your recent conversation context.' }, 500);
  }

  const historyText = (history || []).reverse().map((item) => (
    `${item.role === 'assistant' ? 'Tutor' : 'Student'}: ${String(item.content).slice(0, 1200)}`
  )).join('\n');
  const prompt = [
    classLevel ? `Class level: ${classLevel}` : '',
    subjects.length ? `Registered subjects: ${subjects.join(', ')}` : '',
    historyText ? `Recent conversation:\n${historyText}` : '',
    `Student question: ${message}`,
  ].filter(Boolean).join('\n\n');

  let answer: string;
  try {
    const googleAI = new GoogleGenAI({
      apiKey: geminiApiKey,
      httpOptions: { timeout: 12_000, retryOptions: { attempts: 1 } },
    });
    const createInteraction = (model: string) => googleAI.interactions.create({
        model,
        input: prompt,
        system_instruction: SYSTEM_INSTRUCTION,
        generation_config: { max_output_tokens: 600, thinking_level: 'low' },
      });
    let interaction;
    try {
      interaction = await createInteraction(geminiModel);
    } catch (error) {
      const isTransient = error instanceof ApiError && TRANSIENT_MODEL_ERROR_STATUSES.includes(error.status);
      if (!isTransient || geminiModel === FALLBACK_MODEL) throw error;
      console.warn(`Configured tutor model returned HTTP ${error.status}; trying the fallback model.`);
      interaction = await createInteraction(FALLBACK_MODEL);
    }
    answer = String(interaction.output_text || '').trim();
    if (!answer) throw new Error('Gemini returned an empty tutor response.');
  } catch (error) {
    const detail = error instanceof Error ? error.message : 'Unknown Gemini API error.';
    const { error: logUpdateError } = await adminClient.from('ai_usage_logs')
      .update({ status: 'failed' })
      .eq('id', usageLog.id);
    if (logUpdateError) console.error('AI Companion failed request could not be logged:', logUpdateError.message);
    console.error('Gemini tutor request failed:', detail);
    const isConfigurationError = error instanceof ApiError && [400, 401, 403, 404].includes(error.status);
    return response({
      error: isConfigurationError
        ? 'EduMeet AI Tutor is unavailable. Please contact your school administrator.'
        : 'EduMeet AI Tutor is temporarily busy. Please try again shortly.',
    }, isConfigurationError ? 502 : 503);
  }

  const createdAt = Date.now();
  const { data: savedMessages, error: messageSaveError } = await adminClient.from('ai_messages')
    .insert([
      {
        conversation_id: conversation.id,
        school_id: profile.school_id,
        student_id: authData.user.id,
        role: 'user',
        content: message,
        created_at: new Date(createdAt).toISOString(),
      },
      {
        conversation_id: conversation.id,
        school_id: profile.school_id,
        student_id: authData.user.id,
        role: 'assistant',
        content: answer,
        created_at: new Date(createdAt + 1).toISOString(),
      },
    ])
    .select('id, role, content, created_at');
  if (messageSaveError) {
    await updateUsageLog({ status: 'failed' });
    console.error('AI Companion response could not be saved:', messageSaveError.message);
    return response({ error: 'The tutor responded, but the conversation could not be saved. Try again.' }, 500);
  }

  const title = conversation.title === 'New learning conversation'
    ? message.slice(0, 64)
    : conversation.title;
  const { error: conversationUpdateError } = await adminClient.from('ai_conversations')
    .update({ title, updated_at: new Date().toISOString() })
    .eq('id', conversation.id)
    .eq('school_id', profile.school_id)
    .eq('student_id', authData.user.id);
  if (conversationUpdateError) {
    await updateUsageLog({ status: 'failed', output_characters: answer.length });
    console.error('AI Companion conversation timestamp could not be updated:', conversationUpdateError.message);
    return response({ error: 'The tutor responded, but the learning history could not be updated.' }, 500);
  }

  const usageUpdated = await updateUsageLog({ status: 'completed', output_characters: answer.length });
  if (!usageUpdated) {
    return response({ error: 'The tutor responded, but usage tracking did not complete. Reload your history.' }, 500);
  }

  return response({ messages: savedMessages || [], title });
});
