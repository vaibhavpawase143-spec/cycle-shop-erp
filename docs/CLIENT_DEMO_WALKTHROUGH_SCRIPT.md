# CyclePro ERP — Client Demo Walkthrough Script & Shot List (MR Default + EN Toggle)

- **Target App:** CyclePro ERP (`http://140.245.24.81`)
- **Default Language:** Marathi (`मराठी / MR`) with instant toggle to English (`EN`)
- **Demo Data Policy:** Synthetic demo shop only (`Demo Cycle Mart`, dummy customer names, zero real PII/credentials)
- **Support Contacts (Mobile Only):** `+91 96993 53648` | `+91 96042 31760` | `+91 76660 84107`

---

## Scene 1 (0:00–0:25): Demo Trial Start & Instant Marathi/English Switch
- **Screen Action:** Open `/register`, enter Owner Full Name, verify Email OTP (or click **Start 7-Day Free Trial**), land on Dashboard (`Demo Cycle Mart`), and show the top-bar `मराठी / EN` language toggle.
- **On-Screen Callout:** `७ दिवसांचा मोफत ट्रायल — झटपट सेटअप | 7-Day Free Trial`
- **Voiceover (MR Default):**
  "नमस्कार! CyclePro ERP मध्ये तुमचे स्वागत आहे. अवघ्या काही सेकंदांत Email OTP द्वारे ७ दिवसांचा मोफत ट्रायल सुरू करून तुम्ही संपूर्ण सायकल शोरूम सिस्टीम वापरून पाहू शकता."
- **Voiceover (EN Toggle):**
  "Welcome to CyclePro ERP. Start a 7-day free trial in seconds with Email OTP verification and explore the complete bicycle & e-cycle showroom workflow immediately."

---

## Scene 2 (0:25–0:55): Scanner-Free POS Billing + A4 / 80mm Thermal Print
- **Screen Action:** Press `F2` / open POS Billing (`/sales/new`), switch `Retail (RET)` / `Wholesale (WHO)`, select a cycle or e-cycle directly from the live stock dropdown (no barcode scanner needed), apply payment split, click **Save & Print**, and preview both **A4** and **80mm Thermal** single-page layouts.
- **On-Screen Callout:** `स्कॅनरशिवाय वेगवान बिलिंग + A4 / 80mm थर्मल प्रिंट`
- **Voiceover (MR Default):**
  "बारकोड स्कॅनर नसेल तरी काळजी नाही! POS बिलिंगमध्ये थेट मॉडेल आणि फ्रेम नंबर किंवा बल्क स्टॉक निवडून Retail आणि Wholesale बिल बनवा आणि १-पेज A4 किंवा 80mm थर्मल प्रिंट काढा."
- **Voiceover (EN Toggle):**
  "No barcode scanner required — pick models, frame numbers, or bulk stock directly in POS Billing for Retail or Wholesale, then print a clean single-page A4 or 80mm thermal invoice."

---

## Scene 3 (0:55–1:20): Shop Owner Sidebar Visibility Customization
- **Screen Action:** Open `Settings` -> **Sidebar Visibility** (`/settings`), hide optional modules (e.g., Quotations / Expenses), save preferences, and show the simplified left sidebar while keeping Dashboard, Settings, and Staff/Role controls accessible; click **Reset to default** to restore.
- **On-Screen Callout:** `दुकानानुसार साईडबार कस्टमायझेशन | Custom Shop Sidebar`
- **Voiceover (MR Default):**
  "दुकान मालक आपल्या गरजेनुसार डाव्या बाजूच्या मेन्यूमधील नको असलेले पर्याय लपवू शकतात, जेणेकरून बिलिंग आणि स्टॉक स्क्रीन एकदम स्वच्छ आणि सोपी राहते."
- **Voiceover (EN Toggle):**
  "Shop owners can hide unused sidebar items from Settings to keep daily operations clutter-free, while Dashboard, Settings, and Role controls always stay safely accessible."

---

## Scene 4 (1:20–1:45): Backup Email Link & Silent Auto-Upload on Reconnect
- **Screen Action:** Open `Security & Backup` (`/security`), link the owner's backup email in the unified **Backup Email & Vault Sync** card, show the **Drive Webhook: Active** / Vault Sync status badge, and demonstrate automatic silent queue flush when internet reconnects.
- **On-Screen Callout:** `एन्क्रिप्टेड ऑटो-बॅकअप आणि ऑनलाइन होताच सुरक्षित सिंक`
- **Voiceover (MR Default):**
  "फक्त एकदा तुमचा बॅकअप ईमेल लिंक करा. ऑफलाइन असतानाही बॅकअप सुरक्षित साठवला जातो आणि इंटरनेट सुरू होताच कोणतीही वेगळी पायरी न करता आपोआप एन्क्रिप्टेड सिंक होतो."
- **Voiceover (EN Toggle):**
  "Link your backup email once. Even if you work offline, encrypted backups are queued safely and uploaded automatically with first priority as soon as internet reconnects."

---

## Scene 5 (1:45–2:10): Selective Clean DB (With Mandatory Pre-Clean Backup)
- **Screen Action:** On `Security & Backup` (`/security`), open **Selective Clean DB**, tick only `Customers` (leaving Stock & Masters intact), enter owner password + `CLEAN`, and show the automatic pre-clean encrypted backup log created before cleanup.
- **On-Screen Callout:** `सिलेक्टिव्ह डेटा क्लीन + प्री-क्लीन ऑटो बॅकअप सुरक्षा`
- **Voiceover (MR Default):**
  "ट्रायलनंतर निवडक डेटा साफ करायचा असल्यास, Selective Clean DB मधून फक्त हवी ती माहिती निवडा. डेटा साफ करण्यापूर्वी सिस्टीम आपोआप एक सुरक्षित बॅकअप तयार करते."
- **Voiceover (EN Toggle):**
  "Need to clear only specific test records? Choose exact categories in Selective Clean DB — CyclePro automatically creates a mandatory encrypted pre-clean backup before deleting a single row."

---

## Scene 6 (2:10–2:35): Restore Wizard & Support CTA
- **Screen Action:** Open **Restore Wizard** (`/security`), select the pre-clean backup, preview table counts (`Customers: 1`), click **Confirm Restore**, and verify the restored record. End on Help & Support card showing the 3 mobile numbers.
- **On-Screen Callout:** `१-क्लिक रिस्टोअर विझार्ड | कॉल / WhatsApp: +91 96993 53648 · +91 96042 31760 · +91 76660 84107`
- **Voiceover (MR Default):**
  "चुकून डेटा डिलीट झाला तरी Restore Wizard मधून प्रीव्ह्यू पाहून तुमचा संपूर्ण डेटा पुन्हा परत आणता येतो. अधिक माहिती किंवा डेमोसाठी +91 96993 53648, +91 96042 31760 किंवा +91 76660 84107 वर संपर्क साधा!"
- **Voiceover (EN Toggle):**
  "With the Restore Wizard, preview and recover any backed-up module cleanly in seconds. Call or WhatsApp +91 96993 53648, +91 96042 31760, or +91 76660 84107 to activate your shop today!"
