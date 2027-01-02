import type { PostgrestError, SupabaseClient } from '@supabase/supabase-js';
import { env } from '@/config/env';
import type {
  ActivityLog,
  AdhocTask,
  Apartment,
  CalendarEvent,
  Category,
  Chore,
  ChoreAssignment,
  ChoreCompletion,
  ChoreNudge,
  Comment,
  CommentEntity,
  Expense,
  ExpenseShare,
  HouseNote,
  Invitation,
  InvitationPreview,
  MaintenanceReport,
  Member,
  MemberAbsence,
  Profile,
  Reaction,
  ReactionEmoji,
  RotationSettings,
  RecurringExpense,
  Settlement,
  ShoppingItem,
  ShoppingTemplate,
  Snapshot,
  SwapRequest,
  UUID,
} from '@/domain/types';
import { getSupabase } from '@/lib/supabase';
import { partsForTables, type PartKey, type RecurringInput, type Repository, type SessionUser } from './repository';

const PAGE = 1000;

/** A server still on 0.6 has no owner column: send it only when there is an owner. */
function withoutEmptyOwner<T extends { owner_id?: UUID | null }>(input: T): T {
  if (input.owner_id) return input;
  const { owner_id: _drop, ...rest } = input;
  return rest as T;
}
const PHOTO_BUCKET = 'maintenance-photos';
const REALTIME_TABLES = [
  'apartment_members',
  'chores',
  'chore_assignments',
  'chore_completions',
  'expenses',
  'settlements',
  'recurring_expenses',
  'calendar_events',
  'shopping_items',
  'shopping_templates',
  'maintenance_reports',
  'member_absences',
  'chore_nudges',
  'chore_swap_requests',
  'house_notes',
  'adhoc_tasks',
  'comments',
  'reactions',
  'activity_logs',
] as const;

function check<T>(result: { data: T; error: PostgrestError | null }): T {
  if (result.error) throw result.error;
  return result.data;
}

const toNum = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** PostgREST caps responses (1000 rows by default): page through larger tables. */
async function fetchAll<T>(build: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: PostgrestError | null }>): Promise<T[]> {
  const rows: T[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await build(from, from + PAGE - 1);
    if (error) throw error;
    rows.push(...(data ?? []));
    if (!data || data.length < PAGE) return rows;
  }
}

export class SupabaseRepository implements Repository {
  readonly mode = 'supabase' as const;
  private readonly sb: SupabaseClient;

  constructor(client?: SupabaseClient) {
    this.sb = client ?? getSupabase();
  }

  // ---------------------------------------------------------------- auth
  async getSession(): Promise<SessionUser | null> {
    const { data } = await this.sb.auth.getSession();
    const user = data.session?.user;
    return user ? { id: user.id, email: user.email ?? null } : null;
  }

  onAuthChange(cb: (user: SessionUser | null, event: string) => void) {
    const { data } = this.sb.auth.onAuthStateChange((event, session) => {
      const user = session?.user;
      cb(user ? { id: user.id, email: user.email ?? null } : null, event);
    });
    return () => data.subscription.unsubscribe();
  }

  async signUp(input: { email: string; password: string; displayName: string; locale: 'es' | 'en' }) {
    const { data, error } = await this.sb.auth.signUp({
      email: input.email,
      password: input.password,
      options: {
        data: { display_name: input.displayName, locale: input.locale },
        emailRedirectTo: `${env.appUrl}/login`,
      },
    });
    if (error) throw error;
    return { needsConfirmation: !data.session };
  }

  async signIn(email: string, password: string) {
    const { error } = await this.sb.auth.signInWithPassword({ email, password });
    if (error) throw error;
  }

  async signOut() {
    const { error } = await this.sb.auth.signOut();
    if (error) throw error;
  }

  async requestPasswordReset(email: string) {
    const { error } = await this.sb.auth.resetPasswordForEmail(email, { redirectTo: `${env.appUrl}/reset-password` });
    if (error) throw error;
  }

  async updatePassword(password: string) {
    const { error } = await this.sb.auth.updateUser({ password });
    if (error) throw error;
  }

  // ---------------------------------------------------------------- profile
  async getProfile(userId: UUID): Promise<Profile | null> {
    return check(await this.sb.from('profiles').select('*').eq('id', userId).maybeSingle()) as Profile | null;
  }

  async updateProfile(userId: UUID, patch: Parameters<Repository['updateProfile']>[1]) {
    check(await this.sb.from('profiles').update(patch).eq('id', userId));
  }

  // ---------------------------------------------------------------- push
  async savePushSubscription(sub: { endpoint: string; p256dh: string; auth: string; userAgent: string | null }) {
    check(await this.sb.rpc('save_push_subscription', { p_endpoint: sub.endpoint, p_p256dh: sub.p256dh, p_auth: sub.auth, p_user_agent: sub.userAgent }));
  }
  async deletePushSubscription(endpoint: string) {
    check(await this.sb.from('push_subscriptions').delete().eq('endpoint', endpoint));
  }
  async sendTestNotification() {
    const { data, error } = await this.sb.functions.invoke<{ sent: number }>('notify', { body: { job: 'test' } });
    if (error) throw error;
    return data?.sent ?? 0;
  }

  // ---------------------------------------------------------------- apartments
  async listMyApartments(userId: UUID): Promise<Apartment[]> {
    const rows = check(
      await this.sb.from('apartment_members').select('apartment:apartments(*)').eq('user_id', userId).is('left_at', null),
    ) as unknown as { apartment: Apartment | null }[];
    return rows.map((r) => r.apartment).filter((a): a is Apartment => a !== null);
  }

  async createApartment(name: string, currency: string): Promise<UUID> {
    return check(await this.sb.rpc('create_apartment', { p_name: name, p_currency: currency })) as UUID;
  }

  async updateApartment(id: UUID, patch: Partial<Pick<Apartment, 'name' | 'currency' | 'max_members'>>) {
    check(await this.sb.from('apartments').update(patch).eq('id', id));
  }

  async deleteApartment(id: UUID) {
    check(await this.sb.from('apartments').delete().eq('id', id));
  }

  async previewInvitation(code: string): Promise<InvitationPreview | null> {
    const rows = check(await this.sb.rpc('invitation_preview', { p_code: code })) as InvitationPreview[] | null;
    return rows?.[0] ?? null;
  }

  async acceptInvitation(code: string): Promise<UUID> {
    return check(await this.sb.rpc('accept_invitation', { p_code: code })) as UUID;
  }

  async createInvitation(apartmentId: UUID, opts: { days: number; maxUses: number }): Promise<Invitation> {
    const expires = new Date(Date.now() + opts.days * 86_400_000).toISOString();
    return check(
      await this.sb
        .from('invitations')
        .insert({ apartment_id: apartmentId, expires_at: expires, max_uses: opts.maxUses })
        .select('*')
        .single(),
    ) as Invitation;
  }

  async revokeInvitation(id: UUID) {
    check(await this.sb.from('invitations').update({ revoked_at: new Date().toISOString() }).eq('id', id));
  }

  async leaveApartment(apartmentId: UUID) {
    check(await this.sb.rpc('leave_apartment', { p_apartment: apartmentId }));
  }

  async removeMember(apartmentId: UUID, userId: UUID) {
    check(await this.sb.rpc('remove_member', { p_apartment: apartmentId, p_user: userId }));
  }

  async transferOwnership(apartmentId: UUID, userId: UUID) {
    check(await this.sb.rpc('transfer_ownership', { p_apartment: apartmentId, p_user: userId }));
  }

  async setApartmentModules(apartmentId: UUID, patch: { finances?: boolean; shopping?: boolean }) {
    check(await this.sb.rpc('set_apartment_modules', { p_apartment: apartmentId, p_finances: patch.finances ?? null, p_shopping: patch.shopping ?? null }));
  }

  async setMemberRole(apartmentId: UUID, userId: UUID, role: 'admin' | 'member') {
    check(await this.sb.rpc('set_member_role', { p_apartment: apartmentId, p_user: userId, p_role: role }));
  }

  /** One loader per part of the snapshot, so realtime changes reload only what changed. */
  private partLoaders(apartmentId: UUID): { [K in PartKey]: () => Promise<Snapshot[K]> } {
    const sb = this.sb;
    const byApt = (table: string, select = '*') => sb.from(table).select(select).eq('apartment_id', apartmentId);
    type Row = Record<string, unknown>;
    const daysAgo = (n: number) => new Date(Date.now() - n * 86_400_000).toISOString();
    // tables added in v0.6+ are tolerated if missing (the app must not break on an older database)
    const tolerant = <T,>(q: PromiseLike<{ data: unknown; error: PostgrestError | null }>) => Promise.resolve(q).then((r) => (r.error ? [] : (r.data as T[])));
    return {
      members: async () => (await byApt('apartment_members', '*, profile:profiles(id, display_name, avatar_color)').order('joined_at').then(check)) as unknown as Member[],
      categories: async () => ((await byApt('categories').order('name').then(check)) as unknown as Row[]).map((c) => ({ ...c, monthly_budget: toNum(c.monthly_budget) })) as unknown as Category[],
      chores: async () => (await byApt('chores').order('created_at').then(check)) as unknown as Chore[],
      assignments: async () => (await fetchAll((f, t) => byApt('chore_assignments').order('week_start', { ascending: false }).order('id').range(f, t))) as unknown as ChoreAssignment[],
      completions: async () => (await fetchAll((f, t) => byApt('chore_completions').order('completed_at', { ascending: false }).order('id').range(f, t))) as unknown as ChoreCompletion[],
      expenses: async () =>
        ((await fetchAll((f, t) => byApt('expenses').order('spent_on', { ascending: false }).order('id').range(f, t))) as unknown as Row[]).map((e) => ({ ...e, amount: Number(e.amount) })) as unknown as Expense[],
      shares: async () =>
        ((await fetchAll((f, t) => byApt('expense_shares').order('expense_id').order('user_id').range(f, t))) as unknown as Row[]).map((s) => ({ ...s, amount: Number(s.amount), weight: toNum(s.weight) })) as unknown as ExpenseShare[],
      settlements: async () =>
        ((await fetchAll((f, t) => byApt('settlements').order('settled_on', { ascending: false }).order('id').range(f, t))) as unknown as Row[]).map((s) => ({ ...s, amount: Number(s.amount) })) as unknown as Settlement[],
      events: async () =>
        ((await fetchAll((f, t) => byApt('calendar_events').order('starts_at').order('id').range(f, t))) as unknown as Row[]).map((e) => ({ ...e, amount: toNum(e.amount) })) as unknown as CalendarEvent[],
      shopping: async () =>
        ((await fetchAll((f, t) => byApt('shopping_items').order('created_at', { ascending: false }).order('id').range(f, t))) as unknown as Row[]).map((s) => ({
          ...s,
          quantity: Number(s.quantity),
          estimated_price: toNum(s.estimated_price),
        })) as unknown as ShoppingItem[],
      recurring: async () =>
        (await tolerant<Row>(byApt('recurring_expenses').order('next_on'))).map((r) => ({
          ...r,
          amount: Number(r.amount),
          weights: Array.isArray(r.weights) ? (r.weights as unknown[]).map(Number) : null,
        })) as unknown as RecurringExpense[],
      shoppingTemplates: () => tolerant<ShoppingTemplate>(byApt('shopping_templates').order('name')),
      reports: async () => (await byApt('maintenance_reports').order('created_at', { ascending: false }).then(check)) as unknown as MaintenanceReport[],
      activity: async () => (await byApt('activity_logs').order('created_at', { ascending: false }).limit(300).then(check)) as unknown as ActivityLog[],
      // recent and future absences only
      absences: () => tolerant<MemberAbsence>(byApt('member_absences').gte('ends_on', daysAgo(60).slice(0, 10)).order('starts_on')),
      // reminders of the last two days (enough to show "reminded today" in any time zone)
      nudges: () => tolerant<ChoreNudge>(byApt('chore_nudges').gte('sent_on', daysAgo(2).slice(0, 10))),
      // swap requests of the last 30 days (pending + recent outcomes)
      swapRequests: () => tolerant<SwapRequest>(byApt('chore_swap_requests').gte('created_at', daysAgo(30)).order('created_at', { ascending: false })),
      notes: () => tolerant<HouseNote>(byApt('house_notes').order('pinned', { ascending: false }).order('created_at', { ascending: false })),
      // tasks of the last 60 days and upcoming ones
      adhoc: () => tolerant<AdhocTask>(byApt('adhoc_tasks').gte('scheduled_at', daysAgo(60)).order('scheduled_at')),
      // comments and reactions of the last 90 days
      comments: () => tolerant<Comment>(byApt('comments').gte('created_at', daysAgo(90)).order('created_at').limit(2000)),
      reactions: () => tolerant<Reaction>(byApt('reactions').gte('created_at', daysAgo(90)).limit(5000)),
    };
  }

  async loadSnapshot(apartmentId: UUID): Promise<Snapshot> {
    const sb = this.sb;
    const loaders = this.partLoaders(apartmentId);
    const keys = Object.keys(loaders) as PartKey[];
    const [apartment, invitations, rotation, ...parts] = await Promise.all([
      sb.from('apartments').select('*').eq('id', apartmentId).single().then(check),
      sb
        .from('invitations')
        .select('*')
        .eq('apartment_id', apartmentId)
        .is('revoked_at', null)
        .gt('expires_at', new Date().toISOString())
        .order('created_at', { ascending: false })
        .then(check),
      sb.from('rotation_settings').select('*').eq('apartment_id', apartmentId).single().then(check),
      ...keys.map((k) => loaders[k]()),
    ]);
    return {
      apartment: apartment as Apartment,
      invitations: invitations as unknown as Invitation[],
      rotation: rotation as RotationSettings,
      ...(Object.fromEntries(keys.map((k, i) => [k, parts[i]])) as Pick<Snapshot, PartKey>),
      fetchedAt: new Date().toISOString(),
    };
  }

  async loadParts(apartmentId: UUID, tables: readonly string[]): Promise<Partial<Snapshot>> {
    const keys = partsForTables(tables);
    if (!keys) return this.loadSnapshot(apartmentId);
    const loaders = this.partLoaders(apartmentId);
    const values = await Promise.all(keys.map((k) => loaders[k]()));
    return { ...Object.fromEntries(keys.map((k, i) => [k, values[i]])), fetchedAt: new Date().toISOString() };
  }

  subscribe(apartmentId: UUID, onChange: (table?: string) => void) {
    const channel = this.sb.channel(`apartment:${apartmentId}`);
    for (const table of REALTIME_TABLES) {
      channel.on('postgres_changes', { event: '*', schema: 'public', table, filter: `apartment_id=eq.${apartmentId}` }, () => onChange(table));
    }
    // modules switched on/off (v0.7): not a part, so everything reloads
    channel.on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'apartments', filter: `id=eq.${apartmentId}` }, () => onChange('apartments'));
    channel.subscribe();
    return () => {
      void this.sb.removeChannel(channel);
    };
  }

  // ---------------------------------------------------------------- categories
  async createCategory(apartmentId: UUID, input: Pick<Category, 'scope' | 'name' | 'color'>): Promise<Category> {
    return check(await this.sb.from('categories').insert({ apartment_id: apartmentId, ...input }).select('*').single()) as Category;
  }
  async updateCategory(id: UUID, patch: Parameters<Repository['updateCategory']>[1]) {
    check(await this.sb.from('categories').update(patch).eq('id', id));
  }
  async deleteCategory(id: UUID) {
    check(await this.sb.from('categories').delete().eq('id', id));
  }

  // ---------------------------------------------------------------- chores
  async createChore(apartmentId: UUID, input: Parameters<Repository['createChore']>[1]): Promise<Chore> {
    return check(await this.sb.from('chores').insert({ apartment_id: apartmentId, ...input }).select('*').single()) as Chore;
  }
  async updateChore(id: UUID, patch: Parameters<Repository['updateChore']>[1]) {
    check(await this.sb.from('chores').update(patch).eq('id', id));
  }
  async updateRotation(apartmentId: UUID, patch: Parameters<Repository['updateRotation']>[1]) {
    check(await this.sb.from('rotation_settings').update(patch).eq('apartment_id', apartmentId));
  }
  async insertAssignments(rows: Parameters<Repository['insertAssignments']>[0]) {
    if (rows.length === 0) return;
    // ignoreDuplicates: two roomies generating the same week at once is harmless
    check(await this.sb.from('chore_assignments').upsert(rows, { onConflict: 'chore_id,week_start,occurrence', ignoreDuplicates: true }));
  }
  async deletePendingAssignments(apartmentId: UUID, weekStart: string, opts: { choreId?: UUID; onwards?: boolean; includeSkipped?: boolean } = {}) {
    let q = this.sb.from('chore_assignments').delete().eq('apartment_id', apartmentId).in('status', opts.includeSkipped ? ['pending', 'skipped'] : ['pending']);
    q = opts.onwards ? q.gte('week_start', weekStart) : q.eq('week_start', weekStart);
    if (opts.choreId) q = q.eq('chore_id', opts.choreId);
    check(await q);
  }
  async deleteChore(id: UUID) {
    // turns and completions are removed by ON DELETE CASCADE
    check(await this.sb.from('chores').delete().eq('id', id));
  }
  async completeAssignment(apartmentId: UUID, assignmentId: UUID, note: string | null, completedBy?: UUID) {
    if (completedBy) {
      check(await this.sb.rpc('complete_assignment_for', { p_assignment: assignmentId, p_completed_by: completedBy, p_note: note }));
      return;
    }
    check(await this.sb.from('chore_completions').insert({ apartment_id: apartmentId, assignment_id: assignmentId, note }));
  }
  async uncompleteAssignment(assignmentId: UUID) {
    check(await this.sb.from('chore_completions').delete().eq('assignment_id', assignmentId));
  }
  async forgiveFavors(assignmentIds: UUID[]) {
    if (assignmentIds.length === 0) return 0;
    const { data, error } = await this.sb.rpc('forgive_favors', { p_assignment_ids: assignmentIds });
    if (error) throw error;
    return Number(data ?? 0);
  }
  async setAssignmentSkipped(assignmentId: UUID, skipped: boolean) {
    check(
      await this.sb
        .from('chore_assignments')
        .update({ status: skipped ? 'skipped' : 'pending' })
        .eq('id', assignmentId)
        .neq('status', 'done'),
    );
  }
  async swapAssignments(a: UUID, b: UUID) {
    check(await this.sb.rpc('swap_assignments', { p_a: a, p_b: b }));
  }
  async requestSwap(fromAssignmentId: UUID, toAssignmentIds: UUID[], reason: string | null): Promise<UUID[]> {
    const data = check(
      await this.sb.rpc('request_swap', { p_from_assignment: fromAssignmentId, p_to_assignments: toAssignmentIds, p_reason: reason }),
    );
    return (data as UUID[] | null) ?? [];
  }
  async respondSwapRequest(requestId: UUID, accept: boolean) {
    const data = check(await this.sb.rpc('respond_swap_request', { p_request: requestId, p_accept: accept }));
    return (data as 'accepted' | 'rejected' | 'already_resolved' | 'no_longer_valid') ?? 'already_resolved';
  }
  async cancelSwapRequest(requestId: UUID) {
    check(await this.sb.rpc('cancel_swap_request', { p_request: requestId }));
  }
  async reassignAssignments(changes: { id: UUID; assignee_id: UUID }[]) {
    // a handful of turns at most: one small update each, only while still pending
    for (const c of changes) {
      check(await this.sb.from('chore_assignments').update({ assignee_id: c.assignee_id }).eq('id', c.id).eq('status', 'pending'));
    }
  }

  async nudgeAssignment(assignmentId: UUID) {
    const { data, error } = await this.sb.rpc('nudge_assignment', { p_assignment: assignmentId });
    if (error) throw error;
    return data === 'already' ? ('already' as const) : ('sent' as const);
  }
  async offerAssignment(assignmentId: UUID, offer: boolean) {
    check(await this.sb.rpc('offer_assignment', { p_assignment: assignmentId, p_offer: offer }));
  }
  async takeAssignment(assignmentId: UUID) {
    check(await this.sb.rpc('take_assignment', { p_assignment: assignmentId }));
  }
  async setChecklistItem(assignmentId: UUID, index: number, done: boolean) {
    const data = check(await this.sb.rpc('set_checklist_item', { p_assignment: assignmentId, p_index: index, p_done: done }));
    return ((data as number[] | null) ?? []).map(Number);
  }
  async setCompletionPhoto(assignmentId: UUID, path: string | null) {
    check(await this.sb.rpc('set_completion_photo', { p_assignment: assignmentId, p_path: path }));
  }
  async notifyCover(assignmentIds: UUID[]) {
    if (assignmentIds.length === 0) return;
    // best effort: the turns are already reorganised, a missing notice must not look like a failure
    try {
      await this.sb.rpc('notify_cover', { p_assignment_ids: assignmentIds });
    } catch {
      // ignore
    }
  }

  // ---------------------------------------------------------------- away from home
  async addAbsence(apartmentId: UUID, input: Parameters<Repository['addAbsence']>[1]): Promise<MemberAbsence> {
    return check(await this.sb.from('member_absences').insert({ apartment_id: apartmentId, ...input }).select('*').single()) as MemberAbsence;
  }
  async deleteAbsence(id: UUID) {
    check(await this.sb.from('member_absences').delete().eq('id', id));
  }
  async settleAbsence(id: UUID, changes: { id: UUID; assignee_id: UUID }[]) {
    const now = new Date().toISOString();
    // handed over as agreed swaps (swapped_at), so later absence changes never undo them
    for (const c of changes) {
      check(await this.sb.from('chore_assignments').update({ assignee_id: c.assignee_id, swapped_at: now }).eq('id', c.id).eq('status', 'pending'));
    }
    check(await this.sb.from('member_absences').update({ settled_at: now }).eq('id', id));
  }

  // ---------------------------------------------------------------- tasks with an exact time
  async createAdhocTask(apartmentId: UUID, input: Parameters<Repository['createAdhocTask']>[1]): Promise<AdhocTask> {
    const user = await this.getSession();
    return check(
      await this.sb.from('adhoc_tasks').insert({ apartment_id: apartmentId, created_by: user?.id, ...input }).select('*').single(),
    ) as AdhocTask;
  }
  async updateAdhocTask(id: UUID, patch: Parameters<Repository['updateAdhocTask']>[1]) {
    check(await this.sb.from('adhoc_tasks').update(patch).eq('id', id));
  }
  async completeAdhocTask(id: UUID, doneAt: string | null) {
    check(await this.sb.rpc('complete_adhoc_task', { p_id: id, p_done_at: doneAt }));
  }
  async deleteAdhocTask(id: UUID) {
    check(await this.sb.from('adhoc_tasks').delete().eq('id', id));
  }

  // ---------------------------------------------------------------- comments & reactions
  async addComment(apartmentId: UUID, entity: CommentEntity, entityId: UUID, body: string): Promise<Comment> {
    const user = await this.getSession();
    return check(
      await this.sb
        .from('comments')
        .insert({ apartment_id: apartmentId, entity_type: entity, entity_id: entityId, author_id: user?.id, body: body.trim() })
        .select('*')
        .single(),
    ) as Comment;
  }
  async deleteComment(id: UUID) {
    check(await this.sb.from('comments').delete().eq('id', id));
  }
  async toggleReaction(apartmentId: UUID, entity: CommentEntity, entityId: UUID, emoji: ReactionEmoji) {
    const user = await this.getSession();
    if (!user) throw new Error('not_signed_in');
    const removed = check(
      await this.sb.from('reactions').delete().eq('entity_type', entity).eq('entity_id', entityId).eq('user_id', user.id).eq('emoji', emoji).select('emoji'),
    ) as unknown[];
    if (removed.length > 0) return;
    check(await this.sb.from('reactions').insert({ apartment_id: apartmentId, entity_type: entity, entity_id: entityId, user_id: user.id, emoji }));
  }

  // ---------------------------------------------------------------- house board
  async createNote(apartmentId: UUID, input: Parameters<Repository['createNote']>[1]): Promise<HouseNote> {
    // created_by defaults to the signed-in user (and RLS requires it)
    return check(await this.sb.from('house_notes').insert({ apartment_id: apartmentId, ...input }).select('*').single()) as HouseNote;
  }
  async updateNote(id: UUID, input: Parameters<Repository['updateNote']>[1]) {
    check(await this.sb.from('house_notes').update(input).eq('id', id));
  }
  async deleteNote(id: UUID) {
    check(await this.sb.from('house_notes').delete().eq('id', id));
  }

  // ---------------------------------------------------------------- finances
  private expenseArgs(input: Parameters<Repository['createExpense']>[1]) {
    return {
      p_description: input.description,
      p_amount: input.amount,
      p_paid_by: input.paid_by,
      p_spent_on: input.spent_on,
      p_mode: input.split_mode ?? 'equal',
      p_users: input.participants,
      p_weights: (input.split_mode ?? 'equal') === 'equal' ? null : (input.weights ?? null),
      p_category: input.category_id,
      p_notes: input.notes,
      p_maintenance_report: input.maintenance_report_id,
      p_receipt_path: input.receipt_path ?? null,
    };
  }
  async createExpense(apartmentId: UUID, input: Parameters<Repository['createExpense']>[1]) {
    return check(await this.sb.rpc('create_expense_split', { p_apartment: apartmentId, ...this.expenseArgs(input) })) as UUID;
  }
  async updateExpense(id: UUID, input: Parameters<Repository['updateExpense']>[1]) {
    check(await this.sb.rpc('update_expense_split', { p_expense: id, ...this.expenseArgs(input) }));
  }
  async deleteExpense(id: UUID) {
    check(await this.sb.from('expenses').delete().eq('id', id));
  }
  async createSettlement(apartmentId: UUID, input: Parameters<Repository['createSettlement']>[1]) {
    check(await this.sb.from('settlements').insert({ apartment_id: apartmentId, ...input }));
  }
  async deleteSettlement(id: UUID) {
    check(await this.sb.from('settlements').delete().eq('id', id));
  }
  async respondSettlement(id: UUID, accept: boolean) {
    check(await this.sb.rpc('respond_settlement', { p_settlement: id, p_accept: accept }));
  }
  async createRecurring(apartmentId: UUID, input: RecurringInput) {
    // next_on is set by the database from anchor_on
    check(await this.sb.from('recurring_expenses').insert({ apartment_id: apartmentId, ...input, next_on: input.anchor_on }));
  }
  async updateRecurring(id: UUID, patch: Partial<RecurringInput> & { paused?: boolean }) {
    check(await this.sb.from('recurring_expenses').update(patch).eq('id', id));
  }
  async deleteRecurring(id: UUID) {
    check(await this.sb.from('recurring_expenses').delete().eq('id', id));
  }
  async generateRecurring(apartmentId: UUID) {
    return Number(check(await this.sb.rpc('generate_recurring_expenses', { p_apartment: apartmentId })) ?? 0);
  }

  // ---------------------------------------------------------------- calendar
  async createEvent(apartmentId: UUID, input: Parameters<Repository['createEvent']>[1]) {
    check(await this.sb.from('calendar_events').insert({ apartment_id: apartmentId, ...input }));
  }
  async updateEvent(id: UUID, input: Parameters<Repository['updateEvent']>[1]) {
    check(await this.sb.from('calendar_events').update(input).eq('id', id));
  }
  async deleteEvent(id: UUID) {
    check(await this.sb.from('calendar_events').delete().eq('id', id));
  }

  // ---------------------------------------------------------------- shopping
  async createShoppingItem(apartmentId: UUID, input: Parameters<Repository['createShoppingItem']>[1]) {
    check(await this.sb.from('shopping_items').insert({ apartment_id: apartmentId, ...withoutEmptyOwner(input) }));
  }
  async createShoppingItems(apartmentId: UUID, inputs: Parameters<Repository['createShoppingItems']>[1]) {
    if (inputs.length === 0) return;
    check(await this.sb.from('shopping_items').insert(inputs.map((i) => ({ apartment_id: apartmentId, ...withoutEmptyOwner(i) }))));
  }
  async updateShoppingItem(id: UUID, input: Parameters<Repository['updateShoppingItem']>[1]) {
    check(await this.sb.from('shopping_items').update(input).eq('id', id));
  }
  async shoppingToExpense(apartmentId: UUID, input: Parameters<Repository['shoppingToExpense']>[1]) {
    return String(
      check(
        await this.sb.rpc('shopping_to_expense', {
          p_apartment: apartmentId,
          p_items: input.items,
          p_description: input.description,
          p_amount: input.amount,
          p_paid_by: input.paid_by,
          p_users: input.participants,
          p_category: input.category_id,
        }),
      ),
    );
  }
  async createShoppingTemplate(apartmentId: UUID, input: Parameters<Repository['createShoppingTemplate']>[1]) {
    check(await this.sb.from('shopping_templates').insert({ apartment_id: apartmentId, ...input }));
  }
  async updateShoppingTemplate(id: UUID, patch: Parameters<Repository['updateShoppingTemplate']>[1]) {
    check(await this.sb.from('shopping_templates').update({ ...patch, updated_at: new Date().toISOString() }).eq('id', id));
  }
  async deleteShoppingTemplate(id: UUID) {
    check(await this.sb.from('shopping_templates').delete().eq('id', id));
  }
  async setPurchased(item: { id: UUID }, purchased: boolean, userId: UUID) {
    const patch = purchased
      ? { status: 'purchased', purchased_by: userId, purchased_at: new Date().toISOString() }
      : { status: 'pending', purchased_by: null, purchased_at: null };
    check(await this.sb.from('shopping_items').update(patch).eq('id', item.id));
  }
  async deleteShoppingItem(id: UUID) {
    check(await this.sb.from('shopping_items').delete().eq('id', id));
  }

  // ---------------------------------------------------------------- maintenance
  async createReport(apartmentId: UUID, input: Parameters<Repository['createReport']>[1]) {
    return check(
      await this.sb.from('maintenance_reports').insert({ apartment_id: apartmentId, ...input }).select('*').single(),
    ) as MaintenanceReport;
  }
  async updateReport(id: UUID, input: Parameters<Repository['updateReport']>[1]) {
    check(await this.sb.from('maintenance_reports').update(input).eq('id', id));
  }
  async deleteReport(id: UUID) {
    check(await this.sb.from('maintenance_reports').delete().eq('id', id));
  }
  async uploadPhoto(apartmentId: UUID, reportId: UUID, file: Blob) {
    const ext = file.type === 'image/png' ? 'png' : file.type === 'image/webp' ? 'webp' : 'jpg';
    const path = `${apartmentId}/${reportId}/${crypto.randomUUID()}.${ext}`;
    const { error } = await this.sb.storage.from(PHOTO_BUCKET).upload(path, file, { contentType: file.type || 'image/jpeg', upsert: false });
    if (error) throw error;
    return path;
  }
  async photoUrl(path: string) {
    const { data, error } = await this.sb.storage.from(PHOTO_BUCKET).createSignedUrl(path, 3600);
    if (error) throw error;
    return data.signedUrl;
  }
  async deletePhoto(path: string) {
    const { error } = await this.sb.storage.from(PHOTO_BUCKET).remove([path]);
    if (error) throw error;
  }
}
