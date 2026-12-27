
# Technical Decisions — Aria AI Voice Agent

## 1. Technology Choices

The project uses the following technologies:

- **Frontend:** HTML, CSS and JavaScript.
- **Backend:** Python with Flask.
- **AI Model:** Google Gemini API for generating conversational responses.
- **Voice Interaction:** Browser Web Speech API for speech recognition and speech synthesis.
- **Database:** SQLite for storing sample orders, call records and conversation history.

## 2. Three Important Technical Decisions

### Decision 1: Browser-Based Voice Interaction

**Chosen:** Browser Web Speech API.

**Why:** It allows customers to interact with Aria directly through a web browser without requiring a separate mobile application or phone integration.

**Alternative considered:** A third-party telephony or voice-agent platform.

**Why it was not selected:** The assignment focuses on a browser-based voice experience, so a browser implementation keeps the initial architecture simpler.

### Decision 2: Flask and SQLite

**Chosen:** Flask with SQLite.

**Why:** Flask provides a lightweight Python backend, while SQLite makes it straightforward to store sample orders and persistent call records without requiring a separate database server.

**Alternative considered:** A larger backend framework with PostgreSQL.

**Why it was not selected:** It would introduce additional setup and infrastructure that are unnecessary for the current demonstration.

### Decision 3: Gemini for AI Responses

**Chosen:** Google Gemini API.

**Why:** Gemini generates natural-language responses and supports conversational instructions and customer-support scenarios.

**Alternative considered:** A fixed collection of predefined responses.

**Why it was not selected:** Predefined responses would make conversations less flexible and less natural.

## 3. One AI Mistake and How It Was Caught

An important risk in an AI customer-support system is that the model may interpret a customer's confirmation incorrectly.

For example, a customer might say something ambiguous when asked whether they want to cancel an order.

To prevent accidental cancellation, the application uses an explicit confirmation step and backend validation. Cancellation is allowed only when the order is in Processing status.

The backend checks the order status instead of relying only on the AI-generated response.

This helps prevent an incorrect AI interpretation from directly changing an order.

## 4. What Would Break at 50 Simultaneous Calls?

The current application is designed as a demonstration and is not yet production-ready for 50 simultaneous calls.

Potential limitations include:

1. **AI API limits:** Multiple simultaneous requests could reach the Gemini API's rate limits.
2. **SQLite concurrency:** Concurrent database writes could create database-locking issues.
3. **Flask server capacity:** A basic development server is not suitable for handling many concurrent users.
4. **Browser voice support:** Speech recognition and synthesis depend on browser capabilities and permissions.
5. **Monitoring:** Production use would require better error tracking, monitoring and recovery mechanisms.

### Improvements for Scaling

For a production deployment, I would consider:

- PostgreSQL for concurrent database workloads.
- A production WSGI server with multiple workers.
- Background task processing for longer-running operations.
- API rate limiting and retry handling.
- A dedicated real-time voice infrastructure.
- Monitoring, logging and automated testing.

## 5. Security Considerations

- API credentials are stored in environment variables.
- Customer order information is verified before being disclosed.
- Cancellation requires explicit customer confirmation.
- The backend validates cancellation eligibility.
- Human handoff is used when the request requires human assistance or falls outside supported policies.
