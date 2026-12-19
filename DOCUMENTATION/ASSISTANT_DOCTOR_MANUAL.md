# Assistant Doctor Manual
## Ob/Gyn Clinic Management System — Triage Module

---

## 1. Introduction

Welcome to the **Assistant Doctor (Triage) Module**. Your role in the clinic workflow is critical — you prepare patients before they see the main doctor by collecting vital signs and medical history.

**Your workflow position:**
```
Reception Check-In → ★ YOUR ROLE (Triage) ★ → Main Doctor Consultation
```

**Login:**
- URL: `http://[server-ip]:3000` (open in any browser)
- Username: your assigned username (`assistant_doctor` role)
- Password: provided by clinic admin
- After login you are automatically directed to the **Triage / Initial Exam Queue**

> **Latest v2.0 Notes:**
> - **Initial Examination Notes / Other Comments (`triage_notes`):** Always visible directly on the triage form (no need to expand Medical History) and automatically forwarded to the doctor header and printed prescriptions.
> - **Age / Date of Birth:** Recorded during initial examination (reception registers patients without age/DOB).
> - **Blood Group & Lab Validation:** Lab test names are automatically canonicalized; `Blood Group` must be one of `A+`, `A-`, `B+`, `B-`, `AB+`, `AB-`, `O+`, `O-`.
> - **Exclusive Triage Lock:** Opening a visit acquires an exclusive lock lease so two team members cannot overwrite each other's changes simultaneously.
> - **Attachments:** Upload JPG, PNG, WEBP, BMP, TIFF, or PDF files up to **20 MB** (verified by file signature); the file picker automatically clears after each successful upload.

---

## 2. The Triage Queue

The **Triage Queue** is your main screen. It shows all patients who have been checked in by reception and are waiting for triage.

### Queue Display
Each patient card shows:
| Field | Description |
|-------|-------------|
| Queue # | Priority order (FIFO — first checked in, first triaged) |
| Patient Name | Full name |
| Patient Code | Unique ID (e.g. PT-20261008-4521) |
| Visit Type | New Consultation / Follow-up / Pregnancy Check / Ultrasound Only |
| Age | Patient's age |
| Check-in Time | When they arrived |
| Status | Checked In or In Triage |

### Auto-Refresh
The queue refreshes automatically every **20 seconds**. You can also manually refresh using the **↻ Refresh** button.

---

## 3. Starting Triage for a Patient

1. **Click on any patient card** in the queue to open the triage form
2. The form pre-fills any previously saved data
3. Fill in all available fields (more is better)
4. **Save Draft** at any time — your progress is preserved
5. When complete, click **✓ Ready for Doctor** to send the patient to the doctor's queue

> [!IMPORTANT]
> Always click **✓ Ready for Doctor** when you finish — this notifies the main doctor that the patient is ready. Simply saving a draft does NOT move the patient forward.

---

## 4. Vitals Entry

### Blood Pressure
- Enter **Systolic** (upper number) and **Diastolic** (lower number) separately
- Example: 120 / 80
- **Normal range:** Systolic 90–120 mmHg, Diastolic 60–80 mmHg
- Flag if Systolic > 140 or Diastolic > 90 (hypertension — especially critical in pregnancy)

### Weight
- Enter in **kilograms (kg)**, decimal allowed (e.g. 72.5)
- Important for medication dosing and pregnancy weight gain monitoring

### Pulse
- Beats per minute (bpm)
- **Normal range:** 60–100 bpm
- Pregnant patients may have slightly elevated baseline (80–100)

### Temperature
- In degrees Celsius (°C)
- **Normal:** 36.1 – 37.2 °C
- Fever if > 38°C

### Chief Complaint
- Write the patient's own words about why they are here
- Keep it brief but accurate: e.g. *"Abdominal pain for 2 days"*, *"Routine pregnancy follow-up"*

---

## 5. Last Menstrual Period (LMP)

The LMP date is **very important** for pregnant patients. When you enter it:
- The system **automatically calculates** Gestational Age (GA) in weeks + days
- The system **automatically calculates** the Estimated Due Date (EDD)
- These appear immediately below the LMP field as confirmation

**Example:** LMP = 1 July 2026 → GA = 14w + 3d → EDD = 7 April 2027

> [!TIP]
> Always ask the patient to confirm the first day of their last menstrual period, not just the month.

---

## 6. Obstetric History (GPLA)

| Field | Medical Term | Meaning |
|-------|-------------|---------|
| **G** | Gravida | Total number of pregnancies (including current) |
| **P** | Para | Number of deliveries after 20 weeks (live or stillborn) |
| **L** | Living | Number of living children |
| **A** | Abortions | Pregnancy losses before 20 weeks (miscarriage or termination) |

**Example:** A patient who has been pregnant 3 times, delivered 2 babies (both living), and had 1 miscarriage:
- G = 3, P = 2, L = 2, A = 1

---

## 7. Medical History Fields

| Field | What to Ask |
|-------|-------------|
| **Past Surgeries** | "Have you had any operations before?" Include year if known. E.g. "Appendectomy 2018, CS 2022" |
| **Chronic Conditions** | "Do you have diabetes, blood pressure, thyroid, heart problems?" |
| **Allergies** | "Are you allergic to any medications?" E.g. "Penicillin allergy" |
| **Current Medications** | "What medicines do you take daily?" |
| **Triage Notes** | Any other observations you want the doctor to know |

---

## 8. Completing Triage

### Save Draft
- Click **Save Draft** to save progress without moving the patient forward
- Use this if you need to step away or are waiting for patient information

### Ready for Doctor
- Click **✓ Ready for Doctor** when ALL vitals and history are complete
- The patient immediately appears in the doctor's queue
- Status changes to **Ready for Doctor** (orange badge)

### What happens next?
The main doctor will see the patient in their queue with all the vitals you entered. They will start the consultation when ready.

---

## 9. Tips for Efficient Triage

1. **Work through the queue top-to-bottom** — patients are sorted by arrival time
2. **Chief complaint first** — this gives context for vitals interpretation
3. **Use Tab key** to move between fields quickly
4. **Enter LMP for all female patients** — even if not pregnant, it helps the doctor
5. **Be specific with past surgeries** — "CS x2" is more useful than "surgeries"
6. **Save Draft frequently** if the patient takes time to recall information
7. **Do not close the form until you click Ready for Doctor** or Save Draft

---

## 10. Common Issues

| Problem | Solution |
|---------|----------|
| Patient not in queue | Reception may not have checked them in yet. Ask reception to check in the patient. |
| Cannot see triage form | Click directly on the patient name/card row |
| Queue not updating | Click ↻ Refresh or wait 20 seconds for auto-refresh |
| Lost data after form close | Check if draft was saved — reopen the patient card |
| LMP date not calculating | Ensure date format is YYYY-MM-DD or use the date picker |
