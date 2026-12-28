# FEATURES.md

# Feature Documentation

This document contains implementation notes and feature history for major Manaratee modules.

---

# Authentication

## Login Page

Status: Complete

### Improvements

* Increased logo size
* Removed footer links
* Improved mobile branding
* Kept responsive layout

### OAuth

Implemented:

* Google OAuth

Planned:

* Apple OAuth

### OAuth Flow

Uses:

* Supabase Authentication
* OAuth callback route
* Google Cloud OAuth credentials

### Password reset

* Route: `/forgot-password` — request reset email
* Route: `/auth/set-password` — set new password after email link
* Route: `/auth/confirm` — server-side `token_hash` exchange for recovery (see `docs/Known_Issues.md` for Supabase email template)

### Session refresh / middleware (September 2026)

Supabase only allows one refresh of a given refresh token at a time. Long sessions, extra browser tabs, or extra Cursor chats hitting the same login can trigger `Too many concurrent token refresh requests`. Middleware used to call `getUser()` on **every** path, including `/login`, so a stuck refresh 504'd Vercel (`MIDDLEWARE_INVOCATION_TIMEOUT`) and blocked sign-in.

`lib/supabase/middleware.ts` now:

* Skips session refresh on `/login`, `/forgot-password`, and `/auth/*` so the login page always loads
* Times out `getUser()` after 8 seconds on other routes (under Vercel's ~25s middleware limit)
* Clears poisoned `sb-*` cookies and sends protected routes to `/login` when refresh fails or times out

**If login 504s before this is deployed:** open a private/incognito window (or clear cookies for the site) and sign in there. That bypasses the stuck session cookie immediately.

---

# Roles, Permissions & Access Control

Status: Complete

## Architecture

Platform Owner:

* owner role reserved for platform owner

Organization Roles:

* organization_roles
* custom role names
* organization-specific permissions

Organization Members:

* organization_members.role
* organization_members.role_id

Permissions:

* role_permissions

---

## Features

Completed:

* Users page rebuilt
* Roles & Permissions page rebuilt
* Role permission editor (open a role → grouped checkboxes; no all-roles matrix)
* Server-side protection
* Unauthorized page
* Permission-aware sidebar
* **Tiered staff navigation (July 2026):** Primary sidebar (`180px`, icon + label). **Manaratee logo** sits in the staff header above the breadcrumb row (large wordmark, links to Dashboard). Organization **name** then **logo** sit on the far right of the header bar (left of the user menu). Sidebar keeps a matching-height spacer (no duplicate logo) plus a breadcrumb spacer so **Dashboard** aligns with the breadcrumb row (`Dashboard > …`). Breadcrumb path sits on the row below the header. **Department workspace (July 2026):** `/workforce/departments/[id]` appends the department name on the **header** trail (`Dashboard > Programs/ Events > Departments > Education`) via `Header` `breadcrumbExtras` — no second in-page breadcrumb. **Page breadcrumbs (July 2026):** In-page trails (above page titles) use the same chevron style as the header (`Education > Program Name`) via shared `PageBreadcrumbs` (`components/navigation/page-breadcrumbs.tsx`). Parent segments are clickable so staff can step back to department, list, or module roots. Applied on Vendor Hub / Event Management shells, employee/group detail pages, and similar detail surfaces. **Offering manage** uses `Header` `breadcrumbExtras` (same pattern as department workspace) — single header trail only. Clicking a module opens a slide-out drawer with expandable groups; choosing a destination navigates and closes the drawer. **Module order (August 2026):** Dashboard → Contacts → **Programs/ Events** → Membership → Donations → Venue Rentals → Vendor Hub → **Community Calendar** (shared top-level when Vendor Hub and/or Event Management is enabled; `/community-calendar`) → **Facilities** (module slug `spaces`; formerly Bookings / Facility Manager) → Billing → Settings. **Facilities submenu:** Overview, Reservation Center, Calendar, Inventory, **Settings** (tabs: Spaces, Setup Styles at `/facilities/settings/*`). **Spaces cards (July 2026):** metric cards and filters removed; venues show in a 3-column card grid with color, flyer upload, description, capacity/location, and rentals badge (status removed from UI). Run **`scripts/204_venue_color_flyer.sql`**. **Per-day hours & rates (July 2026):** Edit Venue uses a Sunday–Saturday table (open toggle, start/end, flat, hourly) stored in `rental_space_pricing`; toggle label **Available for rental**. Optional seed from legacy peak/non-peak: **`scripts/205_seed_venue_day_pricing.sql`**. Membership is already implemented (`/membership`); if missing from the rail, enable it for the org (repair SQL `scripts/165_ensure_membership_sidebar.sql`, or Platform Admin → Organizations → modules). Flat list (no People/Operations regrouping). Shared chrome heights: `lib/layout/staff-dashboard-chrome.ts`. **Event Management visibility (July 2026):** Org-enabled modules always appear in the staff rail (sub-nav still permission-gated). Loader recovers missing `modules` embeds, normalizes slugs, and keeps product modules even if `is_active` was flipped off. Org **Super Admin** gets full sidebar permissions. Enabling a product module seeds Admin/Super Admin permissions. Repair script: `scripts/138_ensure_event_management_sidebar.sql`. Key files: `components/layout/sidebar.tsx`, `lib/organizations/load-organization-sidebar-modules.ts`, `lib/organizations/sidebar-nav-context.ts`, `lib/modules/organization-module-access.ts`.
* **Staff navigation unmerge (August 2026 / September 2026):** Top-level **Programs/ Events** is split. **Administration** appears after Directory only when **Programs** or **Event Management** is subscribed (it is a capability of those modules, not a core rail item): Departments, Employees, plus Volunteers and Child Care Providers, plus Service Providers when Facilities is enabled. Fund Development–only and Membership–only tenants do not see Administration. Routes stay under `/workforce/*`. **Programs** (when subscribed) has a flyout: **Overview**, **All programs**, **Registrations**, **Finance**, **Financial Assistance**, **Reports**, **Settings**. Overview (`/programs`) keeps Programs and Offerings KPI cards only. All programs is `/programs/list`. Offerings catalog `/programs/catalog` stays as a route (not in the flyout). Academic vs Seasonal is a **tag** on each program, not a nav split. **Event Management** is its own rail item (Overview, Events, Master Calendar, Ticketing, Reports, Settings). Finance is not a rail item when Programs is on. Directory no longer lists Donors or Administration-owned roles (employees, volunteers, childcare providers, service providers). Key files: `lib/navigation/staff-module-nav.ts`, `lib/programs/programs-module-nav.ts`, `components/layout/sidebar.tsx`, `lib/directory/directory-roles.ts`.
* **Subscription catalog matches staff modules (August 2026 / September 2026):** Tenants subscribe to **Event Management**, **Programs**, **Vendor Hub**, **Venue Rentals**, **Fund Development**, and **Membership**. **Workforce**, **Finance**, **Facilities**, **Community Calendar**, and **Sign Ups** are not sellable SKUs. Administration (`workforce`) is included with Programs or Event Management; Finance is included with Programs; Facilities (`spaces`) is included with Programs, Event Management, Venue Rentals, and Vendor Hub; Community Calendar and Sign Ups appear with Vendor Hub or Event Management. Membership and Fund Development do not include Administration, Facilities, Community Calendar, or Sign Ups. SQL **`273_subscription_modules_match_staff_nav.sql`**, **`298_administration_programs_events_capability.sql`**. Keys: `lib/modules/module-catalog.ts`, `lib/modules/staff-module-labels.ts`.
* **Module-based subscription pricing (August 2026):** Super Admin sells those six product modules with integer-cent monthly prices and a configurable multi-module discount (`module_discount_rules`). Monthly total = selected module prices − discount, unless a custom/grandfathered amount is locked on `organization_subscriptions`. Default Enabled is retired; new tenants do not auto-receive product modules. `/admin/plans` redirects to `/admin/modules`. Historical `plans` rows remain. Stripe platform SaaS billing is still a TODO. SQL **`274_module_based_subscription_pricing.sql`**. Catalog reads `modules.monthly_price_cents` only — do not select legacy `price_monthly` / `monthly_price` (those columns are missing on some databases). Super Admin organization module selection is per-module (no persona/preset cards). Super Admin Modules uses one Add / Edit dialog; included capabilities are checkboxes stored on `modules.included_capability_slugs` (SQL **`275`**). Super Admin pages use a dedicated main-column scrollbar (`app/(platform)/layout.tsx`) so the Modules catalog, discount card, and organization sheet tabs stay reachable. Keys: `lib/billing/module-subscription-pricing.ts`, `lib/billing/organization-subscription-service.ts`. APIs: `/api/platform/modules`, `/api/platform/module-discount-rules`, `/api/platform/organizations/[organizationId]/subscription`.
* Subscription-aware modules
* **Roles & Permissions subscription filter (June 2026 / September 2026):** Settings → Roles & Permissions lists roles in a table; open a role to set grouped permission checkboxes (saves immediately). Only modules enabled on the org appear (`lib/permissions/permission-definitions.ts`, filtered via `loadOrganizationEnabledModuleSlugs`). Core modules (Settings, Contacts) always appear; product modules (e.g. Donations only for MAS Dallas) gate their permission groups. Staff permissions appear only when Administration is on (Programs or Event Management). **Facility Manager** and **Facility Coordinator** roles are hidden unless the org has **Facilities** (`spaces`) or **Venue Rentals** (`bookings`) enabled (`filterOrganizationRolesForOrganization` in `lib/permissions/facilities-access.ts`). Key: `roles-permissions-client.tsx`.
* **Org Super Admin + Admin system roles (August 2026):** Creating an organization always inserts **Super Admin** and **Admin** into `organization_roles` (full permissions). Platform Admin creating an org does **not** become an org member; the contact email is invited as Super Admin. `admin@manaratee.com` is kept as `platform_admins` / `profiles.is_platform_admin`. Enter Organization marks that row `platform_support_access` so it is hidden from Settings → Users and from the `organization_users` view. Run **`scripts/271_org_system_roles_and_platform_admin.sql`** then **`scripts/272_hide_platform_admin_org_memberships.sql`**. Keys: `organization-system-roles.ts`, `organization-role-actions.ts`, `/api/organizations/create`.
* **Multi-org login (August 2026):** One Auth user can belong to many orgs (for example viewer at MAS Dallas and Admin at a demo org). Invite/magic-link sets `user_metadata.organization_id` to the invited org. After password setup, staff roles in that org open `/dashboard` there; otherwise the first staff membership wins over a viewer membership. Customer portal still has the organization switcher.
* **Event check-in permission (August 2026):** `events.checkin` lets door staff scan tickets and check attendees/youth in or out without `events.manage`. Manage / ticketing-manage still include check-in. Refunds, add attendee, transfer, promote, and settings stay manage-only. Door-staff roles should have **View Events** + **Check in attendees**. SQL **`257_events_checkin_permission.sql`**. Keys: `event-access.ts`, `permission-definitions.ts`.

* **Bookings Calendar merge (July 2026):** Under **Facilities** (module slug `spaces`; sidebar label **Facilities**), **Space Availability** and **Schedule** are a single sidebar item **Calendar** → `/facilities/calendar` (ops master calendar: full titles, blocks, event planning). **List view (September 2026):** Day | Grid | List. List (`?view=list`) is an agenda grouped by day (`SUNDAY, SEPTEMBER 19, 2026`), with time, space, holder, title, and PoC (event coordinator, rental billing contact, or program instructor). Click the start date and the end date separately to pick a custom range (`?date=` + `?endDate=`; default 30 days). Keys: `reservation-calendar.tsx`, `reservation-calendar-list.tsx`, `lib/reservations/calendar-list.ts`. **Shared scheduling foundation (July 2026):** Venue Rentals, internal Events, and Program sessions all feed one schedule — stored rows in `resource_reservations` (rentals/events/holds/closures/maintenance) plus **per-session expand** of `program_schedule_items` (not one long program block). Module calendars are filtered views of the same data via `?sources=` (`venue_rental`, `internal_event`, `program_facility`); Facilities Calendar (no filter) shows everything. Redirects: `/bookings/calendar` → Facilities `?sources=venue_rental`. **Events → Master Calendar** (`/event-management/calendar`) is the read-only department events calendar (+ **Create event** in place)—it does **not** redirect to Facilities Calendar. Legacy `/workforce/departments/calendar` redirects here. Programs sidebar **Calendar** removed (Aug 2026) — `/programs/calendar` redirects to Facilities. **Setup/cleanup:** `setup_minutes` / `cleanup_minutes` on `rental_reservations` and `internal_events` expand the occupied window written to `resource_reservations` (migration **`209_shared_scheduling_foundation.sql`**). Org defaults + optional per-space overrides for new rentals: migration **`222_venue_rental_setup_cleanup_buffers.sql`** (Venue Rentals → General + Facilities → Spaces). **Event location types (July 2026):** `internal_events.location_type` (`facility` | `online` | `external`) + `location_address` (migration **`210_internal_event_location_type.sql`**); online/external do not write facility calendar rows. **Programs ↔ venues:** optional `program_schedule_items.venue_id`; conflict checks on save use the shared facility schedule. **Basic vs advanced Facilities:** enabling Venue Rentals, Events, or Programs implies `spaces` (calendar + space settings + conflict checking); Overview / Reservation Center / Inventory stay advanced (shown when Venue Rentals is enabled). Shared venue picker: `components/reservations/facility-venue-select.tsx`. Separate rental / event / program forms preserved — no combined generic form. **Overview:** `/facilities/overview` is a **read-only** facilities landing for facility staff — **Confirmed rentals** + **Setup briefs needing review**. Approvals/payments stay in Venue Rentals. **Double-booking prevention:** rental submits, event creates, and program schedule saves check `resource_reservations` plus program sessions (prefer `venue_id`, fallback location name match). **Inventory:** `/facilities/inventory` — run **`207`** then **`208`**. **Setup Styles:** Facilities → Settings → Setup Styles. **Event Types:** Venue Rentals → Settings → Event Types. **Organization Master Calendar (planning only):** separate org-wide collaboration calendar (not Facilities). Vision doc: `docs/organization-master-calendar-vision.md` — do not implement until requested.

* **Event Management source of truth (September 2026):** Event Management, Fund Development campaigns, department Events, and Community Calendar listings for those events share one UUID on `internal_events`. Campaign link is `internal_events.campaign_id` (JSON `ticketing_config.linkedCampaignId` kept in sync). Childcare signup rows must belong to an event or program (`source_type` + `source_id`). SQL **`300_event_management_source_of_truth.sql`**. Keys: `lib/events/event-campaign-id.ts`, `lib/events/event-datetime.ts`.
* **Bazaars live in Vendor Hub (September 2026):** Bazaars are not Event Management workspaces. Create/edit is only in Vendor Hub (no EM picker, ticketing, or program link). Vendors are always on; childcare is never on. A lightweight `internal_events` row (`source_module = vendor_hub`) holds the date/place for an optional on-site Facilities reservation and Community Calendar listing. Those rows are hidden from Event Management lists, Overview Need Vendors, Master Calendar, and department Events. Staff `/event-management/[id]` URLs for bazaar holds redirect to Vendor Hub. Facilities calendar still shows the space hold and opens Vendor Hub. Graduation / open house with a few vendor tables stays on Event Management **Need Vendors**. SQL **`305_bazaar_owned_internal_events.sql`**. Keys: `ensure-bazaar-internal-event.ts`, `internal-event-source.ts`.
* **Sign Ups (September 2026):** Top-level staff menu **Sign Ups** when Vendor Hub or Event Management is on (not a subscription SKU). Flyout: **Overview**, **Notifications**, **Reports**, **Settings**. Overview (`/sign-ups/overview`) lists events with `internal_events.requires_volunteers` from Event Management and Vendor Hub. The name opens the real event. Volunteer times and slots, and who signed up, are on the bazaar **Sign-ups** tab and the Event Management **Volunteers** tab. Each has **Slots** and **Volunteers**. Upcoming is the default. Reports (`/sign-ups/reports`) lists every signup: event name, volunteer name, email, phone, slot, and time (`service_participations` pending or confirmed; slot is `volunteer_role`, time is `assignment_meta.shiftLabel`). Notifications and Settings are placeholders. A bazaar **Sign-ups** tab is always on. The bazaar appears on Overview after slots are saved. Legacy `/sign-ups/groups` redirects to Overview. `/sign-ups/messages` redirects to Notifications. `/sign-ups/events`, `/sign-ups/upcoming`, and `/sign-ups/previous` redirect to Overview. Keys: `lib/sign-ups/sign-up-overview-queries.ts`, `lib/sign-ups/sign-up-reports-queries.ts`, `lib/events/volunteer-windows.ts`, `components/events/event-volunteers-panel.tsx`.
* **Event Management Ticketing area (September 2026):** Event Management flyout includes **Ticketing** (`/event-management/ticketing`) with in-page tabs **Overview** · **Events** (ticketed events only) · **Orders** · **Check-in** · **Settings**. Settings holds ticket **Categories** plus default checkout / org promos / check-in app users. Org-wide door desk is Ticketing → Check-in (`TicketCheckInScanner`). Event workspace **Ticketing** holds that event’s settings, orders, and check-in. `?tab=orders` / `?tab=attendees` open Ticketing → Orders on the event. Event Management Reports is **Tickets** · **Childcare**. Legacy `/event-management/check-in`, `/event-management/reports/orders`, and `/event-management/settings/categories` redirect here. Keys: `staff-module-nav.ts`, `ticketing-tab-nav.tsx`, `ticketing-orders-client.tsx`, `ticketing-settings-client.tsx`.
* **Ticketing Overview issued/revenue (August 2026 / September 2026):** Event Management Overview shows ticket **Revenue** from every completed / partially refunded order (paged past the 1,000-row API limit). Issued counts stay on Events and Reports, not Overview. Remaining is unlimited (`—`) when a type has no capacity cap. Key: `ticketing-overview-queries.ts`.
* **Ticketing Orders event filter (August 2026 / September 2026):** Event Management → Ticketing → **Orders** (`/event-management/ticketing/orders`) lists the newest **50** orders with page numbers. The Events control is a checkbox list (no All / Active / Past groups); leave it empty to see every event, or check one or more events. `?event=` opens that event’s Ticketing → Orders section. Legacy `/event-management/reports/orders` redirects here. Key: `ticketing-orders-client.tsx`.
* **Ticketing order cancel/refund (September 2026):** Orders table has no row ⋮ menu (order ID opens the detail sheet). **Actions** sits next to Order status and only **Export** (selected rows, or all filtered rows if none selected). Order detail **Cancel or refund** lets staff pick tickets, refund a custom/suggested amount, add a note, and choose whether to email the customer. Selected tickets are voided; remaining tickets stay valid. Unpaid orders cancel without Stripe. Paid Stripe Connect charges refund on the org account; pay-at-event is local only. Note is stored in `ticket_orders.metadata.staff_refund_note`. Keys: `ticket-order-detail-panel.tsx`, `ticket-order-cancel-refund-dialog.tsx`, `refundEventTicketOrder`.
* **Ticketing Events categories (August 2026 / September 2026):** Event Management → **Events** default columns are Event, Department, Date, Time, Location, Space, Status, Actions. Ticket sales columns (Issued, Remaining, Revenue) and a **Category** dropdown sit after Status when shown (`ticketing_event_categories`, SQL **`287`**). Add, rename, hide, or delete categories under **Ticketing → Settings**. Ticketed-only list is Ticketing → Events; it defaults to **Active events** (filter to Past or All). Status is **Draft**, **Active**, or **Past** (Past is automatic after the date). Event names are primary (blue) links. Staff can pick visible table columns from **Columns**. Keys: `event-management-events-client.tsx`, `ticketing-events-client.tsx`, `ticketing-event-category-actions.ts`.
* **Ticketing reports (July 2026 / September 2026):** Real ticket analytics under **Event Management → Reports → Tickets** (`/event-management/reports/tickets`) — always-on KPIs plus a **View** filter (**Days** / **Events** / **Customers**) and date range; CSV export matches the active view. Data from `ticket_orders` + `tickets` (no mock data). Reports also has **Childcare** (`/event-management/reports/childcare`). Orders live under Ticketing → Orders. Leftover `/programs/reports/childcare` redirects there. Key files: `lib/tickets/ticketing-reports-queries.ts`, `components/tickets/ticketing-reports-client.tsx`, `components/events/event-management-reports-nav.tsx`.
* **Event planning and sponsors (September 2026):** Event workspace **Plan** keeps dinner-venue, kids-venue, and transportation quotes. Places are reused next year; copying a past event starts the new dinner from those quotes and last year’s price. Choosing a dinner venue sets the external location. The worksheet shows cost per guest. **Add dinner sign-up jobs** opens registration, ushers, kids-program, and two babysitter slots, and turns on Staff. Kids-program families can be emailed, with the kids venue waiver link, and a WhatsApp group link is stored with their phone numbers. **Sponsors** lives only on the event (the campaign workspace no longer has that tab) and uses the linked campaign’s packages and commitments, with a **Fundraising dates** benefit beside booth and the other package benefits. Payments stay on the campaign. SQL **`308_event_planning.sql`**. Keys: `event-planning-panel.tsx`, `campaign-sponsors-tab.tsx`.
* **Event Ticketing tab (September 2026):** Ticketing is a tab on the event workspace (`?tab=ticketing`) with **Settings · Orders · Check-in**. Settings holds ticket types, prices, the sale window, waitlist, and this event’s checkout form. Orders is this event’s orders plus the attendee export. Check-in is the door screen for people with check-in access. The old `/event-management/[id]/ticketing` page redirects here. Event Settings stays **General | Features**. There is no Youth tab. Legacy `?tab=tickets|orders|attendees` and `?section=tickets|checkout` open this tab. `?tab=reports` is the event Reports tab. Org Ticketing stays the all-events list; opening an event name lands on this tab. Keys: `event-ticketing-workspace.tsx`, `event-management-section-path.ts`.
* **Event workspace Tickets tab (August 2026):** Event **Settings → Tickets** (formerly Registration / Tickets workspace tab): sales open/close as **Starts** / **Ends**; ticket types are Name / Price / Quantity. Enter/Tab on Quantity adds another row. Save via `updateInternalEventModules`.
* **Event workspace Attendees tab (August 2026 / September 2026):** Per-event Orders moved to **Ticketing → Orders**. Legacy `?tab=orders` / `?tab=attendees` redirect there with `?event=`. The former workspace attendee table (`internal-event-attendees-tab.tsx`) is no longer a workspace tab. Org-wide check-in is Ticketing → Check-in. **Attendee vs contact (August 2026):** Attendee is the ticket holder (child name + code). Contact is the Directory contact. Import/backfill SQL **`286`**. Keys: `ticketing-orders-client.tsx`, `ticket-order-queries.ts`, `ticket-order-actions.ts`.
* **Event workspace Registration offerings (August 2026):** Per-type **Visibility** (public / unlisted / private), **Min / Max per order**, and optional **Sales start / end** dates on **Settings → Tickets** (`event-ticketing-fields.tsx`, `ticket-types.ts`, migration **`252`**). Empty type dates inherit the event Starts / Ends window. `getTicketOfferingSaleStatus` enforces windows when `createTicketOrder({ enforceSaleWindows: true })` (public checkout path).
* **Event workspace Attendees — check-in & comms (August 2026 / September 2026):** Shared **Check in** (`TicketCheckInScanner`) on Ticketing → Check-in. **Phone only:** **Start camera** reads the ticket QR (`TicketQrCamera`, `jsQR` / `BarcodeDetector`). **Computer:** type the ticket code (no camera preview). Check-in by ticket code (`checkInEventTicketByCode` per event, `checkInOrgTicketByCode` org-wide) for staff with `events.checkin` or manage.
* **Event Reports (September 2026):** The event **Reports** tab (`?tab=reports`; `?tab=finance` redirects here) is what this event spent and the tickets it sold. Spent is a short form: Venue, Transportation, Babysitters, Food, or Other, plus an amount and an optional note. Tickets is one row per type with sold count and money. Campaign pledges and donations are not on this tab. Expenses are `event_expenses` for this event only. The campaign link stays on `internal_events.campaign_id`. Key: `event-reports-panel.tsx`.
* **Campaign workspace Event tab (September 2026):** Campaign detail **Event** (`?tab=events`) lists the same `internal_events` row linked by `internal_events.campaign_id`. The tab shows the event name, date, and location; clicking the row opens `/event-management/[id]`. Pinned KPI cards for that event include tickets sold, remaining, and checked in **with a per-type breakdown on each card**, plus ticket revenue, **ticket donations** (checkout gifts), and waitlist (when used). Attach existing / Create event appear only when none is linked. No status tags or Check-in / Ticketing / Unlink buttons on the row. Ticketed events still appear on Event Management Overview and Events. If the org has Fund Development but not **Event Management**, the tab stays visible and shows a subscribe message (`ModuleNotSubscribed`) with Contact Manaratee (`support@manaratee.com`). Campaign managers (`donations.campaigns.manage`) may attach without full event manage. Keys: `campaign-events-tab.tsx`, `campaign-event-kpis.tsx`, `campaign-event-actions.ts`, `module-not-subscribed.tsx`. SQL **`300`**.
* **Ticketing Check-in (September 2026):** Event Management → Ticketing → **Check-in** (`/event-management/ticketing/check-in`) is the org-wide door desk for every ticketed event, plus shortcuts into Ticketing → Orders for that event. Phone: camera QR scan (`TicketQrCamera`). Computer: type-a-code only. Org-wide lookup: `checkInOrgTicketByCode`. Legacy `/event-management/check-in` redirects here.
* **Event workspace Vendors — Vendor Hub (August 2026 / September 2026):** Event Management **Need Vendors** is for non-bazaar events (graduation, open house with a few tables). Full bazaars live in Vendor Hub, not this tab. A leftover bazaar hold that still points at a ticketed EM event can show a Vendor Hub link (`getVendorHubLinkForInternalEvent`).
* **Event workspace Reports — activity (August 2026; replaced September 2026):** The old Reports activity card (check-ins, registrations, staff confirmations) is no longer the event Reports tab. Reports is now spent plus tickets by type. Event Overview **Recent orders** still shows a few latest orders/refunds (`buildEventRecentOrders`).
* **Event workspace Overview — sharing & net (August 2026 / September 2026):** Workspace tabs and Overview KPI cards stay pinned while the page scrolls. The event name is a blue link for staff who can manage — it opens the same create/edit booking form on this page. Overview KPI cards are Type (One-time / Recurring), Schedule, Location, Childcare, Volunteers, and Vendors (Needed / Not needed). Recurring is a saved recurrence rule or a shared series id (weekly Learn, Love, Live the Quran). Another one-time event with the same name stays One-time. Flyer, description, event details, and Community Calendar live on **Settings → General**. Community Calendar **Copy link** / **Download QR** / **Open page** show when visibility is Public (`internal-event-community-calendar-card.tsx`). Ticket counts and orders stay on the event Ticketing tab. What the event spent, and tickets sold by type, are on **Reports**. Department and event type show under the event name only.
* **Public event registration (August 2026):** Signed-in visitors complete registration on `/o/[orgSlug]/events/[eventId]` (`createPublicEventRegistration`, `public-event-registration-form.tsx`). Enforces per-offering sale windows, visibility, min/max per order, and waitlist. Free tickets complete immediately and send a confirmation email. Paid tickets: if the org Stripe Connect account is ready, redirect to Stripe Checkout (`startTicketStripeCheckout`); webhook `checkout.session.completed` with `metadata.manaratee_module=ticketing` marks the order completed and emails confirmation. If Connect/Stripe/app URL is missing, seats stay `pending` (pay at event) with a reservation email. Stripe success/cancel return to `/customer/tickets?checkout=…`. Private offerings stay off the public page. SQL **`255_ticket_order_stripe.sql`**. Keys: `ticket-stripe.ts`, `ticket-confirmation-email.ts`.
* **Customer My Tickets (August 2026):** Customer portal `/customer/tickets` lists the signed-in contact’s event orders with ticket codes, QR, status, **Complete payment** for pending paid orders (`resumeCustomerTicketCheckout`), and **Cancel reservation** for unpaid holds (`cancelCustomerPendingTicketOrder`, restores inventory). Fully refunded orders hide QR codes and show a “no longer valid” note. Partially refunded orders stay valid and show the refunded amount. Active tickets include **Download QR** (PNG file). Shown when Event Management or Ticketing is enabled. Stripe Checkout returns here. SQL **`256_customer_ticket_order_rls.sql`** (customer SELECT). Keys: `customer-ticket-queries.ts`, `customer-tickets-client.tsx`.
* **Event ticket Stripe refunds (August 2026 / September 2026):** Staff **Refund** on the event Orders tab (amount) and Ticketing order detail **Cancel or refund** (per-ticket) call `refundEventTicketOrder`. Ticketing dialog supports ticket checkboxes, a refund amount (suggested from selected ticket prices), a staff note, and an email checkbox. Stripe Connect charges refund that amount on the org account (`createStripeTicketRefund`); pay-at-event / staff **Mark paid** orders are refunded in the database only. Selected tickets are voided; unselected tickets stay valid (`partially_refunded`). Refunding the remaining balance sets `refunded`, voids leftover tickets, and restores inventory. Purchaser email uses `canceled` / `partial_refund` / `refunded` when the checkbox is on. Webhook `charge.refunded` applies `charge.amount_refunded` (full or partial). Finance, overview, and ticketing reports use net remaining (`ticket_orders.refunded_amount_cents`). If Checkout completes after the order was already canceled, the charge is refunded instead of completing the order. SQL **`258_ticket_order_refunded_amount.sql`**. Keys: `ticket-stripe.ts`, `ticket-order-actions.ts`, `ticket-refund-math.ts`, `internal-event-refund-dialog.tsx`, `ticket-order-cancel-refund-dialog.tsx`.
* **Event documents (August 2026):** Settings → **Features** → Event documents uploads PDFs/images (`event_documents`, SQL **`254_event_documents.sql`**, `program-flyers` storage). **Public** files appear on the community event page. Key: `event-document-actions.ts`, `internal-event-documents-card.tsx`.
* **Event communications overrides (August 2026):** Event Settings → **Checkout** stores optional confirmation/reservation subject + extra message on `ticketing_config.communications`. Applied by `sendEventOrderConfirmationEmail` (public registration, Stripe complete, Mark paid, Resend). Keys: `internal-event-settings-workspace.tsx`, `ticket-confirmation-email.ts`, `ticket-types.ts`.
* **Event operational status (August 2026):** Derived phase (Draft, Scheduled, Registration open, Registration closed, In progress, Completed, Cancelled) from dates + sales window + workflow status — shown on workspace header badge and Overview KPI (`event-operational-status.ts`, `event-overview-metrics.ts`).
* **Event Workspace redesign (August 2026 / September 2026):** Tabs that are always on are **Overview | Reports | Settings**. **Plan**, **Ticketing**, **Sign-ups**, **Staff**, **Vendors**, and **Sponsors** show only when that feature is on. Sign-ups is the volunteer time slots. **Childcare** is its own tab when that feature is on, with **Settings** (age groups only) and **Providers** lists who is assigned to this event. Staff can search the childcare provider directory and assign someone. Pay and hours stay on the provider profile. Email and Opportunities notices are not sent yet. There is no Youth tab and no Kids program tab: kids are ticket types plus attendee questions (age, grade, emergency contact, authorized pickup, allergies, photo consent). Reports is spent plus tickets by type, not campaign gifts. New events start with every optional feature off. A switch that was never saved is inferred from the old flags, a planning quote, or a linked campaign. Features in `workspace_features` + Settings toggles. Ticketing → Settings stores the sale start and end and saves the event as paid; there is no attendance-method picker. `ticketing_config.attendanceMode` still stores `paid` (legacy `free` / `paid_and_free` / `open_public` still parse). SQL **`252_event_workspace_redesign.sql`**. Keys: `event-workspace-features.ts`, `event-ticketing-workspace.tsx`, `internal-event-overview-dashboard.tsx`, `event-reports-panel.tsx`.
* **Event workspace Settings tab (August 2026 / September 2026):** Settings has **General | Features**. **General** is flyer, description, event details, and Community Calendar (`internal-event-general-settings.tsx`). **Features** is service needs, Staff / Vendors, visibility/access, and documents. Ticket types and the checkout form are on the event **Ticketing → Settings** section. Kids registration is those ticket types and attendee questions, not a Youth tab. **Reports** is always on the event workspace. **Sign-ups** is the volunteer time slots and stays available when Volunteers or Childcare is on. **Childcare** is its own tab when that switch is on. The **Staff** switch is paid staff only. Overview shows coordinator name when set. Requires SQL **`252`**. Key: `internal-event-service-needs-settings.tsx`, `internal-event-features-settings.tsx`, `event-ticketing-workspace.tsx`.
* **Event Youth tab groups (August 2026; removed September 2026):** The event workspace no longer has a Youth tab (`?tab=youth` opens Overview). `?tab=childcare` opens the Childcare tab. Kids are ticket types and attendee questions. Historical groups were **Childcare** or **Field trip** — offering, min/max age, gender, capacity on one row. Shared **registration deadline**, **youth questions**, and optional **Require liability waiver** apply to all groups. Press Enter/Tab on Capacity to add another row; choose **Field trip** in Offering for venue name + address. Stored in `service_requirements.childcare.groups` (`offering`: `childcare` | `field_trip`) with legacy `ageGroups` kept in sync; `requireWaiver` on childcare config. Key: `event-service-requirements.ts`, `event-service-requirements-fields.tsx`.
* **Youth waivers / forms (August 2026):** The event workspace no longer has a Youth tab. Customer Opportunities childcare signup still collects allergies, photo consent, and (when required) liability waiver. The old staff Youth → Children **Forms** dialog recorded the same fields. Check-in is blocked until required forms are complete. SQL **`259_youth_waiver_forms.sql`** (`waiver_signed_at`, `waiver_signed_by`, `photo_consent`). Keys: `youth-forms.ts`, `childcare-registration-actions.ts`, `internal-event-childcare-tab.tsx`, `opportunities-client.tsx`.
* **Event Youth tab UI (August 2026; removed September 2026):** The event workspace no longer shows this tab. It used summary KPIs (Total Youth, Childcare, Field Trip, Capacity Remaining, Missing Forms, Checked In) plus sub-tabs **Children | Offerings | Staff/Providers | Check-In**. Children = searchable roster; Offerings = read-only group summary (edit via Youth offerings panel above); Staff/Providers = provider panel + log hours; **Check-In** = check in/out confirmed children with pickup authorization (`setChildcareRegistrationCheckIn`). Requires SQL **`253_event_youth_checkin_waitlist.sql`**. Key: `internal-event-childcare-tab.tsx`, `childcare-registration-actions.ts`.
* **Event workspace Vendors tab (August 2026):** **Vendors** tab summary cards (Applications, Pending, Approved, Booth slots) plus sub-tabs **Applications | Approved | Booth slots** (`internal-event-vendors-tab.tsx`). Vendor settings panel remains above when staff can manage.
* **Per-ticket-type attendee questions (August 2026 / September 2026):** On event **Ticketing → Settings**, attendee questions can target specific ticket types (empty = all types). **Add youth question pack** presets age, grade, emergency contact, authorized pickup, allergies, and photo consent for selected kids ticket types. Questions stay available even when buyer fields use the org default. Helpers: `questionAppliesToTicketType`, `expandAttendeeQuestionSlots`. Key: `attendee-questions-editor.tsx`, `ticketing-checkout-ui-types.ts`.
* **Internal event delete guards (July 2026 / August 2026 / September 2026):** Delete is available on the event workspace and on the Events list (three-dot **Actions** → Copy or Delete). Server blocks delete when the event has **any** ticket orders/tickets (financial activity), **any** volunteer/vendor/childcare-provider sign-ups, **any** childcare/youth registrations, or a linked Vendor Hub bazaar (`vendor_hub_events.internal_event_id` is `ON DELETE RESTRICT`). Key files: `getInternalEventDeleteBlockers` in `lib/events/internal-event-actions.ts`, `components/events/internal-event-card-actions.tsx`.
* **In-place create event + optional on-site approval (September 2026):** Create event stays on the page it was opened from (campaign Event, department Events, Event Management Overview/Events, Master Calendar). **Online** and **External Venue** skip Facilities and never wait for approval. **On-site (Center)** shows a **View facility calendar** link (opens in a new tab) so staff can check space and come back to finish — no room picker in the create window. Org setting **Approval required** lives on Event Management → Settings → General (`event_management_settings.approval_required`, default **off**, SQL **`291`**). When on, only on-site events go to Pending. **Facilities Calendar Create event** jumps to **today** in Day view (no create popup); staff click an open time slot to open the form after checking availability. Legacy `/event-management/create` and `/request` redirect to `/event-management/events?create=1`. Key: `create-internal-event-button.tsx`, `facility-event-request-drawer.tsx`, `event-management-settings.ts`.
* **Event workspace status (September 2026):** Workspace status is a compact dropdown: **Draft**, **Pending**, **Live**, **Completed**, **Cancelled**. There is no **Approved** tag. **Pending** appears only while an on-site event is waiting (and only if Event Management → Settings → **Approval required** is on). Choosing **Live** from Pending runs `approveInternalEventRequest`. Key: `internal-event-status.ts`, `internal-event-status-select.tsx`, `internal-event-workspace.tsx`.
* **Event workspace Sign-ups (September 2026):** Event Management always shows **Sign-ups** (`?tab=volunteers` or `?tab=sign-ups`). A Vendor Hub bazaar and a program workspace (`/programs/[id]?tab=sign-ups`) use the same panel: **Slots** (one default row with hourly start, end, job name, and openings; **Add slot** on that row adds more jobs) and **Volunteers** (name, email, phone, slot, time). There is no sign-up toggle and no separate times card. One **Save** at the bottom writes slots and sets `requires_volunteers` when at least one time window is present, which lists the event or program on Sign Ups → Overview. Clearing every window and saving turns that off. **Staff** (`?tab=staff`) is paid staff only. Saved on `service_requirements.volunteers.windows` (`internal_events` or `programs`). Key: `event-volunteers-panel.tsx`, `program-volunteer-actions.ts`, `volunteer-windows.ts`.
* **Department workspace Events (July 2026 / September 2026):** Programs/ Events → **Departments** → **Events** (`?tab=activity`) lists that department’s `internal_events` with open/edit/delete (manage permission). CTAs: **View Master Calendar**; **Check space availability** → Facilities Calendar; **Create event** opens in place on the department page (no Facilities redirect). On-site events show a **View facility calendar** link so staff can check rooms and come back to finish. Panel: `components/departments/department-events-panel.tsx`.
* **Events Master Calendar (July 2026 / August 2026):** Master Calendar lives under **Event Management → Master Calendar** (`/event-management/calendar`) as a **sidebar menu item** (not an in-page tab). Events list is **Event Management → Events** (`/event-management/events`). Shows all `internal_events` for the month (facility, online, external) with department filter; not the Facilities room grid. Legacy `/workforce/departments/calendar` redirects here. **Facility schedule** deep-links Facilities `?sources=internal_event` for space conflicts. Key files: `internal-events-calendar-client.tsx`, `internal-event-calendar-queries.ts`, `event-management-section-path.ts`.
* **Event Management Overview vs Events (August 2026 / September 2026):** Sidebar first item is **Overview** (`/event-management`) — four KPI cards on one row (upcoming **one-time** and **recurring** series counts, Need Childcare / Volunteers / Vendors) plus a **This month** table of upcoming events (event name, **Ticketed** tag, date, childcare / volunteers / vendors needed). Ticket **Revenue** lives on Ticketing → Overview. **Upcoming** counts future-only events (start time has not begun; cancelled/declined excluded). Recurring series such as Tuesday Night Live count as **one** recurring event, not each meeting date. Period filter (Today / This Week / This Month / All Events / Past Events) still scopes Need Childcare / Volunteers / Vendors. **Attention required** stays below the table. **Events** (`/event-management/events`) is the view/manage catalog: **One-time** and **Recurring** tabs, search, Department, Status (Active / Draft / Past / All), Create event. One-time lists each date. Recurring shows **one row per series** (same name or `recurrence_config.seriesId`), with Schedule, next/last date, and remaining meetings; the name opens the **next upcoming** meeting (`/event-management/[id]`). Columns: Event, Department, Contact (requester), Phone, Email, Date, Time, Location, Space, Status (**Draft** / **Published** / **Completed** when the date has passed), ticket columns when relevant, then Actions (three-dot menu: **Copy** / **Delete**). Use **Columns** to show or hide optional fields. Rows sort soonest upcoming first (past dates stay hidden on Active). Searching a Recurring series shows KPI cards for remaining recurrences, schedule, and time. Key: `event-management/page.tsx`, `event-management/events/page.tsx`, `event-management-events-client.tsx`, `event-management-events-filters.ts`, `event-management-dashboard-panels.tsx`.
* **Internal Events Google Form import (September 2026):** `InternalEvents.xlsx` department requests → Event Management for MAS Dallas. One-time rows only (36 form one-time − 5 Other = 31 imported). Recurring programs skipped. Center Programs → Center; Quran Institute → Quran Institute for Ladies. Created departments **CYP**, **Scouts**, **Dawah Outreach**. Created rooms Main Lobby, Conference room, New Youth Lounge, Pool, Pool Room, Open space between the 2 buildings. Requesters are Directory contacts + event coordinator (no staff logins). Past → `completed`, future → `confirmed`; Community Calendar stays private. Overnight when the form end clock is at or before start. Tag `INTERNAL_EVENTS_XLSX_V1`. Script: `node scripts/import-internal-events-xlsx.mjs` / `--execute`. Reports: `scripts/reports/internal-events-xlsx-import-dry-run.json`, `internal-events-xlsx-import-execute.json`.
* **Public recurring gatherings import (September 2026):** Drop-in series into Event Management as one row per meeting, walk-in (`open_public`), no signup. **Learn, Love, Live the Quran** weekly Wed 9–10 AM MPH (last Wed of month potluck 9–11 AM); **Thursday Halaqa for Ladies** weekly Thu 11 AM–2 PM MPH (first Thu 2026-05-28 through last Thu of May 2027); **Tuesday Night Live** weekly Tue 7–8:30 PM Youth Lounge (middle school girls, **not** on Community Calendar); **Crochet Clique** four first-Saturdays every two months; **Men Talk** Jun–Jul Fridays plus named speaker nights. Public series `community_calendar_status = published`. **Her Space** skipped (no dates on the form). Tag `INTERNAL_EVENTS_RECURRING_PUBLIC_V1`. Script: `node scripts/import-internal-events-recurring-public.mjs` / `--execute`.
* **MUHSEN / Sabiqoon / Men in the Making (September 2026):** **MUHSEN Sunday School 2026-2027** is an Education academic program (not Event Management) with registration and a one-time Tuition fee plan. Offering **Ages 5-12** (capacity 5), Sundays 9:30 AM–1:00 PM Youth Lounge, lead Aliya Alison Lee. Tuition amount was not on the facility form — set it on the offering fee plan before taking payments. **Sabiqoon** (5 Sundays 2026-05-31–2026-06-28, Youth Lounge) and **Men in the Making** (Saturdays 2026-07-04–2026-09-05) are walk-in Event Management series like Tuesday Night Live, published to Community Calendar. Sabiqoon clock time was missing on the form (imported as 11:00 AM–1:00 PM). Men in the Making overlapping form windows were stitched at Aug 1 (Jul 4–25 MPH+Pool Room+Pool 12:00–2:45 PM; Aug 1–Sep 5 MPH+Banquet Hall+Pool 12:00–3:00 PM). Tag `MUHSEN_SABIQOON_MITM_V1`. Script: `node scripts/import-muhsen-sabiqoon-men-in-the-making.mjs` / `--execute`.
* **Event location types (July 2026 / August 2026):** Create/Edit event form: **Center** (venue(s) + Facility setup + calendar block), **Online** (optional **Meeting link** → stored in `location_address`; `location_label` stays `Online`), or **External Venue** (name + address). Facility setup only for Center. Master Calendar Upcoming panel shows the meeting link for online events. Migration **`210_internal_event_location_type.sql`** (`location_type`, `location_address`; sync skips calendar when `venue_id` is null). Optional comment clarify: **`248_internal_event_online_meeting_link_comment.sql`**. Legacy rows stay unset until edited.
* **Multi-venue facility events (July 2026):** Facility create/request/edit allow **one or more venues** via checkbox dropdown (`FacilityVenueMultiSelect`); menu stays open while checking, closes on **Done** or outside click. Junction table `internal_event_venues` (migration **`211_internal_event_multi_venues.sql`**); `internal_events.venue_id` stays the primary (first) venue. Calendar sync writes one `resource_reservations` row per linked venue. Run **`210`** then **`211`** in Supabase SQL Editor.
* **Unified Facilities event request drawer (July 2026 / September 2026):** The same booking drawer is used for create/edit. **Create from Event Management / campaign / department / Master Calendar** stays on that page (`CreateInternalEventButton`, `spaceMode=calendar-link`) — on-site has a **View facility calendar** link, not a room picker. **Facilities → Calendar → Create event** goes to today’s Day view; click an empty slot (or grid cell) to open the create drawer with that room and time (`spaceMode=select`). **Online** and **External Venue** confirm immediately (no Facilities, no approval). **On-site** waits only when Event Management → Settings → **Approval required** is on (default off). Prefills department + requester name. Schedule is **One-time**, **Recurring** (daily/weekly/monthly rule), or **Custom dates** (add meeting dates one at a time; same time of day; still listed on Events → Recurring as `Custom dates`). Legacy `/event-management/create` and `/request` redirect to Event Management Events with `?create=1`. **Edit** from event cards / workspace (`/event-management/[id]/edit`) opens the **same drawer**. Drawer is **booking-only** (date/time/location/setup/recurrence) — registration, staff, youth, and vendors are configured on the **event workspace** tabs. Staff Tools keeps `/customer/staff/events/request` (same drawer, calendar-link). Key files: `facility-event-request-drawer.tsx`, `create-internal-event-button.tsx`, `facility-event-edit-page-client.tsx`, `reservation-calendar.tsx`, `internal-event-actions.ts`, `event-recurrence.ts`.
* **Fix event submit ON CONFLICT (July 2026):** After multi-venue indexes (`211`), the calendar sync trigger must not use `ON CONFLICT (organization_id, source_type, source_id)` for internal events. The live trigger calls **`sync_internal_event_reservation`** (not `sync_internal_event_to_resource`). Run **`scripts/213_fix_internal_event_reservation_trigger.sql`** if submit fails with that Postgres error.
* **Fix venue rental edit ON CONFLICT (August 2026):** Same index change broke `sync_rental_reservation_to_resource` (and legacy `sync_venue_booking_reservation`) when staff edit spaces/dates on a rental. Run **`scripts/218_fix_venue_rental_reservation_sync.sql`** — replaces ON CONFLICT with delete+insert, matching the internal-event fix. **Setup/cleanup expansion restore + backfill (August 2026):** `218` omitted buffer expansion from `209`. Run **`scripts/222_venue_rental_setup_cleanup_buffers.sql`**, set org/space defaults, then **`scripts/223_backfill_venue_rental_setup_cleanup_buffers.sql`** to restore sync expansion and stamp existing `rental_reservations` (calendar blocks refresh via trigger).

* **Venue rental Google Form import (July 2026):** Dry-run/execute script `scripts/import-venue-rental-form-responses.mjs` loads Form Responses CSV into `venue_rentals` + `rental_reservations` (calendar via sync trigger). **Scope:** Banquet Hall and/or Youth Lounge only; both → two slots. End time missing/`Option 1`/invalid → start+4h (America/Chicago). Dedupe email+date+venues (keep latest). Contacts via `find_or_create_contact_for_org` + membership in contact group **Venue Rental**. Status map: Approved→`approved_pending_payment`, Deposit Received→`confirmed`, Complete→`completed`, Cancelled→`cancelled_before_payment`, blank→`completed` if past else `submitted`. **Type of Event** maps to `venue_rental_event_type_id` (match/create in `venue_rental_event_types`). Payments not imported (separate later). Report: `scripts/reports/venue-rental-form-import-*.json`. Backfill for rentals imported before FK was set: `scripts/backfill-venue-rental-event-types.mjs` (parses `Event type:` from notes). **Keep-from-month cleanup (July 2026):** `scripts/cleanup-imported-venue-rentals-keep-month.mjs` deletes Google Form imports (`VENUE_RENTAL_GOOGLE_FORM_V1`) whose event start is **before** the cutoff month (default July 2026 America/Chicago) and keeps that month plus all later; **contacts are never deleted**.

* **Venue Rentals Settings (July 2026 / August 2026):** Settings tabs: **General** | **Notifications** | **Event Types** | **Add-ons** | **Discounts** (`/bookings/settings/general`, …; legacy `/bookings/settings/policies` redirects to General). **General:** (1) **Security deposit** — per-org `venue_rental_settings.security_deposit_enabled` (default off). When off: approve/record payment hide security deposit; post-event **Mark completed**. When on: security deposit on approve + inspection → refund. (2) **Customer documents** — upload Policies & procedures + Pricing guide PDFs to storage bucket `venue-rental-docs`; stamped on submit (`policies_sent_at` + URL snapshots). (3) **Approval after agreement** — `approval_mode` `manual` (staff approve after customer agrees) or `auto_after_agreement` (approve on agree; deposit = quoted total). (4) **Setup & cleanup buffers (August 2026)** — org defaults `default_setup_minutes` / `default_cleanup_minutes` (hours in UI) applied to new `rental_reservations`; occupied calendar window = event − setup … event + cleanup. Optional per-space override on Facilities → Spaces (`venues.setup_minutes` / `cleanup_minutes`, NULL = inherit). Conflict checks expand the candidate window the same way. SQL: **`scripts/222_venue_rental_setup_cleanup_buffers.sql`**; stamp existing bookings + restore sync expansion: **`scripts/223_backfill_venue_rental_setup_cleanup_buffers.sql`**. Customer portal: agree checkbox on rental detail; staff approve blocked until agreed (bypass checkbox for exceptions). SQL: `scripts/220_venue_rental_org_settings.sql`, `scripts/221_venue_rental_customer_documents.sql`. Add-ons catalog (`rental_addons`) supports create/edit/delete (deactivate if already used on a rental) with name, price, description, and active flag. List order is set by **drag-and-drop** (persists `sort_order` via `reorderRentalAddons`). Seed/update defaults (Table Covers $10, Chair Covers $2, Plate Chargers $1, Gift Table Setup $50): run `scripts/216_venue_rental_addon_catalog.sql`. **Post-event fees (August 2026):** also seed **Extra Cleaning** and **Damage Charge** via `scripts/219_venue_rental_post_event_addons.sql`. Financial → **Add charge** uses this catalog (quantity × unit price) instead of generic charge types. Facilities and EM event-types routes redirect to Venue Rentals Event Types for now; Event Management will get a separate catalog later. **Nav stability (July 2026):** middleware no longer bounces signed-in users to `/login` on transient `getUser()` failures when Supabase auth cookies are present; dashboard access guard no longer clears the org cache on every pathname change (those two were causing refresh/login thrash that looked like an infinite loop when opening Venue Rentals → Settings).

* **Venue Rentals Dashboard vs Requests (July 2026):** `/bookings/overview` shows **confirmed upcoming** rentals only (KPI cards: upcoming / this week / next 30 days / balance due) plus **View all requests**. `/bookings/requests` is the **intake queue** (Submitted / Pending / Approved) with KPI cards (**Submitted**, **Approved** — tinted tones) and Status filter: **All | Submitted | Pending | Approved | Confirmed | Completed | Cancelled | Declined**. **Confirmed** (deposit received) is hidden from the default All queue like Completed / Cancelled / Declined — ongoing work lives on **Payments** (`/bookings/payments`); use Status → Confirmed only for history. Staff badge for `approved_pending_payment` is **Approved** (deposit due); a completed money payment (deposit / final / installment / add-on / cleaning / adjustment — not discount/credit/security alone) auto-moves to **Confirmed**. Opening **Requests** runs `reconcileApprovedVenueRentalsWithPayments` so stuck Approved+paid rows leave the queue without opening each detail page. **Auto-complete (July 2026):** Confirmed rentals become **Completed** after the latest reserved slot `end_at` passes — hourly cron `GET|POST /api/cron/venue-rental-auto-complete` plus on load of Requests/Overview. Queue row click opens the rental; actions menu (Approve | Pending) only when reviewable. **Queue columns (July 2026):** Customer | **Date / Spaces** (event date/time bold on top, space name under) | Event type | Status — sorted by **earliest event start ascending** (soonest first). Request/submitted timestamp is shown on the rental detail page (`Requested …`), not as a list column. **Row actions (August 2026):** Click a row to open the rental and approve / mark pending there. The Requests ⋮ action menu was removed. **Editable Customer card (August 2026):** On `/bookings/rentals/[id]`, staff with manage permission use **Edit** on the Customer section to change spaces, date/time, event type, and notes in place (no separate form page). Saves via `updateVenueRentalRequestDetails` (conflict-checked; Google Form import metadata in notes is preserved). Contact name/email/phone stay linked to the contact record. **Add booking (July 2026):** staff with manage permission get a **Create New Rental Request** button that opens a dialog to create a `submitted` rental for any contact (one or more spaces via checkboxes, shared date/time, setup style from Facilities → Settings → Setup Styles, optional event type/notes, **add-ons with quantities**). Dialog shows live **Total fee** (space rate × hours + add-ons). Selected add-ons persist via `rental_selected_addons` (`createStaffVenueRentalRequest`). Uses `createStaffVenueRentalRequest`. **Queue conflict checks (July 2026):** list/dashboard conflict flags use one batched `resource_reservations` range query (`loadRentalConflictFlags`) instead of per-reservation round-trips — needed after bulk Google Form import (~150 rentals).

* **Venue Rentals Settings → Discounts (July 2026):** `/bookings/settings/discounts` — optional catalog of rental discount policies (`venue_rental_discount_policies`). Each policy is **fixed $** or **percent** off the space fee, with conditions: **multi-venue** (min venues, default 2+) and/or a **Contacts discount tag** (non-profit, top donor, etc.). Tags stay under Directory → Settings; rental policies only reference them. When multiple policies match, the **largest dollar savings** wins (no stacking). Applied on Payments Total Charges and rental Financial quote. Add-ons remain $0 until staff update them. **SQL:** `scripts/217_venue_rental_discount_policies.sql`. Key files: `venue-rental-discounts-client.tsx`, `venue-rental-discount-actions.ts`, `venue-rental-discount-policies.ts`.

* **Venue Rentals Payments (July 2026):** Sidebar **Payments** → `/bookings/payments` — financial ledger / receivables (not a duplicate of Requests). **Default list:** Hides **Declined**, **Cancelled (before payment)**, and **Hold expired** when no payment was received — nothing to collect. **Cancelled after payment** stays so staff can keep, refund, or partially refund the deposit. Summary cards: **Total Charges**, **Payments Received**, **Outstanding Balance**, **Past Due**. **Total Charges** = space fee for requested slots from venue day pricing (**flat price for that date** when set, else hours × hourly) in America/Chicago; **add-ons forced to $0** for now (staff can update later). Payment status is never auto-**Complimentary** (zero charges → No Charges). **Received** / credits from payment ledger; **Balance Due** = charges − received − credits. Table: Customer (column filter), Event/Space, Event Date, money columns, **Payment Status** / **Next Action** (column filters). Row click opens the rental Financial section (no row action menu). Rental detail **Financial** panel uses the same quoted charges basis. **Apply Discount (August 2026):** Financial actions include **Apply Discount** (fixed $ or % of current total charges) separate from **Apply Credit**; writes a completed `discount` ledger row via `applyVenueRentalDiscount` (notes no longer say “Staff discount”). Reusable auto rules remain under Settings → Discounts. **Edit transactions (August 2026):** Transactions table **Edit** updates method, date, reference, notes, and receipt URL (`updateVenueRentalTransactionDetails`); pending charges can also change amount. Completed amounts still require Void + re-record. **Add charge (August 2026):** dropdown lists active Settings → Add-ons (quantity × unit price); Extra Cleaning / Damage Charge map to cleaning/adjustment ledger types; quoted total + these extras update balance due. **SQL:** run `scripts/215_venue_rental_payment_ledger_fields.sql` and `scripts/219_venue_rental_post_event_addons.sql`. Requests remains operational (approve/schedule/cancel).

* **Venue rental payments import (July 2026):** `scripts/import-venue-rental-payments.mjs` matches `Venue Rental Payments.csv` to existing `venue_rentals` by billing-contact email/phone (or email in Google Form notes). Unmatched payments skipped. Writes `rental_payments` (`deposit` / `remaining_balance` / `refund`; `paid_manually` or `refunded`). Idempotent via notes tag `VENUE_RENTAL_PAYMENTS_V1`. Reports: `scripts/reports/venue-rental-payments-import-*.json`. **Cleanup (July 2026):** `scripts/cleanup-imported-venue-rental-payments.mjs` deletes rows tagged `VENUE_RENTAL_PAYMENTS_V1`, sets past non-cancelled rentals to `completed`, and resets future rentals that were bumped to `deposit_paid` by the import back to `approved_pending_payment`.

* **Organization audit log (June 2026):** Settings → **Audit Log** (`/settings/audit-log`) — append-only history of donation ledger edits (payment update/void/refund/allocate, pledge update/payment/cancel) and permission changes (member role assignment, role permission toggles). Table: `organization_audit_logs` (migration `142_organization_audit_logs.sql`). Writes via service role in `lib/audit/organization-audit-log.ts`; reads via RLS for staff with `settings.users.view`, `settings.roles.view`, `donations.view`, or `donations.manage`. Permission toggles route through `setOrganizationRolePermissionAction` so changes are logged server-side.
* **Org billing view (June 2026):** `/billing` (sidebar **Billing**, pinned to the bottom of the icon rail; `/settings/billing` and `/settings/subscription` redirect here) — plan price, monthly total, plan limits, enabled modules, payment methods on file, and billing history (`lib/organizations/organization-billing-actions.ts`, `organization-subscription-summary.ts`). Visible to platform support sessions, `organization_members.role` of `super_admin`/`owner`, or org role name **Super Admin**. Apply migration `121_organization_billing.sql` for payment methods and invoice history tables. **Program modes (September 2026):** Academic/Seasonal packaging is no longer editable on tenant Billing; it is set only on Platform Admin → Organizations → Modules under Programs. **Persona bundle KPI (September 2026):** Removed the Custom mix / persona bundle card from tenant Billing.
* **Subscription terms (June 2026):** Platform admin → Organizations → **Billing** tab sets `subscription_start_date`, optional **3 months free** (`complimentary_months`), and optional **first year special rate** (`first_year_special_monthly_rate`). Org `/billing` shows start date, complimentary period, effective rate, and first-year pricing notice (standard rate after year one; owner may adjust pricing). Migration `123_organization_subscription_terms.sql`. API: `PATCH /api/platform/organizations/[id]/billing-terms`.
* **Platform admin nav loop (August 2026):** Clicking **Organizations** (or other `/admin/*` sidebar items) refetched the current page forever. The platform sidebar delayed rendering links until after mount, which retriggered Next.js 16 viewport prefetch of the active route. Sidebar now renders immediately with `prefetch={false}`. Organizations detail sheet mounts only when an org is selected; plan/role Selects no longer use an empty string value (Radix loop). Login for platform admins goes to `/admin/organizations` instead of `/admin`.

---

## Current Issue

User Invitations

File:

app/api/organizations/invite-user/route.ts

Status:

Working — requires Supabase email + redirect URL configuration (see `docs/Known_Issues.md`)

---

# Customer Portal

Status: Partial

## Module-aware navigation (June 2026)

Customer sidebar and dashboard only show areas enabled for the active organization (`organization_modules`), matching the staff sidebar.

| Customer area | Required module slug |
|---------------|----------------------|
| Venue Rentals | `bookings` |
| Donations | `donations` |
| My Transactions | any of `donations` / `programs` / `bookings` / `membership` |
| Programs | `programs` |
| My Bazaars (approved vendors only) | `vendor-hub` |
| Opportunities | `membership` |
| My Tickets | `event-management` (or `ticketing`) |
| Profile → Applications (Volunteer / Childcare) | `programs` or `event-management` |
| Profile → Applications (Vendor) | `vendor-hub` |
| Dashboard / Profile | always visible |

Key files: `lib/customer/customer-portal-modules.ts` (client-safe), `lib/customer/customer-portal-modules-server.ts` (server loaders/guards), `components/customer/customer-nav.tsx`, `app/(customer)/layout.tsx`. Disabled module routes redirect to `/customer/dashboard`. **Dashboard** (`/customer/dashboard`) is the customer home page: compact welcome header (first name, email, member since, Edit Profile) plus module-aware previews. With Fund Development enabled it shows Lifetime Giving / Active Pledges / Outstanding Balance, **Needs Your Attention** (outstanding pledges; hidden when none), up to **2 featured campaigns**, and compact **Recent Activity** from existing payments and pledges. Empty attention/activity/campaign sections are hidden rather than filled. Other modules can add sections later without a plugin framework (`getCustomerDashboardSectionFlags` in `lib/customer/customer-dashboard-data.ts`). Campaigns have no featured-flag column; the dashboard picks up to two active campaigns (prefer goal + description). **My Transactions** (`/customer/transactions`): customer read-only mirror of contact **Financial** (KPIs, Financial by Module, Recent Transactions, Financial Summary / open balances) via `ContactFinancialPanel` `variant="customer"` + `loadCustomerMyTransactionsSummaryAction`. Visible when donations, programs, bookings, or membership is enabled. Giving UI lives under **Donations → Giving Opportunities**; donations tab **Giving History** lists donation payments. Customer portal **My Donations** (`/customer/donation`) uses Donation Options on Giving Opportunities (campaigns live on the Dashboard, not this tab), dynamic summary cards (Lifetime Giving, Active Pledges, Outstanding Pledge Balance, and Next Payment only when scheduled), and polished empty states. Customer sidebar branding uses the active org `logo_url` with **organization name** in bold below the logo (falls back to name-only or Manaratee logo). **Profile** submenu (Family, Notification Preferences, Applications) appears only after the donor opens Profile. **Applications** lists Vendor, Volunteer, and Childcare only when the matching product is subscribed: Volunteer and Childcare need **Programs** or **Event Management** (staff review is Administration); Vendor needs **Vendor Hub**. A Fund Development–only org does not see Applications. Direct `/customer/apply/*` URLs redirect to the dashboard when the module is off. **Notification Preferences** (`/customer/profile/notifications`) shows toggles only for org-enabled modules (`lib/customer/customer-notification-preferences.ts`); Donations module includes payment completed, payment charges, failed transactions, pledge reminders, and SMS payment reminders, plus org-wide newsletter.

For a donations-only org (e.g. MAS Dallas), enable only `donations` in platform admin → organization modules.

**Portal switcher (July 2026):** User menu **Switch portal** appears only when the same login has a **personal (customer) portal** and at least one staff-side portal (Admin Dashboard, Staff Tools, or Teaching). **My Classes** (teaching) is reached only via Switch portal — not duplicated in the personal-account sidebar. Staff-only accounts (e.g. `admin@org` with admin + staff-tools permissions but no personal/customer account) do not see the switcher. Key: `shouldShowPortalSwitcher` in `lib/auth/resolve-portal-permissions.ts`, `components/portal/portal-switcher.tsx`.

**Donor join deep-link (June 2026 / August 2026):** Settings → Users exposes two links: general customer join and **Donor signup and give**. Copied URLs always use **https://app.manaratee.com** (`getShareableAppBaseUrl`), not localhost. The donor link is `/join/{org-slug}?next=/customer/donation?give=one-time` (encoded in the URL). After signup or sign-in, the user is routed to `/customer/donation` and the **Donate** dialog opens (one-time by default). Requires donations module + org Stripe Connect (Donations → Settings → Online Payments). Key files: `lib/organizations/join-organization-url.ts`, `lib/app/get-app-base-url.ts`, `lib/auth/sanitize-customer-redirect-path.ts`, `components/customer/organization-join-client.tsx`, `components/settings/organization-join-link-card.tsx`.

## Customer Venue Rentals (pilot — Phase 1 UX)

Status: Pilot preparation (June 2026)

**Intended staff process (July 2026):**
1. Customer submits → **Submitted** (just received)
2. Admin marks **Pending** while in review / waiting for more info, or **Approve** / **Decline**
3. **Approved** (`approved_pending_payment`) — deposit requested with hold deadline; customer notified to pay
4. Deposit received → automatically **Confirmed**
5. Event date passes → **Completed** automatically (latest reservation `end_at`; cron + Requests/Overview load)
6. **Cancelled** if the rental must be cancelled; **Declined** if the request is turned down

Statuses updated to match: submit lands on `submitted`; new `pending`; staff label for approved-awaiting-deposit is **Approved**; `deposit_paid` / `security_deposit_paid` treated as confirmed. Run **`scripts/206_venue_rental_status_process.sql`**. Key files: `lib/bookings/venue-rental-status.ts`, `venue-rental-actions.ts`, `venue-rental-auto-complete.ts`, `venue-rental-detail-client.tsx`, `venue-rental-requests-queue.tsx`. Cron: `app/api/cron/venue-rental-auto-complete/route.ts` (hourly in `vercel.json`).

Routes: `/customer/rentals`, `/customer/rentals/new`, `/customer/rentals/[id]`. Customer detail **Status timeline**: Request submitted → Request approved → Deposit paid → Reservation confirmed → Full balance paid (due 14 days before event) → Event completed (no Agreement signed — policies acknowledged on submit; no security deposit paid/refunded steps). On submit, a **72-hour temporary hold** blocks the requested space/time on the calendar (`temporary_hold` + `hold_expires_at`); approval resets a fresh 72h payment hold. Remaining balance `due_at` is set to **event start − 14 days**. **Book a Space** (`/customer/rentals/new`): click the centered date header to open the month calendar (no sidebar calendar). Click an open grid slot to open the request dialog with **From / to** time selects (30-minute steps within space hours). **Facility setup is required** (expected attendance, **chairs per table**, setup style from Facilities → Setup Styles). App shows **tables needed** = ceil(attendance ÷ chairs per table). Add-on quantities: plate chargers / chair covers × attendance; table covers × tables; other add-ons flat. Live **Total charges** (space fee + add-ons) shown before submit. When org has uploaded Policies / Pricing guide (Venue Rentals → Settings → General), the request form shows download links and requires a **I have read…** checkbox before submit (records `policies_agreed_at` at submit). Customer add-ons exclude post-inspection fees (**Cleanup Fee**, **Extra Cleaning**, **Damage Charge**), collapse duplicate catalog names (e.g. Chair Covers / Gift Table vs Gift Table Setup), and list A–Z. SQL: **`scripts/224_operational_brief_chairs_per_table.sql`**, catalog cleanup **`scripts/225_venue_rental_addon_catalog_cleanup.sql`**. Grid hours/rates come from each space’s admin day schedule (`rental_space_pricing` / Spaces settings).

**Phase 1 Deliverable #3 (payment UX honesty):** Customer payment and contract-signing flows clearly state that **staff will email payment instructions** and handle agreement follow-up. Disabled “Pay deposit” / “Sign agreement” buttons removed; informational callouts replace them. Payment architecture unchanged — `rental_payments` ledger and future Stripe checkout (Phase 6) remain the target path.

**Phase 1 Deliverable #1 (cancel rental staff UI):** Staff can cancel active rentals from `/bookings/rentals/[id]` via `cancelVenueRental`. Eligible statuses: awaiting approval, awaiting payment, partial payment, confirmed. Blocked during refund workflow and terminal states. Releases `rental_reservations` (calendar sync), appends cancellation to rental notes, writes `reservation_override_logs`. After-payment cancellations require confirmation when payments are recorded.

**Phase 1 Deliverable #2 (hold expiry automation):** Unpaid holds expire automatically via scheduled cron. Targets **submitted / pending / awaiting_supervisor_approval** (72h request hold from submit) and **approved_pending_payment / deposit_paid / security_deposit_paid** (fresh 72h window on approve) when `hold_expires_at` has elapsed. Sets rental → `hold_expired`, `rental_reservations` → `expired` (calendar release via existing sync). Multi-tenant safe: service-role job processes all organizations with org-scoped updates; staff `expireVenueRentalHolds` remains for single-org manual runs. Cron: `GET|POST /api/cron/venue-rental-hold-expiry` (Bearer `CRON_SECRET`; dev open when unset). Vercel schedule: hourly (`0 * * * *`). Backfill open requests without expiry: **`scripts/226_venue_rental_request_hold_backfill.sql`**.

**Live-safe validation:** `node scripts/validate-venue-rental-hold-expiry.mjs` — read-only dry-run (SELECT only; no cron invocation). Requires `NEXT_PUBLIC_SUPABASE_URL` + `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`. Production also requires `CRON_SECRET`. Report: `scripts/reports/venue-rental-hold-expiry-validation.json`.

**Phase 1 Deliverable #4 (force-book override UI):** Authorized staff (`BOOKINGS_MANAGE` or `PROGRAMS_MANAGE` + finance visibility) can force-book pre-confirmation rentals from `/bookings/rentals/[id]` via `forceBookVenueRentalWithOverride`. Exception-only UI with amber warning card, required override reason, confirmation dialog, conflict visibility, and outstanding-payment acknowledgement. Sets rental → `confirmed` without marking payments paid; writes `reservation_override_logs` (`action: force_book`) with previous/next status and override metadata. Blocked for confirmed, terminal, and refund workflow states.

Key files:

* `lib/bookings/customer-rental-process-guidance.ts` — customer-facing copy for staff-mediated payment and contract review
* `components/customer/rentals/customer-rental-process-guidance-callout.tsx` — shared callout UI
* `components/customer/rentals/customer-rental-next-action-panel.tsx`, `customer-rental-payments-section.tsx`, `customer-rental-documents-section.tsx`
* `components/bookings/venue-rental-detail-client.tsx` — staff cancel + force-book UI
* `lib/bookings/venue-rental-status.ts` — `canStaffCancelVenueRental`, `canStaffForceBookVenueRental`, `summarizeOutstandingRentalPayments`
* `lib/bookings/venue-rental-hold-expiry.ts` — `expireVenueRentalHoldsForScope`, `runVenueRentalHoldExpiryJob`
* `app/api/cron/venue-rental-hold-expiry/route.ts` — cron entry point
* `vercel.json` — hourly hold-expiry schedule

Tests: `lib/bookings/customer-rental-process-guidance.test.ts`, `lib/bookings/customer-venue-rental-experience.test.ts`, `lib/bookings/venue-rental-cancel.test.ts`, `lib/bookings/venue-rental-force-book.test.ts`, `lib/bookings/venue-rental-hold-expiry.test.ts` (included in `npm run test:conflicts`).

**Phase 1 Deliverable #5 (pilot readiness validation):** Read-only harness `node scripts/validate-venue-rental-pilot-readiness.mjs` checks deliverables, workflow actions, env vars, unit tests, hold-expiry dry-run (`eligibleCount = 0`), and audit log readability. Full staff/customer E2E still requires manual walkthrough — no live mutations during validation. Pilot assumes **external payment collection** and **staff-mediated email** for payment instructions (no Stripe checkout for venue rentals in Phase 1).

## Pilot Data Cleanup — Vendor Hub (June 2026)

Status: **Vendor import cleanup complete** (MAS Dallas pilot org)

Removed **255** legacy imported rows from `public.vendors` (May 2026 CSV import). These were standalone directory records with no `contact_id` — not part of the contact-centric Vendor Hub model (`lib/vendor-hub/contact-centric-model.ts`).

**Bazaar create/edit (August 2026 / September 2026):** Create/Edit Bazaar Event is core details only: name, dates, hourly start and end (one list: 11 AM, 12 PM, 1 PM), location, description, optional on-site spaces, primary contact, and Community Calendar. Organizer name is the tenant organization (for example MAS Dallas) and is stored on `organizer_name` at save. Event type, vendor applications, booth setup, payments, public info, and internal notes are not on this form. Booth setup and payments are on the bazaar **Settings** tab. Persists `organizer_contact_id`, `organizer_name`, and `venue_id` on `vendor_hub_events`. On-site spaces are optional: check one or more facilities and each is held on the Facilities calendar (`internal_event_venues`; `vendor_hub_events.venue_id` stays the first space). Off-site leaves every space unchecked. There is no Event Management picker, ticketing, or program link. Run **`scripts/227_vendor_hub_event_organizer_venue.sql`**, **`scripts/300_event_management_source_of_truth.sql`**, and **`scripts/305_bazaar_owned_internal_events.sql`**.

**Vendor Hub Reports (August 2026 / September 2026):** `/vendor-hub/reports` no longer uses hardcoded sample vendors/revenue. Tabs are **Orders** (`?tab=vendor-sales`), **Booth Performance**, and **Participation History** (optional `?eventId=` on orders/booth; `?tab=history` and optional `?contact=`). **Orders** is one row per booth assignment/payment. **Type** is what the vendor sells (coffee, clothing, hot food) from `vendor_hub_vendor_types`; **Booth type** is the physical space (stage, lobby, corner, regular, outdoor). Vendor name, email, and phone are separate columns, with a Columns popup and CSV export. The bazaar event **Orders** tab is the same report filtered to that event. Lifetime revenue, vendor counts, and booth utilization live here. Vendor Hub **Overview** is an attention queue (onboarding, next-bazaar booth inventory, recent orders). Empty states when there are no assignments/payments. Vendor names prefer application `business_name`, then `contacts.full_name`. **Booth Performance** uses organization default booth types from Settings when the event has that layout (totals from numbered inventory, not Eventbrite ticket-type counts). Key files: `lib/vendor-hub/booth-orders.ts`, `booth-orders-queries.ts`, `components/vendor-hub/booth-orders-table.tsx`, `vendor-hub-reports-queries.ts`, `vendor-hub-reports-client.tsx`.

**Bazaar event Orders tab (August 2026 / September 2026):** Event workspace tabs are **Overview | Orders | Evaluations | Messages**. Former **Reservations** and **Payments** tabs removed (old URLs redirect to Orders). Orders is the same report as Reports → Orders, filtered to this bazaar (row click still edits booth/fee). Route: `/vendor-hub/events/[eventId]/booths`. Key: `lib/vendor-hub/booth-orders-queries.ts`, `components/vendor-hub/booth-orders-table.tsx`, `components/vendor-hub/events/bazaar-event-vendors-client.tsx`, `lib/vendor-hub/vendor-hub-nav.ts`.

**Bazaar event Overview (September 2026):** The event name is a link that opens Edit Bazaar Event. KPI cards are **Booth registrations** (reserved/total, with remaining booths), **Revenue collected**, and **Evaluations pending**. Below that, **Booths by type** and **Recent orders** are for this bazaar only. Flyer, public share link, and copy/cancel/delete are on **Settings → General**. Booth pricing and booth types are on **Settings → Booths**. The **Sign-ups** tab is always shown, with **Slots** and **Volunteers**. There is no sign-up toggle; saving slots sets `requires_volunteers`, which lists the bazaar on Sign Ups → Overview. Clearing every slot and saving turns that off. Key: `bazaar-event-overview-client.tsx`, `bazaar-event-settings-client.tsx`, `bazaar-event-name-button.tsx`.

**Vendor org application intake (August 2026 / September 2026):** Customers apply at `/customer/apply/vendor` when **Vendor Hub** is subscribed (also listed under Profile → Applications). Fields are driven by `lib/vendor-hub/vendor-application-fields.ts` (toggle/add definitions to grow the form later). Staff share **Copy apply link** and review at **Vendor Hub → Network → Onboarding** (`/vendor-hub/network/onboarding`) — colorful status cards (Total / Pending / Approved / Rejected), status dropdown filter (no All/Pending/Approved/Rejected pill tabs), and one Submissions table. Columns: Applicant, Business Name, Business Type, Email, Submitted, Status (no Type/Actions). Rows open `/applications/[id]`. Approval grants the vendor role → Vendor Network. Apply is blocked only by an **approved or pending application** — a `vendor` contact role alone does not block re-apply (`hasApprovedOrgVendorApplication`). **One-time import cleanup (org-scoped script, not product default):** `node scripts/delete-imported-vendor-applications.mjs --org-id <uuid>` (dry-run) / `--execute` deletes that org’s approved vendor_hub vendor applications while keeping contacts, vendor roles, and participation history. Key: `components/customer/vendor-apply-client.tsx`, `vendor-application-form.tsx`, `app/(customer)/customer/apply/vendor/page.tsx`.

**Customer vendor profile (August 2026):** Approved vendors edit business name, type, products, social (Facebook/Instagram/website), and contact details at `/customer/profile/vendor` (also **Edit vendor profile** on My Bazaars). Updates the linked CRM contact + approved vendor `applications.form_data` — no duplicate contact. Imported vendors should log in with the same email to claim their contact. Run **`scripts/231_customer_vendor_profile_rls.sql`** for customer UPDATE on own vendor apps + SELECT on vendor types (actions also use service role after ownership check). Key: `lib/vendor-hub/customer-vendor-profile-actions.ts`, `components/customer/customer-vendor-profile-client.tsx`.

**Vendor Hub Overview (August 2026 / September 2026):** `/vendor-hub` uses the Fund Development dashboard layout. The staff header (Manaratee logo, organization, account) and breadcrumbs stay fixed on every Vendor Hub page. KPI cards: **Active events**, **Onboarding pending**, **Booth requests**, and **Booths still open**. **Action Required** lists onboarding, booth requests, unpaid booths, and open booths when those counts are above zero. **Active events** lists today and upcoming bazaars. **Quick Actions** are blue links (Create bazaar, Vendor Network, Vendor onboarding, Reports). Booths by type and recent orders stay on the bazaar workspace and Reports. Lifetime sales stay on Reports. Key: `vendor-hub-chrome.tsx`, `vendor-hub-dashboard-client.tsx`.

**Community Calendar (August 2026 / September 2026):** Shared top-level nav **Community Calendar** → `/community-calendar` (staff). Shown when the org has **Vendor Hub and/or Event Management**. Lists **Public** `internal_events` (`community_calendar_status`; SQL **`247`**, **`300`**, **`305`**). Published bazaars appear from their Vendor Hub date/place hold; staff bazaar cards open Vendor Hub (other events open Event Management). Visibility UI is **Private** / **Public** only (legacy `community_visible` still readable; saving as Public writes `published`). Featured block shows organization name, full date, day/time, and location with address; staff can **drag the featured flyer** to set crop (`flyer_focal_x` / `flyer_focal_y`, SQL **`249`**). Publish from event **Settings → General** → Community Calendar card, or bazaar create/edit. Legacy `/vendor-hub/community-calendar` redirects. **Public (no-login) browse:** `/o/[orgSlug]/community-calendar` — featured nearest upcoming + flyer, category circles from org **event types**, Browse tabs All / Today / This weekend, 4-column cards (flyer, name, day/time, location, Free or ticket prices). Ticketed Event Management cards → `/o/[orgSlug]/events/[eventId]` (view + buy tickets via join/sign-in). Bazaar cards on the public calendar are listings only (not ticket checkout). Copy public link from staff Community Calendar or Settings → Users. Key: `lib/community-calendar/*`, `public-community-calendar-view.tsx`, `community-featured-flyer.tsx`, `internal-event-community-calendar-card.tsx`.

**Vendor Network count sync (August 2026):** Dashboard “Approved Vendors” previously counted application rows; Vendor Network listed contacts with `vendor` role — those could diverge after CSV import/merge. Opening Vendor Network (and loading dashboard metrics) now backfills missing `contact_roles` from approved vendor applications; both surfaces use distinct vendor-role contacts. Run **`scripts/232_backfill_vendor_roles_from_applications.sql`** once if needed. Key: `lib/vendor-hub/vendor-network-sync-actions.ts`.

**Vendor inactive after 2 years (August 2026):** Vendor Active/Inactive is based on **Last Activity** only (`contacts.last_activity_at`, else `created_at`) — older than 2 years = Inactive. Vendor Network Status filter uses that date (not the raw status field alone). Opening Vendors also syncs `contacts.status` to match. Optional SQL: **`scripts/233_vendor_inactive_after_two_years.sql`**. Key: `lib/vendor-hub/vendor-activity.ts`, `ensureVendorInactiveStatusForCurrentOrg`.

**Add vendor to event (August 2026):** On the event Orders tab, **Add vendor** searches the **Vendor Network** only. If the vendor is missing, **Create new vendor** searches Contacts (or creates a contact), then creates the vendor profile + `vendor` role. After selection, enter business name, vendor type, optional booth, fee/payment, products/services, and notes for the event. Click a participating vendor row to **edit** booth/fee/type/notes for that event, or **remove** them with an optional fee refund (records `payment_type=refund`, cancels assignment/participant). Key: `components/vendor-hub/vendor-picker.tsx`, `components/vendor-hub/events/create-vendor-dialog.tsx`, `components/vendor-hub/events/add-event-vendor-dialog.tsx`, `components/vendor-hub/events/edit-event-vendor-dialog.tsx`, `lib/vendor-hub/vendor-search-actions.ts`, `lib/vendor-hub/add-event-vendor-actions.ts`.

**TicketOrders.csv Event Management import (August 2026):** Historical Eventbrite `TicketOrders.csv` → Event Management for MAS Dallas. Dry-run default; `--execute` writes `internal_events`, `event_ticket_types`, `ticket_orders`, `tickets`, and matches contacts by email (`find_or_create_contact_for_org`). Eventbrite repeats the order total on every ticket line — the importer groups by email + event + order date + amount. Skips vendor/bazaar booth events (already in Vendor Hub), QLH / Quran Institute / MAS Sunday School, `TRANSACTION_CHARGE` fees, and `DONATION` lines (those amounts are the same order total, not itemized gifts). Attaches **Annual Fundraising Dinner - Crystal Banquet** (Sep 12 2026) to the existing dinner; maps Kids Program / Babysitting onto the existing offerings. Historical events are `completed`, unpublished on Community Calendar, and have no facility reservation (external/online so they do not block rooms). Attendee name is the Eventbrite ticket holder; purchaser name/email/phone stay on the order contact (SQL **`286`** clears copied attendee emails). Idempotent via `metadata.importTag=TICKET_ORDERS_CSV_V1` + `importKey`. Script: `node scripts/import-ticket-orders-csv.mjs` / `--execute` / `--csv`. Reports: `scripts/reports/ticket-orders-import-dry-run.json`, `ticket-orders-import-execute.json`.

**Fundraising Dinner Sep 12 2026 door report (September 2026):** `September122026Fundraiser.csv` itemizes TICKET vs DONATION lines, check-in times, and child names for the Crystal Banquet dinner. Importer updates the 12 existing TicketOrders.csv orders on **Annual Fundraising Dinner**, inserts the remaining orders, applies door check-in, and stores checkout gifts on `ticket_orders.metadata.checkoutDonationCents` (not campaign ledger gifts). Event Overview / Finance / campaign Event tab show a **Ticket donations** KPI separate from Ticket revenue. Tag `FUNDRAISER_DINNER_SEP2026_V1`. Script: `node scripts/import-fundraiser-dinner-report.mjs` / `--execute`. Result: 114 orders, 246 tickets ($10,795 + fees on the original 12), $970 ticket donations, 190 checked in. Reports: `scripts/reports/fundraiser-dinner-sep2026-dry-run.json`, `fundraiser-dinner-sep2026-execute.json`.

**Fundraising Dinner Sep 12 2026 Square donations (September 2026):** `September12Donations.csv` (95 succeeded gifts, **$32,191**) imported onto campaign **Annual Fundraiser - September 2026**. Square donation reasons map to CRM giving groups; `Annual Fundraiser - September 12, 2026` is ungrouped campaign gifts ($5,700, including a $5,000 Syrian Forum USA sponsorship remark). Created **Tarbiya**, **Center**, and **CYP Usrat Al-Islah** giving groups (Tarbiya and Center linked to those departments). **CYP Usrat Al-Islah** is distinct from existing **CYP Usra**. Eight `campaign_groups` on the campaign. Payments write `campaign_id`, `campaign_group_id`, and `attributed_group_contact_id` so Campaign → Groups, Campaigns → Campaign Groups, and Donors → Group Giving all show the breakdown. Fund **Annual Fundraiser - September 2026** under General Donation. Square **Recurring Type** was originally stored only in the payment memo, so every gift looked one-time on Campaign → Donations. Repair `--link-recurring --execute` creates `recurring_donation_plans` for Square `MONTHLY` rows plus remark-only commitments such as Susan Almasri “50 monthly for one year” (3 plans / $180). Campaign Donations now has a **Type** column, a **Recurring** table (plans for this campaign; org-wide list remains Donations → Recurring), and pinned KPI cards for one-time total, recurring count, monthly recurring, one-time gift count, and donors. Ticket checkout donations ($970) stay on ticket orders, not this ledger. Tag `FUNDRAISER_DINNER_DONATIONS_SEP2026_V1`. Script: `node scripts/import-fundraiser-dinner-donations.mjs` / `--execute` / `--link-recurring --execute`. Reports: `scripts/reports/fundraiser-dinner-donations-sep2026-dry-run.json`, `fundraiser-dinner-donations-sep2026-execute.json`, `fundraiser-dinner-recurring-link-execute.json`. **Export CSV** on Campaign → Groups and Reports → Campaign Performance → Campaign Groups.

**September 2026 campaign clean import (September 2026):** `September2026Campaign.xlsx` imported onto **MAS (Development)** **Annual Fundraiser - September 2026** after that campaign’s trial ledger was cleared. Pledges sheet: 78 commitments. Cash, Checks, and One-Time Payment are money received and applied to the pledge. The Installments column is a payment plan with nothing received yet, so those pledges stay open for the full amount (Dr. Maheeb Jaouni $6,000 and seven others). Donations sheet: one-time, cash, and check rows are gifts with no pledge. Fourteen installment rows are open commitments for the total they will pay, with no payment recorded, so the monthly amount can be added later. Ahmad Gharbieh’s $250 Zelle on the Donations sheet was skipped because it is the same gift as his pledge payment. Tag `SEP2026_CAMPAIGN_V1`. Script: `node scripts/import-september-2026-campaign.mjs` / `--execute`. Reports: `scripts/reports/september-2026-campaign-dry-run.json`, `september-2026-campaign-execute.json`. MAS DFW is unchanged.

**MAS DFW September 2026 pledges (October 2026):** `September2026Pledges.xlsx` (70 rows, **$359,700**) imported onto **MAS DFW** **Annual Fundraiser - September 2026** as open one-time pledges dated 2026-09-01. No payments: Transaction #, solicitor, and point of contact stay on the pledge note, and the empty CC+ column is not money received. Group **Organization** (16) and **Sponsor** (2) are organization donors, plus Modalla Investments LLC, Live Oak Pharmacy, and Blue Fig Jerusalem Market. Eight giving groups were created and linked on the campaign (24 pledges): Thursday Halaqa, Usrat Super MAS Bros, Zahra Family, Usrat As-Sabiqoon CYP, Fajr Halaqa, Usrat At-Taiboon CYP, Usrat Albayan, Gharbieh Family. Repeat names share one contact and two pledges (Fadi Jaber, Ahmad Gharbieh, Hamza Zahra, Nedal Zahra). Fund **Annual Fundraiser - September 2026** under General Donation. Tag `SEP2026_PLEDGES_DFW_V1`. Script: `node scripts/import-september-2026-pledges.mjs` / `--execute`. Reports: `scripts/reports/september-2026-pledges-dfw-dry-run.json`, `september-2026-pledges-dfw-execute.json`.

**MAS DFW September 2026 payoff pledges (October 2026):** `September2026Pledges2.xlsx` (8 rows, **$22,100**) imported onto the same **MAS DFW** campaign. These are the commitments behind Square payoff schedules. A monthly plan is stored on the pledge only when installment × count equals the pledge: Dr. Maheeb Jaouni $500 × 12 from 2026-09-22 ($6,000; count inferred because the sheet says $500 monthly and the subscription has no end date), Dr. Tariq Smadi $250 × 20 from 2026-09-13 ($5,000), Shayma Alzubi $100 × 10 from 2026-09-25 ($1,000). No payments were recorded. Left without a plan because the Square schedule does not pay that pledge off: Dr. Nahla Hosny ($5,000 Thursday Halaqa and $1,000 Usrat Al-Muhajira; one $500 × 12 subscription covers both), Raed Sbeit ($2,500 pledge vs $200 × 12 = $2,400), Ahmed Taha ($1,000 Usrat As-Sabiqoon CYP and $600 Usrat At-Taiboon CYP vs $250 × 2 = $500). New giving group **Usrat Al-Muhajira**. Tag `SEP2026_PLEDGES_DFW_V2`. Same script with `--file`. Reports: `scripts/reports/september-2026-pledges2-dfw-dry-run.json`, `september-2026-pledges2-dfw-execute.json`. Later pledge imports do not attach Square payoff schedules.

**MAS DFW September 2026 subscriptions (October 2026):** `PAYMENT_SUBSCRIPTION_REPORT_2026-10-03.csv` (21 Square subscriptions) onto the same **MAS DFW** campaign. A subscriber who already has a campaign pledge is skipped, and the pledge is not given a schedule: Tariq Alsmadi, Ahmed Taha, Nahla Hosny, Raed Sbeit, Maheeb Jaouni, Shayma Alzubi. The other 15 are active `recurring_donation_plans`. Fourteen monthly plans total **$2,746.82**/month. Mohammed Rskhan is **$1.32 daily**. Open-ended rows have no end date or payment count. Fund **Annual Fundraiser - September 2026** under General Donation. Tag `SEP2026_SUBSCRIPTIONS_DFW_V1`. Script: `node scripts/import-september-2026-subscriptions.mjs` / `--execute`. Reports: `scripts/reports/september-2026-subscriptions-dfw-dry-run.json`, `september-2026-subscriptions-dfw-execute.json`. Stripe charges for these plans were added by the transaction import below (`payments_made` now matches those charges). The Square customer **Gh Abo Farag** was renamed **Ghada Abofarag**.

**MAS DFW September 2026 Stripe transactions (October 2026):** `PAYMENT_TRANSACTION_REPORT_2026-10-03.csv` (285 rows) onto the same **MAS DFW** campaign. Payment method is **Stripe** (`ch_` charge ids). **201** payments imported (**$96,740.49**). **154** one-time gifts (**$63,891.27**) have no open pledge and show on the one-time tab. **17** payments (**$29,982.60**) were applied to open pledges, including Ammar Zalatimo on Syrian Forum, Abdullah Shawky on Aman Memorial, and Huda Gadid. **30** recurring charges (**$2,866.62**) match a subscription already on this campaign and sit under that plan. **84** recurring charges (**$6,015.72**) have no pledge and no campaign subscription and were skipped as older plans. A donation reason that names a halaqa, department, or usra is a giving group. New groups: Wednesday Halaqa, Quran Institute for Ladies, Tarbiya, Education, Center, CYP Usrat Al-Islah. Other reasons are funds: Sadaqah, The Marouf Community, and Sustainers Campaign under General Donation; Masjid Operations and MAS Renovations under Operations; Zakat under Zakat. Ahmed Taha’s $250 fundraiser charge was applied to his **$600** Usrat At-Taiboon CYP pledge (he also has a $1,000 Usrat As-Sabiqoon CYP pledge). Said Adem and Malik Marouf are fulfilled from **$511.30** charges on **$500** pledges. Tag `SEP2026_TRANSACTIONS_DFW_V1`. Script: `node scripts/import-september-2026-transactions.mjs` / `--execute`. Reports: `scripts/reports/september-2026-transactions-dfw-dry-run.json`, `september-2026-transactions-dfw-execute.json`.

**MAS DFW September 2026 Zelle donations (October 2026):** `ZelleDonationsSept2026.xlsx` (29 gifts, **$34,071**) onto the same **MAS DFW** campaign. Payment method is **Zelle**. **32** payment rows because two gifts were split. **10** payments (**$7,975**) applied to open pledges: Aly Taha’s $1,000 note paid Ahmed Taha’s Usrat As-Sabiqoon CYP pledge; Covered Girl LLC paid Covered Girl $2,000; Obada Ismail $250 paid his Zahra Family pledge; Ahmad Gharbieh’s $1,500 paid his Zahra Family $1,000 and Gharbieh Family $250 pledges, with the remaining **$250** recorded as a one-time Usrat As-Sabiqoon CYP gift (the note names that usra, and he has no Sabiqoon pledge); Hamza Zahra’s $1,000 paid both of his $500 pledges; Eaman Attia’s Wednesday Halaqa $225 and CYP Usrat Al-Islah $250 were later removed from her pledge and stayed as campaign gifts; Azza Aly’s $2,000 paid the Adam Aly & Family pledge (balance **$3,000**, matching the note). **22** one-time gifts (**$26,096**) had no open pledge, including Musa Abdelaziz $10,000 and Yousra Rashed $2,000 on Usrat Al-Muhajira. Md Atikur Rahman’s $200 note says Troop 2054 Family pledge, but that pledge is not on this campaign, so it stayed one-time. New fund **Youth** under General Donation (Abeer Qandil $100). Tag `SEP2026_ZELLE_DFW_V1`. Script: `node scripts/import-september-2026-zelle.mjs` / `--execute`. Reports: `scripts/reports/september-2026-zelle-dfw-dry-run.json`, `september-2026-zelle-dfw-execute.json`.

**MAS DFW September 2026 Square machine payments (October 2026):** 13 Square terminal charges (**$22,036**) onto the same **MAS DFW** campaign. Payment method is **Square**. All 13 are campaign payments, so they show on **All Transactions**. **3** paid open pledges (**$11,050**): Adam Aly $550 on his Usrat Super MAS Bros $500 pledge (already had $10 paid, so the pledge is fulfilled at **$560**), Eman Shehata $500 on Usrat Albayan, Nader Ahmad $10,000. The Adam Aly & Family pledge was left alone. **10** one-time gifts (**$10,986**) had no open pledge: Aihab Hassan $20 + $1,000 + $20, Ahmad Nabizadah $500, Amina Gomaa $1,500, Hani LLC $500, Hisham Morgan $500, Sara Kenana $200, Teyseer Elashyi $25, and a single **Misc** gift of **$6,721** dated 2026-09-12 for the unnamed miscellaneous total. Tag `SEP2026_SQUARE_MACHINE_DFW_V1`. Script: `node scripts/import-september-2026-square-machine.mjs` / `--execute`. Reports: `scripts/reports/september-2026-square-machine-dfw-dry-run.json`, `september-2026-square-machine-dfw-execute.json`.

**MAS DFW September 2026 check payments (October 2026):** Eight checks totaling **$52,000** onto the same **MAS DFW** campaign, each applied to that donor’s open pledge for the same amount: Baitulmaal $20,000, Dr. Musa Wadi $15,000, Dr. Eaman Attia $5,000, Live Oak Pharmacy $5,000, Blue Fig Jerusalem Market $5,000, Rania Kabbani Housini $1,000, Mona Alkhateeb $500, Haya Zalloum $500. The tracker had no check date, so each payment is dated **2026-09-01**. All eight pledges are fulfilled. Rania, Mona, and Haya keep their existing campaign group on the payment. Tag `SEP2026_CHECKS_DFW_V1`. Script: `node scripts/import-september-2026-checks.mjs` / `--execute`. Report: `scripts/reports/september-2026-checks-dfw-execute.json`.

**MAS DFW September 2026 ACH and Intuit payments (October 2026):** Three gifts totaling **$8,500** onto the same **MAS DFW** campaign, each applied to that donor’s open pledge: Orphans in Need USA (OINUSA) **$5,000 ACH**, Muslim Legal Fund of America (MLFA) **$2,500 ACH**, Baraka Mortgage **$1,000 Intuit**. The tracker had no payment date, so each payment is dated **2026-09-01**. All three pledges are fulfilled. `payments.source` now allows `ach` and `intuit` (`scripts/300_payments_source_ach_intuit.sql`). Tag `SEP2026_ACH_INTUIT_DFW_V1`. Script: `node scripts/import-september-2026-ach-intuit.mjs` / `--execute`. Report: `scripts/reports/september-2026-ach-intuit-dfw-execute.json`.

**Bazaar vendors CSV import (August 2026):** Historical `BazaarVendors.csv` → contact-centric Vendor Hub (no legacy `vendors` table). Dry-run default; `--execute` writes contacts, one approved org vendor application per email (affiliation sync), `vendor_hub_events` by name+date, `vendor_hub_participant_status`, and `vendor_hub_payments` when fee > 0 (no booth numbers in CSV). Idempotent via notes tag `BAZAAR_VENDORS_CSV_V1` + `importKey`. Script: `node scripts/import-bazaar-vendors-csv.mjs` / `--execute` / `--csv` / `--limit`. Reports: `scripts/reports/bazaar-vendors-import-dry-run.json`, `bazaar-vendors-import-execute.json`.

**MAS Fall Bazaar Oct 10 2026 Eventbrite booth orders (September 2026):** `FallBazaar101026.csv` (25 Eventbrite `TICKET` rows = booth purchases, not admission tickets) → new **MAS Fall Bazaar** on Oct 10, 2026 11:00 AM–7:00 PM. Vendor Hub bazaar with a date/place hold (`internal_events.source_module = vendor_hub`, not an Event Management workspace), 25 paid vendor participants, and 25 payments (**$4,525**; Stripe/PayPal). Booth inventory was remapped from Eventbrite ticket names onto **organization default booth types** (SQL **`303`**). **Mocktail / smoothie (truck or cart)** at **$175** is its own Settings type (SQL **`304`**); Iman Jassim’s Eventbrite mocktail order sits on MOCK-1, not Ice cream truck. The 16 Eventbrite “regular hall” purchases fill Regular table (12) then Open table (no clothing). Hot meal uses **Hot meal (Outdoor)**. Stage has 3 tables (1 assigned, 2 open). Tag `FALL_BAZAAR_101026_V1`. Script: `node scripts/import-fall-bazaar-101026.mjs` / `--execute`. Reports: `scripts/reports/fall-bazaar-101026-dry-run.json`, `fall-bazaar-101026-execute.json`. Bazaar: `/vendor-hub/events/1342449e-38ca-4882-9fb4-1ae4e6120472`.

**Bazaar table selection + MAS hall layout (September 2026):** Approved vendors pick a **numbered table** in My Bazaars. Charge is booth type **price + selection_fee** (SQL **`301`**, `reserve_vendor_booth`). Hall regular / blue (no clothing) / stage: **$150 + $10 = $160**. Corners T15/T25: **$150 + $25 = $175**. Lobby $300, coffee $300 (one slot, lobby or truck), **mocktail/smoothie $175** (truck or cart), outdoor trucks, and between-buildings spots use listed prices (general merch tables also +$10). SQL **`302`** + **`304`** seed **organization default booth types** (with `selection_fee` and `default_booth_numbers`) and rebuild template **Default bazaar layout** from those types. Booth Types settings can edit table extra / table numbers and **Save as default template**. Apply that template when creating a bazaar. Blue tables: attribute **No clothing / no racks**. Not a clickable map yet — the hall drawing can be the flyer; vendors choose T15 from the list. Checkout donation and Eventbrite-style guest pay link are still pending. Keys: `lib/vendor-hub/booth-pricing.ts`, `scripts/301_vendor_booth_table_selection.sql`, `scripts/302_default_booth_types_from_layout.sql`, `scripts/304_mocktail_smoothie_booth_type.sql`.

**Vendor directory update CSV (August 2026):** `vendorUpdate.csv` (Full Name, Email, Phone, Business Name, social, products/services) upserts Vendor Network contacts by email — create/update contact + approved org vendor application `form_data` (`business_name`, `social`, `selling`). No events/payments. Tag `VENDOR_UPDATE_CSV_V1`. Script: `node scripts/import-vendor-update-csv.mjs` / `--execute` / `--csv`. Reports: `scripts/reports/vendor-update-import-dry-run.json`, `vendor-update-import-execute.json`.

**Vendor duplicate merge (August 2026):** Phone/email duplicate scan for vendor-role contacts via `node scripts/find-merge-vendor-duplicates.mjs` (`--execute` merges). Merge CLI now dedupes `contact_roles` and reassigns Vendor Hub participation/payments (`scripts/merge-donor-contacts.mjs`). MAS Dallas scan found 2 phone pairs (Alchemyst Gharbieh/Gharbia; Taco King Ahmad/Ahmad Khatib) — merged; kept canonical names **Ahmad Gharbieh** / **Ahmad Khatib**.

**Vendor Hub announcements RLS fix (August 2026):** Messages tab hit `42P17` infinite recursion between `vendor_hub_announcements` and `vendor_hub_announcement_recipients` policies. Run **`scripts/228_vendor_hub_announcements_rls_fix.sql`** (SECURITY DEFINER helpers). Soft-fail in `getEventVendorAnnouncements` until applied.

**Vendor Hub events RLS performance (August 2026):** After bazaar vendor import, staff updates (e.g. `ensureBazaarShareToken`) timed out because the permissive vendor SELECT policy scanned large participation/payment tables on every query. Run **`scripts/229_vendor_hub_events_rls_perf.sql`**. Share token ensure/regenerate uses service role after `requireVendorHubManage`.

**Events list (August 2026 / September 2026):** `/vendor-hub/events` is titled **Events** (sidebar and breadcrumb match). One row of KPI cards: Events, Upcoming, Next, On the calendar. Those cards use the same style as Vendor Hub Overview: white card, colored left edge, round icon. Staff KPI rows (`StatCard` header and compact) use that style too. The page title and those cards stay fixed under the logo header while the table scrolls. The table columns are Event name, Date, Venue, Vendors. Event name is a primary-color link to the event workspace. Row actions: Edit (drawer), Copy event, Delete (confirm). Venue prefers linked Facilities venue name, else free-text location. Imported events set to **MAS Dallas Islamic Center** via `node scripts/set-bazaar-events-mas-dallas-venue.mjs --execute`.

**Vendor Network vendors table (August 2026 / September 2026):** `/vendor-hub/network/vendors` uses a vendor-focused layout (`vendorNetworkLayout` on `ContactsListView`). Columns, in order: **Business Name**, **Vendor Type**, **Primary Contact**, **Phone**, **Email**, **Last Activity**, **Status**. Phone and email are their own columns. Primary Contact is the name only, in regular weight, with no initials. Column header filters: Business Name, Vendor Type, Primary Contact (name), Phone, Email, and Status (top search box and All Status dropdown removed). **Last Activity** has a sort icon (Newest first / Oldest first; default newest). Default Status filter is **Active**. **Export CSV** uses the same column order. **Add Vendor** opens contact search → create contact if missing → vendor profile + `vendor` role (`CreateVendorDialog`). Pagination over filtered vendor-role contacts.

**Vendor Hub Participation History (August 2026):** `/vendor-hub/reports?tab=history` (Reports tab) shows one row per vendor: Business Name (link to vendor profile), **Primary Contact**, **Email**, **Phone** (`(###) ###-####`), Vendor Type, total Events, Last Event, Last Event Date, Last Amount Paid (latest non-refund payment). **Export CSV** downloads all rows (`vendor-participation-history-YYYY-MM-DD.csv`). Event counts include participation + payments. Sorted by last event date. Legacy `/vendor-hub/network/history` redirects here (`?contact=` preserved). Key: `lib/vendor-hub/participation-history-queries.ts`, `components/vendor-hub/network/participation-history-client.tsx`.

**Vendor Hub Settings tabs (August 2026):** Payments, Public Page, and Vendor Applications settings live under the **General** tab as stacked cards. Applications tab removed; Application Deadline and Auto-Approve Returning Vendors removed. Remaining tabs: General, Booths, Notifications, Email Templates, Vendor Types. **Notifications** tab shows Vendor notification settings inline (staff/customer toggles); `/vendor-hub/settings/notifications` redirects to `?tab=notifications`. Vendor Types table: Name (click to sort A→Z / Z→A), Default fee, Actions — Status and Sort columns removed.

**Vendor Hub default vs event booth settings (August 2026):** `/vendor-hub/settings?tab=booths` is **organization defaults** (pricing UI, default booth types, attributes, templates) — no event picker. Default types include **table selection extra** and **default table numbers** (SQL **`302`**). **Save as default template** rebuilds **Default bazaar layout** from those types. Event workspace **Settings** tab at `/vendor-hub/events/[eventId]/settings` holds event booth pricing + booth types only (no attributes). Use **Copy from defaults** to clone org default booth types (and attribute links) onto the event. Defaults = `vendor_hub_booth_types` rows with `event_id IS NULL` + `organization_id`. Run **`scripts/234_vendor_hub_default_booth_types.sql`** then **`302_default_booth_types_from_layout.sql`**. Key: `BoothTypesSettingsPanel`, `lib/vendor-hub/default-booth-type-actions.ts`, `components/vendor-hub/events/bazaar-event-settings-client.tsx`.

**Vendor profile page (August 2026 / September 2026):** `/vendor-hub/network/vendors/[contactId]` — Vendor overview opens in **edit mode** with **Save** at the bottom-right of that card. Business name (contact name fallback), primary contact, email, phone, vendor type from Settings catalog (`applications.form_data.vendor_type_id`), social, products. Vendor Network **Vendor Type** is that catalog (Art & Photography, Hot Food, Ice Cream, and so on), not the booth. The column is a dropdown and saves immediately. Every vendor-type dropdown is the same width. The column filter uses checkboxes so several types can be selected together. **Apply** saves that selection and closes the list. **Export CSV** downloads the vendors matching those filters. September 2026: **Ice Cream** was added to the catalog (`scripts/306_ice_cream_vendor_type.sql`). Types for vendors already in the network were filled from the August bazaar export (newest order, main product). Food-truck booths are Food Truck. Savor Coffee Bar and Smart Drinks are Juice / Smoothies. People with no product answer were left as None. Header **Primary contact** name opens the Directory/CRM profile (`contactProfilePath`). Duplicate **Open CRM contact** button removed. Participation history and documents (fixed kinds: food license / insurance / sales tax / other). Storage bucket `application-documents` + `application_documents.document_kind` via **`scripts/230_vendor_profile_documents.sql`**. September 2026: vendor-type saves and this page were timing out because vendor row-level security scanned every contact. `scripts/307_vendor_hub_application_rls_perf.sql` switches those checks to `auth_user_contact_ids()`. Vendor Network title and tabs stay fixed under the logo header while the list scrolls. Vendors list: **row click** opens this profile in a dialog on the Vendors tab (`VendorProfileDialog`); closing it leaves the list, filters, and scroll where they were. The direct URL still opens the full page. Contact Financial: Vendor Hub in by-module chart + summary from `vendor_hub_payments`. Key: `lib/vendor-hub/vendor-profile-queries.ts`, `vendor-profile-actions.ts`, `components/vendor-hub/network/vendor-profile-client.tsx`, `vendor-profile-dialog.tsx`, `vendor-network-section-shell.tsx`, `contacts-list-view.tsx`.

**Legacy vendor stub pages (August 2026):** Cleared hardcoded sample applications from `/events/vendors` and `/resources/vendors` (empty tables). Prefer Vendor Hub for real vendor workflows.

**App-wide UI mock seed cleanup (August 2026):** Emptied hardcoded sample rows/KPIs across Event Management (internal + external/venue stubs), Resources, People/Customers lists, Ticketing settings promo/check-in stubs, Sign-ups/Bookings consumers of `lib/mock-data.ts`, and related detail stubs. `lib/mock-data.ts` keeps types + form option labels (`businessTypes`, `ageGroups`, `childcareServices`) and `DEFAULT_ORG_CHECKOUT_FIELDS` templates; all sample table/list arrays and overview stats are empty/zero. Stub pages show empty states — real CRM/Vendor Hub/Facilities data paths are unchanged.

**Preserved:** vendor catalog/config (`vendor_categories`, `vendor_hub_vendor_types`, booth attributes/types, booths, events), applications engine (`application_type_definitions` includes `vendor`), auth, profiles, contacts, memberships, permissions, module configuration.

**Backup:** `scripts/backups/vendor-cleanup/vendors-2026-06-16.json` (255 rows). Reports: `scripts/reports/vendor-cleanup-pre-2026-06-16.json`, `scripts/reports/vendor-cleanup-post-2026-06-16.json`.

**Tooling:** `node scripts/vendor-cleanup-pilot.mjs` (inventory + export); `node scripts/vendor-cleanup-pilot.mjs --execute` (FK-safe operational delete).

**Pending pilot cleanup (separate approval):** donations stress/seed data, experimental venue rental chain — see `scripts/reports/pilot-cleanup-execution-preview.json`.

**MAS Dallas `contact_import_staging` cleared (June 2026):** 4,651 staging rows deleted. Backup: `scripts/backups/contact-import-staging/contact_import_staging-mas-dallas-2026-06-16.json`. Tool: `node scripts/clear-mas-contact-import-staging.mjs --execute`.

**MAS Dallas contacts cleaned (June 2026):** Removed `DONATIONS_DEV_SEED_V1` test contacts; only pilot contact Heyam Asad retained. Removed erroneous `member` membership/role from Heyam (kept `employee` via active staff record). Tool: `node scripts/clean-mas-contacts-pilot.mjs`.

**Directory module (August 2026):** User-facing **Contacts** sidebar is now **Directory**. Canonical table remains `contacts` (one person/organization record, many roles). Person/organization **Overview** does not show a Roles card; role badges remain on the profile header. Flyout: **All Contacts**, **Reports**, and **Settings**. **Settings** is Discount Tags. Automatic roles still apply for subscribed modules and are not listed there. **Reports** lists new people and organizations for this month, the last 30 days, or the last 12 months, plus possible duplicates who share an email or phone. It does not repeat All Contacts totals and has no CSV export. All Contacts keeps the People, Families, and Organizations count cards. Clicking a card opens that list (`/directory?tab=people|families|organizations`). The count sits above the list search, and the search sits on the table. Older `/directory/people`, `/directory/families`, and `/directory/organizations` addresses open the matching list. Role views are no longer menu items; they stay on the All Contacts page as Active Directory Categories and at `/directory/role/...`. Most role views appear only when the current tenant has records. **Service Providers** (plumbers, pest control, and other contractors the organization uses — not Vendor Hub event vendors) appears only when **Facilities** (`spaces`) is enabled, at `/directory/role/service-providers`. Legacy `/resources/service-providers` redirects there. Role views include lightweight lookup columns (department/position, lifetime giving, membership type, household/children, vendor type, rental history) without loading full operational records. Donor amount columns require `donations.view`. **Sponsor** is a manual role on the same contact (`scripts/269_directory_sponsor_role.sql`) — not a separate identity table. `/directory` (**All Contacts**) shows the People, Families, and Organizations count cards under the title. Clicking a card opens that list. Search stays on the list, directly above the table. People and Organizations columns are Name, Email, Phone, and Last activity. Roles and Active/Inactive stay on the contact profile. Color-coded Active Directory Categories follow the list. People / Organizations / Families are tabs on that page, not separate menu items or report tabs. Giving groups (`contact_type = group`) live only under Fund Development (Group Giving), not Directory. Campaign fundraising teams stay on Campaign → Groups. Reports are analytics (growth, overlapping role distribution, completeness, possible duplicates). Universal **+ Add** creates Person, Organization, or Family and can assign multiple roles. Membership **Add member** searches Directory first. Legacy `/contacts/...` list URLs redirect. Profile links use `/directory/[id]`. Key: `lib/directory/*`, `components/directory/*`, `components/layout/sidebar.tsx`. Optional SQL: `scripts/268_directory_module_label.sql`. Sponsor CHECK: `scripts/269_directory_sponsor_role.sql`.

**Directory People list (`ContactListRow is not defined`, August 2026):** `/directory/people` showed a red error box and an empty table because the client imported TypeScript types from `lib/contacts/contact-list-actions.ts` (`"use server"`). Next.js 16 treated `ContactListRow` as a missing runtime export. List types now live in `lib/contacts/contact-list-types.ts`; client components import types from that file and only import `fetchContactsList` / `fetchContactListStats` from the server-actions module. Directory reports use the same split: types in `lib/directory/directory-report-types.ts`, action in `directory-report-actions.ts` (a type re-export of `DirectoryRoleCountMap` from the actions file failed the Vercel/Turbopack production build).

**Giving groups moved out of Directory (August 2026):** CRM `contact_type = group` records are Fund Development only — they track donations attributed to a department, committee, or other collective (members’ individual gifts roll up). Directory no longer lists Groups; `/directory/groups` opens **Donors** (`/donations/reports/donors`) and `/directory/groups/[id]` opens the giving workspace (`/donations/groups/[id]`). Donors no longer has an Add Group action. Membership Groups stay at `/membership/groups`. Campaign Groups stay on Campaign → Groups.

**Donor Giving report columns (August 2026 / November 2026 / December 2026):** `/donations/reports/donors` is one donor list and does not show **Pledge** or **Outstanding Balance**. Pledge status and balances stay on **Pledges**. **Columns** checks which fields appear: Email, Phone, Address, City, State, ZIP, Country, Total Given, Gifts, and Last Gift. Donor stays on. Address fields come from the linked contact and stay off until checked. CSV and PDF export the checked columns. Donors whose gifts total $0 stay off the list and the summary cards. Their contact profiles stay in Directory. Household Giving and Group Giving were removed from this page in November 2026. Families stay in Directory. Giving-group records stay at `/donations/groups/[id]`.

**Contacts list UI (June 2026):** Removed **All Contacts** (`/contacts` redirects to `/contacts/people`). Sidebar lists **People**, **Organizations**, **Reports**, and **Settings** (**Families** removed from the sidebar July 2026 — household directory lives under **Reports → Families**). User-facing **Affiliation** terminology was **Roles**. The Settings list of those rules was removed in November 2026. Contact profiles do not show a Roles section; role badges stay in the header and sync from activity. Discount tags: **Employee / Staff / Member / Volunteer / Full-Time Employee** are system-managed (auto from Workforce or Membership; not pickable on profile). **Donor** and custom tags remain manually assignable on **individual and organization** Overview → Edit. Opening Edit does not auto-save the tag dropdown (empty Select events are ignored; `setPersonDiscountTag` returns an error instead of throwing). Sync preserves system tags when staff change a manual tag. Key: `lib/discount-tags/discount-tag-assignment.ts`. People/Organizations/Groups lists: search + add only (role/status dropdown filters removed); table columns **Contact** (name styled as link), **Email**, **Phone**, **Created by** (not stored yet — shows —), **Last modified**, **Status** (Active/Inactive only). No **Actions** column — edit, merge, delete, and **View Details** live on the contact profile sticky header actions menu. Removed intro banners and stat cards on type-specific list pages. Removed Teams column and team filter from `ContactsCrmList`. Team assignment remains on individual contact profiles where HR teams are enabled. **Organizations list (July 2026 / August 2026):** first column renamed **Organization** with column **sort** + **filter** (name); **Primary Contact** moved between organization name and Email; top search bar removed (use column filter); server-side sort via `fetchContactsList` (`sortBy`, `nameFilter`). **Roles** column filter + **Export CSV** export all matching rows (not just the current page), including address and primary contact. Filename `directory-organizations-YYYY-MM-DD.csv`. Same Export CSV control is on People. Reuses `fetchContactDirectoryExportAction`. **Groups list (July 2026):** same pattern — **Group** column with sort/filter, Primary Contact after name, no top search bar. **Individual name casing (July 2026):** ALL CAPS / all-lowercase individual contact names can be rewritten to proper case (`ABEER ZOUBI` → `Abeer Zoubi`) via `node scripts/proper-case-individual-contact-names.mjs` (dry-run; add `--execute` to apply). Organizations and groups are skipped. Create/update of individual contacts also applies the same rule. Helper: `lib/contacts/proper-case-name.ts`.

**Phone display (August 2026):** Tables and CSV/PDF exports show US 10-digit numbers (and numbers with a leading `1` / `+1`) as `(###) ###-####`. Stored values stay as entered. Shorter or non-US numbers are left unchanged. Helper: `lib/ui/format-phone.ts`; table cells use `components/ui/phone-text.tsx`. Form inputs are not auto-formatted.

**List pagination (July 2026):** Shared `ListPagination` (`components/ui/list-pagination.tsx`) — “Showing 1 to 20 of N entries”, first/prev/page numbers/next/last, and page-size selector (10/20/50/100). Applied on Contacts People/Organizations, Contact Directory + Families, Program Registrations, Members, Employees, Volunteers, and Donors report. Helpers: `lib/ui/list-pagination.ts`.

**Contacts Reports — Phase 1 (June 2026):** Sidebar **Reports** (above Settings). Hub at `/contacts/reports`; **Contact Directory** at `/contacts/reports/directory`. **Directory tabs (July 2026):** under summary cards — **Individuals**, **Organizations**, **Families**. Contact tables show **Contact**, **Email**, **Phone**, **Roles**, **Last activity** (Type / Status / Teams columns removed). Roles are CRM affiliations (Donor, Volunteer, Employee, Member, Customer, Programs, Vendor, etc.) synced from activity — not household family roles. Families tab reuses the household directory (`components/contacts/contacts-families-directory-panel.tsx`); `/contacts/families` redirects to `?tab=families`. Summary cards: total contacts, individuals, organizations, families. Column-header filters on Contact search + Roles; CSV export for Individuals/Organizations tabs. Requires `contacts.view`. Donor giving totals remain under **Fund Development → Donors** (hub links there). Key files: `lib/contacts/contact-report-actions.ts`, `lib/contacts/contact-report-csv.ts`, `components/contacts/contacts-directory-report-panel.tsx`.

**Group giving attribution (June 2026 / July 2026):** CRM group totals still use `payments.attributed_group_contact_id` (migration `136`, after `135`). Staff gift and pledge forms no longer use that membership picker. **UI (July 2026):** Group giving / Campaign gifts shows a single **Amount** per campaign (no Group / Attributed / Combined split). Click Amount to see donors for that campaign. Key files: `lib/contacts/group-giving-actions.ts`, `components/donations/donation-group-financial-panel.tsx`.

**Campaign group on gifts and pledges (October 2026 / November 2026):** The Campaign group field is hidden until an admin turns on **Fund Development → Settings → Groups** (`donation_settings.enable_giving_groups`, script `313`, default off). With it on, staff assign a **campaign group** (`campaign_group_id`) on a pledge, a pledge payment, a one-time gift, and a recurring plan. The picker lists every non-archived group on the selected campaign (Thursday Halaqa and the other campaign groups), not CRM membership groups. Choosing a group does not add the donor to a contact group. Forms: Pledge Details (one campaign group on the pledge; a payment recorded there uses that group), campaign **Receive Donation**, campaign **New Recurring Plan**, Donations → Payments, contact **Receive Payment**, and Donations → Recurring (create, edit, and receive payment). A pledge payment starts on the pledge’s campaign group; a plan payment starts on the plan’s group. **No campaign group** clears it. Changing the campaign clears the selected group. Key files: `components/donations/campaign-group-picker.tsx`, `lib/donations/campaign-group-actions.ts` (`listCampaignGroupOptionsAction`), `lib/donations/campaign-group-helpers.ts` (`campaignGroupIdForCampaign`).

**Contacts Groups record type (June 2026 / July 2026 / August 2026):** CRM `contact_type = group` remains for giving attribution but **is not a contact profile and is not listed in Directory**. Detail UI is **`/donations/groups/[id]`** for Group Donation / Membership Group collectives and shows **campaign gift totals only** (October 2026: Members and Activity tabs removed). When the collective is a **Department** (linked via `linked_department_id`, or unique same-name match — auto-linked on open), Group Giving redirects to the shared **Department workspace** at **`/workforce/departments/[id]`**. **Department-level tabs:** **Overview** (KPI snapshot + **active** programs list; closed/paused years stay on **View all programs** / the Programs tab; click a year → `/programs/[id]`), **Programs** (catalog including closed years), **Events** (`?tab=activity`), **Group giving** when linked, **Financial**, **Settings**. **Year-level tabs** (require `?year=`): **Overview** (live report), **Offerings** (`?tab=programs`), **Registrations** (`?tab=students`), **Settings** (`?tab=settings&year=` — configure name/dates/flyer). Breadcrumbs: Departments → department → Programs → year name. Year-only tabs without `?year=` redirect to Overview. Legacy aliases unchanged (`offerings` → overview, finance/students remaps). Financial assistance stays at org/committee level. Apply **`scripts/167_giving_group_category.sql`**. Key files: `department-group-workspace-client.tsx`, `department-overview-panel.tsx`, `donation-group-path.ts` (`isDepartmentYearWorkspaceTab`).

**Programs Catalog offerings (July 2026 / August 2026):** `/programs/catalog` (**Offerings** on Programs Home) and customer **`/customer/programs`** show **active** `program_offerings` (not year/season rows). Cards: **program name on top** (bold), **offering name** as blue link; flyer falls back to parent program flyer; family filters: **Gender** (All / Male / Female), **Audience** (All / Youth / Adult; **Age** only when Youth). **Public (no-login) catalog:** `/o/[orgSlug]/programs` — same cards/filters; only programs with `visibility = public`; offering click → `/join/[orgSlug]?next=/customer/programs/...` to register. Staff copy link on Offerings + Settings → Links. Branding edited on offering Overview / program Configure. Apply **`scripts/191_offering_catalog_branding.sql`**. Key files: `offering-catalog-view.tsx`, `offering-catalog-queries.ts`, `public-offering-catalog-queries.ts`, `program-catalog-filters.tsx`, `app/o/[orgSlug]/programs/page.tsx`.

**Department Head portal access (July 2026 / August 2026):** Department Heads (`staff.is_department_head` + `department_id`, set on CRM Employment) get **Staff Tools** even without org-wide `staff.view`. Staff Tools shows **My department** → department workspace. Admin sidebar injects **My department** when the user is a head but lacks `staff.view` (full Workforce roster stays admin-only). Do **not** grant org-wide `programs.view` / `programs.manage` / `staff.view` just to make a head work — that would show every department. Application evaluation requires `canManageDepartment` (or `programs.manage` for orphan years). Key files: `lib/departments/department-headship.ts`, `lib/auth/staff-tools-eligibility.ts`, `app/(customer)/customer/staff/page.tsx`, `components/layout/sidebar.tsx`.

**How to set up a department head (August 2026 / September 2026):** 1) Directory person (existing or create). 2) Add them as an employee on that department. 3) On Employment details, check **Department Head (Director)** and **Save changes**. 4) Type their **work email** on that same sheet (personal email stays on the contact). If the mailbox is not in Settings → Users yet, an invitation is sent and assigned to this person. They should **log in with the work email** when one is assigned. SQL **`186`** is already applied; no new org role is required.

**Program Lead (September 2026):** One person per year/season who can open **that** program workspace and see all of its offerings, without org-wide `programs.view`. This is narrower than Department Head (whole department) and wider than offering **Coordinator** / Primary instructor (one or more classes in **My Classes**). Assign them on Program Workspace → Settings → General → **Program Lead** (department employees). Their contact profile shows a **Program workspace** card. Staff Tools and the admin sidebar show **My program** when they lack `programs.view` and are not already using **My department**. Org-wide `/programs` lists send them to their first led program (`?tab=offerings`). Do **not** invent a new job role for camp group leads who cover two offerings — assign Coordinator (or Primary instructor) on each class. Run **`scripts/290_program_lead_contact.sql`**. Key files: `lib/programs/program-leadship.ts`, `lib/programs/program-lead-actions.ts`, `lib/programs/program-access.ts`, `components/programs/program-lead-settings-card.tsx`, `components/contacts/contact-program-workspace-panel.tsx`.

**How to set up a program lead (September 2026):** 1) Add them as an employee of the department that owns the year/season. 2) Open that program → Settings → General. 3) Choose **Lead name** and click **Save** at the bottom (same button as name, dates, and publishing). 4) They should log in with their work email when one is assigned. No extra org role is required.

**Department Financial (August 2026 / September 2026):** **Financial** lives on the **department** workspace (not year/program). The **Reports** tab was removed — it repeated Financial. Leftover `?tab=reports` opens Financial. **Employees** is a Financial sub-tab (`?tab=financial&section=employees`; staff roster; **Add employee** searches Directory and can create a contact if they are missing; click a row → side-sheet **employee profile** in edit mode — position, job role, **Department Head (Director)**, department, hire date, staff type/status, pay basis/rate, personal email, typed work email, phone, recent pay periods & hour logs, link to contact profile; Remove blocked when department pay entries or hour logs exist). Pay basis is **Hourly**, **Monthly salary**, or **Unpaid (volunteer)** — unpaid keeps saved rates so you can switch someone back to paid later, and payroll skips them. The roster defaults to **Active** employees **assigned to a class** this year (department head stays visible); switch Assignment to **All employees** to see unassigned staff such as a teacher with no offering. Status Inactive is still manual — do not auto-inactivate unassigned teachers. Leftover `?tab=employees` opens Financial → Employees. **Schedule** moved to **Program Workspace** (`/programs/[id]?tab=schedule`): **Class times** (weekly `program_schedule_items` + sessions for that program; default **Week Board** of offering cards with instructor/space, plus **List** table; **Space** from `venue_id` / venue name) | **Activity planner** (`schedule_activities` Schedule Builder, locked to the open program; `?section=activity-planner`). Leftover department `?tab=schedule` opens the Programs doorway so staff pick a year. Schedule header CTAs: **Check space availability** → Facilities; **View Master Calendar** → Events. Operating **Financial** layout: one sticky combined KPI row under the main **Financial** tab (Employees, Revenue, Expenses, Profit — calculated from open-year payments, approved payroll, and operating costs; click a card to jump to that sub-tab), then sub-tabs **Employees | Payroll | Expenses | Financial Summary**, then the active sub-tab content (Payroll: Log hours / Create pay period; Finance → Payroll queue for Mark paid; no local KPI cards). Org **Finance → Payroll** still shows its own queue KPIs. Scoped to **open** years only (`draft`/`active`/`paused`). URLs: `/programs/[id]?tab=schedule`, `/programs/[id]?tab=schedule&section=activity-planner`, `?tab=financial` (default Payroll), `?tab=financial&section=employees|payroll|expenses|budget`. Legacy `?year=&tab=schedule` opens that program’s Schedule tab. Key files: `department-group-workspace-client.tsx`, `department-finance-kpi-row.tsx`, `lib/departments/department-finance-kpis.ts`, `program-workspace-client.tsx`, `department-schedule-panel.tsx`, `department-payroll-panel.tsx` (`variant=roster|periods`), `department-employee-profile-sheet.tsx`, `lib/departments/staff-pay-basis.ts`, `finance-payroll-queue-panel.tsx`. Run **`scripts/293_staff_pay_basis_unpaid.sql`**.

**Department Registrations tab (July 2026 / August 2026):** Application & Approval programs have a top-level **Applications** tab (`?tab=applications`) after Offerings; **Registrations** (`?tab=students`) is the enrollment roster only (no Applications | Enrollments sub-tabs). **Applications** KPIs: Pending (submitted + evaluation statuses), Approved — Registration Pending. Status chips: All / Pending / Approved / Waitlisted / Declined / Withdrawn. **Direct Registration** hides the Applications tab; leftover `?tab=applications` and `?tab=students&section=applications|review|approved` open Registrations. Application-based Registrations KPIs: Enrolled / Waitlisted / Cancelled. Direct Registration KPIs: Enrolled / Pending Checkout / Waitlisted / Cancelled. The roster is operational (participant, offering name with a Change tag to move, teacher, Status, optional Parent / Guardian, registered date) — amounts, paid, balance, and payment status live on **Finance → Payment Summary**. Adult rows put email/phone under Participant (contact link); youth rows show the child name only and Parent / Guardian with the registrant’s contact/email/phone. Empty demographic cells show **—**. Registrations KPIs are clickable and filter the roster (`?status=enrolled|waitlisted|cancelled|pending|all` and `?offering=`). Default columns: Participant, Offering, Teacher, Status, Parent / Guardian, Registered, Actions. Optional columns (email, phone, DOB, age, gender, allergies, photo consent, program) use **Columns** (browser localStorage). Toolbar: Search, Offering, Teacher, Status, Filters, Columns, **Export CSV** (current view vs full registration data), Clear filters. Status defaults to **Active**. The roster table is paginated (default 20 per page, same `ListPagination` as Applications). Approved is an application status chip, not a separate tab. Application status and enrollment status are independent — unpaid **Active** enrollments stay on the roster. Customer **Register** on Application & Approval programs requires an unused approved application for that offering; unapproved families are sent to Apply. **Copy registration link** includes the approved offering. Summer Camp 2026 is Direct Registration (SQL **`281`**); QIL stays Application & Approval. Run **`scripts/280_program_enrollment_process.sql`**. Key files: `lib/programs/enrollment-process.ts`, `department-students-panel.tsx`, `department-applications-panel.tsx`, `department-participants-panel.tsx`, `program-defaults-settings-panel.tsx`, `lib/programs/program-registration-actions.ts`. Applications table: **Program** column shows offering name only; column header filters for Participant, Program, New / Returning. **Pending** is one queue (`submitted` plus evaluation statuses) — there is no separate Needs Review tab or KPI. **Click a row** to open the application form **dialog**. Batch Approve / Decline / Withdraw appears only after rows are selected. **Last Updated** shows staff who approved/declined (`evaluated_by` + `evaluated_at`) when present, otherwise last staff save (`updated_by_user_id` + `updated_at`) — not the applicant submit time (run **`scripts/237_program_application_updated_by.sql`**). **Un-approve** returns an approved-but-not-registered application to Pending (`submitted`). **Withdraw** (row, dialog, or batch) marks submitted, evaluation, waitlisted, or approved-not-registered applications as `withdrawn` so they leave Pending and Approved — Registration pending; they cannot register with that application. Already-registered students withdraw from **Registrations**. Answers stored in `program_applications.application_answers` (run **`scripts/236_program_application_answers.sql`**; includes `requested_offering_ids` for multi-course). Enrolled roster rows change offering with **Change** next to the offering name (dropdown only while changing; same year/season; payments stay). Cancelled rows keep a link to the offering. Overview application attention links go to **Applications**. Key files: `department-students-panel.tsx`, `department-applications-panel.tsx`, `department-application-detail-sheet.tsx`, `program-application-form-fields.tsx`, `department-participants-panel.tsx`, `program-workspace-client.tsx`.

**Department Programs doorway (August 2026 / September 2026):** Department workspace **Programs** tab lists that department’s years/seasons including closed (name — status — offering count — enrollment count). **Series KPI cards** group years by program series (name minus the year, plus aliases so Summer Camp 1/2, Fall October/November, Spring Week 1/2, and Winter Break / Ready Set Pray share one card; Education still groups Sunday School, QLH, SQA, and so on). Each card shows **active** and **closed** year counts only (draft/paused omitted). A card appears only when the series has **two or more** active/closed years (one-off camps like RIJAAL or Special Needs stay in All years, not as cards). Cards stretch across the row with season/program colors and icons (waves for Summer, leaf for Fall, snowflake for Winter, flower for Spring). Below them the tab is a **two-column** layout: years list on the left, enrollment-over-years chart on the right. Click a card to filter the list and fill the chart; click again or **Show all programs** to clear. Short labels live in `seriesShortLabelFromRaw` (`lib/programs/year-comparison.ts`). Department **Overview** lists **active** programs only; **View all programs** opens this tab. Clicking a row opens `/programs/[id]` in the Programs module. Leftover `?year=` department URLs redirect there. Offering manage is `/programs/[id]/offerings/[offeringId]`; department-scoped offering URLs redirect into Programs. Key files: `department-programs-doorway-panel.tsx`, `program-workspace-client.tsx`, `lib/programs/program-workspace-path.ts`, `lib/programs/year-comparison.ts`.

**Department Years/Seasons = Programs Catalog (July 2026 / August 2026):** Program **management** lives in the Programs module (`/programs/[id]`). The department **Programs** tab is a doorway summary only. Sellable **Offerings** for a selected program live on that program’s **Offerings** tab. `/programs/[id]` with a `department_id` is the year workspace (no redirect back to Administration). Orphan programs (no department) keep standalone detail. Staff UI: Program = `programs` row; Offering = `program_offerings` row (`lib/programs/program-display-labels.ts`).

**Program single-session registration column (July 2026):** Saving program Overview failed with missing `programs.single_session_registration_enabled`. Run **`scripts/189_program_single_session_registration.sql`** in Supabase. App updates retry without the column if still missing so identity edits can save; run the SQL to enable the flag fully.

**Department Overview + Programs tab (July 2026 / August 2026 / September 2026):** Department-level tabs: **Overview | Programs | Events | Group giving | Financial | Settings**. **Overview** is a department snapshot: one KPI row for **active** programs, **active** offerings (not cancelled), employees, students (unique enrolled people on those offerings), and upcoming events. Under the cards, Overview is a **two-column** layout: **active** programs list on the left and **Enrollment over time** on the right (same split as the Programs tab). Collected / payroll / net live on the **program** Overview, not here. Cards link to Programs, Financial → Employees, or Events. **Description** and **Terms and Conditions** (rich text `departments.terms_html` + optional PDF `departments.terms_pdf_url`; run **`scripts/241_department_terms.sql`**; PDF uploads reuse `program-flyers` via `uploadDepartmentTermsPdf`) live on **Settings**. Settings has name and color on one row, **Director Name** (picks a department employee as `staff.is_department_head`), then Description and Terms. One **Save** at the bottom. **Delete department** is also at the bottom and is blocked when any programs, offerings, or employees exist. Program/offering, event, and bazaar flyers still use `FlyerThumbnail` / `ProgramFlyerField`. **Programs** = summary doorway with series KPI cards (active/closed counts; click filters the list and shows enrollment over years) then the year list (name — status — offerings — enrollments); click a year opens the Programs module workspace (`/programs/[id]`). Programs also **auto-close** after `end_date`. Closed programs remain in the doorway list. Operating lists include `closed` via `DEPARTMENT_WORKSPACE_PROGRAM_STATUSES`; **Financial** still uses open years only for live ops. Run **`scripts/199_program_status_closed.sql`**. Key files: `department-overview-panel.tsx`, `flyer-thumbnail.tsx`, `program-flyer-field.tsx`, `department-programs-doorway-panel.tsx`, `department-terms-actions.ts`, `rich-text-editor.tsx`, `lib/ui/rich-text.ts`, `department-group-workspace-client.tsx`, `department-year-actions.ts`, `department-year-auto-close.ts`, `department-active-programs.ts`.

**Program Overview (August 2026):** Program workspace tabs (in the Programs module at `/programs/[id]`): **Overview | Offerings | Applications (Application & Approval only) | Registrations | Schedule | Sign-ups | Finance | Reports | Settings**. Header shows the program name with **Academic/Seasonal** and **status** badges (Draft / Active / Paused / Closed / Archived); the department name is a blue link under the title to `/workforce/departments/[id]`. **Overview** is a compact live dashboard: **Program health** KPIs (Enrollments / Offerings / Need review / Outstanding / Collected), **Needs attention** (applications, outstanding balances, capacity — not cancelled enrollments; refunds stay on Financial summary), **Financial summary** (charges, discounts, FA, received, refunds, outstanding), and **Recent activity** (registrations, payments, applications). The offerings table lives on the **Offerings** tab, not Overview. Application attention links go to **Applications**; enrollment links go to **Registrations**; finance links go to **Finance**. **Schedule** is class times + activity planner for that program. Class times default to a visual **Week Board** (day columns + offering cards; missing teacher/room called out; cards open the offering). **List** is the administrative table. Recurring times still belong to each offering — this tab is an aggregate view. **Finance** (`?tab=finance`) has **Transactions** (this program’s payment transactions; no donations, no program picker), **Payment Summary** (`?section=payment-summary`; family balances), and **Add-ons** (`?section=addons`; purchased extras). Leftover `?tab=reports&section=tuition-plans|payment-summary` opens Finance → Payment Summary. Leftover `?tab=reports&section=addons|add-ons` opens Finance → Add-ons. Org-wide Finance remains `/finance/transactions`; payroll stays on department **Financial**. **Reports** (`?tab=reports`) is analytics for this program: **Overview** (enrollment summary + by offering; counts drill into Registrations), **Trends**, **Attendance**. Leftover `?section=waitlist` opens Overview. Waitlisted people are managed from Registrations (`status=waitlisted`). Childcare lives on **Event Management → Reports**. Org-wide program reports remain `/programs/reports/...` (including the org Enrollments and Waitlist tables). **Settings** sub-tabs: **General** (program details, enrollment defaults, and unique registration policy — dates and eligibility appear once) | **Notifications** | **Promo Codes**. Registration payment/form/cancellation fields and Notifications still save to `department_program_settings` (department-scoped stubs). Leftover `?section=defaults|registration|year-defaults` open General. Leftover department `?tab=settings&section=registration|notifications|promo-codes|year-defaults` opens the Programs doorway. Leftover `?section=service-needs` opens department **Events**. Department **Settings** is name/color, Description, and Terms (one **Save** at the bottom). **Delete department** is blocked unless the department has no programs, offerings, or employees. Department **Financial** (Payroll / Expenses / Financial Summary) stays on the department workspace. Key files: `program-workspace-client.tsx`, `program-workspace-finance-panel.tsx`, `program-workspace-reports-panel.tsx`, `program-workspace-settings-panel.tsx`, `program-policy-settings-panel.tsx`, `department-program-dashboard-panel.tsx`, `lib/programs/program-overview-metrics.ts`, `lib/programs/program-workspace-path.ts`, `department-program-overview-panel.tsx`, `department-schedule-panel.tsx`, `components/programs/schedule/*`, `lib/programs/weekly-schedule-board.ts`, `lib/programs/offering-schedule-color.ts`, `program-basics-section.tsx`.

**Program Schedule Week Board (August 2026):** Program Workspace **Schedule → Class times** defaults to a card-based weekly timetable (Mon–Fri, plus Sat/Sun when scheduled). Each card shows time, offering name, instructor, and room; if a class time has no instructor of its own, the offering **primary instructor** is shown. “Teacher not assigned” / “Room not assigned” appear only when that value is still missing. Cards use a stable pastel accent per offering ID and open `/programs/[id]/offerings/[offeringId]`. **List** keeps the administrative table (Day, Time, Offering, Instructor, Space). Offering Schedule remains the source of truth — no duplicate schedule records. View choice persists in session storage. Key files: `department-schedule-panel.tsx`, `components/programs/schedule/weekly-schedule-board.tsx`, `schedule-class-card.tsx`, `lib/programs/weekly-schedule-board.ts`, `lib/programs/offering-schedule-color.ts`, `lib/departments/department-schedule.ts`.

**Program Registrations vs Reports (August 2026):** Program Workspace **Registrations** is the single operational list (who is registered). Clickable Enrolled / Waitlisted / Cancelled cards filter the table; **Reports** no longer duplicates that roster. Movable rows show the offering name plus a **Change** tag — the drop-down appears only when changing. Workspace Reports is **Overview | Trends | Year comparison | Attendance**: enrollment summary, enrollment by offering (capacity/available only when limited), monthly registration counts, year-to-year participants/families (new vs returning), and existing attendance. Offering enrolled/waitlisted/cancelled numbers open Registrations with those filters. Org-wide `/programs/reports/enrollments` and `/programs/reports?tab=waitlist` are unchanged. Key files: `department-students-panel.tsx`, `department-participants-panel.tsx`, `program-workspace-reports-panel.tsx`, `program-workspace-enrollment-reports.tsx`, `program-year-comparison-panel.tsx`, `lib/programs/registration-table-columns.ts`, `lib/programs/program-enrollment-summary.ts`, `lib/programs/program-enrollment-summary-queries.ts`, `lib/programs/program-workspace-path.ts`.

**MUHSEN Sunday School 2026-2027 (September 2026):** Separate Education academic program (not mixed into Sunday School 2026-2027). Registration + payments: offering **Ages 5-12** (capacity 5), Sundays 9:30 AM–1:00 PM Youth Lounge, lead Aliya Alison Lee. One-time Tuition fee plan is $0 until staff set the amount (not on the facility request form). Script: `node scripts/import-muhsen-sabiqoon-men-in-the-making.mjs` / `--execute`.

**Sunday School 2026–2027 import (August 2026):** Workbook `Sunday_School_Master_Registration_Report.xlsx` (**Master Registration Report** + Rosters + Registrations + Payments) → Education → year **`Sunday School 2026-2027`** → offerings **Age 4-6**, **Age 7-9**, **Age 10-14**. Parent identity and fees/discounts/due come from Master (**Financial Row = Yes**). **Money received** (amounts + dates) comes from the **Payments** sheet: `REGISTRATION_AMOUNT` → tuition schedules on the family host charge. `ADDONS_AMOUNT` (legacy $5 transaction fee) is **not** imported as an add-on; already-imported transaction-fee charges were removed with **`scripts/289_remove_program_transaction_fee_addons.sql`**. Master “Registration Paid” is not used for timeline amounts. Fee: **$120**/student with **5% sibling discount** ($114 for 2nd+); staff families **50% staff discount**; Habiba Hassan **3% full-payment** on $234 list, paid $240 (extra $6) — do not treat her $2,042.82 subscription payment as tuition. Skip Zachie/Ihab Neel and withdrawn/cancelled (Walaa Hatamleh, Rosemary Admiral). Monthly rows → 9 `program_payment_plans`. Idempotent tag `SUNDAY_SCHOOL_2026_27_V2`. Script: `node scripts/import-sunday-school-2026-2027.mjs` / `--execute`. Repair already-imported payments: `node scripts/repair-sunday-school-payments-from-sheet.mjs` / `--execute`. Report: `scripts/reports/sunday-school-2026-2027-*.json`.

**Sunday School 2026–2027 operational cleanup (August 2026):** Cleared enrollments/charges/plans for redesign — **150** enrollments, **208** charges, **150** payment plans, **81** charge lines removed for program **Sunday School 2026-2027** only. **Kept:** contacts, people, family relationships, tags, the program row, and offerings Age 4-6 / 7-9 / 10-14. Script: `node scripts/cleanup-sunday-school-2026-2027-registrations.mjs` / `--execute`. Backup under `scripts/backups/sunday-school-2026-2027-cleanup/`.

**QIL year import (July 2026):** Historical QIL 2025–26 roster + Stripe payment CSV → department / **one year program** `Quran Institute for Ladies 2025-2026` / **course offerings** / enrollments / `program_charges`. Requires **`scripts/174_enrollment_unique_per_offering.sql`** (unique active enrollment is per offering so students can take multiple courses). If courses were wrongly created as `QIL — {course}` programs, consolidate with `node scripts/migrate-qil-courses-to-offerings.mjs --execute` after running 174. Import: `node scripts/import-qil-year.mjs` / `--execute`. Display fix for imported rows: `node scripts/fix-qil-enrollment-display.mjs --execute` sets adult contact fields; `node scripts/fix-qil-registered-date.mjs --execute` sets `enrollment_date` to **2025-09-01** (Enrollments Registered). Contact profiles + **Programs** affiliation (`program_participant`): run **`scripts/175_split_customer_programs_affiliation.sql`**, then `node scripts/sync-qil-participant-contacts.mjs --execute`. Report: `scripts/reports/qilts/qil-import-YYYY-MM-DD.json`. Department **Participants** roster = names/courses/teachers only; payments under **Programs → Reports → Registrations**; **Financial Summary** uses billing totals.

**QIL 2026–2027 payments + registrations (August 2026):** Member-portal export `QIPayments.csv` (63 rows, \$8,525 succeeded / \$825 refunded, **\$7,700 net**) → year **`Quran Institute for Ladies 2026-2027`**: **56 enrolled** + **3 cancelled** (full refunds for reporting). Paid students leave **Approved** (`application.enrollment_id` set; 59 applications linked). CSV **Registered Members** spelling is canonical (contacts renamed, e.g. Imene Latreche, Abeer Zoubi, Malak Ahmed Hmimy). Fully refunded: Heba El Manawy (Memorization Baqara), Madihah Ahmed, Anhar Ahmed (payer Hanan Ahmed). Family payers: Sarfraz Amin → Israa; Rowaida → Malak Ahmed Hmimy (\$900 split). Staff/FA coupons from remarks (`STAFF-QIL2627-50`, `FA-QIL2627-100`). If a student is approved for more than one Tajweed/Recitation class, payment is applied to Recitation Improvement first. Run **`scripts/277_program_charge_schedule_refunded_status.sql`**. Tag `QIL_2026_27_PAYMENTS_V1`. Script: `node scripts/import-qil-payments-2026-2027.mjs` / `--execute` (`--csv` optional). Report: `scripts/reports/qil-2026-2027-payments-*.json`.

**QIL 2026–2027 final roster + payments (September 2026):** `QI-FinalList.xlsx` (Teacher / Course / English Name / Phone / Email) is the canonical enrolled roster for year **`QIL 2026-2027`**. `QI-Payments0915.csv` (67 rows, \$9,025 succeeded / \$975 refunded, **\$8,050 net**) overlays tuition. **112 enrolled seats** / **96 students**. Names not on the list were cancelled (Ayah Zahra, Belqes Ali, Sahar Shqaidef). Extra Ajurrumiyyah seats off the list were cancelled (Marwa, Meriem). Sadia Shakeel is on the list without a course — her Recitation seat was kept. **Israa Alaomairi** is the Preparing for Ijaza student; **Sarfraz Amin** is her husband/payer (Excel listed him). **Noor Abushaaban** and **NoorElaine Abushaaban** are the same person — kept **NoorElaine** on Recitation (\$400) and Al-Ajurrumiyyah. **Rajaa Aljaber’s 7 Recitation Improvement students** (Beyza, Leah, Ozlem, Robina, Wafa, Hanan, Doaa) were first placed on Amneh Ismail’s Recitation class because Excel “Rajaa Aljaber” matched a Directory contact of that name instead of staff **Rajaa Eljaber**; they now sit on **Recitation Improvement (Non-Arabic Speaking)** with Rajaa. The importer resolves teachers from active primary-instructor contacts first. Unpaid students on the list are enrolled with fee-plan balances. Tag `QIL_2026_27_FINAL_V1`. Script: `node scripts/import-qil-final-2026-2027.mjs` / `--execute` (`--file` / `--csv` optional). Report: `scripts/reports/qil-2026-2027-final-*.json`.

**QIL historical payments (August 2026):** `New_PAYMENT_TRANSACTION_REPORT.csv` → closed years **QIL 2022-2023** / **2023-2024** / **2024-2025** (offerings from CSV course names; enrollments + `program_charges` from Stripe rows grouped by Transaction ID). **QIL 2025-2026** left unchanged. **QIL 2026-2027** only new Stripe IDs matched to existing offerings (no new classes): Suzan Qawouq \$450 + \$50 refund on Recitation Improvement. Skipped June/July 2026 Recitation Improvement intensives, Ijaza Lesson, Junior, Taekwondo, donations/tickets, and `processing` rows. Tag `QIL_HISTORICAL_PAYMENTS_V1`. Script: `node scripts/import-qil-historical-payments.mjs` / `--execute`. Report: `scripts/reports/qil-historical-payments-*.json`. **QIL 2024-2025 gap fill (August 2026):** `QIL24-25.csv` added **29** missing enrollments (no changes to students already on the year; no new offerings). Year is now **82 enrolled** + **7 cancelled**. Tag `QIL_2024_25_GAP_V1`. Script: `node scripts/import-qil-2024-2025-gap.mjs` / `--execute`. Report: `scripts/reports/qil-2024-2025-gap-*.json`.

**QIL 2026–2027 registration window (August 2026):** Year program **`QIL 2026-2027`** and all **18 offerings** use `enrollment_close_date` **2026-12-31** (most offerings had Aug 16/17 and showed **Registration closed** because they do not inherit program dates). Script: `scripts/279_qil_2026_2027_enrollment_close.sql`.

**QIL 2026–2027 approved roster (August 2026):** Finalized workbook `QIApproved.xlsx` (Teacher / Offering / Student) → year **`Quran Institute for Ladies 2026-2027`** as **`program_applications` status=`approved`** (Registrations → **Approved**). Matches existing English contacts even when spelling differs; creates missing student contacts; adds missing teachers (e.g. **Asmaa Salim**); creates offerings **Al Nouraniyyeh**, **Tajweed Level 1/2 (Non-Arabic Speaking)**; renames **Memorization 2** → **Memorization (Yusif - Annahl)**. Tag `QIL_2026_27_APPROVED_V1`. Script: `node scripts/import-qil-approved-2026-2027.mjs` / `--execute` (`--file` optional). Report: `scripts/reports/qil-2026-2027-approved-*.json`. **Prune (August 2026):** Approved-but-not-registered applications whose student is on neither `QIApproved.xlsx` nor `QIPayments.csv` → `not_approved` (15 applications / 13 students). Enrolled rows are left alone. Tag `QIL_2026_27_PRUNE_APPROVED_V1`. Script: `node scripts/prune-qil-approved-2026-2027.mjs` / `--execute`. Report: `scripts/reports/qil-2026-2027-prune-approved-*.json`. **Al-Ajurrumiyyah is free:** remaining approved students for that offering were enrolled ($0 paid charges). Tag `QIL_2026_27_AJURRUMIYYAH_FREE_V1`. Script: `node scripts/enroll-qil-ajurrumiyyah-2026-2027.mjs` / `--execute`. **Partials parked on Recitation Improvement (August 2026):** Al-Ajurrumiyyah has no tuition. Meriem Douma ($225/$25) and Narmeen Alfahal ($450/$50) were moved from Tajweed (Beginner) / Tajweed (Advanced) onto Recitation Improvement so those balances show under that offering until the class name is corrected; their $0 Ajurrumiyyah seats stay. SQL **`scripts/282_qil_ajurrumiyyah_partials_to_recitation.sql`**.

**QIL 2026–2027 applications import (August 2026):** Google Form export `QIL2026-2027.xlsx` → year program **`Quran Institute for Ladies 2026-2027`** (already active) as **`program_applications`** with status **`submitted`** (Registrations → **Applications**). Maps Excel course labels (including typos / In Person vs online) onto offerings; creates missing courses (Preparing for Ijaza, Al-Ajurrumiyyah, Recitation Improvement online/in-person, Memorization 1/2). Tag `QIL_2026_27_APPS_V1` in `evaluation_notes` with fee/discount. Idempotent on contact email + offering. Script: `node scripts/import-qil-applications-2026-2027.mjs` / `--execute` (`--file` optional). Report: `scripts/reports/qil-2026-2027-applications-*.json`. **2025–2026** year remains **`closed`** (historical roster kept). Department **Roster** year filter defaults to the current open year (`draft`/`active`/`paused`), not “All years”. **English names:** returning students often applied with Arabic names — `node scripts/fix-qil-2026-2027-english-names.mjs --execute` remaps via email/phone (plus prior QIL enrollments / payment CSV), repoints to existing English contacts, deletes Arabic duplicate contacts, and transliterates only when no English contact exists.

**QIL 2026–2027 offerings import (August 2026):** Same workbook sheet **`Offerings`** (Course, Delivery, Fee, Full Payment Discount, Primary Instructor) → fee plans + primary instructors on year `Quran Institute for Ladies 2026-2027`. Beginner/Advanced/Osool map to **Tajweed (…)**. Fee = total course tuition; installments = \$50/mo × 9 for \$450 (or \$25/mo × 9 for \$225); **Pay in Full** discount is **fixed \$** (`fixed_amount`). Al-Ajurrumiyyah is free. Sets Memorization Baqara/Omran **delivery to online**. Creates missing `staff` rows (e.g. Abeer Abukawan) and `program_staff_assignments` (`primary_instructor`). Script: `node scripts/import-qil-offerings-2026-2027.mjs` / `--execute`. Report: `scripts/reports/qil-2026-2027-offerings-*.json`.

**QLH (Education) registrations import (July 2026):** Excel `QLH_Registrations.xlsx` (sheet `QLH2526`; Year column has both years) → department **Education** / existing year programs **`QLH 2024-2025`** and **`QLH 2025-2026`** / default offering **`QLH Registration`** each / youth enrollments. Parents matched by email then phone (emergency-contact blob when Parent columns are empty); minors as `people` under the parent (`child_person_id`, no child contact). Bad DOB text falls back to Excel serial. Idempotent via import-key notes + child+offering unique. Script: `node scripts/import-qlh-registrations.mjs` / `--execute` (`--xlsx` optional). Reports: `scripts/reports/import-qlh-registrations-*.json`. Optional household fold: `node scripts/sync-summer-camp-households.mjs --all-parents --execute`.

**Education historical enrollments import (August 2026):** Cleaned workbook `EducationPrograms.xlsx` (member rows) + original `EduPrograms2.csv` (parent email/phone) → **Education** year programs plus a new **Istiqamah Institute** department. One program per product per year with a single default offering named like the program. **People + enrollments only** (no charges). Skipped already-loaded years (`QLH 2024-2025`, `QLH 2025-2026`, `Sunday School 2026-2027`), cancelled rows, fall camps, and empty `Sunday School 25-26` CSV rows. Kept the QLH 2023/2024 split (61 in 2022-23, 53 in 2023-24). Parents matched by CSV email then phone via `find_or_create_contact_for_org`; minors as `people` under the parent. Idempotent tag `EDU_HISTORICAL_V1`. Script: `node scripts/import-edu-historical-enrollments.mjs` / `--execute` (`--xlsx` / `--csv` optional). Report: `scripts/reports/import-edu-historical-*.json`. Department / Programs list cards now use exact per-program enrollment counts so totals stay accurate past the API’s 1,000-row select cap.

**Household Families = adults + minors (July 2026):** Contacts → Reports → **Families** is a household **directory** (not a second profile; removed from Contacts sidebar). Contact is canonical; family is an extension on the contact (spouse/kids, household name/head). List shows primary email/phone/address + member count and opens the primary contact. Legacy `/contacts/families` redirects to the Reports Families tab; `/contacts/families/[id]` redirects to that contact. Adults keep CRM contacts; minors are `people` under the parent with **no** contact profile via `family_members.person_id` (SQL **`196`**). Default household name uses the kids’ last name (e.g. **Suleiman**), without a “Family” suffix. First adult added is head/primary (changeable on the contact Family card). One household even when kids are linked under both parents. Linking a spouse/partner imports that contact’s children into the shared household and mirrors them on both Family panels (`importContactDependentsIntoHousehold`; repair: `node scripts/repair-household-spouse-dependents.mjs --anchor <id> --member <id> --execute`). Strip existing suffixes: `node scripts/strip-household-family-suffix.mjs --execute`. Camp backfill: `node scripts/sync-summer-camp-households.mjs --execute` after 196. Key: `family-name.ts`, `family-sync.ts`, `contact-family-panel.tsx`, `family-settings-panel.tsx`, `fetchFamilyListSummaries`.

**Minors = people under parent Contact (July 2026):** Same model as QIL **Contact + Participant**. CRM **contacts** are adults (parent/guardian / adult participants). Minors are `people` linked via `person_relationships` under the parent contact — **no contact profile**, no Programs affiliation on the child. Youth registration uses `p_participant_person_id` (SQL **`195`**); enrollments store `child_person_id` and leave `participant_contact_id` null for minors. Do not auto-create contacts after enrollment. Summer Camp cleanup: `node scripts/cleanup-summer-camp-minor-contacts.mjs --execute`. Link kids on parent Family panels: `node scripts/link-summer-camp-participants-under-parents.mjs --execute` (repair sibling parent-person dupes with `repair-summer-camp-parent-people.mjs` if needed). **Roster enrichment (kids DOB / gender / grade):** run **`198_people_grade.sql`**, then `node scripts/enrich-summer-camp-kids-from-roster.mjs --csv "C:/Users/danan/Downloads/Summer Camp 2026.csv" --execute` (fills empty fields only). **Parents (phone/address/emergency notes + spouse email links):** `node scripts/enrich-summer-camp-parents-from-roster.mjs --execute`, then `node scripts/sync-summer-camp-households.mjs --execute`. Roster / family UI: participant names are plain text; parent links to the Contact. Key: `program-registration-actions.ts`, `program-enrollment-actions.ts`, `customer-family-actions.ts`, `contact-profile-admin-actions.ts`.

**Program kinds (July 2026 / August 2026):** Two product modes — **`academic`** (year + offerings) and **`seasonal`** (camp/season; may have multiple offerings for age/gender bands). Column `programs.program_kind` (SQL **`193`**). Programs Home lists both together with an Academic/Seasonal **tag**; org packaging still gates **create**. **Org packaging (Aug 2026):** `organizations.program_kinds` = `academic` | `seasonal` | `both` (default both; SQL **`246`**). **Phase 6:** editable on Platform Admin → Organizations → Modules under **Programs** (Academic and Seasonal toggles; one or both) via `PATCH /api/platform/organizations/[id]/program-kinds`. Tenant **Billing** no longer includes a Program modes card (September 2026). Create UI and APIs hide/reject modes outside the entitlement. **Policy (hard validation):** academic = full-program registration + monthly tuition allowed; seasonal = session/day-pass packages, no monthly academic tuition — `lib/programs/program-kind-policy.ts`. **Phase 2 (Aug 2026 / September 2026):** Kind terminology via `getHierarchyLabels` / `getReportHierarchyLabels` (Year↔Season; offerings are **Offerings** for both kinds); department catalog **Add Year** / **Add Season** entry CTAs; year workspace tab labels follow selected program kind; create can lock kind with `?kind=`; Registrations + Payment Summary reports add **Type** (Academic/Seasonal) filter with matching labels. **Phase 3 (Aug 2026):** Same Type filter + kind-aware labels on Enrollments, Add-ons, and Transactions (`org-reports-client.tsx`; Academic/Seasonal selection hides donation rows). **Phase 4 (Aug 2026):** Report Type presets sync to URL `?kind=` (`hooks/use-program-kind-report-preset.ts`); report nav keeps the preset across tabs; Attendance + Waitlist include Type filter. **Phase 5 (Aug 2026):** Known-kind staff UI (create/edit form, year configure/defaults, offerings section, detail header, registration detail, year breadcrumb) uses `getHierarchyLabels`. Seasonal create makes one leaf offering by default; staff can add more offerings. Key: `program-kind.ts`, `program-kind-policy.ts`, `program-display-labels.ts`, `program-kind-report-preset.ts`, `organization-program-kinds.ts`, `department-programs-catalog-panel.tsx`, `program-form.tsx`, `programs-registrations-table.tsx`.

**Department-home program navigation (July 2026):** Department-linked years/seasons open manage under **`/workforce/departments/[id]/programs/[programId]/offerings/[offeringId]`** so the sidebar stays on **Programs/ Events → Departments**. Legacy `/programs/.../offerings/...` redirects when `department_id` is set. Helper: `programOfferingManageHref(..., { departmentId })`. Offering manage lives in the Programs module. Breadcrumbs: Department → Programs tab → offering. Department **Add program** includes Academic vs Seasonal type; Seasonal skips inherit defaults and creates a new camp product (no Tajweed placeholder).

**Summer Camps 2026 import — Phase 1 payments (July 2026):** Stripe-style CSV `SummerCampsPayments2026.csv` → department **Recreational Camps** / year **Summer Camps 2026**. Originally two offerings (Camp One / Camp Two); **merged (July 2026)** into one **Summer Camp** offering (Jun 1–Jul 23, eight Mon–Thu week sessions). Parses **Payment Remarks** for Registered Members, fees, add-ons (childcare → separate `addon` charge), and Coupon Code (`FA*` → FA awards; week/day-pass coupons → selected sessions weeks 1…N; `STAFF*` / credits → staff discount tagged for a later payroll phase). Full refunds → cancelled enrollments. Script: `node scripts/import-summer-camps-2026.mjs` (dry-run) / `--execute`. Merge: `node scripts/merge-summer-camps-2026.mjs` / `--execute`. Report: `scripts/reports/summer-camps-2026-*.json`. Archived Camp Two shell removed after merge: `node scripts/delete-summer-camp-two-merged.mjs --execute` (cancelled leftover enrollments cleared; payment charges

**Summer Camp split offerings reassignment (August 2026):** After staff created age/gender offerings, all ~476 enrollments still sat on **PK - KG**. Clean roster Excel `Summer_Camp_Combined_Clean_Roster.xlsx` drives repair: enrich DOB/gender/grade, map to offerings via **Grade Group** (fallback upcoming grade/age), and set session weeks from **Camp 1** (Jun 1–25 → Weeks 1–4) / **Camp 2** (Jun 29–Jul 23 → Weeks 5–8). Script: `node scripts/apply-summer-camp-clean-roster.mjs` / `--execute` (`--xlsx` optional). Older grade/gender-only dry-run: `reassign-summer-camp-offerings-by-age-gender.mjs`. **Executed August 12, 2026** against `Summer_Camp_Combined_Clean_Roster.xlsx` (476 matched enrollments split by Grade Group; Camp 1/2 session weeks applied). retained on Summer Camp). **Pricing (merged camp):** week-count tuition tiers (1→\$135 … 8→\$900) via fee plan `metadata.session_count_tiers`; registration fee \$0; sibling discount **5% on tuition only**. Quote engine support: SQL **`190`**. **Later phases:** master workbook (kids ages, staff, volunteers, payroll, expenses) and staff payroll deductions.

**Summer Camp staff payroll import (August 2026):** Workbook `CampStaffHoursPayments.xlsx` sheet **Staff_Summary** → department **Recreational Camps** staff roster + two **approved** pay periods (`2026-06-01_2026-06-25` Camp 1, `2026-06-29_2026-07-23` Camp 2 — custom `period_key` date-range form). Amount = hours × rate per camp; creates contacts/staff when missing; volunteers sheet ignored for now. Script: `node scripts/import-summer-camp-staff-payroll.mjs` / `--execute` (`--xlsx` optional). Report: `scripts/reports/summer-camp-staff-payroll-*.json`. Tag `SUMMER_CAMP_STAFF_PAYROLL_2026_V1`.

**Programs vs Customer affiliations (July 2026):** Split the unified Customer tag. **Programs** (`program_participant`) = program enrollments as participant, registrant (parents), or **payer**, or a paid `program_charges` row. **Customer** = events/ticketing + venue rentals only. Apply **`scripts/175_split_customer_programs_affiliation.sql`**, then **`scripts/197_fix_sync_affiliations_programs_payer.sql`** (fixes broken `vendors.contact_id` in sync RPC + payer rule). Backfill without RPC: `node scripts/backfill-programs-affiliation.mjs --execute`. Directory → Settings no longer lists these roles. Assignment still follows the subscribed modules. Key files: `contact-affiliation-rules.ts`, `contact-affiliation-sync.ts`, `contact-constants.ts`.

**Programs → Reports tabs (July 2026 / August 2026 / September 2026):** **Reports** is a Programs Home destination (not a sidebar flyout). Opens `/programs/reports/enrollments`. Shared report tab bar (`ProgramsReportsNav`): **Enrollments** | **Year comparison** | **Camp enrollment** | **Add-ons** | **Payment Summary** | **Waitlist** | **Attendance**. On a **program workspace**, Add-ons lives under **Finance** (not Reports). **Childcare** moved to **Event Management → Reports** (`/event-management/reports/childcare`). Registration, Transactions, and Payroll moved to Programs Home cards (**Registrations**, **Finance**). Bare `/programs/reports` redirects to Enrollments. Legacy `?tab=enrollment` redirects to Registrations; `?tab=transactions` → Transactions; `?tab=childcare` → Event Management Childcare; `?tab=enrollments` → Enrollments; `?tab=year-comparison` / `?tab=growth` → Year comparison; `?tab=camp-enrollment` / `?tab=camps` → Camp enrollment; `?tab=tuition-plans` / `?tab=payment-summary` → Payment Summary; `?tab=addons` / `?tab=add-ons` → Add-ons. Leftover `/programs/reports/childcare` redirects to Event Management Reports. **`/programs`** is Programs Home (Overview), not a catalog redirect.

**Programs → Reports → Enrollments (August 2026):** One row per participant (not family-grouped). Columns: **Contact**, **Participant**, **Date of birth**, **Age**, **Gender**, **Allergies**, **Photo consent**, **Program**, **Offering**, **Status** (Active/Cancelled). Filters match Registrations (Department | Program | Offering | Status; default Active offerings). DOB/gender/age from `people` via `child_person_id`; allergies and photo consent from enrollment notes (Allergies hides None / N/A / “Any allergies:” placeholders and keeps real values only). **Row click** opens the person-centric **Participant profile** (`/programs/participants/[personId]`) — identity, household, enrollments, attendance, waitlist, applications, session access, authorized pickup (no financials). **Edit** on the profile updates `people` (name, DOB, gender, grade, allergies, emergency contact, photo consent; SQL `242`) and mirrors allergy/consent/emergency lines into that person’s enrollment notes so Contact Family and reports stay aligned. Contact name still opens the registrant contact. Key files: `app/(dashboard)/programs/reports/enrollments/page.tsx`, `components/programs/enrollments-report-table.tsx`, `app/(dashboard)/programs/participants/[personId]/page.tsx`, `lib/programs/participant-profile-queries.ts`, `lib/programs/participant-profile-actions.ts`, `components/programs/participant-profile-edit-dialog.tsx`, note parsers in `lib/programs/registration-report-helpers.ts`.

**Programs → Reports → Year comparison (August 2026):** Year-to-year enrollment growth by **program series** (e.g. QLH 2022–23 through 2026–27 grouped as Quran for Little Hearts) and by **department**. Counts unique **participants** and registrant families on enrolled/active seats. **Returning** = in the previous year of the same series (or any program in the department when Program is All). Also shows new / dropped families, participants per family, and % change. Line chart of enrolled participants and stacked bars (new vs returning families). Filters: Department | Type | Program | Year. **Year** and **Program** names open that year’s workspace on **Reports → Year comparison**. When several programs share a year, the year link opens the largest one. The same report is locked to the open series on `/programs/[id]?tab=reports&section=year-comparison`. CSV export. Route `/programs/reports/year-comparison`. Key files: `lib/programs/year-comparison.ts`, `lib/programs/year-comparison-queries.ts`, `components/programs/year-comparison-report.tsx`, `components/programs/program-year-comparison-panel.tsx`. Summer Camp 1 / Camp 2 years group as **Summer Camp**.

**Programs → Reports → Camp enrollment (September 2026):** Household-first camp history for Recreational Camps. Tabs: **Enrollment trend** (unique families by year × Fall/Spring/Summer/Winter), **Program summary** (table of each camp with new / returning / dropped vs the previous camp — Camp 1 then Camp 2 counts as two programs), **Family participation** (family, program count, last program, last date). 2026 operational **Summer Camp 2026** is split by session weeks (Weeks 1–4 = Camp 1, Weeks 5–8 = Camp 2). Route `/programs/reports/camp-enrollment`. Key files: `lib/programs/camp-enrollment.ts`, `lib/programs/camp-enrollment-queries.ts`, `components/programs/camp-enrollment-report.tsx`.

**Historical camp enrollments import (September 2026):** Workbook `Camp_Enrollment_Growth.xlsx` (Registrations) → department **Recreational Camps**, closed seasonal programs 2022–2026 (Fall / Spring / Summer 1 & 2 / Winter / Youth Intensive / Special Needs / RIJAAL). People + enrollments only (no charges). Parents matched by email then phone; minors as `people` under the parent. **Skipped** 2026 Camp One / Camp Two (already on operational Summer Camp 2026). Idempotent tag `CAMP_HISTORICAL_V1`. Script: `node scripts/import-camp-enrollments-historical.mjs` / `--execute`. Then fold camp households: `node scripts/sync-summer-camp-households.mjs --camp-parents --execute`.

**Full-time employee benefit (July 2026):** Active `staff` with `staff_type = full_time` automatically get the **Full-Time Employee** discount tag and a default **50%** org benefit on **Programs** (quote + registration charge) and **Venue rentals** (approval pricing suggestions). Ticketing is excluded. Policy table: `organization_employee_benefits`. Run **`scripts/184_fte_employee_benefit_discount.sql`**. Key files: `lib/benefits/employee-benefit.ts`, `lib/bookings/venue-rental-employee-pricing.ts`, quote wrapper in 184.

**Discount tags — custom + auto-apply (July 2026):** Directory → Settings is Discount Tags. The **Add Tag** dialog asks for name, description, discount %, an auto-apply toggle, and module checkboxes for Programs, Venue rentals, and Ticketing. Custom tags are assigned manually on individual **and organization** profiles. System tags (Member / Staff / Employee / Volunteer / FTE) still sync from activity. When auto-apply is on, programs quotes and venue rental pricing use the best matching tag percent (alongside FTE benefit; highest wins). SQL: **`scripts/202_discount_tag_auto_apply.sql`**. Key files: `components/hr/discount-policies-panel.tsx`, `lib/discount-tags/discount-tag-actions.ts`, `lib/discount-tags/discount-tag-benefits.ts`.

**Programs → Payments list (July 2026 / August 2026):** `/programs/registrations` tracks registration balances. Row actions: Receive payment, **Edit registration**, **Mark financial assistance**, Custom payment plan, Add notes, **Withdraw & settle**. Top filters: **Department** | **Program** | **Offering** | **Status** (Active/Closed; default Active). Table columns (family/contact view): **Registration date**, **Contact** (name/email/phone), **# Participants**, **Participants** (stacked names), **Registration fee**, **Total paid**, **Additional fees**, **Status** (Active/Cancelled), Actions. Registration fee is the list amount; no discount columns (registration fee is not discounted). Rows group by registrant contact + program. Family payment rollups (**Program Fees** as months × monthly fee, **Additional Fees** + type, **Received**, **Balance**, paid/partial/unpaid/refunded) live on program **Finance → Payment Summary** (org-wide list remains **Reports → Payment Summary**). Helpers: `lib/programs/registration-report-helpers.ts`. KPI **Active Enrollment** counts only non-terminal enrollments on **currently active** offerings. **Open Balances** counts unpaid non-terminal enrollments in the filtered set. Key files: `programs-registrations-table.tsx`, `app/(dashboard)/programs/registrations/page.tsx`, `payment-summary-report-panel.tsx`.

**Programs → Reports → Payment Summary (August 2026 / September 2026):** Replaces the former **Tuition Plans** installment grid. One row per registration family (registrant contact + program). **Free courses** (fee plan `free` / $0 tuition) and complimentary $0 enrollments are omitted — this list is balances, not roster. An enrollment with money still appears even if the offering is tagged free. Program **Registrations → Enrollments** does not show amounts or payment status. Top filters: **Program** | **Offering** | **Status** (All / Balance due / Paid / Partial / Unpaid / Refunded). KPI cards: **Balance Due** (family count; click to filter), **Received**, **Outstanding**. Report tabs and those KPI cards stay pinned while the table scrolls. Enrollment load pages past Supabase’s 1,000-row default so imported QIL payments on older seats are included. Columns: **Participants** (adults: contact link + email/phone; youth: child names), **Offering**, **Program Fees** (`10 × $114.00` from `program_payment_plans`, else registration total), **Additional Fees** (same months × fee style for lunch/childcare), **Type** (Lunch, Childcare, etc. — transaction fees are omitted), **Received**, **Balance**, **Status** (Paid / Partial / Unpaid / Refunded), **Contact** last (minors / payer-is-not-participant only; hidden on all-adult self-registration lists such as QIL). CSV export. Org-wide route remains `/programs/reports/tuition-plans`. On a program workspace it lives under **Finance → Payment Summary** (`?tab=finance&section=payment-summary`). Key files: `lib/programs/payment-summary-report.ts`, `lib/programs/payment-summary-report-helpers.ts`, `components/programs/payment-summary-report-panel.tsx`, `program-workspace-finance-panel.tsx`.

**Programs → Reports → Add-ons (August 2026):** One row per purchased add-on (not family-grouped). Tracks materials, lunch, uniforms, field trips, childcare extras, and other non-tuition charges. **Transaction fees are excluded** on every program (Finance → Add-ons and org-wide `/programs/reports/addons`) and are not created for new imports. Imported Sunday School transaction-fee charges (65 charges / \$535) were deleted from the ledger (lines + payment schedules) so they no longer appear in Finance → Transactions or contact payment history. Run **`scripts/289_remove_program_transaction_fee_addons.sql`**. Tuition / registration payments are unchanged. Columns: **Contact**, **Participant**, **Program**, **Offering**, **Add-on Type**, **Quantity**, **Amount Due**, **Amount Paid**, **Balance**, **Status** (Paid / Partial / Unpaid / Refunded). Filters: Department | Program | Offering | Program Status (default Active) | Add-on Type | Payment Status. Source: `program_charges` add-on/fee rows plus non-tuition charge lines (skips registration/tuition/discount/voided/transaction fees). Org-wide route remains `/programs/reports/addons`. On a program workspace it lives under **Finance → Add-ons** (`?tab=finance&section=addons`); leftover `?tab=reports&section=addons` opens that Finance tab. Key files: `app/(dashboard)/programs/reports/addons/page.tsx`, `components/programs/addons-report-table.tsx`, `lib/programs/addons-report.ts`, `lib/programs/addon-display.ts`, `program-workspace-finance-panel.tsx`.

**Finance surfaces under Programs/ Events (July 2026 / August 2026):** No separate **Finance** drawer group. **Transactions** (`/finance/transactions`) and **Payroll** (`/finance/payroll`) are tabs under **Reports**. **Financial Assistance** (`/finance/financial-assistance`) is a top-level **Programs/ Events** drawer item. Footer org **Reports** removed — payment hub lives under Reports → Transactions. Legacy `/reports` → Transactions; `/programs/financial-assistance` → FA; `/workforce?tab=payroll` → Payroll. Run **`scripts/192_finance_module_sidebar_restore.sql`** (after `187`). Key files: `lib/finance/finance-paths.ts`, `app/(dashboard)/finance/*`, `components/reports/org-reports-client.tsx`, `components/programs/programs-reports-nav.tsx`.

**Organization Reports (July 2026 / August 2026):** Formerly pinned footer `/reports`; now **Reports → Transactions**. Single payment list (Failed transactions and More reports sub-tabs removed). Top filters: **Department** | **Program** | **Offering** | **Program Status** (Active/Closed; default Active). Columns: **Payment date**, **Contact**, **Program**, **Offering**, **Payment type** (registration, program fee, late fee, lunch fee, etc.), **Amount**, **Payment method**, **Status** (Succeeded / Failed / Refunded / Voided). Status column has a filter icon. **Failed** is a declined card/payment-method charge, not a void. **Voided** is its own status and is hidden by default until Status is filtered to Voided or All statuses. Donations rows show type Donation and blank program/offering (hidden unless Program Status is All). Legacy `/reports`, `/settings/reports`, and `?tab=failed|more` redirect here. Key files: `components/reports/org-reports-client.tsx`, `lib/reports/org-payment-transactions.ts`, `lib/programs/program-payment-transactions.ts`, `lib/programs/payment-transaction-display.ts`.

**Program → Offering attributes migration (July 2026):** Program = identity/defaults; Offering = operational attributes. **S1–S6 in repo:** run **`176`–`179`**. Audience is **adult/youth only**. Catalog capacity = sum of limited offerings (Unlimited when none limited). Obsolete program capacity/eligibility columns retained for dual-read (drop later). Plan: [`docs/programs-offering-attributes-migration.md`](./programs-offering-attributes-migration.md).

**Program registration pipeline (July 2026):** Implementation started. Run **`scripts/182_program_registration_applications.sql`**. Customer **Apply** (`/customer/programs/[id]/apply`) with Returning vs New — **everyone** stays pending until department evaluation (no auto-approve) when `application_required` is true. Offerings can opt into **open enrollment** (`application_required = false`): Register & pay with no Apply/Approve — set on Add program or Registration settings. SQL **`194`**. Seasonal camps default to open enrollment. Department workspace **Applications** tab: New/Returning column, per-row and **batch approve**. Reports: **Registrations** + **Payment transactions**. Still pending: approve-other-offering UI, waitlist-on-full + offer deadline, gate Register on approval when required, FA-after-approval. Design: [`docs/programs-registration-pipeline-design.md`](./programs-registration-pipeline-design.md).

**My Classes roster (July 2026):** Personal-portal teachers (assigned staff who are not org members) need **`scripts/183_assigned_staff_offering_roster_rls.sql`** so `/my-classes/[offeringId]` can load the offering roster. Page hardened to avoid server crashes when attendance/roster RLS or columns are missing.

**Staff labels Program vs Offering (August 2026):** UI copy only — DB unchanged (`programs` = program container, `program_offerings` = sellable class). Staff see **Program** / **Programs** for catalog rows and **Offering** / **Offerings** for sellable classes (renamed from Year/Season). Department workspace tabs: **Offerings** (`?tab=programs`), **Registrations** (`?tab=students`). Shared helpers: `lib/programs/program-display-labels.ts`. Sidebar module name remains **Programs**.

**Deferred — consistent naming (do not start without a dedicated migration plan):**  
1. **Programs schema:** Rename DB to match the mental model that also fits camps — container `seasons`, sellable class `programs` (today’s `programs` → `seasons`, `program_offerings` → `programs`; FKs `season_id` / `program_id`). Routes/code follow in the same effort. Deferred to avoid breaking enrollments, billing, RLS, and imports.  
2. **Workforce routes:** Administration is a Programs / Event Management capability (not a subscription SKU and not core). Sidebar people lists live under Administration when that capability is on; module slug and paths remain `workforce` / `/workforce/*`. Align slug, routes, and folder names when safe (same class of rename as above — high blast radius).  
3. **Donations → Fund Development:** Sidebar/chrome label is **Fund Development** (`lib/donations/fund-development-module-label.ts`); module slug and routes remain `donations` / `/donations/*` until a dedicated DB + path rename.

**Programs → Financial Assistance tabs (July 2026 / August 2026):** Canonical hub is **Finance → Financial Assistance** (`/finance/financial-assistance`): Overview, Submissions, Templates, **Reports** (staff FA awards: participant, year/season, program, original fee, assisted fee, plan; **Remove** restores original fee and supersedes the award). Enrollment payment rollups live under program **Finance → Payment Summary** (org-wide **Reports → Payment Summary**; not FA). Legacy FA **Payment Plans** tab redirects to `/programs/reports/tuition-plans`. Legacy `/programs/financial-assistance` and `?tab=financial-assistance` redirect appropriately. Awards stored in `program_enrollment_fa_awards` when staff use Mark financial assistance — run **`scripts/185_program_enrollment_fa_awards.sql`** (includes note backfill). Opening Reports imports past FA from notes/charge lines only for enrollments with **no** award row yet (so Remove is not re-imported). Contact profile Program enrollments + Financial show original fee and FA plan. Key files: `fa-awards.ts`, `programs-fa-report-panels.tsx`, `payment-summary-report.ts`.

**Offering manage → overview + edit dialog (August 2026 / September 2026):** Offering route is an **overview** (header breadcrumb: Departments › department › **program name** › **Offerings** › offering name; last segment not clickable; parents link to department overview, program overview, and year Offerings list), clickable name + status, year · department subtitle, 3 StatCards: Primary instructor / Schedule / Enrollment, enrolled student names). **Session enrollment:** Weeks listed with live headcounts from `program_registration_session_access`; Camp 1 (Weeks 1–4) / Camp 2 (Weeks 5–8) unique-kid rollups when those date windows apply; click a week (`?session=`) for that session’s roster. **Capacity:** offering capacity is **per session** when weeks exist (Enrollment hint “Up to N per session”; week rows show enrolled/N). Registration cannot add a kid to a week that is already full — run **`scripts/244_session_capacity_per_offering.sql`**. **Full-camp priority:** staff toggle **Accept selected weeks** (`selected_sessions_open`, SQL **`245`**). Off = only complete Camp 1 and/or Camp 2 packages enroll; selected/partial weeks waitlist. On = selected weeks may enroll and waitlist auto-promotes FIFO when all preferred weeks still have seats. **`245` patches `promote_waitlist`:** no early program-capacity block (per-session via grant); resolve offering from waitlist `offering_id` then default. Edit opens in `OfferingEditDialog` using the same basics form as Add (`OfferingBasicsForm`: **Type** Academic Year / Seasonal on top, then Name, Delivery, **Facility / space** when in-person or hybrid, Status, dates, instructor, gender/ages, capacity) plus foldable **Advanced Settings**. Changing Delivery to **Online** when a room is assigned shows **Release this space?** — Save then clears `program_schedule_items.venue_id` / `location` and those times leave the Facilities calendar. Online classes are not expanded onto the calendar even if a leftover room remains. Changing Type on edit updates `programs.program_kind`. **Questions:** Add question opens a dialog (prompt, answer type text box / text area / drop-down; drop-down values comma-separated). Run **`scripts/239_registration_question_select_options.sql`** for `select` type + `options`. **Pricing:** Fees keep Amount; when any fee **Recurrence** is **Monthly**, a **Payment Options** section appears under Fees (above Billing Schedule / Discounts) with checkboxes for **Pay in Full** (`$X at registration`) and **2 Semester Payments** (`$X/2 × 2`) — not month-by-month. One-time fees hide Payment Options. Choices persist on the fee plan notes marker + plan type when saving. **Billing Schedule** (monthly pricing): summary of billing day (from program start date), first/last billing date, duration, plus month checkboxes (4 per row; uncheck to skip e.g. Ramadan). Late enrollments bill from join month through last billing date only; skipped months are never charged. Run **`scripts/238_offering_billing_calendar_summary.sql`**. Dialog Save persists basics plus any opened Advanced handlers (staff, schedule, registration, pricing) and stays on overview (`router.refresh()`). Deep link `?edit=1` auto-opens the dialog. Preview / Share / Delete live on the Offerings list ⋯ menu; Delete also in the edit dialog footer. Key files: `offering-manage-client.tsx`, `offering-edit-dialog.tsx`, `offering-session-enrollment.ts`, `session-package-priority.ts`, `selected-sessions-priority-actions.ts`, `offering-registration-questions-editor.tsx`, `offering-simple-pricing-editor.tsx`, `offering-pricing-mapper.ts`, `program-billing-schedule-view.tsx`, `program-billing-utils.ts`, `offering-simple-schedule-form.tsx`, `program-sessions-editor.tsx`, `program-schedule-actions.ts` (`setOfferingScheduleFacility`).

**Move students between offerings (August 2026):** Program **Registrations** roster uses an **Offering** drop-down (current class name on the trigger; menu shows name · instructor · headcount so duplicate class names can be told apart). Offering overview Enrolled students still has **Move** and the destination dialog. Both keep the same enrollment (payments, FA awards, notes, history). Does not cancel and recreate. Same year/season only. Blocks archived destinations, limited offerings that are full, cancelled/withdrawn/transferred/expired enrollments, and a student already actively enrolled on the destination. Closed offerings are allowed. Session week access is cleared (not remapped); historical attendance stays on the old offering; tuition is not requoted. Not shown on the session-week roster. Requires `programs.manage` or department-head manage. Key files: `move-enrollment-offering-actions.ts`, `move-enrollment-offering-dialog.tsx`, `department-participants-panel.tsx`, `offering-manage-client.tsx`.

**Programs list row actions (August 2026):** Department **Offerings** table (`ProgramOfferingsListPanel`) — row click opens overview; **name** opens overview with `?edit=1` (edit dialog). **Drag handle** reorders offerings (persists `program_offerings.sort_order` via `reorderProgramOfferings`; run SQL **`243`**). Row **⋯** menu: Preview page, Share link, **Duplicate** (name dialog; copies options/pricing/sessions/billing via `duplicateProgramOffering`), **Cancel offering** (dialog: unenrolls students, optional refund of money received, writes off remaining balances, removes waitlist, sets `status=cancelled`, releases the class space; run SQL **`283`**), Delete (blocked when enrolled). After duplicate/delete/reorder/cancel, parent `DepartmentProgramsPanel` silently refetches via `onOfferingsChanged` (list is client state; `router.refresh` alone does not update it). Columns: Offering, Delivery, **Program Fee**, **Primary Instructor** (filter icon; All / No instructor / each teacher), **Days**, **Times**, Enrollment, **Offering Status** (filter icon; default **Active**, plus Cancelled and All). Fee type label **Program Fee** (DB `component_type` remains `tuition`) via `FEE_TYPE_LABELS` / `FEE_COMPONENT_TYPE_LABELS`. Key files: `program-offerings-list-panel.tsx`, `department-programs-panel.tsx`, `department-programs.ts`, `program-offering-actions.ts` (`cancelProgramOffering`). Cancelled offerings stay on the staff list but are hidden from family catalog/register/apply and cannot be a Move destination.`, `lib/programs/program-offering-actions.ts`, `lib/programs/program-offering-duplicate-actions.ts`, `lib/programs/offering-pricing-simple-types.ts`.

**Add Offering dialog fields (August 2026):** Shared `OfferingBasicsForm` with Edit — Type (Academic Year / Seasonal), Name, Delivery, start/end + enrollment dates (default from year), primary instructor, gender, min/max age, capacity, optional one-time tuition fee, and open-enrollment toggle. Instructor picker lists **employees of the department** (`staff.department_id`). **Edit Save always writes the primary instructor** via `setOfferingPrimaryInstructor` (updates/reactivates the offering-level `program_staff_assignments` row; department `staff` rows are eligible even without an Employee contact role). The edit form no longer resets mid-edit when staff options finish loading. Key files: `offering-basics-form.tsx`, `program-offerings-list-panel.tsx`, `offering-edit-dialog.tsx`, `program-staff-assignment-actions.ts`, `program-staff-assignment-queries.ts`.

**Primary instructor uniqueness (August 2026):** Some QIL offerings had several active `primary_instructor` rows (approved-roster import added teachers without deactivating the previous one). The Offerings list showed the newest name; the offering overview showed the oldest — Recitation Improvement 17/20 listed Fadia Salameh but opened as Amneh Ismail. Cleanup keeps the newest offering-level primary and deactivates extras. Unique index `program_staff_assignments_one_offering_primary` (SQL **`278`**) enforces one active offering-level primary. List, overview, and Move picker share `pickPrimaryInstructorAssignment`. Run **`scripts/278_one_primary_instructor_per_offering.sql`**.

**Enrollment Window & Eligibility layout (July 2026):** Offering Settings (merged former Enrollment tab) uses horizontal card rows — **Enrollment Window & Type** (multi-select checkboxes for Entire Program / Selected Sessions / Single Session; opens/closes dates; live Open/Closed status badge; waitlist switch) and **Eligibility** (audience, min/max age, gender). Drop-in is not offered in this UI (saving clears it). Waitlist toggle lives in the enrollment card; optional waitlist capacity stays under Capacity when waitlist is on. Key files: `offering-enrollment-window-card.tsx`, `offering-eligibility-card.tsx`, `offering-registration-panel.tsx`.

**Programs flexibility contract (July 2026):** F1–F6 complete + **F7 polish** (dept inherit create, customer effective dates, `?tab=` deep links, admin class attendance view). Run **`180`–`181`**. Contract: [`docs/programs-flexibility-contract.md`](./programs-flexibility-contract.md).

**Department Expenses tab (July 2026):** Programs → Reports **Expenses** moved to department workspace as **Expenses** (`?tab=expenses`), next to Payroll. Filters `program_expenses` by department. Key file: `department-expenses-panel.tsx`.

**Contact Financial transactions (July 2026):** All Transactions drops the Module column (Type remains). Status values are **Succeeded** / **Failed** / **Refunded** (program payments use Succeeded). Enrollment activity is excluded — only payment rows appear. Program payment dates come from `program_charge_schedule`. Every transaction row has actions: **Refund**, **Download Receipt**, **Email Receipt**; donations also get **Link to Pledge**. Key files: `contact-financial-panel.tsx`, `contact-transaction-row-actions.tsx`, `program-payment-refund-actions.ts`.

**Department operating payments / Financial Summary (July 2026):** Replaces Google Sheets trackers for departments like Qur’an Institute for Ladies. **Department tabs:** Programs, Events, Group giving, **Financial** (sticky combined KPI row, then sub-tabs Employees, Payroll, Expenses, Financial Summary — separate from Group giving); year workspace keeps Registrations. **Enrollments:** enrollment list (student, year/season, course, teacher, parent/guardian) with filters, cancelled/withdrawn toggle, Export CSV — no payment columns. **Schedule** lives on **Program Workspace** (`/programs/[id]?tab=schedule`): **Class times** (visual **Week Board** of recurring offering times + instructor/space, optional **List** table, plus session/term list; CTAs for Facilities availability and Master Calendar) and **Activity planner** (Schedule Builder for `schedule_activities`, locked to that program). **Payroll:** teachers and childcare providers; log hours; create pay period for all; approve; department heads can **Edit** hours/amount and **Delete** pay lines (including approved). **Expenses:** program expense rows for the department (moved from Programs → Reports). **Financial Summary:** custom start/end periods plus a simple **By month** table (student payments, payroll, profit per calendar month); revenue from Programs billing (no student payment detail UI); approved payroll expenses. URLs: `?tab=financial` (default Payroll), `?tab=financial&section=employees|expenses|budget`; leftover `?tab=employees` opens Financial → Employees; legacy `?tab=payroll|expenses|budget` still resolve. SQL: `169`–`173`. Key files: `department-group-workspace-client.tsx`, `department-expenses-panel.tsx`, `department-programs-panel.tsx`, `program-catalog-view.tsx`.

**Finance / Payroll (July 2026):** Org payroll queue is **Finance → Payroll** (`/finance/payroll`). Department heads still approve pay on department Financial → Payroll; approved lines appear as **Ready to pay**. Staff with `finance.manage` can **Mark paid** (status `paid` + `paid_at`). Childcare providers show a Childcare badge. Run **`scripts/187_finance_module_and_payroll_paid.sql`** and **`scripts/192_finance_module_sidebar_restore.sql`**. Event childcare hours: (1) Event Management → event → Childcare → **Log provider hours** (department from the event), or (2) Reports → Childcare Registrations → **Log hours** on a session card (standalone sessions require a department picker). Writes `department_staff_hour_logs.childcare_event_id`; run **`scripts/188_hour_logs_childcare_event.sql`**. Queue shows event names. Legacy `/workforce?tab=payroll` redirects to Finance Payroll. Key files: `lib/finance/org-payroll-queue.ts`, `lib/child-care/childcare-event-hours.ts`, `components/finance/finance-payroll-queue-panel.tsx`, `components/child-care/childcare-registrations-client.tsx`.

**Late program payments / academic year (July 2026):** One-time QIL fix: `node scripts/fix-qil-late-payment-dates.mjs --execute` moves schedule `paid_at`/`due_date` after **2026-04-30** to **2026-04-15**. Going forward, Financial Summary attributes installment months with `due_date` **clamped into the year/season** (`lib/programs/program-year-attribution.ts`); Receive payment keeps cash `paid_at` as now but clamps `due_date` into the program window so late receipts still count.

**QIL teacher payroll import (July 2026):** CSV `QIL-Teacher_Payments_2526.csv` (Sept 2025–April 2026) → `department_staff_pay_entries` as **approved** for Quran Institute for Ladies. Updates staff `pay_basis` / rates (Fadia monthly; others hourly $20). Script: `node scripts/import-qil-teacher-payroll.mjs` (dry-run) / `--execute`. Name aliases for spelling variants. Reports under `scripts/reports/qil-teacher-payroll-*.json`.

**Department Head / Director (July 2026 / August 2026 / September 2026):** Mark an employee **Department Head (Director)** on their department Employment details sheet (requires a department). Run **`scripts/186_staff_department_head.sql`**. Their contact profile shows a **Department workspace** card (like teacher **Program assignments** → Manage) with **Open workspace** → `/workforce/departments/[id]` (all tabs). Access is scoped via `canViewDepartment` / `canManageDepartment` (`lib/departments/department-access.ts`). Heads **edit and do everything** for that department only: payroll, employees, settings, events (create/edit from the department Events tab / Facilities calendar with the department locked), and that department’s programs, offerings, registrations, payments, schedule, and staff assignments. Org-wide Programs lists, Finance (`/finance/transactions`, `/finance/payroll`), and the Departments list stay admin-only — heads without `programs.view` are sent to **My department**. Program workspace access uses `canAccessProgram` / `canManageProgram` (`lib/programs/program-access.ts`), which also includes **Program Lead** for that year/season. Event workspace access uses `canViewInternalEvent` / `canManageInternalEvent` (`lib/events/event-access.ts`). Key UI: `department-employee-profile-sheet.tsx`, `contact-department-workspace-panel.tsx`, `contact-employee-panel.tsx`.

**Department-scoped access (July 2026 / August 2026):** Department workspace mutations/views with a known `departmentId` use `canViewDepartment` / `canManageDepartment` from `lib/departments/department-access.ts` (org `staff.view`/`staff.manage` **or** active Department Head for that department). Applies to payroll, budget periods, babysitting, year programs (`canManageDepartment` **or** `programs.manage`), department staff assign/update, Directory search when adding employees (`searchContactsForHrPickerAction`), and giving-group link helpers. Creating/deleting departments on the org list remains org-wide `staff.view`/`staff.manage`. Heads cannot create or delete departments. SQL for head flag: `186`.

**Horizon Community Foundation demo seed (August 2026):** `node scripts/seed-horizon-community-foundation-demo.mjs --execute` loads fake Directory + Fund Development data for that org only (10 people, 1 org donor, 2 campaigns, 6 donors, pledges/payments, ask levels, prospects, wishlist, 3 sponsorship packages + 4 sponsors on Annual Community Impact 2026), plus **Youth Programs** and **Community Engagement** departments, academic **Horizon Scholars 2026–27** (Fall Tutoring Circle + Spring STEM Lab), seasonal **Summer Adventure Camp** and **Winter Break Camp**, and events **Horizon Volunteer Day** + **Family Welcome Night**. Names are mixed (American, Indian, Latino, African, Korean; one Arabic). Marker `HORIZON_DEMO_SEED_V1`. Reset: `--clean --execute`. Programs/events only (leaves donations in place): `--programs --execute`. Packages/sponsors only (leaves pledges and payments in place): `--sponsorships-only --execute` (Presenting $10k / Community Partner $5k / Table Host $2.5k; Lakeside paid, Whitaker partial, Alvarez unpaid, Grace mixed cash + in-kind). Cash sponsorship commitments add to Overview **Committed**; they do not change **Collected**. Does not touch MAS Dallas. Staff header user menu shows **Admin** on this org instead of the signed-in email username. If MAS Dallas department names still appear on Horizon, run **`scripts/276_restore_department_organization_ids.sql`** in Supabase (preview SELECT, then UPDATE). **Applied August 2026:** MAS Dallas departments (Center, Education, Quran Institute for Ladies, Recreational Camps, Rising Star Academy, Swimming, Tarbiya, Youth) were restored from Horizon back to org `e057e00a-e4e3-4adf-9af5-f465db1894be`. The list page only queries the selected org, so MAS Dallas showed “No departments yet” until this restore.

**Settings → Users list fix (June 2026 / August 2026):** `/settings/users` loads **staff** members via `fetchOrganizationUsersForSettings()` (service role + `settings.users.view` + `staffOnly`). Customer-portal logins (`organization_members.role = viewer`, created on join/rental/instructor portal access) stay in Directory as contacts and do **not** appear here. The client does not call that action on mount (that pattern made Next.js refresh the route forever). Row menu supports **Change Role**, **Edit Profile** (name + login email), **Send Reset Email** (Supabase recovery link to `/auth/confirm`), and **Delete** (removes org membership; blocks self-delete and last Super Admin). Actions require org system admin or `settings.users.manage`; audit log entries: `member.profile_updated`, `member.password_reset_sent`, `member.removed`. Key file: `lib/organizations/organization-users-actions.ts`.

**Work emails / assigned Directory person (August 2026 / September 2026):** Organization-owned mailboxes (for example `finance@masdfw.org`) are staff logins, not a second personal email. Personal email stays on `contacts.email` and is used for My Account. Assign a Users row to one Directory person (`organization_members.assigned_contact_id`); reassign by changing the person — do not create a second contact or a second Users row for the same address. The department employee sheet has a **typed work email** field (not a Users drop-down): Save assigns an existing login, or invites a new Admin staff login and assigns it. When someone leaves, mark the employee inactive or remove them from the department (that unassigns the work email) and keep the Directory contact plus personal login. Staff Tools: a work login uses membership + the assigned person; a personal login whose contact already has a work email assigned does **not** get Staff Tools from the employee role (membership admin on the personal login is unchanged). Settings → Users invite may still assign a Directory person. Run **`scripts/288_organization_member_assigned_contact.sql`**. Key files: `lib/organizations/work-email-assignment.ts` (`setContactWorkEmailAction`), `lib/organizations/work-email-lookups.ts`, Users `Assigned to` column, employee drawer personal vs work email. Audit: `member.work_email_assigned`.

**Settings → Links (August 2026):** Customer join and public catalog/calendar URLs moved from Users to **Settings → Links** (`/settings/links`). Users is staff accounts only. Key: `organization-join-link-card.tsx`, `app/(dashboard)/settings/links/page.tsx`.

**Contacts add form (June 2026):** Add Contact no longer requires affiliations at create time; donor and other tags sync from activity or can be set on the contact profile.

**Merge duplicate donor contacts (June 2026):** When the same entity was imported twice (e.g. `MSAADA` and `MSAADA Educational Foundation`), merge into one canonical contact. **Individuals only** in the UI — groups and organizations cannot be merged (UI hidden; server rejects). **CLI** supports organizations and groups (moves `contact_group_members` before deleting the source group). **UI:** contact profile **Merge duplicate** (keep this record, search for the duplicate) or list row **⋯ → Merge into another contact** (remove this row, search for the record to keep). Preview shows payments/pledges moved before confirm. Requires `contacts.manage`; merge actions use the service-role client after that gate so payment/pledge counts and relinks work without separate `donations.view`. **CLI:** `node scripts/merge-donor-contacts.mjs` (`--search`, `--target-id`, `--source-id`, `--rename`, `--execute`). Logic: `lib/contacts/contact-merge.ts`, `lib/contacts/contact-merge-actions.ts`, `components/contacts/contact-merge-dialog.tsx`. Keeps the **target** contact’s name unless `--rename` is set; reassigns pledges/payments/donor rows, notes, roles; syncs all linked payment `sender_name` values to the canonical contact name; deletes source; syncs affiliations. **All Payments** list displays the linked contact/donor name (not stale import `sender_name`).

**Donor affiliation (November 2026):** A linked donor record (pledge or gift) or a non-voided payment adds the Donor role, so Directory → Donors matches Fund Development → Donors for people who have a contact. Script `315_donor_role_from_donor_record.sql` backfills existing donor rows. Profile open only ensures that tag. The full affiliation RPC still runs when a gift, pledge, or other activity is saved. Directory → Donors uses `search_donor_giving_contact_ids` (`129`, `130`, **`316`**) and includes a linked donor record, including a pledge with no payment yet. **Orphan donors** (missing or stale `contact_id`) are excluded from People until linked — repair: `node scripts/link-orphan-donors-to-contacts.mjs --execute` (creates/matches contacts, merges duplicate donor rows, backfills payment `contact_id`), then `node scripts/sync-donor-affiliations.mjs --execute`. Key files: `lib/contacts/contact-list-actions.ts`, `scripts/link-orphan-donors-to-contacts.mjs`.

**Contacts search fix (June 2026):** Contact list search no longer references `primary_contact_name` when that column is absent in the database — fixes production search errors after bulk import.

**Contact profile homepage (July 2026; updated August 2026):** Sticky header with **blue clickable contact name** (opens edit dialog: Contact Information + Family + gated Delete) and **Merge duplicate** beside badges. Tabs **Overview** | **Financial** | **Activity**. **Overview** puts Total payments received, Outstanding Balance, and Last Payment on one row. Last Payment shows no date when nothing has been received. Financial by Module, Recent Transactions, and Financial Summary sit on the next row. Recent Transactions is Date, Type, Amount, and Status. **View all transactions** opens Financial on **All transactions**. **Activity** = Related Activity tiles (contact-related modules), participation/workforce panels, and the full timeline. Key files: `components/contacts/contact-profile-client.tsx`, `contact-profile-header.tsx`, `contact-profile-financial-summary-card.tsx`, `contact-financial-panel.tsx`.

**Contact profile module gating (June 2026):** Contact detail panels respect org-enabled modules from `/api/organizations/sidebar-modules` — e.g. MAS Dallas (donations-only) omits venue rentals and participation/workforce/applications surfaces under Activity (those panels appear under Activity only when the contact has relevant activity and the module is enabled). Key files: `lib/contacts/contact-profile-module-access.ts`, `components/contacts/contact-profile-client.tsx`.

**Contact profile admin parity (June 2026 / September 2026):** Staff contact profile **Overview** mirrors the customer portal profile: editable address, bio/notes, date of birth, gender, and family members (add/remove). Customer **Profile → Family** closes the Add Family Member window on the first Add Member click and rejects a second person with the same name, gender, birth date, and relationship (`This family member already exists.`). Creating a new family member on staff Overview creates a **person** only (no contact profile / no People list row). Profile name links appear only for members who already have a real contact profile (linked existing contact, or contact with email/phone/roles/payments/donor record); auto-created shell contacts are not linked in the UI. **Payment methods** (stored credit/debit cards on the contact profile) are the **Payment Methods** card on the **Financial** page, with **Add Card** (full card number and security code at entry; only last 4, expiration, and cardholder name persist). Customer portal **Profile → Payment Methods** uses the same `ContactPaymentMethodsPanel` and persists via `lib/customer/customer-payment-method-actions.ts` (loaded in `loadCustomerProfilePortalData`). Apply migration `138_contact_payment_methods.sql`. **Date of birth** is optional on staff contact edit and when staff add a family member (email and phone optional too); it remains required on customer signup and customer family-member add. Key files: `components/contacts/contact-basics-panel.tsx`, `components/contacts/contact-family-panel.tsx`, `components/contacts/contact-payment-methods-panel.tsx`, `lib/contacts/contact-payment-method-actions.ts`, `lib/contacts/contact-profile-admin-actions.ts`.

**Family giving / households (July 2026 / September 2026):** Donations remain on **individual contacts** only — no `family_id` on `payments`. New tables `families` + `family_members` (migration **`148`**) backfill from `person_relationships`; removing a member sets `end_date` (gifts stay on the contact). **Contacts → Families** list is a simple household directory (family name, primary contact name/email/phone/address, member count) — not donation-tied; click a **family** or **primary contact** to open the **primary contact** profile (canonical record). Legacy `/contacts/families/[id]` redirects there. Household name / head edit lives on the contact **Family** card. **Fund Development → Donors** is one giving list (Household Giving and Group Giving removed November 2026) (household RPC `donation_household_giving_report` / **`149`**, updated **`295`** so Household Giving lists only families with **two or more adult Directory contacts who each donated** in the selected period — one-parent program households stay on Directory → Families; group RPC `donation_group_giving_report` / **`166`**, sped up by **`268`** — only groups with gifts or attributions in the selected period). **Group Giving hang (August 2026):** Switching to Group Giving used `router.replace(?view=group)`, which refetched the reports layout and aborted the in-flight RPC, leaving the table on “Loading report…”. View changes now update the URL without a Next.js navigation; the load always clears loading in `finally`; report tabs and staff sidebar links use `prefetch={false}`. Run **`scripts/268_group_giving_report_page_join.sql`** so member/pledge columns are computed only for the current page. Tax receipts stay on the donating contact. Adding/removing family on a contact profile syncs `family_members` via `lib/contacts/family-sync.ts`. **Household management (July 2026):** Contact profile **Family** tab — **Link existing contact** joins a real contact into the household for giving rollups; create new member adds a **person** only (no contact profile / People row). Name links only when the member already has a real contact profile (not an auto-created shell). Banner links to household giving page. **Remove member** ends household membership only — the contact and all donations stay on their individual record (divorce / separation). **Household settings** on `/contacts/families/[id]` — edit household name, change primary contact / head, and remove members from the Members table (`lib/contacts/family-management-actions.ts`, `components/contacts/family-settings-panel.tsx`, `components/contacts/family-members-panel.tsx`). Linking ends the member's prior solo household when they were the only active member. Key files: `lib/contacts/family-giving-data.ts`, `lib/contacts/family-actions.ts`, `components/contacts/family-giving-detail.tsx`, `components/contacts/contact-family-panel.tsx`.

**Automatic roles (June 2026, Settings list removed November 2026):** Roles such as Donor, Member, and Volunteer are assigned from activity when that module is subscribed. Directory → Settings no longer lists them. Saved on/off choices in `organization_affiliation_settings` still apply and are enforced by `sync_contact_affiliations` (migration `115`). When an organization has never changed a role, the default follows its subscribed modules. Files: `lib/contacts/contact-affiliation-settings.ts`, `scripts/115_organization_affiliation_settings.sql`.

**Contacts profile edit (June 2026):** Contacts list **View & edit profile** (and row click) opens `/contacts/[id]?edit=1` with the Contact information form in edit mode. Profile header includes **Edit contact**; record type and primary contact are editable on save. Files: `components/contacts/contact-profile-client.tsx`, `components/contacts/contact-basics-panel.tsx`, `lib/contacts/contact-profile-path.ts`.

**Donation contact picker (June 2026):** Add Pledge and Record Payment search **org contacts** (name, email, phone), not only existing `donors` rows. On save, `ensureDonorExtensionForContact` creates the donor extension when needed. Add Pledge shows an **Add contact** button when search returns no matches; quick-add dialog supports **Person / Organization**, primary contact name for organizations, and auto-suggests Organization when the name looks like a company (LLC, Inc, etc.). Donor affiliation syncs when the donor record is saved, including a pledge, and on a non-voided payment. Key files: `lib/donations/donation-list-actions.ts`, `components/contacts/quick-add-contact-dialog.tsx`.

**Pledge reassignment (June 2026):** **Pledge Details** on **Campaigns → Pledges** (`/donations/campaigns/pledges`) and contact profile **Financial → Pledges** includes an **Assigned to** picker (person, organization, or group). Saving reassigns the pledge to the selected contact’s donor record and moves linked **payments** and **pledge reminders** with it; affiliation sync runs on both old and new contacts. Use this to move historical pledges from an individual to a group (e.g. Quran Institute). Key files: `lib/donations/pledge-admin-actions.ts` (`updatePledgeAction`, `reassignPledgeContact`), `components/donations/pledge-contact-picker.tsx`, `components/donations/pledge-details-dialog.tsx`.

**Contact Financial → cross-module summary (June 2026 / layout July 2026 / September 2026):** Contact profile **Financial** tab is the money hub (not a second ledger). Profile tabs stay **Overview | Financial | Activity** — product modules are not extra profile tabs. **Overview** keeps the three payment cards, then Financial by Module, Recent Transactions, and Financial Summary on one row. Last Payment uses a received payment only. Recent Transactions omits Description. **Financial** inner navigation follows the tenant subscription: a **programs-only** org flattens to **Charges | Payments | Refunds** (no Recurring gifts, Pledges, giving Statements, or Membership). A **donations-only** org flattens to **All transactions | Recurring | Pledges | Refunds**. Overview **View all transactions** opens that first tab (`?tab=financial&detail=transactions`) instead of a slide-over. Payment Methods is the card on the right, not a tab. When two or more billing modules are on, Financial shows **All** plus **Fund Development / Programs / Venue Rentals / Vendor Hub / Membership** (only subscribed modules). **All** is the shared ledger (**All transactions**, refunds, payment methods). Fund Development holds the payment list, recurring gifts, pledges, and giving statements. Programs holds open charges and program payments. Mixed orgs still default a programs-only contact into **Programs** instead of empty Pledges. `?tab=financial&module=programs` (or `fund-development`, `venue-rentals`, `vendor-hub`, `membership`, `all`) deep-links the inner section. Recurring on this tab is donation recurring plans, not program tuition. The empty Invoices placeholder was removed. Right-rail Statements appear only on Fund Development. Membership is a Financial inner section when that module is on, not a permanent rail card. Open Balances still lists unpaid pledges, venue rental lines, and program fee balances. Transactions show actual payments (no pledges) with Refund / Download / Email Receipt; **Link to Pledge** only when Fund Development is subscribed. Donation **Recurring** still uses donor-scoped plan actions (Edit, Change Card, Receive Payment, Pause/Resume, Cancel, New Plan). **Pledges** use `DonorPledgesTab`. Payment methods stay shared (staff Financial + customer Profile). Key files: `components/contacts/contact-financial-panel.tsx`, `lib/contacts/contact-financial-nav.ts`, `lib/contacts/contact-financial-actions.ts`. **Contact profile navigation (July 2026):** Breadcrumbs handle return paths (e.g. **Dashboard > Contacts > People**); the redundant profile back button was removed. `returnTo` query param and session-tracked paths still apply for **Open full profile** links and post-delete redirects. Key files: `components/contacts/contact-profile-client.tsx`, `lib/navigation/return-to.ts`.

**Contact Financial → Pledges + reminders (June 2026 / July 2026 / August 2026):** Contact profile **Pledges** section uses `DonorPledgesTab`. Row click (and **Add Pledge**) opens the canonical **Pledge Details** window so actions stay in sync with campaign and global pledge pages.

**Payment import & match (June 2026 — unified flow):** Under **Payments** → **Import** (`/donations/payments/import`; Upload + History sub-tabs) and **Match Payments** (`/donations/payments/match`). Upload CSV → payments are created immediately in the match queue (`pending_review`) in **100-row server chunks**. **Auto-match after import** is on by default: high-confidence contact matches (≥85%, email/phone/exact name) link automatically; **name-only imports with no ≥85% match auto-create a new contact** from the payment sender name (no email/phone on the row). Weak partial matches (e.g. shared “Dr.”) are not shown as suggestions. Remainder with email/phone but no match stays for manual review. **Auto-allocate to best pledge** (default on with auto-match) uses `lib/donations/payment-pledge-allocation.ts`: prefers **lump-sum** (`one_time`) open pledges over **installment** schedules (`monthly`, `quarterly`, `yearly`); skips installment pledges when donor has an active `recurring_donation_plans` row and a lump-sum pledge exists; leaves payment **unallocated** when two pledges tie on top balance. Bulk auto-match and **Quick Apply** share the same picker. Migrations `116`–`118`. Key files: `components/donations/payment-import-match-workspace.tsx`, `lib/donations/payment-import-match-actions.ts`, `lib/donations/payment-contact-matching.ts`, `lib/donations/payment-pledge-allocation.ts`. Legacy `/donations/import` and `/donations/reconcile` redirect to the new Payments routes.

**Payment reconcile matching (June 2026):** Superseded by unified Import & Match flow above. Legacy `/donations/reconcile` redirects to `/donations/payments/match`.

**Campaign progress gauge (June 2026 / October 2026):** Speedometer-style fundraising gauge on `/donations/campaigns` (card grid for campaigns with goals) and campaign detail Overview (right of **Overview metrics**, no heading). Red/orange/green arc, needle, and total raised; supports exceeding 100% of goal. On the campaign Overview the needle tracks **total raised** (money collected plus open pledge balances) against `campaigns.goal_amount`. Component: `components/donations/campaign-progress-gauge.tsx`.

**Campaign source breakdown (June 2026):** Campaign detail (`/donations/campaigns/[id]`) shows fundraising metrics in a **colorful table** plus the goal gauge on the right, top-aligned with **Overview metrics**. The table always starts with **Campaign Goal**, **Total Raised**, **Total Collected**, **Outstanding**, **Donors**, and **Largest Gift**, then the source rows (Cash, Checks, ACH, Square, One-Time, Recurring, Ticket Sales, Other, Pledges). Intuit payments are included in **Other**. Click any row except **Campaign Goal** to see the gifts or pledges behind that number, including the donor name, method, date, and amount. That list opens wide enough to show those columns without a horizontal scroll. **Outstanding** lists the donor and open balance only. Source rows (Cash, Checks, ACH, Square, One-Time, Recurring, Ticket Sales, Other) appear only when that source has a balance. The six headline rows stay put. There is no Customize control. `campaigns.overview_metric_keys` (migration `134`) is unused by the overview. **October 2026:** the **Outstanding Pledges** table and the **Campaign Groups** rollup are no longer on Overview. Open pledges are on the **Pledges** tab. Group totals are on the **Groups** tab. **Donors** opens Fund Development → Donors filtered to this campaign (`/donations/reports/donors?campaignId=`). Logic: `computeCampaignSourceBreakdown` in `lib/donations/campaign-analytics.ts`; metric config: `lib/donations/campaign-overview-metrics.ts`; UI: `campaign-source-breakdown-cards.tsx` (`CampaignOverviewMetricsTable`).

**Campaign workspace + phases (August 2026 — Phase A / September 2026 / October 2026):** Opening a campaign is a tabbed workspace (`?tab=`): **Overview**, **Event**, **Prospects**, **Pledges**, **Donations**, **All Transactions**, **Groups**, **Wishlist**. **All Transactions** (`?tab=transactions`) lists every campaign payment and labels the type **One-time donation**, **Recurring donation**, or **Pledge**. Pinned KPI cards show **Stripe**, **Zelle**, and **Square** totals (amount and payment count, including pledge payments; voided and fully refunded rows are left out). Clicking a card filters the list to that method; click it again to clear. The **Payment Method** column filters to those same methods, and the **Pledge** column filters to pledge payments or payments that are not on a pledge. **Pledges** is the same ledger as Fund Development → Pledges (filters, export, add), locked to this campaign, without a Campaign column. Filtered tables show **Clear** on the right of the column headers. It restores that table’s starting filters. Its three KPI cards ignore the table status filter and cover every non-cancelled pledge on the campaign: **Total Pledged** (amount and pledge count), **Collected** (payments applied to those pledges, and how many are paid in full), and **Remaining** (open balance and open pledge count). The staff breadcrumb appends the campaign name after Campaigns. The campaign title and workspace tabs stay fixed under the staff header. Column headers stay put, and only the rows under them scroll. On **Overview**, those totals are the first rows of **Overview metrics** (Campaign Goal, Total Raised, Total Collected, Outstanding, Donors, Largest Gift), not separate KPI cards. **Campaign report** on that card downloads a PDF of the metrics on screen plus every open and fulfilled pledge (donor, email, phone, pledged, received, and outstanding). **Excel** downloads the same report as a workbook you can edit. Cancelled pledges are left out. **Prospects** is a single donation prospect table (no Strategy sub-nav). Pinned KPIs: prospects, total ask, overdue follow-ups, pledged. **Total raised** (every payment collected, plus open pledge balances), **Total collected** (every payment, including pledge payments, counted once), **Outstanding** (open pledge balances), **Donors** (one person once, whether they pledged, gave one-time, gave recurring, or paid by Zelle, Square, or Stripe), and **Largest gift** (the larger of the biggest pledge and the biggest payment, with no donor name) are the first rows under **Overview metrics**, after **Campaign Goal**. The goal gauge tracks **total raised** toward the campaign goal. Each campaign has **one goal** (`campaigns.goal_amount`) — Goal Breakdown / campaign phases are no longer used. Existing phase rows can be cleared with `scripts/270_disable_campaign_goal_phases.sql` (table/columns kept unused). Donations filters the existing ledger by campaign (no duplicate financial records). **Donations** is the same paginated list as Fund Development → Donations, locked to this campaign. **Receive Payment** is on that list. **New Recurring Plan** and bulk entry stay on **All Transactions**. Click a pledge row to open **Pledge Details** in place. Donation and pledge dates display as calendar dates only (no time). Donation **Status** is **Allocated** when the payment is applied to a pledge, **Unallocated** when the donor still has an open campaign pledge that this payment has not been applied to, and **—** for standalone gifts with no pledge to allocate against (refunded/voided statuses still win). Opening a campaign loads **that campaign’s** pledges, payments, and recurring plans once on the server (`getCampaignDetailAction` → `fetchCampaignWorkspaceLedger`); it does not download the whole-org ledger. Key files: `campaign-workspace-paths.ts`, `campaign-overview-tab.tsx`, `campaign-fundraising-plan-tab.tsx`, `campaign-fundraising-plan-table.tsx`, `lib/donations/campaign-analytics.ts`. Migration `260_campaign_phases.sql` remains historical.

**Campaign Donations and the donations register (November 2026):** Fund Development → **Donations** (`/donations/payments/transactions`) and Campaign → **Donations** (`?tab=donations`) use the same list (`DonationPaymentsPanel`). On a campaign the list is locked to that campaign, so the Campaign column is hidden and **Receive Payment** writes that campaign. The list is every recorded payment: a one-time gift, a pledge payment, or a charge from a recurring plan. Columns are Date, Donor, Amount, Type, Method, Campaign (general page only), Pledge, Status, and Actions. Type is One-time donation, Pledge, or Recurring donation. The Type filter updates the KPI cards, the table, and CSV export for the selected date range. Fund and Receipt stay off this table; a receipt is still on the payment. **Pledge** opens that pledge. Recurring plans stay on **Donations → Recurring**. **All Transactions** (`?tab=transactions`) stays the campaign payment workspace: Stripe, Zelle, and Square totals, method and pledge filters, bulk entry, and in-place recurring-plan create. Key files: `components/donations/donation-payments-panel.tsx`, `components/donations/campaign-donations-tab.tsx`, `lib/donations/donation-list-actions.ts`.

**Staff load performance (September 2026):** `/api/organizations/sidebar-modules` counts Directory roles with the service-role client (org-scoped, after membership check) and caches the summary for 60 seconds (`fetchCachedDirectoryNavSummary`). Donation staff access loads the five donations permissions in one `role_permissions` query.

**Single campaign goal (August 2026 / October 2026):** Campaigns no longer split goals into phases. Create/edit has one **Goal** field. Overview lists that goal as the first row of **Overview metrics** (no Pre-Event / Event Day / Overall breakdown, and no separate Campaign Goal card). Strategy and Wishlist no longer assign a campaign phase.

**Campaign strategy ask levels (August 2026 — Phase B; retired September 2026):** The gift/ask chart (`campaign_ask_levels`, migration `261`) is no longer shown. Target # / Target Value / Gap planning is retired. Ask amount is typed per prospect on Prospects (`suggested_ask_amount`). Table/columns and `pledges.ask_level_id` remain unused by the UI.

**Campaign prospects (August 2026 — Phase C; simplified September 2026):** Campaign → **Prospects** (`?tab=prospects`) is a donation-only working list (`campaign_prospects.ask_type = donation`). **Add prospect** opens a popup to search the donor, type **Ask level**, type **Assigned to** (a name, not a Directory person/organization), set an optional next follow-up and notes, and add a **Contact log** entry, then **Save**. The contact log replaces the single Last contact date. Each entry stores the signed-in staff name, the time it was saved, and the notes for that contact (`campaign_prospect_activities.created_by_name`). The name comes from that person’s profile. On a new prospect, the note in the log is stamped when you click **Save**. On an existing prospect, **Log contact** adds another entry and leaves the window open. The table **Last contact** column shows the date of the latest entry. Assigned to is for an employee; with Administration off for Fund Development, any typed name saves. Later, when Administration is on, this field will search employees only and can add a missing employee. The table is read-only; click a row to open the same window to edit, remove, or **Record pledge** / **View pledge**. No stage or ask-type columns. Sponsorships are added on the event workspace **Sponsors** tab, not this table. Unique `(campaign_id, contact_id, ask_type)` remains. SQL **`299`** adds `assigned_to_name`. Key files: `campaign-fundraising-plan-tab.tsx`, `campaign-fundraising-plan-table.tsx`, `campaign-fundraising-plan-dialog.tsx`, `campaign-prospect-actions.ts`. Legacy `?tab=plan` / `?tab=strategy` / `section=prospects` redirect to `?tab=prospects`.

**Prospect → pledge conversion (August 2026 — Phase D):** **Record Pledge** in the Prospects window opens the canonical **Pledge Details** window and creates **one** `pledges` row with `campaign_id` and `campaign_prospect_id`. Typed ask amount (`suggested_ask_amount`) is preserved. `converted_pledge_id` is set. **View pledge** opens the same window. Action: `convertCampaignProspectToPledgeAction`. UI: `components/donations/pledge-details-dialog.tsx`.

**Prospect → sponsorship conversion (August 2026):** Staff create committed sponsors on the event workspace **Sponsors** tab (**Add Sponsor**). Creates one `campaign_sponsorships` row (contact, campaign, optional event/package, cash/in-kind/mixed, committed amount, status, payment status). Does **not** write a donation or pledge. Package benefits are copied onto `campaign_sponsorship_benefits` at create so later package edits do not change existing agreements. Permissions reuse `donations.prospects.manage`. Key files: `campaign-sponsorship-actions.ts`, `campaign-sponsors-tab.tsx`, `campaign-sponsorship-dialog.tsx`. SQL: `scripts/284_campaign_sponsorship_prospects.sql`, `scripts/285_campaign_sponsorship_packages.sql`.

**Campaign sponsorship packages (August 2026):** Packages live on the event workspace **Sponsors → Packages**. The campaign workspace no longer has a Sponsorship tab. Each package belongs to one campaign (`campaign_id` required; `event_id` optional). Staff define name, amount, description, status, display order, and structured benefits. Active packages appear on sponsorship prospect and create-sponsorship selectors and prefill suggested ask (override allowed). Duplicate copies package + benefits, not sponsors. Used packages are deactivated instead of hard-deleted. Sponsor fulfillment (`pending` / `in progress` / `completed` / `not applicable`) is tracked per sponsorship, not on the package. Cash sponsorship commitments add to campaign `totalCommitted`; they are **not** added to `totalRaised` (payments stay the collected ledger; in-kind is reported separately). Key files: `campaign-sponsorship-package-actions.ts`, `campaign-sponsorship-package-dialog.tsx`. Run `scripts/285_campaign_sponsorship_packages.sql` after `284`.

**Campaign groups (August 2026 — Phase E / October 2026):** Campaign → **Groups** (`campaign_groups`, migration `263`). Primary Contact, optional link to an existing org group. The table has no Edit or Delete column and is sorted by total raised, largest first. Pinned KPI cards show the group count, total raised, outstanding balance, and the group with the largest total raised. Group goals are not used in the UI (`goal_amount` column kept unused). One shared donation link and QR for the campaign (`campaigns.group_donate_token`, migration `309`): **Copy link**, **Open page**, and **QR code** sit on the Groups header. The donor picks an active group on `/donate/g/{token}`. Per-group links and QR codes are removed. Group detail via `?tab=groups&group=`. The group name is blue and opens edit. Primary Contact and Status sit under that name. Metrics: pledged/collected/donors from `pledges`/`payments.campaign_group_id` (no double count). Group detail KPI cards stay pinned with the name while the donor list scrolls. One-time gifts show an amount, and pledges show pledged, received, and outstanding. Staff pledge and gift forms assign one of these groups with `CampaignGroupPicker` (see **Campaign group on gifts and pledges**). Key files: `campaign-groups-tab.tsx`, `campaign-group-actions.ts`, `campaign-group-helpers.ts`, `campaign-group-picker.tsx`. Run `scripts/263_campaign_groups.sql` and `scripts/309_campaign_group_donate_token.sql`.

**Campaign wishlist (August 2026):** Campaign → **Wishlist** (`campaign_wishlist_items`, migration `267`). Campaign-specific funding priorities (not funds, not a second ledger). Target amounts do **not** add to the campaign goal. Table lists items sorted High → Medium → Low (no search/filters; no manual Order column). Row actions: public **link** icon opens donation URL + QR; **pencil** edits; **Carry Forward** is on the item window, not the table. Funding status is derived from attributed pledges/payments (`wishlist_item_id`); project status is operational and independent (an item can be Completed but Partially Funded, or Fully Funded but still Planned). Carry-forward clones the need into a destination campaign with `previous_funding_amount` / `remaining_need_at_carry_forward` — old payments stay on the source campaign. Public items use `/donate/w/{public_token}` (Copy/QR reuse group QR helper). Org-wide wishlist lives on **Campaigns → Wishlist** (`/donations/campaigns?view=wishlist`). Permissions reuse `donations.view` / `donations.campaigns.manage`. Key files: `campaign-wishlist-tab.tsx`, `campaign-wishlist-actions.ts`, `campaign-wishlist-types.ts`, `campaign-wishlist-funding.ts`. Run `scripts/267_campaign_wishlist.sql`.

**Campaign tenant isolation (September 2026):** Wishlist rows for **Annual Fundraiser - September 2026** (Repair Sinking Walkways, Youth Development Camps & Retreats) belong to **MAS Dallas**, not Horizon. Horizon’s demo wishlist is on **Annual Community Impact 2026** / **Youth Scholarship Drive**. Staff queries already filter `organization_id` + `campaign_id`. Service-role writes bypass RLS, so migration **`292`** adds composite `(campaign_id, organization_id)` FKs on campaign children and same-org triggers on pledges/payments/plans/checkout. Wishlist loads refuse a campaign that is not in the selected org. Run `scripts/292_campaign_same_organization_fks.sql`.

**Public group donate checkout (August 2026 — Phase F / October 2026):** `/donate/g/{token}` is the campaign’s shared group page. It lists active groups with money received, the donor chooses one, then enters amount + name/email → Stripe Checkout (Connect) → webhook inserts **one** `payments` row with `campaign_id`, `campaign_group_id`, and optional `attributed_group_contact_id` (when the campaign group links an org group; membership ensured). Reuses `createOneTimeDonationCheckout` / `insertProcessorPaymentFromCheckout`. Checkout session columns: migration `264`. Shared token: migration `309`. Key files: `campaign-group-public-actions.ts`, `campaign-group-donate-form.tsx`.

**Public group recurring + pledge emails (August 2026 / October 2026):** The shared group page supports **Give monthly / recurring** (monthly, quarterly, annually) via `createRecurringDonationCheckout` with `campaign_group_id` on the plan, checkout session, and each `invoice.paid` payment. Pledge modes send a **group pledge confirmation** email (`group_pledge_confirmation`). Daily cron `/api/cron/prospect-follow-up-reminders` emails assignees with overdue prospect follow-ups (deduped via `prospect_follow_up_reminder_log`). Migration `266_group_recurring_and_fd_emails.sql`.

**Campaign overview insights (August 2026 — Phase G):** Campaign → Overview adds **Action Required** (overdue/upcoming follow-ups, unassigned donation prospects) and **Team Summary** (by assignee: open / overdue / pledged / ask $). **October 2026:** the **Campaign Groups** rollup is no longer on Overview; those totals stay on Campaign → **Groups**. Group columns there are **Primary Contact**, **Donors**, **Total Raised** (received plus open pledge balances), **Received**, and **Outstanding Balance**. Do not add the old pledged amount to received; money already paid on a pledge is only in Received. The public donation link still shows received only. Deep-links into Prospects filters (`followUp`, `assignee`). Contact Financial panel shows **Fund Development** history (prospects, assignments, group gifts) gated by `donations.view`. Key files: `campaign-overview-insights.tsx`, `contact-fund-development-history.tsx`.

**Granular Fund Development permissions (August 2026):** Added `donations.campaigns.manage`, `donations.prospects.manage`, `donations.reports.manage`. `donations.manage` still implies full access. Seed: `scripts/265_donations_granular_permissions.sql`. Import/Match accept reports.manage; campaign writes use campaigns.manage; prospect writes use prospects.manage.

**Org-wide Campaign Groups report (August 2026):** Campaign fundraising groups analytics live under **Campaigns → Campaign Groups** (`/donations/campaigns?view=groups`). Legacy `/donations/reports/campaigns?view=groups` and `/donations/reports/campaign-groups` redirect there. Separate from Donors → Group Giving (CRM groups). Reuses `computeCampaignGroupMetrics`. The org-wide table shows **Received**, **Pledged, not received**, and **Group total** (received plus open pledge balances). Campaign → Groups uses **Total Raised** for that same score, placed after Donors, names the contact **Primary Contact**, and labels the open pledge amount **Outstanding Balance**. **Export CSV** follows each table. The shared public page lists received only.

**Public group pledge attribution (August 2026 / October 2026):** The shared `/donate/g/{token}` page supports Donate now, Give monthly/recurring, Pledge and pay now, or Pledge only after the donor chooses a group. Pledge+pay creates a `pledges` row with `campaign_group_id` and links Stripe payment via `pledge_id` (`allocated`). Pledge-only and pledge+pay send confirmation email to the donor.

**Donations payment methods (June 2026):** Removed **Payment Methods** tab from Donations → Settings; org cards on file are managed under **Billing** (`/billing`). Existing `payment_methods` rows remain for donation source labels where referenced.

**Contact timeline reset (July 2026):** Contact profile **Timeline** tab hides import-sourced payments/pledges and events before `organizations.contact_timeline_reset_at`. Financial tab and reports are unchanged. Run migration **`154`**, then: `node scripts/clear-contact-timelines.mjs --org <uuid> --execute` (backs up and deletes `contact_activities`, sets reset timestamp). Rules: `lib/contacts/contact-timeline-rules.ts`.

**Donor contact enrichment import (July 2026):** Bulk match/create contacts from a donor directory CSV and fill missing email/phone without overwriting existing values. Tool: `node scripts/enrich-donor-contacts-from-csv.mjs --file <csv> --execute`. Matches by email → phone → exact name → fuzzy name (≥85%); creates unmatched rows; ensures `donors` extension; runs `sync_contact_affiliations` per affected contact. Report JSON under `scripts/reports/enrich-donor-contacts-*.json`.

**MAS campaign ledger import (June 2026):** Historical pledge/payment spreadsheet import via `node scripts/import-mas-campaign-ledger.mjs --file <csv> [--campaign <name>] [--execute] [--create-campaigns]`. Dry-run by default. **Payments-only import:** `--payments-only` for CSVs with **no Pledge/Balance** — one-time payments only (no pledges). With **Group Name** → group attribution + membership links (`GroupDonationsImport.csv`). Without group column → individual one-time gifts (`One-Time-Donations.csv`). Campaign alias: `Ramadan2025` → `Ramadan 2025`. **Ledger semantics:** `Pledge` = explicit commitment; `Cash`/`Checks` = direct payments; `One-time`/`CC` = one-time card payment toward a pledge; `Recurring`/`CC+` = installment payments toward a pledge. When payment columns are empty but **`Total Received`** is set (fully paid rows), that amount is used as the payment total. **Blank Pledge + payment(s)** → implicit fulfilled pledge equal to total payments on the row (no outstanding balance). Tag: `MAS_CAMPAIGN_LEDGER_V1`. Skips spreadsheet summary rows (`Total`, `Subtotal`, `Grand Total`). **Group names** (e.g. `Wednesday Halaqa`) import as `contact_type = group`, not People. **Square terminal batches:** ledger rows named `Square` import as campaign batch deposits (`source: square`, no People contact) and appear on the campaign overview **Square** line alongside Cash/Checks. **Repair existing Square donor:** `node scripts/clean-mas-ledger-square-batch.mjs --execute`. **Reclassify group mis-imports:** `node scripts/reclassify-mas-ledger-group-contacts.mjs --execute` (after migration `132`). **Repair existing imports:** `node scripts/repair-mas-ledger-implicit-pledges.mjs [--execute]` — creates missing implicit pledges and links unallocated MAS-tagged payments without re-importing. If CSV campaign spelling differs from an existing record (e.g. `Ramadan2025` vs `Ramadan 2025`), merge with `node scripts/merge-mas-ramadan2025-campaign.mjs --execute`. Erroneous summary donor cleanup: `node scripts/clean-mas-ledger-total-donor.mjs --execute`. Placeholder donor cleanup (names that are only `?`, start with `?`, or high `?` ratio without a real Latin name): `node scripts/merge-mas-anonymous-placeholder-donors.mjs [--target "Anonymous"] [--target-id <uuid>] [--execute]` — reassigns pledges/payments to the canonical Anonymous donor and deletes source donors/orphan contacts. Report: `scripts/reports/mas-anonymous-placeholder-donor-merge-<date>.json`.

**Donations pilot blockers (June 2026):** Migrations `119`–`120` — voided payments excluded from `pledge_status_view` balances and headline totals; cancelled pledges emit `calculated_status = cancelled` (excluded from Collect/allocation); portal pledge pay saves `status = allocated`. Validation: `lib/donations/pilot-blocker-validation.test.ts`. Apply: `119_donations_pilot_blocker_views.sql`, `120_donations_pilot_blocker_totals.sql`.

**Fund Development IA redesign (August 2026):** Sidebar became **Overview / Campaigns / Pledges / Donations / Reports / Settings**. Operational work (transactions, recurring plans, import/match, receipts & statements) lives under **Donations** (`/donations/payments/*`). Date range and CSV export on Transactions filter KPIs, charts, and the payment table together. Transaction columns are date, donor, amount, method, campaign, fund, receipt status, and status; method/campaign/fund filters use stored values. CSV export still includes type and group. Receipts has a Missing queue (`?status=missing`); year-end KPIs come from `donation_receipts` where `receipt_type = annual_statement`. No schema change — same `payments` / `pledges` / `recurring_donation_plans` / `donation_receipts` records. Key files: `donations-sidebar-children.ts`, `donation-ops-chrome.tsx`, `donation-payments-panel.tsx`. **Superseded September 2026** by one home per object (Reports sibling removed).

**Fund Development one home per object (September 2026):** Each object has one working page. Sidebar is **Overview / Campaigns / Donors / Pledges / Donations / Settings**. Giving over time lives on **Overview**; pledge overdue/collection % on **Pledges**; campaign comparison and groups/wishlist views on **Campaigns**; person/household/group rollup is sidebar **Donors**. Legacy `/donations/reports/*` URLs redirect except **Donors** (`/donations/reports/donors`). Contact Financial and the customer portal stay person-scoped.

**Donations sidebar (July 2026):** Under Fund Development: **Overview**, **Campaigns**, **Donors**, **Pledges**, **Donations**, **Settings**. See September 2026 one-home IA for current destinations. **New campaign → fund (July 2026):** Creating a campaign on `/donations/campaigns` also creates an open fund under category **General Donation** with the same name (`ensureCampaignDonationFund` via `createCampaignAction`); creates the category if missing; skips if a matching fund already exists. Editing a campaign does not rename the fund. **Campaign create/edit/delete (Aug 2026):** Overview table uses server actions (`createCampaignAction` / `updateCampaignAction` / `deleteCampaignAction`). Campaign names are blue links into the workspace; edit/delete icons are not on the list. Delete lives in the workspace **Edit Campaign** dialog and is blocked when the campaign has pledges, payments, or recurring plans. Apply `scripts/258_campaigns_rls_policies.sql` for permission-aware campaign RLS (staff view/manage + org-member SELECT of active campaigns for portal pickers).

**Pledge collection merged into Pledges (June 2026):** Collect tab removed; collection reminders, last-contacted dates, and inline reminder actions live on **Campaigns → Pledges** (`/donations/campaigns/pledges#collection-queue`). Legacy `/donations/collect` redirects to the same anchor.

**Donors giving report (June 2026):** Sidebar **Donors** (`/donations/reports/donors`) … Donor names link to the **canonical contact profile** Financial tab (`/contacts/[contactId]?tab=financial`), not a separate donor page. Cross-module financial summary, pledge management, giving statements, and recurring gifts live on that tab via `ContactFinancialPanel`. Legacy `/donations/donors/individuals/[id]` and `/donations/donors/organizations/[id]` redirect to the contact profile when `donors.contact_id` is set. Contact basics and notes remain on the profile **Overview** tab. Apply `scripts/127_donor_giving_report.sql`, `scripts/128_donor_giving_report_contact_id.sql`, `scripts/143_donor_giving_report_type_fix.sql` (date cast + net amounts), `scripts/144_donor_giving_report_summary_gift_count_cast.sql` (summary gift_count bigint cast), `scripts/145_donor_giving_report_email_search.sql` (search by donor/contact email), and `scripts/146_donor_giving_report_min_total_given.sql` (minimum total given filter).

**Receipts tab merged (June 2026):** Transaction receipts and year-end statements now live under **Donations → Receipts & Statements** (`/donations/payments/receipts`). Legacy `/donations/reports/receipts` and `/donations/reports/tax-receipts` redirect there. Settings → Receipts remains configuration only. **Download Receipt** writes a PDF with jsPDF text layout (`receipt-pdf-server.ts`); it does not convert HTML in the browser (that froze the page).

**Tax Receipts duplicate donor rows (June 2026):** `donation_donor_tax_year_totals` now groups by `donor_id` only (not `sender_name`). App merges RPC rows defensively in `mergeDonorTaxYearTotals`. Apply: `scripts/126_donation_tax_year_totals_group_by_donor.sql` (or re-run updated `125` on fresh installs).

**Pledges summary cards (June 2026 / September 2026):** Pledges page stat cards match Donations Overview styling (colored left border, rounded icon badges). Status filter defaults to **Open** (any outstanding balance). Statuses are **Open** and **Fulfilled** only — a partly paid pledge stays Open. SQL `scripts/296_pledge_open_fulfilled_status.sql`. KPI cards and table column headers stay pinned; only pledge rows scroll. File: `app/(dashboard)/donations/campaigns/pledges/page.tsx`.

**Canonical Pledge Details window (August 2026 / September 2026 / October 2026):** Staff add, edit, view, collect, remind, and delete pledges from one **Pledge Details** dialog (`components/donations/pledge-details-dialog.tsx`). Opening a pledge loads that pledge, its donor, and its payments in one request and shows the form as soon as that returns. The contact log fills in afterward, and a failed load shows the error instead of staying on “Loading pledge…”. **Payment History** opens each manual gift already editable: amount, date, method (Cash, Check, ACH, Zelle, Venmo, PayPal, or Stripe), and memo. The window **Save** writes those changes with the pledge. App-collected card payments keep their amount, date, and method. **Unallocate** clears `pledge_id` and leaves the gift on the campaign. A database trigger refreshes the pledge balance. **Add Pledge** and row click open the same window (title is always Pledge Details). A pledge is the commitment amount. Payment frequency is not chosen on the pledge; monthly, quarterly, and yearly schedules belong on a recurring donation. Status is not editable — **Open** until the balance is paid, then **Fulfilled**. One footer **Save** writes the pledge. **Solicitor** assigns a contact to follow up with the donor (`pledges.solicitor_contact_id`, SQL `310`). On an open pledge, **Receive Payment** reveals amount, date, method (Cash, Check, ACH, Zelle, Venmo, PayPal, or Stripe), and memo; **Save** records that payment on the pledge’s campaign group. **Cancel** on the payment block hides it without recording. The window **Cancel** closes without saving. **Save** always closes the window after a successful add or payment (it does not stay open or reopen as details). If Contact search has no match, **Create “{name}”** opens Add Contact (person or organization; names with Foundation/Inc./LLC default to organization). Collection fields (Receive Payment, Remind, Mark Contacted) and **Delete** appear only when you open an existing pledge. Row **⋯** menus were removed from Pledges, campaign outstanding pledges, campaign pledges, and contact/donor pledge tables. Deep links (`?pledgeId=` / `?action=add`) still open this window on `/donations/campaigns/pledges`. Customer portal pledges are unchanged.

**Donation attribution fields (June 2026 / August 2026):** Add Pledge / Record Payment / Record Pledge pick **Category** (from `donation_categories`) and **Fund** on the same row. New gifts default to **General Donation** / **General Fund** when those records exist (no “No category” / “No fund” options). Choosing a fund still fills its category; choosing a category filters the fund list. Campaign is its own row, or hidden when already locked (prospect Record Pledge). Manage categories and funds under **Donations → Settings → Categories** (`donation_categories`, `donation_subcategories`). Staff access uses the same `donations.view` / `donations.manage` rules as payments (migration **`294`**); the page reads the selected organization, not `profiles.organization_id`. **Fund close (July 2026):** `donation_subcategories.is_active` (migration `161`); closed funds show **Closed** in settings, are omitted from customer/staff fund pickers for new gifts, and remain on historical pledges/payments. Toggle **Accept new gifts** in the Edit Fund dialog. Settings **Funds** table defaults to **open** funds with **View all** for closed. **Customer dashboard Donation Options (July 2026):** lists every donation category (`buildCustomerOpenDonationCategories` in `lib/customer/customer-open-donation-categories.ts`); the **Specific Fund** picker appears only when that category has open funds. Categories with no open funds (or only closed funds) accept category-level gifts without picking a fund. Customer donations validate open funds in `validateCustomerDonationAttribution` (portal UI, Stripe checkout, offline server action); migration `162` blocks portal payment inserts to closed funds at the database layer. Files: `components/donations/donation-attribution-fields.tsx`, `app/(dashboard)/donations/settings/page.tsx`, `lib/donations/donation-fund-status.ts`, `lib/customer/customer-open-donation-categories.ts`, `lib/customer/customer-donation-actions.ts`.

**The Asad Realty org removed (June 2026):** Deleted dev/stress org `95c4eb7d-b151-4aa1-a489-a3c1e1289c7e` and org-scoped data (~7.5k payments, 1k donors, campaigns, contacts, etc.). **MAS Dallas pilot org preserved.** Backup: `scripts/backups/organization-delete/organization-delete-95c4eb7d-...json`. Tools: `node scripts/delete-organization.mjs` (dry run / `--execute --confirm-name=...`), `node scripts/cleanup-organization-orphans.mjs` for leftover rows. Auth users with **only** Asad membership were removed; `heyamasad220@gmail.com` kept (MAS membership).

**MAS Dallas program registrations cleared (June 2026):** Removed 4 experimental enrollments (Youth Seasonal Camps), 3 charges, 9 charge lines, and related status/lifecycle rows. Preserved programs catalog (2 programs), sessions, offerings, and registration options. Reset program `enrolled`/`waitlist` counters. Backup: `scripts/backups/program-registrations/`. Report: `scripts/reports/mas-program-registrations-cleanup-2026-06-16.json`. Tool: `node scripts/clean-mas-program-registrations.mjs --execute`.

**MAS Dallas donations seed config cleared (June 2026):** Removed `DONATIONS_DEV_SEED_V1` categories, subcategories, payment methods, campaign, seed contacts/donors, pledges, payments, and **orphaned `donation_receipts`** (2 rows left after ledger delete). Reports overview/collection/receipts should read $0 / 0 pledges after tab refresh. Tool: `node scripts/clean-mas-donations-seed.mjs --execute`. Report sub-pages refetch on navigation (`app/(dashboard)/donations/reports/**/page.tsx`).

**MAS Dallas pilot full reset (July 2026):** Pre-launch wipe of **all contacts + donations data** for org `e057e00a-e4e3-4adf-9af5-f465db1894be` (~2,510 contacts, 895 donors, 1,149 payments, 1,256 pledges, 8 campaigns) while preserving org, auth users, roles, `donation_settings`, programs catalog, and modules. Backups: `scripts/backups/mas-pilot-full-reset/`. Report: `scripts/reports/mas-pilot-full-reset-2026-07-01.json`. Tool: `node scripts/clean-mas-pilot-full-reset.mjs` (dry run) / `node scripts/clean-mas-pilot-full-reset.mjs --execute --confirm-name="MAS Dallas"`. Re-import campaigns after CSV cleanup via `import-mas-campaign-ledger.mjs`. **July 2026 re-import progress:** Organizations ledger (84 rows → 7 campaigns, 84 pledges, 41 payments); group donations (452 rows → 452 one-time payments, 37 groups, 0 pledges); one-time donations (437 rows → 434 payments, 0 pledges); **individual pledges** (`All CampaignsPledges.csv`, 373 rows → 370 pledges, 316 payments, 129 new contacts, 54 unpaid/partial). **Ramadan2025 → Ramadan 2025** duplicate campaign merged (`merge-mas-ramadan2025-campaign.mjs --execute`: 2 pledges + 1 payment reassigned, duplicate deleted). Reports: `mas-campaign-ledger-import-group-donations-2026-07-01.json`, `mas-campaign-ledger-import-one-time-donations-2026-07-01.json`, `mas-campaign-ledger-import-all-2026-07-01.json`, `mas-ramadan2025-campaign-merge-2026-07-01.json`.

**MAS Dallas Square donations import (July 2026):** `MadinaDonationsActive07032026.csv` (9,921 rows) imported via `scripts/import-madina-square-donations.mjs --execute`. Created **4 donation categories** (General Donation, Zakat, Operations, Family Emergency Takaful Fund) and **13 funds** (subcategories). **9,099 payments** inserted as unallocated import rows (`MADINA_SQUARE_DONATIONS_V1` memo tag); skipped 100 zero-amount rows, 231 within-file duplicates, 491 campaign-ledger overlaps (donor + amount vs `MAS_CAMPAIGN_LEDGER_V1`). **648 new donors/contacts** matched or created; donor affiliations synced. Report: `scripts/reports/madina-square-donations-import-2026-07-03.json`. Re-run safe (hash idempotency skips already-imported rows). **Rollback (July 2026):** `scripts/remove-madina-square-donations-import.mjs --execute` removed all **9,099** tagged payments (~$1.57M) and **502** Square-linked recurring plans created from those payments. Report: `scripts/reports/madina-square-donations-removal-2026-07-07.json`. Contacts/donors created during import were kept; **17** recurring plans from `RecurringDonations07032026.csv` (`import-madina-recurring-plans.mjs`) remain. **Recurring plan linking (July 2026):** `scripts/link-square-recurring-plans.mjs --execute` groups imported payments by donor+amount+frequency+category into `recurring_donation_plans` and sets `payments.recurring_donation_plan_id`. Explicit CSV **DAILY/WEEKLY/MONTHLY** rows plus **inferred** recurring from Square `ONE_TIME` rows (same donor+amount+category, 4+ payments over 14+ days). Plans with last payment within 60 days are **active**; older ones **completed**. Migration **`155_recurring_daily_frequency.sql`** adds `'daily'` to the frequency constraint. Contact Financial tab shows **Daily/Weekly/Monthly Recurring Donation** when `recurring_donation_plan_id` is set (`lib/contacts/contact-financial-actions.ts`). Report: `scripts/reports/square-recurring-plans-2026-07-03.json`. **Square recurring plans CSV (July 2026):** `RecurringDonations07032026.csv` (205 rows) synced via `scripts/import-madina-recurring-plans.mjs --execute` — **17 new plans** inserted, **180 existing** updated with Square status/dates/`total_payments`/`payments_made`; **Sustainers Campaign** mapped to category **General Donation** / fund **Sustainers Club**; **Qays Hawwar** skipped for manual review; 7 rows skipped (donor not found). Migration **`156_recurring_plan_payment_counts.sql`** adds `total_payments` and `payments_made` on `recurring_donation_plans`. **Category/fund repair (July 2026):** `scripts/fix-sustainers-recurring-category-fund.mjs --execute` corrected **9** plans that had category/fund swapped during import. Reports → **Recurring Donations** table shows donor, category/fund, frequency, plan start/end, total payments, amount, payments made, status, and next payment (`components/donations/donation-recurring-panel.tsx`). Row **⋯** menu (blue icon): **Edit Plan** (amount, frequency, dates, total/made counts, category/fund, notes), **Change Credit Card** (assign `contact_payment_methods` card), Record Payment, Pause/Resume, Cancel. Requires migration **`157_recurring_plan_contact_payment_method.sql`**. Report: `scripts/reports/madina-recurring-plans-import-2026-07-03.json`.

## Organization Switching

Completed

Uses:

active_organization_id

Components:

* organization-switcher.tsx
* customer-nav.tsx
* switch-organization.ts

---

# Customer Programs

Status: Partial

Routes:

* /customer/programs
* /customer/programs/[id]
* /customer/programs/[id]/register
* /o/[orgSlug]/programs (public, no login — public visibility only)

### Features

* Organization filtering
* Active program filtering
* Public no-login Program Catalog (`/o/[orgSlug]/programs`)
* Open-enrollment-only list (closed enrollment windows hidden)
* Program cards
* Enrollment badges (Open / Waitlist / Full)
* Loading states
* Empty states

### Current Issue

Customer membership lookup.

Possible causes:

* user_id mismatch
* NULL organization_members.user_id
* membership linked only by email

---

# Programs Module

Status: Active Development

## Dashboard access (June 2026)

Staff routes under `/programs/*` require the **Programs** product module to be enabled for the selected organization (`organization_modules.enabled = true`, module catalog `is_active`). Disabled modules redirect to `/dashboard` even when the user role still has `programs.view` / `programs.manage`. Layout: `app/(dashboard)/programs/layout.tsx`; helper: `lib/modules/dashboard-module-access-server.ts`.

## Programs Home (August 2026)

**Programs** in the staff rail is one item (no children overlay). Clicking it opens **Programs Home**.

**Overview** (`/programs`) is the module home: page title **Overview**, breadcrumb **Dashboard > Programs > Overview**. Colored whole-card links open Programs, Offerings, Registrations, Finance, Financial Assistance, and Reports. There is no module tab bar. Nested pages keep **Programs** in the breadcrumb pointing at `/programs` so staff can return to Overview.

Reports pages keep the report tab bar (`ProgramsReportsNav`). Finance pages keep Transactions | Payroll (`ProgramsFinanceNav`). Financial Assistance keeps its own hub tabs.

The **Programs** list (`/programs/list`) lists every year/season together. Academic vs Seasonal is a badge on the row (`programs.program_kind`), not a sidebar or tab split. Each card stacks department, date range, offering count, and total enrolled (non-cancelled enrollments across non-archived offerings). Filters: Search programs, Department, Type (Academic / Seasonal), and Status (Active / Draft / Closed / Archived / All; default **Active**). Closed and archived years stay one Status change away. **New Program** (`programs.manage`) opens Quick Create at `/programs/create`. Clicking a row opens the **Programs module workspace** at `/programs/[id]` (Overview / Offerings / Registrations / Settings). Department **Programs** is a summary doorway only — not a second place to manage programs. Create still respects org `program_kinds` entitlement on Add Year / Add Season in the Programs module.

The **Offerings** page (`/programs/catalog`) is an org-wide administrative table over the same `program_offerings` records (not a second dataset). Default Status = Active. Offering and program names open the existing Offering / Program workspaces. Public catalog and customer browse still use offering cards. Add Offering asks staff to select a program, then continues into that program’s existing Add Offering workflow. View Public Catalog / Copy Public Catalog Link live in the page `•••` menu.

Key files: `app/(dashboard)/programs/page.tsx`, `lib/navigation/sidebar-nav.ts`, `lib/navigation/return-to.ts`, `components/navigation/navigation-breadcrumbs.tsx`, `components/programs/programs-staff-subnav.tsx`, `components/programs/programs-list-client.tsx`, `components/programs/programs-all-list.tsx`, `components/programs/offerings-management-page.tsx`, `lib/programs/programs-module-nav.ts`, `lib/programs/programs-list-filters.ts`, `lib/programs/offerings-management.ts`.

## Staff setup UI (June 2026)

**Doc:** [programs-staff-setup-ui.md](./programs-staff-setup-ui.md)

Completed:

* **Catalog** (`/programs/catalog`) — staff Offerings table (search, filters, Table/Grouped views) over existing `program_offerings`. Not in the Programs flyout; open by URL for now. Offering name opens Offering Workspace; program name opens Program Workspace. Default status filter is Active. Public catalog link is in the page `•••` menu. Customer portal **`/customer/programs`** and **public browse** **`/o/[orgSlug]/programs`** still use offering cards for families. Run **`scripts/191_offering_catalog_branding.sql`**.
* **Program detail** (`/programs/[id]`) — Programs module workspace for department-linked years (Overview / Offerings / Registrations / Schedule / Settings with General, Notifications, Promo Codes). Orphan years (no `department_id`) keep standalone `ProgramDetailClient`. Key files: `program-workspace-client.tsx`, `program-workspace-settings-panel.tsx`, `program-detail-client.tsx`, `department-program-dashboard-panel.tsx`, `department-program-overview-panel.tsx`, `department-programs-panel.tsx`.
* **Offering manage** — Overview + edit dialog (registration, fees, schedule, staff, sessions in Advanced). Department-linked: `/workforce/departments/[id]/programs/[programId]/offerings/[offeringId]` (keeps Departments sidebar). Orphan / Programs-module: `/programs/[id]/offerings/[offeringId]` (redirects to department URL when `department_id` is set). Attendance & Waitlist: `/programs/reports?tab=attendance|waitlist`.
* **Quick Create** (`/programs/create`) — basics + eligibility; redirects to **program detail** after save (or department when assigned).
* **Retired Edit Program** (`/programs/[id]/edit`) — redirects to program detail (General) or offering manage (Offerings / legacy tab deep links). Billing route redirects to offering Fees.
* **Service Needs** on **Event workspace → Settings** (`/event-management/[id]?tab=settings`). Volunteers / Youth / Vendors save on that event (`requires_volunteers` / `requires_childcare` / `requires_vendors` + `service_requirements`). Department **Settings** has one **Save** (name/color/description/terms) and **Delete department** at the bottom; delete is blocked when programs, offerings, or employees exist. **General**, **Notifications**, and **Promo Codes** live on Program Workspace **Settings** (`/programs/[id]?tab=settings`; leftover `?section=defaults|registration|year-defaults` open General; `?section=notifications|promo-codes` keep those tabs). Registration policy unique fields (capacity, duration, payment, form, cancellation) and Notifications still save to `department_program_settings` (stubs). Promo codes remain department-scoped (`discount_codes.department_id`); sibling discounts lock to the open program. Leftover department `?section=year-defaults|registration|notifications|promo-codes` opens the Programs doorway. Leftover `?section=service-needs` opens department **Events**. Programs flyout **Settings** is `/programs/settings` (org-wide placeholder). `/programs/settings/service-needs` redirects to `/event-management`. Key files: `components/events/internal-event-service-needs-settings.tsx`, `components/programs/program-workspace-settings-panel.tsx`, `components/programs/program-policy-settings-panel.tsx`, `components/departments/department-settings-panel.tsx`, `components/departments/department-promo-codes-settings-panel.tsx`. Apply SQL `scripts/190_department_settings_promo_codes.sql`.
* Shared section components in `components/programs/edit/` (create + detail edit reuse basics; offerings use manage panels)
* Capacity group gender/grade rules (Male/Female parallel pools)

Quick Create collects: name, type, department, description, dates, eligibility, capacity, visibility, draft/active.

Offering manage completes: registration options, fee plans, sessions/schedule, staff.

---

## Programs

Completed:

* Program CRUD
* Departments
* Eligibility fields (min/max age, grade levels, gender)
* Registration types (Offering manage → Enrollment)
* Visibility on create + edit

---

## Program Sessions

Table:

program_sessions

Supported:

* Capacity
* Enrollment counts
* Pricing
* Registration windows

**Offering manage → Registration → Sessions (July 2026):** Staff can always add/edit sessions from this section via **Add Session** (no longer gated behind Selected Sessions / Day Pass). When those enrollment types are off, a tip still suggests enabling them so customers can register per session. Sessions save immediately. Key file: `program-sessions-editor.tsx`.

Decision:

Use program_sessions.

Do not use schedule_sessions.

---

## Lunch Options

Table:

program_lunch_options

Status:

Working

Current records:

* No Lunch
* Basic Lunch
* Hot Lunch

---

## Registration Types

Supported:

* Full Program Registration
* Session-Based Registration

Field:

session_registration_enabled

---

# Registrations

Status: Partial

## Tables

* program_enrollments
* program_waitlist
* registration_carts
* registration_orders

---

## Admin Registration Management

Routes:

* /programs/registrations
* /programs/registrations/enrollment/[id]
* /programs/registrations/waitlist/[id]

Features:

* Search
* Filters (department, offering, payment bucket, status, type)
* Offering column (course; year program as subtitle)
* Adult contact = participant; minor = person under parent Contact (no minor CRM profile)
* Amount / Received / Balance columns (Status only; no Type column)
* Labels: Participant / Contact (not Child / Parent)
* Shared entry from Programs → Reports (**Payments** tab opens Registrations list)
* Stats
* Status changes
* Waitlist conversion

---

## Registration Fixes

Completed:

* Status constraint fix
* Lunch option loading fix

---

## Planned Improvements

* Enrollment-session linking
* Session capacity tracking
* Session-based registration workflow

---

# Financial Assistance

Status: Database Complete

## Program Settings

Added to programs:

* financial_assistance_enabled
* financial_assistance_open
* financial_assistance_close_date
* financial_assistance_instructions

---

## Tables

* program_financial_assistance
* program_financial_assistance_documents
* program_financial_assistance_status_history

---

## Customer Workflow

Planned Route:

/customer/programs/[id]/financial-assistance

Features:

* Application submission
* Document upload
* Status tracking

---

## Admin Workflow

Planned Routes:

* /programs/financial-assistance
* /programs/financial-assistance/[id]

Features:

* Review queue
* Approval workflow
* Status history

---

# Development Preferences

Always:

* Provide full files
* Provide exact SQL
* Provide permanent solutions
* Provide beginner-friendly instructions
* Inspect schema before creating tables
* Update `docs/` when making meaningful changes (see `docs/AI_INSTRUCTIONS.md`)

Avoid:

* Abstract explanations
* Mock data
* Duplicate systems
* Large rewrites

---

# People Management

Status: Active Development

Display label: **People Management** (module slug `hr`, routes `/hr/*`).

Migration: `scripts/013_rename_hr_module.sql` updates `modules.name` in the database.

---

## Module Rename

Completed:

* User-facing label changed from HR to People Management
* Sidebar uses `PEOPLE_MANAGEMENT_MODULE_LABEL` from `lib/hr/hr-module-label.ts`
* Page headers and copy updated across HR routes

Technical note: URL paths remain `/hr/*`; only display names changed.

---

## Employees Module Simplification

Completed:

* Employees page is roster-only (no Departments/Positions tabs)
* **Departments** is a top-level drawer item under **Administration** → `/workforce/departments` (standalone page — not a Workforce tab). **List UI (August 2026):** card grid (`DepartmentsManager`) with color + initial (no flyer, no color dot, no ⋯ menu). The whole card opens `/workforce/departments/[id]`. Cards show program count, **Director** (active `staff.is_department_head`), and **Employees** (staff assigned to the department). Add Department stays on the list; name, color, description, Terms, and delete are on department **Settings** (one Save; delete blocked unless the department has no programs, offerings, or employees). Run **`scripts/203_department_flyer_url.sql`** for `departments.flyer_url` (column retained; not shown on Overview). **Department-level tabs:** Overview (KPI snapshot) | Programs (program cards) | Events | Group giving | Financial (sticky combined KPIs, then Employees / Payroll / Expenses / Financial Summary) | Settings. **Year-level** (`?year=`): leftover URLs redirect to `/programs/[id]`. Program workspace tabs: Overview | Offerings | Applications (Application & Approval) | Registrations | Schedule | Finance | Reports | Settings. Run **`scripts/241_department_terms.sql`** for `terms_html` / `terms_pdf_url`. Employees is a top-level tab (`?tab=employees`; roster click → employee profile sheet; Name, Position, Pay, Status). Leftover `?tab=financial&section=employees` opens Employees. Hours / pay periods / Log hours / Create pay period live under Financial → Payroll. Legacy `/workforce/settings/departments`, `/hr/departments`, and `/workforce?tab=departments` redirect to `/workforce/departments`. Programs drawer group starts at Catalog (not Departments). **Payments** is a tab on Programs → Reports (opens `/programs/registrations`).
* **Positions** live under **Workforce → Employees → Positions** (`/workforce/employees?view=positions`). Workforce sidebar Settings removed.
* Removed: Time Off, Work Schedule, Notifications, Teams, Applications (as employee sub-tabs)
* Removed QuickBooks payroll/scheduling note from copy
* **Contact-first hiring:** Add Employee searches existing Contacts only; if none match, create the person under Contacts first, then add them as an employee (`createEmployeeFromContact`). Same pattern for Add Volunteer.
* **Workforce tabs (August 2026):** **Programs/ Events** → **Workforce** (`/workforce` → `/workforce/employees`) shows in-page tabs **Employees** | **Volunteers** | **Childcare Providers** (Departments tab removed — use the drawer **Departments** link). Deep-link paths `/workforce/employees`, `/workforce/volunteers`, `/workforce/childcare` still load the same tab shell. Org payroll Mark-paid queue is **Finance → Payroll**. Directory Applications use `?view=applications`; Positions use `?view=positions`. Key UI: `components/hr/hr-overview-client.tsx`, `components/hr/hr-overview-route-page.tsx`, `lib/hr/hr-overview-path.ts`, `lib/hr/hr-module-label.ts`. Legacy `/workforce?tab=…` redirects to the matching path; `/workforce?tab=payroll` → Finance Payroll.

### HR directory list pattern

Employees, Volunteers, and Childcare Providers share the same directory shell (`components/workforce/hr-directory-shell.tsx`):

* Header: title, subtitle, Export CSV, primary Add/Review action (default blue buttons)
* Tabs: Directory | Applications (pending count) | Positions (Employees only); Active/Inactive status filter (default Active; Archived tab removed)
* KPI stat cards, search/filters bar, avatar table, 10-per-page pagination

Key files:

* `components/hr/staff-records-client.tsx` — Employees (includes Positions view)
* `components/hr/hr-positions-manager.tsx` — job titles
* `components/workforce/volunteers-list.tsx` — Volunteers
* `components/hr/hr-childcare-panel.tsx` — Childcare Providers

Redirects:

* `/hr/time-off` → `/workforce/employees`
* `/workforce/employees?tab=departments`, legacy `/workforce?tab=departments` → `/workforce/departments`
* `/workforce/employees?tab=positions`, `/workforce/settings`, `/workforce/settings/positions`, `/settings/positions`, `/workforce/positions`, `/hr/positions` → `/workforce/employees?view=positions`
* `/settings/departments`, `/hr/departments`, `/workforce/settings/departments` → `/workforce/departments`
* Legacy `/workforce?tab=employees|volunteers|childcare` → `/workforce/employees`, `/workforce/volunteers`, `/workforce/childcare`

---

## Child Care

Status: Complete (data wiring)

**Providers:** `/workforce/childcare` (Workforce → Childcare Providers tab)  
**Customer apply:** `/customer/apply/childcare` (Profile → Applications, or **Copy apply link** on the providers directory)  
**Registrations:** `/event-management/reports/childcare` (Event Management → Reports → Childcare)

Completed:

* Providers under Workforce → Childcare Providers tab using the shared HR directory shell
* Customer childcare provider application intake wired to `submitApplication` (`childcare_provider`)
* Approving a childcare provider application creates/links an active `staff` row (`staff_type = childcare`, position Childcare Provider) so event/session hours can post to payroll; existing staff keep employment type and get a childcare position label. Helper: `lib/hr/ensure-childcare-staff-from-application.ts`
* Registrations under **Event Management → Reports → Childcare** (`/event-management/reports/childcare`). Leftover `/programs/reports/childcare` and `/workforce/childcare/registrations` redirect there.
* Removed mock provider array
* Providers loaded from approved `childcare_provider` applications
* **Add provider** on the directory opens a name, email, phone, and pay rate popup. Name and pay rate are required. It creates an approved provider (same staff link as approving an application). Pay rate is the hourly rate on the provider’s staff record. Clicking a provider row opens that same form so name, phone, email, and pay rate can be edited.
* Provider detail dialog shows real `form_data` from applications
* Empty states for no providers and no event history
* Applications tab / Review Applications link to Applications Submissions tab

Pending:

* Event participation tracking (Total Hours, Events Worked, History tab)

Key files:

* `lib/hr/childcare-provider-actions.ts`
* `components/hr/hr-childcare-panel.tsx`
* `components/child-care/childcare-registrations-client.tsx`
* `app/(dashboard)/event-management/reports/childcare/page.tsx`

---

## People Management Settings

Completed:

* Removed General tab (fiscal year, timezone, employee ID format — was non-functional UI)
* Removed Roles tab from Settings UI
* Kept Discount Policies as the sole Settings content
* `/hr/discount-policies` redirects to `/hr/settings`

---

## Unified Applications Engine

Status: Active Development

Migration: `scripts/012_applications.sql`

### Database

Tables:

* `application_type_definitions`
* `applications`
* `application_history`
* `application_documents`

### Application Types (seeded)

| ID | Module |
|----|--------|
| volunteer | hr |
| employment | hr |
| committee_member | hr |
| childcare_provider | hr |
| vendor | vendor_hub |
| financial_aid | programs |

### Lib Layer

* `lib/applications/application-types.ts` — types, registry, PM hub type list
* `lib/applications/application-actions.ts` — server actions (list, stats, submit, review)
* `lib/applications/application-routes.ts` — URL builders
* `lib/applications/application-status-tabs.ts` — status tab definitions
* `lib/applications/application-nav.ts` — sidebar nav helpers

### UI

* `components/applications/applications-module-page.tsx` — shared list/dashboard component
* `components/applications/applications-overview-client.tsx` — cross-module overview
* `components/contacts/contact-applications-panel.tsx` — contact profile integration
* Application detail: `/applications/[id]`

### Sidebar Changes

Completed:

* Removed duplicate Applications under Vendor Hub settings path
* Single **Applications** entry under People Management
* Removed separate Pending / Approved / Rejected sidebar items (now status tabs/filters on one page)

---

## People Management Applications Page

Status: Relocated

Workforce application submissions no longer live under Settings. Each type opens on the matching category **Applications** view:

* Employment → `/workforce?tab=employees&view=applications`
* Volunteer → `/workforce?tab=volunteers&view=applications`
* Childcare provider → `/workforce?tab=childcare&view=applications`
* Committee member → `/membership/applications`

**Customer apply (July 2026 / September 2026):**
* Volunteer → `/customer/apply/volunteer` (Profile → Applications when **Programs** or **Event Management** is on; staff **Copy apply link** on Volunteers). Approve creates/links a `volunteers` roster row (`lib/volunteers/ensure-volunteer-from-application.ts`).
* Childcare provider → `/customer/apply/childcare` (same module gate as Volunteer; staff **Copy apply link** on Childcare Providers). Approve creates/links childcare `staff`.
* Vendor → `/customer/apply/vendor` (Profile → Applications when **Vendor Hub** is on).

**Application Templates hub removed.** Each type is reviewed under its category Applications tab (customer apply links + staff Copy apply link). **Workforce Settings removed** — Positions live under Employees → Positions (`/workforce/employees?view=positions`).

Legacy `/settings/applications` (and `/people-management/applications`) redirects to the category Applications tab based on `application_type` (default: employment). `?tab=templates` and `/workforce/settings/application-templates` redirect to `/workforce`. Legacy `/workforce/settings/committee-applications` redirects to Membership Applications. Legacy `/workforce/settings` and `/workforce/settings/positions` redirect to Employees → Positions.

Module shortcut links and directory Applications tabs open the embedded submissions list for that category.

---

## Layout

Completed:

* Staff **Manaratee** wordmark lives in the header above breadcrumbs (`components/layout/header.tsx`, `public/Logo2.png`); sidebar top is a spacer only so nav still lines up with the trail. Current organization **name** is shown immediately left of the tenant logo, then the user menu. On **Horizon Community Foundation** (demo), the user menu shows **Admin** instead of the signed-in email username. Dashboard org branding (`/dashboard`) sizes the logo box to the image (`object-contain`) so wide marks are not cropped in a square. **Change Logo** appears only in **Edit** mode. **Edit** / **Cancel** / **Save Changes** sit at the bottom of the dashboard org profile; Cancel restores unsaved field edits. **Subscribed Modules** lists enabled product modules (same source as the staff sidebar): Event Management, Programs, Vendor Hub, Venue Rentals, Fund Development, Membership. Workforce, Finance, Facilities, and Community Calendar are not listed as subscribed SKUs.

---

# Donations

## Ledger stabilization (Priority 1 — stop new corruption)

Status: In progress (June 2026)

### Canonical tables

All new payments → `payments`. All new pledges → `pledges`. Donor identity → `donors` (via `ensureDonorExtensionForContact`).

### Legacy tables (removed June 2026)

Migrations `140`–`141` drop superseded tables after export via `scripts/cleanup-legacy-donation-staging-tables.mjs`: `donation_payments`, `donation_pledges`, `donation_amount_options`, `donor_import_*`, `contact_import_staging`, `organization_settings`, `payment_import_rows`, and `backup_*_2026_05_24` snapshots.

### Key files changed

* `app/(dashboard)/donations/campaigns/pledges/page.tsx` — pledges CRUD + record payment on canonical tables only
* `app/(dashboard)/donations/page.tsx` — dashboard reads `pledge_status_view` + per-pledge outstanding
* `app/(customer)/customer/donation/page.tsx` — portal writes to `payments` / `pledges`
* `lib/customer/customer-portal-data-actions.ts` — portal reads canonical tables
* `lib/contacts/contact-profile-data.ts` — pledge activity from `pledge_status_view`
* `lib/donations/donation-status.ts` — lowercase status values + display labels

### Pending (not in this phase)

* Committed DDL for `pledge_status_view` / `donor_summary_view` definitions (now in migrations `097`, `116`, `119`, `124`)
* Data migration / backfill from pre-2026 imports (canonical ledger is source of truth)

### Legacy cleanup (June 2026)

```bash
# 1. Export Tier 2 archives + inventory (dry run)
node scripts/cleanup-legacy-donation-staging-tables.mjs

# 2. Delete Tier 2 rows + repair payments missing donor_id
node scripts/cleanup-legacy-donation-staging-tables.mjs --execute

# 3. Apply SQL on linked Supabase
npx supabase db query --linked -f scripts/140_drop_legacy_donation_and_staging_tables.sql
npx supabase db query --linked -f scripts/141_drop_payment_import_rows_and_backup_tables.sql
```

### Dev seed + validation (canonical only)

Dev-only scripts to populate and verify the stabilized ledger.

| Script | Purpose |
|--------|---------|
| `scripts/seed-donations-dev.mjs` | Seed contacts, donors, campaigns, categories/funds, payment methods, pledges, payments, import staging |
| `scripts/validate-donations-seed.mjs` | Assert pledge balances, dashboard totals, portal write path, import/reconcile queue |
| `scripts/fixtures/donations-import-test.csv` | Sample CSV for manual import UI testing |
| `scripts/verify-donations-priority1.mjs` | Read-only integrity audit (legacy vs canonical counts) |
| `scripts/088_payments_source_type_check.sql` | Expand `payments.source_type` to manual/import/portal/processor |
| `scripts/smoke-portal-donation-payment.mjs` | One-time portal payment smoke (Seed Zelle display name) |
| `scripts/validate-campaign-analytics.mjs` | Assert campaign raised/pledged/progress math |
| `scripts/089_campaign_goals.sql` | Add `goal_amount` + `description` to campaigns |

**Run (dev Supabase only):**

```bash
npm run seed:donations-dev
# reset + re-seed: node scripts/seed-donations-dev.mjs --clean --confirm-dev
# remove seed only (no re-seed): node scripts/seed-donations-dev.mjs --clean --clean-only --confirm-dev
npm run validate:donations-seed
```

Requires `SUPABASE_SERVICE_ROLE_KEY` in `.env.local`. Optional `DONATIONS_SEED_ORG_ID` to target a specific org (defaults to first org).

Seed marker: `DONATIONS_DEV_SEED_V1` (emails `donations-seed-*@dev.test`). Clean removes only tagged rows.

**Validated June 2026 (MAS Dallas dev):** 21/21 checks — pledge balances, dashboard totals, portal/import/manual writes, payment method display-name normalization, import reconcile queue; legacy tables at 0 rows.

## Attribution integrity (Priority 10)

Status: Implemented (June 2026)

### Goal

Every canonical `payments` and `pledges` write path stores `campaign_id`, `category_id`, and `subcategory_id` as foreign keys — not fund/campaign names in `memo` or `notes`.

### Shared helpers

* `lib/donations/payment-attribution.ts` — merge attribution, resolve names from CSV, fetch pledge/plan FKs
* `components/donations/donation-attribution-fields.tsx` — reusable Campaign / Category / Fund pickers

### Paths updated

| Path | File | Behavior |
|------|------|----------|
| Staff one-time payment | `components/donations/donation-payments-panel.tsx` (`/donations/payments/one-time`) | Contact picker searches all contacts; attribution pickers on insert; pledge allocate copies FKs from pledge |
| Staff pledge create/edit | `app/(dashboard)/donations/campaigns/pledges/page.tsx` | Contact picker searches all contacts; full FK pickers; edit pledge supports **Assigned to** reassignment (person/org/group) via `updatePledgeAction` |
| Staff pledge payment | `app/(dashboard)/donations/campaigns/pledges/page.tsx` | Copies pledge FKs onto payment |
| Portal one-time / pledge / pledge pay | `app/(customer)/customer/donation/page.tsx` | FKs on insert; optional campaign picker |
| Portal data | `lib/customer/customer-portal-data-actions.ts` | Payments select includes attribution columns; loads **active** campaigns only for customer pickers |
| Recurring plan create | `components/donations/donation-recurring-panel.tsx` (`/donations/payments/recurring`) and Campaign → Donations | Category + fund + campaign on plan; installments or end date required |
| CSV import | `app/(dashboard)/donations/payments/import/page.tsx` | Upload CSV + import history; `donations.manage` |
| Match payments | `app/(dashboard)/donations/payments/match/page.tsx` | Match queue; email/phone matching; bulk auto-match; add contact |
| Legacy import URL | `/donations/import` | Redirects to `/donations/payments/import` (or `/donations/payments/match` when `?tab=match`) |
| Legacy reconcile URL | `/donations/reconcile` | Redirects to `/donations/payments/match` |

### Validation

```bash
node scripts/seed-donations-dev.mjs --clean --confirm-dev
node scripts/validate-payment-attribution.mjs
node scripts/validate-campaign-analytics.mjs
node scripts/validate-recurring-donations.mjs
```

`scripts/validate-payment-attribution.mjs` — seed payment FK coverage, import attribution, campaign raised math, fund totals, recurring linkage.

**Apply migration:** `npx supabase db query --linked -f scripts/088_payments_source_type_check.sql` (or Supabase SQL Editor).

## Stripe one-time donation checkout (Priority 11)

Status: Implemented (June 2026)

### Goal

One-time online donations via Stripe Checkout write **only** to canonical `payments` after webhook confirmation. No second ledger, no unpaid portal inserts for card payments.

### Schema (migration `093_stripe_one_time_donations.sql`)

* `payments` — `stripe_checkout_session_id`, `stripe_payment_intent_id`, `stripe_charge_id`, `refunded_amount`; unique index on `stripe_payment_intent_id`
* `donation_checkout_sessions` — in-flight checkout state (not a payment ledger)
* `payment_processor_events` — webhook audit + idempotency (`UNIQUE (stripe_event_id)`)

### Environment

* `STRIPE_SECRET_KEY` — Manaratee **platform** Connect key (not per-org)
* `STRIPE_WEBHOOK_SECRET`
* `NEXT_PUBLIC_APP_URL`

Per-org payout accounts use **Stripe Connect Express** (see below). `NEXT_PUBLIC_STRIPE_PUBLISHABLE_KEY` is not used (hosted Checkout).

Stripe secrets are env-only — never stored in the database.

### Checkout flow

1. Portal card/online method → `createOneTimeDonationCheckoutAction` (`lib/donations/stripe-donation-actions.ts`)
2. Inserts `donation_checkout_sessions` row, creates Stripe Checkout Session (`mode: payment`)
3. Metadata: `organization_id`, `donor_id`, `contact_id`, `campaign_id`, `category_id`, `subcategory_id`, `checkout_type=one_time`, `manaratee_checkout_id`
4. Redirect to Stripe — **no** `payments` insert until webhook

Offline/manual methods still insert `payments` with `source_type: portal` directly.

### Webhook

`POST /api/webhooks/stripe/donations` — verifies `Stripe-Signature`, service-role Supabase. Also completes **event ticket** Checkout sessions when `metadata.manaratee_module` is `ticketing` (`completeTicketOrderFromStripeCheckout`), and applies ticket refunds on `charge.refunded` (`completeTicketOrderRefundFromStripeCharge`) before donation refund sync.

| Event | Behavior |
|-------|----------|
| `checkout.session.completed` | Insert `payments` (`source_type=processor`, `source=stripe`, `status=unallocated`, `is_verified=true`); link checkout session |
| `payment_intent.succeeded` | Idempotent fallback if checkout event missed |
| `payment_intent.payment_failed` | Mark checkout session `failed` |
| `checkout.session.expired` | Mark checkout session `expired` |

Receipts: `maybeAutoGeneratePaymentReceipt` after payment insert when `auto_generate_receipts` is enabled (`status: not_sent` only — no email).

### Key files

| Area | Path |
|------|------|
| Checkout creation | `lib/donations/stripe/checkout.ts` |
| Webhook processor | `lib/donations/stripe/processor-payment.ts` |
| Metadata | `lib/donations/stripe/metadata.ts` |
| Server actions | `lib/donations/stripe-donation-actions.ts` |
| Stripe client | `lib/stripe/stripe-server.ts` |
| Portal UI | `app/(customer)/customer/donation/page.tsx` |
| Webhook route | `app/api/webhooks/stripe/donations/route.ts` |

### Validation

```bash
npx supabase db query --linked -f scripts/093_stripe_one_time_donations.sql
npm run validate:stripe-one-time
```

**Validated (June 2026):** 14/14 — schema, checkout row, webhook payment insert, idempotency (payment + event), attribution FKs, campaign analytics delta, donor history, legacy tables untouched.

### Manual test (Stripe CLI)

```bash
stripe listen --forward-to localhost:3000/api/webhooks/stripe/donations
# Use test card 4242 4242 4242 4242 in portal online donation flow
```

### Out of scope (P11)

Pledge-via-Stripe. (Stripe **subscriptions** moved to Priority 16.) **Refunds** implemented separately — see Payment admin actions below. Per-org Connect moved to **Stripe Connect Express (June 2026)** below.

## Stripe Connect Express — org donation accounts (June 2026)

Status: Implemented

### Goal

Each organization connects its own Stripe Express account. One-time and recurring donation Checkout sessions run on the connected account (direct charges). **No Manaratee platform fee** on donations — 100% to the org minus Stripe processing.

### Schema (migration `139_stripe_connect_donations.sql`)

On `organizations`:

* `stripe_connect_account_id` (unique partial index)
* `stripe_connect_charges_enabled`, `stripe_connect_payouts_enabled`, `stripe_connect_details_submitted`
* `stripe_connect_onboarded_at`

### Staff UI

* `/donations/settings` → **Online Payments** tab — `DonationStripeConnectPanel`
* Connect / continue onboarding via Stripe Account Links
* Refresh status + open Express dashboard (login link)

### Checkout + refunds

* `createOneTimeDonationCheckout` / `createRecurringDonationCheckout` require a ready connected account (`charges_enabled` + `details_submitted`)
* Stripe API calls pass `{ stripeAccount: acct_… }`
* Staff Stripe refunds use the org connected account

### Webhook

Same endpoint: `POST /api/webhooks/stripe/donations`. In Stripe Dashboard, enable **Listen to events on Connected accounts**. Handles existing donation events plus `account.updated` to sync org Connect status.

### Key files

| Area | Path |
|------|------|
| Connect actions | `lib/stripe/stripe-connect-actions.ts` |
| Connect queries / request options | `lib/stripe/stripe-connect-queries.ts` |
| Account sync | `lib/stripe/stripe-connect-sync.ts` |
| Settings UI | `components/donations/donation-stripe-connect-panel.tsx` |

```bash
npx supabase db query --linked -f scripts/139_stripe_connect_donations.sql
```

### Pending

Platform subscription billing (orgs paying Manaratee monthly) — separate from Connect donations; schema stub in `121_organization_billing.sql`, not Stripe-charged yet.

### Payment edit, void, and refunds (June 2026)

Staff with `donations.manage` can edit, void, refund, and **allocate** payments from **Donor profile → Donation History** (`/donations/donors/individuals/[id]`, `/donations/donors/organizations/[id]`), **Payments → payment detail** (`/donations/payments/[paymentId]`), or **Contact Financial → Financial Activity** (click the payment date). Allocate links unallocated payments to an open pledge for that donor (`allocatePaymentToOpenPledgeAction`).

| Action | Manual / import | App Stripe (`source_type = processor`) |
|--------|-----------------|----------------------------------------|
| Edit amount/date/method | Yes | Notes only |
| Void | Yes | Blocked — use Stripe refund |
| Stripe refund (full/partial) | No | Yes |
| Record refund (ledger only) | Yes | No (except imported rows) |

Imported CSV payments (`source_type = import`) cannot receive in-app Stripe refunds even if the method column says `stripe`; staff refund externally and use **Refund** in the app.

**Totals:** migration `125_payment_refunds_net_amounts.sql` — net amount `amount - refunded_amount` in `pledge_status_view`, `donor_summary_view`, dashboard RPCs, and pledge refresh trigger (also fires on `refunded_amount` updates). Payment statuses: `partially_refunded`, `refunded`.

**Key files:** `lib/donations/payment-admin-actions.ts`, `lib/donations/stripe/refund-payment.ts`, `components/donations/donor-donation-history-table.tsx`, webhook `charge.refunded` in `lib/donations/stripe/checkout.ts`.

```bash
npx supabase db query --linked -f scripts/125_payment_refunds_net_amounts.sql
```

## Stripe recurring donation subscriptions (Priority 16)

Status: Implemented (June 2026)

### Goal

Stripe-powered recurring billing on top of existing `recurring_donation_plans`. Canonical `payments` rows are created only from `invoice.paid` / `invoice.payment_succeeded` webhooks — not at checkout start.

### Schema (migration `100_stripe_recurring_donations.sql`)

* `payments.stripe_invoice_id` — unique partial index for invoice idempotency
* `recurring_donation_plans.stripe_customer_id`
* Plan statuses extended: `pending_setup`, `past_due` (plus existing `active`, `paused`, `cancelled`, `completed`)

### Customer portal

* `/customer/dashboard` — modular customer home. Fund Development widgets (when `donations` is enabled): Lifetime Giving / Active Pledges / Outstanding Balance, Needs Your Attention, up to 2 featured campaigns, Recent Activity from existing pledges/payments. Key: `lib/customer/customer-dashboard-data.ts`, `components/customer/customer-dashboard-view.tsx`.
* `/customer/donation` — tabs: **Giving Opportunities** (default; Donation Options via `CustomerDashboardGivingSection` / `customer-donation-dialog.tsx`), **My Pledges**, **Giving History**. Featured campaign cards live on the customer Dashboard, not this tab. Donation Options use a compact grid and omit **Unrestricted Giving** when **General Donation** is already listed. Summary cards: Lifetime Giving, Active Pledges, Outstanding Pledge Balance; **Next Payment** only appears when a scheduled installment exists. Deep links: `?tab=giving|pledges|payments`, `?campaign={id}&action=pledge`, `?campaign={id}&give=one-time|recurring`, `?tab=pledges&pledge={id}&action=pay`
* `/customer/transactions` — **My Transactions** sidebar page: read-only cross-module financial summary (mirrors staff contact Financial overview)
* `/customer/donation` — **Donate** dialog: amount, frequency (one-time / monthly / quarterly / annually), campaign, category/fund; payment picker shows **cards on file** from `contact_payment_methods` (same as Profile → Payment Methods) plus org offline/online methods, with **Add new card** in-dialog
* `/customer/donation` — **Giving History** tab lists donation payments for the contact: pledge payments, recurring donations, and one-time donations
* `/customer/donation` — **New Pledge** (My Pledges tab): required **campaign** + **total pledge amount** only; pledge date is set automatically. After creating the pledge, donors use **Make a Payment** (pay in full or any amount toward balance) or **Set Up Payment Plan** (monthly/quarterly/annually, number of payments, amount per payment, first payment date). Pledge cards show pledged / paid / remaining, progress, schedule, and next payment when applicable. Key files: `lib/customer/customer-pledge-actions.ts`, `lib/donations/pledge-payment-plan.ts`, migrations `158_pledge_payment_plan.sql`, `159_customer_pledge_plan_update.sql`
* **Admin/customer pledge alignment (July 2026 / August 2026 / October 2026):** Staff record payments inside the canonical **Pledge Details** window (`components/donations/pledge-details-dialog.tsx`, `recordPledgePaymentAction`). Pledge Details does not set a pledge type or payment frequency; that belongs on recurring donations. Saving a pledge does not clear an installment schedule already stored on the row. Customer portal **My Pledges** is unchanged.
* `createRecurringDonationCheckoutAction` creates `recurring_donation_plans` (`pending_setup`) + `donation_checkout_sessions` (`recurring_setup`) + Stripe Checkout `mode: subscription`
* Success redirect: `/customer/donation?checkout=success&type=recurring&session_id={CHECKOUT_SESSION_ID}`

### Webhook events (`POST /api/webhooks/stripe/donations`)

| Event | Behavior |
|-------|----------|
| `checkout.session.completed` (recurring_setup) | Link `external_processor_id` (subscription), `stripe_customer_id`, activate plan; **no** payment insert |
| `invoice.paid` / `invoice.payment_succeeded` | Insert canonical `payments` with `recurring_donation_plan_id`, `stripe_invoice_id`; auto-receipt when enabled |
| `charge.refunded` | Sync `payments.refunded_amount` and status from Stripe charge totals (donation refunds). Ticket charges (`manaratee_module=ticketing` or matching `ticket_orders.stripe_payment_intent_id`) apply `charge.amount_refunded` to `ticket_orders.refunded_amount_cents` (partial keeps seats; full remaining voids tickets). |
| `invoice.payment_failed` | Log event; set plan `past_due`; no payment |
| `customer.subscription.updated` | Sync plan status + `next_payment_date` from Stripe period; a Stripe pause (`pause_collection`) shows as `paused` |
| `customer.subscription.deleted` | Set plan `cancelled` (a `completed` plan stays completed) |

### Donation money safety (December 2026)

* **Webhook retries:** an event is saved as `failed` and marked `processed` only after handling finishes, so a Stripe retry is handled again. Only finished events count as duplicates. No schema change.
* **Thank-you page:** the checkout keeps its real Stripe id when `payment_intent.succeeded` arrives before `checkout.session.completed`, so public group and wishlist pages can confirm the gift. If a gift is not confirmed in about 18 seconds, the page says so instead of "recorded".
* **First recurring gift:** the plan is found from the invoice's subscription details, so `invoice.paid` may arrive before `checkout.session.completed`.
* **Staff cancel / pause / resume / amount:** Stripe is updated first, on the organization's connected account. If Stripe refuses, the plan is not changed and staff see the reason. Charges that fall during a pause are skipped. A new amount starts with the next charge. Frequency and next date of a Stripe plan cannot be edited; cancel it and have the donor set up a new one.
* **Tax year of online gifts:** Stripe gifts are saved with the local calendar date at noon, like gifts entered by staff, so a gift made on the evening of December 31 stays in that tax year. All organizations use `America/Chicago` for now (`lib/donations/donation-local-date.ts`); add an organization time zone setting before serving other time zones. No SQL to run. Gifts saved earlier are not changed.
* **Refunds in donation lists:** the amount shown is what was kept, with "original − refunded" underneath (`components/donations/donation-amount.tsx`). Used on Transactions, the campaign Donations and All Transactions tabs, donor history and the contact Financial page. The donations download has Original Amount, Refunded and Final Amount columns.
* **Campaign Donations cards** reload when the Donations tab opens and after a gift is added, linked or refunded.
* **Receipt numbers:** each receipt reserves its own number, including before receipt settings are saved and when many are created at once. No SQL to run. Receipts show the amount kept after refunds; fully refunded gifts get no receipt and are not listed under Missing. Receipts created before a refund are not changed.
* **Refunding a recurring gift:** the Stripe payment id is looked up from the invoice (when the gift is recorded, or at refund time for older gifts). Card gifts taken in the app can only be refunded through Stripe, never as a manual refund. **Run `scripts/318_payments_refund_statuses.sql`** so refund statuses can be saved. Key file: `lib/donations/stripe/invoice-payment.ts`.
* **Cancel Plan** asks for confirmation first, showing the donor and amount. Buttons: **Keep Plan** / **Yes, Cancel Plan**.
* **Plans with a total or pledge:** the Stripe subscription is ended when the total is paid.
* **Year-end statements:** voided and fully refunded gifts are left out; partly refunded gifts show the net amount. A statement that has not been sent is rebuilt each time it is opened, so later gifts and refunds are included; a sent statement is kept as sent. Until a legal name is entered in Receipt settings, receipts and statements use the organization name.
* **Local Stripe testing without the Stripe CLI:** `npm run stripe:local` (`scripts/stripe-local-events.mjs`) passes test events from connected organizations to `localhost:3000`. Test keys only.
* Key file: `lib/donations/stripe/manage-subscription.ts`. Tests: `npm run test:donations`. No SQL to run.
* **Pending:** try the full cycle in Stripe test mode, including a refund of a recurring gift. **Change Credit Card** on a Stripe plan does not change the card Stripe charges.

One-time checkout events unchanged (P11).

### Key files

| Area | Path |
|------|------|
| Recurring checkout | `lib/donations/stripe/recurring-checkout.ts` |
| Subscription webhooks | `lib/donations/stripe/processor-subscription.ts` |
| Stripe helpers | `lib/donations/stripe/recurring-stripe-utils.ts` |
| Server actions | `lib/donations/stripe-donation-actions.ts` |
| Portal UI | `app/(customer)/customer/donation/page.tsx` |
| Staff UI | `app/(dashboard)/donations/(operations)/recurring/page.tsx` |

### Validation

```bash
npx supabase db query --linked -f scripts/100_stripe_recurring_donations.sql
npm run validate:stripe-recurring
```

**Validated (June 2026):** 19/19 — subscription checkout, plan link, invoice payment insert, idempotency (invoice + event), attribution FKs, donor/recurring/campaign reporting, legacy tables untouched.

### Manual test (Stripe CLI)

```bash
stripe listen --forward-to localhost:3000/api/webhooks/stripe/donations
# Portal → Recurring Donation → test card 4242 4242 4242 4242
# Subscribe to webhook events: checkout.session.completed, invoice.paid, invoice.payment_failed, customer.subscription.updated, customer.subscription.deleted
```

### Out of scope (P16)

Refunds, donor self-service pause/cancel in portal, Stripe Customer Portal for card updates, per-org Stripe Connect, weekly frequency in portal (staff manual plans still support weekly).

## Transactional email delivery (Priority 12)

Status: Implemented (June 2026)

### Goal

Reliable operational email for donations only — receipts, year-end statements, and pledge reminders. No marketing, newsletters, or campaigns.

### Provider abstraction

* `lib/email/email-provider-types.ts` — provider interface
* `lib/email/providers/resend-email-provider.ts` — Resend (preferred)
* `lib/email/providers/console-email-provider.ts` — dev fallback when Resend not configured
* `lib/email/get-email-provider.ts` — provider factory
* `lib/email/donation-email-service.ts` — public API: `sendReceiptEmail`, `sendYearEndStatementEmail`, `sendPledgeReminderEmail`
* `lib/donations/donation-email-delivery.ts` — delivery orchestration + status updates
* `lib/donations/donation-email-templates.ts` — branded HTML templates with org tokens

### Environment

* `RESEND_API_KEY`
* `TRANSACTIONAL_EMAIL_FROM`
* `TRANSACTIONAL_EMAIL_REPLY_TO` (optional)

### Schema (migration `094_transactional_email.sql`)

* `transactional_email_log` — recipient, template, status, provider, `provider_message_id`, `sent_at`
* `donation_receipts.status` — adds `failed`
* `donation_settings.year_end_statement_email_template`

### Email flows

| Flow | Trigger | Status tracking |
|------|---------|-----------------|
| Receipt | Auto after Stripe payment when `email_receipts_automatically`; manual from payments UI | `donation_receipts.status` → `sent` / `resent` / `failed` |
| Year-end statement | Individual or bulk from Reports → Receipts | Same receipt row (`annual_statement`) |
| Pledge reminder | Staff send from pledges/collection UI | `pledge_reminders.status` + `delivered_externally` |

PDF attachments included for receipt and statement emails (server-generated via `jspdf`).

### Templates (editable per org)

* Receipt — `donation_settings.receipt_email_template`
* Year-end statement — `donation_settings.year_end_statement_email_template`
* Pledge reminder — `pledge_reminder_subject` + `pledge_reminder_message`

### Validation

```bash
npx supabase db query --linked -f scripts/094_transactional_email.sql
npm run validate:transactional-email
```

**Validated (June 2026):** 8/8 — schema, receipt/statement/reminder send, failed delivery logging, email log entries.

### Out of scope (P12)

Marketing emails, newsletters, donor segmentation, scheduled pledge reminder cron (manual send only).

## Beta launch hardening (Priority 13)

Status: Audit complete (June 2026)

### Validation suite (automated)

| Script | Result | Notes |
|--------|--------|-------|
| `validate:donations-seed` | 20/21 | `dashboard_totals` fails due to Stripe test payment pollution (+$67) |
| `validate:payment-attribution` | 9/10 | Same raised-total drift from test runs |
| `validate:campaign-analytics` | 6/9 | Expected values stale after Stripe validation inserts |
| `validate:recurring-donations` | 9/9 | Pass |
| `validate:stripe-one-time` | 14/14 | Pass |
| `validate:stripe-recurring` | 19/19 | Pass |
| `validate:transactional-email` | 8/8 | Pass |
| `validate:donation-receipts` | — | Fails when multiple orgs share seed campaign code (`maybeSingle` ambiguity) |
| `validate:pledge-reminders` | — | Same org-scoping issue |
| `beta:donations-stress` (quick: 1k payments) | Pass | All queries &lt; 300ms |

### Stress test (quick scale)

`npm run beta:donations-stress` — 100 donors, 1,000 payments, 100 pledges:

* `fetch_all_payments`: ~257ms
* `pledge_status_view`: ~151ms
* `campaign_analytics_bundle`: ~293ms
* `donor_search_ilike`: ~116ms

Full 10k scale not run in CI (requires explicit approval); extrapolated ~2–3s per full-org fetch at current indexes.

### Launch blockers to fix before paid customers

1. ~~Add RLS policies on `payments`, `pledges`, `donors`~~ — **Fixed (Priority 14, migration `095`)**
2. ~~Enforce `donations.view` / `donations.manage` on server actions and `/donations/*` routes~~ — **Fixed (Priority 14)**
3. ~~Add pagination to staff payments/donors lists~~ — **Fixed (Priority 15–15.5)** — payments, pledges, donors, and reports use server pagination or SQL RPCs
4. Isolate validation test data (cleanup Stripe test payments or use dedicated test org)

## Security & multi-tenant hardening (Priority 14)

Status: Implemented (June 2026)

### RLS (migration `scripts/095_donations_rls_hardening.sql`)

Permission-aware `SECURITY DEFINER` helpers: `auth_user_can_view_donations`, `auth_user_can_manage_donations`, `auth_user_contact_ids`, `auth_user_donor_ids`.

| Table | Staff SELECT | Staff INSERT/UPDATE/DELETE | Customer self-access |
|-------|--------------|----------------------------|----------------------|
| `payments` | `donations.view` or `donations.manage` | `donations.manage` | SELECT/INSERT own (`contact_id`, `source_type = portal`) |
| `pledges` | same | same | SELECT/INSERT own (`donor_id`) |
| `donors` | same | same | SELECT/INSERT own (`contact_id`) |
| `campaigns` | same (migration **`258`**) | same | org members SELECT **active** campaigns (portal pickers) |
| `donation_categories` | same (migration **`294`**) | same | customers SELECT their org (portal pickers) |
| `donation_subcategories` (funds) | same (migration **`294`**) | same | customers SELECT their org (portal pickers) |
| `recurring_donation_plans` | same | same | — |
| `donation_receipts` | same | same | — |
| `pledge_reminders` | same | same | — |
| `donation_checkout_sessions` | staff view; staff update manage | — | SELECT own sessions |
| `payment_processor_events` | staff view (org or null org) | service role only | — |

Service role (Stripe webhooks, checkout session creation) bypasses RLS unchanged.

### Server-side permission enforcement

* `app/(dashboard)/donations/layout.tsx` — `donations.view` **or** `donations.manage`
* `app/(dashboard)/donations/payments/import/layout.tsx` — `donations.manage`
* `app/(dashboard)/donations/payments/match/layout.tsx` — `donations.manage`
* `app/(dashboard)/donations/settings/layout.tsx` — `donations.manage`
* `lib/donations/donation-action-auth.ts` — `requireDonationStaffAccess("view" | "manage")` for receipt, pledge-reminder, and recurring server actions

Customer portal (`/customer/donation/*`, `stripe-donation-actions.ts`) uses contact-scoped JWT + RLS; no staff permissions required.

### Validation

```bash
npx supabase db query --linked -f scripts/095_donations_rls_hardening.sql
npx supabase db query --linked -f scripts/258_campaigns_rls_policies.sql
npx supabase db query --linked -f scripts/292_campaign_same_organization_fks.sql
npm run validate:donations-security
```

**Validated (June 2026):** 38/38 security checks — anon blocked, customer cross-donor isolation, staff cross-org isolation, layout/action guards, Stripe webhook integration 14/14.

### Remaining security notes (post-P14)

* `pledge_status_view` / `donor_summary_view` — view RLS not committed in repo; staff/customer queries rely on underlying table policies + app filters
* Staff list pages still fetch via client Supabase (protected by layout + RLS, not server-action wrappers)
* `transactional_email_log` still uses org-membership SELECT (not permission-key aware)
* Pagination still recommended before large-org production load
* Campaign children cannot point at another org’s campaign (migration **`292`**). Apply the same `(parent_id, organization_id)` pattern to other modules (events, programs, directory) as more tenants go live. Service-role code must still filter `organization_id` on every query.

## Production readiness & scalability (Priority 15)

Status: Implemented (June 2026)

### Database performance (migrations `096`–`098`)

* `096_donations_performance_indexes.sql` — org-scoped indexes on `payments`, `pledges`, `donors`, receipts, checkout sessions
* `097_donations_views.sql` — committed `pledge_status_view` + `donor_summary_view` with `security_invoker = true`
* `098_donations_dashboard_rpcs.sql` — SQL summaries for dashboard KPIs, monthly chart, source breakdown

Run after `095`:

```bash
npx supabase db query --linked -f scripts/096_donations_performance_indexes.sql
npx supabase db query --linked -f scripts/097_donations_views.sql
npx supabase db query --linked -f scripts/098_donations_dashboard_rpcs.sql
npm run validate:donations-production
```

### Pagination & server-side lists

* `lib/donations/donation-list-actions.ts` — paginated payments, pledges, donor summary queries (50/page)
* `/donations/payments/transactions` — summary metric cards, then the server-paginated payments table. Donor, Type, Method, Campaign, and Status have column filters. The Type filter (One-time donation, Pledge, Recurring donation) updates the cards, the rows, and CSV export. **Needs review** counts unmatched imports and voided gifts and filters the table. Declined card charges stay on **Failed**. Giving over time stays on **Overview**. Recurring **Monthly Recurring Revenue** counts active plans whose next date is today or later. Past-due plans stay on the list with a Past due badge and are left out of that projection. Overview shows a Connect Stripe note until online charges are enabled.
* `/donations/campaigns/pledges` — server-paginated table; filters: status (default **Open** = any outstanding balance), campaign, minimum pledged amount; statuses are **Open** and **Fulfilled** only (a partly paid pledge stays Open). The three KPI cards ignore those filters and cover every non-cancelled pledge in the organization (all campaigns): **Total Pledged**, **Collected** (payments applied to those pledges), and **Remaining** (open balances). With one campaign, these match that campaign’s Pledges tab. KPI cards and table headers stay pinned while rows scroll; The table is sorted by amount pledged, largest first. Row click opens Pledge Details. Hovering the donor name shows **Open profile**, which opens that donor’s contact profile. **Columns** shows or hides fields, including **Email** and **Phone**. **Export Excel** downloads the current filters and only the visible columns. Legacy `/donations/pledges` and `/donations/reports/pledges` redirect here.
* `/donations/reports/donors` — sidebar **Donors**; `DonorsReportPanel` via `donation_donor_giving_report` RPC: period (lifetime / calendar year / custom), a search under the KPI cards (name, email, or phone), **column header filters** on Total Given (minimum) and Last Gift, email and phone columns, and a **Columns** checklist for Email, Phone, Address, City, State, ZIP, Country, Total Given, Gifts, and Last Gift. Address fields come from the linked contact and stay off until checked. CSV and PDF export the checked columns. Pledge status and outstanding balance live on **Pledges**, not this list. Last Gift filter options: all, gift within 12 months, no gift in 12+/24+ months. Donors whose gifts total $0 stay off this report. Their contact profiles stay in Directory. Apply **`317`**. Apply migrations `127`–`146`, **`150`**, **`151`**, **`152`**, **`153`**, **`163`** (report prefers `contacts.full_name` over stale `donors.full_name`; backfills donor name/email/phone from linked contacts). Contact profile name edits sync the linked `donors` row (`syncDonorExtensionFromContact`).
* `/donations` dashboard — executive overview: compact KPI cards (active campaigns, collected, outstanding, payments this month) span the row. Directly underneath, **Active Campaigns**, **Giving over time**, a narrower **Action Required**, and **Quick Actions** (blue text links: receive payment, add pledge, import, create campaign) share one row. **Giving over time** defaults to **Last 12 months**. **All time** is the same monthly line from the first gift through the current month. **By quarter** totals each three-month period. Months with no gifts stay on the line. **Receive Payment** opens the Donations transactions page with the Receive Payment form already open (`?action=add`). **Recent Activity** feed is temporarily hidden while historical imports dominate the timeline. Key files: `app/(dashboard)/donations/page.tsx`, `components/donations/donations-overview-dashboard.tsx`, `components/donations/donation-giving-charts.tsx`, `lib/donations/donation-overview-actions.ts`

### Operational visibility

* `lib/donations/donation-ops-actions.ts` + `DonationOpsPanel` on **Donations → Import & Match** (`/donations/payments/import-match?view=match`)
* Surfaces failed emails, failed receipts, payments needing donor match (`pending_review` + `unresolved` only — not already-matched `unallocated`), Stripe processor failures

### Email scalability

* `sendBulkAnnualStatementsAction` — parallel batches of 10 (no external queue)

### Remaining scale work

* Recurring plans list not paginated (typically smaller dataset)
* Customer portal payment history unbounded per contact
* Dedicated test org for validation scripts still recommended

### Donations navigation (sidebar consolidation)

Status: Implemented (September 2026 — one home per object)

* Sidebar: **Overview**, **Campaigns**, **Donors**, **Pledges**, **Donations**, **Settings** (`lib/navigation/donations-sidebar-children.ts`). There is no Reports sibling — unique analytics live on the object they describe.
* **Overview** — dashboard snapshot and shortcuts into the object homes
* **Campaigns** — `/donations/campaigns` list + workspace; in-page views **Campaigns** / **Campaign Groups** / **Wishlist** (`?view=groups` / `?view=wishlist`). List KPI cards (October 2026): **Campaigns**, **Total Raised** (collected plus open pledge balances, all campaigns), **Total Collected**, **Open Pledges** (unpaid balance and open pledge count), and **Donors** (one person once across every campaign). The table shows each campaign’s goal, raised, collected, outstanding, and donors.
* **Donors** — `/donations/reports/donors` is the organization-wide giving list. Household Giving, Group Giving, and the campaign dropdown are no longer on this page (November 2026). Campaign donors stay in the campaign workspace; Campaign Overview **Donors** opens that campaign’s Donations tab. Export CSV, Export PDF, and the period filter (lifetime, calendar year, custom range) sit on the right of the title. A search for name, email, or phone sits under the KPI cards. Total Given and Last Gift keep column filters. KPI cards stay put. The rows scroll inside the table, and the column headers stay at the top of that list instead of sliding under the cards. Pledge and Outstanding Balance columns are omitted — pledge detail stays on **Pledges**. Families stay in Directory. A giving-group record still opens at `/donations/groups/[id]`. Donors whose gifts total $0 stay off this report. Their contact profiles stay in Directory. Older `?view=household`, `?view=group`, and `?campaignId=` links open this donor list.
* **Pledges** — `/donations/campaigns/pledges` working list (add, collect, remind). The same ledger opens inside a campaign with the Campaign column hidden. Default columns are Donor, Amount Pledged, Amount Paid, Balance, Status, Campaign, and Last contact (staff name, date, and note). Email, phone, reminders, call/text, and the standing notes column stay available from **Columns**. Summary cards include overdue count and collection % of pledged.
* **Donations** (operations) — in-page tabs:
  * **Transactions** — `/donations/payments/transactions` lists every recorded payment (one-time gift, pledge payment, or recurring charge), with date range, a Type filter (One-time donation, Pledge, Recurring donation), Receive Payment, and CSV export. Recurring plans stay on **Recurring**. Giving over time stays on **Overview**.
  * **Failed** — `/donations/payments/failed` lists card charges the bank declined (insufficient funds, expired card, incorrect number, and the Stripe reason). These rows are attempts, not collected payments. The list stays empty until Stripe reports a decline. Script `314_donation_charge_failures.sql`.
  * **Recurring** — `/donations/payments/recurring` (plan management)
  * **Import & Match** — `/donations/payments/import-match` (`donations.manage` or `donations.reports.manage`; Import File → Auto-Match → Review Exceptions)
  * **Receipts & Statements** — `/donations/payments/receipts` (Missing queue at `?status=missing`; year-end KPIs from annual statement rows)
* Legacy report URLs keep working: `/donations/reports` and `/donations/reports/giving` → transactions (optional `?range=` preserved); `/donations/reports/pledges` → pledges; `/donations/reports/recurring-giving` → recurring; `/donations/reports/campaigns` → campaigns (preserves `view=groups|wishlist`); `/donations/reports/campaign-groups` → campaigns groups view; `/donations/reports/one-time` → transactions; `/donations/reports/recurring` → recurring; `/donations/reports/import` and `/match` → import-match; `/donations/reports/receipts` → receipts
* `/donations/pledges` still redirects to operational Pledges
* Record payment / add pledge remain on donor profile pages; **Receive Payment** on Transactions is preserved
* Person-scoped screens stay on contact **Financial** and the customer portal

## Campaign goals & fundraising analytics (Priority 3)

Status: Implemented (June 2026)

### Campaign fields

`campaigns` supports `goal_amount`, `description`, `start_date`, `end_date`, `status` (migration `scripts/089_campaign_goals.sql` adds goal/description if missing).

### Analytics module

`lib/donations/campaign-analytics.ts` — metrics from canonical `payments`, `pledges` (via `pledge_status_view`), `campaigns`, `donors`:

* **Raised** — `SUM(payments)` linked by `payments.campaign_id` or `payments.pledge_id → pledges.campaign_id`
* **Pledged / Outstanding / Collected** — from `pledge_status_view` per campaign
* **Progress %** — `raised / goal_amount` (null-safe when no goal)

### Routes

| Route | Purpose |
|-------|---------|
| `/donations/campaigns` | Campaigns home — KPI cards: campaign count, total raised, total collected, open pledges, unique donors. Table lists each campaign’s goal, raised, collected, outstanding, and donors. **Campaign Groups** and **Wishlist** views (`?view=groups` / `?view=wishlist`) |
| `/donations/campaigns/[id]` | Campaign workspace — Overview, Event, Prospects, Pledges, Donations (Receive Donation + New Recurring Plan), Groups, Wishlist; `?tab=` / `?section=` / `?group=`. Sponsorship lives on the linked event (`/event-management/[id]?tab=sponsors`). `?tab=sponsors` on a campaign redirects there. |
| `/donate/g/[token]` | Shared campaign group page: donor picks an active group, then donates or pledges. Stripe Checkout attributes the campaign and the chosen group |
| `/donations/groups/[id]` | Giving group page: campaign gift totals only (no Members or Activity tabs). Directory Groups URLs redirect here. |
| `/donations/reports/campaigns` | Redirects to `/donations/campaigns` (preserves `view=groups` / `view=wishlist`) |
| `/donations` | Donations executive dashboard — KPI cards, action required, active campaigns snapshot, recent activity, quick actions |
| `/donations/settings` | Categories, **Funds** (subcategories under categories), Online Payments (Stripe Connect), receipt and pledge reminder settings. Campaign CRUD is under **Campaigns → Overview**. Org legal name/address/EIN: **Settings → General** (`/settings/general`). Org billing cards: **Billing** (`/billing`). |

### Validation

```bash
npm run validate:campaign-analytics
# Re-seed with goals: node scripts/seed-donations-dev.mjs --clean --confirm-dev
```

Seed campaign `DEV-RAMADAN-2026`: goal $5,000; raised $750; pledged $1,800; outstanding $1,050; 15% progress.

**Validated (June 2026):** donations seed 21/21; campaign analytics 9/9; UI metrics consistency 6/6 (`scripts/smoke-campaign-ui-metrics.mjs`).

## Receipts & year-end giving statements (Priority 4)

Status: Implemented (June 2026)

### Schema

Migration `scripts/090_donation_receipts.sql`:

* `donation_settings` — org legal name, address, EIN, receipt footer, signer, email template, receipt numbering, year-end options
* `donation_receipts` — generated receipts from canonical `payments` only; status `not_sent` / `sent` / `resent`; `sent_at`, `sent_by`

### Libraries

| File | Purpose |
|------|---------|
| `lib/donations/receipt-types.ts` | Types, defaults, receipt number formatting |
| `lib/donations/receipt-settings.ts` | Load/save org receipt config |
| `lib/donations/receipt-data.ts` | Build payment receipt + annual statement payloads; donor giving totals |
| `lib/donations/receipt-actions.ts` | Server actions: generate, mark sent, reporting summary |
| `lib/donations/receipt-pdf.ts` | HTML templates + jsPDF download + print fallback |

### Routes / screens

| Route | Receipt features |
|-------|------------------|
| `/donations/settings` | Receipts tab — full receipt config (org legal/address/EIN moved to **Settings → General**) |
| `/donations/donors/individuals/[id]` | Lifetime giving totals; donation history per-payment receipts; annual statement |
| `/donations/donors/organizations/[id]` | Same as individual donor profile |
| `/donations/payments/receipts` | Receipts & year-end statements (bulk send, ⋯ per donor) |

### Rules

* Receipts generated only from actual `payments` rows (not pledge creation)
* Voided payments excluded
* Annual statements sum payments for donor + tax year only

### Validation

```bash
npx supabase db query --linked -f scripts/090_donation_receipts.sql
npm run validate:donation-receipts
```

**Validated (June 2026):** donation receipts 12/12 (`scripts/validate-donation-receipts.mjs`).

**Apply migration:** `scripts/090_donation_receipts.sql`

## Pledge reminders & collection workflows (Priority 5)

Status: Implemented (June 2026)

### Schema

Migration `scripts/091_pledge_reminders.sql`:

* Extends `donation_settings` with pledge reminder config (enable, message, subject, schedule, footer, payment instructions)
* `pledge_reminders` — reminder activity log per pledge (`draft` / `sent` / `failed` / `skipped`); `delivered_externally` tracks real email delivery

### Libraries

| File | Purpose |
|------|---------|
| `lib/donations/pledge-reminder-types.ts` | Types, defaults, eligibility helpers |
| `lib/donations/pledge-reminder-data.ts` | Outstanding pledges, message builder, collection report |
| `lib/donations/pledge-reminder-actions.ts` | Preview, record reminder, mark contacted, reporting |

### Routes / screens

| Route | Features |
|-------|----------|
| `/donations/settings` → Pledge Reminders | Enable reminders, message templates, schedule options |
| `/donations/settings` → Groups | Turn campaign groups on or off for Receive Payment, pledges, and recurring plans |
| `/donations/campaigns/pledges` | Pledge list (filters: campaign, status default Open, min amount), add/edit/pay, **Email**, **Phone**, **Email reminder**, **Call / text**, and **Notes** columns, **Columns** picker, **Export Excel** of visible columns only, inline reminder actions, detail dialog; KPI cards and table headers stay pinned |
| `/donations/pledges` | Redirects to `/donations/campaigns/pledges` |
| `/donations/collect` | Redirects to `/donations/campaigns/pledges#collection-queue` |
| `/donations/donors/*/[id]` | Redirects to contact profile Financial tab when linked |
| `/directory/[id]?tab=financial` | Contact Financial; inner module via `?module=` |
| `/donations/reports/collection` | Redirects to `/donations/campaigns/pledges#collection-queue` |
| `/donations/reports/pledges` | Redirects to `/donations/campaigns/pledges` |

### Workflow

1. Staff opens outstanding pledge (Pledges page or pledge detail).
2. Preview builds message from org settings + canonical pledge balances.
3. **Email reminder** inserts a `pledge_reminders` row and sends it through Resend when that provider is configured. `delivered_externally` is true only after Resend accepts it.
4. **Contact log** lives on **Pledge Details**. Each **Log contact** adds a new `pledge_reminders` row (`reminder_type = contacted`, no call/text method). The signed-in staff name is stored in `message_subject`, the notes in `contact_notes` and `message_body`, and the time in `sent_at`. The pledges table **Last contact** column shows that name, the date, and the note. Email, phone, email reminder, and call/text stay available from **Columns**. Older call and text logs still use `contact_method` (SQL `311`) and can share one row per date. No new table or SQL script.
5. Fulfilled pledges are excluded from the collection queue automatically.

### Limitations

* Pledge reminders send through the shared transactional email provider (Resend). `delivered_externally` is true only when Resend accepts the message. Without `RESEND_API_KEY` and `TRANSACTIONAL_EMAIL_FROM`, the reminder is saved on the pledge and is not delivered. Settings → Pledge Reminders shows which of those states is active.
* Overdue detection uses `pledge_date` as proxy (no separate due-date column on pledges).

### Validation

```bash
npx supabase db query --linked -f scripts/091_pledge_reminders.sql
npm run validate:pledge-reminders
```

**Validated (June 2026):** pledge reminders 11/11 (`scripts/validate-pledge-reminders.mjs`).

**Apply migration:** `scripts/091_pledge_reminders.sql`

## Recurring donations (Priority 6)

Status: Implemented (June 2026)

### Schema

Migration `scripts/092_recurring_donations.sql`:

* `recurring_donation_plans` — donor, amount, frequency, start/next/end dates, status (`active` / `paused` / `cancelled` / `completed`), `total_payments`, `payments_made` (migration `156`). Optional `goal_amount` and `pledge_id` (migration `312`) let a plan stop at a collected total or at an existing pledge's remaining balance.
* `payments.recurring_donation_plan_id` — links canonical payments to plans (nullable FK)

Recurring donations are **not** pledges and do **not** auto-create receipts.

### Libraries

| File | Purpose |
|------|---------|
| `lib/donations/recurring-donation-types.ts` | Types, MRR helpers |
| `lib/donations/recurring-donation-schedule.ts` | Next payment date calculation |
| `lib/donations/recurring-donation-data.ts` | Dashboard metrics, reporting |
| `lib/donations/recurring-donation-actions.ts` | CRUD plans, record payments, status updates |

### Routes / screens

| Route | Features |
|-------|----------|
| `/donations/payments/recurring` | Plan table (donor, category/fund, frequency, plan start/end, total, amount, payments made, status); MRR/ARR metrics; create plan with an optional total or an open pledge; record payment; mark a charge failed. Status column filter defaults to **Active**. |
| `/donations/reports/recurring-giving` | Redirects to `/donations/payments/recurring` |
| `/donations/donors/*/[id]` | Active plans, recurring payment history, lifetime recurring giving |

### Payment flow

1. Staff creates or edits a plan in the same form: amount, frequency, start date, next payment, optional total, an open pledge, and a card on file. Empty total means the plan continues until it is cancelled. Choosing an open pledge uses that pledge's remaining balance as the finish line and does not store a second total. A new capped plan does not create a pledge. The selected card is stored on the plan and is not charged by the processor from this form.
2. **Receive Payment** inserts a canonical `payments` row. When the plan is linked to a pledge, `pledge_id` is set so the pledge balance drops. The charge is the plan amount or the remainder, whichever is smaller. A voided or refunded payment does not count.
3. The plan is marked completed when the collected total or the pledge balance reaches zero. Otherwise `next_payment_date` advances, even if that takes longer than a year.
4. **Mark charge failed** sets the plan to `past_due` and does not record money. The next **Receive Payment** retries that charge.
5. Pause, resume, and cancel remain staff actions. A saved card is not charged by the processor from this form. Stripe invoice webhooks still record processor charges and apply the same total or pledge finish line.

### Future processor integration

* Implemented in Priority 16 — Stripe subscriptions populate `external_processor` / `external_processor_id` / `stripe_customer_id`; invoice webhooks insert canonical `payments` with `source_type=processor`.

### Validation

```bash
npx supabase db query --linked -f scripts/092_recurring_donations.sql
npm run validate:recurring-donations
```

**Validated (June 2026):** recurring donations 9/9 (`scripts/validate-recurring-donations.mjs`).

**Apply migration:** `scripts/092_recurring_donations.sql`

## Contacts identity & affiliation sync (Phase 1) — Closeout

**Status:** Complete (June 2026) — tickets **S-01 through S-13** delivered and validated.

**North star:** One Contact · Many Roles · Many Activities · No Duplicate Identities

**Validation gate (run before release or after affiliation changes):**

```bash
npm run validate:contacts-phase1
npm run validate:contacts-phase1:report   # optional JSON → scripts/reports/contacts-phase1-validation.json
```

**Required migration:**

```bash
npx supabase db query --linked -f scripts/101_contact_participation_roles.sql
```

(Run after `100_stripe_recurring_donations.sql`.)

### Goal

Stabilize canonical contact identity across donations, programs, ticketing, and volunteers without merge UI or segmentation. Activity-derived roles sync through approved helpers only — never manual `contact_roles` inserts on write paths, never profile-refresh dependency for new activity.

### Architecture (approved — do not redesign)

```
Activity write (donation, enrollment, ticket order, volunteer roster)
        │
        ├─ Donations (portal / staff UI) ──► handleDonationAffiliationSync
        ├─ Donations (Stripe webhooks) ──────► syncDonationAffiliationFromWebhook
        └─ Programs / ticketing / volunteers ► syncContactAffiliations(orgId explicit)
                    │
                    ▼
           computeDerivedAffiliations (validation / diagnostics)
                    │
                    ▼
           sync_contact_affiliations RPC (authoritative reconcile)
                    │
                    ▼
           contact_roles upsert (idempotent)
```

`refreshContactAffiliations` on contact profile open (`app/(dashboard)/contacts/[id]/page.tsx`) reconciles stale rows for staff viewing — Phase 1 write paths do **not** depend on it.

### Ticket delivery (S-01 – S-13)

| Ticket | Scope |
|--------|-------|
| **S-01** | `handleDonationAffiliationSync` accepts optional `organizationId` + `supabaseClient` for webhook/service-role callers |
| **S-02/S-03** | Stripe webhook donation affiliation sync via `syncDonationAffiliationFromWebhook` |
| **S-04A/B** | **Programs** (`program_participant`) for enrollments (participant or registrant); **Customer** (`customer`) for events/ticketing + venue rentals (migration `175` after unified `137`) |
| **S-05/S-06** | Portal/staff pledge **payment** → `handleDonationAffiliationSync`; pledge create does not sync donor |
| **S-07** | `createTicketOrder` → `findOrCreateContact` + `ticket_orders.contact_id` |
| **S-08** | Ticketing completion → `syncContactAffiliations` on completed orders |
| **S-09/S-10** | Program `participant_contact_id` via `ensureContactForPerson`; enrollment → `syncContactAffiliations` for **Customer** |
| **S-11** | `ensureVolunteerForContact` fixed — roster + `syncContactAffiliations` only |
| **S-12** | Unified validation runner + shared lib + cross-module role accumulation |
| **S-13** | Documentation closeout — `Features.md`, `Project_Context.md`, `Database_Overview.md`, `Module_Inventory.md` |

### Affiliation derivation (Phase 1)

| Role | Activity trigger | Auto-remove | Sync entry |
|------|------------------|-------------|------------|
| `donor` | Linked `payments` for contact (direct or via `donor_id`) | Never (sticky) | `handleDonationAffiliationSync` / webhook helper |
| `volunteer` | `volunteers` row for contact | Never (sticky) | `syncContactAffiliations` |
| `customer` | Program enrollment (non-terminal), completed ticket order, or venue rental with `billing_contact_id` (status not declined/cancelled/draft) | Never (sticky) | `syncContactAffiliations` |
| `member` | Active `memberships` row | Yes when membership lapses | `syncContactAffiliations` |

Migration **`137_customer_role_merge.sql`** backfills legacy `program_participant`, `event_attendee`, and `venue_rental_customer` rows into `customer` and merges org auto-sync settings. Migration **`175_split_customer_programs_affiliation.sql`** restores **Programs** (`program_participant`) for enrollments and narrows **Customer** to events/venue.

### Module write paths

| Module | Identity helper | Affiliation trigger | Key files |
|--------|-----------------|---------------------|-----------|
| Stripe donations | Payment/donor metadata | After payment/plan insert (webhook) | `lib/donations/stripe/processor-payment.ts`, `processor-subscription.ts` |
| Portal/staff donations | Existing donor/contact | After payment insert (not pledge-only) | `app/(customer)/customer/donation/page.tsx`, `app/(dashboard)/donations/(operations)/pledges/page.tsx` |
| Ticketing | `findOrCreateContact` | Order reaches `completed` | `lib/tickets/ticket-order-actions.ts` |
| Programs | Youth: `p_participant_person_id` (minors stay people under parent Contact); adult: registrant contact. Affiliations sync existing contacts only — never create minor contacts. | Enrollment created (not waitlist-only); `promote_waitlist` | `lib/programs/program-registration-actions.ts`, `program-enrollment-actions.ts`, `program-lifecycle-actions.ts`, SQL **`195`** |
| Volunteers | Reuse canonical `contact_id` | Volunteer roster row created | `lib/volunteers/volunteer-actions.ts` |

### Key files

| File | Purpose |
|------|---------|
| `lib/contacts/contact-affiliation-sync.ts` | `computeDerivedAffiliations` (diagnostics), `syncContactAffiliations` → RPC, webhook helpers |
| `lib/contacts/contact-affiliation-rules.ts` | Terminal enrollment statuses, sticky/removable role policy |
| `lib/contacts/contact-actions.ts` | `findOrCreateContact`, `ensureContactForPerson` → gated RPCs |
| `lib/tickets/ticket-order-actions.ts` | FOC + `contact_id`; completion sync |
| `lib/programs/person-actions.ts` | Existing-contact lookup only (no auto-create for participants) |
| `lib/programs/program-enrollment-actions.ts` | `syncAffiliationAfterEnrollmentCreation` |
| `lib/programs/program-registration-actions.ts` | Customer registration identity + sync |
| `lib/programs/program-lifecycle-actions.ts` | Waitlist promotion sync |
| `lib/volunteers/volunteer-actions.ts` | `createVolunteer`, `ensureVolunteerForContact` |
| `scripts/lib/contacts-phase1-validation.mjs` | Shared validation utilities (S-12) |
| `scripts/validate-contacts-phase1.mjs` | Unified runner (S-12) |

### Validation (S-12)

Unified runner executes policy checks, six module suites, and cross-module role accumulation.

| Suite | Command | Ticket |
|-------|---------|--------|
| **Unified** | `validate:contacts-phase1` | S-12 |
| Stripe one-time | `validate:stripe-one-time` | S-02 |
| Stripe recurring | `validate:stripe-recurring` | S-03 |
| Portal + pledge | `validate:portal-pledge-donation-sync` | S-05/S-06 |
| Ticketing completion | `validate:ticketing-completion-sync` | S-08 |
| Program participant | `validate:program-participant-sync` | S-09/S-10 |
| Volunteer identity | `validate:volunteer-identity-sync` | S-11 |

**Matrix covered:** donations (one-time, recurring, pledge create/pay), ticketing (complete, pending→complete, contact reuse), programs (enroll, contact create/reuse, sticky terminal), volunteers (create, reuse, dedupe), cross-module accumulation (donor + volunteer + customer on one contact), policy (sticky roles, member auto-removable, sync primary path, no profile-refresh dependency).

**Last validated:** June 2026 — policy 8/8, suites 7/7, checks 75/75 (`validate:contacts-phase1:report`).

### Deferred (Phase 2+)

* Historical enrollment/ticket `contact_id` backfill
* Participant merge UI and dedupe tooling
* Contact segmentation / advanced CRM panels
* Volunteer application approval → automatic roster (approval UX unchanged in Phase 1)
* Staff enrollment paths outside `register_for_program` / `promote_waitlist`

---

## Contacts security remediation (RLS wave 1) — G6 complete, M4 authorized

**Status:** M1–M6b + CR-8 implemented in repo (June 2026). **M4** script `111` is **authorized** for staging after `109`–`110` applied.

**Rollout:** Hybrid C→B — additive policies (102–106) → M6/M6b RPC gates → G6 validation → M4 drop open policies (`111`).

### SQL migrations (run in order after `101_contact_participation_roles.sql`)

```bash
npx supabase db query --linked -f scripts/102_contacts_rls_helpers.sql
npx supabase db query --linked -f scripts/103_contacts_rls_support_helpers.sql
npx supabase db query --linked -f scripts/104_contacts_rls_policies.sql
npx supabase db query --linked -f scripts/105_contact_roles_rls_policies.sql
npx supabase db query --linked -f scripts/106_contact_notes_rls_policies.sql
npx supabase db query --linked -f scripts/107_contacts_permission_seeds.sql
npx supabase db query --linked -f scripts/108_contacts_affiliation_sync_rpcs.sql
npx supabase db query --linked -f scripts/109_contacts_rls_gate_alignment.sql
npx supabase db query --linked -f scripts/110_contacts_membership_permission_seeds.sql
# After staging smoke + npm run validate:contacts-security --post-m4:
npx supabase db query --linked -f scripts/111_contacts_m4_drop_open_policies.sql
```

| Script | Scope |
|--------|-------|
| `102`–`108` | M1–M6 (helpers, policies, seeds, affiliation RPCs) |
| `109` | **M6b:** events/ticketing/membership in create + sync RPC gates |
| `110` | **M6b:** `membership.view` / `membership.manage` seeds; `events.*` → `contacts.view` cross-grant |
| `111` | **M4:** Drop legacy `USING(true)` contacts / contact_roles policies |

### App changes (M6 + M6b + CR-7)

* RPC routing: `syncContactAffiliations`, `findOrCreateContact`, `ensureContactForPerson`
* Permissions: `contacts.*`, `membership.*`, `ticketing.*` in `permission-keys.ts` + Roles UI
* `assertTicketingManagePermission` — includes `ticketing.manage`
* `assertMembershipManagePermission` on membership write paths
* Sidebar: membership module gated by `membership.view` (fallback `contacts.view`)

### Validation (CR-8 / G6)

```bash
npm run validate:contacts-g6              # CR-8 + Phase 1 (report written)
npm run validate:contacts-security        # CR-8 repo + DB helpers/RPCs
npm run validate:contacts-security:report # + JSON → scripts/reports/
npm run validate:contacts-security -- --post-m4   # after 111 applied
```

**G6 result (June 2026):** `54/54` checks passed (`validate:contacts-g6`). Report: `scripts/reports/contacts-security-validation.json`.

### M4 authorization

**Authorized** for staging deployment of `111` when:

1. `102`–`110` applied on target database
2. `npm run validate:contacts-g6` GREEN
3. Manual smoke: ticketing order complete, membership add-member, CRM notes (staff with `contacts.manage`)
4. `npm run validate:contacts-security -- --post-m4` GREEN after `111`

**Not authorized for production** until staging post-M4 soak completes without P0 regressions.
