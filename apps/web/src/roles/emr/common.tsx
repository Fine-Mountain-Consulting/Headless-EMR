/**
 * Screens shared by the EMR experiences (clinicians, office staff, the
 * practice owner): the schedule, an appointment with its visit notes, the
 * patient list and chart, and messages.
 *
 * Nothing here decides access. Each screen asks the schema what the
 * signed-in role may read, add or change (derived on the server from the
 * customer's Knack pages) and only offers that.
 */
import { useMemo, useState, type ReactNode } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  CalendarDaysIcon,
  ChatBubbleLeftRightIcon,
  ChevronLeftIcon,
  ClipboardDocumentCheckIcon,
  ExclamationTriangleIcon,
  ListBulletIcon,
  PaperAirplaneIcon,
  PencilSquareIcon,
  PhoneIcon,
  PlusIcon,
  UserGroupIcon,
} from '@heroicons/react/24/outline';
import { Button, cx, PageHeader, SearchInput, Tabs } from '../../ui';
import { useSession } from '../../lib/session';
import { asName, asText, rangeEnd, refId, refName, useCreate, useList, useRecord, type ListParams, type Rec } from '../../lib/records';
import { entityOf, parentFieldFor, useSchema, type EntityInfo, type Schema } from '../../lib/schema';
import { age, formatDate, formatDateLong, formatDateTime, formatRange, formatTime, isPast, minutesBetween, todayKey, toWallClock } from '../../lib/format';
import { useDebounced, useTitle } from '../../lib/hooks';
import { RecordFields, RecordForm } from '../../components/fields';
import { CreateDrawer, RecordDrawer } from '../../components/RecordDrawer';
import { EntityTable } from '../../components/EntityTable';
import { Avatar, Empty, InlineError, Page, Panel, Section, SkeletonRows, useToast } from '../../components/ui';
import { AppointmentRow, Row, apptEnd, splitAppointments } from '../shared/cards';
import { ScheduleCalendar, type CalendarView, type TimedEvent } from '../shared/Calendar';
import { DetailList, singular } from '../shared/common';
import { NotAvailable } from '../shared/EntityPages';

export const APPTS = 'appointments';
export const NOTES = 'appointment-notes';
export const PATIENT = 'patient';
export const MESSAGES = 'messages';

export const personName = (v: unknown): string => asName(v)?.full || asText(v);
export const nowWallClock = () => toWallClock(new Date().toISOString());

/** Every appointment this role may list (its own, or all of them for the office). */
export const useAppointments = (source: string, enabled = true) => {
  const { data: schema } = useSchema();
  const e = entityOf(schema, APPTS);
  return useList(APPTS, { rows: 1000, sort: 'dateTime', order: 'asc', source }, Boolean(enabled && e?.can.read && e.listable));
};

/**
 * List params for `entity` records belonging to a patient: under the patient
 * when the role's pages list them that way, else a filter on the role's own
 * list (the server's scope still applies). Null when neither works.
 */
export const byPatient = (entity: EntityInfo | undefined, patientId: string, base: ListParams): ListParams | null => {
  if (!entity?.can.read) return null;
  if (entity.parents.includes('patient')) return { ...base, parent: { field: 'patient', id: patientId } };
  if (entity.listable && entity.readFields.includes('patient')) return { ...base, filters: [{ field: 'patient', operator: 'is', value: patientId }] };
  return null;
};

// ── Schedule ──────────────────────────────────────────────────────────────

export const SchedulePage = ({ base, title = 'Schedule', mine }: { base: string; title?: string; mine?: boolean }) => {
  useTitle(title);
  const { data: schema } = useSchema();
  const entity = entityOf(schema, APPTS);
  const navigate = useNavigate();
  const toast = useToast();
  const list = useAppointments(`${base.slice(1)}-schedule`);
  const create = useCreate(APPTS);
  const [mode, setMode] = useState<'calendar' | 'list'>('calendar');
  const [view, setView] = useState<CalendarView>('week');
  const [date, setDate] = useState(todayKey());
  const [adding, setAdding] = useState(false);
  const records = list.data?.records ?? [];
  const events = useMemo<TimedEvent[]>(
    () =>
      records.map((a) => ({
        id: a.id,
        start: asText(a.dateTime),
        end: apptEnd(a),
        label: refName(a.patient) || 'Appointment',
        sublabel: mine ? undefined : refName(a.doctor) || undefined,
        tone: isPast(apptEnd(a) ?? a.dateTime) ? 'neutral' : 'info',
      })),
    [records, mine],
  );
  const { upcoming } = splitAppointments(records);

  if (!schema) return null;
  if (!entity?.can.read || !entity.listable) return <NotAvailable />;
  const canAdd = entity.can.create && entity.createFields.length > 0;
  return (
    <Page>
      <PageHeader
        title={title}
        description={mine ? 'Appointments booked with you.' : 'Every appointment at the practice.'}
        actions={
          <div className="flex flex-wrap gap-2">
            <div className="inline-flex rounded-xl bg-steel-100 p-1">
              {(['calendar', 'list'] as const).map((v) => (
                <button
                  key={v}
                  type="button"
                  onClick={() => setMode(v)}
                  aria-pressed={mode === v}
                  className={cx('flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-sm font-medium', mode === v ? 'bg-white shadow-sm' : 'text-steel-600')}
                >
                  {v === 'calendar' ? <CalendarDaysIcon className="h-4 w-4" /> : <ListBulletIcon className="h-4 w-4" />}
                  {v === 'calendar' ? 'Calendar' : 'Upcoming'}
                </button>
              ))}
            </div>
            {canAdd && (
              <Button variant="primary" icon={<PlusIcon className="h-4 w-4" />} onClick={() => setAdding(true)}>
                New appointment
              </Button>
            )}
          </div>
        }
      />
      {list.error && <InlineError error={list.error} onRetry={() => void list.refetch()} />}
      {mode === 'calendar' ? (
        <ScheduleCalendar view={view} onViewChange={setView} date={date} onDateChange={setDate} events={events} loading={list.isLoading} onEventClick={(id) => navigate(`${base}/appointments/${id}`)} />
      ) : list.isLoading ? (
        <SkeletonRows rows={5} />
      ) : upcoming.length === 0 ? (
        <Empty icon={<CalendarDaysIcon className="h-6 w-6" />} title="No upcoming appointments" />
      ) : (
        <Panel>
          {upcoming.map((a) => (
            <AppointmentRow key={a.id} appt={a} showPatient showDoctor={!mine} onOpen={() => navigate(`${base}/appointments/${a.id}`)} />
          ))}
        </Panel>
      )}
      <CreateDrawer open={adding} onClose={() => setAdding(false)} title="New appointment">
        <RecordForm
          entity={entity}
          mode="create"
          onCancel={() => setAdding(false)}
          onSubmit={async (values) => {
            const { record } = await create.mutateAsync({ values, source: `${base.slice(1)}-schedule` });
            toast('Appointment added');
            setAdding(false);
            navigate(`${base}/appointments/${record.id}`);
          }}
        />
      </CreateDrawer>
    </Page>
  );
};

// ── One appointment, with its visit notes ─────────────────────────────────

export const AppointmentPage = ({ base, backTo, backLabel }: { base: string; backTo: string; backLabel: string }) => {
  const { id = '' } = useParams();
  const { data: schema } = useSchema();
  const entity = entityOf(schema, APPTS);
  const patients = entityOf(schema, PATIENT);
  const q = useRecord(APPTS, id, `${base.slice(1)}-appointment`);
  const [editing, setEditing] = useState(false);
  const r = q.data?.record;
  useTitle(r ? `${refName(r.patient) || 'Appointment'} · ${formatDate(r.dateTime)}` : 'Appointment');
  if (!schema) return null;
  if (!entity?.can.read) return <NotAvailable />;
  const patientId = r ? refId(r.patient) : undefined;
  const mins = r ? minutesBetween(r.dateTime, rangeEnd(r, 'dateTime')) : null;
  return (
    <Page className="max-w-4xl">
      <Link to={backTo} className="no-print inline-flex items-center gap-1 text-sm font-medium text-steel-500 hover:text-steel-800">
        <ChevronLeftIcon className="h-4 w-4" /> {backLabel}
      </Link>
      {q.error && <InlineError error={q.error} onRetry={() => void q.refetch()} />}
      {q.isLoading && <div className="h-32 animate-pulse rounded-2xl bg-steel-100" />}
      {r && (
        <>
          <PageHeader
            title={refName(r.patient) || 'Appointment'}
            description={formatDateLong(r.dateTime)}
            actions={
              q.data?.can.update && entity.updateFields.length > 0 ? (
                <Button variant="secondary" icon={<PencilSquareIcon className="h-4 w-4" />} onClick={() => setEditing(true)}>
                  Edit appointment
                </Button>
              ) : undefined
            }
          />
          <DetailList
            items={[
              ['When', formatRange(r.dateTime, rangeEnd(r, 'dateTime'))],
              ['Length', mins ? `${mins} minutes` : ''],
              [
                'Patient',
                patientId && patients?.can.read && base !== '/patient' ? (
                  <Link to={`${base}/patients/${patientId}`} className="font-medium text-brand-700 hover:underline">
                    {refName(r.patient)}
                  </Link>
                ) : (
                  refName(r.patient)
                ),
              ],
              ['Doctor', refName(r.doctor)],
            ]}
          />
          <VisitNotes appointment={r} source={`${base.slice(1)}-appointment-notes`} />
          <RecordDrawer entity={entity} id={editing ? r.id : null} onClose={() => setEditing(false)} source={`${base.slice(1)}-appointment`} />
        </>
      )}
    </Page>
  );
};

/** The visit notes on an appointment: what the doctor found and what happens next. */
export const VisitNotes = ({ appointment, source }: { appointment: Rec; source: string }) => {
  const { data: schema } = useSchema();
  const notes = entityOf(schema, NOTES);
  const toast = useToast();
  const create = useCreate(NOTES);
  const [adding, setAdding] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  // The page may not display the connection itself, so fall back to the parent the server lists it under.
  const field = notes ? (parentFieldFor(notes, APPTS)?.slug ?? (notes.parents.includes('appointment') ? 'appointment' : undefined)) : undefined;
  const list = useList(NOTES, { rows: 100, sort: 'date', order: 'desc', parent: field ? { field, id: appointment.id } : null, source }, Boolean(notes?.can.read && field));
  if (!notes?.can.read || !field) return null;
  const canAdd = notes.can.create && notes.createFields.length > 0;
  const records = list.data?.records ?? [];
  return (
    <Section
      title="Visit notes"
      description="Symptoms, diagnosis and the plan from this visit."
      action={
        canAdd ? (
          <Button size="sm" variant="primary" icon={<PlusIcon className="h-4 w-4" />} onClick={() => setAdding(true)}>
            Add note
          </Button>
        ) : undefined
      }
    >
      {list.isLoading ? (
        <SkeletonRows rows={2} />
      ) : list.error ? (
        <InlineError error={list.error} onRetry={() => void list.refetch()} />
      ) : records.length === 0 ? (
        <Empty icon={<ClipboardDocumentCheckIcon className="h-6 w-6" />} title="No visit notes yet" />
      ) : (
        <div className="space-y-3">
          {records.map((n) => (
            <NoteCard key={n.id} note={n} entity={notes} onOpen={() => setOpenId(n.id)} />
          ))}
        </div>
      )}
      <RecordDrawer entity={notes} id={openId} onClose={() => setOpenId(null)} source={source} title={(n) => `Visit note · ${formatDate(n.date)}`} />
      <CreateDrawer open={adding} onClose={() => setAdding(false)} title="Add visit note">
        <RecordForm
          entity={notes}
          mode="create"
          fixed={{ [field]: [appointment.id] }}
          defaults={{ date: todayKey() }}
          onCancel={() => setAdding(false)}
          onSubmit={async (values) => {
            await create.mutateAsync({ values, source });
            toast('Visit note added');
            setAdding(false);
          }}
        />
      </CreateDrawer>
    </Section>
  );
};

const NoteCard = ({ note, entity, onOpen }: { note: Rec; entity: EntityInfo; onOpen: () => void }) => {
  const has = (slug: string) => entity.readFields.includes(slug) && asText(note[slug]);
  const block = (slug: string, label: string) =>
    has(slug) ? (
      <div>
        <dt className="text-xs font-medium uppercase tracking-wide text-steel-500">{label}</dt>
        <dd className="mt-0.5 whitespace-pre-line text-sm text-steel-900">{asText(note[slug])}</dd>
      </div>
    ) : null;
  return (
    <button type="button" onClick={onOpen} className="block w-full rounded-2xl border border-steel-200 bg-white p-5 text-left shadow-sm transition hover:border-brand-300 hover:shadow">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <p className="font-semibold text-steel-900">{formatDate(note.date) || 'Visit note'}</p>
        {refName(note.medicalCode) && <span className="rounded-full bg-brand-50 px-2.5 py-0.5 text-xs font-medium text-brand-800">{refName(note.medicalCode)}</span>}
        {refName(note.doctor) && <span className="text-sm text-steel-500">{refName(note.doctor)}</span>}
      </div>
      <dl className="mt-3 grid gap-3 sm:grid-cols-2">
        {block('symptoms', 'Symptoms')}
        {block('diagnosis', 'Diagnosis')}
        {block('treatmentPlan', 'Treatment plan')}
        {block('followUpInstructions', 'Follow-up')}
        {block('labsRequested', 'Labs requested')}
      </dl>
    </button>
  );
};

// ── Patients ──────────────────────────────────────────────────────────────

export const PatientsPage = ({ base }: { base: string }) => {
  useTitle('Patients');
  const { data: schema } = useSchema();
  const entity = entityOf(schema, PATIENT);
  const navigate = useNavigate();
  const toast = useToast();
  const create = useCreate(PATIENT);
  const [adding, setAdding] = useState(false);
  const [search, setSearch] = useState('');
  const q = useDebounced(search, 300);
  const list = useList(PATIENT, { rows: 200, sort: 'name', order: 'asc', q, source: `${base.slice(1)}-patients` }, Boolean(entity?.can.read && entity.listable));
  if (!schema) return null;
  if (!entity?.can.read || !entity.listable) return <NotAvailable />;
  const records = list.data?.records ?? [];
  const canAdd = entity.can.create && entity.createFields.length > 0;
  return (
    <Page>
      <PageHeader
        title="Patients"
        description={list.data ? `${list.data.total} patient${list.data.total === 1 ? '' : 's'}` : undefined}
        actions={
          canAdd ? (
            <Button variant="primary" icon={<PlusIcon className="h-4 w-4" />} onClick={() => setAdding(true)}>
              New patient
            </Button>
          ) : undefined
        }
      />
      <SearchInput value={search} onChange={setSearch} placeholder="Search by name…" className="max-w-md" />
      {list.isLoading ? (
        <SkeletonRows rows={6} />
      ) : list.error ? (
        <InlineError error={list.error} onRetry={() => void list.refetch()} />
      ) : records.length === 0 ? (
        <Empty icon={<UserGroupIcon className="h-6 w-6" />} title={q ? `No patients match “${q}”` : 'No patients yet'} />
      ) : (
        <Panel>
          {records.map((p) => {
            const name = personName(p.name) || 'Patient';
            const a = age(p.birthdate);
            return (
              <Row key={p.id} onClick={() => navigate(`${base}/patients/${p.id}`)}>
                <Avatar name={name} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-medium text-steel-900">{name}</p>
                  <p className="truncate text-sm text-steel-500">
                    {[a !== null ? `${a} yrs` : '', asText(p.birthdate) && `Born ${formatDate(p.birthdate)}`, asText(p.phone), asText(p.email)].filter(Boolean).join(' · ')}
                  </p>
                </div>
              </Row>
            );
          })}
        </Panel>
      )}
      <CreateDrawer open={adding} onClose={() => setAdding(false)} title="New patient">
        <RecordForm
          entity={entity}
          mode="create"
          onCancel={() => setAdding(false)}
          onSubmit={async (values) => {
            const { record } = await create.mutateAsync({ values, source: `${base.slice(1)}-patients` });
            toast('Patient added');
            setAdding(false);
            navigate(`${base}/patients/${record.id}`);
          }}
        />
      </CreateDrawer>
    </Page>
  );
};

/** Chart sections, in the order a clinician reads them. */
const CHART: Array<{ slug: string; label: string; columns?: string[] }> = [
  { slug: 'allergies', label: 'Allergies', columns: ['name', 'onsetDate', 'symptoms'] },
  { slug: 'appointments', label: 'Appointments', columns: ['dateTime', 'doctor'] },
  { slug: 'prescriptions', label: 'Prescriptions', columns: ['name', 'dose', 'frequency', 'dateOrdered', 'doctor'] },
  { slug: 'lab-reports', label: 'Lab reports', columns: ['type', 'date', 'results', 'doctor'] },
  { slug: 'vaccinations', label: 'Vaccinations', columns: ['vaccinationName', 'date'] },
  { slug: 'family-history', label: 'Family history', columns: ['familyMemberName', 'familyMemberRelationship', 'issue', 'dateOfIssue', 'living'] },
  { slug: 'messages', label: 'Messages', columns: ['dateTime', 'sender', 'message'] },
];

const DEMOGRAPHICS = ['birthdate', 'genderAtBirth', 'genderIdentity', 'race', 'ethnicity', 'phone', 'email', 'address', 'emergencyContactName', 'emergencyContactPhone', 'emergencyContactRelationship'];

export const PatientChart = ({ base }: { base: string }) => {
  const { id = '' } = useParams();
  const { data: schema } = useSchema();
  const patients = entityOf(schema, PATIENT);
  const q = useRecord(PATIENT, id, `${base.slice(1)}-chart`);
  const [params, setParams] = useSearchParams();
  const [editing, setEditing] = useState(false);
  const p = q.data?.record;
  const name = personName(p?.name) || 'Patient';
  useTitle(p ? name : 'Patient');

  const sections = useMemo(() => chartSections(schema, id, base), [schema, id, base]);
  const allergies = sections.find((s) => s.slug === 'allergies');
  const allergyList = useList('allergies', allergies?.params ?? {}, Boolean(allergies));
  const active = sections.some((s) => s.slug === params.get('tab')) ? params.get('tab')! : 'overview';

  if (!schema) return null;
  if (!patients?.can.read) return <NotAvailable />;
  const a = age(p?.birthdate);
  const allergyNames = (allergyList.data?.records ?? []).map((r) => asText(r.name)).filter(Boolean);
  return (
    <Page>
      <Link to={`${base}/patients`} className="no-print inline-flex items-center gap-1 text-sm font-medium text-steel-500 hover:text-steel-800">
        <ChevronLeftIcon className="h-4 w-4" /> Patients
      </Link>
      {q.error && <InlineError error={q.error} onRetry={() => void q.refetch()} />}
      {q.isLoading && <div className="h-36 animate-pulse rounded-2xl bg-steel-100" />}
      {p && (
        <>
          <Panel className="p-6">
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
              <Avatar name={name} size="xl" />
              <div className="min-w-0 flex-1">
                <h1 className="truncate text-2xl font-semibold tracking-tight text-steel-900">{name}</h1>
                <p className="mt-0.5 text-sm text-steel-600">
                  {[a !== null ? `${a} years old` : '', asText(p.birthdate) && `Born ${formatDate(p.birthdate)}`, asText(p.genderIdentity) || asText(p.genderAtBirth)].filter(Boolean).join(' · ')}
                </p>
                {asText(p.phone) && (
                  <p className="mt-2 flex items-center gap-1.5 text-sm text-steel-600">
                    <PhoneIcon className="h-4 w-4 text-steel-400" aria-hidden="true" />
                    <a href={`tel:${asText(p.phone).replace(/[^\d+]/g, '')}`} className="hover:underline">
                      {asText(p.phone)}
                    </a>
                  </p>
                )}
              </div>
              {q.data?.can.update && patients.updateFields.length > 0 && (
                <Button variant="secondary" icon={<PencilSquareIcon className="h-4 w-4" />} onClick={() => setEditing(true)}>
                  Edit patient
                </Button>
              )}
            </div>
            {allergies && (
              <div className={cx('mt-5 flex items-start gap-2 rounded-xl px-4 py-2.5 text-sm', allergyNames.length ? 'bg-rose-50 text-rose-900' : 'bg-steel-50 text-steel-600')}>
                {allergyNames.length > 0 && <ExclamationTriangleIcon className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />}
                <span>
                  <span className="font-medium">Allergies:</span> {allergyList.isLoading ? '…' : allergyNames.length ? allergyNames.join(', ') : 'none recorded'}
                </span>
              </div>
            )}
          </Panel>
          <Tabs
            tabs={[{ id: 'overview', label: 'Overview' }, ...sections.map((s) => ({ id: s.slug, label: s.label }))]}
            active={active}
            onChange={(t) => setParams({ tab: t }, { replace: true })}
          />
          {active === 'overview' && (
            <Panel className="p-6">
              <RecordFields entity={patients} record={p} only={DEMOGRAPHICS.filter((f) => patients.readFields.includes(f))} />
            </Panel>
          )}
          {sections.map((s) => (s.slug === active ? <ChartSection key={s.slug} section={s} patientId={id} base={base} /> : null))}
          <RecordDrawer entity={patients} id={editing ? p.id : null} onClose={() => setEditing(false)} source={`${base.slice(1)}-chart`} />
        </>
      )}
    </Page>
  );
};

interface ChartSectionDef {
  slug: string;
  label: string;
  columns?: string[];
  entity: EntityInfo;
  params: ListParams;
}

const chartSections = (schema: Schema | undefined, patientId: string, base: string): ChartSectionDef[] =>
  CHART.flatMap((c) => {
    const entity = entityOf(schema, c.slug);
    const params = byPatient(entity, patientId, { rows: 200, source: `${base.slice(1)}-chart-${c.slug}` });
    return entity && params ? [{ ...c, entity, params }] : [];
  });

const ChartSection = ({ section, patientId, base }: { section: ChartSectionDef; patientId: string; base: string }) => {
  const navigate = useNavigate();
  const toast = useToast();
  const create = useCreate(section.entity.slug);
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const { entity, params } = section;
  const canAdd = entity.can.create && entity.createFields.length > 0 && (Boolean(params.parent) || entity.createFields.includes('patient'));
  const isAppt = entity.slug === APPTS;
  return (
    <div className="space-y-3">
      <EntityTable
        entity={entity}
        parent={params.parent}
        filters={params.filters}
        columns={section.columns?.filter((c) => entity.readFields.includes(c))}
        onOpen={(r) => (isAppt ? navigate(`${base}/appointments/${r.id}`) : setOpenId(r.id))}
        onCreate={canAdd ? () => setAdding(true) : undefined}
        createLabel={`Add ${singular(section.label).toLowerCase()}`}
        emptyTitle={`No ${section.label.toLowerCase()} recorded`}
        source={params.source}
      />
      <RecordDrawer entity={entity} id={openId} onClose={() => setOpenId(null)} source={params.source} />
      <CreateDrawer open={adding} onClose={() => setAdding(false)} title={`Add ${singular(section.label).toLowerCase()}`}>
        <RecordForm
          entity={entity}
          mode="create"
          fixed={{ patient: [patientId], ...(entity.createFields.includes('dateTime') && entity.slug === MESSAGES ? { dateTime: nowWallClock() } : {}) }}
          onCancel={() => setAdding(false)}
          onSubmit={async (values) => {
            await create.mutateAsync({ values, source: params.source });
            toast(`${singular(section.label)} added`);
            setAdding(false);
          }}
        />
      </CreateDrawer>
    </div>
  );
};

// ── Messages ──────────────────────────────────────────────────────────────

/**
 * Messages. Patients see every message on their record, both ways, as one
 * conversation. Clinicians and staff see the messages they sent (the Knack
 * template's own scope: Messages has a Sender but no recipient), grouped by
 * patient, and write to any patient they can pick.
 */
export const MessagesPage = ({ base }: { base: string }) => {
  useTitle('Messages');
  const { me } = useSession();
  const { data: schema } = useSchema();
  const entity = entityOf(schema, MESSAGES);
  const toast = useToast();
  const create = useCreate(MESSAGES);
  const [composing, setComposing] = useState(false);
  const [draft, setDraft] = useState('');
  const isPatient = base === '/patient';
  const list = useList(MESSAGES, { rows: 500, sort: 'dateTime', order: isPatient ? 'asc' : 'desc', source: `${base.slice(1)}-messages` }, Boolean(entity?.can.read && entity.listable));
  const records = list.data?.records ?? [];
  if (!schema) return null;
  if (!entity?.can.read || !entity.listable) return <NotAvailable />;
  const canSend = entity.can.create && entity.createFields.includes('message');
  const mine = (r: Rec) => refId(r.sender) === me?.user.accountId;
  const fixedTime = entity.createFields.includes('dateTime') ? { dateTime: nowWallClock() } : {};

  if (isPatient) {
    return (
      <Page className="max-w-3xl">
        <PageHeader title="Messages" description="Your conversation with the practice." />
        {list.isLoading ? (
          <SkeletonRows rows={4} />
        ) : list.error ? (
          <InlineError error={list.error} onRetry={() => void list.refetch()} />
        ) : records.length === 0 ? (
          <Empty icon={<ChatBubbleLeftRightIcon className="h-6 w-6" />} title="No messages yet">
            {canSend ? 'Write to your care team below.' : undefined}
          </Empty>
        ) : (
          <ol className="space-y-3" aria-label="Conversation">
            {records.map((r) => (
              <li key={r.id} className={cx('flex', mine(r) ? 'justify-end' : 'justify-start')}>
                <div className={cx('max-w-[85%] rounded-2xl px-4 py-3 shadow-sm', mine(r) ? 'rounded-br-md bg-brand-600 text-white' : 'rounded-bl-md border border-steel-200 bg-white text-steel-900')}>
                  <p className="whitespace-pre-line text-sm">{asText(r.message)}</p>
                  <p className={cx('mt-1.5 text-xs', mine(r) ? 'text-brand-100' : 'text-steel-500')}>
                    {mine(r) ? 'You' : refName(r.sender) || 'Practice'} · {formatDateTime(r.dateTime)}
                  </p>
                </div>
              </li>
            ))}
          </ol>
        )}
        {canSend && (
          <form
            className="sticky bottom-20 flex items-end gap-2 rounded-2xl border border-steel-200 bg-white p-2 shadow-md lg:bottom-4"
            onSubmit={async (e) => {
              e.preventDefault();
              if (!draft.trim()) return;
              try {
                await create.mutateAsync({ values: { message: draft.trim(), ...fixedTime }, source: 'patient-messages' });
                setDraft('');
              } catch (err) {
                toast((err as Error).message, 'error');
              }
            }}
          >
            <label htmlFor="msg" className="sr-only">
              Message
            </label>
            <textarea
              id="msg"
              rows={2}
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              placeholder="Write a message…"
              className="min-h-[2.75rem] flex-1 resize-none rounded-xl border-0 px-3 py-2 text-sm focus:outline-none focus:ring-0"
            />
            <Button type="submit" variant="primary" icon={<PaperAirplaneIcon className="h-4 w-4" />} loading={create.isPending} disabled={!draft.trim()}>
              Send
            </Button>
          </form>
        )}
        <p className="text-xs text-steel-500">For anything urgent, call the practice. In an emergency, call 911.</p>
      </Page>
    );
  }

  return (
    <Page>
      <PageHeader
        title="Messages"
        description={entity.can.delete || !records.some((r) => !mine(r)) ? 'Messages you have sent to patients.' : 'Messages with patients.'}
        actions={
          canSend ? (
            <Button variant="primary" icon={<PaperAirplaneIcon className="h-4 w-4" />} onClick={() => setComposing(true)}>
              New message
            </Button>
          ) : undefined
        }
      />
      <EntityTable entity={entity} columns={['dateTime', 'patient', 'sender', 'message'].filter((c) => entity.readFields.includes(c))} emptyTitle="No messages yet" source={`${base.slice(1)}-messages`} />
      <CreateDrawer open={composing} onClose={() => setComposing(false)} title="New message">
        <RecordForm
          entity={entity}
          mode="create"
          fields={['patient', 'message'].filter((f) => entity.createFields.includes(f))}
          fixed={fixedTime}
          submitLabel="Send"
          onCancel={() => setComposing(false)}
          onSubmit={async (values) => {
            await create.mutateAsync({ values, source: `${base.slice(1)}-messages` });
            toast('Message sent');
            setComposing(false);
          }}
        />
      </CreateDrawer>
    </Page>
  );
};

/** A small "today" list of appointments, for home screens. */
export const TodayList = ({ records, base, showDoctor, loading, empty }: { records: Rec[]; base: string; showDoctor?: boolean; loading?: boolean; empty: ReactNode }) => {
  const navigate = useNavigate();
  if (loading) return <SkeletonRows rows={3} />;
  if (!records.length) return <>{empty}</>;
  return (
    <Panel>
      <ol>
        {records.map((a) => (
          <li key={a.id}>
            <Row onClick={() => navigate(`${base}/appointments/${a.id}`)}>
              <div className="w-24 shrink-0">
                <p className="text-sm font-semibold tabular-nums text-steel-900">{formatTime(a.dateTime)}</p>
                {apptEnd(a) && <p className="text-xs text-steel-500">until {formatTime(apptEnd(a))}</p>}
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium text-steel-900">{refName(a.patient) || 'Patient'}</p>
                {showDoctor && <p className="truncate text-sm text-steel-500">{refName(a.doctor)}</p>}
              </div>
            </Row>
          </li>
        ))}
      </ol>
    </Panel>
  );
};

