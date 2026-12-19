# Main Doctor Manual
## Ob/Gyn Clinic Management System — EMR & Consultation Module

---

## 1. Introduction

Welcome to the **Main Doctor Module** — your complete Electronic Medical Record (EMR) and consultation workspace. Everything you need for a patient encounter is in one place, accessible with minimal clicks.

**Your workflow position:**
```
[Triage Complete] → ★ YOUR ROLE (Consultation) ★ → [Mark Completed]
```

**Login:**
- URL: `http://[server-ip]:3000`
- Username: your assigned username (optional clinic code if needed)
- Role: `main_doctor`
- After login → automatically directed to **My Patient Queue** (`/doctor/queue`)

> **Latest v2.0 Features:**
> - **Clinic Settings:** Located at **`/doctor/settings`** (fees, branding, staff management, assistant lab tests, initial-exam visibility, delete allow-list, and print layout editor).
> - **Initial Examination Notes:** Any notes/comments entered by the assistant doctor (`triage_notes`) appear directly in the consultation header and on printed prescriptions.
> - **Prescription Printing & Fonts:** Choose between System Rx, Structured OB/GYN Rx, or Custom Clinic Background Design (`IBM Plex Sans` + `Cairo` fonts). Fetus sex prints as a **symbol only** (`♂` / `♀` / `♂ ♀`). Custom clinic templates support positioning **`previous_ultrasound`** (Previous Ultrasound Report) alongside current ultrasound and all other fields.
> - **Fast Drug Search:** Instant Arabic & English prefix search (`FTS5`) across `22,757+` Egyptian catalog medicines + starter & custom clinic drugs, with alternatives and clinic Arabic regimens.
> - **Patient Records (`/doctor/history`):** Full RTL timeline with printable prescriptions, medical reports, and OB/GYN follow-up sheets.

---

## 2. Doctor Queue — Your Worklist

The queue shows today's patients in two sections:

### In Consultation (Active)
- The patient you are currently seeing (highlighted in teal)
- Click to return to their open consultation

### Ready for Doctor (Waiting)
- Patients triaged and waiting for you
- Sorted by triage completion time (longest wait first)
- Each card shows: **Name, Code, Visit Type, BP, Weight, Chief Complaint, Gestational Age**

### Reading the Patient Card
```
[1]  Fatima Al-Hassan               PT-20261008-4521
     Pregnancy Check · Age 28       BP: 120/80  Wt: 72kg
     CC: Routine check, no complaints
     Pregnant: 24w + 3d
                                                 [→ triaged 15 min ago]
```

**Click any card** to open the full consultation.

---

## 3. Patient EMR — Full History Access

At the top of every consultation, you have:
- Full name, patient code, age, blood type
- Current vitals (BP, weight, pulse) entered during triage
- Chief complaint
- Gestational age badge (if pregnant)

### EMR History Tab
The **EMR History** tab shows the complete visit timeline for this patient:
- Every past visit with date and visit type
- Diagnoses from past consultations
- Clinical notes summary
- Prescription counts
- Gestational ages at time of each visit

> [!TIP]
> Use the **EMR History tab** before starting any consultation to review the patient's context — previous diagnoses, recurring complaints, prior medications.

---

## 4. Starting a Consultation

When you click a patient from the queue:
1. The system automatically creates a consultation record
2. Patient status changes to **In Consultation**
3. The consultation page opens with 5 tabs

The **5 consultation tabs** are:

| Tab | Purpose |
|-----|---------|
| 📝 Consultation | Main clinical notes, diagnosis, ultrasound report, operative notes |
| 💊 Prescription | e-Prescription builder with drug database |
| 🍼 Pregnancy | Pregnancy calculator (EDD, GA) |
| 📋 EMR History | Full patient visit timeline |
| 📎 Attachments | Ultrasound image uploads |

---

## 5. Clinical Notes (Consultation Tab)

### Diagnosis
- Free-text field for primary diagnosis
- Example: *"Intrauterine pregnancy 24 weeks, normal progression"*

### Clinical Notes
- Full examination findings
- SOAP format recommended (Subjective / Objective / Assessment / Plan)
- Auto-resizes as you type

### Ultrasound Report
- Use the **Templates** button to insert a pre-built ultrasound report template
- Fill in the blanks (measurements, findings)
- Templates available: First Trimester US, Anomaly Scan, General Pelvic US

### Operative Notes
- For any procedure performed during the visit
- Templates available: LSCS, D&C, IUD insertion, etc.

### Follow-up
- Set a **follow-up date** from the date picker
- Add follow-up instructions (e.g. *"Return in 4 weeks for glucose tolerance test"*)

### Auto-Save
Click **Save Notes** at any time. Notes are saved immediately to the database.

---

## 6. Pregnancy Calculator (Pregnancy Tab)

### By LMP (Most Common)
If the LMP was entered during triage, the calculator automatically shows:
- **Gestational Age**: e.g. *24 weeks + 3 days*
- **EDD**: e.g. *15 March 2027*
- **Trimester**: automatically determined

### By Ultrasound Dating
Use this when the LMP is uncertain or you have early ultrasound measurements:
1. Enter **GA by ultrasound** in weeks and days (e.g. 12 weeks + 3 days)
2. The system back-calculates:
   - Conceptual LMP date
   - EDD based on ultrasound dating
3. This is more accurate than LMP in the first trimester

> [!NOTE]
> Ultrasound dating in the **first trimester** (< 13 weeks) is the gold standard and should be used to correct LMP-based dating when there is > 7 days discrepancy.

---

## 7. e-Prescription Builder (Prescription Tab)

### Favorites (Quick Prescribing)
The top section shows your **favorite drugs** as clickable pills:
- Click any drug name to instantly add it with pre-configured dosage/frequency/duration
- Customize the dosage/frequency/duration inline after adding

### Drug Search
1. Click **Add Drug**
2. Type at least 2 characters to search (trade name or generic name)
3. Egyptian market drugs are pre-loaded (40+ Ob/Gyn drugs)
4. Click a drug to add it to the prescription

### Managing Prescription Items
After adding a drug:
- Edit **Dosage**, **Frequency**, **Duration** inline
- Delete an item with the 🗑 button
- Reorder by drag (or add in the order you want)

### Pre-loaded Drug Database (Examples)
| Drug | Indication |
|------|-----------|
| Utrogestan 200mg | Progesterone supplementation |
| Duphaston 10mg | Threatened miscarriage |
| Folic Acid 5mg | Neural tube defect prevention |
| Clomid 50mg | Ovulation induction |
| Zofran 8mg | Hyperemesis gravidarum |
| Flagyl 500mg | Bacterial vaginosis |
| Gyno-Daktarin | Vaginal candidiasis |
| Brufen 400mg | Dysmenorrhoea |
| Elevit | Prenatal vitamins |
| Augmentin | Infections |

### Adding Custom Drugs
If a drug is not in the database: Click **Add Drug** → search returns no results → a "custom drug" option appears to add it manually (Doctor role can add to database).

### Toggling Favorites
In the drug search results, each drug has a ⭐ button to add/remove from your favorites list.

---

## 8. Printing Prescriptions (A5 Format)

1. Add all prescription items
2. Click **Save Rx** to save the prescription to the database
3. Click **Print** — a print dialog opens
4. The prescription is formatted for **A5 prescription pad**
5. Select your A5-size printer or print to PDF for review

**Prescription print includes:**
- Clinic header with doctor name
- Patient name, age, date, patient code
- ℞ symbol
- Numbered drug list with dosage / frequency / duration
- Special instructions
- Doctor signature area

---

## 9. Completing a Consultation

When you are done with the patient:

1. Ensure all notes are saved (click **Save Notes**)
2. Ensure prescription is saved (click **Save Rx** if applicable)
3. Click **✓ Complete** (green button, top right)
4. Confirm the dialog
5. Patient status changes to **Completed** — they leave your queue
6. Reception is notified (queue view updates automatically)

> [!CAUTION]
> Once completed, consultation notes cannot be edited. Make sure all information is correct before completing.

---

## 10. Ultrasound Image Attachments

### Attaching Images
1. Go to the **Attachments** tab
2. Click **Upload Image**
3. Drag-and-drop or select file (JPEG, PNG, PDF supported, max 20MB)
4. Add a brief note (e.g. *"Week 20 anomaly scan"*)
5. Image is stored on the server and linked to this visit permanently

### Viewing Past Attachments
Past ultrasound images appear in the **Attachments** tab and also in the EMR History timeline.

---

## 11. Templates

Templates save time for repeated report structures.

### Using a Template
1. In the Consultation tab, click into **Ultrasound Report** or **Operative Notes**
2. Click the template icon or paste from your template library
3. Fill in the `{{placeholders}}`

### Pre-loaded Templates
| Template | Use For |
|----------|---------|
| First Trimester Ultrasound | 6–13 weeks scans |
| Second Trimester Anomaly Scan | 18–22 weeks anatomy survey |
| Third Trimester Growth Scan | 28–40 weeks biometry |
| Operative Note — LSCS | Cesarean section |
| Operative Note — D&C | Dilatation & curettage |

### Creating Custom Templates
Go to **Templates** in the sidebar → **New Template** → choose category → write content → Save.

---

## 12. Keyboard Shortcuts & Tips

| Action | Shortcut |
|--------|---------|
| Save notes | Click Save Notes or use Ctrl+S (if wired) |
| Switch tabs | Click tab name |
| Close modal | Escape key |
| Add favorite drug | Click drug pill in favorites bar |
| Scroll consultation | Mouse scroll in content area |

### General Efficiency Tips
1. **Check EMR History first** for every patient — 30 seconds review prevents errors
2. **Use templates** for ultrasound reports — fill blanks in < 2 minutes
3. **Add frequently used drugs to Favorites** — prescribing takes seconds
4. **Enter LMP and GA yourself** if triage missed it — Pregnancy tab recalculates instantly
5. **Use Follow-up date** — it helps reception with rebooking
6. **Complete each consultation before opening the next** — keeps queue accurate

---

## 13. Troubleshooting

| Problem | Solution |
|---------|----------|
| Patient not in my queue | They may still be in triage. Check with assistant doctor. |
| Cannot complete consultation | Ensure at least one note field is filled. |
| Drug search returns nothing | Try generic name. Add custom drug if needed. |
| Prescription not printing correctly | Ensure A5 page size is selected in print dialog. |
| Ultrasound image won't upload | Check file is JPEG/PNG/PDF and under 20MB. |
| Gestational age calculation wrong | Verify LMP date. Use US dating if LMP unreliable. |
