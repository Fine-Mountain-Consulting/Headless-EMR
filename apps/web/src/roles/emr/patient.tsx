/**
 * The patient's portal: appointments with the visit notes the doctor wrote,
 * prescriptions, lab results and messages (the Knack template's patient
 * pages), plus their health record and profile when an owner switches those
 * features on.
 */
import { useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  BeakerIcon,
  CalendarDaysIcon,
  ChatBubbleLeftRightIcon,
  ClipboardDocumentListIcon,
  HeartIcon,
  PencilSquareIcon,
} from '@heroicons/react/24/outline';
import { Button, PageHeader } from '../../ui';
import { useSession } from '../../lib/session';
import { asText, refName, useList, useUpdate, type Rec } from '../../lib/records';
import { entityOf, useSchema } from '../../lib/schema';
import { age, firstName, formatDate, formatDateLong, formatTimeRange, greeting, relative } from '../../lib/format';
import { useTitle } from '../../lib/hooks';
import { RecordFields, RecordForm } from '../../components/fields';
import { RecordDrawer } from '../../components/RecordDrawer';
import { Avatar, Empty, InlineError, Page, Panel, Section, SkeletonRows, TextLink, useToast } from '../../components/ui';
import { AppointmentRow, IconBubble, Row, apptEnd, splitAppointments } from '../shared/cards';
import { GroupedByMonth, Segmented } from '../shared/common';
import { AccountSettings } from '../shared/Account';
import { NotAvailable } from '../shared/EntityPages';
import { APPTS, MESSAGES, PATIENT, personName, useAppointments } from './common';

const can = (schema: ReturnType<typeof useSchema>['data'], slug: string) => Boolean(entityOf(schema, slug)?.can.read && entityOf(schema, slug)?.listable);

export const PatientHome = () => {
  useTitle('Home');
  const { me } = useSession();
  const { data: schema } = useSchema();
  const navigate = useNavigate();
  const appts = useAppointments('patient-home');
  const labs = useList('lab-reports', { rows: 3, sort: 'date', order: 'desc', source: 'patient-home' }, can(schema, 'lab-reports'));
  const meds = useList('prescriptions', { rows: 4, sort: 'dateOrdered', order: 'desc', source: 'patient-home' }, can(schema, 'prescriptions'));
  const msgs = useList(MESSAGES, { rows: 1, sort: 'dateTime', order: 'desc', source: 'patient-home' }, can(schema, MESSAGES));
  const { upcoming } = splitAppointments(appts.data?.records ?? []);
  const next = upcoming[0];
  if (!schema) return null;

  const tiles = [
    can(schema, APPTS) && { label: 'Appointments', to: '/patient/appointments', icon: CalendarDaysIcon, tone: 'brand' as const },
    can(schema, 'prescriptions') && { label: 'Prescriptions', to: '/patient/prescriptions', icon: ClipboardDocumentListIcon, tone: 'amber' as const },
    can(schema, 'lab-reports') && { label: 'Lab results', to: '/patient/labs', icon: BeakerIcon, tone: 'sky' as const },
    can(schema, MESSAGES) && { label: 'Messages', to: '/patient/messages', icon: ChatBubbleLeftRightIcon, tone: 'violet' as const },
    can(schema, 'allergies') && { label: 'My health', to: '/patient/health', icon: HeartIcon, tone: 'rose' as const },
  ].filter(Boolean) as Array<{ label: string; to: string; icon: typeof HeartIcon; tone: 'brand' | 'amber' | 'sky' | 'violet' | 'rose' }>;

  return (
    <Page>
      <header>
        <p className="text-sm font-medium text-brand-700">{formatDateLong(new Date().toISOString())}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight text-steel-900 sm:text-3xl">
          {greeting()}, {firstName(me?.user.name ?? '')}
        </h1>
      </header>

      {can(schema, APPTS) &&
        (appts.isLoading ? (
          <div className="h-36 animate-pulse rounded-3xl bg-brand-100/60" />
        ) : appts.error ? (
          <InlineError error={appts.error} onRetry={() => void appts.refetch()} />
        ) : next ? (
          <button
            type="button"
            onClick={() => navigate(`/patient/appointments/${next.id}`)}
            className="w-full rounded-3xl bg-gradient-to-br from-brand-600 to-brand-800 p-6 text-left text-white shadow-md transition hover:shadow-lg focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-brand-300 sm:p-8"
          >
            <p className="text-sm font-medium text-brand-100">Next appointment · {relative(next.dateTime)}</p>
            <p className="mt-2 text-2xl font-semibold sm:text-3xl">{formatDateLong(next.dateTime)}</p>
            <p className="mt-1 text-brand-50">
              {formatTimeRange(next.dateTime, apptEnd(next))}
              {refName(next.doctor) && ` · ${refName(next.doctor)}`}
            </p>
          </button>
        ) : (
          <Panel className="p-6">
            <p className="font-medium text-steel-900">No upcoming appointments</p>
            <p className="mt-1 text-sm text-steel-500">To book a visit, call the practice or send a message.</p>
          </Panel>
        ))}

      <nav aria-label="Sections" className="grid grid-cols-2 gap-3 lg:grid-cols-5">
        {tiles.map((t) => (
          <button
            key={t.to}
            type="button"
            onClick={() => navigate(t.to)}
            className="flex items-center gap-3 rounded-2xl border border-steel-200 bg-white p-4 text-left shadow-sm transition hover:border-brand-300 hover:shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
          >
            <IconBubble icon={t.icon} tone={t.tone} />
            <span className="text-sm font-medium text-steel-800">{t.label}</span>
          </button>
        ))}
      </nav>

      <div className="grid gap-6 lg:grid-cols-2">
        {can(schema, 'lab-reports') && (
          <Section title="Recent lab results" action={<TextLink to="/patient/labs">All results</TextLink>}>
            {labs.isLoading ? (
              <SkeletonRows rows={2} />
            ) : !labs.data?.records.length ? (
              <Empty icon={<BeakerIcon className="h-6 w-6" />} title="No lab results yet" />
            ) : (
              <Panel>
                {labs.data.records.map((r) => (
                  <Row key={r.id} onClick={() => navigate(`/patient/labs?open=${r.id}`)}>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-steel-900">{asText(r.type) || 'Lab report'}</p>
                      <p className="line-clamp-1 text-sm text-steel-500">{[formatDate(r.date), asText(r.results)].filter(Boolean).join(' · ')}</p>
                    </div>
                  </Row>
                ))}
              </Panel>
            )}
          </Section>
        )}
        {can(schema, 'prescriptions') && (
          <Section title="Prescriptions" action={<TextLink to="/patient/prescriptions">All prescriptions</TextLink>}>
            {meds.isLoading ? (
              <SkeletonRows rows={2} />
            ) : !meds.data?.records.length ? (
              <Empty icon={<ClipboardDocumentListIcon className="h-6 w-6" />} title="No prescriptions" />
            ) : (
              <Panel>
                {meds.data.records.map((r) => (
                  <Row key={r.id}>
                    <div className="min-w-0 flex-1">
                      <p className="font-medium text-steel-900">{asText(r.name) || 'Prescription'}</p>
                      <p className="truncate text-sm text-steel-500">{[asText(r.dose), asText(r.frequency)].filter(Boolean).join(' · ')}</p>
                    </div>
                  </Row>
                ))}
              </Panel>
            )}
          </Section>
        )}
      </div>
      {can(schema, MESSAGES) && msgs.data?.records[0] && (
        <Section title="Latest message" action={<TextLink to="/patient/messages">Open messages</TextLink>}>
          <Panel className="p-5">
            <p className="line-clamp-2 text-sm text-steel-800">{asText(msgs.data.records[0].message)}</p>
            <p className="mt-1 text-xs text-steel-500">
              {refName(msgs.data.records[0].sender)} · {formatDate(msgs.data.records[0].dateTime)}
            </p>
          </Panel>
        </Section>
      )}
    </Page>
  );
};

export const PatientAppointments = () => {
  useTitle('Appointments');
  const { data: schema } = useSchema();
  const navigate = useNavigate();
  const list = useAppointments('patient-appointments');
  const [tab, setTab] = useState<'upcoming' | 'past'>('upcoming');
  const { upcoming, past } = useMemo(() => splitAppointments(list.data?.records ?? []), [list.data]);
  if (!schema) return null;
  if (!can(schema, APPTS)) return <NotAvailable />;
  const shown = tab === 'upcoming' ? upcoming : past;
  return (
    <Page>
      <PageHeader title="Appointments" description="Your visits, and the notes your doctor wrote after each one. To book or change a visit, call the practice." />
      <Segmented
        label="Appointments"
        value={tab}
        onChange={setTab}
        options={[
          { id: 'upcoming', label: 'Upcoming', count: upcoming.length },
          { id: 'past', label: 'Past', count: past.length },
        ]}
      />
      {list.isLoading ? (
        <SkeletonRows rows={4} />
      ) : list.error ? (
        <InlineError error={list.error} onRetry={() => void list.refetch()} />
      ) : shown.length === 0 ? (
        <Empty icon={<CalendarDaysIcon className="h-6 w-6" />} title={tab === 'upcoming' ? 'No upcoming appointments' : 'No past appointments'} />
      ) : (
        <GroupedByMonth records={shown} dateKey="dateTime" render={(a) => <AppointmentRow key={a.id} appt={a} onOpen={() => navigate(`/patient/appointments/${a.id}`)} />} />
      )}
    </Page>
  );
};

/** A simple list page over one of the patient's own tables. */
const OwnList = ({
  slug,
  title,
  description,
  icon: Icon,
  sort,
  primary,
  secondary,
  empty,
}: {
  slug: string;
  title: string;
  description: string;
  icon: typeof HeartIcon;
  sort: string;
  primary: (r: Rec) => string;
  secondary: (r: Rec) => string;
  empty: string;
}) => {
  useTitle(title);
  const { data: schema } = useSchema();
  const entity = entityOf(schema, slug);
  const [openId, setOpenId] = useState<string | null>(() => new URLSearchParams(window.location.search).get('open'));
  const list = useList(slug, { rows: 500, sort, order: 'desc', source: `patient-${slug}` }, Boolean(entity?.can.read && entity.listable));
  if (!schema) return null;
  if (!entity?.can.read || !entity.listable) return <NotAvailable />;
  const records = list.data?.records ?? [];
  return (
    <Page>
      <PageHeader title={title} description={description} />
      {list.isLoading ? (
        <SkeletonRows rows={4} />
      ) : list.error ? (
        <InlineError error={list.error} onRetry={() => void list.refetch()} />
      ) : records.length === 0 ? (
        <Empty icon={<Icon className="h-6 w-6" />} title={empty} />
      ) : (
        <GroupedByMonth
          records={records}
          dateKey={sort}
          render={(r) => (
            <Row key={r.id} onClick={() => setOpenId(r.id)}>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-steel-900">{primary(r)}</p>
                <p className="line-clamp-1 text-sm text-steel-500">{secondary(r)}</p>
              </div>
            </Row>
          )}
        />
      )}
      <RecordDrawer entity={entity} id={openId} onClose={() => setOpenId(null)} source={`patient-${slug}`} title={primary} />
    </Page>
  );
};

export const PatientPrescriptions = () => (
  <OwnList
    slug="prescriptions"
    title="Prescriptions"
    description="Medications your doctors have prescribed. For a refill, send a message."
    icon={ClipboardDocumentListIcon}
    sort="dateOrdered"
    primary={(r) => asText(r.name) || 'Prescription'}
    secondary={(r) => [asText(r.dose), asText(r.frequency), refName(r.doctor), asText(r.dateOrdered) && `Ordered ${formatDate(r.dateOrdered)}`].filter(Boolean).join(' · ')}
    empty="No prescriptions"
  />
);

export const PatientLabs = () => (
  <OwnList
    slug="lab-reports"
    title="Lab results"
    description="Results from tests your doctors ordered. Questions? Send your care team a message."
    icon={BeakerIcon}
    sort="date"
    primary={(r) => asText(r.type) || 'Lab report'}
    secondary={(r) => [refName(r.doctor), asText(r.results)].filter(Boolean).join(' · ')}
    empty="No lab results yet"
  />
);

/** Allergies, vaccinations and family history (portal feature "Patients see their health record"). */
export const PatientHealth = () => {
  useTitle('My health');
  const { data: schema } = useSchema();
  const sections = [
    { slug: 'allergies', title: 'Allergies', sort: 'onsetDate', primary: (r: Rec) => asText(r.name), secondary: (r: Rec) => [asText(r.onsetDate) && `Since ${formatDate(r.onsetDate)}`, asText(r.symptoms)].filter(Boolean).join(' · ') },
    { slug: 'vaccinations', title: 'Vaccinations', sort: 'date', primary: (r: Rec) => asText(r.vaccinationName), secondary: (r: Rec) => formatDate(r.date) },
    {
      slug: 'family-history',
      title: 'Family history',
      sort: 'dateOfIssue',
      primary: (r: Rec) => [asText(r.issue), asText(r.familyMemberRelationship)].filter(Boolean).join(' · '),
      secondary: (r: Rec) => [personName(r.familyMemberName), asText(r.dateOfIssue) && formatDate(r.dateOfIssue)].filter(Boolean).join(' · '),
    },
  ].filter((s) => can(schema, s.slug));
  if (!schema) return null;
  if (!sections.length) return <NotAvailable />;
  return (
    <Page>
      <PageHeader title="My health" description="What your care team has on record. If something is wrong or missing, let them know." />
      <div className="grid gap-6 lg:grid-cols-3">
        {sections.map((s) => (
          <HealthList key={s.slug} {...s} />
        ))}
      </div>
    </Page>
  );
};

const HealthList = ({ slug, title, sort, primary, secondary }: { slug: string; title: string; sort: string; primary: (r: Rec) => string; secondary: (r: Rec) => string }) => {
  const list = useList(slug, { rows: 200, sort, order: 'desc', source: 'patient-health' });
  const records = list.data?.records ?? [];
  return (
    <Section title={title}>
      {list.isLoading ? (
        <SkeletonRows rows={2} />
      ) : list.error ? (
        <InlineError error={list.error} onRetry={() => void list.refetch()} />
      ) : records.length === 0 ? (
        <Empty title="None recorded" />
      ) : (
        <Panel>
          {records.map((r) => (
            <Row key={r.id}>
              <div className="min-w-0 flex-1">
                <p className="font-medium text-steel-900">{primary(r) || '—'}</p>
                {secondary(r) && <p className="text-sm text-steel-500">{secondary(r)}</p>}
              </div>
            </Row>
          ))}
        </Panel>
      )}
    </Section>
  );
};

export const PatientProfile = () => {
  useTitle('My profile');
  const { me } = useSession();
  const { data: schema } = useSchema();
  const entity = entityOf(schema, PATIENT);
  const toast = useToast();
  const update = useUpdate(PATIENT);
  const [editing, setEditing] = useState(false);
  const self = useList(PATIENT, { rows: 1, source: 'patient-profile' }, Boolean(entity?.can.read));
  const record = self.data?.records[0];
  if (!schema) return null;
  const name = personName(record?.name) || me?.user.name || '';
  const a = age(record?.birthdate);
  return (
    <Page className="max-w-4xl">
      <PageHeader
        title="My profile"
        actions={
          record && entity?.can.update && entity.updateFields.length > 0 && !editing ? (
            <Button variant="secondary" icon={<PencilSquareIcon className="h-4 w-4" />} onClick={() => setEditing(true)}>
              Edit
            </Button>
          ) : undefined
        }
      />
      <Panel className="p-6">
        <div className="flex items-center gap-4">
          <Avatar name={name} size="xl" />
          <div className="min-w-0">
            <p className="truncate text-xl font-semibold text-steel-900">{name}</p>
            <p className="truncate text-sm text-steel-500">{asText(record?.email) || me?.user.email}</p>
            {a !== null && (
              <p className="text-sm text-steel-500">
                Born {formatDate(record?.birthdate)} · {a} years old
              </p>
            )}
          </div>
        </div>
        {self.isLoading && <SkeletonRows rows={1} />}
        {record && entity && (
          <div className="mt-6 border-t border-steel-100 pt-6">
            {editing ? (
              <RecordForm
                entity={entity}
                mode="update"
                record={record}
                onCancel={() => setEditing(false)}
                onSubmit={async (values) => {
                  await update.mutateAsync({ id: record.id, values, source: 'patient-profile' });
                  toast('Profile saved');
                  setEditing(false);
                }}
              />
            ) : (
              <RecordFields entity={entity} record={record} exclude={['name', 'email']} />
            )}
          </div>
        )}
        {!entity?.can.update && <p className="mt-6 text-sm text-steel-500">To update your details, contact the practice.</p>}
      </Panel>
      <AccountSettings source="patient-account" />
    </Page>
  );
};
