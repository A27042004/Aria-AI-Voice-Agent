import os
import re
import secrets

from flask import Flask, jsonify, render_template, request, session
from dotenv import load_dotenv

from database import init_db, get_all_orders, reset_demo_data, cancel_order
from ai_agent import generate_reply

load_dotenv()

app = Flask(__name__)
app.config["SECRET_KEY"] = os.getenv("FLASK_SECRET_KEY", "development-only-change-me")

# In-memory pending requests are suitable for this single-process demo only.
# They are cleared if the server restarts and are not suitable for multi-worker deployment.
pending_cancellations = {}

init_db()


@app.get("/")
def home():
    return render_template("index.html")


@app.get("/api/health")
def health():
    return jsonify({"status": "ok", "application": "Aria - Aura Skincare"})


def normalize_confirmation(message):
    """Return yes/no only for clear cancellation confirmations."""
    cleaned = str(message or "").lower().strip()
    cleaned = re.sub(r"[.!?,;:]", " ", cleaned)
    cleaned = re.sub(r"\s+", " ", cleaned).strip()
    if not cleaned:
        return None

    negative_patterns = [
        r"\bno\b", r"\bnope\b", r"\bdon't\b", r"\bdont\b", r"\bdo not\b",
        r"\bnot cancel\b", r"\bnever mind\b", r"\bkeep my order\b",
        r"\bnahi\b", r"\bnahin\b", r"\bmat karo\b", r"नहीं", r"मत करो"
    ]
    if any(re.search(pattern, cleaned) for pattern in negative_patterns):
        return "no"

    exact_yes = {
        "yes", "yeah", "yep", "sure", "confirm", "confirmed", "i confirm",
        "i do confirm", "yes please", "yes confirm", "yes i confirm",
        "yes i do confirm", "yes go ahead", "go ahead", "please proceed",
        "please cancel", "please cancel it", "cancel it", "cancel my order",
        "yes cancel it", "yes cancel my order", "yes please cancel it",
        "yes please cancel my order", "i confirm the cancellation",
        "yes i confirm the cancellation", "haan", "han", "haan ji",
        "ji haan", "ha", "ha ji", "haan cancel kar do", "cancel kar do",
        "kar do", "जी हाँ", "हाँ", "हां", "हाँ रद्द कर दो", "रद्द कर दीजिए"
    }
    if cleaned in exact_yes:
        return "yes"

    affirmative_start = re.match(
        r"^(yes|yeah|yep|sure|haan|han|ha|जी हाँ|हाँ|हां)\b", cleaned
    )
    has_action = any(phrase in cleaned for phrase in (
        "confirm", "can form", "cancel", "go ahead", "proceed", "kar do", "रद्द"
    ))
    if affirmative_start and has_action:
        return "yes"

    if re.search(
        r"\b(i confirm|i do confirm|confirm the cancellation|"
        r"please proceed|go ahead and cancel)\b", cleaned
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


def sanitize_settings(raw_settings):
    """Accept only the supported control-panel settings."""
    if not isinstance(raw_settings, dict):
        raw_settings = {}

    tone = str(raw_settings.get("tone", "friendly")).lower()
    if tone not in {"friendly", "formal", "empathetic"}:
        tone = "friendly"

    reply_length = str(raw_settings.get("reply_length", "short")).lower()
    if reply_length not in {"short", "detailed"}:
        reply_length = "short"

    custom_instructions = str(raw_settings.get("custom_instructions", "")).strip()[:500]
    return {
        "tone": tone,
        "reply_length": reply_length,
        "custom_instructions": custom_instructions
    }


@app.post("/api/chat")
def chat():
    payload = request.get_json(silent=True) or {}
    message = str(payload.get("message", "")).strip()
    language = str(payload.get("language", "auto")).lower()
    history = payload.get("history", [])
    settings = sanitize_settings(payload.get("settings", {}))

    if not message:
        return jsonify({"error": "Please provide a message."}), 400
    if len(message) > 2000:
        return jsonify({"error": "Message is too long. Please keep it under 2,000 characters."}), 400
    if language not in {"auto", "english", "hindi", "hinglish"}:
        language = "auto"
    if not isinstance(history, list):
        history = []

    try:
        pending_id = session.get("pending_cancel_id")
        pending = pending_cancellations.get(pending_id) if pending_id else None

        if pending:
            confirmation = normalize_confirmation(message)
            if confirmation == "yes":
                result = cancel_order(
                    pending["order_id"], pending["phone_last4"], confirmed=True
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
                    "reply": result.get("message", "I could not cancel the order. Please contact support."),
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
                "error": "GEMINI_API_KEY is missing. Add your Google AI Studio API key to .env and restart Flask."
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
        return jsonify({"error": str(exc)}), 503
    except Exception:
        app.logger.exception("Unexpected error in chat endpoint.")
        return jsonify({"error": "Something went wrong. Please try again."}), 500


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


if __name__ == "__main__":
    app.run(debug=True)
