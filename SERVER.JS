// ============================================================
// Smart Drain Blockage Locator — AI Alert Backend
// Generates a plain-English alert summary from sensor readings
// using the Anthropic API. Run this alongside your dashboard.
//
// Setup:
//   1. npm install express cors dotenv @anthropic-ai/sdk
//   2. Create a .env file with: ANTHROPIC_API_KEY=sk-ant-...
//   3. node server.js
//   4. Dashboard fetches http://localhost:3000/api/alert
// ============================================================

import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';
import Anthropic from '@anthropic-ai/sdk';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SUBSCRIBERS_FILE = path.join(__dirname, 'subscribers.json');
const EMAIL_SUBSCRIBERS_FILE = path.join(__dirname, 'email-subscribers.json');
const UPLOADS_DIR = path.join(__dirname, 'uploads');
const LATEST_PHOTO_PATH = path.join(UPLOADS_DIR, 'latest.jpg');

if (!fs.existsSync(UPLOADS_DIR)) {
    fs.mkdirSync(UPLOADS_DIR);
}

const app = express();
app.use(cors());
app.use(express.json({ limit: '5mb' })); // base64 photos from the ESP32-CAM need more than the 100kb default
app.use('/uploads', express.static(UPLOADS_DIR));

const client = new Anthropic({
    apiKey: process.env.ANTHROPIC_API_KEY,
});

// ---------- Email alert setup (Nodemailer) ----------
// Runs in "demo mode" (logs to console instead of sending) until you add
// EMAIL_USER and EMAIL_PASS (an app password) to .env and run: npm install nodemailer
// See README.md for the full Gmail app-password setup steps.

function loadEmailSubscribers() {
    try {
        return JSON.parse(fs.readFileSync(EMAIL_SUBSCRIBERS_FILE, 'utf-8'));
    } catch {
        return [];
    }
}

function saveEmailSubscribers(list) {
    fs.writeFileSync(EMAIL_SUBSCRIBERS_FILE, JSON.stringify(list, null, 2));
}

let emailSubscribers = loadEmailSubscribers();

const EMAIL_USER = process.env.EMAIL_USER;
const EMAIL_PASS = process.env.EMAIL_PASS;

let mailTransporter = null;

if (EMAIL_USER && EMAIL_PASS) {
    try {
        const { default: nodemailer } = await import('nodemailer');
        mailTransporter = nodemailer.createTransport({
            service: 'gmail',
            auth: { user: EMAIL_USER, pass: EMAIL_PASS }
        });
        console.log('Email alert integration enabled.');
    } catch (err) {
        console.warn('nodemailer package not installed — run "npm install nodemailer". Falling back to demo mode.');
    }
} else {
    console.log('EMAIL_USER / EMAIL_PASS not set — email alerts will run in demo mode (logged to console only).');
}

// ---------- WhatsApp alert setup (Twilio) ----------
// Runs in "demo mode" (logs to console instead of sending) until you add
// TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN, and TWILIO_WHATSAPP_FROM to .env
// and run: npm install twilio
// See README.md for the full Twilio WhatsApp sandbox setup steps.

function loadSubscribers() {
    try {
        return JSON.parse(fs.readFileSync(SUBSCRIBERS_FILE, 'utf-8'));
    } catch {
        return [];
    }
}

function saveSubscribers(list) {
    fs.writeFileSync(SUBSCRIBERS_FILE, JSON.stringify(list, null, 2));
}

let subscribers = loadSubscribers();

const TWILIO_SID = process.env.TWILIO_ACCOUNT_SID;
const TWILIO_AUTH = process.env.TWILIO_AUTH_TOKEN;
const TWILIO_WHATSAPP_FROM = process.env.TWILIO_WHATSAPP_FROM; // e.g. 'whatsapp:+14155238886'

let twilioClient = null;

if (TWILIO_SID && TWILIO_AUTH) {
    try {
        const { default: twilio } = await import('twilio');
        twilioClient = twilio(TWILIO_SID, TWILIO_AUTH);
        console.log('Twilio WhatsApp integration enabled.');
    } catch (err) {
        console.warn('Twilio package not installed — run "npm install twilio". Falling back to demo mode.');
    }
} else {
    console.log('TWILIO_ACCOUNT_SID / TWILIO_AUTH_TOKEN not set — WhatsApp alerts will run in demo mode (logged to console only).');
}

app.post('/api/alert', async (req, res) => {
    const { waterLevel, flowRate, rainStatus, blockageStatus, location, status } = req.body;

    try {
        const response = await client.messages.create({
            model: "claude-sonnet-5",
            max_tokens: 100,
            messages: [{
                role: "user",
                content: `You are generating a one-sentence alert summary for a drain
monitoring dashboard. Be concise and practical, no more than 25 words.

Sensor reading:
- Water level: ${waterLevel}%
- Flow rate: ${flowRate} L/min
- Rain status: ${rainStatus}
- Blockage: ${blockageStatus}
- Location: ${location}
- Overall status: ${status}

Write the alert summary now, no preamble.`
            }]
        });

        const message = response.content
            .filter(block => block.type === "text")
            .map(block => block.text)
            .join(" ")
            .trim();

        res.json({ message });

    } catch (err) {
        console.error("Anthropic API error:", err);
        res.status(500).json({ error: "Failed to generate alert" });
    }
});

app.post('/api/chat', async (req, res) => {
    const { history, reading } = req.body;

    const systemPrompt = `You are the "Drain Assistant" chatbot embedded in a Smart Drain
Blockage Locator & Flood Alert System dashboard. You help the user understand drainage,
flooding risk, sensor readings, and what action to take. Keep answers short (2-4 sentences),
practical, and friendly. If asked about the current system state, use this live reading:

- Water level: ${reading?.waterLevel}%
- Flow rate: ${reading?.flowRate} L/min
- Rain status: ${reading?.rainStatus}
- Blockage: ${reading?.blockageStatus}
- Location: ${reading?.location}
- Overall status: ${reading?.status}

If asked something unrelated to drainage/flooding/the system, politely redirect back
to what you can help with.`;

    try {
        const response = await client.messages.create({
            model: "claude-sonnet-5",
            max_tokens: 250,
            system: systemPrompt,
            messages: (history || []).map(m => ({ role: m.role, content: m.content }))
        });

        const reply = response.content
            .filter(block => block.type === "text")
            .map(block => block.text)
            .join(" ")
            .trim();

        res.json({ reply });

    } catch (err) {
        console.error("Anthropic API error (chat):", err);
        res.status(500).json({ error: "Failed to generate reply" });
    }
});

// ---------- WhatsApp subscription + alert endpoints ----------

app.post('/api/subscribe', (req, res) => {
    const { number } = req.body;

    if (!number || typeof number !== 'string') {
        return res.status(400).json({ error: 'Missing or invalid "number"' });
    }

    if (!subscribers.includes(number)) {
        subscribers.push(number);
        saveSubscribers(subscribers);
        console.log(`New WhatsApp subscriber: ${number}`);
    }

    res.json({ ok: true, count: subscribers.length });
});

app.post('/api/whatsapp-alert', async (req, res) => {
    const { numbers, message } = req.body;
    const targets = (numbers && numbers.length ? numbers : subscribers);

    if (!message) {
        return res.status(400).json({ error: 'Missing "message"' });
    }

    if (targets.length === 0) {
        return res.json({ demo: false, sent: 0, total: 0, note: 'No subscribers to notify' });
    }

    // Demo mode: no Twilio credentials configured yet
    if (!twilioClient || !TWILIO_WHATSAPP_FROM) {
        console.log(`[DEMO] Would send WhatsApp message to ${targets.join(', ')}:\n${message}`);
        return res.json({ demo: true, sent: 0, total: targets.length });
    }

    try {
        const results = await Promise.allSettled(
            targets.map((number) =>
                twilioClient.messages.create({
                    from: TWILIO_WHATSAPP_FROM,
                    to: `whatsapp:${number}`,
                    body: message
                })
            )
        );

        const sent = results.filter((r) => r.status === 'fulfilled').length;
        const failed = results.length - sent;

        if (failed > 0) {
            console.warn(`${failed} WhatsApp message(s) failed to send.`);
        }

        res.json({ demo: false, sent, total: targets.length });

    } catch (err) {
        console.error('Twilio WhatsApp error:', err);
        res.status(500).json({ error: 'Failed to send WhatsApp alert' });
    }
});

// ---------- Email subscription + alert endpoints ----------

app.post('/api/subscribe-email', (req, res) => {
    const { email } = req.body;

    if (!email || typeof email !== 'string') {
        return res.status(400).json({ error: 'Missing or invalid "email"' });
    }

    if (!emailSubscribers.includes(email)) {
        emailSubscribers.push(email);
        saveEmailSubscribers(emailSubscribers);
        console.log(`New email subscriber: ${email}`);
    }

    res.json({ ok: true, count: emailSubscribers.length });
});

app.post('/api/email-alert', async (req, res) => {
    const { emails, subject, message } = req.body;
    const targets = (emails && emails.length ? emails : emailSubscribers);

    if (!message) {
        return res.status(400).json({ error: 'Missing "message"' });
    }

    if (targets.length === 0) {
        return res.json({ demo: false, sent: 0, total: 0, note: 'No subscribers to notify' });
    }

    // Demo mode: no email credentials configured yet
    if (!mailTransporter) {
        console.log(`[DEMO] Would email ${targets.join(', ')}:\nSubject: ${subject}\n${message}`);
        return res.json({ demo: true, sent: 0, total: targets.length });
    }

    try {
        const results = await Promise.allSettled(
            targets.map((email) =>
                mailTransporter.sendMail({
                    from: EMAIL_USER,
                    to: email,
                    subject: subject || 'Blockage / Flood Alert',
                    text: message
                })
            )
        );

        const sent = results.filter((r) => r.status === 'fulfilled').length;
        const failed = results.length - sent;

        if (failed > 0) {
            console.warn(`${failed} email(s) failed to send.`);
        }

        res.json({ demo: false, sent, total: targets.length });

    } catch (err) {
        console.error('Email send error:', err);
        res.status(500).json({ error: 'Failed to send email alert' });
    }
});

// ---------- Blockage camera endpoints ----------
// An ESP32-CAM (or any device) POSTs a photo here when a blockage is
// detected. It's stored as uploads/latest.jpg and served statically,
// so the dashboard's camera card can always fetch the newest capture.

app.post('/api/camera-upload', (req, res) => {
    const { image } = req.body;

    if (!image || typeof image !== 'string') {
        return res.status(400).json({ error: 'Missing "image" (base64-encoded JPEG string)' });
    }

    try {
        // Accept either a raw base64 string or a full data URL (data:image/jpeg;base64,...)
        const base64Data = image.includes(',') ? image.split(',')[1] : image;
        const buffer = Buffer.from(base64Data, 'base64');

        fs.writeFileSync(LATEST_PHOTO_PATH, buffer);
        console.log(`New blockage photo received (${buffer.length} bytes)`);

        res.json({ ok: true, url: '/uploads/latest.jpg' });
    } catch (err) {
        console.error('Failed to save uploaded photo:', err);
        res.status(500).json({ error: 'Failed to save photo' });
    }
});

app.get('/api/latest-photo', (req, res) => {
    if (!fs.existsSync(LATEST_PHOTO_PATH)) {
        return res.status(404).json({ error: 'No photo uploaded yet' });
    }

    const stats = fs.statSync(LATEST_PHOTO_PATH);
    res.json({ url: '/uploads/latest.jpg', time: stats.mtime.toISOString() });
});

const PORT = 3000;
app.listen(PORT, () => {
    console.log(`AI alert backend running at http://localhost:${PORT}`);
});