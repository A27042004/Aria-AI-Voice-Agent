
const connectionStatus = document.getElementById("connectionStatus");
const ordersList = document.getElementById("ordersList");
const resetButton = document.getElementById("resetDemo");
const startButton = document.getElementById("startCall");
const endButton = document.getElementById("endCall");
const callStatus = document.getElementById("callStatus");
const voiceHint = document.getElementById("voiceHint");
const micVisual = document.getElementById("micVisual");
const transcript = document.getElementById("transcript");
const responseTime = document.getElementById("responseTime");

const speechLanguage = document.getElementById("speechLanguage");
const speechSpeed = document.getElementById("speechSpeed");
const speedValue = document.getElementById("speedValue");
const voiceSelect = document.getElementById("voiceSelect");
const previewVoiceButton = document.getElementById("previewVoice");
const voiceNote = document.getElementById("voiceNote");
const toneSelect = document.getElementById("toneSelect");
const replyLength = document.getElementById("replyLength");
const customInstructions = document.getElementById("customInstructions");
const resetSettingsButton = document.getElementById("resetSettings");
const settingsMessage = document.getElementById("settingsMessage");

// These elements are added in the updated index.html.
const callHistoryList = document.getElementById("callHistoryList");
const historyDetails = document.getElementById("historyDetails");

const SETTINGS_KEY = "ariaVoiceSettings";

const DEFAULT_SETTINGS = {
  speed: 1,
  voiceURI: "",
  tone: "friendly",
  replyLength: "short",
  language: "auto",
  customInstructions: ""
};

const SpeechRecognition =
  window.SpeechRecognition || window.webkitSpeechRecognition;

let recognition = null;
let callActive = false;
let busy = false;
let assistantSpeaking = false;
let history = [];
let silenceTimer = null;
let silencePrompted = false;
let recognitionRestartTimer = null;
let availableVoices = [];

// Call-record state
let currentCallId = null;
let callStartedAt = null;
let transcriptSaveQueue = Promise.resolve();
let callToolsUsed = [];
let callHandoff = null;
let currentOrderId = null;
let customerVerified = false;
let customerIntent = "General support";
let customerSentiment = "Neutral";
let resolutionStatus = "Unresolved";
let lastAssistantReply = "";

const GREETINGS = [
  "hello", "hi", "hey", "hello hello", "hi hello",
  "good morning", "good afternoon", "good evening"
];


// ---------------- VOICE SETTINGS ----------------

function getSettingsFromControls() {
  return {
    speed: Math.min(
      1.3,
      Math.max(0.7, Number(speechSpeed.value) || 1)
    ),
    voiceURI: voiceSelect.value || "",
    tone: ["friendly", "formal", "empathetic"].includes(toneSelect.value)
      ? toneSelect.value : "friendly",
    replyLength: ["short", "detailed"].includes(replyLength.value)
      ? replyLength.value : "short",
    language: ["auto", "english", "hindi", "hinglish"].includes(
      speechLanguage.value
    ) ? speechLanguage.value : "auto",
    customInstructions: customInstructions.value.slice(0, 500)
  };
}

function applySettings(settings) {
  const safe = { ...DEFAULT_SETTINGS, ...(settings || {}) };

  speechSpeed.value = String(
    Math.min(1.3, Math.max(0.7, Number(safe.speed) || 1))
  );

  speedValue.textContent = `${Number(speechSpeed.value).toFixed(1)}x`;

  toneSelect.value = ["friendly", "formal", "empathetic"].includes(safe.tone)
    ? safe.tone : "friendly";

  replyLength.value = ["short", "detailed"].includes(safe.replyLength)
    ? safe.replyLength : "short";

  speechLanguage.value = [
    "auto", "english", "hindi", "hinglish"
  ].includes(safe.language) ? safe.language : "auto";

  customInstructions.value = String(
    safe.customInstructions || ""
  ).slice(0, 500);

  if (voiceSelect.options.length) {
    voiceSelect.value = safe.voiceURI || "";

    if (voiceSelect.value !== safe.voiceURI) {
      voiceSelect.value = "";
    }
  }
}

function saveSettings() {
  const settings = getSettingsFromControls();

  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    settingsMessage.textContent =
      "Settings saved in this browser. Voice and speed changes apply to the next spoken response.";
  } catch (error) {
    settingsMessage.textContent =
      "Could not save settings in this browser.";
  }

  return settings;
}

function loadSettings() {
  let settings = DEFAULT_SETTINGS;

  try {
    const saved = JSON.parse(
      localStorage.getItem(SETTINGS_KEY) || "null"
    );

    if (saved && typeof saved === "object") {
      settings = { ...DEFAULT_SETTINGS, ...saved };
    }
  } catch (error) {
    settingsMessage.textContent =
      "Saved settings could not be read. Default settings are loaded.";
  }

  applySettings(settings);
}

function loadVoices() {
  if (!("speechSynthesis" in window)) {
    voiceNote.textContent =
      "Speech synthesis is not supported by this browser.";
    previewVoiceButton.disabled = true;
    return;
  }

  availableVoices = window.speechSynthesis.getVoices() || [];

  const previous = voiceSelect.value;
  voiceSelect.innerHTML = "";

  const defaultOption = document.createElement("option");
  defaultOption.value = "";
  defaultOption.textContent = "Default browser voice";
  voiceSelect.appendChild(defaultOption);

  availableVoices.forEach(voice => {
    const option = document.createElement("option");
    option.value = voice.voiceURI;
    option.textContent = `${voice.name} (${voice.lang})`;
    voiceSelect.appendChild(option);
  });

  const stored = (() => {
    try {
      return JSON.parse(
        localStorage.getItem(SETTINGS_KEY) || "{}"
      ).voiceURI || "";
    } catch (error) {
      return "";
    }
  })();

  voiceSelect.value = stored || previous || "";

  if (voiceSelect.value !== (stored || previous || "")) {
    voiceSelect.value = "";
  }

  const matchingVoices = availableVoices.filter(
    voice => /en-|hi-/i.test(voice.lang)
  );

  voiceNote.textContent = availableVoices.length >= 2
    ? `${availableVoices.length} browser voices available. Voice availability depends on this device.`
    : "Fewer than two browser voices are available on this device. Install or enable another system voice to demonstrate voice selection.";

  if (matchingVoices.length === 0 && availableVoices.length > 0) {
    voiceNote.textContent +=
      " No English/Hindi voice was identified automatically.";
  }
}

function selectedVoice() {
  return availableVoices.find(
    voice => voice.voiceURI === voiceSelect.value
  ) || null;
}


// ---------------- COMMON HELPERS ----------------

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;",
    "<": "&lt;",
    ">": "&gt;",
    '"': "&quot;",
    "'": "&#39;"
  }[char]));
}

function formatDate(value) {
  if (!value) return "Date unavailable";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return "Date unavailable";
  }

  return date.toLocaleString();
}

function formatDuration(seconds) {
  const total = Math.max(0, Number(seconds) || 0);
  const minutes = Math.floor(total / 60);
  const remainingSeconds = total % 60;

  return `${minutes}m ${remainingSeconds}s`;
}

function updateCallIntent(message) {
  const text = String(message || "").toLowerCase();

  if (/cancel|cancellation|रद्द|cancel kar/.test(text)) {
    customerIntent = "Order cancellation";
  } else if (/order|track|tracking|delivery|where is/.test(text)) {
    customerIntent = "Order enquiry";
  } else if (/return|refund|exchange/.test(text)) {
    customerIntent = "Return or refund";
  } else if (/damage|damaged|broken|defective/.test(text)) {
    customerIntent = "Damaged product";
  } else if (/shipping|delivery charge|cod|cash on delivery/.test(text)) {
    customerIntent = "Shipping or payment enquiry";
  } else if (/human|agent|representative|person/.test(text)) {
    customerIntent = "Human assistance";
  } else if (/skin|medical|doctor|rash|acne/.test(text)) {
    customerIntent = "Product or skincare enquiry";
  }
}

function updateSentiment(message) {
  const text = String(message || "").toLowerCase();

  if (/angry|upset|frustrated|disappointed|terrible|bad service|annoyed/.test(text)) {
    customerSentiment = "Negative";
  } else if (/thank you|thanks|great|good|excellent|perfect|helpful/.test(text)) {
    customerSentiment = "Positive";
  }
}

function detectOrderId(message) {
  const match = String(message || "").toUpperCase().match(/\bORD-\d{3}\b/);

  if (match) {
    currentOrderId = match[0];
  }
}

function addToolNames(tools) {
  if (!Array.isArray(tools)) return;

  tools.forEach(tool => {
    const name = String(tool || "").trim();

    if (name && !callToolsUsed.includes(name)) {
      callToolsUsed.push(name);
    }
  });
}

async function loadHealth() {
  try {
    const response = await fetch("/api/health");

    if (!response.ok) {
      throw new Error("Server unavailable");
    }

    connectionStatus.textContent = "Backend connected";
  } catch (error) {
    connectionStatus.textContent = "Connection error";
  }
}


// ---------------- SAMPLE ORDERS ----------------

async function loadOrders() {
  try {
    const response = await fetch("/api/orders");

    if (!response.ok) {
      throw new Error("Could not load orders");
    }

    const orders = await response.json();

    ordersList.innerHTML = orders.map(order => `
      <div class="order-row">
        <div>
          <strong>${escapeHtml(order.order_id)} · ${escapeHtml(order.customer)}</strong>
          <small>${escapeHtml(order.item)} · ₹${Number(order.value_inr).toLocaleString("en-IN")}</small>
        </div>
        <span class="order-status">${escapeHtml(order.status)}</span>
      </div>
    `).join("");

  } catch (error) {
    ordersList.textContent = "Unable to load sample orders.";
  }
}


// ---------------- CALL RECORDING ----------------

async function createCallRecord() {
  const settings = getSettingsFromControls();

  const response = await fetch("/api/calls", {
    method: "POST",
    headers: {
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      language: settings.language,
      voice_settings: {
        speed: settings.speed,
        voice: settings.voiceURI || "Default browser voice",
        tone: settings.tone,
        reply_length: settings.replyLength
      }
    })
  });

  const data = await response.json();

  if (!response.ok || !data.success || !data.call) {
    throw new Error(data.error || "Could not create a call record.");
  }

  return data.call;
}

function saveTranscriptEntry(speaker, text, elapsed = null) {
  const timestamp = new Date();

  if (transcript.classList.contains("transcript-empty")) {
    transcript.classList.remove("transcript-empty");
    transcript.innerHTML = "";
  }

  const row = document.createElement("div");
  row.className = "transcript-entry";

  const label = document.createElement("strong");
  label.textContent = speaker;

  const content = document.createElement("p");
  content.textContent = text;

  const time = document.createElement("small");
  time.textContent = timestamp.toLocaleTimeString();

  row.append(label, content, time);

  if (elapsed !== null) {
    const responseLabel = document.createElement("small");
    responseLabel.textContent =
      ` · Response time: ${(elapsed / 1000).toFixed(2)}s`;
    row.appendChild(responseLabel);
  }

  transcript.appendChild(row);
  transcript.scrollTop = transcript.scrollHeight;

  // Queue transcript saves so they are written in conversation order.
  if (currentCallId) {
    const callId = currentCallId;

    transcriptSaveQueue = transcriptSaveQueue
      .then(async () => {
        const response = await fetch(
          `/api/calls/${encodeURIComponent(callId)}/transcript`,
          {
            method: "POST",
            headers: {
              "Content-Type": "application/json"
            },
            body: JSON.stringify({
              speaker,
              text,
              response_time_ms: elapsed === null
                ? null : Math.round(elapsed)
            })
          }
        );

        if (!response.ok) {
          throw new Error("Transcript save failed.");
        }
      })
      .catch(error => {
        console.error("Could not save transcript entry:", error);
      });
  }
}

function buildCallSummary() {
  const customerMessages = history
    .filter(item => item.role === "user")
    .map(item => String(item.text || "").trim())
    .filter(Boolean);

  if (customerMessages.length === 0) {
    return "Call started, but no customer message was recorded.";
  }

  const firstMessage = customerMessages[0].slice(0, 250);

  if (callHandoff) {
    return `Customer contacted support about ${customerIntent.toLowerCase()}. A simulated human handoff was prepared. First request: ${firstMessage}`;
  }

  if (resolutionStatus === "Cancelled") {
    return `Customer requested cancellation of ${currentOrderId || "an order"}. The cancellation was completed.`;
  }

  return `Customer contacted Aura Skincare about ${customerIntent.toLowerCase()}. First request: ${firstMessage}`;
}

async function finalizeCallRecord(callId) {
  if (!callId) return;

  // Wait for queued transcript entries before saving final call details.
  await transcriptSaveQueue;

  const durationSeconds = callStartedAt
    ? Math.round((Date.now() - callStartedAt) / 1000)
    : 0;

  const settings = getSettingsFromControls();

  const payload = {
    duration_seconds: durationSeconds,
    customer_intent: customerIntent,
    order_id: currentOrderId,
    customer_verified: customerVerified,
    resolution_status: resolutionStatus,
    tools_used: callToolsUsed,
    handed_off_to_human: Boolean(callHandoff),
    handoff_details: callHandoff || {},
    language: settings.language,
    customer_sentiment: customerSentiment,
    voice_settings: {
      speed: settings.speed,
      voice: settings.voiceURI || "Default browser voice",
      tone: settings.tone,
      reply_length: settings.replyLength
    },
    call_summary: buildCallSummary()
  };

  const response = await fetch(
    `/api/calls/${encodeURIComponent(callId)}/end`,
    {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify(payload)
    }
  );

  if (!response.ok) {
    const data = await response.json().catch(() => ({}));
    throw new Error(data.error || "Could not finalize the call record.");
  }

  return response.json();
}


// ---------------- CALL HISTORY DISPLAY ----------------

async function loadCallHistory() {
  if (!callHistoryList) return;

  try {
    const response = await fetch("/api/calls");

    if (!response.ok) {
      throw new Error("Could not load call history.");
    }

    const calls = await response.json();

    if (!Array.isArray(calls) || calls.length === 0) {
      callHistoryList.innerHTML =
        '<p class="muted">No calls have been recorded yet. Start a call to create your first record.</p>';
      return;
    }

    callHistoryList.innerHTML = calls.map(call => `
      <button
        type="button"
        class="history-item"
        data-call-id="${escapeHtml(call.call_id)}"
      >
        <span>
          <strong>${escapeHtml(call.call_id)}</strong>
          <small>${escapeHtml(call.customer_intent || "Unknown intent")}</small>
          <small>${escapeHtml(formatDate(call.started_at))}</small>
        </span>
        <span class="history-status">
          ${escapeHtml(call.resolution_status || "In Progress")}
        </span>
      </button>
    `).join("");

  } catch (error) {
    callHistoryList.innerHTML =
      '<p class="muted">Unable to load call history. Please refresh the page.</p>';
  }
}

async function openCallDetails(callId) {
  if (!historyDetails) return;

  historyDetails.innerHTML = '<p class="muted">Loading call details…</p>';

  try {
    const response = await fetch(
      `/api/calls/${encodeURIComponent(callId)}`
    );

    const call = await response.json();

    if (!response.ok) {
      throw new Error(call.error || "Could not load call details.");
    }

    const entries = Array.isArray(call.transcript)
      ? call.transcript : [];

    const transcriptHtml = entries.length
      ? entries.map(entry => `
          <div class="history-transcript-entry">
            <strong>${escapeHtml(entry.speaker || "Unknown")}</strong>
            <small>${escapeHtml(formatDate(entry.timestamp))}</small>
            <p>${escapeHtml(entry.text || "")}</p>
            ${
              entry.response_time_ms !== null &&
              entry.response_time_ms !== undefined
                ? `<small>Response time: ${(Number(entry.response_time_ms) / 1000).toFixed(2)}s</small>`
                : ""
            }
          </div>
        `).join("")
      : '<p class="muted">No transcript entries were saved.</p>';

    const tools = Array.isArray(call.tools_used)
      ? call.tools_used.join(", ") : "None";

    historyDetails.innerHTML = `
      <div class="history-detail-heading">
        <div>
          <h4>${escapeHtml(call.call_id)}</h4>
          <p class="muted">${escapeHtml(formatDate(call.started_at))}</p>
        </div>
        <span class="history-status">
          ${escapeHtml(call.resolution_status || "Unknown")}
        </span>
      </div>

      <div class="history-meta-grid">
        <div><strong>Customer intent</strong><span>${escapeHtml(call.customer_intent || "Unknown")}</span></div>
        <div><strong>Order ID</strong><span>${escapeHtml(call.order_id || "Not provided")}</span></div>
        <div><strong>Customer verified</strong><span>${call.customer_verified ? "Yes" : "No"}</span></div>
        <div><strong>Duration</strong><span>${formatDuration(call.duration_seconds)}</span></div>
        <div><strong>Language</strong><span>${escapeHtml(call.language || "Auto")}</span></div>
        <div><strong>Sentiment</strong><span>${escapeHtml(call.customer_sentiment || "Neutral")}</span></div>
        <div><strong>Human handoff</strong><span>${call.handed_off_to_human ? "Yes" : "No"}</span></div>
        <div><strong>Tools used</strong><span>${escapeHtml(tools || "None")}</span></div>
      </div>

      <div class="history-summary">
        <strong>Call summary</strong>
        <p>${escapeHtml(call.call_summary || "No summary available.")}</p>
      </div>

      <h4 class="history-transcript-title">Full transcript</h4>
      <div class="history-transcript">${transcriptHtml}</div>
    `;

    historyDetails.scrollIntoView({
      behavior: "smooth",
      block: "nearest"
    });

  } catch (error) {
    historyDetails.innerHTML =
      `<p class="error-message">${escapeHtml(error.message)}</p>`;
  }
}

if (callHistoryList) {
  callHistoryList.addEventListener("click", event => {
    const button = event.target.closest("[data-call-id]");

    if (button) {
      openCallDetails(button.dataset.callId);
    }
  });
}


// ---------------- VOICE SESSION ----------------

function setStatus(status, hint) {
  callStatus.textContent = status;
  voiceHint.textContent = hint;
}

function recognitionLocale() {
  const language = speechLanguage.value;

  if (language === "hindi") return "hi-IN";
  if (language === "hinglish") return "en-IN";

  return "en-IN";
}

function speechLocale() {
  if (speechLanguage.value === "hindi") return "hi-IN";
  if (speechLanguage.value === "hinglish") return "hi-IN";

  return "en-IN";
}

function stopRecognition() {
  clearTimeout(recognitionRestartTimer);

  if (recognition) {
    try {
      recognition.stop();
    } catch (error) {
      // Recognition may already be stopped.
    }
  }
}

function startRecognition() {
  if (!callActive || !recognition || busy || assistantSpeaking) {
    return;
  }

  try {
    recognition.lang = recognitionLocale();
    recognition.start();
  } catch (error) {
    // Chrome can throw if recognition is already starting or active.
  }
}

function speak(text) {
  return new Promise(resolve => {
    if (!("speechSynthesis" in window)) {
      resolve();
      return;
    }

    stopRecognition();
    window.speechSynthesis.cancel();

    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = speechLocale();
    utterance.rate = getSettingsFromControls().speed;

    const voice = selectedVoice();

    if (voice) {
      utterance.voice = voice;
      utterance.lang = voice.lang || utterance.lang;
    }

    assistantSpeaking = true;

    let finished = false;

    const finish = () => {
      if (finished) return;

      finished = true;
      assistantSpeaking = false;
      resolve();
    };

    utterance.onend = finish;
    utterance.onerror = finish;

    window.speechSynthesis.speak(utterance);
  });
}

function isSimpleGreeting(message) {
  const normalized = message.toLowerCase()
    .replace(/[.,!?]/g, "")
    .trim();

  return GREETINGS.includes(normalized);
}

function startSilenceTimer() {
  clearTimeout(silenceTimer);

  silenceTimer = setTimeout(async () => {
    if (!callActive || busy || assistantSpeaking) return;

    if (!silencePrompted) {
      silencePrompted = true;

      const prompt =
        "Hello! Are you still there? Please let me know how I can help you.";

      saveTranscriptEntry("Aria", prompt);

      await speak(prompt);

      if (callActive) {
        resumeListening();
      }

      return;
    }

    const goodbye =
      "I haven't heard a response, so I'll end the call for now. Thank you for contacting Aura Skincare.";

    saveTranscriptEntry("Aria", goodbye);

    await speak(goodbye);
    endCall();

  }, 12000);
}

function resumeListening() {
  if (!callActive || !recognition) return;

  busy = false;

  setStatus(
    "Listening",
    "I'm listening. Please tell me how I can help you."
  );

  micVisual.classList.remove("thinking");

  startRecognition();
  startSilenceTimer();
}


// ---------------- CUSTOMER MESSAGE HANDLING ----------------

async function handleCustomerMessage(message) {
  if (!callActive || busy || !message.trim()) return;

  clearTimeout(silenceTimer);
  silencePrompted = false;

  detectOrderId(message);
  updateCallIntent(message);
  updateSentiment(message);

  if (isSimpleGreeting(message)) {
    saveTranscriptEntry("Customer", message);

    setStatus(
      "Listening",
      "I'm listening. How can I help you today?"
    );

    startSilenceTimer();
    return;
  }

  busy = true;
  stopRecognition();

  saveTranscriptEntry("Customer", message);

  setStatus("Thinking", "Aria is preparing a response...");
  micVisual.classList.add("thinking");

  const startedAt = performance.now();

  try {
    const settings = saveSettings();

    const response = await fetch("/api/chat", {
      method: "POST",
      headers: {
        "Content-Type": "application/json"
      },
      body: JSON.stringify({
        message,
        history,
        language: speechLanguage.value,
        settings: {
          tone: settings.tone,
          reply_length: settings.replyLength,
          custom_instructions: settings.customInstructions
        }
      })
    });

    const data = await response.json();

    if (!response.ok) {
      throw new Error(data.error || "Aria could not respond.");
    }

    const elapsed = performance.now() - startedAt;

    history.push(
      { role: "user", text: message },
      { role: "assistant", text: data.reply }
    );

    history = history.slice(-12);

    addToolNames(data.tools_used);

    if (data.order_id) {
      currentOrderId = data.order_id;
    }

    if (data.customer_verified === true) {
      customerVerified = true;
    }

    lastAssistantReply = data.reply || "";

    if (
      /successfully cancelled|successfully canceled|cancel ho gaya|कैंसल कर दिया गया/i
        .test(lastAssistantReply)
    ) {
      resolutionStatus = "Cancelled";
    }

    saveTranscriptEntry("Aria", data.reply, elapsed);

    responseTime.textContent =
      `Last response: ${(elapsed / 1000).toFixed(2)}s`;

    if (data.handoff) {
      callHandoff = data.handoff;
      resolutionStatus = "Handed Off";

      if (data.handoff.order_id) {
        currentOrderId = data.handoff.order_id;
      }

      saveTranscriptEntry(
        "System",
        `Simulated human handoff prepared · ${data.handoff.reason}`
      );
    }

    setStatus("Speaking", "Aria is responding...");
    micVisual.classList.remove("thinking");

    await speak(data.reply);

    if (callActive) {
      resumeListening();
    }

  } catch (error) {
    saveTranscriptEntry("System", error.message);

    setStatus("Error", error.message);

    busy = false;

    if (callActive) {
      resumeListening();
    }
  }
}


// ---------------- START AND END CALL ----------------

async function startCall() {
  if (callActive) return;

  if (!SpeechRecognition) {
    setStatus(
      "Unsupported",
      "Speech recognition is unavailable. Please use a supported version of Chrome."
    );
    return;
  }

  startButton.disabled = true;
  setStatus("Starting", "Creating your call record...");

  try {
    const call = await createCallRecord();

    currentCallId = call.call_id;
    callStartedAt = Date.now();
    transcriptSaveQueue = Promise.resolve();

    callToolsUsed = [];
    callHandoff = null;
    currentOrderId = null;
    customerVerified = false;
    customerIntent = "General support";
    customerSentiment = "Neutral";
    resolutionStatus = "Unresolved";
    lastAssistantReply = "";

    callActive = true;
    busy = true;
    assistantSpeaking = false;
    silencePrompted = false;
    history = [];

    clearTimeout(silenceTimer);
    clearTimeout(recognitionRestartTimer);

    transcript.classList.add("transcript-empty");
    transcript.textContent = "Your conversation will appear here.";

    endButton.disabled = false;

    recognition = new SpeechRecognition();
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.lang = recognitionLocale();

    recognition.onresult = event => {
      if (!callActive || busy || assistantSpeaking) return;

      const result = event.results[event.results.length - 1];

      if (result && result.isFinal) {
        const message = result[0].transcript.trim();

        if (message) {
          handleCustomerMessage(message);
        }
      }
    };

    recognition.onerror = event => {
      if (
        event.error === "not-allowed" ||
        event.error === "service-not-allowed"
      ) {
        setStatus(
          "Microphone blocked",
          "Allow microphone access in Chrome site settings."
        );

        endCall();

      } else if (event.error !== "no-speech" && callActive) {
        setStatus(
          "Voice error",
          `Speech recognition error: ${event.error}`
        );
      }
    };

    recognition.onend = () => {
      if (callActive && !busy && !assistantSpeaking) {
        clearTimeout(recognitionRestartTimer);

        recognitionRestartTimer = setTimeout(
          startRecognition,
          300
        );
      }
    };

    const greeting =
      "Hello! Welcome to Aura Skincare. I'm Aria. How may I help you today?";

    saveTranscriptEntry("Aria", greeting);

    await speak(greeting);

    if (callActive) {
      resumeListening();
    }

    await loadCallHistory();

  } catch (error) {
    callActive = false;
    busy = false;
    currentCallId = null;

    startButton.disabled = false;
    endButton.disabled = true;

    setStatus("Error", error.message);
  }
}

async function endCall() {
  if (!callActive && !currentCallId) return;

  callActive = false;
  busy = false;
  assistantSpeaking = false;

  clearTimeout(silenceTimer);
  clearTimeout(recognitionRestartTimer);

  if (recognition) {
    recognition.onend = null;
    recognition.onresult = null;

    try {
      recognition.stop();
    } catch (error) {
      // Ignore stop errors.
    }

    recognition = null;
  }

  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }

  startButton.disabled = false;
  endButton.disabled = true;

  micVisual.classList.remove("thinking");

  setStatus(
    "Call ended",
    "Press Start Call to begin another conversation."
  );

  const callIdToFinalize = currentCallId;

  if (callIdToFinalize) {
    try {
      await finalizeCallRecord(callIdToFinalize);
      responseTime.textContent = "Call record saved.";
    } catch (error) {
      responseTime.textContent =
        "Call ended, but saving the final record failed.";

      console.error("Call finalization error:", error);
    }

    currentCallId = null;
    callStartedAt = null;

    await loadCallHistory();
  }
}


// ---------------- VOICE PREVIEW AND SETTINGS RESET ----------------

function previewVoice() {
  if (!("speechSynthesis" in window)) return;

  window.speechSynthesis.cancel();

  const utterance = new SpeechSynthesisUtterance(
    "Hello, I am Aria from Aura Skincare. How may I help you today?"
  );

  const voice = selectedVoice();

  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  } else {
    utterance.lang = speechLocale();
  }

  utterance.rate = getSettingsFromControls().speed;

  window.speechSynthesis.speak(utterance);
}

function resetSettings() {
  applySettings(DEFAULT_SETTINGS);
  saveSettings();

  settingsMessage.textContent =
    "Default settings restored and saved.";

  if (callActive && recognition && !busy && !assistantSpeaking) {
    stopRecognition();
    startRecognition();
  }
}


// ---------------- EVENT LISTENERS ----------------

startButton.addEventListener("click", startCall);
endButton.addEventListener("click", endCall);

speechSpeed.addEventListener("input", () => {
  speedValue.textContent =
    `${Number(speechSpeed.value).toFixed(1)}x`;

  saveSettings();
});

[
  voiceSelect,
  toneSelect,
  replyLength,
  speechLanguage,
  customInstructions
].forEach(control => {
  control.addEventListener("change", () => {
    saveSettings();

    if (
      control === speechLanguage &&
      callActive &&
      !busy &&
      !assistantSpeaking
    ) {
      stopRecognition();
      startRecognition();
    }
  });
});

customInstructions.addEventListener("input", saveSettings);

previewVoiceButton.addEventListener("click", previewVoice);
resetSettingsButton.addEventListener("click", resetSettings);

resetButton.addEventListener("click", async () => {
  resetButton.disabled = true;

  try {
    const response = await fetch("/api/demo/reset", {
      method: "POST"
    });

    if (!response.ok) {
      throw new Error("Reset failed");
    }

    await loadOrders();

  } catch (error) {
    alert("Could not reset demo data. Please try again.");

  } finally {
    resetButton.disabled = false;
  }
});


// ---------------- INITIALIZE APPLICATION ----------------

loadSettings();
loadVoices();

if ("speechSynthesis" in window) {
  window.speechSynthesis.onvoiceschanged = loadVoices;
}

loadHealth();
loadOrders();
loadCallHistory();



const refreshHistoryButton = document.getElementById("refreshCallHistory");

if (refreshHistoryButton) {
  refreshHistoryButton.addEventListener("click", async () => {
    refreshHistoryButton.disabled = true;
    refreshHistoryButton.textContent = "Refreshing...";

    try {
      await loadCallHistory();
    } catch (error) {
      console.error("Could not refresh call history:", error);
    } finally {
      refreshHistoryButton.disabled = false;
      refreshHistoryButton.textContent = "Refresh History";
    }
  });
}


/* Manager Dashboard */

async function loadManagerDashboard() {
  const message = document.getElementById("dashboardMessage");
  const refreshButton = document.getElementById("refreshDashboard");

  try {
    if (message) {
      message.textContent = "Loading dashboard statistics...";
    }

    const response = await fetch("/api/dashboard");
    const data = await response.json();

    if (!response.ok || !data.success) {
      throw new Error(data.error || "Unable to load dashboard.");
    }

    document.getElementById("dashboardTotalCalls").textContent =
      data.total_calls ?? 0;

    document.getElementById("dashboardResolvedCalls").textContent =
      data.resolved_calls ?? 0;

    document.getElementById("dashboardResolutionRate").textContent =
      `${data.resolution_rate ?? 0}%`;

    document.getElementById("dashboardHandoffs").textContent =
      data.handoff_calls ?? 0;

    const duration = Number(data.average_duration_seconds ?? 0);
    const minutes = Math.floor(duration / 60);
    const seconds = duration % 60;

    document.getElementById("dashboardAverageDuration").textContent =
      `${minutes}m ${seconds}s`;

    renderDashboardBreakdown(
      "dashboardSentiments",
      data.sentiments || {},
      "No sentiment data available."
    );

    renderDashboardBreakdown(
      "dashboardLanguages",
      data.languages || {},
      "No language data available."
    );

    if (message) {
      message.textContent = "Dashboard updated successfully.";
    }
  } catch (error) {
    console.error("Dashboard loading error:", error);

    if (message) {
      message.textContent = "Could not load dashboard statistics. Please try again.";
    }
  } finally {
    if (refreshButton) {
      refreshButton.disabled = false;
      refreshButton.textContent = "Refresh Dashboard";
    }
  }
}

function renderDashboardBreakdown(containerId, values, emptyMessage) {
  const container = document.getElementById(containerId);

  if (!container) return;

  container.replaceChildren();

  const entries = Object.entries(values);

  if (entries.length === 0) {
    const empty = document.createElement("p");
    empty.className = "dashboard-empty";
    empty.textContent = emptyMessage;
    container.appendChild(empty);
    return;
  }

  entries.forEach(([label, count]) => {
    const row = document.createElement("div");
    row.className = "dashboard-data-row";

    const name = document.createElement("span");
    name.textContent = label;

    const value = document.createElement("strong");
    value.textContent = count;

    row.append(name, value);
    container.appendChild(row);
  });
}

const dashboardRefreshButton =
  document.getElementById("refreshDashboard");

if (dashboardRefreshButton) {
  dashboardRefreshButton.addEventListener("click", () => {
    dashboardRefreshButton.disabled = true;
    dashboardRefreshButton.textContent = "Refreshing...";
    loadManagerDashboard();
  });
}

// Load dashboard statistics when the page opens.
loadManagerDashboard();
