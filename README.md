# Aria – Aura Skincare Voice Agent

A browser-based voice agent for the Datastraw AI Voice Agent assessment.

## Implemented so far
- Flask application and SQLite database.
- Six assessment sample orders and reset demo data.
- Gemini text response endpoint with Aura Skincare policy instructions.
- Browser speech recognition and speech synthesis for a basic voice conversation.
- English/Hindi/Hinglish language mode selector (browser recognition language limitations apply).
- Live transcript and response-time display.

## Not implemented yet
- Verified order lookup, cancellation tool and human handoff tool.
- Full manager control panel (speed, tone, voice previews, persistent settings and custom instructions).
- Persistent call history and structured call records.
- Silence check-in followed by polite call ending (basic client-side timer is present but needs testing).
- Section 4 additional option (to be selected and implemented after core features).

## Setup (Windows)
1. Install Python 3.10 or newer.
2. Open this folder in a terminal.
3. Create and activate a virtual environment:

   ```powershell
   py -m venv .venv
   .\.venv\Scripts\Activate.ps1
   ```

4. Install dependencies:

   ```powershell
   pip install -r requirements.txt
   ```

5. Copy `.env.example` to `.env` and add a Google AI Studio Gemini API key as `GEMINI_API_KEY`.
6. Run `python app.py` and open http://127.0.0.1:5000 in Chrome.

Never commit `.env` or expose API keys in browser code. The browser voice APIs depend on browser/device support and microphone permission.
