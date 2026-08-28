// ============================================================
// Smart Drain Blockage Locator & Flood Alert System
// Demo data until ESP32 is connected
// ============================================================

// ---------- State ----------
const history = { labels: [], data: [] };
const MAX_POINTS = 20;
let lastStatus = null; // used to detect status transitions for sound/AI alert

// ---------- Chart setup ----------
let historyChart = null;

try {
    const ctx = document.getElementById("historyChart").getContext("2d");
    historyChart = new Chart(ctx, {
        type: "line",
        data: {
            labels: history.labels,
            datasets: [{
                label: "Water Level %",
                data: history.data,
                borderColor: "#0099ff",
                backgroundColor: "rgba(0,153,255,0.15)",
                fill: true,
                tension: 0.35,
                pointRadius: 2
            }]
        },
        options: {
            responsive: true,
            animation: { duration: 400 },
            scales: {
                y: { min: 0, max: 100, ticks: { stepSize: 20 } }
            },
            plugins: { legend: { display: false } }
        }
    });
} catch (e) {
    console.warn("Chart.js failed to load — history chart disabled, rest of dashboard still works.", e);
}

// ---------- Sound alert (Web Audio API, no external file needed) ----------
// Browsers block audio from starting until the page has had at least one
// user gesture (click/tap/keypress) — this is why a beep can silently fail
// to play the very first time. We create ONE shared AudioContext and unlock
// it on the first user interaction, then reuse + resume it for every beep.
let sharedAudioCtx = null;

function unlockAudio() {
    if (sharedAudioCtx) {
        if (sharedAudioCtx.state === "suspended") sharedAudioCtx.resume();
        return;
    }
    try {
        const AudioCtx = window.AudioContext || window.webkitAudioContext;
        sharedAudioCtx = new AudioCtx();
    } catch (e) {
        console.warn("Web Audio API not available in this browser:", e);
    }
}

// Unlock on the very first click/keypress/tap anywhere on the page
["click", "keydown", "touchstart"].forEach((evt) => {
    document.addEventListener(evt, unlockAudio, { once: true });
});

function playAlertBeep() {
    try {
        if (!sharedAudioCtx) unlockAudio();
        if (!sharedAudioCtx) return; // Web Audio unsupported — fail silently

        if (sharedAudioCtx.state === "suspended") {
            // Not yet unlocked by a user gesture — beep will resume once they interact
            sharedAudioCtx.resume();
        }

        const oscillator = sharedAudioCtx.createOscillator();
        const gain = sharedAudioCtx.createGain();

        oscillator.type = "sine";
        oscillator.frequency.setValueAtTime(880, sharedAudioCtx.currentTime);
        gain.gain.setValueAtTime(0.15, sharedAudioCtx.currentTime);

        oscillator.connect(gain);
        gain.connect(sharedAudioCtx.destination);

        oscillator.start();
        oscillator.stop(sharedAudioCtx.currentTime + 0.35);
    } catch (e) {
        console.warn("Audio alert not available:", e);
    }
}

// ---------- AI alert text ----------
// Tries to call a local backend (see server.js) that uses the Anthropic API.
// If the backend isn't running, falls back to a template message so the
// dashboard still works standalone.
async function generateAiAlert(reading) {
    const aiText = document.getElementById("aiAlertText");
    aiText.classList.add("skeleton-text");
    aiText.innerText = "Generating summary...";

    try {
        const res = await fetch("http://localhost:3000/api/alert", {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(reading)
        });

        if (!res.ok) throw new Error("Backend not available");

        const data = await res.json();
        aiText.classList.remove("skeleton-text");
        aiText.innerText = data.message;

    } catch (err) {
        // Fallback template if backend/API isn't set up yet
        aiText.classList.remove("skeleton-text");
        aiText.innerText = fallbackAlertMessage(reading);
    }
}

function fallbackAlertMessage(reading) {
    if (reading.status === "danger") {
        return `High water level (${reading.waterLevel}%) detected ${reading.location}. Possible blockage — recommend inspection.`;
    }
    if (reading.status === "warning") {
        return `Water level rising (${reading.waterLevel}%), light rain detected. Monitoring closely.`;
    }
    return `All readings normal. Water level ${reading.waterLevel}%, flow rate ${reading.flowRate} L/min.`;
}

// ---------- Sensor diagram highlight ----------
function updateDiagram(status) {
    const nodes = ["sensorNode1", "sensorNode2", "sensorNode3"];
    nodes.forEach(id => document.getElementById(id).classList.remove("active"));

    const note = document.getElementById("diagramNote");

    if (status === "danger") {
        document.getElementById("sensorNode2").classList.add("active");
        document.getElementById("sensorNode3").classList.add("active");
        note.innerText = "⚠ Possible blockage detected between Sensor 2 & Sensor 3.";
    } else {
        note.innerText = "Blockage location will highlight here when detected.";
    }
}

// ---------- Main update loop ----------
function updateDashboard() {

    const waterLevel = Math.floor(Math.random() * 100);
    const flowRate = Math.floor(Math.random() * 20);

    const statusEl = document.getElementById("status");
    const waterLevelBar = document.getElementById("waterLevelBar");
    const alertBanner = document.getElementById("alertBanner");
    const alertBannerText = document.getElementById("alertBannerText");

    document.getElementById("waterLevelText").innerText = waterLevel;
    waterLevelBar.style.width = waterLevel + "%";
    document.getElementById("flowRate").innerText = flowRate;

    statusEl.classList.remove("normal", "warning", "danger");
    waterLevelBar.classList.remove("warning", "danger");

    let status, rainStatus, blockageStatus, location;

    if (waterLevel > 80) {
        status = "danger";
        statusEl.classList.add("danger");
        statusEl.innerText = "⚠ Warning";
        waterLevelBar.classList.add("danger");

        rainStatus = "Detected";
        blockageStatus = "Possible";
        location = "Between Sensor 2 & Sensor 3";

        alertBannerText.innerText = `Flood risk detected — water level ${waterLevel}%, possible blockage ${location}.`;
        alertBanner.classList.remove("hidden");

    } else if (waterLevel > 50) {
        status = "warning";
        statusEl.classList.add("warning");
        statusEl.innerText = "⚠ Caution";
        waterLevelBar.classList.add("warning");

        rainStatus = "Light Rain";
        blockageStatus = "No";
        location = "None";

        alertBanner.classList.add("hidden");

    } else {
        status = "normal";
        statusEl.classList.add("normal");
        statusEl.innerText = "✅ Normal";

        rainStatus = "No Rain";
        blockageStatus = "No";
        location = "None";

        alertBanner.classList.add("hidden");
    }

    document.getElementById("rainStatus").innerText = rainStatus;
    document.getElementById("blockageStatus").innerText = blockageStatus;
    document.getElementById("location").innerText = location;

    // Sensor diagram
    updateDiagram(status);

    // Nearby area flood risk panel
    updateNearbyFloodRisk(status);

    // Area Sensor Map — repaint pin colors incl. "Kamareddy Town" from the live reading
    updateMapPins({ waterLevel, flowRate, status, location });

    // Blockage alert: beep + red screen flash, repeats every cycle while active
    if (status === "danger") {
        document.body.classList.add("blockage-alert");
        playAlertBeep();
    } else {
        document.body.classList.remove("blockage-alert");
    }

    // Proactive chatbot alert — only fires once per transition into danger, not every cycle
    if (status === "danger" && lastStatus !== "danger" && typeof pushProactiveAlert === "function") {
        pushProactiveAlert({ waterLevel, flowRate, location });
    }

    // WhatsApp alert to subscribed numbers — same one-time-per-transition rule
    if (status === "danger" && lastStatus !== "danger" && typeof sendWhatsAppAlert === "function") {
        sendWhatsAppAlert({ waterLevel, flowRate, location });
    }

    // Email alert to subscribed addresses — same one-time-per-transition rule
    if (status === "danger" && lastStatus !== "danger" && typeof sendEmailAlert === "function") {
        sendEmailAlert({ waterLevel, flowRate, location });
    }

    // Voice alert (text-to-speech) — spoken once per transition into danger
    if (status === "danger" && lastStatus !== "danger" && typeof speakAlert === "function") {
        speakAlert(`Flood alert. Water level ${waterLevel} percent near ${location}. Possible blockage detected.`);
    }

    // Alert history log — records every transition into warning or danger for the Alerts & Analytics page
    if (status !== "normal" && status !== lastStatus && typeof logAlertEvent === "function") {
        logAlertEvent({ waterLevel, flowRate, location, status });
    }

    // Blockage confidence score — how strongly the signals agree this is a real blockage, not just rain
    if (typeof updateConfidenceScore === "function") {
        updateConfidenceScore(waterLevel, flowRate, status);
    }

    lastStatus = status;

    const reading = { waterLevel, flowRate, rainStatus, blockageStatus, location, status };
    generateAiAlert(reading);

    // Predictive flood forecast — short-term trend from recent water level history
    if (typeof updatePredictiveForecast === "function") {
        updatePredictiveForecast();
    }

    // Update chart history
    const timeLabel = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit", second: "2-digit" });
    history.labels.push(timeLabel);
    history.data.push(waterLevel);

    if (history.labels.length > MAX_POINTS) {
        history.labels.shift();
        history.data.shift();
    }

    if (historyChart) {
        historyChart.update();
    }
}

// ---------- Nearby Area Flood Risk + Area Sensor Map ----------
const nearbyAreas = [
    { name: "Ashok Nagar", distanceKm: 0.8 },
    { name: "Devunipally", distanceKm: 1.4 },
    { name: "Sadashivanagar", distanceKm: 2.1 },
    { name: "Lingampally", distanceKm: 3.0 }
];

// Keeps each area's own risk level so it doesn't jump wildly every 20s
let nearbyState = nearbyAreas.map(() => "normal");

// Full sensor data per place, shared by the Nearby list, the Area Map pins, and the place modal.
// Index 0 = "Kamareddy Town" (the main monitored drain), 1-4 = nearbyAreas in order.
let placeData = [
    { name: "Kamareddy Town (Main)", distanceKm: 0, waterLevel: 0, flowRate: 0, rainRate: 0, risk: "normal", location: "Kamareddy Town" },
    ...nearbyAreas.map(a => ({ name: a.name, distanceKm: a.distanceKm, waterLevel: 0, flowRate: 0, rainRate: 0, risk: "normal", location: a.name }))
];

function riskFromRoll(roll) {
    if (roll > 0.82) return "danger";
    if (roll > 0.55) return "warning";
    return "normal";
}

function waterLevelForRisk(risk) {
    if (risk === "danger") return 80 + Math.floor(Math.random() * 20);
    if (risk === "warning") return 50 + Math.floor(Math.random() * 30);
    return Math.floor(Math.random() * 50);
}

function updateNearbyFloodRisk(localStatus) {
    const list = document.getElementById("nearbyList");

    // Local danger/warning nudges nearby areas toward higher risk too,
    // since heavy rain / rising water usually affects a whole locality.
    const biasUp = localStatus === "danger" ? 0.35 : localStatus === "warning" ? 0.15 : 0;

    if (list) list.innerHTML = "";

    nearbyAreas.forEach((area, i) => {
        const risk = riskFromRoll(Math.random() + biasUp);
        nearbyState[i] = risk;

        const flowRate = Math.floor(Math.random() * 20);
        const rainRate = Math.floor(Math.random() * 15);
        const waterLevel = waterLevelForRisk(risk);

        // store for the map / modal
        placeData[i + 1].risk = risk;
        placeData[i + 1].flowRate = flowRate;
        placeData[i + 1].rainRate = rainRate;
        placeData[i + 1].waterLevel = waterLevel;

        if (!list) return;
        const label = risk === "danger" ? "⚠ Danger" : risk === "warning" ? "⚠ Watch" : "✅ Safe";

        const item = document.createElement("div");
        item.className = "nearby-item";
        item.innerHTML = `
            <div class="area-info">
                <span class="area-name">${area.name}</span>
                <span class="area-meta">${area.distanceKm} km away · Rain rate ${rainRate} mm/h · Flow ${flowRate} L/min</span>
            </div>
            <span class="status-badge ${risk}">${label}</span>
        `;
        list.appendChild(item);
    });
}

// Updates "Kamareddy Town" entry from the live dashboard reading, then repaints
// pin colors AND the on-map risk labels (Safe/Watch/Danger) for every place.
// Also saves the data to localStorage so place.html can show live details
// after navigating there.
function updateMapPins(reading) {
    placeData[0].waterLevel = parseInt(reading.waterLevel, 10) || 0;
    placeData[0].flowRate = parseInt(reading.flowRate, 10) || 0;
    placeData[0].rainRate = Math.floor(Math.random() * 15);
    placeData[0].risk = reading.status;
    placeData[0].location = reading.location || "Kamareddy Town";

    const riskLabel = { normal: "Safe", warning: "Watch", danger: "Danger" };

    placeData.forEach((p, i) => {
        const dot = document.getElementById(`pinDot${i}`);
        if (dot) {
            dot.classList.remove("normal", "warning", "danger");
            dot.classList.add(p.risk);
        }

        const riskText = document.getElementById(`pinRisk${i}`);
        if (riskText) {
            riskText.classList.remove("normal", "warning", "danger");
            riskText.classList.add(p.risk);
            riskText.innerText = riskLabel[p.risk] || "Safe";
        }
    });

    try {
        localStorage.setItem("drainPlaceData", JSON.stringify(placeData));
    } catch (err) {
        console.warn("Could not save place data to localStorage.", err);
    }
}

// ============================================================
// Blockage confidence score — % agreement between the signals
// ============================================================
function updateConfidenceScore(waterLevel, flowRate, status) {
    let confidence = 0;
    if (waterLevel > 50) confidence += Math.min(60, Math.round(((waterLevel - 50) / 50) * 60));
    if (flowRate < 8) confidence += Math.min(40, Math.round((8 - flowRate) * 5));
    confidence = Math.max(0, Math.min(100, confidence));

    const el = document.getElementById("confidenceScore");
    const bar = document.getElementById("confidenceBar");
    if (el) el.innerText = `${confidence}%`;
    if (bar) {
        bar.style.width = `${confidence}%`;
        bar.className = "confidence-fill " + status;
    }
}

// ============================================================
// Voice alert (Web Speech API text-to-speech)
// ============================================================
function speakAlert(text) {
    if (!("speechSynthesis" in window)) return;
    try {
        const utterance = new SpeechSynthesisUtterance(text);
        utterance.rate = 1;
        utterance.pitch = 1;
        window.speechSynthesis.cancel(); // stop any overlapping previous alert
        window.speechSynthesis.speak(utterance);
    } catch (err) {
        console.warn("Voice alert failed.", err);
    }
}

// ============================================================
// Predictive flood forecast — short-term trend from recent water level history
// ============================================================
function updatePredictiveForecast() {
    const el = document.getElementById("predictiveForecastText");
    if (!el) return;

    const data = history.data;
    if (data.length < 4) {
        el.innerText = "Gathering data — forecast will appear after a few readings.";
        return;
    }

    const recent = data.slice(-4);
    const trend = recent[recent.length - 1] - recent[0];
    const current = recent[recent.length - 1];

    if (trend > 15) {
        el.innerText = `📈 Rising fast (+${trend}% over recent readings). If this continues, danger level could be reached soon — keep watch.`;
    } else if (trend > 5) {
        el.innerText = `📈 Slowly rising (+${trend}% over recent readings). Risk is building gradually.`;
    } else if (trend < -10) {
        el.innerText = `📉 Falling (${trend}% over recent readings). Situation is improving.`;
    } else if (current > 70) {
        el.innerText = `⚠ Water level is high (${current}%) but holding steady — still worth monitoring closely.`;
    } else {
        el.innerText = `✅ Stable. No significant rise expected in the near term at the current rate.`;
    }
}

// ============================================================
// Alert history log — used by alerts.html (Alert History & Analytics)
// ============================================================
function logAlertEvent(reading) {
    const ALERT_LOG_KEY = "drainAlertHistory";
    let log = [];
    try {
        log = JSON.parse(localStorage.getItem(ALERT_LOG_KEY)) || [];
    } catch (err) {
        log = [];
    }

    log.push({
        time: new Date().toISOString(),
        location: reading.location,
        waterLevel: reading.waterLevel,
        flowRate: reading.flowRate,
        status: reading.status
    });

    // Keep the log from growing unbounded
    if (log.length > 300) log = log.slice(log.length - 300);

    try {
        localStorage.setItem(ALERT_LOG_KEY, JSON.stringify(log));
    } catch (err) {
        console.warn("Could not save alert history to localStorage.", err);
    }
}


function showToast(message) {
    const existing = document.getElementById("toastMsg");
    if (existing) existing.remove();

    const toast = document.createElement("div");
    toast.id = "toastMsg";
    toast.className = "toast";
    toast.innerText = message;
    document.body.appendChild(toast);

    setTimeout(() => toast.classList.add("show"), 10);
    setTimeout(() => {
        toast.classList.remove("show");
        setTimeout(() => toast.remove(), 300);
    }, 2200);
}

// ---------- Feature detail modal ----------
const featureModal = document.getElementById("featureModal");
const modalTitle = document.getElementById("modalTitle");
const modalDesc = document.getElementById("modalDesc");
const modalClose = document.getElementById("modalClose");

document.querySelectorAll(".feature-box").forEach(box => {
    box.addEventListener("click", () => {
        modalTitle.innerText = box.dataset.title;
        modalDesc.innerText = box.dataset.desc;
        featureModal.classList.remove("hidden");
        showToast(`Showing details: ${box.dataset.title}`);
    });
});

modalClose.addEventListener("click", () => featureModal.classList.add("hidden"));
featureModal.addEventListener("click", (e) => {
    if (e.target === featureModal) featureModal.classList.add("hidden");
});

// ---------- Dark mode toggle ----------
const themeToggle = document.getElementById("themeToggle");

function applyStoredTheme() {
    const saved = localStorage.getItem("drainDashboardTheme");
    if (saved === "dark") {
        document.body.classList.add("dark");
        themeToggle.innerText = "☀️";
    }
}

themeToggle.addEventListener("click", () => {
    document.body.classList.toggle("dark");
    const isDark = document.body.classList.contains("dark");
    themeToggle.innerText = isDark ? "☀️" : "🌙";
    localStorage.setItem("drainDashboardTheme", isDark ? "dark" : "light");
    showToast(isDark ? "Dark mode turned ON" : "Dark mode turned OFF");
});

applyStoredTheme();

// ============================================================
// Multi-language support (English / Telugu / Hindi)
// Translates the key static UI labels marked with [data-i18n].
// ============================================================
const TRANSLATIONS = {
    en: {
        "header.title": "Smart Drain Blockage Locator & Flood Alert System",
        "header.subtitle": "Detect • Identify • Alert • Prevent Flooding",
        "nav.dashboard": "Dashboard",
        "nav.features": "Features",
        "nav.sensorMap": "Sensor Map",
        "nav.areaMap": "Area Map",
        "nav.alerts": "Alert History",
        "nav.report": "Report",
        "nav.team": "Team",
        "h.systemStatus": "System Status",
        "h.waterHistory": "Water Level History",
        "h.nearbyRisk": "Nearby Area Flood Risk",
        "h.whatsapp": "📱 WhatsApp Blockage Alerts",
        "h.email": "📧 Email Alerts",
        "h.export": "📄 Export Report",
        "h.sensorPlacement": "Sensor Placement Map",
        "h.areaSensorMap": "Area Sensor Map",
        "h.projectBy": "Project By"
    },
    te: {
        "header.title": "స్మార్ట్ డ్రైన్ బ్లాకేజ్ లొకేటర్ & వరద హెచ్చరిక వ్యవస్థ",
        "header.subtitle": "గుర్తించు • నిర్ధారించు • హెచ్చరించు • వరదను నివారించు",
        "nav.dashboard": "డాష్‌బోర్డ్",
        "nav.features": "ఫీచర్లు",
        "nav.sensorMap": "సెన్సార్ మ్యాప్",
        "nav.areaMap": "ఏరియా మ్యాప్",
        "nav.alerts": "అలర్ట్ చరిత్ర",
        "nav.report": "రిపోర్ట్",
        "nav.team": "టీమ్",
        "h.systemStatus": "సిస్టమ్ స్థితి",
        "h.waterHistory": "నీటి మట్టం చరిత్ర",
        "h.nearbyRisk": "సమీప ప్రాంత వరద ప్రమాదం",
        "h.whatsapp": "📱 వాట్సాప్ బ్లాకేజ్ హెచ్చరికలు",
        "h.email": "📧 ఇమెయిల్ హెచ్చరికలు",
        "h.export": "📄 రిపోర్ట్ ఎగుమతి",
        "h.sensorPlacement": "సెన్సార్ అమరిక మ్యాప్",
        "h.areaSensorMap": "ఏరియా సెన్సార్ మ్యాప్",
        "h.projectBy": "ప్రాజెక్ట్ రూపకర్తలు"
    },
    hi: {
        "header.title": "स्मार्ट ड्रेन ब्लॉकेज लोकेटर और बाढ़ चेतावनी प्रणाली",
        "header.subtitle": "पहचानें • सत्यापित करें • चेतावनी दें • बाढ़ रोकें",
        "nav.dashboard": "डैशबोर्ड",
        "nav.features": "विशेषताएं",
        "nav.sensorMap": "सेंसर मानचित्र",
        "nav.areaMap": "क्षेत्र मानचित्र",
        "nav.alerts": "अलर्ट इतिहास",
        "nav.report": "रिपोर्ट करें",
        "nav.team": "टीम",
        "h.systemStatus": "सिस्टम स्थिति",
        "h.waterHistory": "जल स्तर इतिहास",
        "h.nearbyRisk": "आस-पास के क्षेत्र में बाढ़ जोखिम",
        "h.whatsapp": "📱 व्हाट्सएप ब्लॉकेज अलर्ट",
        "h.email": "📧 ईमेल अलर्ट",
        "h.export": "📄 रिपोर्ट निर्यात करें",
        "h.sensorPlacement": "सेंसर प्लेसमेंट मानचित्र",
        "h.areaSensorMap": "क्षेत्र सेंसर मानचित्र",
        "h.projectBy": "प्रोजेक्ट टीम"
    }
};

const LANG_ORDER = ["en", "te", "hi"];
const LANG_LABELS = { en: "🌐 EN", te: "🌐 తె", hi: "🌐 हि" };

function applyLanguage(lang) {
    const dict = TRANSLATIONS[lang] || TRANSLATIONS.en;
    document.querySelectorAll("[data-i18n]").forEach((el) => {
        const key = el.getAttribute("data-i18n");
        if (dict[key]) el.innerText = dict[key];
    });
    const btn = document.getElementById("langToggle");
    if (btn) btn.innerText = LANG_LABELS[lang];
    try {
        localStorage.setItem("drainLanguage", lang);
    } catch (err) { /* ignore */ }
}

const langToggle = document.getElementById("langToggle");
let currentLangIndex = 0;
try {
    const saved = localStorage.getItem("drainLanguage");
    if (saved && LANG_ORDER.includes(saved)) currentLangIndex = LANG_ORDER.indexOf(saved);
} catch (err) { /* ignore */ }

if (langToggle) {
    applyLanguage(LANG_ORDER[currentLangIndex]);
    langToggle.addEventListener("click", () => {
        currentLangIndex = (currentLangIndex + 1) % LANG_ORDER.length;
        applyLanguage(LANG_ORDER[currentLangIndex]);
        showToast(`Language: ${LANG_ORDER[currentLangIndex].toUpperCase()}`);
    });
}

// ============================================================
// Simulate Test Alert — instantly triggers a full danger-alert cycle
// (chat, WhatsApp, email, voice, alert-history log) without waiting
// for a random reading to cross the danger threshold. Useful for demos
// and for checking that alerts.html is receiving data correctly.
// ============================================================
function simulateTestAlert() {
    const waterLevel = 95;
    const flowRate = 1;
    const location = "Between Sensor 2 & Sensor 3, Kamareddy Town";
    const status = "danger";

    lastStatus = "normal"; // force downstream functions to treat this as a fresh transition

    logAlertEvent({ waterLevel, flowRate, location, status });
    updateConfidenceScore(waterLevel, flowRate, status);
    speakAlert(`Test flood alert. Water level ${waterLevel} percent near ${location}.`);

    if (typeof pushProactiveAlert === "function") pushProactiveAlert({ waterLevel, flowRate, location });
    if (typeof sendWhatsAppAlert === "function") sendWhatsAppAlert({ waterLevel, flowRate, location });
    if (typeof sendEmailAlert === "function") sendEmailAlert({ waterLevel, flowRate, location });

    lastStatus = status;

    if (typeof updateBlockagePhoto === "function") updateBlockagePhoto();

    showToast("🧪 Test alert logged — check the Alert History page");
}

const simulateAlertBtn = document.getElementById("simulateAlertBtn");
if (simulateAlertBtn) simulateAlertBtn.addEventListener("click", simulateTestAlert);

// ============================================================
// Blockage Camera — fetches the latest photo uploaded by an ESP32-CAM
// module. Falls back cleanly to the placeholder if no backend/camera
// is connected, so the dashboard never looks broken without one.
// ============================================================
async function updateBlockagePhoto() {
    const img = document.getElementById("blockagePhoto");
    const placeholder = document.getElementById("cameraPlaceholder");
    const timestampEl = document.getElementById("cameraTimestamp");
    if (!img || !placeholder) return;

    try {
        const res = await fetch("http://localhost:3000/api/latest-photo");
        if (!res.ok) throw new Error("No photo available yet");

        const data = await res.json();
        if (!data.url) throw new Error("No photo uploaded yet");

        img.src = `http://localhost:3000${data.url}?t=${Date.now()}`; // cache-bust so new captures always show
        img.classList.remove("hidden");
        placeholder.classList.add("hidden");
        if (timestampEl) timestampEl.innerText = `Captured: ${new Date(data.time).toLocaleString()}`;

    } catch (err) {
        // No backend running, or no photo uploaded yet — show the placeholder, this is expected in demo mode
        img.classList.add("hidden");
        placeholder.classList.remove("hidden");
        if (timestampEl) timestampEl.innerText = "";
    }
}

// Check for a new photo on every dashboard refresh, and immediately after a simulated/real alert
setInterval(updateBlockagePhoto, 20000);
updateBlockagePhoto();

// ---------- Boot ----------
updateDashboard();
setInterval(updateDashboard, 20000); // refresh every 20 seconds

document.getElementById("year").innerText = new Date().getFullYear();

// PWA: register service worker so the app is installable
if ("serviceWorker" in navigator) {
    window.addEventListener("load", () => {
        navigator.serviceWorker.register("service-worker.js").catch((err) => {
            console.warn("Service worker registration failed (this is fine over file:// or non-https).", err);
        });
    });
}

// Diagnostic: confirm chatbot.js actually loaded and wired up the chat button.
// If it didn't (missing file, wrong filename, 404), show a clear on-page warning
// instead of the chat button just silently doing nothing when clicked.
setTimeout(() => {
    if (typeof sendChatMessage !== "function") {
        console.error(
            "chatbot.js did not load correctly — the chat button won't respond. " +
            "Make sure chatbot.js is in the SAME FOLDER as index.html, named exactly 'chatbot.js', " +
            "and that index.html has <script src=\"chatbot.js\"></script> after script.js."
        );
        const toggle = document.getElementById("chatToggle");
        if (toggle) {
            toggle.title = "⚠ chatbot.js failed to load — check it's in the same folder as index.html";
            toggle.style.filter = "grayscale(1)";
        }
    }
}, 1500);