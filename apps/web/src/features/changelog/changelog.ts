export type ChangeKind = 'new' | 'improved' | 'fixed'

export type Release = {
  version: string
  date: string
  title: string
  changes: { kind: ChangeKind; text: string }[]
}

/**
 * Newest first. Add an entry here whenever a release is tagged; the page marks
 * the entry matching the running build as "Current".
 */
export const releases: Release[] = [
  { version: 'v2.0.0', date: '2026-12-29', title: 'Kinsen for more than one person', changes: [
    { kind: 'new', text: 'Everyone who signs in now gets their own private budget, assets, PLN readings, subscriptions and settings. Existing data stays with its current owner.' },
    { kind: 'new', text: 'Several people can share one browser. Signing in as someone else opens their own data and never shows yours.' },
    { kind: 'new', text: 'If you run your own server, you can limit it to the accounts you choose.' },
    { kind: 'improved', text: 'Signing in now returns you to the page you opened instead of the Overview.' },
    { kind: 'improved', text: 'The server backs up its database automatically before every upgrade that changes it.' },
  ] },
  { version: 'v1.31.1', date: '2026-12-29', title: 'Blank screen fix', changes: [
    { kind: 'fixed', text: 'The app no longer goes blank when a commitment or an earlier subscription price ended before the budget period being calculated, including the suggestion for your next cycle.' },
  ] },
  { version: 'v1.31.0', date: '2026-12-28', title: 'Faster expense form', changes: [
    { kind: 'new', text: 'Descriptions you used before are suggested as you type.' },
    { kind: 'new', text: 'Search your categories when adding an expense, or create a new one straight from the search.' },
    { kind: 'improved', text: 'On larger screens the expense form is wider, with your categories and what is left in each always in view.' },
    { kind: 'improved', text: 'Saving an expense now shows a clear confirmation before the form closes.' },
  ] },
  { version: 'v1.30.1', date: '2026-12-21', title: 'Smarter payment matching', changes: [
    { kind: 'fixed', text: 'A subscription or commitment no longer shows as overdue when you already logged a matching expense: same amount, same name, and a date near the due date.' },
  ] },
  { version: 'v1.30.0', date: '2026-12-21', title: 'Cold money expenses and category drill-down', changes: [
    { kind: 'new', text: 'Spend from Cold money: pay an expense straight from your Cold money on the Dashboard. Your categories and Safe to spend stay the same.' },
    { kind: 'new', text: 'Cold money expenses appear in the Cold money log on the Budget page.' },
    { kind: 'new', text: 'In Reports, click a category to see its expenses in a table, for the same date range as the report.' },
  ] },
  { version: 'v1.29.0', date: '2026-12-18', title: 'Credit card bill dates', changes: [
    { kind: 'new', text: 'Credit cards now look like cards under Liabilities, showing what you owe and the next statement and due dates.' },
    { kind: 'new', text: 'Set a statement date and payment due date on each credit card. Both are shown on the card.' },
    { kind: 'improved', text: 'Safe to spend now accounts for card bills that fall due before your budget period ends, since that is when the cash actually leaves your account. Charges billed later do not reduce it yet.' },
    { kind: 'improved', text: 'Existing cards keep working as before; edit one to add its bill dates.' },
  ] },
  { version: 'v1.28.1', date: '2026-12-17', title: 'Safe-to-spend matches across devices', changes: [
    { kind: 'fixed', text: 'Safe to spend today now matches between your phone and computer: expenses paid from an account update your cash on every device.' },
    { kind: 'fixed', text: 'Your accounts refresh when you return to the app, so you no longer need to reload to see changes from another device.' },
    { kind: 'fixed', text: 'The daily number recalculates when the date changes, even if the app was left open overnight.' },
  ] },
  { version: 'v1.28.0', date: '2026-12-15', title: 'End-of-cycle budget suggestions', changes: [
    { kind: 'new', text: 'When a budget cycle ends, Kinsen suggests new category amounts based on last month’s spending, with the reason for each change.' },
    { kind: 'new', text: 'A reminder on the dashboard points you to the suggestions. Nothing changes until you review and save.' },
  ] },
  { version: 'v1.27.0', date: '2026-12-10', title: 'Subscription logos and changelog', changes: [
    { kind: 'new', text: 'Subscriptions now show the service logo, found automatically from the name you type.' },
    { kind: 'new', text: 'What’s new page, opened from the version at the bottom left of the sidebar.' },
  ] },
  { version: 'v1.26.0', date: '2026-12-10', title: 'Subscription payments and calculators', changes: [
    { kind: 'new', text: 'Record a subscription payment straight from its row, pre-filled with the amount and account.' },
    { kind: 'new', text: 'Credit card charges and extra calculator apps under Apps.' },
  ] },
  { version: 'v1.25.0', date: '2026-12-10', title: 'Safe-to-spend follows your cash', changes: [
    { kind: 'improved', text: 'Safe-to-spend is capped by the cash you keep for daily use.' },
    { kind: 'improved', text: 'Icon-only mobile navigation with a contextual add button.' },
  ] },
  { version: 'v1.24.0', date: '2026-12-10', title: 'Sync across devices', changes: [
    { kind: 'new', text: 'Subscriptions, preferences and bank-email settings now sync between your devices.' },
  ] },
  { version: 'v1.23.0', date: '2026-12-09', title: 'Lighter server', changes: [
    { kind: 'improved', text: 'The API uses much less memory.' },
  ] },
  { version: 'v1.22.0', date: '2026-12-08', title: 'Mobile settings list', changes: [
    { kind: 'improved', text: 'Settings on mobile are a grouped list you drill into.' },
    { kind: 'fixed', text: 'Editing a commitment now keeps its saved values.' },
  ] },
  { version: 'v1.21.0', date: '2026-12-08', title: 'Smoother navigation', changes: [
    { kind: 'improved', text: 'Sliding indicators and small animations in the sidebar and mobile bar.' },
  ] },
  { version: 'v1.20.1', date: '2026-12-06', title: 'Annual funds polish', changes: [
    { kind: 'improved', text: 'Annual funds page redesigned.' },
    { kind: 'fixed', text: 'Primary buttons in empty states are readable; Reports toolbar aligned.' },
  ] },
  { version: 'v1.20.0', date: '2026-12-06', title: 'Reports redesign', changes: [
    { kind: 'improved', text: 'Reports has an export menu and a top-5 category pulse.' },
  ] },
  { version: 'v1.19.0', date: '2026-12-05', title: 'Floating mobile bar', changes: [
    { kind: 'new', text: 'Liquid-glass floating navigation bar on mobile.' },
  ] },
  { version: 'v1.18.0', date: '2026-12-05', title: 'Commitment display options', changes: [
    { kind: 'new', text: 'Choose whether commitments count in Overview averages and Reports.' },
  ] },
  { version: 'v1.17.1', date: '2026-12-05', title: 'Chart and style fixes', changes: [
    { kind: 'fixed', text: 'PLN chart axis labels, invalid-save toast and shared category colors.' },
  ] },
  { version: 'v1.17.0', date: '2026-12-04', title: 'Cold money', changes: [
    { kind: 'new', text: 'Unassigned budget is tracked as cold money.' },
    { kind: 'new', text: 'The build version appears in Account settings.' },
  ] },
  { version: 'v1.16.0', date: '2026-12-03', title: 'Export PDF from Activity', changes: [
    { kind: 'new', text: 'Export Activity to PDF with a dialog of options.' },
    { kind: 'fixed', text: 'Dashboard subscriptions and search focus.' },
  ] },
  { version: 'v1.15.0', date: '2026-12-03', title: 'PLN sync and annual funds', changes: [
    { kind: 'new', text: 'PLN token readings sync across devices.' },
    { kind: 'improved', text: 'Annual funds page redesigned.' },
  ] },
  { version: 'v1.14.0', date: '2026-12-03', title: 'Reminders and backup', changes: [
    { kind: 'new', text: 'Reminders, backup and restore, bank paste import and annual funds.' },
    { kind: 'new', text: 'Estimated PLN balance.' },
  ] },
  { version: 'v1.13.0', date: '2026-12-03', title: 'Mobile-first expense form', changes: [
    { kind: 'improved', text: 'Faster expense form with category budgets and a default account switch.' },
  ] },
  { version: 'v1.12.0', date: '2026-12-02', title: 'Health gauge zones', changes: [
    { kind: 'new', text: 'Zoned health gauge, weekday/weekend averages and a default paid-from account.' },
  ] },
  { version: 'v1.11.0', date: '2026-12-02', title: 'Streak card', changes: [
    { kind: 'new', text: 'Streak card with health gauge and a safe-to-spend explainer.' },
  ] },
  { version: 'v1.10.0', date: '2026-12-01', title: 'Reports', changes: [
    { kind: 'new', text: 'Reports page with PDF and CSV export.' },
  ] },
  { version: 'v1.9.0', date: '2026-12-01', title: 'Apps menu', changes: [
    { kind: 'new', text: 'Apps menu for the PLN tracker; Budget moved under Manage.' },
  ] },
  { version: 'v1.8.0', date: '2026-12-01', title: 'PDF export and filters', changes: [
    { kind: 'new', text: 'PDF export, Activity day dividers and filters, grouped settings.' },
  ] },
  { version: 'v1.7.0', date: '2026-12-01', title: 'Asset sync', changes: [
    { kind: 'new', text: 'Assets and liabilities sync across devices.' },
    { kind: 'improved', text: 'Activity lists newest first with date and time.' },
  ] },
  { version: 'v1.6.0', date: '2026-11-30', title: 'Asset charts', changes: [
    { kind: 'new', text: 'Asset charts and an insights section.' },
  ] },
  { version: 'v1.5.0', date: '2026-11-30', title: 'Calendar redesign', changes: [
    { kind: 'improved', text: 'Animated calendar day sheet and a simpler budget setup.' },
    { kind: 'fixed', text: 'Over-budget flow and per-category over-budget handling.' },
  ] },
  { version: 'v1.4.0', date: '2026-11-30', title: 'Safer sync', changes: [
    { kind: 'improved', text: 'The server copy is always read, and unsynced local changes are confirmed first.' },
  ] },
  { version: 'v1.3.0', date: '2026-11-29', title: 'Custom mobile bar', changes: [
    { kind: 'new', text: 'Configurable, drag-and-drop mobile bottom bar.' },
  ] },
  { version: 'v1.2.0', date: '2026-11-29', title: 'Spending overview', changes: [
    { kind: 'new', text: 'Spending overview section on the dashboard.' },
  ] },
]
