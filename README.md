# Amada Care Performance

A dark, responsive KPI workspace for Amada Senior Care, North Myrtle Beach. Includes role dashboards, KPI entry, administration, animated charts, weekly averages, period details, CSV exports, JSON backups, and calculated recruiting/scheduling defaults from AxisCare. Version 1.5.2 adds scheduled overtime estimates using the confirmed 40-hour caregiver and caregiver–client rules. It retains weekly formal-termination defaults and the verified-report overtime calculator. It preserves WelcomeHome Marketer defaults, AxisCare start-week hours, standalone-visit handling and recruiting exclusions. All source code is included.

**Status:** Implemented and checked with automated tests. Not deployed or connected to your live AxisCare or WelcomeHome accounts. Live AxisCare/WelcomeHome access, Netlify storage and visual mobile/desktop browser checks still need to be verified after deployment. This environment blocked local HTTP hosting and browser access to local files, so no visual-browser verification is claimed.

## Update to version 1.5.2 — scheduled overtime estimates

AxisCare includes built-in billing/payroll reports and payroll exports in its interface, as described on its [reporting page](https://axiscare.com/features/reporting/). Its public [API documentation](https://static.axiscare.com/api/documentation.html) and [OpenAPI specification](https://static.axiscare.com/api/stoplight/reference/api.yaml), reviewed December 31, 2026, do **not** document endpoints for downloading those finished reports or their overtime totals. Interface reporting features do not establish API availability. No invented report endpoint is called.

Using your confirmed agency rule, this version calculates **scheduled estimates** from the same paginated Visits and available billing/payroll eligibility settings already used for Scheduler defaults:

| Component | Calculation within the Sunday–Saturday start week |
| --- | --- |
| Payroll overtime | For each caregiver, sum payable scheduled hours across all clients. Sum the portions exceeding 40 hours per caregiver. |
| Billable overtime | For each caregiver–client pair, sum billable scheduled hours. Sum the portions exceeding 40 hours for each pair. Hours with different clients or different caregivers are never pooled for this threshold. |
| Unbillable overtime | `max(0, payroll overtime − billable overtime)`, rounded to two decimals. |

Examples: one caregiver with 50 hours at one client gives 10 payroll OT / 10 billable OT / **0 unbillable OT**. One caregiver with 30 hours at Client A and 20 at Client B gives 10 / 0 / **10 unbillable OT**. Two caregivers each working 30 hours with the same client give 0 / 0 / **0**. An exact 40-hour total is not overtime.

Full overnight shifts belong to the week in which their scheduled start falls, including hours after Saturday midnight. Carry-in visits belong to the previous week. Removed visits and open/unassigned visits do not contribute to these caregiver overtime estimates. DNR class does **not** exclude worked/scheduled hours; its existing exclusion applies to the active-caregiver count and the separate time-to-hire metric. Exact duplicate visit rows count once.

These estimates use full scheduled durations. They do not add travel, office/training time or other work outside the API visits, deduct unpaid breaks, apply final payroll adjustments, or reproduce invoice adjustments and payer-specific exceptions. They are KPI estimates, not finalized payroll or invoice calculations. The model treats the stated caregiver–client threshold as applying to the billable scheduled hours returned; any additional client/payer exception needs verified report totals. Review against AxisCare's finished reports before relying on them.

**How to use:** deploy the entire project to your existing Netlify site, preserving `KPI_STORE_NAME`, existing environment variables and your installed logo. No new dependencies, variables or database migration are needed. Reload, open **Enter KPIs → Scheduler → Weekly**, select a completed week, and choose **Refresh from AxisCare** in the weekly schedule panel. Under **Unbillable overtime**, review the two estimated components and the result. A blank, untouched KPI with blank component fields fills automatically. Saved values, zeroes, partial component entries, manual edits and deliberately cleared fields are preserved. Choose **Use scheduled estimate** to replace all three explicitly, then save.

The manual calculator remains available for verified report totals. Editing either component changes its basis to entered report totals; applying that calculator updates the KPI. Reports save both component totals and whether their basis is a scheduled estimate or entered reports. API saves independently verify an estimate against the cached calculation before labeling it **AxisCare schedule estimate**. Matching entered report totals retain **Entered overtime report totals**; manual overrides remain **Manual entry**. Dashboard cards identify when a total includes scheduled estimates; the period detail marks each estimated week. The CSV's existing source/method fields identify the basis alongside the two component columns, and JSON backups retain it.

Missing dates, unknown caregiver assignments, missing client IDs for assigned visits, conflicting duplicates, unavailable eligibility settings, and non-hourly eligible visits withhold affected overtime calculations. Complete components can still be displayed individually, but an incomplete combined estimate never fills the KPI. Missing settings for a known open visit do not block caregiver overtime. Active-caregiver class lookup errors do not block overtime. Existing billable/payroll hours and people counts keep their prior calculations and independent review rules. The scheduling cache advances to a new generation so old results without overtime are not reused. It stores aggregates and review reasons, never caregiver/client IDs, names or visit records.

## Update to version 1.5.1 — terminations and unbillable overtime

Deploy the complete updated project to the **existing Netlify site**. Keep the existing environment variables, `KPI_STORE_NAME` and your installed logo. No new dependencies, environment variables, or database migration are required. The existing AxisCare token needs **Caregivers Read** permission for termination defaults. Reload the app after deploying.

In **Enter KPIs → Scheduler → Weekly**, select a completed Sunday–Saturday week:

- **Caregiver terminations** fills a blank, untouched field with the number of unique caregivers whose formal `terminationDate` falls within that week, including both Sunday and Saturday. Refresh using the **Weekly caregiver terminations** panel. This reads all caregiver pages without an Active filter; it does not depend on having a scheduled visit. Actual terminations of DNR caregivers are included. Inactive status or DNR class alone does not count as a termination. Missing hire dates do not affect this count.
- Saved values, entered zeroes and fields edited or deliberately cleared during a request are preserved. Choose **Use calculated value** to replace an existing count, then save the weekly report. Changing weeks, refreshing, or a scheduling error cannot apply a late termination response to another report.
- Invalid formal dates, conflicting duplicate records, or caregivers explicitly labeled Terminated without a termination date withhold the automatic count for review. An empty, complete caregiver result is a true zero. The API exposes each caregiver's currently stored termination date; rehire history cleared or overwritten in AxisCare cannot be reconstructed.
- **Unbillable overtime hours** uses **max(0, payroll overtime hours − billable overtime hours)** for the same reporting week. Enter the two verified overtime-hour totals from your reports under that KPI and choose **Use calculated overtime**. For example, 35.5 payroll overtime hours minus 8 billable overtime hours gives **27.5 hours**. A negative difference becomes zero. Values are rounded to two decimal places. These are overtime hours, not total payroll/billable schedule hours, dollar costs or premiums.
- The preview does not overwrite the KPI until you apply it. The KPI remains editable. Enter both source totals, or clear both to use direct manual entry. Both source totals are saved with the weekly report, included in backups, and exported as separate CSV columns on the overtime row. The source is **Entered overtime report totals** when the KPI matches the calculation; an override is labeled **Manual entry**. It is never labeled as an AxisCare API default.

The public [AxisCare API documentation](https://static.axiscare.com/api/documentation.html) and its [OpenAPI specification](https://static.axiscare.com/api/stoplight/reference/api.yaml), reviewed December 31, 2026, expose `terminationDate` on caregivers but do **not** document billable-overtime or payroll-overtime hour totals or a report endpoint providing them. Version 1.5.1 therefore could not automatically pull those two totals; version 1.5.2 above adds schedule-based estimates using the subsequently confirmed agency rules. The earlier manual-only calculator did not infer them from regular scheduled hours or a generic over-40 calculation. If AxisCare supplies an official endpoint/schema for the actual report totals, that can be integrated separately.

Termination defaults use a separate authenticated `/api/terminations?start=YYYY-MM-DD` endpoint (GET; POST to refresh) and a six-hour, aggregate-only cache. No caregiver names, IDs, source rows or API tokens are cached or returned. Billing/payroll scheduling defaults continue using their existing endpoint and calculation. A termination-source error leaves the count editable and does not block other fields. Historical saved reports, original goal snapshots, weekly averages, and custom goals/descriptions are retained.

## WelcomeHome quick setup — version 1.5.0

1. Deploy the entire updated project to your existing Netlify site. Keep your logo, existing environment variables and `KPI_STORE_NAME`.
2. Add **`WELCOMEHOME_API_TOKEN`** in Netlify’s **Functions** scope for the correct deploy context, using a WelcomeHome token with read access to your agency’s communities, activity types, and live Activities/Prospects exports. Redeploy after setting it. Never put the token in frontend files, configuration backups or a build-prefixed variable.
3. Open **Administration → WelcomeHome → Load account choices**. Select your agency’s communities. No selection withholds all WelcomeHome defaults, so another office is never included by default.
4. Leave interaction types unselected to count all completed activities, or select the specific types you use as interactions. Leave Assessment types unselected to detect one exact **Assessment** type automatically; select the correct types if no unique match exists.
5. Leave **Verified retained Sale-date export column** blank unless WelcomeHome exposes a verified date recording entry into **Sale** that remains available after later stage changes. Current Sale stage alone cannot identify the week. `updated_at`, `status_changed_at`, and generic `stage_changed_at` are rejected as substitutes.
6. Save settings, open **Enter KPIs → Marketer → Weekly**, choose the Sunday–Saturday reporting week, and select **Refresh from WelcomeHome**. Review the defaults, use **Use calculated value** to replace a previously entered value, and save the report.

| New weekly KPI | Source and definition | Automatic support |
| --- | --- | --- |
| Interactions · completed | WelcomeHome activities with `completed_at` inside the reporting week; all or selected activity types | Yes, with live export read access |
| New leads | Prospect `created_at` inside the week, excluding drafts, discarded and merged records | Yes, with live export read access |
| Assessments performed | Activities of the exact Assessment type(s), dated by completion | Yes, with live export read access |
| Client agreements · Sale | Your definition: prospects reaching Sale, counted once per prospect by a verified retained Sale milestone date | Conditional; otherwise manual |

These are four additional weekly KPIs with editable goals and dashboard trends. Existing contacts/day, referrals, new clients and assessment-to-sale cohort conversion keep their original definitions and goals. Weekly agreement totals divided by weekly assessments would mix cohorts, so that ratio is not substituted for your existing conversion KPI.

The official [WelcomeHome API documentation](https://crm.welcomehomesoftware.com/api-docs/index.html) exposes completed activities, activity types, a current prospect `stage_id`, and live export tables. The downloaded [OpenAPI specification](https://crm.welcomehomesoftware.com/api-docs/v1/swagger.yaml) does not document a Sale-stage transition timestamp/history. The optional mapping does not claim such a column exists in your account; verify it with WelcomeHome before selecting one. Otherwise enter the verified weekly Sale total manually. No CRM stages or records are changed by this integration.

## 1. Try it first

Open the separately supplied `Amada_KPI_Demo.html` in a modern browser. It is a self-contained, offline demo with clearly labeled sample data. It does not connect to your live database.

For a local demo using the project files, install Node.js 22 LTS or newer from [nodejs.org](https://nodejs.org/), open Terminal in this `amada-kpi` folder, and run:

```sh
npm run demo
```

Open `http://127.0.0.1:5173/?demo=1`. No package installation is needed for this demo. Stop the local server with Control+C. Demo changes are stored in that browser's local storage. The HTML demo and local server have separate browser storage. When browser storage is unavailable, the demo operates in memory and resets when closed.

The live app starts empty. Sample records are never inserted into the shared database. Weekly Recruiting reports calculate sample hire totals and source counts; monthly reports also calculate retention defaults from fictional employment records; use the same screens to review or reapply defaults in the live app.

## 2. White transparent logo

The requested image could not be downloaded through the attachment transfer in this session. This ZIP therefore still contains the text placeholder, not the exact uploaded logo. No substitute image has been generated.

To install the white transparent logo manually:

1. Save the uploaded PNG as `public/amada-logo.png`. If the actual file is WebP, keep that format and name it `public/amada-logo.webp`.
2. Commit the file with the rest of the project and redeploy, or run `npm run build`.
3. The build automatically selects the PNG first, then the WebP if no PNG exists. It copies the image unchanged into `dist`. The interface preserves transparency and does not add a white background plaque.

For the unbuilt local demo server, also set `BRAND_LOGO` in `public/brand.js` to `/amada-logo.png` (or `/amada-logo.webp` as appropriate).

To regenerate the offline HTML demo after adding the image, create an `outputs` folder alongside this project, then run `node scripts/demo-file.mjs` inside this project. The image will be embedded unchanged in `../outputs/Amada_KPI_Demo.html`.

## 3. Deploy to Netlify — recommended GitHub method

Netlify hosts the frontend, runs the API functions, and supplies the Blobs key/value database. There is no separate Firebase, MongoDB, or database account to configure.

1. Extract the source ZIP. Use the folder containing `package.json` and `netlify.toml` as the project root.
2. Add your logo as described above.
3. Create a **private GitHub repository** and upload the contents of this project folder. Include `public`, `server`, `scripts`, `tests`, `netlify`, `package.json`, and `netlify.toml`. Do not upload `.env`, `node_modules`, or private exports/backups.
4. Sign into [Netlify](https://app.netlify.com/), create a project by importing that GitHub repository, and use:

   | Setting | Value |
   | --- | --- |
   | Base directory | Repository root; use `amada-kpi` only if that folder itself was uploaded |
   | Build command | `npm run check` |
   | Publish directory | `dist` |
   | Functions directory | `netlify/functions` |
   | Node version | `22` |

   These settings are already specified in `netlify.toml`. Netlify installs the production dependency automatically before building. `npm run check` runs the tests and then creates `dist`.

5. In the Netlify project's environment-variable settings, add these server-only values. Include the **Functions** scope when the UI offers scope selection; all scopes is also fine.

   | Variable | What to enter |
   | --- | --- |
   | `APP_ACCESS_CODE` | Your shared team access code; any nonblank value is accepted |
   | `SESSION_SECRET` | A random secret of at least 32 characters; keep this in Netlify |
   | `KPI_STORE_NAME` | Optional; defaults to `amada-kpi-v1` |

   Generate a suitable secret locally with:

   ```sh
   node -e "console.log(require('node:crypto').randomBytes(32).toString('hex'))"
   ```

   Use a different value for the team access code. Never place either secret into frontend JavaScript or GitHub. The team code is entered once per browser session and lasts eight hours. There are no individual users, roles, or passwords to maintain.

6. Trigger a new deployment after adding or changing environment variables. Until the two required variables are configured, the API stays closed and displays setup instructions.
7. Open the project's **HTTPS** Netlify URL, enter the team access code, and create your first report. To enable automatic retention defaults, complete the optional AxisCare setup below.
8. Open the same URL on a second device, enter the same code, and confirm the report is visible after refreshing. Test an edited goal and a report save before putting the app into regular use.

**Deploy the full project, including functions. Uploading only `dist` with Netlify Drop will not install the backend.**

The Free plan may cover a small team's usage, but free hosting has usage limits. Check the current [Netlify pricing](https://www.netlify.com/pricing/) and your usage dashboard. This is not a guarantee of unlimited free service.

### Shared access-code setup

In version 1.1.1, `APP_ACCESS_CODE` accepts any nonblank shared code. The old 12-character check has been removed from both the form and API. `SESSION_SECRET` is a separate setting and still needs at least 32 characters for signing the session cookie.

A setup error identifies the exact variable that is missing, blank, or too short without displaying its value. In Netlify, ensure the variables have values in the context you are opening (usually **Production**) and include **Functions** scope when scopes are selectable. Variables listed only for Builds, or values supplied only for a preview/development context, will not configure the production function. Environment changes require a new deployment; refreshing an older deploy does not apply them.

### Connect AxisCare for automatic recruiting defaults

This integration is implemented, but agency credentials have not been supplied or tested live.

1. Use an AxisCare API token with **Caregivers Read** for recruiting and **Visits Read** plus **Schedules Read** for scheduler defaults. If API-token administration is unavailable in your account, ask AxisCare to enable API access.
2. In **Netlify → project environment variables**, add the following server-only values, with Functions scope (or all scopes):

   | Variable | Value |
   | --- | --- |
   | `AXISCARE_SITE_NUMBER` | The numeric site number from your AxisCare address, e.g. `12345` from `https://12345.axiscare.com` |
   | `AXISCARE_API_TOKEN` | Your agency's read-only API token |
   | `AXISCARE_API_VERSION` | Optional caregiver API version; defaults to `2026-02-06`. Visits and Schedules use their separately documented `2023-10-01` version. |

3. Redeploy the complete project. No credentials go into the frontend, source repository, or chat.
4. Open **Enter KPIs → Recruiting → Weekly** and select a completed Sunday–Saturday week for hire totals, source counts, and time to hire. Choose **Monthly** for monthly hiring and retention defaults. Open **Scheduling → Weekly** for hours, active clients, and active caregivers. The app fetches caregiver records server-side and fills only blank, untouched fields.
5. Review hire totals, referral sources, and monthly retention numerator/denominator percentages. Save the report to update the saved KPI cards. Enter counts directly for a manual adjustment, or choose **Use calculated value** to reapply a default.
6. Compare one week and one month's calculation with a known AxisCare roster before regular use. Verify that the API's unfiltered caregiver list includes terminated records and that hire/termination dates are maintained. Current active status is never used to exclude caregivers.

Opening a report does **not** overwrite saved values. Values you start typing while an API request runs are also preserved. The **Refresh from AxisCare** button requests a new calculation and leaves existing counts in place until you explicitly choose to apply them. A completed report remains unchanged until you save it.

The calculation includes **monthly workforce retention** and the existing **30-, 60-, 90-, 180-day, and one-year** milestone rates. The new monthly workforce KPI starts without a goal; set one in Administration if desired. Existing configurations automatically gain it while preserving their goals and report history.

Monthly and weekly calculations, and completed dashboard date ranges, are cached for up to six hours per period. Dashboard ranges ending today use a 15-minute cache. Refresh bypasses the cache. Only aggregate counts, referral-source labels, calculation timestamps, and data-quality counts are stored. Individual hired-caregiver names, IDs, contact details, and employment-date rows are not persisted or sent to the browser. A referral-source label may itself contain the name of a referring person, as recorded in AxisCare. Saved reports and CSV exports record whether their retention, hire, time-to-hire, source counts, and scheduling values match the latest available AxisCare calculation or were entered manually.

If the caregiver API is unavailable, incomplete, or has a pagination error, no partial recruiting defaults are applied. Scheduling also requires a complete dated-visit response. If only schedule metadata fails, complete people counts can still be filled while hour defaults remain withheld. Missing/invalid hire dates block automatic defaults because the eligible denominator cannot be known. Missing termination dates on records labeled `Terminated`, invalid termination dates, and termination dates preceding hire dates block affected calculations. Correct the source records or enter verified counts manually. Inactive status by itself does not reduce retention.

### Hiring and referral sources for each reporting period

Version 1.2.0 uses the caregiver API's `referredBy.name` and `referredBy.type` fields. It does not need a separate referral-source API permission or another token.

- Select a completed **Weekly Recruiting** report for Sunday through Saturday, or a completed **Monthly Recruiting** report for the first through last calendar day. Every caregiver whose valid `hireDate` falls within those inclusive boundaries is included once by caregiver ID, including anyone who later became inactive or terminated. This counts new hires during the report period; milestone-retention cohorts are calculated separately for monthly reports.
- **Source of Hire** receives one editable row per referral-source label with the number of hires from that source. Labels are trimmed and repeated whitespace/case variations are grouped together. Source names are retained as recorded in AxisCare.
- If the referral name is blank, the referral type is used. If both are blank, the hire is counted under **Not recorded**. Missing sources therefore do not disappear from the total.
- A blank **Caregivers hired** field also receives the total from the same roster so that source counts reconcile. Saved counts, saved source rows, partial entries, and fields you edit while a request runs are preserved. Choose **Use calculated value** under the relevant field to replace it explicitly.
- A mismatch between an existing hire total and the new source counts is highlighted and must be reconciled before saving. Reapplying source rows does not silently change the separate hire-total field.
- No hires produces a reported hire count of zero and an explicit empty source list, rather than a fictitious recruitment channel.
- The dashboard **Hiring sources** panel queries AxisCare for the exact dates selected at the top of the dashboard. It shows the total hired, every source with its hire count and percentage, and the calculation time. The list scrolls when needed; it does not truncate to six sources. It includes missing labels as **Not recorded** and counts caregivers hired on both boundary dates. It does not add weekly and monthly saved totals together.
- Up to 200 source labels of at most 200 characters each are supported in one report. If source records conflict or exceed those limits, the automatic values are withheld for review; names and counts are not silently truncated.

The **Refresh from AxisCare** button refreshes the defaults for the current weekly or monthly report. It does not overwrite existing entries. Review and save to update saved KPI cards. The dashboard's separate **Refresh sources** button refreshes its exact-date AxisCare count without editing any report. Existing retention calculations and goals, and the shorter-access-code fix from version 1.1.1, are preserved. The aggregate cache version changes automatically so an older retention-only cache cannot hide the new source fields.

### Weekly hiring and dashboard reporting in version 1.3.0

- **Caregivers hired · weekly** and **Source of hire · weekly** are added once to existing configurations. They use separate IDs (`hired-weekly`, `sources-weekly`) and leave monthly hiring goals, archived settings, saved reports and historical goal snapshots intact. No weekly hiring goal is assumed; set one in Administration if desired.
- A weekly hire date is counted from Sunday through Saturday, even across month and year boundaries. Its report is due the following Monday. Retention percentages remain monthly.
- Weekly hire totals and source counts must reconcile when both are entered. Saved zeroes, saved rows, partial input, manually edited values and deliberately cleared fields are preserved. A zero-hire week can be saved as zero hires with an empty source list.
- The dashboard source panel supports previous week, previous month (the default), month/quarter/year to date and custom ranges. Unlike saved KPI cards, it filters individual hire dates directly rather than assigning whole reports by their period-end dates.
- The source panel can show current or historical AxisCare calculations before a report is saved. Manual overrides in saved reports are reflected in KPI cards and CSV exports; they do not rewrite AxisCare's direct source panel.
- If AxisCare is disconnected or fails, the panel clearly labels its saved-report fallback and coverage. It uses weekly reports for an exact Sunday–Saturday range, otherwise monthly reports included by month-end. It never combines overlapping weekly and monthly counts. A fallback is not a complete count for arbitrary dates.
- Missing or invalid hire dates and conflicting duplicate records withhold automatic counts. Failed or partial pagination never produces an apparently complete result. Referral-source names are escaped before display.
- Dashboard results have separate cache keys for each date range. Refresh bypasses the cache, and a late response for an older range cannot replace the current range. Weekly defaults have their own cache keys and cannot fill a monthly or different-week report.
- Both `/api/hiring` and `/api/retention` require the shared workspace session. AxisCare credentials and caregiver employment rows remain server-side. Only calculated counts, referral-source labels and timestamps reach the browser.

### Time to hire and scheduling in version 1.4.0

The new calculations use the existing AxisCare connection. Keep `AXISCARE_SITE_NUMBER` and `AXISCARE_API_TOKEN` in Netlify’s **Functions** scope. The token needs **Caregivers Read**, **Visits Read**, and **Schedules Read** for all features. Update the token’s permissions or replace it in Netlify as needed, then redeploy the entire project.

**Time to hire**

Weekly and monthly Recruiting reports can prefill **Average time to hire**. For each caregiver whose **hire date** falls within that report’s inclusive dates, who has a start date and does not have current caregiver class code **DNR**:

`startDate − interviewDate = calendar days to hire`

Add those days for the eligible cohort and divide by the number of caregivers in that same eligible cohort. Exclude caregivers with no start date and caregivers with current class code DNR from both total days and the denominator. The form stores **total days** and **caregiver count** so dashboard rollups remain weighted by caregivers. For example, 8 days and 12 days for two hires fills 20 total days / 2 hires = **10 days**.

The default goal is 10 days or less; an existing customized monthly goal is preserved. Current Active/Inactive status and later termination do not remove someone from the hiring cohort. A start date after the report’s end can be included once that date has occurred; the cohort is assigned by hire date. Blank, null or absent start dates are exclusions, not errors, even when the interview date is also missing. DNR is matched by class code, regardless of its label. A future start date, missing/invalid interview date for an included hire, a nonblank invalid start date, reversed date pair, unknown hire date for a potentially included hire, unverified class codes or conflicting eligible duplicate withholds this field for review. Other complete hiring/source defaults can still be used. A period with no eligible hires is **N/A**, represented by 0/0, rather than a zero-day hire time. Overall hire totals, hiring-source counts and formal-termination retention keep their own cohorts and include these excluded caregivers when otherwise eligible. The field shows the two exclusion counts. A person meeting both exclusions is counted under DNR once. Class membership is current when refreshed; historical class changes are not inferred.

**Weekly averages**

Dashboard weekly KPI cards and detail dialogs show a separate average across numeric reported weeks in the selected dashboard range. Weekly report entry also includes a **Saved weekly averages** panel for that same date range. An entered zero counts; blank weeks and N/A rates do not. For example, 6, 0, and 2 hires with one missing week yields **8 / 3 = 2.67 hires/week**.

These averages do not replace totals, latest census snapshots, goal comparisons or weighted overall rates. For ratio KPIs, **mean weekly value** gives each numeric weekly rate equal weight, while the primary combined result continues to weight the underlying numerator and denominator. Averages use saved reports; an unsaved draft is excluded.

**Scheduling defaults**

Open **Enter KPIs → Scheduling → Weekly**, choose a completed Sunday–Saturday period, and review:

| Field | Calculation |
| --- | --- |
| Billable hours | Full scheduled hours for non-removed hourly visits starting in this week and eligible under an explicit visit `doNotBill` flag when supplied, otherwise the linked schedule’s setting. Includes open visits and the full overnight shift, even after Saturday midnight. |
| Payroll hours | Full scheduled hours for non-removed hourly visits starting in this week, with an assigned caregiver and an explicit visit `doNotPay = false` flag when supplied, otherwise a linked schedule with `doNotPay = false`. Uses the same start-week attribution as billing. |
| Active client census | Distinct client IDs with at least one non-removed scheduled visit overlapping the reporting week, including open visits. |
| Active caregivers · scheduled | Distinct assigned caregiver IDs on those visits, excluding current class code DNR; current Active/Inactive status is otherwise ignored. |
| Active-caregiver goal | Exactly the active client census entered in the same weekly report. Missing census leaves the dynamic target unresolved. |

The people counts use **scheduled participation during the week**, as requested. They do not count everyone currently marked Active. Several visits for one person count that person once. The caregiver KPI uses the latest reported weekly snapshot on the main dashboard, with an additional average of reported weekly values. Its dashed chart target follows each week’s own client census.

Hours use the full duration between `scheduledStartDate` and `scheduledEndDate` for shifts whose scheduled start is Sunday 00:00 through just before the following Sunday 00:00 in **America/New_York**. Both billable and payroll hours belong entirely to the start week, as requested. A Saturday 10 PM–Sunday 6 AM shift contributes all 8 hours to the starting week and zero hours to the next. Carry-in visits contribute to client/caregiver participation counts only. No parent schedule is requested for a carry-in solely for this week’s hour calculation. Boundary conversion accounts for daylight-saving changes. One day of padding is requested on either side to retain the overnight participation comparison. Removed visits are excluded. Identical duplicate visit IDs count once; conflicting duplicates withhold affected defaults.

The API supplies scheduled durations and available eligibility settings, rather than final invoice/payroll adjustments. Explicit per-visit boolean flags take precedence when returned; otherwise positive parent schedule references supply the fallback. Standalone visits cannot inherit settings from schedule number zero. Review unpaid breaks, travel, overtime adjustments, visit-specific changes and other differences against your final reports before saving. Daily and fixed-rate visits require manual hour review because those billing/pay arrangements cannot safely be converted into hours from this data alone.

**Historical schedule limitation:** the documented schedule list returns schedules for currently active clients and may omit older schedules. The app uses dated visits for historical participation counts and requests their referenced schedule IDs directly for eligibility flags. If a dated visit has no complete visit-level flags and cannot be matched to usable parent settings, its affected hours are withheld instead of assuming it is billable/payable. Complete client/caregiver counts can still fill. Schedule flags reflect the settings available when fetched; changes since the reporting week also require reconciliation. Current schedules are never expanded to fabricate past visit occurrences.

All defaults fill blank, untouched fields only. Saved values, zeroes, partial ratios and edits made while requests run are preserved. **Refresh from AxisCare** updates available calculations; **Use calculated value** explicitly replaces one field. Review and save before KPI cards or weekly averages change. Missing metadata is shown under the affected field, and manual entry remains available.

Scheduling has its own aggregate-only cache for each reporting week, lasting up to six hours. Refresh bypasses it. No visit, client or caregiver rows, names, coordinates, memos, rates or credentials are sent to the browser or stored in the KPI database. Saved provenance records whether submitted values match the available calculation. A referral-source label remains the separately requested exception and can contain a person’s name as entered in AxisCare.

The implementation follows the official [Caregivers API](https://static.axiscare.com/api/documentation.html#/operations/get-api-caregivers), [Visits API](https://static.axiscare.com/api/documentation.html#/operations/get-api-visits), and [Schedules API](https://static.axiscare.com/api/documentation.html#/operations/get-api-schedules). Live responses and reconciliation with your agency reports still need verification after deployment.

### Exclude DNR caregivers from active counts (version 1.4.3)

The **Active caregivers · scheduled** KPI excludes any scheduled caregiver with the current AxisCare caregiver class code **DNR**, labeled **“Exclude from all shift recommendations.”** The code identifies this rule; a matching label on another class code does not qualify.

The calculation is the number of distinct caregivers assigned to non-removed visits overlapping the reporting week, minus those currently in the DNR class. A caregiver with several visits is counted or excluded once. The goal still equals the same week’s active client census.

Within Scheduling, this exclusion applies only to the active-caregiver count. Their visits still contribute to scheduled billable/payroll hours when otherwise eligible. Client census, hires, referral sources and formal-termination retention calculations keep their existing rules. Time to hire separately excludes DNR, as described above.

The server reads the complete paginated caregiver set filtered by `classCodes=DNR` without an Active-status filter. It uses the existing **Caregivers Read** permission and the caregiver API version setting. It temporarily retains the matching IDs to calculate exclusions, then stores and returns only aggregate counts. The status panel reports how many scheduled caregivers were excluded.

If the class lookup is denied, fails, has unsafe/changed pagination or returns incomplete data, the active-caregiver default is withheld for review. A partially read DNR list is never treated as complete. Billable/payroll hours and client census can still fill independently when their own data is complete.

Class membership reflects AxisCare **when refreshed**; historical class-change dates are not inferred. The same current DNR rule therefore applies when calculating an older report. Already-saved reports are preserved until you explicitly review and save them again. Saved calculation provenance distinguishes the new DNR-filtered method from earlier counts.

**Rejected schedule requests and real-time reconciliation**

A message saying that none of the referenced schedules could be retrieved, followed by **“AxisCare did not return complete schedules data”**, came from a non-200 upstream response. The new warning includes the HTTP status and the request mode (schedule ID or date range), without exposing the response body, IDs or credentials. For HTTP 422, only recognized parameter names mentioned in AxisCare’s documented `errors` strings are shown; private values and arbitrary messages are discarded. A zero reference is never sent to the Schedules endpoint and is never treated as automatically billable or payable. Instantiated standalone visits are read by their full visit key; missing flags or unreadable references receive a separate explanation.

Schedule-ID batches rejected with HTTP 400, 413, 414 or 422 are retried in smaller groups within the existing request/time limits. A single ID still rejected with HTTP 400/422 is retried with both its ID and the reporting dates, using documented filters. Returned records must still match the exact reference; records with other IDs are ignored. If ID-mode validation or server failures leave references unresolved, a bounded date-mode catalog request can recover matching schedule settings. Only records matching the actual dated-visit references are used. Permission and rate-limit failures do not trigger extra catalog requests. A successfully recovered result clears the resolved warning; missing settings keep the affected defaults withheld.

The optional **Compare with the AxisCare readout** panel shows:

- Visits overlapping the reporting week, which is the client/caregiver participation scope.
- Visits starting inside that week, which is the billable/payroll hour scope.
- Carry-in visits from the prior week and starting visits extending into the next week.
- Scheduled duration clipped to the week boundaries.
- Full scheduled duration for visits starting within the week.
- Rounded visit-duration hours for those starting visits, when the API supplies complete rounded start/end timestamps.

This makes a one-visit difference at a week boundary visible. For the supplied December 20–26, 2026 comparison, 118 overlapping visits versus 117 starting visits is one carry-in. Full starting scheduled duration and clipped duration were both 851 hours; rounded starting duration was 855 hours. The start-week change alone therefore does not explain the four-hour scheduled-versus-rounded difference. The comparison is informational; it does not populate financial totals from a duration-only figure. Hour values display two decimal places so quarter-hour figures remain exact.

| AxisCare readout label | KPI reference |
| --- | --- |
| billable | Billable hours |
| payable | Payroll hours |
| scheduled | Separate planned-duration comparison |

Confirm the same week and source filters when comparing. The comparison does not establish that the public API reproduces every agency-specific real-time report rule. Billable/payable eligibility must still be retrieved and reviewed. The DNR-filtered caregiver count can also be lower than the unfiltered caregiver readout.

To apply:

1. Merge and deploy the full updated project, including `server/axiscare-scheduling.mjs`, `server/axiscare-visit-settings.mjs`, `public/domain.js`, `public/app.js` and `public/retention.css`, plus the updated package, tests and guide. Keep your logo, environment variables and `KPI_STORE_NAME`.
2. Ensure the existing AxisCare token has **Caregivers Read**, in addition to Visits/Schedules Read. No new environment variable is required for the DNR rule.
3. Reload the app and choose **Refresh from AxisCare** in the weekly Scheduling report. New cache namespaces bypass earlier zero-reference, clipped-hour and time-to-hire calculations. Refresh Recruiting reports as well to review the new time-to-hire cohort.
4. Confirm the displayed DNR exclusion count and the number of visits starting this week. Existing entered values remain intact; use **Use calculated value** under a field to replace an old value, then save. For time to hire, apply the new total days and eligible caregiver count together using its **Use calculated value** button.

The offline demo illustrates the rule with fictional class membership. Automated checks cover duplicate visits, current inactive DNR caregivers, matching by code rather than label, complete class pagination, failed/partial lookups, unchanged hour/client totals and saved-value preservation. Agency data must be checked after deployment.

### Missing billing/payroll settings and clearer review warnings (version 1.4.2)

A message such as **“AxisCare calculated … from 108 scheduled visits. Some defaults need review”** means the dated-visit pull completed but one or more calculated fields could not be verified. It does not mean the 108 visit records were discarded. Read the named field warnings before saving.

When **Billable hours** says billing flags could not be verified and **Payroll hours** says payroll flags could not be verified, the app could not match every relevant dated visit to usable `doNotBill` and `doNotPay` settings. A schedule list constrained by report dates may not include every older recurring parent schedule needed by those visits.

Version 1.4.2 reads the schedule IDs attached to the actual in-week visits and requests those schedules directly through the documented `scheduleIds` query. It does not filter parent schedules by the reporting week. Removed visits, visits wholly outside the week, and duplicate parent IDs do not cause unnecessary lookups.

Requests use bounded batches. If AxisCare returns 404 for a batch containing an unavailable schedule, the app splits the batch to retrieve the remaining schedules. A genuinely unavailable schedule still leaves its affected hour calculation withheld. A 404, network error, incomplete pagination or missing flag is never treated as permission to assume a billable/payable value. The same agency-host, endpoint, pagination and filter checks from version 1.4.1 remain enforced, including the exact requested schedule-ID set when it is echoed in a page link.

The status panel now shows:

- How many dated visits were included and how many referenced schedules were found.
- Exactly which active KPIs need review.
- The number of unique visit records affected for each field, with the reason.
- Which calculated defaults are available, such as client census and active caregivers.

Only aggregate counts and messages are shown; visit IDs, schedule IDs and personal details remain server-side. Archived KPIs do not produce a top-level warning for fields that are no longer shown. Saved and manually entered values are preserved.

**Remaining historical-data limitation:** the documented AxisCare schedule endpoint only returns schedules belonging to currently active clients. Some older/deleted/inactive-client schedules can remain unavailable even when requested by ID. If settings still cannot be retrieved, use the relevant verified historical AxisCare billing/payroll totals for manual entry. Client/caregiver counts can still be calculated from the complete dated visits.

To apply this update:

1. Merge the updated project into your existing repository. This release changes `server/axiscare-scheduling.mjs`, `public/domain.js`, `public/app.js` and `public/retention.css`, plus the package version, tests and this guide. Preserve your logo and existing project customizations.
2. Deploy the full project to the same Netlify site, keeping your current environment variables and `KPI_STORE_NAME`. Unlike the backend-only 1.4.1 pagination repair, this release also updates the frontend.
3. Reload the app, select the completed week, and choose **Refresh from AxisCare**. The new aggregate-cache version bypasses earlier cached metadata warnings.
4. Review available defaults and the named reasons for any remaining blocked fields. Choose **Use calculated value** to replace an existing field explicitly, then save when verified.

The regression checks cover direct parent-ID lookups, mixed available/unavailable batches, ID-preserving pagination, request limits, affected-visit counts, warning visibility, escaped labels/messages, saved-value preservation and complete people counts. Live verification is required after redeployment.

### Scheduling pagination repair in version 1.4.1

This patch fixes the message **“AxisCare returned an unsupported scheduling pagination parameter”** and the associated **502** response from `/api/scheduling`. The earlier backend accepted only `pageToken` beyond the reporting dates. It could therefore reject a valid continuation URL containing other pagination controls.

The fixed reader follows the continuation query supplied by AxisCare on the same agency host and the same Visits or Schedules endpoint. It preserves opaque parameter values and their order. Empty echoed record filters are accepted; populated extra record filters and changed explicit date bounds are rejected. Redirects, foreign hosts, credential-bearing URLs, endpoint changes, repeating pages, incomplete responses and the existing request limits remain protected. Repetition checks use a canonical copy without changing the actual URL sent to AxisCare.

The scheduling calculation cache uses a new namespace, so an earlier cached pagination warning cannot hide the fix. Saved reports, goals, recruiting calculations and environment variables are unchanged.

To apply this repair to an existing deployment:

1. From the updated source ZIP, replace `server/axiscare-scheduling.mjs` in your existing project. The ZIP also includes updated `tests/scheduling-api.test.mjs`, `package.json` (version `1.4.1`) and this guide. No frontend code changes are required for this patch.
2. Commit/push the updated files or deploy the full existing project with Netlify CLI. The deployment must include the backend function; keep your current logo assets, environment variables and `KPI_STORE_NAME`.
3. After the deployment succeeds, reload the app. Open **Enter KPIs → Scheduling → Weekly**, select the week, then click **Refresh from AxisCare**.
4. Review the calculated defaults and save when ready. Saved/manual values are preserved; choose **Use calculated value** for an existing field that you want to replace.

The console location `app.js:52` identifies the frontend fetch call. A 502 with this pagination message is the backend’s upstream-data error response, not independent evidence of a Netlify outage. A different 502 message can have another cause, so retain its response text if the error changes after deployment.

The regression checks exercise extra pagination names and opaque cursors, both paged collections, empty echoed filters, date/filter constraints, token destination checks, reordered repeated URLs, cached warnings, and preservation of saved reports. Live agency verification is still performed after redeployment.

### Update an existing deployment

Replace the project code with this version and redeploy on the **same Netlify site**, keeping `KPI_STORE_NAME`, your existing environment values, and any intentional local customizations. Shared reports stay in the same store. Add the AxisCare variables above to enable defaults. No data migration command or database reset is needed. Configuration upgrades add the new weekly time-to-hire and active-caregiver KPIs once, preserving custom goals, archived settings and report history. Back up the workspace before merging code changes. Version 1.1.1 removes the 12-character access-code minimum from both the form and API. A nonblank shared code is required; SESSION_SECRET still requires at least 32 characters.

### Alternative: deploy from Terminal

From the project folder:

```sh
npm install
npx netlify-cli login
npx netlify-cli init
```

Create/link the Netlify project when prompted. Copy `.env.example` to `.env`, set your own values there, and then run:

```sh
npx netlify-cli env:import .env
npx netlify-cli deploy --build --prod
```

Keep `.env` private. If you use Git, commit the `package-lock.json` generated by `npm install` for repeatable dependency installations. A lockfile is not included here because package downloads were unavailable in the build environment.

## 4. Day-to-day use

**Dashboard:** Opens to the prior calendar month. Choose previous week, current month, last three full months, quarter to date, year to date, or custom dates. Filter by role. All active KPIs have actuals, reporting coverage, goals, and trend charts. Open a KPI card to inspect every period's exact values, including missing reports and historical targets.

The larger charts show billable-hour trends and recruitment-channel shares. Count metrics use bars; continuous quantities and rates use lines. Goal lines are dashed. The underlying tables make every chart's values accessible. Animations respect the device's reduced-motion preference.

**Enter KPIs:** Select a role, then Weekly or Monthly. The default is the latest report already due. Choose older completed periods to backfill or correct data. Enter a true zero as `0`; leave an unreported value blank. Saves update the same role/period instead of creating duplicate reports.

**Administration:** Shows a summary for every role and lets the team add KPIs, change names/help text/goals, and switch tracking on or off. Switching tracking off archives the KPI. Re-enable it to view its historical charts again. To change cadence, unit, or calculation, archive the original and add a new KPI so unlike measurements are not mixed.

All users share the same access and can edit goals and reports. The Administration tab is an organizational view, not a separate permission level. There is no person-level audit trail or automatic real-time push; use Refresh to load another person's latest changes.

CSV export includes the selected role filter, actual reporting periods, numerator/denominator counts, sources, and historical goals. Annual and quarterly metrics include their explicitly labeled rollup periods. JSON Backup exports the entire workspace, including archived definitions. There is no one-click backup restore in this version; retain backups for recovery or developer-assisted import. Backups contain business data, so save them privately.

## 5. Reporting calendar and calculations

- Agency timezone: **America/New_York**, including daylight-saving changes.
- Weekly period: Sunday through Saturday, due the following Monday.
- Monthly period: prior calendar month, due the first Monday of the new month.
- Completed periods can be entered before their due Monday. Current incomplete periods cannot be saved.
- In a dashboard date range, a week belongs to the range when its **Saturday** falls inside it. A month belongs when its **last day** falls inside it. This avoids splitting or prorating weekly totals.
- A prior-month view can therefore include a week beginning in the preceding month, while excluding a week ending in the next month. The interface and CSV show exact dates.
- Goal comparison totals include reported periods only. Missing periods stay blank and reduce coverage; they never become zeros. A goal-met result with incomplete coverage does not imply all periods were reported.
- Percentage metrics use eligible numerator/denominator counts. Across months or weeks, totals are divided to calculate a weighted rate. A zero denominator produces no percentage; an explicitly saved 0/0 counts as reported with no eligible observations.
- Average contacts/day and average time to hire are also weighted from totals and counts.
- New reporting periods capture their current goal when first saved. Editing a saved report retains its existing goal snapshot. Changing settings does not rewrite earlier goals.
- Where non-additive goals change during the selected range, combined rates are labeled Tracking and exact historical targets appear in the detail table. Latest-snapshot KPIs compare the latest reported value with that same period’s goal.
- Payroll's maximum equals that same week's billable hours minus 160, with a floor of zero. Without billable hours there is no calculated target.
- Census and active-caregiver totals use the most recent reported week, never a sum. Their separately labeled weekly averages use all numeric reported weeks.
- Quarterly events and annual nominations are entered as monthly counts. Their dashboard totals start at the selected end date's calendar quarter/year and run through that date; they are labeled QTD/YTD.

## 6. Starting KPI definitions

Where you did not specify a cadence, these are editable starting assumptions. Contacts/day uses a minimum of 10 and stretch goal of 15; exceeding 15 still meets the goal. The two references to 90 days / 3 months retention are one measure. Milestones labeled 90 and 180 days use exact elapsed days; one-year retention uses the first calendar anniversary.

| Role | KPI | Entry cadence | Starting goal |
| --- | --- | --- | --- |
| Marketer | Average contacts/day | Weekly | 10 minimum; 15 stretch |
| Marketer | Referrals | Weekly | At least 4 |
| Marketer | Assessment-to-sale conversion | Weekly | At least 75% |
| Marketer | New clients | Weekly | At least 3 |
| Marketer | Interactions · completed | Weekly | No goal yet |
| Marketer | New leads | Weekly | No goal yet |
| Marketer | Assessments performed | Weekly | No goal yet |
| Marketer | Client agreements · Sale | Weekly | No goal yet |
| Marketer | Hours added following condition changes | Monthly | None yet |
| Scheduler | Billable hours | Weekly | At least 1,000 |
| Scheduler | Payroll hours | Weekly | At most billable minus 160 |
| Scheduler | Caregiver terminations | Weekly | None yet |
| Scheduler | Active client census | Weekly snapshot | None yet |
| Scheduler | Active caregivers · scheduled | Weekly snapshot | Equal same-week active client census |
| Scheduler | Missed shift hours | Weekly | None yet |
| Scheduler | Unbillable overtime hours | Weekly | Strictly less than 40 |
| RN / Client Care Coordinator | Client call cycle | Weekly | At least 30 |
| RN / Client Care Coordinator | Client / intake assessments | Weekly | At least 3 |
| RN / Client Care Coordinator | Assessment-to-sale conversion | Weekly | At least 75% |
| RN / Client Care Coordinator | End of care | Weekly | None yet |
| RN / Client Care Coordinator | RN assessments | Weekly | None yet |
| RN / Client Care Coordinator | Hours added | Weekly | None yet |
| Recruiter & Retention Manager | Caregivers hired | Monthly | At least 16 |
| Recruiter & Retention Manager | Caregivers hired · weekly | Weekly | No goal yet |
| Recruiter & Retention Manager | Average time to hire · weekly | Weekly | At most 10 days |
| Recruiter & Retention Manager | Source of hire · weekly | Weekly | Hires by channel |
| Recruiter & Retention Manager | Monthly workforce retention | Monthly | None yet |
| Recruiter & Retention Manager | 30-day retention | Monthly | At least 50% |
| Recruiter & Retention Manager | 60-day retention | Monthly | At least 45% |
| Recruiter & Retention Manager | 90-day retention | Monthly | At least 20% |
| Recruiter & Retention Manager | 180-day retention | Monthly | At least 15% |
| Recruiter & Retention Manager | 1-year retention | Monthly | At least 13% |
| Recruiter & Retention Manager | Source of hire | Monthly | Hires by channel |
| Recruiter & Retention Manager | Contacts & engagement interactions | Weekly | At least 30 |
| Recruiter & Retention Manager | Average time to hire | Monthly | At most 10 days |
| Recruiter & Retention Manager | Placement after orientation | Monthly | At least 98% |
| Recruiter & Retention Manager | Recognition participation | Monthly | None yet |
| Recruiter & Retention Manager | National Caregiver Award nominations | Monthly, annual rollup | At least 5/year |
| Recruiter & Retention Manager | Hiring events | Monthly | At least 1 |
| Recruiter & Retention Manager | Retention events | Monthly, quarterly rollup | None yet |

Retention is calculated from **hire dates and formal termination dates**. Current active/inactive flags are ignored.

- **Monthly workforce retention:** caregivers employed before this month began who remain through month-end, divided by the workforce employed at the end of the previous month. Excludes all new hires during the reporting month, including day-one hires. A termination on the first or last day of this month counts as a monthly loss. Example: 30 beginning caregivers and 3 formal terminations gives 27/30 = 90%; new hires do not inflate that percentage.
- **Milestone retention:** include all hires whose 30th, 60th, 90th, 180th day, or first calendar anniversary falls in the reporting month, including those who left earlier. Count the ones whose termination date is absent or later than that milestone. Someone who leaves on day 120 passes 90-day retention and fails 180-day retention.
- A termination on the milestone date counts as not retained through that milestone. The implementation treats termination dates as the effective loss date.
- A February 29 hire reaches the first calendar anniversary on February 28 of the next year. Calendar-year retention is not hard-coded as 365 elapsed days.
- No eligible caregivers produces 0/0 and no percentage, not a false 0% or 100%. The field explains that it is not applicable.
- Rehire history needs separate, accurate employment periods. The current caregiver API supplies one hire/termination pair per record, so overwritten historical employment periods cannot be reconstructed. Conflicting or reversed dates require review.
- A dashboard range spanning several months shows a denominator-weighted average of the monthly rates. For the overall monthly KPI, this is a weighted monthly retention rate, not a cumulative annual workforce-retention rate.

With AxisCare connected, these counts become editable defaults when a monthly Recruiting report opens. Without it, the same fields accept manually verified cohort totals.

Conversion measures use the same assessment cohort for numerator and denominator. The care and marketing conversion rates are independent entries; reconcile them as a team if they describe the same assessments.

Source-of-hire counts must equal the same weekly or monthly period's caregivers hired when both are reported. AxisCare can prefill both fields from the same hire-date-filtered roster, including referral source names and an explicit Not recorded category. Channel volume/share identifies where hires originate; applicant-to-hire conversion and ROI would additionally require applicant counts and recruitment spending.

## 7. Technical notes and maintenance

- Frontend: HTML, CSS, vanilla JavaScript ES modules; no framework or charting dependencies.
- Backend: Netlify Function, Node 22, `@netlify/blobs` pinned at `11.1.9`.
- Storage: site-wide Blobs store, strong reads, one key per role/cadence/period, plus a configuration key. Data survives normal production redeployments of the same Netlify site. Deleting the site/store removes data.
- Conditional writes use ETags. If two people edit the same report/settings, the second save receives a conflict instead of silently overwriting the first. Different reports use independent keys.
- This is a small-team aggregate KPI store, not a transactional payroll system. No patient or caregiver rows need to be entered into this app. The optional AxisCare calculation reads employment dates and dated visits with schedule eligibility flags server-side, strips unrelated fields immediately, and stores aggregate results only. Keep names and clinical details out of free-text notes.
- API authentication uses an eight-hour signed HttpOnly, Secure, SameSite cookie. The shared code and session secret stay server-side. Mutations require the same origin; the API validates all values independently of the browser. A code-defined rate limit is included; confirm it appears in Netlify's deploy logs.
- To revoke current sessions immediately, change `SESSION_SECRET` and redeploy. Changing only `APP_ACCESS_CODE` affects future unlocks; existing sessions remain valid until their eight-hour expiry.
- Deploy previews on the same site can share site-wide Blobs. Use a separate staging site or distinct `KPI_STORE_NAME` and separate secrets for development.
- State loading is limited to 5,000 reporting records (one role/week or role/month is one record). For a much larger history, add server-side date pagination. Custom dashboard ranges are limited to five years at a time.
- This version does not schedule emails or Monday reminders. Due dates and reporting completeness are displayed in the app.

Useful commands:

```sh
npm run check   # Syntax checks, automated tests, production frontend build
npm test        # Business rules, authenticated API using a mock store, render smoke checks
npm run build   # Copy frontend to dist and automatically select your supplied logo
npm run demo    # Local sample-data server
```

The tests cover calendar/year boundaries, timezone handling, weighted rates, missing/zero data, census snapshots, annual totals, payroll caps, source reconciliation, historical goals, API access, invalid input, conflicting saves, and rendering all three views and metric detail dialogs. The retention tests additionally cover inactive-versus-terminated records, exact milestone boundaries, calendar-year/leap-day anniversaries, monthly workforce cohorts, blank-only prefill, manual overrides, in-flight edits, report switching, optional credentials, safe pagination, aggregate-only caching, and saved calculation provenance. Operations checks also cover interview/start date subtraction, excluded blank starts and DNR, unverified classes, invalid or future dates, weekly averages including zeroes and excluding blanks, unique scheduled people, dynamic census goals, full start-week attribution across overnight/year boundaries, informational clipping comparisons, daylight-saving changes, billing/payroll flags, unavailable historical metadata, safe pagination, preserved edits and stale responses. Referral-source checks cover Sunday–Saturday and custom-range boundaries across years, weekly configuration upgrades, dashboard stale-response handling, complete source lists, saved-report fallbacks without double-counting, and inclusive month boundaries, later departures, case/whitespace normalization, missing/type-only sources, duplicate caregivers, preserved manual/saved entries, explicit zero-hire reports, cache refresh, and source-count reconciliation. They use mock Blobs and AxisCare responses; they do not verify a live AxisCare/Netlify connection or browser layout. The source package intentionally excludes installed dependencies and generated `dist` files.

Official deployment references checked during development:

- [Netlify Blobs API and conditional writes](https://docs.netlify.com/build/data-and-storage/netlify-blobs/)
- [Netlify Functions API](https://docs.netlify.com/build/functions/api/)
- [Environment variables for functions](https://docs.netlify.com/build/functions/environment-variables/)
- [Code-based rate limiting](https://docs.netlify.com/manage/security/secure-access-to-sites/rate-limiting/)
- [Netlify pricing](https://www.netlify.com/pricing/)

## 8. Troubleshooting

| Symptom | What to check |
| --- | --- |
| “Workspace setup needed” | The message now names the setting that is missing, blank, or too short. APP_ACCESS_CODE accepts any nonblank code. SESSION_SECRET needs 32+ characters. Verify the Production context and Functions scope (or all scopes), then create a new deployment. |
| Logo is still a placeholder | Add the uploaded image as `public/amada-logo.png` (or `.webp` for WebP), commit it, and rebuild. The current package could not retrieve the attachment. |
| API does not run / response is HTML | Deploy the complete project with functions; do not upload only the static folder. |
| Session does not stay unlocked | Use the HTTPS production URL and allow first-party cookies. |
| A save reports a conflict | Your draft remains on screen. Copy it, refresh, and reconcile against the saved report. |
| Monthly metric is missing in a weekly view | Its month-end may fall outside the range. Choose a full prior month. |
| An average or percentage is blank | Check the denominator; zero eligible observations produce no result. |
| A saved report still shows an old goal | This preserves the goal captured for that period. New periods use the new goal. |
| Data appears missing after a site change | Confirm the same Netlify site and `KPI_STORE_NAME` are being used. Demo data is separate. |
| Referral sources do not appear | Deploy all version 1.4.0 files, open the desired weekly or monthly Recruiting report, and refresh from AxisCare. Saved values require **Use calculated value** to replace them. |
| Retention defaults do not load | Set the optional AxisCare variables and redeploy; check read access and the API token. Manual entry remains available. |
| Unsupported scheduling pagination parameter / related 502 | Apply version 1.4.1, redeploy the backend, reload, then choose Refresh from AxisCare. No environment-variable changes are needed. |
| Scheduling defaults say access denied | Ensure the token includes Visits Read and Schedules Read, update Netlify if the token changed, and redeploy. |
| Active caregiver count needs a DNR review | Check Caregivers Read permission, refresh the class lookup, and review the field warning. Hour totals and client census use independent data. |
| Scheduled hours stay blank but census fills | Deploy version 1.4.5 for positive schedule-ID and standalone-visit handling and a detailed status panel. If records remain unavailable, review the named reason and enter verified historical hours manually. |
| Time to hire stays blank | Check interview/start dates for caregivers hired in that period. Missing or invalid pairs withhold the automatic average. |
| Retention defaults say records need review | Correct missing/invalid hire or formal termination dates, then refresh. Affected defaults stay unchanged. |
| A calculated value did not replace a saved value | This preserves your saved/manual entry. Use **Use calculated value** to replace it explicitly. |
| Source-of-hire save is blocked | Source counts must equal the same reporting period's hires when both fields are provided. |

### Updating an existing site to version 1.4.5

Deploy the full project to the existing Netlify site. Keep `KPI_STORE_NAME`, existing environment variables and your logo. No new dependencies or environment variables are required. Reload the app, refresh the selected weekly Scheduling or weekly/monthly Recruiting report, review each calculated hint, explicitly apply revised values to saved fields, and save. Refresh does not rewrite saved reports, historical goal snapshots or weekly averages until you save an updated report.

The live diagnostic identifies 18 starting visits with schedule reference zero. Earlier code mistakenly requested that zero as a parent schedule ID, causing HTTP 422. Version 1.4.5 omits zero from parent lookups and tries the individual visits instead. Automated tests use mock API responses; the live billable 706.75 and payable 775 reference totals have not been reproduced or verified here.

### Standalone visits with schedule reference zero (version 1.4.5)

The supplied warning now identifies the cause: 18 dated visits refer to schedule zero. They are not 18 missing recurring schedules. Zero is excluded from parent lookups; the app reports only positive parent references, so a set of 86 complete positive references can read **Found 86 of 86 referenced schedules** while the separate standalone section covers those 18 visits.

The server keeps any explicit boolean `doNotBill` / `doNotPay` flags returned on the original visit list. When a full standalone key such as `v=123:s=0:d=2026-12-20` still needs eligibility, it uses the documented read-only [Get Visit endpoint](https://static.axiscare.com/api/documentation.html#/operations/get-api-visits-visitId) with that URL-encoded key. No new API permission or environment variable is required beyond **Visits Read**. At most 32 individual reads run per refresh, with at most three in flight and the existing shared time limit. Permission and rate-limit responses stop queued reads. Removed, outside-week and carry-in visits do not trigger detail reads. A visit already carrying every needed boolean flag needs no extra read.

Each detail record must match the original visit ID, client/caregiver IDs, scheduled start/end instants, type and removal state. Conflicts or changed records withhold affected defaults for review. Explicit visit flags override parent flags. Billing and payroll are evaluated independently; an open visit needs no payroll flag because it contributes no assigned-caregiver payroll hours. Daily/fixed or unknown visit types still require manual hour review.

**API limitation:** AxisCare documents `doNotBill` and `doNotPay` on [Add Visit](https://static.axiscare.com/api/documentation.html#/operations/post-api-visits), but the public Get Visit response schema does not list them. This compatibility read can use them if the live API returns them; it cannot guarantee that it will. A missing/null/string/numeric flag is never converted to false. Charge rate, rate mode, visit duration, assigned caregiver, another client schedule or another visit are never used to guess standalone eligibility. A returned record without flags remains unavailable for the affected hour default.

The status panel separately reports how many standalone visits have billing flags, how many assigned standalone visits have payroll flags, and how many individual details were returned. For example, **18 of 18 details returned**, alongside **0 of 18 explicit billing/payroll eligibility flags**, means the records were retrieved but the needed eligibility is absent from the read API. It does not mean those visits contribute zero hours. No partial hour total is filled. Census and DNR-filtered active-caregiver defaults remain independent. Saved/manual values remain intact.

If flags remain absent after refresh, use verified totals from the matching AxisCare reporting week in the existing editable Billable hours and Payroll hours fields. For December 20–26, 2026 the supplied readout was 706.75 billable and 775 payable hours; those figures have not been independently verified here and are not hardcoded or autofilled. Ask AxisCare support whether its read API can return the **effective visit-level doNotBill and doNotPay values for instantiated visits whose schedule reference is zero**, or whether a documented weekly billable/payable totals endpoint is available. Merely accepting these flags when creating/updating a visit does not establish read support.

No individual visit rows, identifiers, client/caregiver details, notes, rates, response bodies or credentials are saved in the aggregate cache or sent to the browser. The new cache namespace bypasses earlier zero-reference warnings without changing saved reports.

### WelcomeHome implementation and verification

The server uses the documented `Authorization: Token token=...` request header and fixed production host. `/api/communities` and `/api/activity_types` provide only the IDs/business labels shown in Administration. Live, paginated exports come from `/api/exports/community/{community_id}/table/Activities` and `/api/exports/community/{community_id}/table/Prospects`. JSON prospect search endpoints do not provide a general date-range lead list, so new leads use the documented bulk export instead.

Activities are read across their complete history for each selected community before filtering by `completed_at`. Filtering only activity creation dates would omit an activity created earlier but completed this week. Prospect creation filters are padded by one second at each boundary and filtered again locally for exact Eastern week membership. When a retained Sale date is configured, the prospect history is read without creation filters so a lead created earlier can still count as a Sale this week. UTC export timestamps, explicit offsets, common SQL UTC forms and subsecond precision are handled before applying America/New_York boundaries, including daylight-saving changes. Date-only Sale milestones use the agency’s calendar dates.

The CSV reader supports quoted fields, embedded commas/newlines, doubled quotes and a UTF-8 BOM. Standard column names are normalized for capitalization, spaces and camel case. Required columns are validated on every page: Activities needs `id`, `completed_at`, `activity_type_id`, `discarded_at`; Prospects needs `id`, `created_at`, `status`, `discarded_at`, `merged_into_prospect_id`. Nonblank discard dates and merge references must also be readable; unknown values cannot silently exclude records or produce a false zero. If `community_id` is supplied it must match the requested community. The configured Sale column must be present in every selected prospect export for the Sale default to be complete. A missing Sale column withholds Sale only; complete new-lead counts can still fill. WelcomeHome’s public export documentation does not enumerate CSV columns, so live schema verification remains necessary.

Completed activities count by activity ID, including completed attempts regardless of their success outcome. Incomplete/scheduled activities and discarded records do not count. Prospects count by prospect ID; drafts, discarded records and merged duplicates are excluded. Later closed/moved-in dispositions still contribute to the original creation week. A retained Sale date can count a prospect even after a later stage/status change. Current record disposition/community membership is used when refreshed; historical deletion, merge and location-change events are not reconstructed. Saved reports remain preserved until explicitly updated.

Every page must finish successfully. The documented Link header supplies the next page; unsafe host/path changes, populated changed filters, repeating pages, schema problems, request limits and failures cannot produce apparently complete partial defaults. Reads are bounded by a shared 40-second deadline, 200 requests per refresh, 100 pages per collection, and a 10 MB page-body limit. A failure in one community invalidates the whole affected source’s agency count. Complete activities and complete prospects can still provide their own independent fields if the other source fails. Correct source records or use verified manual values for unavailable fields.

The disposable six-hour cache contains only KPI counts, calculation methods and generic review messages. Its namespace incorporates the token and normalized scope/mapping fingerprints so a different account or definition cannot reuse another calculation. Refresh bypasses the cache. Raw CSV rows, IDs, client names/contact details, notes and tokens are discarded server-side and never sent to the browser or stored in the KPI database. Only community and activity-type business labels are returned for the settings selector. Saved provenance uses the source **WelcomeHome** only when a submitted field matches a complete calculated default; edited or blocked values are marked **Manual entry**.

The WelcomeHome tests cover completion versus creation dates, Eastern/DST boundaries, exact Assessment-type discovery, selected community/type scope, stage-only Sale restrictions, retained Sale dates, CSV quoting/schema failures, complete pagination, unsafe/narrowed/repeating links, request limits, token/scope-separated caching, source independence, duplicate/merged/draft/discarded records, preserved drafts/zeroes, stale responses, save locks, settings writes and escaped labels. All tests use mock responses. This release has not been connected to your live WelcomeHome account, and final report reconciliation and visual mobile/desktop browser checks remain required after deployment.
