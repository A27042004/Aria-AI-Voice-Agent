
import os
import re
import secrets
from datetime import datetime, timezone

from flask import Flask, jsonify, render_template, request, session
from dotenv import load_dotenv

from database import (
    init_db,
    get_all_orders,
    reset_demo_data,
    cancel_order,
    create_call_record,
    update_call_record,
    get_all_calls,
    get_call_by_id
)
from ai_agent import generate_reply

load_dotenv()

app = Flask(__name__)
app.config["SECRET_KEY"] = os.getenv(
    "FLASK_SECRET_KEY",
    "development-only-change-me"
)

# In-memory pending requests are suitable for this single-process demo only.
# They are cleared if the server restarts and are not suitable for multi-worker deployment.
pending_cancellations = {}

init_db()


@app.get("/")
def home():
    return render_template("index.html")


@app.get("/api/health")
def health():
    return jsonify({
        "status": "ok",
        "application": "Aria - Aura Skincare"
    })


# ---------------- CANCELLATION CONFIRMATION HELPERS ----------------

def normalize_confirmation(message):
    """Return yes/no only for clear cancellation confirmations."""
    cleaned = str(message or "").lower().strip()
    cleaned = re.sub(r"[.!?,;:]", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()

    if not cleaned:
        return None

    negative_patterns = [
        r"\bno\b", r"\bnope\b", r"\bdon't\b", r"\bdont\b",
        r"\bdo not\b", r"\bnot cancel\b", r"\bnever mind\b",
        r"\bkeep my order\b", r"\bnahi\b", r"\bnahin\b",
        r"\bmat karo\b", r"नहीं", r"मत करो"
    ]

    if any(re.search(pattern, cleaned) for pattern in negative_patterns):
        return "no"

    exact_yes = {
        "yes", "yeah", "yep", "sure", "confirm", "confirmed",
        "i confirm", "i do confirm", "yes please", "yes confirm",
        "yes i confirm", "yes i do confirm", "yes go ahead",
        "go ahead", "please proceed", "please cancel",
        "please cancel it", "cancel it", "cancel my order",
        "yes cancel it", "yes cancel my order",
        "yes please cancel it", "yes please cancel my order",
        "i confirm the cancellation",
        "yes i confirm the cancellation",
        "haan", "han", "haan ji", "ji haan", "ha", "ha ji",
        "haan cancel kar do", "cancel kar do", "kar do",
        "जी हाँ", "हाँ", "हां", "हाँ रद्द कर दो", "रद्द कर दीजिए"
    }

    if cleaned in exact_yes:
        return "yes"

    affirmative_start = re.match(
        r"^(yes|yeah|yep|sure|haan|han|ha|जी हाँ|हाँ|हां)\b",
        cleaned
    )

    has_action = any(
        phrase in cleaned
        for phrase in (
            "confirm", "can form", "cancel",
            "go ahead", "proceed", "kar do", "रद्द"
        )
    )

    if affirmative_start and has_action:
        return "yes"

    if re.search(
        r"\b(i confirm|i do confirm|confirm the cancellation|"
        r"please proceed|go ahead and cancel)\b",
        cleaned
    ):
        return "yes"

    return None


def confirmation_reply(language, result):
    if result == "success":
        if language == "hindi":
            return "आपका ऑर्डर सफलतापूर्वक कैंसल कर दिया गया है।"
        if language == "hinglish":
            return "Aapka order successfully cancel ho gaya hai."
        return "Your order has been successfully cancelled."

    if language == "hindi":
        return "ठीक है, आपका ऑर्डर कैंसल नहीं किया गया है।"
    if language == "hinglish":
        return "Theek hai, aapka order cancel nahi kiya gaya hai."

    return "Understood. Your order has not been cancelled."


def confirmation_prompt(language):
    if language == "hindi":
        return "कृपया ऑर्डर कैंसल करने के लिए हाँ कहें, या ऑर्डर रखने के लिए नहीं कहें।"
    if language == "hinglish":
        return "Cancellation confirm karne ke liye clearly yes kahiye, ya order rakhne ke liye no kahiye."

    return "Please clearly say yes to confirm cancellation, or no to keep your order."


# ---------------- VOICE CONTROL SETTINGS ----------------

def sanitize_settings(raw_settings):
    """Accept only the supported control-panel settings."""
    if not isinstance(raw_settings, dict):
        raw_settings = {}

    tone = str(raw_settings.get("tone", "friendly")).lower()

    if tone not in {"friendly", "formal", "empathetic"}:
        tone = "friendly"

    reply_length = str(
        raw_settings.get("reply_length", "short")
    ).lower()

    if reply_length not in {"short", "detailed"}:
        reply_length = "short"

    custom_instructions = str(
        raw_settings.get("custom_instructions", "")
    ).strip()[:500]

    return {
        "tone": tone,
        "reply_length": reply_length,
        "custom_instructions": custom_instructions
    }


# ---------------- MODULE 5: CALL HISTORY API ----------------

@app.post("/api/calls")
def start_call_record():
    """Create a persistent record when a new voice call starts."""
    payload = request.get_json(silent=True) or {}

    call_id = (
        "CALL-"
        + datetime.now(timezone.utc).strftime("%Y%m%d%H%M%S")
        + "-"
        + secrets.token_hex(3).upper()
    )

    try:
        record = create_call_record(
            call_id=call_id,
            language=str(payload.get("language", "Auto"))[:30],
            voice_settings=payload.get("voice_settings", {})
        )

        return jsonify({
            "success": True,
            "call": record
        }), 201

    except Exception:
        app.logger.exception("Could not create call record.")
        return jsonify({
            "error": "Could not start call record."
        }), 500


@app.post("/api/calls/<call_id>/transcript")
def save_call_transcript(call_id):
    """Save an individual customer, Aria, or system transcript entry."""
    payload = request.get_json(silent=True) or {}

    record = get_call_by_id(call_id)

    if not record:
        return jsonify({"error": "Call not found."}), 404

    speaker = str(payload.get("speaker", "")).strip()
    message = str(payload.get("text", "")).strip()

    if speaker not in {"Customer", "Aria", "System"} or not message:
        return jsonify({
            "error": "Invalid transcript entry."
        }), 400

    response_time_ms = payload.get("response_time_ms")

    if response_time_ms is not None:
        try:
            response_time_ms = max(0, int(response_time_ms))
        except (TypeError, ValueError):
            response_time_ms = None

    transcript_entries = record.get("transcript", [])

    if not isinstance(transcript_entries, list):
        transcript_entries = []

    transcript_entries.append({
        "speaker": speaker,
        "text": message[:5000],
        "timestamp": datetime.now(timezone.utc).isoformat(),
        "response_time_ms": response_time_ms
    })

    try:
        update_call_record(
            call_id,
            transcript=transcript_entries
        )

        return jsonify({
            "success": True
        })

    except Exception:
        app.logger.exception("Could not save transcript.")
        return jsonify({
            "error": "Could not save transcript."
        }), 500


@app.post("/api/calls/<call_id>/end")
def end_call_record(call_id):
    """Save the final call information when the call ends."""
    payload = request.get_json(silent=True) or {}

    record = get_call_by_id(call_id)

    if not record:
        return jsonify({"error": "Call not found."}), 404

    try:
        duration_seconds = max(
            0,
            int(payload.get("duration_seconds", 0))
        )
    except (TypeError, ValueError):
        duration_seconds = 0

    tools_used = payload.get("tools_used", [])

    if not isinstance(tools_used, list):
        tools_used = []

    tools_used = [
        str(tool)[:100]
        for tool in tools_used[:30]
    ]

    voice_settings = payload.get("voice_settings", {})

    if not isinstance(voice_settings, dict):
        voice_settings = {}

    handoff_details = payload.get("handoff_details", {})

    if not isinstance(handoff_details, dict):
        handoff_details = {}

    customer_verified = bool(
        payload.get("customer_verified", False)
    )

    handed_off = bool(
        payload.get("handed_off_to_human", False)
    )

    resolution_status = str(
        payload.get("resolution_status", "In Progress")
    )[:50]

    allowed_statuses = {
        "Resolved",
        "Cancelled",
        "Handed Off",
        "Unresolved",
        "In Progress"
    }

    if resolution_status not in allowed_statuses:
        resolution_status = "In Progress"

    try:
        updated = update_call_record(
            call_id,
            ended_at=datetime.now(timezone.utc).isoformat(),
            customer_intent=str(
                payload.get("customer_intent", "Unknown")
            )[:200],
            order_id=str(payload.get("order_id", ""))[:50] or None,
            customer_verified=customer_verified,
            resolution_status=resolution_status,
            tools_used=tools_used,
            handed_off_to_human=handed_off,
            handoff_details=handoff_details,
            language=str(payload.get("language", "Auto"))[:30],
            customer_sentiment=str(
                payload.get("customer_sentiment", "Neutral")
            )[:30],
            voice_settings=voice_settings,
            call_summary=str(
                payload.get("call_summary", "")
            )[:2000],
            duration_seconds=duration_seconds
        )

        return jsonify({
            "success": True,
            "call": updated
        })

    except Exception:
        app.logger.exception("Could not finalize call record.")
        return jsonify({
            "error": "Could not save final call details."
        }), 500


@app.get("/api/calls")
def call_history():
    """Return saved call records for the history panel."""
    try:
        return jsonify(get_all_calls())

    except Exception:
        app.logger.exception("Could not load call history.")
        return jsonify({
            "error": "Could not load call history."
        }), 500


@app.get("/api/calls/<call_id>")
def call_details(call_id):
    """Return the full details and transcript of one call."""
    try:
        record = get_call_by_id(call_id)

        if not record:
            return jsonify({
                "error": "Call not found."
            }), 404

        return jsonify(record)

    except Exception:
        app.logger.exception("Could not load call details.")
        return jsonify({
            "error": "Could not load call details."
        }), 500


# ---------------- AI CHAT API ----------------

@app.post("/api/chat")
def chat():
    payload = request.get_json(silent=True) or {}

    message = str(payload.get("message", "")).strip()
    language = str(payload.get("language", "auto")).lower()
    history = payload.get("history", [])
    settings = sanitize_settings(payload.get("settings", {}))

    if not message:
        return jsonify({
            "error": "Please provide a message."
        }), 400

    if len(message) > 2000:
        return jsonify({
            "error": "Message is too long. Please keep it under 2,000 characters."
        }), 400

    if language not in {"auto", "english", "hindi", "hinglish"}:
        language = "auto"

    if not isinstance(history, list):
        history = []

    try:
        pending_id = session.get("pending_cancel_id")
        pending = (
            pending_cancellations.get(pending_id)
            if pending_id else None
        )

        if pending:
            confirmation = normalize_confirmation(message)

            if confirmation == "yes":
                result = cancel_order(
                    pending["order_id"],
                    pending["phone_last4"],
                    confirmed=True
                )

                pending_cancellations.pop(pending_id, None)
                session.pop("pending_cancel_id", None)

                if result.get("success"):
                    return jsonify({
                        "reply": confirmation_reply(language, "success"),
                        "tools_used": ["cancel_order"],
                        "handoff": None
                    })

                return jsonify({
                    "reply": result.get(
                        "message",
                        "I could not cancel the order. Please contact support."
                    ),
                    "tools_used": ["cancel_order"],
                    "handoff": None
                })

            if confirmation == "no":
                pending_cancellations.pop(pending_id, None)
                session.pop("pending_cancel_id", None)

                return jsonify({
                    "reply": confirmation_reply(language, "no"),
                    "tools_used": [],
                    "handoff": None
                })

            return jsonify({
                "reply": confirmation_prompt(language),
                "tools_used": [],
                "handoff": None
            })

        if not os.getenv("GEMINI_API_KEY", "").strip():
            return jsonify({
                "error": (
                    "GEMINI_API_KEY is missing. Add your Google AI Studio "
                    "API key to .env and restart Flask."
                )
            }), 503

        result = generate_reply(
            message,
            history=history,
            language=language,
            settings=settings
        )

        pending_cancel = result.get("pending_cancel")

        if pending_cancel:
            pending_id = secrets.token_urlsafe(24)
            pending_cancellations[pending_id] = pending_cancel
            session["pending_cancel_id"] = pending_id

        return jsonify({
            "reply": result["reply"],
            "tools_used": result.get("tools_used", []),
            "handoff": result.get("handoff")
        })

    except RuntimeError as exc:
        return jsonify({
            "error": str(exc)
        }), 503

    except Exception:
        app.logger.exception("Unexpected error in chat endpoint.")

        return jsonify({
            "error": "Something went wrong. Please try again."
        }), 500


# ---------------- ORDER AND DEMO APIs ----------------

@app.get("/api/orders")
def orders():
    return jsonify(get_all_orders())


@app.post("/api/demo/reset")
def reset_demo():
    reset_demo_data()

    pending_id = session.pop("pending_cancel_id", None)

    if pending_id:
        pending_cancellations.pop(pending_id, None)

    return jsonify({
        "success": True,
        "message": "Demo orders restored.",
        "orders": get_all_orders()
    })


@app.route("/api/dashboard", methods=["GET"])
def dashboard_data():
    try:
        calls = get_all_calls()

        total_calls = len(calls)
        resolved_calls = 0
        handoff_calls = 0
        total_duration = 0

        sentiments = {
            "Positive": 0,
            "Neutral": 0,
            "Negative": 0
        }

        languages = {}

        for call in calls:
            status = str(call.get("resolution_status", "Unknown")).strip().lower()

            if status in ("resolved", "cancelled"):
                resolved_calls += 1

            if call.get("handed_off_to_human"):
                handoff_calls += 1

            try:
                total_duration += int(call.get("duration_seconds") or 0)
            except (TypeError, ValueError):
                pass

            sentiment = str(
                call.get("customer_sentiment", "Neutral")
            ).strip().title()

            if sentiment not in sentiments:
                sentiments[sentiment] = 0

            sentiments[sentiment] += 1

            language = str(call.get("language", "Auto")).strip() or "Auto"
            languages[language] = languages.get(language, 0) + 1

        resolution_rate = (
            round((resolved_calls / total_calls) * 100, 1)
            if total_calls else 0
        )

        average_duration = (
            round(total_duration / total_calls)
            if total_calls else 0
        )

        return jsonify({
            "success": True,
            "total_calls": total_calls,
            "resolved_calls": resolved_calls,
            "resolution_rate": resolution_rate,
            "handoff_calls": handoff_calls,
            "average_duration_seconds": average_duration,
            "sentiments": sentiments,
            "languages": languages
        })

    except Exception as error:
        print("Dashboard API error:", error)
        return jsonify({
            "success": False,
            "error": "Unable to load dashboard statistics."
        }), 500

# ---------------- APPLICATION START ----------------

if __name__ == "__main__":
    app.run(debug=True)
