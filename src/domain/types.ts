// Domain entities. Field names mirror the database columns (snake_case) so rows from
// Supabase can be used directly without a mapping layer.

export type UUID = string;
/** ISO calendar date, YYYY-MM-DD (no time zone). */
export type ISODate = string;
/** ISO timestamp with zone. */
export type ISODateTime = string;

export const PALETTE = ['teal', 'violet', 'coral', 'amber', 'sky', 'rose', 'lime', 'indigo', 'emerald', 'fuchsia', 'cyan', 'slate'] as const;
export type PaletteColor = (typeof PALETTE)[number];

export type Locale = 'es' | 'en';

export interface Profile {
  id: UUID;
  display_name: string;
  avatar_color: PaletteColor;
  locale: Locale;
  /** Push preferences (absent in old demo data: treat as on). */
  notify_daily?: boolean;
  notify_due?: boolean;
  notify_damage?: boolean;
  notify_nudge?: boolean;
  notify_cover?: boolean;
  notify_adhoc?: boolean;
  notify_weekly?: boolean;
  /** Quick guide (v0.7): when it was finished or skipped, and which version (0 = used RoomieHub before it). */
  onboarding_completed_at?: ISODateTime | null;
  onboarding_version?: number | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface Apartment {
  id: UUID;
  name: string;
  currency: string;
  timezone: string;
  max_members: number;
  /** Optional modules (v0.7): new apartments start with both off. Absent on an older server. */
  finances_enabled?: boolean;
  shopping_enabled?: boolean;
  created_by: UUID | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

/** owner: one per apartment · admin: helps manage (v0.7) · member. */
export type MemberRole = 'owner' | 'admin' | 'member';

export interface Member {
  apartment_id: UUID;
  user_id: UUID;
  role: MemberRole;
  joined_at: ISODateTime;
  left_at: ISODateTime | null;
  profile: Pick<Profile, 'id' | 'display_name' | 'avatar_color'>;
}

export interface Invitation {
  id: UUID;
  apartment_id: UUID;
  code: string;
  created_by: UUID;
  expires_at: ISODateTime;
  max_uses: number;
  uses: number;
  revoked_at: ISODateTime | null;
  created_at: ISODateTime;
}

export interface InvitationPreview {
  apartment_name: string;
  member_count: number;
  max_members: number;
  expires_at: ISODateTime;
  valid: boolean;
}

export type CategoryScope = 'chore' | 'expense' | 'shopping';

export interface Category {
  id: UUID;
  apartment_id: UUID;
  scope: CategoryScope;
  name: string;
  color: PaletteColor;
  /** Expense categories (v0.7): monthly budget, if any. */
  monthly_budget?: number | null;
  created_at: ISODateTime;
}

/** 'once': a one-off task (due_on), done by one person (rotation_mode 'fixed'). */
export type ChoreFrequency = 'daily' | 'twice_weekly' | 'weekly' | 'biweekly' | 'monthly' | 'custom_days' | 'once';
/** weekly: same person all cycle · per_occurrence: next person every time · fixed: always one person */
export type RotationMode = 'weekly' | 'per_occurrence' | 'fixed';

export interface Chore {
  id: UUID;
  apartment_id: UUID;
  title: string;
  description: string | null;
  category_id: UUID | null;
  frequency: ChoreFrequency;
  /** ISO weekday 1 (Monday) … 7 (Sunday). */
  due_weekday: number;
  rotation_offset: number;
  /** ISO weekdays (1 = Monday) when frequency is 'custom_days'. */
  schedule_days: number[];
  rotation_mode: RotationMode;
  fixed_assignee_id: UUID | null;
  /** Members who take part in this chore's rotation; empty = everyone. */
  participant_ids: UUID[];
  /** Date of a one-off task (frequency 'once'); null for recurring chores. */
  due_on?: ISODate | null;
  /** Steps to tick off while doing it (v0.7; at most 12). */
  checklist?: string[];
  effort: number;
  active: boolean;
  archived_at: ISODateTime | null;
  created_by: UUID | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface RotationSettings {
  apartment_id: UUID;
  member_order: UUID[];
  anchor_week: ISODate;
  auto_generate: boolean;
  repetition_threshold: number;
  last_generated_week: ISODate | null;
  /** Who was away gives back the covered turns afterwards (off by default). */
  compensate_absences?: boolean;
  /** Fair-load window in weeks (4 or 8) and allowed deviation (0.25 = ±25 %). v0.7; absent in older data. */
  fairness_weeks?: number;
  fairness_threshold?: number;
  /** Streaks and achievements (off by default). */
  streaks_enabled?: boolean;
  updated_at: ISODateTime;
}

export type AssignmentStatus = 'pending' | 'done' | 'skipped';

export interface ChoreAssignment {
  id: UUID;
  apartment_id: UUID;
  chore_id: UUID;
  week_start: ISODate;
  occurrence: number;
  rotation_index: number;
  assignee_id: UUID;
  original_assignee_id: UUID;
  due_date: ISODate;
  status: AssignmentStatus;
  completed_at: ISODateTime | null;
  swapped_at: ISODateTime | null;
  /** Offered to anyone who wants to take it (v0.7). */
  offered_at?: ISODateTime | null;
  offered_by?: UUID | null;
  /** Indexes of the chore's checklist steps already done (v0.7). */
  checklist_done?: number[];
  created_at: ISODateTime;
}

export type NewAssignment = Omit<ChoreAssignment, 'id' | 'status' | 'completed_at' | 'swapped_at' | 'created_at'>;

export type SwapRequestStatus = 'pending' | 'accepted' | 'rejected' | 'cancelled' | 'superseded';

/** A proposal to swap two pending turns (v0.8); whoever accepts first gets the swap. */
export interface SwapRequest {
  id: UUID;
  apartment_id: UUID;
  from_assignment_id: UUID;
  to_assignment_id: UUID;
  requested_by: UUID;
  requested_to: UUID;
  reason: string | null;
  status: SwapRequestStatus;
  created_at: ISODateTime;
  responded_at: ISODateTime | null;
}

export interface ChoreCompletion {
  id: UUID;
  apartment_id: UUID;
  assignment_id: UUID;
  completed_by: UUID;
  completed_at: ISODateTime;
  note: string | null;
  /** Optional evidence photo (v0.7). */
  photo_path?: string | null;
  /** Forgiven favor: still completed, but no longer counts as an owed turn (v0.7.1). */
  forgiven_at?: ISODateTime | null;
}

export interface Expense {
  id: UUID;
  apartment_id: UUID;
  description: string;
  amount: number;
  category_id: UUID | null;
  paid_by: UUID;
  spent_on: ISODate;
  split_mode: SplitMode;
  notes: string | null;
  maintenance_report_id: UUID | null;
  /** Photo of the receipt in Storage (v0.7). */
  receipt_path?: string | null;
  /** Created by a recurring expense (v0.7), for that date. */
  recurring_id?: UUID | null;
  occurrence_on?: ISODate | null;
  created_by: UUID;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface ExpenseShare {
  expense_id: UUID;
  apartment_id: UUID;
  user_id: UUID;
  amount: number;
  /** What was entered for this person: exact amount, basis points (10000 = 100 %) or parts. */
  weight?: number | null;
}

/** How an expense is shared (v0.7): equal parts, exact amounts, percentages or weighted parts. */
export type SplitMode = 'equal' | 'exact' | 'percent' | 'shares';

/** Rent, internet…: a template that creates the expense by itself every month or week (v0.7). */
export interface RecurringExpense {
  id: UUID;
  apartment_id: UUID;
  description: string;
  amount: number;
  paid_by: UUID;
  category_id: UUID | null;
  split_mode: SplitMode;
  participants: UUID[];
  weights: number[] | null;
  frequency: 'monthly' | 'weekly';
  anchor_on: ISODate;
  cycles: number;
  next_on: ISODate;
  paused: boolean;
  created_by: UUID;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface Settlement {
  id: UUID;
  apartment_id: UUID;
  from_user: UUID;
  to_user: UUID;
  amount: number;
  settled_on: ISODate;
  note: string | null;
  created_by: UUID;
  created_at: ISODateTime;
  /** v0.7: a payment counts once the receiver confirms it (older ones: confirmed). */
  status?: 'pending' | 'confirmed' | 'rejected';
  responded_at?: ISODateTime | null;
}

export type EventKind = 'event' | 'payment' | 'reminder' | 'maintenance';
export type Recurrence = 'none' | 'weekly' | 'monthly';

export interface CalendarEvent {
  id: UUID;
  apartment_id: UUID;
  title: string;
  description: string | null;
  kind: EventKind;
  starts_at: ISODateTime;
  ends_at: ISODateTime | null;
  all_day: boolean;
  recurrence: Recurrence;
  remind_minutes_before: number | null;
  amount: number | null;
  visibility: 'shared' | 'private';
  created_by: UUID;
  created_at: ISODateTime;
}

export interface ShoppingItem {
  id: UUID;
  apartment_id: UUID;
  name: string;
  quantity: number;
  unit: string | null;
  category_id: UUID | null;
  status: 'pending' | 'purchased';
  assigned_to: UUID | null;
  estimated_price: number | null;
  notes: string | null;
  added_by: UUID;
  purchased_by: UUID | null;
  purchased_at: ISODateTime | null;
  created_at: ISODateTime;
  /** v0.7: whose item it is (null = the house). Optional: older snapshots/servers have none. */
  owner_id?: UUID | null;
  /** v0.7: the expense this purchase became (it is counted once). */
  expense_id?: UUID | null;
}

/** v0.7: a saved shopping list ("Despensa mensual", "Aseo"…). */
export interface ShoppingTemplate {
  id: UUID;
  apartment_id: UUID;
  name: string;
  items: { name: string; quantity: number; unit: string | null }[];
  created_by: UUID;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export type ReportStatus = 'open' | 'in_progress' | 'resolved' | 'closed';
export type ReportPriority = 'low' | 'medium' | 'high' | 'urgent';

export interface MaintenanceReport {
  id: UUID;
  apartment_id: UUID;
  title: string;
  description: string | null;
  location: string | null;
  status: ReportStatus;
  priority: ReportPriority;
  occurred_on: ISODate;
  reported_by: UUID;
  responsible_id: UUID | null;
  photo_paths: string[];
  resolved_at: ISODateTime | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface ActivityLog {
  id: number;
  apartment_id: UUID;
  actor_id: UUID | null;
  entity_type: string;
  entity_id: UUID | null;
  action: string;
  summary: string | null;
  changes: Record<string, { from: unknown; to: unknown }> | null;
  created_at: ISODateTime;
}

/** A roomie is away from home between two dates (both included). */
export interface MemberAbsence {
  id: UUID;
  apartment_id: UUID;
  user_id: UUID;
  starts_on: ISODate;
  ends_on: ISODate;
  note: string | null;
  created_by: UUID | null;
  created_at: ISODateTime;
  /** The roomie gave back the covered turns (or chose not to). */
  settled_at?: ISODateTime | null;
}

/** A roomie reminded someone of a pending turn (one per turn per day). */
export interface ChoreNudge {
  id: UUID;
  apartment_id: UUID;
  assignment_id: UUID;
  sent_by: UUID | null;
  sent_to: UUID;
  sent_on: ISODate;
  created_at: ISODateTime;
}

export type CommentEntity = 'assignment' | 'report' | 'adhoc';

export interface Comment {
  id: UUID;
  apartment_id: UUID;
  entity_type: CommentEntity;
  entity_id: UUID;
  author_id: UUID;
  body: string;
  created_at: ISODateTime;
}

export const REACTION_EMOJIS = ['👍', '🙏', '🎉', '😅', '❤️'] as const;
export type ReactionEmoji = (typeof REACTION_EMOJIS)[number];

export interface Reaction {
  apartment_id: UUID;
  entity_type: CommentEntity;
  entity_id: UUID;
  user_id: UUID;
  emoji: ReactionEmoji;
  created_at: ISODateTime;
}

export type HouseNoteKind = 'wifi' | 'rule' | 'contact' | 'notice';

/** Something pinned on the house board: WiFi, a rule, a useful contact or a notice. */
export interface HouseNote {
  id: UUID;
  apartment_id: UUID;
  kind: HouseNoteKind;
  title: string;
  body: string | null;
  pinned: boolean;
  /** Notices disappear after this date. */
  expires_on: ISODate | null;
  created_by: UUID | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

/** Everything the app needs for one apartment, loaded at once (households are small). */
/** Lifecycle of a task marked for an exact time ("Marcar tarea"). */
export type AdhocStatus = 'planned' | 'in_progress' | 'done' | 'cancelled' | 'not_done';

export interface AdhocTask {
  id: UUID;
  apartment_id: UUID;
  chore_id: UUID | null;
  title: string;
  /** null = available: anyone can take it. */
  assignee_id: UUID | null;
  created_by: UUID;
  scheduled_at: ISODateTime;
  status: AdhocStatus;
  started_at: ISODateTime | null;
  done_at: ISODateTime | null;
  done_by: UUID | null;
  duration_min: number | null;
  note: string | null;
  photo_paths: string[];
  /** A pending rotation turn this task closes when done. */
  linked_assignment_id: UUID | null;
  created_at: ISODateTime;
  updated_at: ISODateTime;
}

export interface Snapshot {
  apartment: Apartment;
  members: Member[];
  invitations: Invitation[];
  categories: Category[];
  rotation: RotationSettings;
  chores: Chore[];
  assignments: ChoreAssignment[];
  completions: ChoreCompletion[];
  expenses: Expense[];
  shares: ExpenseShare[];
  settlements: Settlement[];
  /** Recurring expenses (v0.7; empty on an older server). */
  recurring?: RecurringExpense[];
  shoppingTemplates?: ShoppingTemplate[];
  events: CalendarEvent[];
  shopping: ShoppingItem[];
  reports: MaintenanceReport[];
  /** Optional: snapshots cached by older versions (or a database without the table) have none. */
  absences?: MemberAbsence[];
  /** Reminders sent today and yesterday (optional, like absences). */
  nudges?: ChoreNudge[];
  /** House board (optional, like absences). */
  notes?: HouseNote[];
  /** Tasks with an exact time (optional, like absences). */
  adhoc?: AdhocTask[];
  /** Comments and reactions on turns, reports and tasks (optional, like absences). */
  comments?: Comment[];
  reactions?: Reaction[];
  /** Pending/recent turn swap proposals (v0.8; optional on older servers). */
  swapRequests?: SwapRequest[];
  activity: ActivityLog[];
  fetchedAt: ISODateTime;
}
