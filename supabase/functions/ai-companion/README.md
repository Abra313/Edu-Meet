# Edu-Meet AI Companion — Phase 1

The text tutor calls the Gemini Interactions API from the `ai-companion` Supabase Edge Function. The browser never receives the Google API key.

## Setup

1. Create or select a Gemini API key in [Google AI Studio](https://aistudio.google.com/apikey).
2. Store it as a Supabase Edge Function secret; do not add it to the React app or commit it:

   ```powershell
   supabase secrets set GEMINI_API_KEY=your-key
   supabase secrets set GEMINI_MODEL=gemini-helium
   ```

3. Apply `20261223020000_ai_companion_phase1.sql` and deploy the function:

   ```powershell
   supabase db push
   supabase functions deploy ai-companion
   ```

The function uses the `GEMINI_MODEL` secret, defaulting to `gemini-helium` if it is not set. Transient model overloads automatically fall back to `gemini-helium`; each model gets one bounded-time request to avoid long retry delays. It sends only the student's class level, registered subjects, recent tutor messages, and current question. It does not send the student's name, school, account identifiers, or exam results. Requests are limited to 5 per minute and 60 per day per student.

Phase 1 includes text tutoring and private conversation history. Voice, visual lessons, quizzes, lesson-note access, and administrator controls are planned for later phases.
