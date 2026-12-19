# Reception Staff User Manual
## Ob/Gyn Clinic Management System

**Role:** Reception  
**Version:** 1.0.0  

---

## Table of Contents

1. [Introduction and Login](#1-introduction-and-login)
2. [Dashboard Overview](#2-dashboard-overview)
3. [Patient Registration](#3-patient-registration)
4. [Appointment Booking](#4-appointment-booking)
5. [Today's Appointment List and Check-in](#5-todays-appointment-list-and-check-in)
6. [Financial Recording](#6-financial-recording)
7. [Shift-End Reconciliation](#7-shift-end-reconciliation)
8. [Tips and Shortcuts](#8-tips-and-shortcuts)
9. [Common Issues and Solutions](#9-common-issues-and-solutions)

---

## 1. Introduction and Login

Welcome to the Ob/Gyn Clinic Management System. As a Reception staff member, you are the first point of contact for patients. This system helps you:

- Register new patients and maintain their records
- Book and manage appointments
- Check in patients when they arrive
- Record payments after each visit
- Run shift-end financial reports

### 1.1 Accessing the System

Open your web browser (Chrome or Edge recommended) and go to:

```
http://localhost:3000
```

You will see the login screen.

### 1.2 Logging In

1. Enter your **Username** in the first field (with optional clinic code if required)
2. Enter your **Password** in the second field
3. Click the **"Sign In"** button

> **v2.0 Role & Data Notes:**
> - Role identifier: `receptionist`.
> - Currency across financial reports and shift-end reconciliation is **EGP** (computed with exact integer minor-unit arithmetic).
> - Patient **age / date of birth** is captured by the assistant doctor during initial examination, not at reception registration.
> - Reception cannot view medical consultation notes, prescriptions, or ultrasound attachments. Refunds require selecting the original payment (`is_refund: true`) and cannot exceed the remaining refundable balance. Cancelled appointments cannot accept payments.
> - If you forget your password, ask the clinic's main doctor to reset it for you. There is no self-service password reset.

### 1.3 Logging Out

Always log out at the end of your shift:

- Click your **name** in the top-right corner of the screen
- Click **"Sign Out"** from the dropdown menu

> **Important:** Do not leave the system open and unattended. Another staff member could inadvertently use your account.

---

## 2. Dashboard Overview

After logging in, you will see the **Reception Dashboard**. Here is what each section means:

```
┌─────────────────────────────────────────────────────────────┐
│  🏥 Clinic Name              👤 Receptionist Name  [Logout] │
├──────────────┬──────────────┬──────────────┬────────────────┤
│  📋 Today's  │  ⏳ Waiting  │  ✅ Completed│  💰 Today's    │
│  Appointments│     Queue    │    Today     │   Revenue      │
│     24       │      6       │     15       │   3,750 SAR    │
├──────────────┴──────────────┴──────────────┴────────────────┤
│  TODAY'S APPOINTMENT LIST                                    │
│  ─────────────────────────────────────────────────────────  │
│  09:00  Sara Ahmed        Prenatal    [WAITING]  [Check In] │
│  09:15  Fatima Hassan     Gynecology  [BOOKED]   [Check In] │
│  09:30  Nadia Yusuf       Ultrasound  [TRIAGED]  ─────────  │
│  ...                                                        │
├─────────────────────────────────────────────────────────────┤
│  [+ New Patient]  [+ Walk-in]  [📊 Shift Report]            │
└─────────────────────────────────────────────────────────────┘
```

### Summary Cards

| Card | What it Shows |
|------|--------------|
| **Today's Appointments** | Total appointments scheduled for today |
| **Waiting Queue** | Patients who checked in and are waiting for triage |
| **Completed Today** | Patients who finished their visit today |
| **Today's Revenue** | Total payments recorded today |

### Key Buttons

| Button | Action |
|--------|--------|
| **+ New Patient** | Register a brand new patient |
| **+ Walk-in** | Add a walk-in patient to today's queue without a prior appointment |
| **📊 Shift Report** | View your shift-end financial reconciliation |

---

## 3. Patient Registration

### 3.1 When to Register a New Patient

Register a new patient when:
- The patient has **never visited the clinic before**, OR
- They cannot be found by searching their name or phone number

### 3.2 How to Search for an Existing Patient

**Before registering, always search first** to avoid duplicates:

1. In the top search bar, type the patient's **name** or **phone number**
2. Results appear automatically as you type
3. If you see the patient in the list → click their name to open their profile
4. If no results → proceed to register a new patient

### 3.3 Registering a New Patient

1. Click the **"+ New Patient"** button on the dashboard
2. The Patient Registration form will appear — fill in all fields:

#### Patient Registration Form Fields

| Field | Required | Description | Example |
|-------|----------|-------------|---------|
| **Full Name** | ✅ Yes | Patient's full legal name | Sara Ahmed Khalid Al-Rashidi |
| **Phone Number** | ✅ Yes | Primary mobile number (used for search) | 0501234567 |
| **Date of Birth** | ✅ Yes | Click the calendar to select | 15/05/1990 |
| **Blood Type** | No | Select from dropdown | O+ |
| **Home Address** | No | Full address | 123 Al Nakheel Street, Riyadh |
| **Emergency Contact** | No | Name and relation | Ahmed Khalid (Husband) |
| **Emergency Phone** | No | Emergency contact's number | 0509876543 |

3. Double-check the **name spelling** and **phone number** — these are used for all future searches
4. Click **"Register Patient"**
5. The system will confirm with a success message and show the patient's assigned **Patient Code** (e.g., PT-00042)

> **Tip:** The patient code is auto-generated. Write it on the patient's physical file if your clinic maintains paper records alongside the system.

### 3.4 Editing Patient Information

If a patient's phone number or address changes:

1. Search for the patient
2. Click their name to open their profile
3. Click the **"Edit"** (pencil ✏️) icon
4. Update the fields that changed
5. Click **"Save Changes"**

> **Note:** You cannot change a patient's Date of Birth — contact the doctor/admin if there was an error.

---

## 4. Appointment Booking

### 4.1 Visit Types Explained

When booking an appointment, you must select the visit type:

| Visit Type | When to Use |
|-----------|-------------|
| **Prenatal** | Regular pregnancy follow-up visits |
| **Gynecology** | Non-pregnancy gynecological complaints |
| **Postnatal** | Follow-up after delivery |
| **Ultrasound** | Ultrasound scan only |
| **Follow-up** | General follow-up after a previous visit |
| **Other** | Anything that doesn't fit the above |

### 4.2 Booking a Future Appointment

1. Search for and open the patient's profile
2. Click the **"Book Appointment"** button
3. Select the **Date** using the calendar
4. Select the **Time** (available time slots shown)
5. Choose the **Visit Type**
6. Add any **Notes** (optional — for doctor reference)
7. Click **"Confirm Booking"**
8. The appointment appears in the patient's profile and in the daily appointment list

### 4.3 Adding a Walk-in Patient

For patients who arrive without an appointment:

1. Click **"+ Walk-in"** on the dashboard
2. Search for the patient (or register them if new)
3. Select the **Visit Type**
4. Click **"Add to Queue"**
5. The patient is immediately added to today's WAITING list

### 4.4 Cancelling an Appointment

If a patient calls to cancel:

1. Find the appointment in today's list or in the patient's profile
2. Click the appointment row
3. Click **"Cancel Appointment"**
4. Confirm the cancellation

> **Note:** Only appointments in BOOKED status can be cancelled. Once a patient is checked in (WAITING status), you cannot cancel — contact the doctor.

---

## 5. Today's Appointment List and Check-in

### 5.1 The Appointment List

The main dashboard shows today's full appointment list. Each row shows:

```
Time  | Patient Name      | Visit Type | Status    | Actions
09:00 | Sara Ahmed Khalid | Prenatal   | BOOKED    | [Check In] [Cancel]
09:15 | Fatima Hassan     | Gynecology | WAITING   | ─────────────────
09:30 | Nadia Yusuf       | Prenatal   | TRIAGED   | ─────────────────
10:00 | Mona Saeed        | Ultrasound | COMPLETED | [Record Payment]
```

### 5.2 Status Colors

| Color | Status | Meaning |
|-------|--------|---------|
| 🔵 Blue | BOOKED | Appointment exists, patient not yet arrived |
| 🟡 Yellow | WAITING | Patient arrived, waiting for triage |
| 🟠 Orange | TRIAGED | Vitals done, waiting for doctor |
| 🟣 Purple | IN_CONSULTATION | Currently with the doctor |
| 🟢 Green | COMPLETED | Visit finished |
| ⚫ Gray | CANCELLED | Appointment cancelled |
| 🔴 Red | NO_SHOW | Patient didn't arrive |

### 5.3 Checking In a Patient

When a patient arrives at the clinic:

1. Locate their appointment in the list (sort by time or search by name)
2. Click the **"Check In"** button on their row
3. Confirm the check-in prompt: **"Check in Sara Ahmed for Prenatal visit at 09:00?"**
4. Click **"Confirm"**
5. The patient's status changes from BOOKED (blue) to WAITING (yellow)
6. The patient now appears in the Triage staff's queue

### 5.4 Marking a No-Show

If a patient's appointment time has passed and they haven't arrived:

1. Click the **"..."** (more options) button on their appointment row
2. Click **"Mark as No-Show"**
3. Confirm

> **Note:** Mark no-shows at the end of the day — do not mark too early in case the patient arrives late.

---

## 6. Financial Recording

### 6.1 When to Record Payment

Record payment **after the doctor completes the consultation** (when the visit status is COMPLETED). The system will show a **"Record Payment"** button next to completed visits.

### 6.2 Recording a Payment

1. Locate the completed visit in today's appointment list
2. Click the **"Record Payment"** button
3. The Payment Recording form will appear:

#### Payment Form Fields

| Field | Required | Description | Example |
|-------|----------|-------------|---------|
| **Amount** | ✅ Yes | Total amount collected | 250 |
| **Payment Type** | ✅ Yes | What the payment is for | Consultation |
| **Payment Method** | ✅ Yes | How the patient paid | Cash |
| **Notes** | No | Any notes (e.g., insurance details) | Insurance card no. 12345 |

#### Payment Types

| Payment Type | Use When |
|-------------|---------|
| **Consultation** | Doctor's consultation fee |
| **Ultrasound** | Ultrasound scan fee |
| **Procedure** | Minor procedure (e.g., IUD insertion) |
| **Lab** | Laboratory tests ordered |
| **Other** | Anything not listed above |

#### Payment Methods

| Payment Method | Description |
|---------------|-------------|
| **Cash** | Patient paid in cash |
| **Card** | Paid by credit/debit card |
| **Insurance** | Paid by insurance company |
| **Bank Transfer** | Direct bank transfer |

4. Fill in the form and click **"Save Payment"**
5. The system confirms with a green success message

### 6.3 Correcting a Payment Error

If you made an error in a payment record, **contact the doctor/admin** — reception staff cannot edit or delete payment records once saved (this protects financial integrity).

---

## 7. Shift-End Reconciliation

At the end of your shift, you must run the **Shift-End Report** to reconcile all payments you recorded.

### 7.1 Running the Shift-End Report

1. Click the **"📊 Shift Report"** button on the dashboard (or navigate to **Financial → Shift-End Report**)
2. The report automatically calculates all payments you recorded since you logged in
3. Review the report carefully

### 7.2 Understanding the Shift-End Report

```
╔══════════════════════════════════════════════════════╗
║           SHIFT-END RECONCILIATION REPORT            ║
║  Date: October 8, 2026 | Receptionist: Maha Saleh   ║
║  Shift: 08:00 AM – 02:00 PM                          ║
╠══════════════════════════════════════════════════════╣
║  TRANSACTIONS SUMMARY                                ║
║  Total Transactions:  9                              ║
║  Total Amount:        1,850 SAR                      ║
╠══════════════════════════════════════════════════════╣
║  BY PAYMENT METHOD                                   ║
║  Cash:          1,350 SAR  (7 transactions)          ║
║  Card:            500 SAR  (2 transactions)          ║
║  Insurance:         0 SAR  (0 transactions)          ║
╠══════════════════════════════════════════════════════╣
║  BY PAYMENT TYPE                                     ║
║  Consultation:  1,250 SAR                            ║
║  Ultrasound:      500 SAR                            ║
║  Procedure:       100 SAR                            ║
╠══════════════════════════════════════════════════════╣
║  TRANSACTION DETAIL                                  ║
║  08:30 | Sara Ahmed      | Consultation | Cash | 250 ║
║  09:00 | Fatima Hassan   | Ultrasound   | Card | 350 ║
║  09:30 | Nadia Yusuf     | Consultation | Cash | 250 ║
║  ...                                                 ║
╚══════════════════════════════════════════════════════╝
```

### What Each Field Means

| Field | Meaning |
|-------|---------|
| **Total Transactions** | Number of individual payments recorded in your shift |
| **Total Amount** | Grand total of all payments (this is what you hand over to the doctor/manager) |
| **Cash total** | How much physical cash you should have in the drawer |
| **Card total** | Card machine receipts should add up to this amount |
| **Insurance total** | Amount to be invoiced to insurance companies |
| **By Payment Type** | Breakdown by service rendered |

### 7.3 Printing the Report

1. Click **"Print Report"** in the top-right of the report screen
2. A print dialog will appear
3. Print two copies — one for your records, one for the clinic manager

### 7.4 End-of-Day Handover

At the end of your shift:
1. Count the physical cash in the drawer
2. Compare to the **Cash total** on the report — they should match
3. Gather all card machine receipts and compare to **Card total**
4. If numbers match: sign the report and hand over
5. If there is a discrepancy: review the transaction list to find the error and notify the doctor/admin

---

## 8. Tips and Shortcuts

### Speed Tips

| Tip | Detail |
|-----|--------|
| **Always search before registering** | Use name or phone to find existing patients — prevents duplicates |
| **Use the time filter** | Filter today's list by morning/afternoon to see only relevant appointments |
| **Press Enter to search** | After typing a patient name, press Enter rather than clicking the search button |
| **Bookmark the login page** | Bookmark `http://localhost:3000` in your browser for quick access |
| **Tab between form fields** | Use the Tab key to move between fields faster than clicking |

### Keyboard Shortcuts

| Shortcut | Action |
|---------|--------|
| `Ctrl + F` (in browser) | Search within the current page |
| `Tab` | Move to next form field |
| `Shift + Tab` | Move to previous form field |
| `Enter` | Submit a search or form (when a button is focused) |

### Best Practices

1. **Verify patient identity verbally** — always confirm the patient's name and date of birth before checking them in
2. **Record payments promptly** — record payment immediately after visit completion, not at the end of the day
3. **Use the Notes field** — add useful information like "insurance pre-auth required" or "patient is hard of hearing"
4. **Check for duplicate patients** — if you find duplicates, do not delete either — notify the admin

---

## 9. Common Issues and Solutions

### "Cannot connect to server" error

**Symptoms:** Red error banner at the top of the screen, forms don't load, spinning indicators that never stop.

**Solutions:**
1. Check your internet cable / Wi-Fi connection
2. Verify the server PC (192.168.1.10) is powered on
3. Ask IT or the doctor to check if the server service is running
4. Try refreshing the browser (F5)

### Patient search returns no results

**Symptoms:** You search for a patient you know exists, but no results appear.

**Solutions:**
1. Try searching by phone number instead of name
2. Check spelling — try the first 3 letters only
3. The patient may be under a different name — try variations (e.g., first name only)
4. If still not found, the patient may not be registered — proceed with registration

### "Phone number already registered" error

**Symptoms:** When registering a new patient, error says the phone number is already in use.

**What it means:** A different patient already has this phone number in the system.

**Solutions:**
1. Search for the existing patient with that phone number
2. If it's the same patient (duplicate registration attempt) — use the existing record
3. If it's a different patient who happens to share a phone (e.g., husband's phone) — use a slightly different number or add a note

### "Check In" button is missing

**Symptoms:** The Check In button doesn't appear on an appointment row.

**Reason:** The patient is already checked in (WAITING or later status) — the button only appears for BOOKED appointments.

**Check:** Look at the status badge on the row — if it says WAITING, TRIAGED, etc., the patient is already in the system.

### Payment button is missing after visit completion

**Symptoms:** A visit shows as COMPLETED but there is no Record Payment button.

**Possible reasons:**
- A payment was already recorded for this visit
- The visit is not yet COMPLETED — ask the doctor to complete the consultation in the system

**Check:** Click on the patient name to view their full profile — the payment history will show if payment was already recorded.

### The shift report shows wrong totals

**Symptoms:** The cash in your drawer doesn't match the Cash total on the report.

**Steps:**
1. Review the transaction detail list line by line
2. Check if any cash payment was entered as a different method (e.g., accidentally set to Card)
3. Check if you forgot to record a payment
4. If a transaction was entered with the wrong amount, contact the admin to correct it
5. Document the discrepancy and report to the clinic manager

---

*Reception Staff Manual v1.0.0*  
*For technical support, contact the system administrator.*
