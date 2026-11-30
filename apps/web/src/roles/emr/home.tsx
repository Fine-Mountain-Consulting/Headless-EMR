/**
 * Home screens for the care team: clinicians (doctors and nurses) and the
 * office (front and back office staff, office managers).
 */
import { Link, useNavigate } from 'react-router-dom';
import { CalendarDaysIcon, ChatBubbleLeftRightIcon, ClipboardDocumentListIcon, ClockIcon, UserGroupIcon, UserPlusIcon } from '@heroicons/react/24/outline';
import { StatTile } from '../../ui';
import { useSession } from '../../lib/session';
import { useList } from '../../lib/records';
import { entityOf, useSchema } from '../../lib/schema';
import { addDays, dayKey, formatDate, formatDateLong, greeting, todayKey } from '../../lib/format';
import { useTitle } from '../../lib/hooks';
import { Empty, Page, Panel, Section, TextLink } from '../../components/ui';
import { AppointmentRow, IconBubble } from '../shared/cards';
import { APPTS, MESSAGES, PATIENT, TodayList, useAppointments } from './common';

export const CareTeamHome = ({ base, mine }: { base: string; mine: boolean }) => {
  useTitle('Today');
  const { me } = useSession();
  const navigate = useNavigate();
  const { data: schema } = useSchema();
  const appts = entityOf(schema, APPTS);
  const patients = entityOf(schema, PATIENT);
  const list = useAppointments(`${base.slice(1)}-home`);
  const patientCount = useList(PATIENT, { rows: 1, source: `${base.slice(1)}-home` }, Boolean(patients?.can.read && patients.listable));
  const today = todayKey();
  const all = list.data?.records ?? [];
  const todays = all.filter((a) => dayKey(a.dateTime) === today);
  const weekEnd = addDays(today, 7);
  const week = all.filter((a) => dayKey(a.dateTime) >= today && dayKey(a.dateTime) < weekEnd);
  const upcoming = all.filter((a) => dayKey(a.dateTime) > today);
  if (!schema) return null;
  const canList = (slug: string) => Boolean(entityOf(schema, slug)?.can.read && entityOf(schema, slug)?.listable);
  const links = [
    canList(APPTS) && { label: mine ? 'My schedule' : 'Schedule', to: `${base}/schedule`, icon: CalendarDaysIcon },
    canList(PATIENT) && { label: 'Patients', to: `${base}/patients`, icon: UserGroupIcon },
    patients?.can.create && { label: 'New patient', to: `${base}/patients`, icon: UserPlusIcon },
    canList('prescriptions') && base === '/clinician' && { label: 'Prescriptions', to: `${base}/prescriptions`, icon: ClipboardDocumentListIcon },
    canList(MESSAGES) && { label: 'Messages', to: `${base}/messages`, icon: ChatBubbleLeftRightIcon },
  ].filter(Boolean) as Array<{ label: string; to: string; icon: typeof ClockIcon }>;

  return (
    <Page>
      <header>
        <p className="text-sm font-medium text-brand-700">{formatDateLong(new Date().toISOString())}</p>
        <h1 className="mt-1 text-2xl font-semibold tracking-tight sm:text-3xl">
          {greeting()}, {me?.user.name}
        </h1>
      </header>
      <div className="grid grid-cols-2 gap-3 lg:grid-cols-3">
        {canList(APPTS) && <StatTile label={mine ? 'Your visits today' : 'Visits today'} value={todays.length} icon={<CalendarDaysIcon className="h-5 w-5" />} loading={list.isLoading} />}
        {canList(APPTS) && <StatTile label="Next 7 days" value={week.length} icon={<ClockIcon className="h-5 w-5" />} loading={list.isLoading} />}
        {canList(PATIENT) && <StatTile label="Patients" value={patientCount.data?.total ?? '—'} icon={<UserGroupIcon className="h-5 w-5" />} loading={patientCount.isLoading} />}
      </div>
      {links.length > 0 && (
        <nav aria-label="Quick links" className="grid grid-cols-2 gap-3 lg:grid-cols-4">
          {links.map((l) => (
            <Link
              key={l.label}
              to={l.to}
              className="flex items-center gap-3 rounded-2xl border border-steel-200 bg-white p-4 shadow-sm transition hover:border-brand-300 hover:shadow focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-brand-500"
            >
              <IconBubble icon={l.icon} />
              <span className="text-sm font-medium text-steel-800">{l.label}</span>
            </Link>
          ))}
        </nav>
      )}
      {appts?.can.read && appts.listable && (
        <div className="grid gap-6 lg:grid-cols-2">
          <Section title="Today’s appointments" action={<TextLink to={`${base}/schedule`}>Full schedule</TextLink>}>
            <TodayList
              records={todays}
              base={base}
              showDoctor={!mine}
              loading={list.isLoading}
              empty={
                <Empty icon={<CalendarDaysIcon className="h-6 w-6" />} title="Nothing on the books today">
                  {upcoming.length ? `Next appointment: ${formatDate(upcoming[0]!.dateTime)}.` : 'No upcoming appointments.'}
                </Empty>
              }
            />
          </Section>
          <Section title="Coming up">
            {upcoming.length === 0 ? (
              <Empty title="No upcoming appointments" />
            ) : (
              <Panel>
                {upcoming.slice(0, 6).map((a) => (
                  <AppointmentRow key={a.id} appt={a} showPatient showDoctor={!mine} onOpen={() => navigate(`${base}/appointments/${a.id}`)} />
                ))}
              </Panel>
            )}
          </Section>
        </div>
      )}
      {mine && appts?.can.read && !list.isLoading && all.length === 0 && (
        <p className="text-sm text-steel-500">Appointments show here when you’re the doctor on them.</p>
      )}
    </Page>
  );
};
