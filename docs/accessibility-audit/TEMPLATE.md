# PlugWise manual accessibility audit record (TEMPLATE)

This file is a blank template. It is not an audit result. Do not fill it in place.

## How to use

1. Copy this file to `docs/accessibility-audit/YYYY-MM-DD.md` (date of the audit). Fill one dated record per release candidate (design §11.8, 33.13, D-20).
2. Complete the header, then every result cell in every check section. Replace `Pass / Fail / N/A` with exactly one value.
3. Result values: **Pass**, **Fail**, **N/A**. N/A needs a reason in the Notes column and is allowed only when the check cannot apply to that item. Every Fail needs a note and a row in "Open issues".
4. Include the empty, error, and warning states of each page where the app has them (see "States in scope").
5. Release gate (33.14): an unresolved Level A or Level AA failure blocks the release until it is fixed or recorded as a known issue with a planned fix. A green axe run (Task 34.1) never replaces this record.

## Header

| Field                                                                                   | Value |
| --------------------------------------------------------------------------------------- | ----- |
| Release candidate id / commit                                                           |       |
| Date (YYYY-MM-DD)                                                                       |       |
| Tester                                                                                  |       |
| PlugWise version                                                                        |       |
| Build tested (URL or `npm run preview`)                                                 |       |
| OS and macOS version                                                                    |       |
| Browser and version (Safari, for the VoiceOver pass)                                    |       |
| Other browser(s) and version(s)                                                         |       |
| Assistive technology and version (VoiceOver)                                            |       |
| Viewport and zoom setup                                                                 |       |
| Optional additional pass (NVDA with Firefox; not required by 33.13): versions and notes |       |

## States in scope

Design §11.8 includes the empty, error, and warning states of every page. For each page, also check the states below where the app shows them, and note any failure under the page row.

| Page or area | States to include where present                                                                                                 |
| ------------ | ------------------------------------------------------------------------------------------------------------------------------- |
| Dashboard    | Empty state (no Appliances), example-tariff notice                                                                              |
| Appliances   | Empty state, Appliance list with validation errors in the Appliance_Form                                                        |
| Simulator    | Empty state, invalid-inputs notice, unavailable notice, example-tariff notice                                                   |
| Scenarios    | Empty state, Comparison_View                                                                                                    |
| Settings     | Storage notice, import errors, reset and import confirmation                                                                    |
| All pages    | Global banners: unreadable-data notice, Session_Lock or persistence warning, Cross_Tab_Conflict banner; error boundary fallback |

## Checks

Each section has one result row for every page, dialog, and Recovery_Screen state.

### 1. Keyboard-only operation

**What is checked:** Every function reachable and operable with Tab, Shift+Tab, Enter, Space, Escape; focus order matches the visual reading order; no trap outside modals; modal focus wrap and return (33.3, 33.5, 33.12).

| Page, dialog, or state                             | Result            | Notes (mandatory for Fail and N/A) |
| -------------------------------------------------- | ----------------- | ---------------------------------- |
| **Pages**                                          |                   |                                    |
| Dashboard                                          | Pass / Fail / N/A |                                    |
| Appliances                                         | Pass / Fail / N/A |                                    |
| Simulator                                          | Pass / Fail / N/A |                                    |
| Scenarios                                          | Pass / Fail / N/A |                                    |
| Settings                                           | Pass / Fail / N/A |                                    |
| Page not found                                     | Pass / Fail / N/A |                                    |
| **Dialogs**                                        |                   |                                    |
| Appliance_Form (add / edit)                        | Pass / Fail / N/A |                                    |
| Delete Appliance                                   | Pass / Fail / N/A |                                    |
| Create Scenario                                    | Pass / Fail / N/A |                                    |
| Rename Scenario                                    | Pass / Fail / N/A |                                    |
| Delete Scenario                                    | Pass / Fail / N/A |                                    |
| Save as new scenario (Simulator)                   | Pass / Fail / N/A |                                    |
| Update scenario (Simulator)                        | Pass / Fail / N/A |                                    |
| Import confirmation                                | Pass / Fail / N/A |                                    |
| Reset confirmation                                 | Pass / Fail / N/A |                                    |
| Replace saved data with this tab's version         | Pass / Fail / N/A |                                    |
| **Recovery_Screen**                                |                   |                                    |
| Recovery_Screen, state 1 (before "Load Demo Data") | Pass / Fail / N/A |                                    |
| Recovery_Screen, state 2 (after "Load Demo Data")  | Pass / Fail / N/A |                                    |

### 2. Screen reader (VoiceOver with Safari on macOS)

**What is checked:** Page titles, landmarks, single `h1`, form labels with units, error association, live-region announcements (once each), chart text alternatives, conflict banner (33.6, 33.8, 33.10, 14.6, 40.9).

| Page, dialog, or state                             | Result            | Notes (mandatory for Fail and N/A) |
| -------------------------------------------------- | ----------------- | ---------------------------------- |
| **Pages**                                          |                   |                                    |
| Dashboard                                          | Pass / Fail / N/A |                                    |
| Appliances                                         | Pass / Fail / N/A |                                    |
| Simulator                                          | Pass / Fail / N/A |                                    |
| Scenarios                                          | Pass / Fail / N/A |                                    |
| Settings                                           | Pass / Fail / N/A |                                    |
| Page not found                                     | Pass / Fail / N/A |                                    |
| **Dialogs**                                        |                   |                                    |
| Appliance_Form (add / edit)                        | Pass / Fail / N/A |                                    |
| Delete Appliance                                   | Pass / Fail / N/A |                                    |
| Create Scenario                                    | Pass / Fail / N/A |                                    |
| Rename Scenario                                    | Pass / Fail / N/A |                                    |
| Delete Scenario                                    | Pass / Fail / N/A |                                    |
| Save as new scenario (Simulator)                   | Pass / Fail / N/A |                                    |
| Update scenario (Simulator)                        | Pass / Fail / N/A |                                    |
| Import confirmation                                | Pass / Fail / N/A |                                    |
| Reset confirmation                                 | Pass / Fail / N/A |                                    |
| Replace saved data with this tab's version         | Pass / Fail / N/A |                                    |
| **Recovery_Screen**                                |                   |                                    |
| Recovery_Screen, state 1 (before "Load Demo Data") | Pass / Fail / N/A |                                    |
| Recovery_Screen, state 2 (after "Load Demo Data")  | Pass / Fail / N/A |                                    |

### 3. Reflow (320 CSS px)

**What is checked:** No loss of content or function; no two-dimensional scrolling except inside table `ScrollRegion`s (34.1, 34.5).

| Page, dialog, or state                             | Result            | Notes (mandatory for Fail and N/A) |
| -------------------------------------------------- | ----------------- | ---------------------------------- |
| **Pages**                                          |                   |                                    |
| Dashboard                                          | Pass / Fail / N/A |                                    |
| Appliances                                         | Pass / Fail / N/A |                                    |
| Simulator                                          | Pass / Fail / N/A |                                    |
| Scenarios                                          | Pass / Fail / N/A |                                    |
| Settings                                           | Pass / Fail / N/A |                                    |
| Page not found                                     | Pass / Fail / N/A |                                    |
| **Dialogs**                                        |                   |                                    |
| Appliance_Form (add / edit)                        | Pass / Fail / N/A |                                    |
| Delete Appliance                                   | Pass / Fail / N/A |                                    |
| Create Scenario                                    | Pass / Fail / N/A |                                    |
| Rename Scenario                                    | Pass / Fail / N/A |                                    |
| Delete Scenario                                    | Pass / Fail / N/A |                                    |
| Save as new scenario (Simulator)                   | Pass / Fail / N/A |                                    |
| Update scenario (Simulator)                        | Pass / Fail / N/A |                                    |
| Import confirmation                                | Pass / Fail / N/A |                                    |
| Reset confirmation                                 | Pass / Fail / N/A |                                    |
| Replace saved data with this tab's version         | Pass / Fail / N/A |                                    |
| **Recovery_Screen**                                |                   |                                    |
| Recovery_Screen, state 1 (before "Load Demo Data") | Pass / Fail / N/A |                                    |
| Recovery_Screen, state 2 (after "Load Demo Data")  | Pass / Fail / N/A |                                    |

### 4. Text zoom (200%)

**What is checked:** No clipped or overlapping text; all controls usable.

| Page, dialog, or state                             | Result            | Notes (mandatory for Fail and N/A) |
| -------------------------------------------------- | ----------------- | ---------------------------------- |
| **Pages**                                          |                   |                                    |
| Dashboard                                          | Pass / Fail / N/A |                                    |
| Appliances                                         | Pass / Fail / N/A |                                    |
| Simulator                                          | Pass / Fail / N/A |                                    |
| Scenarios                                          | Pass / Fail / N/A |                                    |
| Settings                                           | Pass / Fail / N/A |                                    |
| Page not found                                     | Pass / Fail / N/A |                                    |
| **Dialogs**                                        |                   |                                    |
| Appliance_Form (add / edit)                        | Pass / Fail / N/A |                                    |
| Delete Appliance                                   | Pass / Fail / N/A |                                    |
| Create Scenario                                    | Pass / Fail / N/A |                                    |
| Rename Scenario                                    | Pass / Fail / N/A |                                    |
| Delete Scenario                                    | Pass / Fail / N/A |                                    |
| Save as new scenario (Simulator)                   | Pass / Fail / N/A |                                    |
| Update scenario (Simulator)                        | Pass / Fail / N/A |                                    |
| Import confirmation                                | Pass / Fail / N/A |                                    |
| Reset confirmation                                 | Pass / Fail / N/A |                                    |
| Replace saved data with this tab's version         | Pass / Fail / N/A |                                    |
| **Recovery_Screen**                                |                   |                                    |
| Recovery_Screen, state 1 (before "Load Demo Data") | Pass / Fail / N/A |                                    |
| Recovery_Screen, state 2 (after "Load Demo Data")  | Pass / Fail / N/A |                                    |

### 5. WCAG 2.2 SC 2.4.11 Focus Not Obscured (Minimum)

**What is checked:** Focused elements are not entirely hidden by the compact navigation or banners (33.4).

| Page, dialog, or state                             | Result            | Notes (mandatory for Fail and N/A) |
| -------------------------------------------------- | ----------------- | ---------------------------------- |
| **Pages**                                          |                   |                                    |
| Dashboard                                          | Pass / Fail / N/A |                                    |
| Appliances                                         | Pass / Fail / N/A |                                    |
| Simulator                                          | Pass / Fail / N/A |                                    |
| Scenarios                                          | Pass / Fail / N/A |                                    |
| Settings                                           | Pass / Fail / N/A |                                    |
| Page not found                                     | Pass / Fail / N/A |                                    |
| **Dialogs**                                        |                   |                                    |
| Appliance_Form (add / edit)                        | Pass / Fail / N/A |                                    |
| Delete Appliance                                   | Pass / Fail / N/A |                                    |
| Create Scenario                                    | Pass / Fail / N/A |                                    |
| Rename Scenario                                    | Pass / Fail / N/A |                                    |
| Delete Scenario                                    | Pass / Fail / N/A |                                    |
| Save as new scenario (Simulator)                   | Pass / Fail / N/A |                                    |
| Update scenario (Simulator)                        | Pass / Fail / N/A |                                    |
| Import confirmation                                | Pass / Fail / N/A |                                    |
| Reset confirmation                                 | Pass / Fail / N/A |                                    |
| Replace saved data with this tab's version         | Pass / Fail / N/A |                                    |
| **Recovery_Screen**                                |                   |                                    |
| Recovery_Screen, state 1 (before "Load Demo Data") | Pass / Fail / N/A |                                    |
| Recovery_Screen, state 2 (after "Load Demo Data")  | Pass / Fail / N/A |                                    |

### 6. WCAG 2.2 SC 2.5.7 Dragging Movements

**What is checked:** No function requires dragging.

| Page, dialog, or state                             | Result            | Notes (mandatory for Fail and N/A) |
| -------------------------------------------------- | ----------------- | ---------------------------------- |
| **Pages**                                          |                   |                                    |
| Dashboard                                          | Pass / Fail / N/A |                                    |
| Appliances                                         | Pass / Fail / N/A |                                    |
| Simulator                                          | Pass / Fail / N/A |                                    |
| Scenarios                                          | Pass / Fail / N/A |                                    |
| Settings                                           | Pass / Fail / N/A |                                    |
| Page not found                                     | Pass / Fail / N/A |                                    |
| **Dialogs**                                        |                   |                                    |
| Appliance_Form (add / edit)                        | Pass / Fail / N/A |                                    |
| Delete Appliance                                   | Pass / Fail / N/A |                                    |
| Create Scenario                                    | Pass / Fail / N/A |                                    |
| Rename Scenario                                    | Pass / Fail / N/A |                                    |
| Delete Scenario                                    | Pass / Fail / N/A |                                    |
| Save as new scenario (Simulator)                   | Pass / Fail / N/A |                                    |
| Update scenario (Simulator)                        | Pass / Fail / N/A |                                    |
| Import confirmation                                | Pass / Fail / N/A |                                    |
| Reset confirmation                                 | Pass / Fail / N/A |                                    |
| Replace saved data with this tab's version         | Pass / Fail / N/A |                                    |
| **Recovery_Screen**                                |                   |                                    |
| Recovery_Screen, state 1 (before "Load Demo Data") | Pass / Fail / N/A |                                    |
| Recovery_Screen, state 2 (after "Load Demo Data")  | Pass / Fail / N/A |                                    |

### 7. WCAG 2.2 SC 2.5.8 Target Size (Minimum)

**What is checked:** Targets are at least 24 × 24 CSS px or meet the spacing exception (34.3).

| Page, dialog, or state                             | Result            | Notes (mandatory for Fail and N/A) |
| -------------------------------------------------- | ----------------- | ---------------------------------- |
| **Pages**                                          |                   |                                    |
| Dashboard                                          | Pass / Fail / N/A |                                    |
| Appliances                                         | Pass / Fail / N/A |                                    |
| Simulator                                          | Pass / Fail / N/A |                                    |
| Scenarios                                          | Pass / Fail / N/A |                                    |
| Settings                                           | Pass / Fail / N/A |                                    |
| Page not found                                     | Pass / Fail / N/A |                                    |
| **Dialogs**                                        |                   |                                    |
| Appliance_Form (add / edit)                        | Pass / Fail / N/A |                                    |
| Delete Appliance                                   | Pass / Fail / N/A |                                    |
| Create Scenario                                    | Pass / Fail / N/A |                                    |
| Rename Scenario                                    | Pass / Fail / N/A |                                    |
| Delete Scenario                                    | Pass / Fail / N/A |                                    |
| Save as new scenario (Simulator)                   | Pass / Fail / N/A |                                    |
| Update scenario (Simulator)                        | Pass / Fail / N/A |                                    |
| Import confirmation                                | Pass / Fail / N/A |                                    |
| Reset confirmation                                 | Pass / Fail / N/A |                                    |
| Replace saved data with this tab's version         | Pass / Fail / N/A |                                    |
| **Recovery_Screen**                                |                   |                                    |
| Recovery_Screen, state 1 (before "Load Demo Data") | Pass / Fail / N/A |                                    |
| Recovery_Screen, state 2 (after "Load Demo Data")  | Pass / Fail / N/A |                                    |

### 8. WCAG 2.2 SC 3.2.6 Consistent Help

**What is checked:** Any help mechanism appears in the same relative place on every page. None exists in the MVP; the check confirms this.

| Page, dialog, or state                             | Result            | Notes (mandatory for Fail and N/A) |
| -------------------------------------------------- | ----------------- | ---------------------------------- |
| **Pages**                                          |                   |                                    |
| Dashboard                                          | Pass / Fail / N/A |                                    |
| Appliances                                         | Pass / Fail / N/A |                                    |
| Simulator                                          | Pass / Fail / N/A |                                    |
| Scenarios                                          | Pass / Fail / N/A |                                    |
| Settings                                           | Pass / Fail / N/A |                                    |
| Page not found                                     | Pass / Fail / N/A |                                    |
| **Dialogs**                                        |                   |                                    |
| Appliance_Form (add / edit)                        | Pass / Fail / N/A |                                    |
| Delete Appliance                                   | Pass / Fail / N/A |                                    |
| Create Scenario                                    | Pass / Fail / N/A |                                    |
| Rename Scenario                                    | Pass / Fail / N/A |                                    |
| Delete Scenario                                    | Pass / Fail / N/A |                                    |
| Save as new scenario (Simulator)                   | Pass / Fail / N/A |                                    |
| Update scenario (Simulator)                        | Pass / Fail / N/A |                                    |
| Import confirmation                                | Pass / Fail / N/A |                                    |
| Reset confirmation                                 | Pass / Fail / N/A |                                    |
| Replace saved data with this tab's version         | Pass / Fail / N/A |                                    |
| **Recovery_Screen**                                |                   |                                    |
| Recovery_Screen, state 1 (before "Load Demo Data") | Pass / Fail / N/A |                                    |
| Recovery_Screen, state 2 (after "Load Demo Data")  | Pass / Fail / N/A |                                    |

### 9. WCAG 2.2 SC 3.3.7 Redundant Entry

**What is checked:** No form asks again for data already entered in the same process.

| Page, dialog, or state                             | Result            | Notes (mandatory for Fail and N/A) |
| -------------------------------------------------- | ----------------- | ---------------------------------- |
| **Pages**                                          |                   |                                    |
| Dashboard                                          | Pass / Fail / N/A |                                    |
| Appliances                                         | Pass / Fail / N/A |                                    |
| Simulator                                          | Pass / Fail / N/A |                                    |
| Scenarios                                          | Pass / Fail / N/A |                                    |
| Settings                                           | Pass / Fail / N/A |                                    |
| Page not found                                     | Pass / Fail / N/A |                                    |
| **Dialogs**                                        |                   |                                    |
| Appliance_Form (add / edit)                        | Pass / Fail / N/A |                                    |
| Delete Appliance                                   | Pass / Fail / N/A |                                    |
| Create Scenario                                    | Pass / Fail / N/A |                                    |
| Rename Scenario                                    | Pass / Fail / N/A |                                    |
| Delete Scenario                                    | Pass / Fail / N/A |                                    |
| Save as new scenario (Simulator)                   | Pass / Fail / N/A |                                    |
| Update scenario (Simulator)                        | Pass / Fail / N/A |                                    |
| Import confirmation                                | Pass / Fail / N/A |                                    |
| Reset confirmation                                 | Pass / Fail / N/A |                                    |
| Replace saved data with this tab's version         | Pass / Fail / N/A |                                    |
| **Recovery_Screen**                                |                   |                                    |
| Recovery_Screen, state 1 (before "Load Demo Data") | Pass / Fail / N/A |                                    |
| Recovery_Screen, state 2 (after "Load Demo Data")  | Pass / Fail / N/A |                                    |

### 10. WCAG 2.2 SC 3.3.8 Accessible Authentication (Minimum)

**What is checked:** No authentication exists (32.3); the check confirms this.

| Page, dialog, or state                             | Result            | Notes (mandatory for Fail and N/A) |
| -------------------------------------------------- | ----------------- | ---------------------------------- |
| **Pages**                                          |                   |                                    |
| Dashboard                                          | Pass / Fail / N/A |                                    |
| Appliances                                         | Pass / Fail / N/A |                                    |
| Simulator                                          | Pass / Fail / N/A |                                    |
| Scenarios                                          | Pass / Fail / N/A |                                    |
| Settings                                           | Pass / Fail / N/A |                                    |
| Page not found                                     | Pass / Fail / N/A |                                    |
| **Dialogs**                                        |                   |                                    |
| Appliance_Form (add / edit)                        | Pass / Fail / N/A |                                    |
| Delete Appliance                                   | Pass / Fail / N/A |                                    |
| Create Scenario                                    | Pass / Fail / N/A |                                    |
| Rename Scenario                                    | Pass / Fail / N/A |                                    |
| Delete Scenario                                    | Pass / Fail / N/A |                                    |
| Save as new scenario (Simulator)                   | Pass / Fail / N/A |                                    |
| Update scenario (Simulator)                        | Pass / Fail / N/A |                                    |
| Import confirmation                                | Pass / Fail / N/A |                                    |
| Reset confirmation                                 | Pass / Fail / N/A |                                    |
| Replace saved data with this tab's version         | Pass / Fail / N/A |                                    |
| **Recovery_Screen**                                |                   |                                    |
| Recovery_Screen, state 1 (before "Load Demo Data") | Pass / Fail / N/A |                                    |
| Recovery_Screen, state 2 (after "Load Demo Data")  | Pass / Fail / N/A |                                    |

## Open issues

| Id  | Description | Affected page or dialog | WCAG criterion | Level (A / AA) | Status (fixed / known issue with planned fix / unresolved) | Planned fix |
| --- | ----------- | ----------------------- | -------------- | -------------- | ---------------------------------------------------------- | ----------- |
|     |             |                         |                |                |                                                            |             |

## Release gate decision

| Field                          | Value                     |
| ------------------------------ | ------------------------- |
| Unresolved Level A/AA failures | none / list the issue ids |
| Release allowed                | yes / no                  |
| Signed off by                  |                           |
| Date                           |                           |
