
# Aria — AI Voice Agent for Aura Skincare

Aria is a browser-based AI voice customer-support agent developed for Aura Skincare. It allows customers to interact with an AI assistant using voice or text to get help with orders, cancellations, shipping, returns and general skincare customer-support questions.

The application also provides a voice control panel, persistent call history and a manager dashboard.

## Features

### 1. AI Voice Assistant
- Browser-based voice interaction.
- AI-generated customer-support responses using Google Gemini.
- Speech recognition and speech synthesis.
- English, Hindi and Hinglish language settings.
- Friendly, Formal and Empathetic conversation tones.
- Short and Detailed response styles.

### 2. Voice Control Panel
- Adjustable speaking speed from 0.7x to 1.3x.
- Multiple voice selections with voice preview.
- Language selection.
- Conversation tone selection.
- Response-length selection.
- Custom manager instructions.
- Settings persistence after refreshing the page.
- Reset settings option.

### 3. Order Management
- Order lookup using order ID and the last four phone digits.
- Customer verification before revealing order details.
- Order status and delivery information.
- Cancellation eligibility checking.
- Explicit confirmation before cancellation.
- Backend validation to prevent cancellation of orders that are not in Processing status.

### 4. Customer Support Guardrails
- Shipping, return and cancellation policy responses.
- Damaged-product support.
- Medical advice restrictions.
- Human handoff for unsupported or sensitive customer requests.
- Responses guided by Aura Skincare's configured support policies.

### 5. Call Records and History
- Persistent call records.
- Conversation transcript with timestamps.
- Customer intent and order information.
- Resolution status.
- Tools used during calls.
- Human handoff information.
- Call duration and voice settings.
- Individual call details and transcript viewing.

### 6. Manager Dashboard — Custom Feature
The manager dashboard provides:
- Total calls.
- Resolved calls.
- Resolution rate.
- Human handoffs.
- Average call duration.
- Customer sentiment breakdown.
- Call language breakdown.

Statistics are calculated using stored call records.

## Technology Stack

| Component | Technology |
|---|---|
| Frontend | HTML, CSS, JavaScript |
| Backend | Python, Flask |
| AI Model | Google Gemini API |
| Speech Recognition | Browser Web Speech API |
| Speech Synthesis | Browser Speech Synthesis API |
| Database | SQLite |
| API Communication | Fetch API / JSON |

## Project Structure

```text
Aria-Voice-Agent/
│
├── app.py
├── ai_agent.py
├── database.py
├── .env
├── .env.example
├── .gitignore
├── README.md
├── DECISIONS.md
│
├── templates/
│   └── index.html
│
└── static/
    ├── css/
    │   └── style.css
    │
    └── js/
        └── app.js
```

## Installation and Setup

### Prerequisites
- Python 3.10 or later.
- Google Gemini API key.
- Google Chrome or another supported browser.
- Internet connection.

### 1. Clone the Repository

```bash
git clone https://github.com/A27042004/Aria-AI-Voice-Agent.git
cd Aria-AI-Voice-Agent
```

### 2. Create a Virtual Environment

Windows:

```bash
python -m venv .venv
.venv\Scripts\activate
```

### 3. Install Dependencies

```bash
pip install -r requirements.txt
```

### 4. Configure Environment Variables

Create a `.env` file in the project root.

Add your Gemini API key:

```env
GEMINI_API_KEY=your_gemini_api_key
```

Never upload your actual API key or `.env` file to GitHub.

### 5. Run the Application

```bash
python app.py
```

Open the application in your browser:

```text
http://127.0.0.1:5000
```

Allow microphone access when prompted to use voice interaction.

## Sample Orders

The application includes sample customer orders for testing order lookup and cancellation workflows.

| Order ID | Customer | Status |
|---|---|---|
| ORD-101 | Priya Sharma | Out for Delivery |
| ORD-102 | Rahul Verma | Delivered |
| ORD-103 | Ananya Patel | Processing |
| ORD-104 | Karan Mehta | Delivered |
| ORD-105 | Sneha Iyer | Shipped |
| ORD-106 | Imran Khan | Delivered |

Use the corresponding sample order ID and phone digits configured in the demo database.

## API Endpoints

| Method | Endpoint | Purpose |
|---|---|---|
| GET | `/api/orders` | Retrieve sample orders |
| POST | `/api/chat` | Process customer messages |
| POST | `/api/calls` | Create a call record |
| POST | `/api/calls/<call_id>/transcript` | Save transcript entries |
| POST | `/api/calls/<call_id>/end` | Finalize a call record |
| GET | `/api/calls` | Retrieve call history |
| GET | `/api/calls/<call_id>` | Retrieve individual call details |
| GET | `/api/dashboard` | Retrieve manager dashboard statistics |
| POST | `/api/demo/reset` | Reset demo data |

## Testing

The application can be tested using:
- Voice conversations.
- Order lookup with valid and invalid details.
- Order cancellation for eligible and ineligible orders.
- Explicit cancellation confirmation.
- Voice settings and custom instructions.
- Call history persistence.
- Manager dashboard statistics.
- Browser refresh and microphone permissions.

## Current Limitations

- Browser voice capabilities depend on browser support and permissions.
- AI responses require an internet connection and a valid API key.
- The current application is a demonstration and has not been load-tested for production-scale concurrent calls.
- Human handoff is simulated within the application.
- Production deployment would require additional security, monitoring and scalability improvements.

## Author

**Janhavi Bapat**

AI Voice Agent Assignment — Datastraw

## License

This project was developed as an assignment demonstration.
