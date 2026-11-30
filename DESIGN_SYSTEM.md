# DESIGN_SYSTEM

Direction: Zapmail's product UI (inspected live at zapmail.ai, Nov 2026) — white surfaces, thin cool-grey borders, sidebar with small group headings (ours is violet, see below), lavender active state, black primary buttons, compact 14px text, tiny status pills. Structure borrowed from the supplied Reply.io and Apollo screenshots: setup checklist with progress, campaign tabs (Sequence / Leads / Mailboxes / Settings / Activity / Report), vertical step cards with an "Add a step" menu, create-campaign dialog. Own brand and assets only. Implemented in `apps/web/src/app/globals.css` (`@theme` tokens) and `apps/web/src/components/ui`.

## Tokens
| Group | Values |
|---|---|
| Surfaces | canvas `#fafafb`, surface `#ffffff`, sunken `#f3f3f6`, line `#ebebf0`, line-strong `#dcdce4` |
| Text | ink `#14141b`, ink-2 `#55556a`, ink-3 `#8a8a9c` |
| Brand (violet) | 50 `#f2f0ff` (active nav), 100 `#e5e1ff`, 600 `#5a3de6`, 700 `#4a2fc4` |
| Primary button | ink (black); `brand` variant reserved for rare emphasis |
| Status | ok `#17803d`, warn `#a15c07`, danger `#b42318`, info `#1d5fbf` (+ `-bg` tints) |
| Radius | sm 6 (badges), md 8 (controls), lg 12 (cards, dialogs) |
| Type | **Manrope** (UI/body) and **Hedvig Letters Serif** (display), both open-source Google fonts, the same families zapmail.ai ships. Base 14px in-app, 16px public pages. Sentence case, no all-caps labels |

## Implemented components
Button (primary/brand/secondary/ghost/danger), Badge, Input, Textarea, Select, Label, Card, Dialog (native `<dialog>`), Skeleton, EmptyState, Sidebar (grouped, responsive), PageHeader, Add-a-step menu, Step card, If/else lanes.
**App sidebar colour.** The sidebar stays white (the `surface` token) with the lavender active item, like the rest of the app. Three coloured versions were built and shown in the browser and none was accepted, so they were removed: a very dark violet ("too dark"), a pale lavender with dark text, and the lighter violet of the dashboard banner with white text ("not impressed"). If this is revisited, ask what is wanted before building another: the open question is whether a coloured panel is wanted at all, or whether the dashboard needs something else (a coloured header strip, a tinted page background, a coloured active item only).

Theme: light and dark via `[data-theme]` on `<html>` (tokens swap, components unchanged). **Light is the default for everyone**; the operating system's dark-mode setting is deliberately not consulted. A visitor opts into dark with the toggle (sun/moon icon button in the marketing header and on the auth and onboarding screens, a labelled row in the app sidebar, and ⌘K); the choice is stored in localStorage and applied before paint.
Planned: Dropdown, Tabs (route-based), Tooltip, Toast, Table, Date/time pickers (M2+).

## Screens implemented
Home (setup checklist, stats, empty panels), Campaigns (empty list + create dialog), Campaign editor with working Sequence tab (add, edit, reorder, delete, nested if/else, validation, 6 unit tests); other tabs and modules show an explicit "not built yet" state naming the milestone. The sequence draft is in memory only until M6.

## Copy rules (ux-copy)
Buttons start with a verb and name the result ("Create campaign", "Add a step"). Empty states say what it is, why it is empty, how to start. Errors say what happened and how to fix it ("Add a fallback for company, like {{first_name|there}}"). Same word everywhere: campaign, lead, mailbox, step.

## Character and motion (polish pass)
- **Display type:** Instrument Serif for page titles, the Home hero and big stat numerals; Inter for everything else.
- **Hero:** deep violet gradient with dot grid and an animated mini-sequence illustration (decorative, `aria-hidden`).
- **Depth:** layered `shadow-card`, `shadow-lift` on hover/active, inset highlight on primary and brand buttons, gradient logo mark.
- **Motion (all in `globals.css`, all collapsed by `prefers-reduced-motion`):** one staggered `.rise` entrance per page; `.pop-in` for menus, dialogs and new steps; `.flow-line` animated dashed connectors; `.collapsible` height-free expand/collapse; progress ring draw-in; icon-tile pulse rings; press feedback (`active:scale`) on buttons. Motion answers user actions; decorative loops are limited to the hero illustration and empty-state tiles.
- **Builder:** category-coloured step icons (email violet, wait amber, logic blue, lead updates green, stop red), dotted canvas, pulsing entry point.
- **⌘K command palette:** jump to any screen, create a campaign, switch theme; arrow keys and Enter; `combobox`/`listbox` semantics.

## Display type scale (measured from zapmail.ai, 1440px viewport)
`.t-hero` clamp(46px, 7.6vw, 110px) (reduced from zapmail.ai's 135px at the owner's request) / 0.92 / -0.035em · `.t-h2` clamp(40px, 4.03vw, 58px) / 1.04 / -0.026em · `.t-h3` clamp(36px, 3.6vw, 52px) / 1.05 / -0.025em · `.t-h4` 36px / 1.1 / -0.02em · `.t-h5` 26px / 1.15 / -0.015em. Zapmail's other measurements adopted: 40px announcement bar; fixed 68px header that condenses to a blurred pill on scroll; page container max 1456px with 48px side padding; section top padding clamp(80px, 9vw, 140px); hero top padding clamp(110px, 10.2vw, 147px); two-column hero grid 747fr/533fr with 64px gap; hero paragraph 17.28px/500/1.55 max 500px; pill buttons (38px nav, 52px hero). Not copied: their copy, imagery, logos, hero background image or code.

## Homepage section system (from the zapmail.ai reference screenshots)
Order: hero + overlapping product window, how it works (4 steps), **feature row 1** ("One engine. Every lead on their own path.": three clipped panels on grainy gradients), reply-stops-queue timeline, **feature row 2** ("Set limits. Send safely. See the truth.": three full panels, centred in 450px stages), **comparison table** ("Sending is easy. Sending safely isn't.": highlighted NiansMail column, serif row labels), FAQ, closing CTA, **footer with a full-width gradient wordmark**. Each section opens with `SectionIntro` (heading left at 747fr, text and button right at 533fr). Cards are `FeatureCard` (28px radius, 333px or 450px stage, panel with 20px radius). Stage gradients are `.vis-*` classes plus `.grain`. The scrolled header pill is 1100px wide with a violet "Get started →".
Honesty rules for these sections: every panel is an illustrative example, labelled "Example" where it shows numbers; the comparison table describes how NiansMail is designed to behave versus what simple tools commonly do (no named competitors) and says the engine is still being built.

## Smoothness
Plain CSS `scroll-behavior: smooth` (what zapmail.ai uses) with `scroll-padding-top` for the fixed header, disabled under reduced motion. Motion is transform/opacity only; connectors use a travelling gradient instead of animating `background-position`. Header uses one passive, rAF-throttled scroll listener. Judge smoothness on the production build (`web-prod` launch config, `pnpm --filter @niansmail/web start:alt` after `build`), not the dev server. Measured on that build: 129 frames over a 2,600px smooth scroll, 17.1ms average, 17.6ms p95, one slow frame.

## Auth showcase
`AuthShowcase` (login/signup right panel): a state-driven loop (lead enters, email sent, waits 2 days, replies, queued follow-up cancelled) with a travelling lead token, reply toast, ticking counters, drifting light orbs and gentle pointer parallax. Decorative; freezes on its final frame for reduced motion.

## Public pages (marketing and auth)
- `/` marketing homepage: announcement bar stating early development, violet hero with display headline, product window overlapping the hero edge, how-it-works, reply-stops-queue timeline, feature grid, FAQ, closing CTA, footer. Structure follows zapmail.ai; copy and artwork are our own.
- `/login`, `/signup`: split screen, form left, violet promise panel right. Validation uses `@niansmail/shared` schemas (`loginSchema`, `signupSchema`, `passwordStrength`), the same contract the M2 API will use. Messages say how to fix the field. Submitting shows "nothing was sent" until auth exists.
- Rules for public copy: no invented social proof, customer logos, user counts or deliverability numbers; limits stated plainly (no inbox guarantee, no filter evasion, no LinkedIn automation). Left out until they work: social sign-in buttons, forgot-password link, legal links.
- The app lives at `/dashboard`; nothing on the public pages links into it until sign-in works.

## Reference findings (live review, 2026-11-27; patterns only)
- **Zapmail:** light app UI; sidebar groups with small headings; workspace chip on top; lavender active item; black primary buttons; green/violet pills.
- **Instantly:** campaign page = back arrow + name, centered tabs (Analytics, Editor, Leads, Settings), status chip, Launch button. Settings are collapsible cards that show summary chips when closed. Editor: subject field, large body card, variant rail on the right, floating formatting toolbar, "+" between steps. Open and click rates read "Disabled" until tracking is on. Mailbox table: email, tags, type, status, daily sent as `used/limit`, health score, row actions; search plus type/status/tag filters.
- **Apollo:** step cards joined by arrows with editable delay pills; per-step toggle; in-place expansion with A/B tabs and preview-as-contact; add-a-step menu; create-sequence dialog; settings accordions; getting-started checklist.
- **Reply:** four-step onboarding stepper (Company, About you, Team, Outreach); sequences list with a launch checklist; three-pane templates (library tree, list, preview).
Adopted so far: grouped sidebar, checklist, campaign tabs, add-a-step menu, settings accordions with chips, mailbox table shape, dark theme. Next: onboarding stepper (M2), templates three-pane (M6), variants and floating composer toolbar (M6).

## Conventions
- Every screen has loading (Skeleton), empty (EmptyState with a next action), and error states.
- No control without behaviour. Unbuilt modules show an explicit "Not built yet" state naming the milestone.
- Metrics always show how they are known (provider-confirmed, tracked, estimated).
- Button labels name the action ("Save changes", not "Submit"); same verb in toast.
- Keyboard: visible 2px brand focus ring; reduced-motion respected; semantic landmarks (`nav` labelled).
- Responsive: sidebar becomes a toggled drawer below `lg`.

## Sequence builder visual spec (from reference screenshots, built in M6)
Vertical stack of step cards joined by arrows; delay shown as an editable pill between steps; per-step enable toggle; card expands in place with A/B variant tabs and a live preview-as-lead pane (desktop/mobile); "Add a step" between and after steps; if/else shown as two labelled lanes that merge only when logically valid.

## Campaign editor: channel bar and Sending tab
A single slim row of four small pill buttons sits under the campaign name and above the tabs, led by a muted "Add step" label (it wraps to two rows on phones). Pill anatomy: a 20px icon tile in the channel's tone, the name, a 6px status dot (Email amber, LinkedIn blue, WhatsApp and SMS grey) and a "+". The status wording ("No mailbox connected", "Manual tasks only", "Not connected yet") is in the hover title and the accessible name rather than printed on the pill, so the row stays about 28px tall; the Sending tab spells it out in full. A count pill appears once a channel is used; clicking a pill appends a step for that channel. This replaced a first version with four tall cards under a "Channels" heading, which pushed the tabs down the page. The **Sending** tab repeats the four channels as full-width cards (status, what the channel needs, steps using it, and an action that is disabled until the channel exists). Rule: a channel that cannot send is shown as such, never as an option that looks ready.

**Timing in the sequence.** A Wait is a slim one-line row, not a card: amber clock tile, "Wait", a number field, a unit select and "before the next step", with move and delete at the right (on phones the hint drops to its own line). It is edited in place. A message step added after another step brings a 2-day wait with it; where a message follows another step with no wait, the connector shows a dashed amber "No wait. Add a wait" button beside the "+". Under the entry point, a small muted line says when messages go out and links to the Settings tab. Collapsed step cards show their issue count as a number only below the `sm` breakpoint so it never covers the title.

**Trigger card and filters.** The entry point is a card, not a badge: a tile with the trigger's icon, "Starts when" in small muted text, the trigger as one sentence, and a "Who:" line for the entry filter; "Edit" and a chevron open it in place (issue count as a badge when something is missing). Open, it holds a grouped select (Start by hand, When a lead changes, On a schedule, then a disabled "Not available yet" group that names the reason), the fields for the chosen trigger, and the shared condition builder with its top line reworded ("Only start leads that match"). The Filter step reuses the same builder ("Carry on only if the lead matches") and says in its footnote that other leads leave the sequence. **Drag handles.** Steps and waits have a six-dot grip at the left edge (`GripVertical`, 28px target, grab cursor, no touch scrolling on the grip itself). While dragging, the connectors between steps keep their space but fade out so cards slide past cleanly, and the dragged card lifts with a shadow. Keyboard: focus the grip, space or enter to lift, arrows to move, space or enter to drop, escape to cancel; moves are announced in plain words.

