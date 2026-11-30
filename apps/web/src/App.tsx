import { useEffect, type ReactNode } from 'react';
import { Navigate, Outlet, Route, Routes, useLocation, useNavigate } from 'react-router-dom';
import {
  BeakerIcon,
  BoltIcon,
  CalendarDaysIcon,
  ChatBubbleLeftRightIcon,
  ClipboardDocumentCheckIcon,
  ClipboardDocumentListIcon,
  ClockIcon,
  ExclamationTriangleIcon,
  HashtagIcon,
  HeartIcon,
  HomeIcon,
  IdentificationIcon,
  ShieldCheckIcon,
  Squares2X2Icon,
  TableCellsIcon,
  UserCircleIcon,
  UserGroupIcon,
  UsersIcon,
} from '@heroicons/react/24/outline';
import { Spinner } from './ui';
import { useSession } from './lib/session';
import { useConfig } from './lib/config';
import { entityOf, useSchema, type Schema } from './lib/schema';
import { experiencesFor, lastExperience, rememberExperience, type Experience, type ExperienceKind } from './lib/experiences';
import { useFocusOnNavigate } from './lib/hooks';
import { Shell, type ShellNavItem } from './components/Shell';
import { SignIn } from './pages/SignIn';
import { Welcome, NotFound } from './pages/Misc';
import { PatientAppointments, PatientHealth, PatientHome, PatientLabs, PatientPrescriptions, PatientProfile } from './roles/emr/patient';
import { CareTeamHome } from './roles/emr/home';
import { AppointmentPage, MessagesPage, PatientChart, PatientsPage, SchedulePage } from './roles/emr/common';
import { AccountSettings } from './roles/shared/Account';
import { AccessMap, ActivityLog, AdminOverview, ApiUsage } from './roles/admin/Pages';
import { EntityListPage, RecordPage } from './roles/shared/EntityPages';

const FullPageSpinner = () => (
  <div className="flex min-h-screen items-center justify-center">
    <Spinner size="lg" />
  </div>
);

export const App = () => {
  const { me, loading } = useSession();
  useConfig();
  if (loading) return <FullPageSpinner />;
  return (
    <Routes>
      <Route path="/signin" element={<SignIn />} />
      <Route element={<RequireSession />}>
        <Route index element={<RoleRedirect />} />
        <Route path="/welcome" element={<Welcome />} />
        {me &&
          experiencesFor(me.roles).map((x) => (
            <Route key={x.base} path={`${x.base}/*`} element={<ExperienceRoutes experience={x} />} />
          ))}
        <Route path="*" element={<NotFound />} />
      </Route>
    </Routes>
  );
};

const RequireSession = () => {
  const { me } = useSession();
  const location = useLocation();
  if (!me) return <Navigate to="/signin" replace state={{ from: location.pathname === '/' ? undefined : location.pathname + location.search }} />;
  return <Outlet />;
};

/** After sign-in: the last view used this session, else the first role. No roles: welcome page. */
const RoleRedirect = () => {
  const { me } = useSession();
  const list = experiencesFor(me?.roles ?? []);
  if (!list.length) return <Navigate to="/welcome" replace />;
  const last = lastExperience();
  const target = list.find((x) => x.base === last) ?? list.find((x) => x.kind === 'admin') ?? list[0]!;
  return <Navigate to={target.base} replace />;
};

const ExperienceRoutes = ({ experience }: { experience: Experience }) => {
  const { data: schema, error, refetch } = useSchema();
  const config = useConfig();
  useFocusOnNavigate();
  useEffect(() => rememberExperience(experience.base), [experience.base]);
  if (error)
    return (
      <div className="flex min-h-screen items-center justify-center p-6">
        <div className="text-center">
          <p className="font-medium">We couldn’t load the app.</p>
          <button type="button" className="mt-2 text-sm font-medium text-brand-700 underline" onClick={() => void refetch()}>
            Try again
          </button>
        </div>
      </div>
    );
  if (!schema) return <FullPageSpinner />;
  const appName = config.data?.appName ?? schema.appName;
  return (
    <Shell experience={experience} appName={appName} sections={navFor(experience, schema)}>
      <div className="px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <Routes>{routesFor(experience.kind, experience.base)}</Routes>
      </div>
    </Shell>
  );
};

const routesFor = (kind: ExperienceKind, base: string): ReactNode => {
  const appointment = (backTo: string, backLabel: string) => <Route path="appointments/:id" element={<AppointmentPage base={base} backTo={backTo} backLabel={backLabel} />} />;
  switch (kind) {
    case 'patient':
      return (
        <>
          <Route index element={<PatientHome />} />
          <Route path="appointments" element={<PatientAppointments />} />
          {appointment('/patient/appointments', 'Appointments')}
          <Route path="prescriptions" element={<PatientPrescriptions />} />
          <Route path="labs" element={<PatientLabs />} />
          <Route path="messages" element={<MessagesPage base={base} />} />
          <Route path="health" element={<PatientHealth />} />
          <Route path="profile" element={<PatientProfile />} />
          <Route path="*" element={<NotFound />} />
        </>
      );
    case 'clinician':
    case 'office':
      return (
        <>
          <Route index element={<CareTeamHome base={base} mine={kind === 'clinician'} />} />
          <Route path="schedule" element={<SchedulePage base={base} mine={kind === 'clinician'} title={kind === 'clinician' ? 'My schedule' : 'Schedule'} />} />
          {appointment(`${base}/schedule`, 'Schedule')}
          <Route path="patients" element={<PatientsPage base={base} />} />
          <Route path="patients/:id" element={<PatientChart base={base} />} />
          <Route path="prescriptions" element={<EntityListPage base={base} slug="prescriptions" title="Prescriptions" description={kind === 'clinician' ? 'Prescriptions you have written.' : undefined} />} />
          <Route path="messages" element={<MessagesPage base={base} />} />
          <Route path="account" element={<AccountPage />} />
          <Route path="data/:entity" element={<EntityListPage base={base} />} />
          <Route path="records/:entity/:id" element={<RecordPage base={base} />} />
          <Route path="*" element={<NotFound />} />
        </>
      );
    case 'admin':
      return (
        <>
          <Route index element={<AdminOverview />} />
          <Route path="schedule" element={<SchedulePage base={base} />} />
          {appointment(`${base}/schedule`, 'Schedule')}
          <Route path="patients" element={<PatientsPage base={base} />} />
          <Route path="patients/:id" element={<PatientChart base={base} />} />
          <Route path="messages" element={<MessagesPage base={base} />} />
          <Route path="access" element={<AccessMap />} />
          <Route path="activity" element={<ActivityLog />} />
          <Route path="usage" element={<ApiUsage />} />
          <Route path="data/:entity" element={<EntityListPage base={base} />} />
          <Route path="records/:entity/:id" element={<RecordPage base={base} />} />
          <Route path="*" element={<NotFound />} />
        </>
      );
    default:
      return (
        <>
          <Route index element={<GenericHome base={base} />} />
          <Route path="data/:entity" element={<EntityListPage base={base} />} />
          <Route path="records/:entity/:id" element={<RecordPage base={base} />} />
          <Route path="*" element={<NotFound />} />
        </>
      );
  }
};

const AccountPage = () => (
  <div className="mx-auto max-w-3xl space-y-6">
    <AccountSettings source="account" />
  </div>
);

const ENTITY_ICONS: Record<string, ShellNavItem['icon']> = {
  appointments: CalendarDaysIcon,
  'appointment-notes': ClipboardDocumentCheckIcon,
  patient: UserGroupIcon,
  doctor: IdentificationIcon,
  nurse: IdentificationIcon,
  'front-back-office-staff': IdentificationIcon,
  'office-manager': IdentificationIcon,
  'practice-owner': IdentificationIcon,
  prescriptions: ClipboardDocumentListIcon,
  'lab-reports': BeakerIcon,
  messages: ChatBubbleLeftRightIcon,
  allergies: ExclamationTriangleIcon,
  vaccinations: ShieldCheckIcon,
  'family-history': UsersIcon,
  'medical-codes': HashtagIcon,
};

/** Tables that have their own screen, so they stay out of the generic "Records" list. */
const OWN_SCREENS = new Set(['appointments', 'patient', 'messages', 'appointment-notes', 'allergies', 'vaccinations', 'family-history', 'accounts']);

/** Nav items only for what this role can actually open. */
const navFor = (x: Experience, schema: Schema): Array<{ label?: string; items: ShellNavItem[] }> => {
  const can = (slug: string) => Boolean(entityOf(schema, slug)?.can.read);
  const listable = (slug: string) => Boolean(entityOf(schema, slug)?.can.read && entityOf(schema, slug)?.listable);
  const b = x.base;
  const item = (cond: boolean, i: ShellNavItem) => (cond ? [i] : []);
  const dataItems = (filter: (slug: string) => boolean = () => true) =>
    schema.entities
      .filter((e) => e.can.read && e.listable && filter(e.slug))
      .map((e) => ({ label: e.name, to: `${b}/data/${e.slug}`, icon: ENTITY_ICONS[e.slug] ?? TableCellsIcon }));
  const careTeam = (mine: boolean): ShellNavItem[] => [
    { label: 'Today', to: b, icon: HomeIcon, tab: true, end: true },
    ...item(listable('appointments'), { label: mine ? 'My schedule' : 'Schedule', to: `${b}/schedule`, icon: CalendarDaysIcon, tab: true }),
    ...item(listable('patient'), { label: 'Patients', to: `${b}/patients`, icon: UserGroupIcon, tab: true }),
    ...item(mine && listable('prescriptions'), { label: 'Prescriptions', to: `${b}/prescriptions`, icon: ClipboardDocumentListIcon }),
    ...item(listable('messages'), { label: 'Messages', to: `${b}/messages`, icon: ChatBubbleLeftRightIcon, tab: true }),
    ...item(can('accounts'), { label: 'My account', to: `${b}/account`, icon: UserCircleIcon }),
  ];

  switch (x.kind) {
    case 'patient':
      return [
        {
          items: [
            { label: 'Home', to: b, icon: HomeIcon, tab: true, end: true },
            ...item(listable('appointments'), { label: 'Appointments', to: `${b}/appointments`, icon: CalendarDaysIcon, tab: true }),
            ...item(listable('prescriptions'), { label: 'Prescriptions', to: `${b}/prescriptions`, icon: ClipboardDocumentListIcon }),
            ...item(listable('lab-reports'), { label: 'Lab results', to: `${b}/labs`, icon: BeakerIcon, tab: true }),
            ...item(listable('messages'), { label: 'Messages', to: `${b}/messages`, icon: ChatBubbleLeftRightIcon, tab: true }),
            ...item(listable('allergies') || listable('vaccinations') || listable('family-history'), { label: 'My health', to: `${b}/health`, icon: HeartIcon }),
            { label: 'My profile', to: `${b}/profile`, icon: UserCircleIcon },
          ],
        },
      ];
    case 'clinician':
      return [{ items: careTeam(true) }];
    case 'office': {
      const extra = dataItems((s) => !OWN_SCREENS.has(s) && s !== 'prescriptions');
      return [{ items: careTeam(false) }, ...(extra.length ? [{ label: 'Records', items: extra }] : [])];
    }
    case 'admin':
      return [
        {
          items: [
            { label: 'Overview', to: b, icon: Squares2X2Icon, end: true },
            { label: 'Schedule', to: `${b}/schedule`, icon: CalendarDaysIcon },
            { label: 'Patients', to: `${b}/patients`, icon: UserGroupIcon },
            { label: 'Messages', to: `${b}/messages`, icon: ChatBubbleLeftRightIcon },
            { label: 'Access map', to: `${b}/access`, icon: ShieldCheckIcon },
            { label: 'Activity log', to: `${b}/activity`, icon: ClockIcon },
            { label: 'API usage', to: `${b}/usage`, icon: BoltIcon },
          ],
        },
        { label: 'All data', items: dataItems() },
      ];
    default:
      return [{ items: [{ label: 'Home', to: b, icon: HomeIcon, end: true }, ...dataItems()] }];
  }
};
const GenericHome = ({ base }: { base: string }) => {
  const { data: schema } = useSchema();
  const navigate = useNavigate();
  const first = schema?.entities.find((e) => e.can.read && e.listable);
  useEffect(() => {
    if (first) navigate(`${base}/data/${first.slug}`, { replace: true });
  }, [first, base, navigate]);
  return first ? null : <Welcome />;
};
