/**
 * Demo backend: fictitious household kept in localStorage of THIS browser only.
 * It reproduces the server rules (equal split, completion sync, activity log, invitations)
 * so the whole app can be explored without a Supabase project. Nothing here is sent anywhere.
 */
import { addDays, dateInZone, DEFAULT_TIMEZONE, startOfWeek, todayISO } from '@/domain/dates';
import { occurrenceOn, splitWeighted, type SplitEntry } from '@/domain/money';
import type { ActivityLog, AdhocTask, Apartment, Category, SplitMode, Comment, CommentEntity, HouseNote, Invitation, Member, MemberAbsence, PaletteColor, ReactionEmoji, Snapshot, SwapRequest, UUID } from '@/domain/types';
import { REACTION_EMOJIS } from '@/domain/types';
import { newId, newInviteCode } from '@/lib/id';
import { createDemoDB, DEMO_USERS, type DemoDB } from './demoSeed';
import { AppError } from './errors';
import type { RecurringInput, Repository, SessionUser } from './repository';

const DB_KEY = 'rh.demo.db';
/** Colour order for newcomers (matches the assign_member_color trigger). */
const MEMBER_COLOR_ORDER: PaletteColor[] = ['teal', 'violet', 'coral', 'amber', 'sky', 'rose', 'lime', 'indigo', 'emerald', 'fuchsia', 'cyan', 'slate'];
const SESSION_KEY = 'rh.demo.session';

const nowIso = () => new Date().toISOString();

export class DemoRepository implements Repository {
  readonly mode = 'demo' as const;
  private db: DemoDB;
  private authListeners = new Set<(u: SessionUser | null, e: string) => void>();
  private dataListeners = new Set<() => void>();
  private photos = new Map<string, string>();

  constructor(private readonly storage: Storage = window.localStorage) {
    this.db = this.load();
  }

  // ---------------------------------------------------------------- persistence
  private load(): DemoDB {
    try {
      const raw = this.storage.getItem(DB_KEY);
      if (raw) {
        const parsed = JSON.parse(raw) as DemoDB;
        if (parsed.version === 1) {
          // demo data saved before flexible scheduling existed
          parsed.chores = parsed.chores.map((c) => ({ ...c, schedule_days: c.schedule_days ?? [], rotation_mode: c.rotation_mode ?? 'weekly', fixed_assignee_id: c.fixed_assignee_id ?? null, participant_ids: c.participant_ids ?? [] }));
          return parsed;
        }
      }
    } catch {
      // corrupted demo data: start over
    }
    const fresh = createDemoDB();
    this.storage.setItem(DB_KEY, JSON.stringify(fresh));
    return fresh;
  }

  private commit() {
    try {
      this.storage.setItem(DB_KEY, JSON.stringify(this.db));
    } catch {
      throw new AppError('storage_full');
    }
    this.dataListeners.forEach((l) => l());
  }

  /** Restore the original demo household. */
  reset() {
    this.db = createDemoDB();
    this.commit();
  }

  private uid(): UUID {
    const id = this.storage.getItem(SESSION_KEY);
    if (!id) throw new AppError('not_authenticated');
    return id;
  }

  private requireMember(apartmentId: UUID) {
    const me = this.uid();
    if (!this.db.members.some((m) => m.apartment_id === apartmentId && m.user_id === me && m.left_at === null)) {
      throw new AppError('forbidden');
    }
  }

  /** Like the server: money and shopping only accept changes while the module is on (v0.7). */
  private requireModule(apartmentId: UUID, module: 'finances' | 'shopping') {
    const apt = this.find(this.db.apartments, apartmentId);
    if ((module === 'finances' ? apt.finances_enabled : apt.shopping_enabled) !== true) throw new AppError('module_off');
  }

  /** Owner or admin (v0.7), like public.is_admin. */
  private isAdmin(apartmentId: UUID, userId: UUID = this.uid()) {
    return this.db.members.some((m) => m.apartment_id === apartmentId && m.user_id === userId && m.left_at === null && (m.role === 'owner' || m.role === 'admin'));
  }

  private log(apartmentId: UUID, entity_type: string, entity_id: UUID | null, action: string, summary: string | null, changes: ActivityLog['changes'] = null) {
    this.db.activity.push({
      id: this.db.nextActivityId++,
      apartment_id: apartmentId,
      actor_id: this.storage.getItem(SESSION_KEY),
      entity_type,
      entity_id,
      action,
      summary,
      changes,
      created_at: nowIso(),
    });
  }

  private diff<T extends object>(before: T, patch: Partial<T>): ActivityLog['changes'] {
    const changes: NonNullable<ActivityLog['changes']> = {};
    for (const [k, to] of Object.entries(patch)) {
      const from = (before as Record<string, unknown>)[k];
      if (JSON.stringify(from) !== JSON.stringify(to)) changes[k] = { from, to };
    }
    return Object.keys(changes).length ? changes : null;
  }

  private find<T extends { id: UUID }>(rows: T[], id: UUID): T {
    const row = rows.find((r) => r.id === id);
    if (!row) throw new AppError('not_found');
    return row;
  }

  // ---------------------------------------------------------------- auth
  /** Demo "sign in": pick one of the three fictitious roomies. */
  signInAs(userId: UUID) {
    this.storage.setItem(SESSION_KEY, userId);
    const user = DEMO_USERS.find((u) => u.id === userId);
    this.authListeners.forEach((l) => l({ id: userId, email: user?.email ?? null }, 'SIGNED_IN'));
  }

  async getSession(): Promise<SessionUser | null> {
    const id = this.storage.getItem(SESSION_KEY);
    if (!id) return null;
    return { id, email: DEMO_USERS.find((u) => u.id === id)?.email ?? null };
  }

  onAuthChange(cb: (user: SessionUser | null, event: string) => void) {
    this.authListeners.add(cb);
    return () => this.authListeners.delete(cb);
  }

  async signUp(): Promise<{ needsConfirmation: boolean }> {
    throw new AppError('demo_readonly_auth');
  }
  async signIn(): Promise<void> {
    throw new AppError('demo_readonly_auth');
  }
  async signOut() {
    this.storage.removeItem(SESSION_KEY);
    this.authListeners.forEach((l) => l(null, 'SIGNED_OUT'));
  }
  async requestPasswordReset() {
    throw new AppError('demo_readonly_auth');
  }
  async updatePassword() {
    throw new AppError('demo_readonly_auth');
  }

  // ---------------------------------------------------------------- profile
  async getProfile(userId: UUID) {
    return this.db.profiles.find((p) => p.id === userId) ?? null;
  }
  async updateProfile(userId: UUID, patch: Parameters<Repository['updateProfile']>[1]) {
    if (userId !== this.uid()) throw new AppError('forbidden');
    const p = this.find(this.db.profiles, userId);
    Object.assign(p, patch, { updated_at: nowIso() });
    this.commit();
  }

  // ---------------------------------------------------------------- push (not available in the demo)
  async savePushSubscription(): Promise<void> {
    throw new AppError('demo_no_push');
  }
  async deletePushSubscription(): Promise<void> {}
  async sendTestNotification(): Promise<number> {
    throw new AppError('demo_no_push');
  }

  // ---------------------------------------------------------------- apartments
  async listMyApartments(userId: UUID): Promise<Apartment[]> {
    const ids = new Set(this.db.members.filter((m) => m.user_id === userId && m.left_at === null).map((m) => m.apartment_id));
    return this.db.apartments.filter((a) => ids.has(a.id));
  }

  async createApartment(name: string, currency: string): Promise<UUID> {
    const me = this.uid();
    const id = newId();
    const ts = nowIso();
    this.db.apartments.push({ id, name, currency, timezone: 'America/Bogota', max_members: 3, created_by: me, created_at: ts, updated_at: ts });
    this.db.members.push({ apartment_id: id, user_id: me, role: 'owner', joined_at: ts, left_at: null });
    this.db.rotation.push({
      apartment_id: id,
      member_order: [me],
      anchor_week: startOfWeek(todayISO()),
      auto_generate: true,
      repetition_threshold: 3,
      last_generated_week: null,
      updated_at: ts,
    });
    const defaults: [Category['scope'], string, Category['color']][] = [
      ['chore', 'Limpieza', 'teal'],
      ['expense', 'Arriendo', 'violet'],
      ['expense', 'Servicios', 'sky'],
      ['expense', 'Mercado', 'teal'],
      ['expense', 'Otros', 'slate'],
      ['shopping', 'Despensa', 'amber'],
    ];
    for (const [scope, cname, color] of defaults) this.db.categories.push({ id: newId(), apartment_id: id, scope, name: cname, color, created_at: ts });
    this.log(id, 'apartment', id, 'created', name);
    this.commit();
    return id;
  }

  async updateApartment(id: UUID, patch: Parameters<Repository['updateApartment']>[1]) {
    const me = this.uid();
    if (!this.db.members.some((m) => m.apartment_id === id && m.user_id === me && m.role === 'owner')) throw new AppError('forbidden');
    Object.assign(this.find(this.db.apartments, id), patch, { updated_at: nowIso() });
    this.commit();
  }

  async deleteApartment(id: UUID) {
    const me = this.uid();
    if (!this.db.members.some((m) => m.apartment_id === id && m.user_id === me && m.role === 'owner')) throw new AppError('forbidden');
    const keep = <T extends { apartment_id: UUID }>(rows: T[]) => rows.filter((r) => r.apartment_id !== id);
    this.db.apartments = this.db.apartments.filter((a) => a.id !== id);
    this.db.members = keep(this.db.members);
    this.db.invitations = keep(this.db.invitations);
    this.db.categories = keep(this.db.categories);
    this.db.rotation = keep(this.db.rotation);
    this.db.chores = keep(this.db.chores);
    this.db.assignments = keep(this.db.assignments);
    this.db.completions = keep(this.db.completions);
    this.db.expenses = keep(this.db.expenses);
    this.db.shares = keep(this.db.shares);
    this.db.settlements = keep(this.db.settlements);
    this.db.events = keep(this.db.events);
    this.db.shopping = keep(this.db.shopping);
    this.db.reports = keep(this.db.reports);
    this.db.activity = keep(this.db.activity);
    this.commit();
  }

  async previewInvitation(code: string) {
    const inv = this.db.invitations.find((i) => i.code === code.trim().toUpperCase());
    if (!inv) return null;
    const apt = this.find(this.db.apartments, inv.apartment_id);
    return {
      apartment_name: apt.name,
      member_count: this.db.members.filter((m) => m.apartment_id === apt.id && m.left_at === null).length,
      max_members: apt.max_members,
      expires_at: inv.expires_at,
      valid: inv.revoked_at === null && inv.expires_at > nowIso() && inv.uses < inv.max_uses,
    };
  }

  /** Same rule as the database trigger: a newcomer whose colour is taken gets the first free one. */
  private assignFreeColor(apartmentId: UUID, userId: UUID) {
    const me = this.db.profiles.find((p) => p.id === userId);
    if (!me) return;
    const taken = new Set(
      this.db.members
        .filter((m) => m.apartment_id === apartmentId && m.left_at === null && m.user_id !== userId)
        .map((m) => this.db.profiles.find((p) => p.id === m.user_id)?.avatar_color),
    );
    if (!taken.has(me.avatar_color)) return;
    const free = MEMBER_COLOR_ORDER.find((c) => !taken.has(c));
    if (free) me.avatar_color = free;
  }

  async acceptInvitation(code: string): Promise<UUID> {
    const me = this.uid();
    const inv = this.db.invitations.find((i) => i.code === code.trim().toUpperCase());
    if (!inv) throw new AppError('invitation_not_found');
    const existing = this.db.members.find((m) => m.apartment_id === inv.apartment_id && m.user_id === me);
    if (existing && existing.left_at === null) return inv.apartment_id;
    if (inv.revoked_at || inv.expires_at <= nowIso() || inv.uses >= inv.max_uses) throw new AppError('invitation_invalid');
    const apt = this.find(this.db.apartments, inv.apartment_id);
    if (this.db.members.filter((m) => m.apartment_id === apt.id && m.left_at === null).length >= apt.max_members) throw new AppError('apartment_full');
    if (existing) Object.assign(existing, { left_at: null, role: 'member', joined_at: nowIso() });
    else this.db.members.push({ apartment_id: apt.id, user_id: me, role: 'member', joined_at: nowIso(), left_at: null });
    inv.uses++;
    this.assignFreeColor(apt.id, me);
    const rot = this.db.rotation.find((r) => r.apartment_id === apt.id);
    if (rot) rot.member_order = [...rot.member_order.filter((x) => x !== me), me];
    this.log(apt.id, 'member', me, 'joined', this.db.profiles.find((p) => p.id === me)?.display_name ?? null);
    this.commit();
    return apt.id;
  }

  async createInvitation(apartmentId: UUID, opts: { days: number; maxUses: number }): Promise<Invitation> {
    this.requireMember(apartmentId);
    const inv: Invitation = {
      id: newId(),
      apartment_id: apartmentId,
      code: newInviteCode(),
      created_by: this.uid(),
      expires_at: new Date(Date.now() + opts.days * 86_400_000).toISOString(),
      max_uses: opts.maxUses,
      uses: 0,
      revoked_at: null,
      created_at: nowIso(),
    };
    this.db.invitations.push(inv);
    this.commit();
    return inv;
  }

  async revokeInvitation(id: UUID) {
    const inv = this.find(this.db.invitations, id);
    this.requireMember(inv.apartment_id);
    inv.revoked_at = nowIso();
    this.commit();
  }

  async leaveApartment(apartmentId: UUID) {
    const me = this.uid();
    const mem = this.db.members.find((m) => m.apartment_id === apartmentId && m.user_id === me && m.left_at === null);
    if (!mem) throw new AppError('not_a_member');
    const others = this.db.members.filter((m) => m.apartment_id === apartmentId && m.user_id !== me && m.left_at === null);
    if (mem.role === 'owner' && others.length > 0) throw new AppError('owner_must_transfer');
    mem.left_at = nowIso();
    const rot = this.db.rotation.find((r) => r.apartment_id === apartmentId);
    if (rot) rot.member_order = rot.member_order.filter((x) => x !== me);
    this.commit();
  }

  async removeMember(apartmentId: UUID, userId: UUID) {
    const me = this.uid();
    if (!this.db.members.some((m) => m.apartment_id === apartmentId && m.user_id === me && m.role === 'owner')) throw new AppError('forbidden');
    if (userId === me) throw new AppError('cannot_remove_self');
    const mem = this.db.members.find((m) => m.apartment_id === apartmentId && m.user_id === userId && m.left_at === null);
    if (mem) mem.left_at = nowIso();
    const rot = this.db.rotation.find((r) => r.apartment_id === apartmentId);
    if (rot) rot.member_order = rot.member_order.filter((x) => x !== userId);
    this.log(apartmentId, 'member', userId, 'removed', this.db.profiles.find((p) => p.id === userId)?.display_name ?? null);
    this.commit();
  }

  async transferOwnership(apartmentId: UUID, userId: UUID) {
    const me = this.uid();
    const mine = this.db.members.find((m) => m.apartment_id === apartmentId && m.user_id === me && m.role === 'owner');
    const target = this.db.members.find((m) => m.apartment_id === apartmentId && m.user_id === userId && m.left_at === null);
    if (!mine) throw new AppError('forbidden');
    if (!target) throw new AppError('not_a_member');
    mine.role = 'member';
    target.role = 'owner';
    this.commit();
  }

  async setApartmentModules(apartmentId: UUID, patch: { finances?: boolean; shopping?: boolean }) {
    this.requireMember(apartmentId);
    if (!this.isAdmin(apartmentId)) throw new AppError('forbidden');
    const apt = this.find(this.db.apartments, apartmentId);
    if (patch.finances !== undefined) apt.finances_enabled = patch.finances;
    if (patch.shopping !== undefined) apt.shopping_enabled = patch.shopping;
    apt.updated_at = nowIso();
    this.commit();
  }

  async setMemberRole(apartmentId: UUID, userId: UUID, role: 'admin' | 'member') {
    const me = this.uid();
    if (!this.db.members.some((m) => m.apartment_id === apartmentId && m.user_id === me && m.role === 'owner' && m.left_at === null)) throw new AppError('forbidden');
    if (role !== 'admin' && role !== 'member') throw new AppError('invalid');
    const target = this.db.members.find((m) => m.apartment_id === apartmentId && m.user_id === userId && m.left_at === null);
    if (!target || target.role === 'owner') throw new AppError('not_found');
    target.role = role;
    this.commit();
  }

  async loadSnapshot(apartmentId: UUID): Promise<Snapshot> {
    this.requireMember(apartmentId);
    const me = this.uid();
    const of = <T extends { apartment_id: UUID }>(rows: T[]) => structuredClone(rows.filter((r) => r.apartment_id === apartmentId));
    const members: Member[] = of(this.db.members)
      .sort((a, b) => (a.joined_at < b.joined_at ? -1 : 1))
      .map((m) => {
        const p = this.db.profiles.find((x) => x.id === m.user_id)!;
        return { ...m, profile: { id: p.id, display_name: p.display_name, avatar_color: p.avatar_color } };
      });
    const now = nowIso();
    return {
      apartment: structuredClone(this.find(this.db.apartments, apartmentId)),
      members,
      invitations: of(this.db.invitations).filter((i) => !i.revoked_at && i.expires_at > now).reverse(),
      categories: of(this.db.categories).sort((a, b) => a.name.localeCompare(b.name)),
      rotation: structuredClone(this.db.rotation.find((r) => r.apartment_id === apartmentId)!),
      chores: of(this.db.chores),
      assignments: of(this.db.assignments).sort((a, b) => (a.week_start < b.week_start ? 1 : -1)),
      completions: of(this.db.completions),
      expenses: of(this.db.expenses).sort((a, b) => (a.spent_on < b.spent_on ? 1 : a.spent_on > b.spent_on ? -1 : 0)),
      shares: of(this.db.shares),
      settlements: of(this.db.settlements).sort((a, b) => (a.settled_on < b.settled_on ? 1 : -1)),
      events: of(this.db.events).filter((e) => e.visibility === 'shared' || e.created_by === me).sort((a, b) => (a.starts_at < b.starts_at ? -1 : 1)),
      shopping: of(this.db.shopping).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
      reports: of(this.db.reports).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)),
      absences: of(this.db.absences ?? []).sort((a, b) => a.starts_on.localeCompare(b.starts_on)),
      nudges: of(this.db.nudges ?? []),
      swapRequests: of(this.db.swapRequests ?? []).sort((a, b) => b.created_at.localeCompare(a.created_at)),
      adhoc: of(this.db.adhoc ?? []).sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at)),
      recurring: of(this.db.recurring ?? []).sort((a, b) => a.next_on.localeCompare(b.next_on)),
      shoppingTemplates: of(this.db.shoppingTemplates ?? []).sort((a, b) => a.name.localeCompare(b.name)),
      comments: of(this.db.comments ?? []).sort((a, b) => a.created_at.localeCompare(b.created_at)),
      reactions: of(this.db.reactions ?? []),
      notes: of(this.db.notes ?? []).sort((a, b) => Number(b.pinned) - Number(a.pinned) || b.created_at.localeCompare(a.created_at)),
      activity: of(this.db.activity).sort((a, b) => b.id - a.id).slice(0, 300),
      fetchedAt: now,
    };
  }

  /** Local and instant: the demo always reloads everything (same result as reloading parts). */
  async loadParts(apartmentId: UUID, _tables: readonly string[] = []): Promise<Partial<Snapshot>> {
    return this.loadSnapshot(apartmentId);
  }

  subscribe(_apartmentId: UUID, onChange: (table?: string) => void) {
    // no table: every local change reloads everything (instant here)
    const listener = () => onChange();
    this.dataListeners.add(listener);
    return () => {
      this.dataListeners.delete(listener);
    };
  }

  // ---------------------------------------------------------------- categories
  async createCategory(apartmentId: UUID, input: Pick<Category, 'scope' | 'name' | 'color'>) {
    this.requireMember(apartmentId);
    if (this.db.categories.some((c) => c.apartment_id === apartmentId && c.scope === input.scope && c.name.toLowerCase() === input.name.toLowerCase())) {
      throw new AppError('duplicate');
    }
    const c: Category = { id: newId(), apartment_id: apartmentId, ...input, created_at: nowIso() };
    this.db.categories.push(c);
    this.commit();
    return c;
  }
  async updateCategory(id: UUID, patch: Partial<Pick<Category, 'name' | 'color'>>) {
    const c = this.find(this.db.categories, id);
    this.requireMember(c.apartment_id);
    Object.assign(c, patch);
    this.commit();
  }
  async deleteCategory(id: UUID) {
    const c = this.find(this.db.categories, id);
    this.requireMember(c.apartment_id);
    this.db.categories = this.db.categories.filter((x) => x.id !== id);
    for (const row of [...this.db.chores, ...this.db.expenses, ...this.db.shopping]) if (row.category_id === id) row.category_id = null;
    this.commit();
  }

  // ---------------------------------------------------------------- chores
  async createChore(apartmentId: UUID, input: Parameters<Repository['createChore']>[1]) {
    this.requireMember(apartmentId);
    if ((input.checklist?.length ?? 0) > 12) throw new AppError('invalid');
    const ts = nowIso();
    const chore = {
      id: newId(),
      apartment_id: apartmentId,
      rotation_offset: 0,
      schedule_days: [] as number[],
      rotation_mode: 'weekly' as const,
      fixed_assignee_id: null as UUID | null,
      participant_ids: [] as UUID[],
      active: true,
      ...input,
      archived_at: null,
      created_by: this.uid(),
      created_at: ts,
      updated_at: ts,
    };
    this.db.chores.push(chore);
    this.log(apartmentId, 'chore', chore.id, 'created', chore.title);
    this.commit();
    return structuredClone(chore);
  }

  async updateChore(id: UUID, patch: Parameters<Repository['updateChore']>[1]) {
    const c = this.find(this.db.chores, id);
    this.requireMember(c.apartment_id);
    if ((patch.checklist?.length ?? 0) > 12) throw new AppError('invalid');
    const changes = this.diff(c, patch);
    Object.assign(c, patch, { updated_at: nowIso() });
    if (changes) this.log(c.apartment_id, 'chore', id, 'updated', c.title, changes);
    this.commit();
  }

  async updateRotation(apartmentId: UUID, patch: Parameters<Repository['updateRotation']>[1]) {
    this.requireMember(apartmentId);
    const r = this.db.rotation.find((x) => x.apartment_id === apartmentId);
    if (!r) throw new AppError('not_found');
    Object.assign(r, patch, { updated_at: nowIso() });
    this.commit();
  }

  async insertAssignments(rows: Parameters<Repository['insertAssignments']>[0]) {
    for (const r of rows) {
      this.requireMember(r.apartment_id);
      const exists = this.db.assignments.some((a) => a.chore_id === r.chore_id && a.week_start === r.week_start && a.occurrence === r.occurrence);
      if (exists) continue; // same as ON CONFLICT DO NOTHING
      this.db.assignments.push({ ...r, id: newId(), status: 'pending', completed_at: null, swapped_at: null, created_at: nowIso() });
    }
    this.commit();
  }

  async deletePendingAssignments(apartmentId: UUID, weekStart: string, opts: { choreId?: UUID; onwards?: boolean; includeSkipped?: boolean } = {}) {
    this.requireMember(apartmentId);
    const matches = (a: (typeof this.db.assignments)[number]) =>
      a.apartment_id === apartmentId &&
      (a.status === 'pending' || (opts.includeSkipped === true && a.status === 'skipped')) &&
      (opts.onwards ? a.week_start >= weekStart : a.week_start === weekStart) &&
      (!opts.choreId || a.chore_id === opts.choreId);
    this.db.assignments = this.db.assignments.filter((a) => !matches(a));
    this.commit();
  }

  async deleteChore(id: UUID) {
    const c = this.find(this.db.chores, id);
    this.requireMember(c.apartment_id);
    const turnIds = new Set(this.db.assignments.filter((a) => a.chore_id === id).map((a) => a.id));
    this.db.completions = this.db.completions.filter((x) => !turnIds.has(x.assignment_id));
    this.db.assignments = this.db.assignments.filter((a) => a.chore_id !== id);
    this.db.chores = this.db.chores.filter((x) => x.id !== id);
    this.log(c.apartment_id, 'chore', id, 'deleted', c.title);
    this.commit();
  }

  async completeAssignment(apartmentId: UUID, assignmentId: UUID, note: string | null, completedBy?: UUID) {
    this.requireMember(apartmentId);
    const a = this.find(this.db.assignments, assignmentId);
    const by = completedBy ?? this.uid();
    if (by !== this.uid() && by !== a.assignee_id) throw new AppError('forbidden');
    if (this.db.completions.some((c) => c.assignment_id === assignmentId)) throw new AppError('duplicate');
    const ts = nowIso();
    this.db.completions.push({ id: newId(), apartment_id: apartmentId, assignment_id: assignmentId, completed_by: by, completed_at: ts, note });
    a.status = 'done';
    a.completed_at = ts;
    this.log(apartmentId, 'chore_completion', assignmentId, 'completed', this.db.chores.find((c) => c.id === a.chore_id)?.title ?? null);
    this.commit();
  }

  async uncompleteAssignment(assignmentId: UUID) {
    const a = this.find(this.db.assignments, assignmentId);
    this.requireMember(a.apartment_id);
    this.db.completions = this.db.completions.filter((c) => c.assignment_id !== assignmentId);
    a.status = 'pending';
    a.completed_at = null;
    this.log(a.apartment_id, 'chore_completion', assignmentId, 'uncompleted', this.db.chores.find((c) => c.id === a.chore_id)?.title ?? null);
    this.commit();
  }

  async forgiveFavors(assignmentIds: UUID[]) {
    if (assignmentIds.length === 0) return 0;
    const set = new Set(assignmentIds);
    const uid = this.uid();
    let count = 0;
    const ts = nowIso();
    for (const c of this.db.completions) {
      if (!set.has(c.assignment_id)) continue;
      this.requireMember(c.apartment_id);
      if (c.completed_by !== uid && !this.isAdmin(c.apartment_id)) throw new AppError('forbidden');
      if (!c.forgiven_at) {
        c.forgiven_at = ts;
        count++;
      }
    }
    if (count > 0) this.commit();
    return count;
  }

  async setAssignmentSkipped(assignmentId: UUID, skipped: boolean) {
    const a = this.find(this.db.assignments, assignmentId);
    this.requireMember(a.apartment_id);
    if (a.status === 'done') return;
    a.status = skipped ? 'skipped' : 'pending';
    this.commit();
  }

  async swapAssignments(aId: UUID, bId: UUID) {
    const a = this.find(this.db.assignments, aId);
    const b = this.find(this.db.assignments, bId);
    this.requireMember(a.apartment_id);
    if (a.apartment_id !== b.apartment_id || a.week_start !== b.week_start) throw new AppError('swap_requires_same_week');
    if (a.status !== 'pending' || b.status !== 'pending') throw new AppError('swap_requires_pending');
    if (a.assignee_id === b.assignee_id) throw new AppError('swap_same_person');
    const ts = nowIso();
    const title = (x: typeof a) => this.db.chores.find((c) => c.id === x.chore_id)?.title ?? null;
    this.log(a.apartment_id, 'chore_assignment', a.id, 'swapped', title(a), { assignee_id: { from: a.assignee_id, to: b.assignee_id } });
    this.log(a.apartment_id, 'chore_assignment', b.id, 'swapped', title(b), { assignee_id: { from: b.assignee_id, to: a.assignee_id } });
    [a.assignee_id, b.assignee_id] = [b.assignee_id, a.assignee_id];
    a.swapped_at = ts;
    b.swapped_at = ts;
    a.offered_at = null;
    b.offered_at = null;
    this.commit();
  }

  async requestSwap(fromAssignmentId: UUID, toAssignmentIds: UUID[], reason: string | null): Promise<UUID[]> {
    if (toAssignmentIds.length === 0) throw new AppError('targets_required');
    const from = this.find(this.db.assignments, fromAssignmentId);
    this.requireMember(from.apartment_id);
    if (from.status !== 'pending') throw new AppError('not_pending');
    const uid = this.uid();
    if (from.assignee_id !== uid && !this.isAdmin(from.apartment_id)) throw new AppError('forbidden');
    const cleanReason = reason?.trim() ? reason.trim().slice(0, 240) : null;
    const list = (this.db.swapRequests ??= []);
    const created: UUID[] = [];
    const ts = nowIso();
    for (const toId of toAssignmentIds) {
      if (toId === from.id) continue;
      const to = this.db.assignments.find((x) => x.id === toId);
      if (!to || to.apartment_id !== from.apartment_id || to.status !== 'pending' || to.assignee_id === from.assignee_id) continue;
      if (list.some((r) => r.status === 'pending' && r.from_assignment_id === from.id && r.to_assignment_id === to.id)) continue;
      const req: SwapRequest = {
        id: newId(),
        apartment_id: from.apartment_id,
        from_assignment_id: from.id,
        to_assignment_id: to.id,
        requested_by: from.assignee_id,
        requested_to: to.assignee_id,
        reason: cleanReason,
        status: 'pending',
        created_at: ts,
        responded_at: null,
      };
      list.push(req);
      created.push(req.id);
    }
    if (created.length > 0) this.commit();
    return created;
  }

  async respondSwapRequest(requestId: UUID, accept: boolean): Promise<'accepted' | 'rejected' | 'already_resolved' | 'no_longer_valid'> {
    const list = (this.db.swapRequests ??= []);
    const req = list.find((r) => r.id === requestId);
    if (!req) throw new AppError('not_found');
    this.requireMember(req.apartment_id);
    if (req.requested_to !== this.uid()) throw new AppError('forbidden');
    if (req.status !== 'pending') return 'already_resolved';

    const ts = nowIso();
    if (!accept) {
      req.status = 'rejected';
      req.responded_at = ts;
      this.commit();
      return 'rejected';
    }

    const from = this.db.assignments.find((a) => a.id === req.from_assignment_id);
    const to = this.db.assignments.find((a) => a.id === req.to_assignment_id);
    if (!from || !to || from.status !== 'pending' || to.status !== 'pending' || from.assignee_id !== req.requested_by || to.assignee_id !== req.requested_to) {
      req.status = 'cancelled';
      req.responded_at = ts;
      this.commit();
      return 'no_longer_valid';
    }

    [from.assignee_id, to.assignee_id] = [to.assignee_id, from.assignee_id];
    from.swapped_at = ts;
    to.swapped_at = ts;
    from.offered_at = null;
    from.offered_by = null;
    to.offered_at = null;
    to.offered_by = null;
    req.status = 'accepted';
    req.responded_at = ts;
    for (const other of list) {
      if (
        other.id !== req.id &&
        other.status === 'pending' &&
        (other.from_assignment_id === from.id ||
          other.from_assignment_id === to.id ||
          other.to_assignment_id === from.id ||
          other.to_assignment_id === to.id)
      ) {
        other.status = 'superseded';
        other.responded_at = ts;
      }
    }
    const title = (x: typeof from) => this.db.chores.find((c) => c.id === x.chore_id)?.title ?? null;
    this.log(req.apartment_id, 'chore_assignment', from.id, 'swapped', title(from), { assignee_id: { from: req.requested_by, to: req.requested_to } });
    this.commit();
    return 'accepted';
  }

  async cancelSwapRequest(requestId: UUID): Promise<void> {
    const list = (this.db.swapRequests ??= []);
    const req = list.find((r) => r.id === requestId);
    if (!req) throw new AppError('not_found');
    this.requireMember(req.apartment_id);
    if (req.requested_by !== this.uid() && !this.isAdmin(req.apartment_id)) throw new AppError('forbidden');
    if (req.status === 'pending') {
      req.status = 'cancelled';
      req.responded_at = nowIso();
      this.commit();
    }
  }

  // ---------------------------------------------------------------- finances
  /** Same rules and rounding as public.split_weighted (v0.7). */
  private split(amount: number, mode: SplitMode, participants: UUID[], weights: number[] | null | undefined) {
    const entries: SplitEntry[] = participants.map((userId, i) => ({ userId, weight: weights?.[i] ?? 0 }));
    if (mode !== 'equal' && weights?.length !== participants.length) throw new AppError('invalid_split');
    try {
      return splitWeighted(amount, mode, entries);
    } catch (e) {
      throw new AppError(e instanceof RangeError ? e.message : 'invalid_split');
    }
  }

  private writeShares(expenseId: UUID, apartmentId: UUID, amount: number, participants: UUID[], mode: SplitMode = 'equal', weights: number[] | null = null) {
    const active = new Set(this.db.members.filter((m) => m.apartment_id === apartmentId).map((m) => m.user_id));
    if (participants.some((p) => !active.has(p))) throw new AppError('reference');
    const parts = this.split(amount, mode, participants, weights);
    this.db.shares = this.db.shares.filter((s) => s.expense_id !== expenseId);
    for (const s of parts) this.db.shares.push({ expense_id: expenseId, apartment_id: apartmentId, user_id: s.userId, amount: s.amount, weight: s.weight });
  }

  async createExpense(apartmentId: UUID, input: Parameters<Repository['createExpense']>[1]) {
    this.requireMember(apartmentId);
    this.requireModule(apartmentId, 'finances');
    if (input.participants.length === 0) throw new AppError('participants_required');
    const ts = nowIso();
    const { participants, weights, split_mode = 'equal', receipt_path = null, ...fields } = input;
    const e = { id: newId(), apartment_id: apartmentId, ...fields, split_mode, receipt_path, created_by: this.uid(), created_at: ts, updated_at: ts };
    this.writeShares(e.id, apartmentId, e.amount, participants, split_mode, weights ?? null);
    this.db.expenses.push(e);
    this.log(apartmentId, 'expense', e.id, 'created', e.description);
    this.commit();
    return e.id;
  }

  async updateExpense(id: UUID, input: Parameters<Repository['updateExpense']>[1]) {
    const e = this.find(this.db.expenses, id);
    this.requireMember(e.apartment_id);
    this.requireModule(e.apartment_id, 'finances');
    if (input.participants.length === 0) throw new AppError('participants_required');
    const { participants, weights, split_mode = 'equal', receipt_path = null, ...fields } = input;
    const changes = this.diff(e, fields);
    this.writeShares(id, e.apartment_id, input.amount, participants, split_mode, weights ?? null);
    Object.assign(e, fields, { split_mode, receipt_path, updated_at: nowIso() });
    if (changes) this.log(e.apartment_id, 'expense', id, 'updated', e.description, changes);
    this.commit();
  }

  async deleteExpense(id: UUID) {
    const e = this.find(this.db.expenses, id);
    this.requireMember(e.apartment_id);
    this.requireModule(e.apartment_id, 'finances');
    this.db.expenses = this.db.expenses.filter((x) => x.id !== id);
    this.db.shares = this.db.shares.filter((s) => s.expense_id !== id);
    // the purchases it came from can become an expense again (FK on delete set null)
    for (const it of this.db.shopping) if (it.expense_id === id) it.expense_id = null;
    this.log(e.apartment_id, 'expense', id, 'deleted', e.description);
    this.commit();
  }

  async createSettlement(apartmentId: UUID, input: Parameters<Repository['createSettlement']>[1]) {
    this.requireMember(apartmentId);
    this.requireModule(apartmentId, 'finances');
    if (input.from_user === input.to_user) throw new AppError('constraint');
    // v0.7: the receiver noting it is confirmed; anyone else waits for the receiver
    const confirmed = this.uid() === input.to_user;
    const ts = nowIso();
    const s = { id: newId(), apartment_id: apartmentId, ...input, created_by: this.uid(), created_at: ts, status: confirmed ? ('confirmed' as const) : ('pending' as const), responded_at: confirmed ? ts : null };
    this.db.settlements.push(s);
    this.log(apartmentId, 'settlement', s.id, 'created', String(s.amount));
    this.commit();
  }

  async deleteSettlement(id: UUID) {
    const s = this.find(this.db.settlements, id);
    this.requireMember(s.apartment_id);
    this.requireModule(s.apartment_id, 'finances');
    if (s.created_by !== this.uid()) throw new AppError('forbidden');
    this.db.settlements = this.db.settlements.filter((x) => x.id !== id);
    this.log(s.apartment_id, 'settlement', id, 'deleted', String(s.amount));
    this.commit();
  }
  async respondSettlement(id: UUID, accept: boolean) {
    const s = this.find(this.db.settlements, id);
    this.requireMember(s.apartment_id);
    if (s.to_user !== this.uid()) throw new AppError('forbidden');
    this.requireModule(s.apartment_id, 'finances');
    if ((s.status ?? 'confirmed') !== 'pending') throw new AppError('not_pending');
    Object.assign(s, { status: accept ? 'confirmed' : 'rejected', responded_at: nowIso() });
    this.commit();
  }

  // ---------------------------------------------------------------- recurring expenses (v0.7)
  private checkRecurring(apartmentId: UUID, r: RecurringInput) {
    const active = new Set(this.db.members.filter((m) => m.apartment_id === apartmentId).map((m) => m.user_id));
    if (!active.has(r.paid_by) || r.participants.some((p) => !active.has(p))) throw new AppError('reference');
    if ((r.split_mode === 'equal') !== (r.weights === null)) throw new AppError('invalid_split');
    this.split(r.amount, r.split_mode, r.participants, r.weights);
  }

  async createRecurring(apartmentId: UUID, input: RecurringInput) {
    this.requireMember(apartmentId);
    this.requireModule(apartmentId, 'finances');
    this.checkRecurring(apartmentId, input);
    const tz = this.db.apartments.find((a) => a.id === apartmentId)?.timezone ?? DEFAULT_TIMEZONE;
    const today = dateInZone(new Date(), tz);
    if (input.anchor_on < addDays(today, -31)) throw new AppError('invalid_start');
    const ts = nowIso();
    (this.db.recurring ??= []).push({ id: newId(), apartment_id: apartmentId, ...input, cycles: 0, next_on: input.anchor_on, paused: false, created_by: this.uid(), created_at: ts, updated_at: ts });
    this.commit();
  }

  async updateRecurring(id: UUID, patch: Partial<RecurringInput> & { paused?: boolean }) {
    const r = this.find(this.db.recurring ?? [], id);
    this.requireMember(r.apartment_id);
    this.requireModule(r.apartment_id, 'finances');
    const next = { ...r, ...patch };
    this.checkRecurring(r.apartment_id, next);
    if (next.anchor_on !== r.anchor_on || next.frequency !== r.frequency) {
      const tz = this.db.apartments.find((a) => a.id === r.apartment_id)?.timezone ?? DEFAULT_TIMEZONE;
      if (next.anchor_on < dateInZone(new Date(), tz)) throw new AppError('invalid_start');
      Object.assign(next, { cycles: 0, next_on: next.anchor_on });
    }
    Object.assign(r, next, { updated_at: nowIso() });
    this.commit();
  }

  async deleteRecurring(id: UUID) {
    const r = this.find(this.db.recurring ?? [], id);
    this.requireMember(r.apartment_id);
    this.requireModule(r.apartment_id, 'finances');
    this.db.recurring = (this.db.recurring ?? []).filter((x) => x.id !== id);
    this.commit();
  }

  /** Like public.generate_recurring_expenses: due dates in the apartment's zone, once each, pause if someone left. */
  async generateRecurring(apartmentId: UUID) {
    this.requireMember(apartmentId);
    const apt = this.find(this.db.apartments, apartmentId);
    if (apt.finances_enabled !== true) return 0;
    const today = dateInZone(new Date(), apt.timezone);
    const active = new Set(this.db.members.filter((m) => m.apartment_id === apartmentId && m.left_at === null).map((m) => m.user_id));
    let created = 0;
    for (const r of (this.db.recurring ?? []).filter((x) => x.apartment_id === apartmentId && !x.paused && x.next_on <= today)) {
      for (let guard = 0; r.next_on <= today && guard < 24; guard++) {
        if (!active.has(r.paid_by) || r.participants.some((p) => !active.has(p))) {
          r.paused = true;
          break;
        }
        if (!this.db.expenses.some((e) => e.recurring_id === r.id && e.occurrence_on === r.next_on)) {
          const ts = nowIso();
          const e = { id: newId(), apartment_id: apartmentId, description: r.description, amount: r.amount, category_id: r.category_id, paid_by: r.paid_by, spent_on: r.next_on, split_mode: r.split_mode, notes: null, maintenance_report_id: null, receipt_path: null, recurring_id: r.id, occurrence_on: r.next_on, created_by: this.uid(), created_at: ts, updated_at: ts };
          this.writeShares(e.id, apartmentId, e.amount, r.participants, r.split_mode, r.weights);
          this.db.expenses.push(e);
          this.log(apartmentId, 'expense', e.id, 'created', e.description);
          created++;
        }
        r.cycles += 1;
        r.next_on = occurrenceOn(r.anchor_on, r.frequency, r.cycles);
      }
    }
    this.commit();
    return created;
  }


  // ---------------------------------------------------------------- calendar
  async createEvent(apartmentId: UUID, input: Parameters<Repository['createEvent']>[1]) {
    this.requireMember(apartmentId);
    const e = { id: newId(), apartment_id: apartmentId, ...input, created_by: this.uid(), created_at: nowIso() };
    this.db.events.push(e);
    if (e.visibility === 'shared') this.log(apartmentId, 'calendar_event', e.id, 'created', e.title);
    this.commit();
  }
  async updateEvent(id: UUID, input: Parameters<Repository['updateEvent']>[1]) {
    const e = this.find(this.db.events, id);
    this.requireMember(e.apartment_id);
    Object.assign(e, input);
    if (e.visibility === 'shared') this.log(e.apartment_id, 'calendar_event', id, 'updated', e.title);
    this.commit();
  }
  async deleteEvent(id: UUID) {
    const e = this.find(this.db.events, id);
    this.requireMember(e.apartment_id);
    this.db.events = this.db.events.filter((x) => x.id !== id);
    if (e.visibility === 'shared') this.log(e.apartment_id, 'calendar_event', id, 'deleted', e.title);
    this.commit();
  }

  // ---------------------------------------------------------------- shopping
  async createShoppingItem(apartmentId: UUID, input: Parameters<Repository['createShoppingItem']>[1]) {
    this.requireMember(apartmentId);
    this.requireModule(apartmentId, 'shopping');
    const it = {
      id: newId(),
      apartment_id: apartmentId,
      ...input,
      status: 'pending' as const,
      added_by: this.uid(),
      purchased_by: null,
      purchased_at: null,
      created_at: nowIso(),
    };
    this.db.shopping.push(it);
    this.log(apartmentId, 'shopping_item', it.id, 'created', it.name);
    this.commit();
  }
  async updateShoppingItem(id: UUID, input: Parameters<Repository['updateShoppingItem']>[1]) {
    const it = this.find(this.db.shopping, id);
    this.requireMember(it.apartment_id);
    this.requireModule(it.apartment_id, 'shopping');
    const changes = this.diff(it, input);
    Object.assign(it, input);
    if (changes) this.log(it.apartment_id, 'shopping_item', id, 'updated', it.name, changes);
    this.commit();
  }
  async setPurchased(item: { id: UUID }, purchased: boolean, userId: UUID) {
    const it = this.find(this.db.shopping, item.id);
    this.requireMember(it.apartment_id);
    this.requireModule(it.apartment_id, 'shopping');
    const before = it.status;
    Object.assign(
      it,
      purchased
        ? { status: 'purchased', purchased_by: userId, purchased_at: nowIso() }
        : { status: 'pending', purchased_by: null, purchased_at: null },
    );
    this.log(it.apartment_id, 'shopping_item', it.id, 'status_changed', it.name, { status: { from: before, to: it.status } });
    this.commit();
  }
  async deleteShoppingItem(id: UUID) {
    const it = this.find(this.db.shopping, id);
    this.requireMember(it.apartment_id);
    this.requireModule(it.apartment_id, 'shopping');
    this.db.shopping = this.db.shopping.filter((x) => x.id !== id);
    this.log(it.apartment_id, 'shopping_item', id, 'deleted', it.name);
    this.commit();
  }

  async createShoppingItems(apartmentId: UUID, inputs: Parameters<Repository['createShoppingItems']>[1]) {
    for (const input of inputs) await this.createShoppingItem(apartmentId, input);
  }
  async shoppingToExpense(apartmentId: UUID, input: Parameters<Repository['shoppingToExpense']>[1]) {
    this.requireMember(apartmentId);
    this.requireModule(apartmentId, 'shopping');
    this.requireModule(apartmentId, 'finances');
    const ids = [...new Set(input.items)];
    if (ids.length === 0 || ids.length > 200) throw new AppError('invalid_items');
    const items = this.db.shopping.filter((i) => i.apartment_id === apartmentId && ids.includes(i.id) && i.status === 'purchased' && !i.expense_id);
    if (items.length !== ids.length) throw new AppError('already_converted');
    const tz = this.db.apartments.find((a) => a.id === apartmentId)?.timezone ?? DEFAULT_TIMEZONE;
    const id = await this.createExpense(apartmentId, {
      description: input.description,
      amount: input.amount,
      paid_by: input.paid_by,
      spent_on: dateInZone(new Date(), tz),
      category_id: input.category_id,
      notes: null,
      maintenance_report_id: null,
      participants: input.participants,
    });
    for (const it of items) it.expense_id = id;
    this.commit();
    return id;
  }
  async createShoppingTemplate(apartmentId: UUID, input: Parameters<Repository['createShoppingTemplate']>[1]) {
    this.requireMember(apartmentId);
    this.requireModule(apartmentId, 'shopping');
    if (!input.name.trim() || input.items.length > 100) throw new AppError('constraint');
    const ts = nowIso();
    (this.db.shoppingTemplates ??= []).push({ id: newId(), apartment_id: apartmentId, name: input.name.trim(), items: input.items, created_by: this.uid(), created_at: ts, updated_at: ts });
    this.commit();
  }
  async updateShoppingTemplate(id: UUID, patch: Parameters<Repository['updateShoppingTemplate']>[1]) {
    const tpl = this.find(this.db.shoppingTemplates ?? [], id);
    this.requireMember(tpl.apartment_id);
    this.requireModule(tpl.apartment_id, 'shopping');
    if ((patch.name !== undefined && !patch.name.trim()) || (patch.items && patch.items.length > 100)) throw new AppError('constraint');
    Object.assign(tpl, patch, { updated_at: nowIso() });
    this.commit();
  }
  async deleteShoppingTemplate(id: UUID) {
    const tpl = this.find(this.db.shoppingTemplates ?? [], id);
    this.requireMember(tpl.apartment_id);
    this.requireModule(tpl.apartment_id, 'shopping');
    this.db.shoppingTemplates = (this.db.shoppingTemplates ?? []).filter((x) => x.id !== id);
    this.commit();
  }

  // ---------------------------------------------------------------- maintenance
  async createReport(apartmentId: UUID, input: Parameters<Repository['createReport']>[1]) {
    this.requireMember(apartmentId);
    const ts = nowIso();
    const r = {
      id: newId(),
      apartment_id: apartmentId,
      ...input,
      reported_by: this.uid(),
      photo_paths: [],
      resolved_at: input.status === 'resolved' || input.status === 'closed' ? ts : null,
      created_at: ts,
      updated_at: ts,
    };
    this.db.reports.push(r);
    this.log(apartmentId, 'maintenance_report', r.id, 'created', r.title);
    this.commit();
    return structuredClone(r);
  }
  async updateReport(id: UUID, input: Parameters<Repository['updateReport']>[1]) {
    const r = this.find(this.db.reports, id);
    this.requireMember(r.apartment_id);
    const changes = this.diff(r, input);
    Object.assign(r, input, { updated_at: nowIso() });
    if (input.status) {
      if ((r.status === 'resolved' || r.status === 'closed') && !r.resolved_at) r.resolved_at = nowIso();
      if (r.status === 'open' || r.status === 'in_progress') r.resolved_at = null;
    }
    if (changes) this.log(r.apartment_id, 'maintenance_report', id, changes.status ? 'status_changed' : 'updated', r.title, changes);
    this.commit();
  }
  // ---------------------------------------------------------------- away from home
  async addAbsence(apartmentId: UUID, input: Parameters<Repository['addAbsence']>[1]): Promise<MemberAbsence> {
    this.requireMember(apartmentId);
    const me = this.uid();
    const owner = this.db.members.some((m) => m.apartment_id === apartmentId && m.user_id === me && m.role === 'owner' && m.left_at === null);
    if (input.user_id !== me && !owner) throw new AppError('forbidden');
    if (input.ends_on < input.starts_on) throw new AppError('invalid_range');
    const absence: MemberAbsence = { id: newId(), apartment_id: apartmentId, ...input, created_by: me, created_at: nowIso() };
    (this.db.absences ??= []).push(absence);
    this.commit();
    return structuredClone(absence);
  }

  async deleteAbsence(id: UUID) {
    const a = this.find(this.db.absences ?? [], id);
    this.requireMember(a.apartment_id);
    this.db.absences = (this.db.absences ?? []).filter((x) => x.id !== id);
    this.commit();
  }

  async settleAbsence(id: UUID, changes: { id: UUID; assignee_id: UUID }[]) {
    const absence = this.find(this.db.absences ?? [], id);
    this.requireMember(absence.apartment_id);
    const now = nowIso();
    for (const c of changes) {
      const a = this.find(this.db.assignments, c.id);
      if (a.status === 'pending') Object.assign(a, { assignee_id: c.assignee_id, swapped_at: now, offered_at: null });
    }
    absence.settled_at = now;
    this.commit();
  }

  /** The demo has no push: the reminder is recorded (one per turn and day) but nothing is sent. */
  async nudgeAssignment(assignmentId: UUID) {
    const a = this.find(this.db.assignments, assignmentId);
    this.requireMember(a.apartment_id);
    const me = this.uid();
    if (a.status !== 'pending') throw new AppError('not_pending');
    if (a.assignee_id === me) throw new AppError('own_turn');
    const tz = this.db.apartments.find((apt) => apt.id === a.apartment_id)?.timezone ?? DEFAULT_TIMEZONE;
    const today = dateInZone(new Date(), tz);
    const nudges = (this.db.nudges ??= []);
    if (nudges.some((n) => n.assignment_id === a.id && n.sent_on === today)) return 'already' as const;
    nudges.push({ id: newId(), apartment_id: a.apartment_id, assignment_id: a.id, sent_by: me, sent_to: a.assignee_id, sent_on: today, created_at: nowIso() });
    this.commit();
    return 'sent' as const;
  }

  async offerAssignment(assignmentId: UUID, offer: boolean) {
    const a = this.find(this.db.assignments, assignmentId);
    this.requireMember(a.apartment_id);
    const me = this.uid();
    if (a.status !== 'pending') throw new AppError('not_pending');
    if (a.assignee_id !== me) throw new AppError('forbidden');
    if (offer) Object.assign(a, { offered_at: nowIso(), offered_by: me });
    else Object.assign(a, { offered_at: null, offered_by: null });
    this.commit();
  }

  async takeAssignment(assignmentId: UUID) {
    const a = this.find(this.db.assignments, assignmentId);
    this.requireMember(a.apartment_id);
    const me = this.uid();
    if (a.status !== 'pending' || !a.offered_at) throw new AppError('not_pending');
    if (a.assignee_id === me) throw new AppError('own_turn');
    // offered_by stays: whoever offered it owes the favor
    Object.assign(a, { assignee_id: me, swapped_at: nowIso(), offered_at: null });
    this.commit();
  }

  async setChecklistItem(assignmentId: UUID, index: number, done: boolean) {
    const a = this.find(this.db.assignments, assignmentId);
    this.requireMember(a.apartment_id);
    const steps = this.db.chores.find((c) => c.id === a.chore_id)?.checklist?.length ?? 0;
    if (!Number.isInteger(index) || index < 0 || index >= steps) throw new AppError('invalid');
    const set = new Set((a.checklist_done ?? []).filter((x) => x !== index));
    if (done) set.add(index);
    a.checklist_done = [...set].sort((x, y) => x - y);
    this.commit();
    return [...a.checklist_done];
  }

  async setCompletionPhoto(assignmentId: UUID, path: string | null) {
    const c = this.db.completions.find((x) => x.assignment_id === assignmentId);
    if (!c) throw new AppError('not_found');
    this.requireMember(c.apartment_id);
    if (c.completed_by !== this.uid()) throw new AppError('forbidden');
    if (path !== null && path.split('/')[0] !== c.apartment_id) throw new AppError('invalid');
    c.photo_path = path;
    this.commit();
  }

  async notifyCover(): Promise<void> {}

  // ---------------------------------------------------------------- comments & reactions
  // Same rules as RLS: members only, on things of this apartment; delete own (or any, if admin).
  private requireEntity(apartmentId: UUID, entity: CommentEntity, id: UUID) {
    const rows: { id: UUID; apartment_id: UUID }[] = entity === 'assignment' ? this.db.assignments : entity === 'report' ? this.db.reports : (this.db.adhoc ?? []);
    if (!rows.some((r) => r.id === id && r.apartment_id === apartmentId)) throw new AppError('forbidden');
  }

  async addComment(apartmentId: UUID, entity: CommentEntity, entityId: UUID, body: string) {
    this.requireMember(apartmentId);
    this.requireEntity(apartmentId, entity, entityId);
    const text = body.trim();
    if (text.length < 1 || text.length > 500) throw new AppError('invalid');
    const comment: Comment = { id: newId(), apartment_id: apartmentId, entity_type: entity, entity_id: entityId, author_id: this.uid(), body: text, created_at: nowIso() };
    (this.db.comments ??= []).push(comment);
    this.commit();
    return structuredClone(comment);
  }

  async deleteComment(id: UUID) {
    const c = this.find(this.db.comments ?? [], id);
    this.requireMember(c.apartment_id);
    if (c.author_id !== this.uid() && !this.isAdmin(c.apartment_id)) throw new AppError('forbidden');
    this.db.comments = (this.db.comments ?? []).filter((x) => x.id !== id);
    this.commit();
  }

  async toggleReaction(apartmentId: UUID, entity: CommentEntity, entityId: UUID, emoji: ReactionEmoji) {
    this.requireMember(apartmentId);
    this.requireEntity(apartmentId, entity, entityId);
    if (!REACTION_EMOJIS.includes(emoji)) throw new AppError('invalid');
    const me = this.uid();
    const list = (this.db.reactions ??= []);
    const i = list.findIndex((r) => r.entity_type === entity && r.entity_id === entityId && r.user_id === me && r.emoji === emoji);
    if (i >= 0) list.splice(i, 1);
    else list.push({ apartment_id: apartmentId, entity_type: entity, entity_id: entityId, user_id: me, emoji, created_at: nowIso() });
    this.commit();
  }

  // ---------------------------------------------------------------- house board
  private requireNoteAuthor(note: HouseNote) {
    this.requireMember(note.apartment_id);
    const me = this.uid();
    if (note.created_by !== me && !this.isAdmin(note.apartment_id)) throw new AppError('forbidden');
  }

  // ---------------------------------------------------------------- tasks with an exact time
  // Same rules as the database (RLS + complete_adhoc_task): members only, creator fixed,
  // "done" only through completeAdhocTask, delete by creator or owner.
  private activeMember(apartmentId: UUID, userId: UUID | null) {
    if (userId !== null && !this.db.members.some((m) => m.apartment_id === apartmentId && m.user_id === userId && m.left_at === null)) {
      throw new AppError('forbidden');
    }
  }

  async createAdhocTask(apartmentId: UUID, input: Parameters<Repository['createAdhocTask']>[1]) {
    this.requireMember(apartmentId);
    this.activeMember(apartmentId, input.assignee_id);
    const title = input.title.trim();
    if (title.length < 1 || title.length > 80) throw new AppError('invalid');
    const ts = nowIso();
    const task: AdhocTask = {
      id: input.id ?? newId(),
      apartment_id: apartmentId,
      chore_id: input.chore_id,
      title,
      assignee_id: input.assignee_id,
      created_by: this.uid(),
      scheduled_at: new Date(input.scheduled_at).toISOString(),
      status: 'planned',
      started_at: null,
      done_at: null,
      done_by: null,
      duration_min: input.duration_min,
      note: input.note,
      photo_paths: input.photo_paths ?? [],
      linked_assignment_id: input.linked_assignment_id,
      created_at: ts,
      updated_at: ts,
    };
    (this.db.adhoc ??= []).push(task);
    this.log(apartmentId, 'adhoc_task', task.id, 'created', title);
    this.commit();
    return structuredClone(task);
  }

  async updateAdhocTask(id: UUID, patch: Parameters<Repository['updateAdhocTask']>[1]) {
    const task = this.find(this.db.adhoc ?? [], id);
    this.requireMember(task.apartment_id);
    if (patch.assignee_id !== undefined) this.activeMember(task.apartment_id, patch.assignee_id);
    const before = task.status;
    Object.assign(task, patch, { updated_at: nowIso() });
    if (patch.scheduled_at) task.scheduled_at = new Date(patch.scheduled_at).toISOString();
    if (task.status !== 'done') {
      task.done_at = null;
      task.done_by = null;
    }
    if (task.status === 'in_progress' && !task.started_at) task.started_at = nowIso();
    if (task.status === 'planned') task.started_at = null;
    if (before !== task.status && (task.status === 'cancelled' || task.status === 'not_done')) {
      this.log(task.apartment_id, 'adhoc_task', id, 'status_changed', task.title, { status: { from: before, to: task.status } });
    }
    this.commit();
  }

  async completeAdhocTask(id: UUID, doneAt: string | null) {
    const task = this.find(this.db.adhoc ?? [], id);
    this.requireMember(task.apartment_id);
    if (task.status === 'done') return;
    if (task.status === 'cancelled') throw new AppError('not_pending');
    const at = doneAt ? new Date(doneAt) : new Date();
    if (at.getTime() > Date.now() + 5 * 60_000 || at.getTime() < Date.now() - 30 * 86_400_000) throw new AppError('invalid_time');
    const me = this.uid();
    Object.assign(task, { status: 'done', done_at: at.toISOString(), done_by: me, assignee_id: task.assignee_id ?? me, updated_at: nowIso() });
    const turn = task.linked_assignment_id ? this.db.assignments.find((a) => a.id === task.linked_assignment_id) : undefined;
    if (turn && turn.status === 'pending' && !this.db.completions.some((c) => c.assignment_id === turn.id)) {
      this.db.completions.push({ id: newId(), apartment_id: turn.apartment_id, assignment_id: turn.id, completed_by: me, completed_at: task.done_at!, note: null });
      turn.status = 'done';
      turn.completed_at = task.done_at;
      this.log(turn.apartment_id, 'chore_completion', turn.id, 'completed', this.db.chores.find((c) => c.id === turn.chore_id)?.title ?? null);
    } else {
      this.log(task.apartment_id, 'adhoc_task', id, 'completed', task.title);
    }
    this.commit();
  }

  async deleteAdhocTask(id: UUID) {
    const task = this.find(this.db.adhoc ?? [], id);
    this.requireMember(task.apartment_id);
    const me = this.uid();
    if (task.created_by !== me && !this.isAdmin(task.apartment_id)) throw new AppError('forbidden');
    this.db.adhoc = (this.db.adhoc ?? []).filter((x) => x.id !== id);
    this.log(task.apartment_id, 'adhoc_task', id, 'deleted', task.title);
    this.commit();
  }

  async createNote(apartmentId: UUID, input: Parameters<Repository['createNote']>[1]) {
    this.requireMember(apartmentId);
    const ts = nowIso();
    const note: HouseNote = { id: newId(), apartment_id: apartmentId, ...input, created_by: this.uid(), created_at: ts, updated_at: ts };
    (this.db.notes ??= []).push(note);
    this.commit();
    return structuredClone(note);
  }

  async updateNote(id: UUID, input: Parameters<Repository['updateNote']>[1]) {
    const note = this.find(this.db.notes ?? [], id);
    this.requireNoteAuthor(note);
    Object.assign(note, input, { updated_at: nowIso() });
    this.commit();
  }

  async deleteNote(id: UUID) {
    const note = this.find(this.db.notes ?? [], id);
    this.requireNoteAuthor(note);
    this.db.notes = (this.db.notes ?? []).filter((x) => x.id !== id);
    this.commit();
  }

  async reassignAssignments(changes: { id: UUID; assignee_id: UUID }[]) {
    for (const c of changes) {
      const a = this.find(this.db.assignments, c.id);
      this.requireMember(a.apartment_id);
      // like the database guard: a new assignee withdraws a pending offer
      if (a.status === 'pending' && a.assignee_id !== c.assignee_id) Object.assign(a, { assignee_id: c.assignee_id, offered_at: null });
    }
    this.commit();
  }

  async deleteReport(id: UUID) {
    const r = this.find(this.db.reports, id);
    this.requireMember(r.apartment_id);
    this.db.reports = this.db.reports.filter((x) => x.id !== id);
    for (const e of this.db.expenses) if (e.maintenance_report_id === id) e.maintenance_report_id = null;
    this.log(r.apartment_id, 'maintenance_report', id, 'deleted', r.title);
    this.commit();
  }

  /** Demo photos live in memory only (not persisted) to keep localStorage small. */
  async uploadPhoto(apartmentId: UUID, reportId: UUID, file: Blob) {
    this.requireMember(apartmentId);
    const path = `${apartmentId}/${reportId}/${newId()}.jpg`;
    this.photos.set(path, URL.createObjectURL(file));
    return path;
  }
  async photoUrl(path: string) {
    const url = this.photos.get(path);
    if (!url) throw new AppError('photo_unavailable');
    return url;
  }
  async deletePhoto(path: string) {
    const url = this.photos.get(path);
    if (url) URL.revokeObjectURL(url);
    this.photos.delete(path);
  }
}
