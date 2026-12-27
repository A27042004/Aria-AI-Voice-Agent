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

const SETTINGS_KEY = "ariaVoiceSettings";
const DEFAULT_SETTINGS = {
  speed: 1,
  voiceURI: "",
  tone: "friendly",
  replyLength: "short",
  language: "auto",
  customInstructions: ""
};

const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;
let callActive = false;
let busy = false;
let assistantSpeaking = false;
let history = [];
let silenceTimer = null;
let silencePrompted = false;
let recognitionRestartTimer = null;
let availableVoices = [];

const GREETINGS = [
  "hello", "hi", "hey", "hello hello", "hi hello",
  "good morning", "good afternoon", "good evening"
];

function getSettingsFromControls() {
  return {
    speed: Math.min(1.3, Math.max(0.7, Number(speechSpeed.value) || 1)),
    voiceURI: voiceSelect.value || "",
    tone: ["friendly", "formal", "empathetic"].includes(toneSelect.value) ? toneSelect.value : "friendly",
    replyLength: ["short", "detailed"].includes(replyLength.value) ? replyLength.value : "short",
    language: ["auto", "english", "hindi", "hinglish"].includes(speechLanguage.value) ? speechLanguage.value : "auto",
    customInstructions: customInstructions.value.slice(0, 500)
  };
}

function applySettings(settings) {
  const safe = { ...DEFAULT_SETTINGS, ...(settings || {}) };
  speechSpeed.value = String(Math.min(1.3, Math.max(0.7, Number(safe.speed) || 1)));
  speedValue.textContent = `${Number(speechSpeed.value).toFixed(1)}x`;
  toneSelect.value = ["friendly", "formal", "empathetic"].includes(safe.tone) ? safe.tone : "friendly";
  replyLength.value = ["short", "detailed"].includes(safe.replyLength) ? safe.replyLength : "short";
  speechLanguage.value = ["auto", "english", "hindi", "hinglish"].includes(safe.language) ? safe.language : "auto";
  customInstructions.value = String(safe.customInstructions || "").slice(0, 500);
  if (voiceSelect.options.length) {
    voiceSelect.value = safe.voiceURI || "";
    if (voiceSelect.value !== safe.voiceURI) voiceSelect.value = "";
  }
}

function saveSettings() {
  const settings = getSettingsFromControls();
  try {
    localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    settingsMessage.textContent = "Settings saved in this browser. Voice and speed changes apply to the next spoken response.";
  } catch (error) {
    settingsMessage.textContent = "Could not save settings in this browser.";
  }
  return settings;
}

function loadSettings() {
  let settings = DEFAULT_SETTINGS;
  try {
    const saved = JSON.parse(localStorage.getItem(SETTINGS_KEY) || "null");
    if (saved && typeof saved === "object") settings = { ...DEFAULT_SETTINGS, ...saved };
  } catch (error) {
    settingsMessage.textContent = "Saved settings could not be read. Default settings are loaded.";
  }
  applySettings(settings);
}

function loadVoices() {
  if (!("speechSynthesis" in window)) {
    voiceNote.textContent = "Speech synthesis is not supported by this browser.";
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
    try { return JSON.parse(localStorage.getItem(SETTINGS_KEY) || "{}").voiceURI || ""; }
    catch (error) { return ""; }
  })();
  voiceSelect.value = stored || previous || "";
  if (voiceSelect.value !== (stored || previous || "")) voiceSelect.value = "";

  const matchingVoices = availableVoices.filter(v => /en-|hi-/i.test(v.lang));
  voiceNote.textContent = availableVoices.length >= 2
    ? `${availableVoices.length} browser voices available. Voice availability depends on this device.`
    : "Fewer than two browser voices are available on this device. Install or enable another system voice to demonstrate voice selection.";
  if (matchingVoices.length === 0 && availableVoices.length > 0) {
    voiceNote.textContent += " No English/Hindi voice was identified automatically.";
  }
}

function selectedVoice() {
  return availableVoices.find(voice => voice.voiceURI === voiceSelect.value) || null;
}

function escapeHtml(value) {
  return String(value).replace(/[&<>"']/g, char => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[char]));
}

async function loadHealth() {
  try {
    const response = await fetch("/api/health");
    if (!response.ok) throw new Error("Server unavailable");
    connectionStatus.textContent = "Backend connected";
  } catch (error) {
    connectionStatus.textContent = "Connection error";
  }
}

async function loadOrders() {
  try {
    const response = await fetch("/api/orders");
    if (!response.ok) throw new Error("Could not load orders");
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

function addTranscript(speaker, text, elapsed = null) {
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
  row.append(label, content);
  if (elapsed !== null) {
    const time = document.createElement("small");
    time.textContent = `Response time: ${(elapsed / 1000).toFixed(2)}s`;
    row.append(time);
  }
  transcript.appendChild(row);
  transcript.scrollTop = transcript.scrollHeight;
}

function stopRecognition() {
  clearTimeout(recognitionRestartTimer);
  if (recognition) {
    try { recognition.stop(); } catch (error) { /* already stopped */ }
  }
}

function startRecognition() {
  if (!callActive || !recognition || busy || assistantSpeaking) return;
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
  const normalized = message.toLowerCase().replace(/[.,!?]/g, "").trim();
  return GREETINGS.includes(normalized);
}

function startSilenceTimer() {
  clearTimeout(silenceTimer);
  silenceTimer = setTimeout(async () => {
    if (!callActive || busy || assistantSpeaking) return;
    if (!silencePrompted) {
      silencePrompted = true;
      const prompt = "Hello! Are you still there? Please let me know how I can help you.";
      addTranscript("Aria", prompt);
      await speak(prompt);
      if (callActive) resumeListening();
      return;
    }
    const goodbye = "I haven't heard a response, so I'll end the call for now. Thank you for contacting Aura Skincare.";
    addTranscript("Aria", goodbye);
    await speak(goodbye);
    endCall();
  }, 12000);
}

function resumeListening() {
  if (!callActive || !recognition) return;
  busy = false;
  setStatus("Listening", "I'm listening. Please tell me how I can help you.");
  micVisual.classList.remove("thinking");
  startRecognition();
  startSilenceTimer();
}

async function handleCustomerMessage(message) {
  if (!callActive || busy || !message.trim()) return;
  clearTimeout(silenceTimer);
  silencePrompted = false;

  if (isSimpleGreeting(message)) {
    addTranscript("Customer", message);
    setStatus("Listening", "I'm listening. How can I help you today?");
    startSilenceTimer();
    return;
  }

  busy = true;
  stopRecognition();
  addTranscript("Customer", message);
  setStatus("Thinking", "Aria is preparing a response...");
  micVisual.classList.add("thinking");
  const startedAt = performance.now();

  try {
    const settings = saveSettings();
    const response = await fetch("/api/chat", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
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
    if (!response.ok) throw new Error(data.error || "Aria could not respond.");
    const elapsed = performance.now() - startedAt;
    history.push(
      { role: "user", text: message },
      { role: "assistant", text: data.reply }
    );
    history = history.slice(-12);
    addTranscript("Aria", data.reply, elapsed);
    responseTime.textContent = `Last response: ${(elapsed / 1000).toFixed(2)}s`;
    if (data.handoff) {
      addTranscript("System", `Simulated human handoff prepared · ${data.handoff.reason}`);
    }
    setStatus("Speaking", "Aria is responding...");
    micVisual.classList.remove("thinking");
    await speak(data.reply);
    if (callActive) resumeListening();
  } catch (error) {
    addTranscript("System", error.message);
    setStatus("Error", error.message);
    busy = false;
    if (callActive) resumeListening();
  }
}

function startCall() {
  if (!SpeechRecognition) {
    setStatus("Unsupported", "Speech recognition is unavailable. Please use a supported version of Chrome.");
    return;
  }
  callActive = true;
  busy = true;
  assistantSpeaking = false;
  silencePrompted = false;
  history = [];
  clearTimeout(silenceTimer);
  clearTimeout(recognitionRestartTimer);
  transcript.classList.add("transcript-empty");
  transcript.textContent = "Your conversation will appear here.";
  startButton.disabled = true;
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
      if (message) handleCustomerMessage(message);
    }
  };

  recognition.onerror = event => {
    if (event.error === "not-allowed" || event.error === "service-not-allowed") {
      setStatus("Microphone blocked", "Allow microphone access in Chrome site settings.");
      endCall();
    } else if (event.error !== "no-speech" && callActive) {
      setStatus("Voice error", `Speech recognition error: ${event.error}`);
    }
  };

  recognition.onend = () => {
    if (callActive && !busy && !assistantSpeaking) {
      clearTimeout(recognitionRestartTimer);
      recognitionRestartTimer = setTimeout(startRecognition, 300);
    }
  };

  const greeting = "Hello! Welcome to Aura Skincare. I'm Aria. How may I help you today?";
  addTranscript("Aria", greeting);
  speak(greeting).then(() => {
    if (callActive) resumeListening();
  });
}

function endCall() {
  callActive = false;
  busy = false;
  assistantSpeaking = false;
  clearTimeout(silenceTimer);
  clearTimeout(recognitionRestartTimer);
  if (recognition) {
    recognition.onend = null;
    recognition.onresult = null;
    try { recognition.stop(); } catch (error) { /* ignore stop errors */ }
    recognition = null;
  }
  if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  startButton.disabled = false;
  endButton.disabled = true;
  micVisual.classList.remove("thinking");
  setStatus("Call ended", "Press Start Call to begin another conversation.");
}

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
  settingsMessage.textContent = "Default settings restored and saved.";
  if (callActive && recognition && !busy && !assistantSpeaking) {
    stopRecognition();
    startRecognition();
  }
}

startButton.addEventListener("click", startCall);
endButton.addEventListener("click", endCall);
speechSpeed.addEventListener("input", () => {
  speedValue.textContent = `${Number(speechSpeed.value).toFixed(1)}x`;
  saveSettings();
});
[voiceSelect, toneSelect, replyLength, speechLanguage, customInstructions].forEach(control => {
  control.addEventListener("change", () => {
    saveSettings();
    if (control === speechLanguage && callActive && !busy && !assistantSpeaking) {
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
    const response = await fetch("/api/demo/reset", { method: "POST" });
    if (!response.ok) throw new Error("Reset failed");
    await loadOrders();
  } catch (error) {
    alert("Could not reset demo data. Please try again.");
  } finally {
    resetButton.disabled = false;
  }
});

loadSettings();
loadVoices();
if ("speechSynthesis" in window) {
  window.speechSynthesis.onvoiceschanged = loadVoices;
}
loadHealth();
loadOrders();
