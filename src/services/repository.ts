import type {
  AdhocTask,
  Apartment,
  CalendarEvent,
  Category,
  CategoryScope,
  HouseNote,
  Chore,
  ChoreFrequency,
  Comment,
  CommentEntity,
  ReactionEmoji,
  ISODate,
  Invitation,
  InvitationPreview,
  Locale,
  MaintenanceReport,
  MemberAbsence,
  NewAssignment,
  PaletteColor,
  RecurringExpense,
  SplitMode,
  Profile,
  ReportPriority,
  ReportStatus,
  RotationSettings,
  ShoppingItem,
  ShoppingTemplate,
  Snapshot,
  UUID,
} from '@/domain/types';

export type DataMode = 'supabase' | 'demo';

/** Parts of the snapshot that can be reloaded on their own (realtime changes). */
export type PartKey = Exclude<keyof Snapshot, 'apartment' | 'invitations' | 'rotation' | 'fetchedAt'>;

/**
 * What to reload when a table changes. Tables not listed (members, apartment settings…) change who
 * sees what or the whole picture: they reload everything.
 */
export const TABLE_PARTS: Readonly<Record<string, readonly PartKey[]>> = {
  chores: ['chores'],
  chore_assignments: ['assignments'],
  chore_completions: ['completions', 'assignments'],
  expenses: ['expenses', 'shares'],
  settlements: ['settlements'],
  recurring_expenses: ['recurring'],
  calendar_events: ['events'],
  shopping_items: ['shopping'],
  shopping_templates: ['shoppingTemplates'],
  maintenance_reports: ['reports'],
  member_absences: ['absences'],
  chore_nudges: ['nudges'],
  chore_swap_requests: ['swapRequests'],
  house_notes: ['notes'],
  adhoc_tasks: ['adhoc'],
  comments: ['comments'],
  reactions: ['reactions'],
  activity_logs: ['activity'],
};

/** Parts to reload for these changed tables, or null when only a full reload is right. */
export function partsForTables(tables: readonly string[]): PartKey[] | null {
  if (tables.length === 0) return null;
  const keys = new Set<PartKey>();
  for (const t of tables) {
    const parts = TABLE_PARTS[t];
    if (!parts) return null;
    for (const p of parts) keys.add(p);
  }
  return [...keys];
}

export interface SessionUser {
  id: UUID;
  email: string | null;
}

export interface ChoreInput {
  title: string;
  description: string | null;
  category_id: UUID | null;
  frequency: ChoreFrequency;
  due_weekday: number;
  effort: number;
  rotation_offset?: number;
  schedule_days?: number[];
  rotation_mode?: Chore['rotation_mode'];
  fixed_assignee_id?: UUID | null;
  participant_ids?: UUID[];
  due_on?: ISODate | null;
  checklist?: string[];
  active?: boolean;
}

export type HouseNoteInput = Pick<HouseNote, 'kind' | 'title' | 'body' | 'pinned' | 'expires_on'>;

/** A task for an exact time. Created planned (or in progress); "done" only through completeAdhocTask. */
export type AdhocTaskInput = Pick<AdhocTask, 'title' | 'chore_id' | 'assignee_id' | 'scheduled_at' | 'duration_min' | 'note' | 'linked_assignment_id'> & {
  id?: UUID;
  photo_paths?: string[];
};
export type AdhocTaskPatch = Partial<Omit<AdhocTaskInput, 'id'>> & { status?: Exclude<AdhocTask['status'], 'done'> };

export interface ExpenseInput {
  description: string;
  amount: number;
  paid_by: UUID;
  spent_on: ISODate;
  category_id: UUID | null;
  participants: UUID[];
  notes: string | null;
  maintenance_report_id: UUID | null;
  /** v0.7: how it is shared (default equal) and what was entered per participant, same order. */
  split_mode?: SplitMode;
  weights?: number[] | null;
  receipt_path?: string | null;
}

/** A recurring expense template (v0.7). */
export type RecurringInput = Pick<RecurringExpense, 'description' | 'amount' | 'paid_by' | 'category_id' | 'split_mode' | 'participants' | 'weights' | 'frequency' | 'anchor_on'>;

export interface SettlementInput {
  from_user: UUID;
  to_user: UUID;
  amount: number;
  settled_on: ISODate;
  note: string | null;
}

export type EventInput = Omit<CalendarEvent, 'id' | 'apartment_id' | 'created_by' | 'created_at'>;

export interface ShoppingInput {
  name: string;
  quantity: number;
  unit: string | null;
  category_id: UUID | null;
  assigned_to: UUID | null;
  estimated_price: number | null;
  notes: string | null;
  /** v0.7: whose item it is (null = the house). */
  owner_id?: UUID | null;
}

/** v0.7: purchases that become one expense, split equally between `participants`. */
export interface PurchaseExpenseInput {
  items: UUID[];
  description: string;
  amount: number;
  paid_by: UUID;
  participants: UUID[];
  category_id: UUID | null;
}

export type ShoppingTemplateInput = Pick<ShoppingTemplate, 'name' | 'items'>;

export interface ReportInput {
  title: string;
  description: string | null;
  location: string | null;
  status: ReportStatus;
  priority: ReportPriority;
  occurred_on: ISODate;
  responsible_id: UUID | null;
}

/**
 * Data access contract. The Supabase implementation talks to the real backend (RLS enforced
 * server side); the demo implementation keeps fictitious data in this browser only.
 * Every method either resolves after the server confirmed the change, or rejects.
 */
export interface Repository {
  readonly mode: DataMode;

  // auth
  getSession(): Promise<SessionUser | null>;
  onAuthChange(cb: (user: SessionUser | null, event: string) => void): () => void;
  signUp(input: { email: string; password: string; displayName: string; locale: Locale }): Promise<{ needsConfirmation: boolean }>;
  signIn(email: string, password: string): Promise<void>;
  signOut(): Promise<void>;
  requestPasswordReset(email: string): Promise<void>;
  updatePassword(password: string): Promise<void>;

  // profile
  getProfile(userId: UUID): Promise<Profile | null>;
  updateProfile(userId: UUID, patch: Partial<Pick<Profile, 'display_name' | 'avatar_color' | 'locale' | 'notify_daily' | 'notify_due' | 'notify_damage' | 'notify_nudge' | 'notify_cover' | 'notify_adhoc' | 'notify_weekly' | 'onboarding_completed_at' | 'onboarding_version'>>): Promise<void>;

  // push notifications (this device)
  savePushSubscription(sub: { endpoint: string; p256dh: string; auth: string; userAgent: string | null }): Promise<void>;
  deletePushSubscription(endpoint: string): Promise<void>;
  /** Ask the server to send a test notification to all of my devices; resolves to how many got it. */
  sendTestNotification(): Promise<number>;

  // apartments & membership
  listMyApartments(userId: UUID): Promise<Apartment[]>;
  createApartment(name: string, currency: string): Promise<UUID>;
  updateApartment(id: UUID, patch: Partial<Pick<Apartment, 'name' | 'currency' | 'max_members'>>): Promise<void>;
  deleteApartment(id: UUID): Promise<void>;
  previewInvitation(code: string): Promise<InvitationPreview | null>;
  acceptInvitation(code: string): Promise<UUID>;
  createInvitation(apartmentId: UUID, opts: { days: number; maxUses: number }): Promise<Invitation>;
  revokeInvitation(id: UUID): Promise<void>;
  leaveApartment(apartmentId: UUID): Promise<void>;
  removeMember(apartmentId: UUID, userId: UUID): Promise<void>;
  transferOwnership(apartmentId: UUID, userId: UUID): Promise<void>;
  /** Owner only: make a roomie admin or back to member. */
  setMemberRole(apartmentId: UUID, userId: UUID, role: 'admin' | 'member'): Promise<void>;
  /** Owner or admin: switch Finances / Groceries for the whole apartment (v0.7). */
  setApartmentModules(apartmentId: UUID, patch: { finances?: boolean; shopping?: boolean }): Promise<void>;

  loadSnapshot(apartmentId: UUID): Promise<Snapshot>;
  /** Reload only the parts affected by these changed tables (everything when unsure). */
  loadParts(apartmentId: UUID, tables: readonly string[]): Promise<Partial<Snapshot>>;
  /** Notify when another device changes this apartment's data (: which one, when known). */
  subscribe(apartmentId: UUID, onChange: (table?: string) => void): () => void;

  // categories
  createCategory(apartmentId: UUID, input: { scope: CategoryScope; name: string; color: PaletteColor }): Promise<Category>;
  updateCategory(id: UUID, patch: { name?: string; color?: PaletteColor; monthly_budget?: number | null }): Promise<void>;
  deleteCategory(id: UUID): Promise<void>;

  // chores & rotation
  createChore(apartmentId: UUID, input: ChoreInput): Promise<Chore>;
  updateChore(id: UUID, patch: Partial<ChoreInput> & { archived_at?: string | null }): Promise<void>;
  updateRotation(apartmentId: UUID, patch: Partial<Pick<RotationSettings, 'member_order' | 'anchor_week' | 'auto_generate' | 'repetition_threshold' | 'last_generated_week' | 'compensate_absences' | 'fairness_weeks' | 'fairness_threshold' | 'streaks_enabled'>>): Promise<void>;
  insertAssignments(rows: NewAssignment[]): Promise<void>;
  /** Remove PENDING assignments from `weekStart` on (only that week unless `onwards`), optionally of one chore. Done ones stay. */
  deletePendingAssignments(apartmentId: UUID, weekStart: ISODate, opts?: { choreId?: UUID; onwards?: boolean; includeSkipped?: boolean }): Promise<void>;
  /** Permanently delete a chore and all of its turns (only used when it has no completed history). */
  deleteChore(id: UUID): Promise<void>;
  completeAssignment(apartmentId: UUID, assignmentId: UUID, note: string | null, completedBy?: UUID): Promise<void>;
  uncompleteAssignment(assignmentId: UUID): Promise<void>;
  /** Mark one or more completed turns as forgiven so they no longer count as owed favors. */
  forgiveFavors(assignmentIds: UUID[]): Promise<number>;
  setAssignmentSkipped(assignmentId: UUID, skipped: boolean): Promise<void>;
  swapAssignments(a: UUID, b: UUID): Promise<void>;
  /** Propose swapping `fromAssignmentId` with one or more pending turns (notifies each roomie). */
  requestSwap(fromAssignmentId: UUID, toAssignmentIds: UUID[], reason: string | null): Promise<UUID[]>;
  /** Accept or reject a pending swap request; first accept wins and supersedes other pending proposals. */
  respondSwapRequest(requestId: UUID, accept: boolean): Promise<'accepted' | 'rejected' | 'already_resolved' | 'no_longer_valid'>;
  /** Withdraw a pending swap request I sent. */
  cancelSwapRequest(requestId: UUID): Promise<void>;
  /** Give pending turns to someone else (covering for an absent roomie, or handing them back). */
  reassignAssignments(changes: { id: UUID; assignee_id: UUID }[]): Promise<void>;
  /** Remind whoever has a pending turn (push). 'already' when someone did it today. */
  nudgeAssignment(assignmentId: UUID): Promise<'sent' | 'already'>;
  /** Offer my pending turn to anyone (or withdraw the offer). */
  offerAssignment(assignmentId: UUID, offer: boolean): Promise<void>;
  /** Take a turn someone offered: it becomes mine. */
  takeAssignment(assignmentId: UUID): Promise<void>;
  /** Tick or untick a checklist step of a pending turn; resolves to the steps done. */
  setChecklistItem(assignmentId: UUID, index: number, done: boolean): Promise<number[]>;
  /** Attach (or clear) the evidence photo of a turn I completed. */
  setCompletionPhoto(assignmentId: UUID, path: string | null): Promise<void>;
  /** Tell whoever now covers these turns (push). Best effort: never throws. */
  notifyCover(assignmentIds: UUID[]): Promise<void>;

  // away from home
  addAbsence(apartmentId: UUID, input: { user_id: UUID; starts_on: ISODate; ends_on: ISODate; note: string | null }): Promise<MemberAbsence>;
  deleteAbsence(id: UUID): Promise<void>;
  /** Close an absence after coming back: hand over the given turns (as agreed swaps) and mark it settled. */
  settleAbsence(id: UUID, changes: { id: UUID; assignee_id: UUID }[]): Promise<void>;

  // tasks with an exact time
  createAdhocTask(apartmentId: UUID, input: AdhocTaskInput): Promise<AdhocTask>;
  /** Reschedule, reassign, start, cancel, mark not done or reopen (back to planned). */
  updateAdhocTask(id: UUID, patch: AdhocTaskPatch): Promise<void>;
  /** Mark done (now, or `doneAt` for "ya la hice") and close the linked pending turn. */
  completeAdhocTask(id: UUID, doneAt: string | null): Promise<void>;
  deleteAdhocTask(id: UUID): Promise<void>;

  // comments & reactions
  addComment(apartmentId: UUID, entity: CommentEntity, entityId: UUID, body: string): Promise<Comment>;
  deleteComment(id: UUID): Promise<void>;
  /** Add my reaction, or remove it if I had already reacted with that emoji. */
  toggleReaction(apartmentId: UUID, entity: CommentEntity, entityId: UUID, emoji: ReactionEmoji): Promise<void>;

  // house board
  createNote(apartmentId: UUID, input: HouseNoteInput): Promise<HouseNote>;
  updateNote(id: UUID, input: Partial<HouseNoteInput>): Promise<void>;
  deleteNote(id: UUID): Promise<void>;

  // finances
  createExpense(apartmentId: UUID, input: ExpenseInput): Promise<UUID>;
  updateExpense(id: UUID, input: ExpenseInput): Promise<void>;
  deleteExpense(id: UUID): Promise<void>;
  createSettlement(apartmentId: UUID, input: SettlementInput): Promise<void>;
  deleteSettlement(id: UUID): Promise<void>;
  /** The receiver confirms (or rejects) a payment noted by someone else (v0.7). */
  respondSettlement(id: UUID, accept: boolean): Promise<void>;
  createRecurring(apartmentId: UUID, input: RecurringInput): Promise<void>;
  updateRecurring(id: UUID, patch: Partial<RecurringInput> & { paused?: boolean }): Promise<void>;
  deleteRecurring(id: UUID): Promise<void>;
  /** Create the recurring expenses that are due; returns how many were created. */
  generateRecurring(apartmentId: UUID): Promise<number>;

  // calendar
  createEvent(apartmentId: UUID, input: EventInput): Promise<void>;
  updateEvent(id: UUID, input: EventInput): Promise<void>;
  deleteEvent(id: UUID): Promise<void>;

  // shopping
  createShoppingItem(apartmentId: UUID, input: ShoppingInput): Promise<void>;
  updateShoppingItem(id: UUID, input: Partial<ShoppingInput>): Promise<void>;
  setPurchased(item: Pick<ShoppingItem, 'id'>, purchased: boolean, userId: UUID): Promise<void>;
  deleteShoppingItem(id: UUID): Promise<void>;
  /** Several at once (quick add of a whole line, a template). */
  createShoppingItems(apartmentId: UUID, inputs: ShoppingInput[]): Promise<void>;
  /** Turn purchases into one expense; each purchase can be in only one (v0.7). */
  shoppingToExpense(apartmentId: UUID, input: PurchaseExpenseInput): Promise<UUID>;
  createShoppingTemplate(apartmentId: UUID, input: ShoppingTemplateInput): Promise<void>;
  updateShoppingTemplate(id: UUID, patch: Partial<ShoppingTemplateInput>): Promise<void>;
  deleteShoppingTemplate(id: UUID): Promise<void>;

  // maintenance
  createReport(apartmentId: UUID, input: ReportInput): Promise<MaintenanceReport>;
  updateReport(id: UUID, input: Partial<ReportInput> & { photo_paths?: string[] }): Promise<void>;
  deleteReport(id: UUID): Promise<void>;
  uploadPhoto(apartmentId: UUID, reportId: UUID, file: Blob): Promise<string>;
  photoUrl(path: string): Promise<string>;
  deletePhoto(path: string): Promise<void>;
}
