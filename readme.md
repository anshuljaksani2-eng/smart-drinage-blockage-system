# Smart Drain Blockage Locator & Flood Alert System

## Frontend (dashboard)
Files: `index.html`, `place.html`, `alerts.html`, `report.html`, `style.css`, `script.js`, `chatbot.js`, `server.js`, `package.json`, `manifest.json`, `icon.svg`, `service-worker.js`

Just open `index.html` with Live Server (or any static server) — no build step needed.

Includes:
- Status badge (normal / caution / danger) with pulsing dot
- Animated gradient water-level progress bar
- Stat tiles for flow rate, rain, blockage, location
- Full-width red alert banner when status = danger
- Short audio beep when status transitions into danger
- Live water-level history chart (Chart.js)
- Sensor placement diagram that highlights the affected sensors
- Features section explaining the sensor types
- Dark mode toggle (bottom-right button, saved in localStorage)
- AI-generated one-line alert summary (see backend below)

## Backend (AI alert summaries)
Files: `server.js`, `package.json`

The dashboard tries to call `http://localhost:3000/api/alert` to get an
AI-written summary of the current reading. If the backend isn't running,
it automatically falls back to a built-in template message — so the
dashboard works fine even without the backend.

Setup:
```bash
npm install
```

Create a `.env` file in the same folder (get your key from console.anthropic.com):
```
ANTHROPIC_API_KEY=sk-ant-your-key-here
```

Run it:
```bash
npm start
```

Then open the dashboard as usual — the "AI Alert Summary" box will start
showing real Claude-generated messages instead of the fallback template.

## WhatsApp blockage alerts (Twilio)

Anyone can subscribe a phone number on the dashboard ("📱 WhatsApp Blockage
Alerts" card). When the system detects a blockage/flood-risk (status goes to
danger), it tries to send those numbers a WhatsApp message via your backend.

**Without any setup**, this still works in demo mode: the dashboard shows a
toast telling you what *would* have been sent, and the backend logs it to
the console — so you can demo the feature with zero Twilio account needed.

**To actually send real WhatsApp messages:**

1. Install the Twilio SDK (already listed in `package.json`):
   ```bash
   npm install
   ```
2. Create a free Twilio account at [twilio.com](https://www.twilio.com) and
   go to the [WhatsApp Sandbox](https://console.twilio.com/us1/develop/sms/try-it-out/whatsapp-learn)
   in the console.
3. From your own WhatsApp, send the `join <your-sandbox-code>` message shown
   there to the Twilio sandbox number — this opts your number in to receive
   sandbox messages (each recipient number needs to do this once).
4. Add these to your `.env` file, alongside your Anthropic key:
   ```
   TWILIO_ACCOUNT_SID=ACxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
   TWILIO_AUTH_TOKEN=your_auth_token_here
   TWILIO_WHATSAPP_FROM=whatsapp:+14155238886
   ```
   (`TWILIO_WHATSAPP_FROM` is the sandbox number shown on that same page —
   it's the same for everyone using the sandbox.)
5. Restart the backend:
   ```bash
   npm start
   ```
   You should see `Twilio WhatsApp integration enabled.` in the console.

Subscribed numbers are saved to `subscribers.json` (created automatically)
so they persist across backend restarts. For production use beyond the free
sandbox, you'd apply for a Twilio WhatsApp Business sender instead.

## Email blockage alerts (Nodemailer)

Same idea as WhatsApp, but by email. Works in demo mode out of the box
(logs what would be sent), or send real emails via Gmail:

1. `npm install` (nodemailer is already in `package.json`)
2. Turn on 2-Step Verification on the Gmail account you want to send from,
   then create an **App Password** at
   [myaccount.google.com/apppasswords](https://myaccount.google.com/apppasswords).
3. Add to `.env`:
   ```
   EMAIL_USER=youraddress@gmail.com
   EMAIL_PASS=your_16_character_app_password
   ```
4. Restart the backend (`npm start`) — you should see
   `Email alert integration enabled.`

Subscribed emails are saved to `email-subscribers.json`.

## Blockage camera (ESP32-CAM)

The dashboard's "📷 Blockage Camera" card shows the latest photo captured by
an ESP32-CAM module. Works in demo mode with zero setup (shows a clean
placeholder until a real photo arrives).

**To connect a real ESP32-CAM:**

1. Wire up an ESP32-CAM module (with OV2640 camera) and flash it with code
   that captures a JPEG and POSTs it to your backend as base64 JSON:

   ```cpp
   // Simplified sketch outline — capture + upload on blockage detection
   #include <WiFi.h>
   #include <HTTPClient.h>
   #include <base64.h>
   #include "esp_camera.h"

   void uploadPhoto() {
     camera_fb_t *fb = esp_camera_fb_get();
     if (!fb) return;

     String imageBase64 = base64::encode(fb->buf, fb->len);
     esp_camera_fb_return(fb);

     HTTPClient http;
     http.begin("http://<your-backend-ip>:3000/api/camera-upload");
     http.addHeader("Content-Type", "application/json");
     String body = "{\"image\":\"" + imageBase64 + "\"}";
     http.POST(body);
     http.end();
   }
   ```

   Call `uploadPhoto()` whenever your blockage condition is met (e.g. when
   the ultrasonic sensor crosses the danger threshold).

2. Make sure the ESP32-CAM and the computer running `server.js` are on the
   same network, and replace `<your-backend-ip>` with that computer's local
   IP address (not `localhost` — the camera is a separate device).

3. That's it — the dashboard checks `/api/latest-photo` automatically every
   20 seconds and displays whatever the camera most recently uploaded.

Uploaded photos are saved to a `uploads/` folder (created automatically)
as `latest.jpg`, and served at `http://localhost:3000/uploads/latest.jpg`.

## Next steps
- Swap the `Math.random()` demo values in `script.js` for real fetch/WebSocket
  calls to your ESP32 once it's wired up.
- Add real coordinates/labels to the sensor diagram if you have more than 3 sensors.