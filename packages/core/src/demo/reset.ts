/**
 * Demo reset: put a DEMO deployment back to a known state. Synthetic data
 * only; refused unless the caller has checked DEMO_MODE and the host.
 *
 * Testers click everything: they edit charts, delete visit notes, change the
 * demo passwords. A reset:
 *
 *  1. finds (or creates) each demo login in its role table and restores its
 *     name, password and active status;
 *  2. deletes every record that belongs to the demo logins (the demo patient,
 *     the demo doctor, messages the demo team sent) plus the extra synthetic
 *     patients (other seeded @example.com patients) and their records;
 *  3. seeds fresh records dated from today, so "today" and "upcoming" always
 *     mean something: appointments with visit notes, prescriptions, lab
 *     reports, allergies, vaccinations, family history and a message thread.
 *
 * It touches nothing else: other staff, patients, medical codes and the
 * template's own sample records stay as they are. Run by
 * scripts/seed-demo.mjs and, on Firebase, nightly by the demo reset function.
 */
import type { DemoLogin } from '../config.js';
import type { KnackClient } from '../knack/client.js';
import type { AppSnapshot } from '../knack/loader.js';
import { type KnackRecord } from '../knack/values.js';
import { ianaZone } from '../model/model.js';
import { addDaysYmd, weekdayOf, zoned } from '../booking/slots.js';

export interface ResetResult {
  deleted: number;
  created: number;
  logins: string[];
}

/** The extra synthetic patients the seed creates (removed again on reset). */
const EXTRA_PATIENTS = [
  ['Avery', 'Demo', '03/02/1958'],
  ['Riley', 'Sample', '09/17/1994'],
  ['Jordan', 'Testcase', '01/25/2011'],
] as const;
const SEEDED_EXTRA_EMAILS = new Set(EXTRA_PATIENTS.map(([first, last]) => `${first}.${last}@example.com`.toLowerCase()));

/** Which role a demo login's label names. Checked in this order. */
const LABEL_ROLES: Array<[RegExp, string]> = [
  [/patient/i, 'patient'],
  [/nurse/i, 'nurse'],
  [/doctor|physician|provider/i, 'doctor'],
  [/manager/i, 'manager'],
  [/owner|admin/i, 'admin'],
  [/staff|front|desk|office/i, 'staff'],
];

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** Writes are paced to stay well under Knack's ~10 requests/second per app. */
const PACE_MS = 140;

export const resetDemo = async (opts: {
  knack: KnackClient;
  snapshot: AppSnapshot;
  logins: DemoLogin[];
  /** false: only delete the demo records (and leave the logins). */
  seed?: boolean;
  log?: (line: string) => void;
}): Promise<ResetResult> => {
  const { knack, snapshot, logins } = opts;
  const log = opts.log ?? (() => {});
  const seed = opts.seed ?? true;
  if (!logins.length) throw new Error('No demo logins (DEMO_LOGINS) to reset.');

  const obj = (name: string) => {
    const o = snapshot.objects.find((x) => x.name === name);
    if (!o) throw new Error(`No Knack table "${name}".`);
    const f = (field: string) => {
      const x = o.fields.find((y) => y.name === field);
      if (!x) throw new Error(`No field "${name}.${field}".`);
      return x.key;
    };
    return { key: o.key, f, has: (field: string) => o.fields.some((y) => y.name === field) };
  };
  type O = ReturnType<typeof obj>;
  const roles: Record<string, string> = snapshot.template?.roles ?? {};
  const roleTables = new Map<string, O>();
  for (const [key, name] of Object.entries(roles)) if (snapshot.objects.some((o) => o.name === name)) roleTables.set(key, obj(name));
  const O = {
    patients: roleTables.get('patient') ?? obj('Patient'),
    doctors: roleTables.get('doctor') ?? obj('Doctor'),
    appts: obj('Appointments'),
    notes: obj('Appointment Notes'),
    codes: obj('Medical Codes'),
    rx: obj('Prescriptions'),
    labs: obj('Lab Reports'),
    allergies: obj('Allergies'),
    vaccines: obj('Vaccinations'),
    family: obj('Family History'),
    messages: obj('Messages'),
  };
  const accounts = snapshot.objects.find((o) => o.profile_key === 'all_users');
  const accountEmail = accounts?.fields.find((f) => f.type === 'email')?.key;

  let created = 0;
  let deleted = 0;
  const create = async (o: O, values: Record<string, unknown>): Promise<string> => {
    await sleep(PACE_MS);
    const r = await knack.create(o.key, values);
    created += 1;
    return r.id;
  };
  const update = async (o: O, id: string, values: Record<string, unknown>) => {
    await sleep(PACE_MS);
    await knack.update(o.key, id, values);
  };
  const where = async (o: O, field: string, value: string): Promise<KnackRecord[]> =>
    (await knack.listAll(o.key, { filters: { match: 'and', rules: [{ field: o.f(field), operator: 'is', value }] } }, 2000)).records;
  const emailIn = (r: KnackRecord, key: string) => {
    const raw = r[`${key}_raw`] as { email?: string } | string | undefined;
    return (typeof raw === 'object' ? (raw?.email ?? '') : String(raw ?? '')).toLowerCase();
  };
  /** The Knack account (not the role record) behind an email: message senders are accounts. */
  const accountId = async (email: string): Promise<string | undefined> => {
    if (!accounts || !accountEmail) return undefined;
    const { records } = await knack.listAll(accounts.key, { filters: { match: 'and', rules: [{ field: accountEmail, operator: 'is', value: email }] } }, 5);
    return records[0]?.id;
  };

  // ── 1. Logins ───────────────────────────────────────────────────────────
  const ids: Record<string, string> = {};
  const loginEmails = new Set(logins.map((l) => l.email.toLowerCase()));
  for (const login of logins) {
    const email = login.email.toLowerCase();
    // The role is the table that already holds this email, else the one the label names.
    let role: string | undefined;
    let existing: KnackRecord | undefined;
    for (const [key, o] of roleTables) {
      [existing] = await where(o, 'Email', email);
      if (existing) {
        role = key;
        break;
      }
    }
    role ??= LABEL_ROLES.find(([re, key]) => re.test(login.label) && roleTables.has(key))?.[1];
    const o = role ? roleTables.get(role) : undefined;
    if (!role || !o) {
      log(`  skip ${email}: no role table matches "${login.label}"`);
      continue;
    }
    const values = {
      [o.f('Name')]: { first: 'Demo', last: login.label.replace(/^demo\s+/i, '') || role },
      [o.f('Email')]: email,
      [o.f('Password')]: login.password,
      [o.f('User Status')]: 'active',
    };
    if (existing) await update(o, existing.id, values);
    ids[role] = existing ? existing.id : await create(o, values);
    log(`  ${existing ? 'reset  ' : 'created'} ${login.label} login`);
  }
  const P = ids.patient;
  const D = ids.doctor;
  if (!P || !D) throw new Error('The demo logins need a Patient and a Doctor.');
  const senders = (await Promise.all([...loginEmails].map(accountId))).filter((x): x is string => Boolean(x));

  // ── 2. Delete what belongs to the demo ──────────────────────────────────
  const allPatients = (await knack.listAll(O.patients.key, {}, 5000)).records;
  const extras = allPatients.filter((r) => SEEDED_EXTRA_EMAILS.has(emailIn(r, O.patients.f('Email')))).map((r) => r.id);
  const patients = [P, ...extras];

  const byId = new Map<string, { o: O; id: string }>();
  const mark = (o: O, records: KnackRecord[]) => records.forEach((r) => byId.set(`${o.key}:${r.id}`, { o, id: r.id }));
  for (const who of patients) {
    mark(O.appts, await where(O.appts, 'Patient', who));
    for (const o of [O.rx, O.labs, O.allergies, O.vaccines, O.family, O.messages]) mark(o, await where(o, 'Patient', who));
  }
  mark(O.appts, await where(O.appts, 'Doctor', D));
  mark(O.rx, await where(O.rx, 'Doctor', D));
  mark(O.labs, await where(O.labs, 'Doctor', D));
  mark(O.notes, await where(O.notes, 'Doctor', D));
  for (const s of senders) mark(O.messages, await where(O.messages, 'Sender', s));
  for (const { o, id } of [...byId.values()]) if (o === O.appts) mark(O.notes, await where(O.notes, 'Appointment', id));
  // Children before parents.
  const order = [O.notes, O.appts, O.rx, O.labs, O.allergies, O.vaccines, O.family, O.messages];
  for (const o of order) {
    for (const { o: oo, id } of byId.values()) {
      if (oo !== o) continue;
      await sleep(PACE_MS);
      await knack.delete(o.key, id).catch(() => undefined);
      deleted += 1;
    }
  }
  for (const id of extras) {
    await sleep(PACE_MS);
    await knack.delete(O.patients.key, id).catch(() => undefined);
    deleted += 1;
  }
  // Deleting a role record leaves its Knack account behind, and account emails
  // are unique: remove the extra patients' accounts too (never a demo login's).
  for (const email of SEEDED_EXTRA_EMAILS) {
    if (loginEmails.has(email)) continue;
    const id = await accountId(email);
    if (!id || !accounts) continue;
    await sleep(PACE_MS);
    await knack.delete(accounts.key, id).catch(() => undefined);
    deleted += 1;
  }
  log(`  deleted ${deleted} demo records`);
  if (!seed) return { deleted, created, logins: Object.keys(ids) };

  // ── 3. Fresh records, dated from today ──────────────────────────────────
  const tz = ianaZone(snapshot.settings.timezone) ?? 'America/New_York';
  const today = zoned(Date.now(), tz).ymd;
  const day = (offset: number) => addDaysYmd(today, offset);
  /** Nearest weekday, moving away from today, so visits fall in office hours. */
  const workday = (offset: number) => {
    let o = offset;
    while ([0, 6].includes(weekdayOf(day(o)))) o += offset < 0 ? -1 : 1;
    return o;
  };
  const us = (ymd: string) => `${ymd.slice(5, 7)}/${ymd.slice(8, 10)}/${ymd.slice(0, 4)}`;
  const at = (offset: number, h: number, m = 0) => ({
    date: us(day(offset)),
    hours: String(h % 12 === 0 ? 12 : h % 12),
    minutes: String(m).padStart(2, '0'),
    am_pm: h < 12 ? 'AM' : 'PM',
  });
  const span = (offset: number, h: number, m: number, minutes: number) => {
    const end = h * 60 + m + minutes;
    return { ...at(offset, h, m), to: at(offset, Math.floor(end / 60), end % 60) };
  };
  const dateOnly = (offset: number) => ({ date: us(day(offset)) });

  const pf = O.patients.f;
  await update(O.patients, P, {
    [pf('Phone')]: '(555) 010-2030',
    [pf('Birthdate')]: { date: '04/12/1986' },
    [pf('Gender at Birth')]: 'Female',
    [pf('Gender Identity')]: 'Woman',
    [pf('Address')]: { street: '12 Demo Lane', city: 'Springfield', state: 'VT', zip: '05156' },
    [pf('Emergency Contact Name')]: { first: 'Sam', last: 'Patient' },
    [pf('Emergency Contact Phone')]: '(555) 010-2031',
    [pf('Emergency Contact Relationship')]: 'Spouse',
  });
  const extra: string[] = [];
  for (const [first, last, dob] of EXTRA_PATIENTS) {
    extra.push(
      await create(O.patients, {
        [pf('Name')]: { first, last },
        [pf('Email')]: `${first}.${last}@example.com`.toLowerCase(),
        [pf('User Status')]: 'inactive',
        [pf('Birthdate')]: { date: dob },
        [pf('Phone')]: '(555) 010-9999',
      }),
    );
  }

  // Medical codes are the practice's reference data: use what's there, never change it.
  const codes = (await knack.listAll(O.codes.key, {}, 500)).records;
  const code = (n: number) => (codes.length ? [codes[n % codes.length]!.id] : []);

  const af = O.appts.f;
  const appt = (who: string, offset: number, h: number, m: number, minutes: number) =>
    create(O.appts, { [af('Date/Time')]: span(workday(offset), h, m, minutes), [af('Doctor')]: [D], [af('Patient')]: [who] });
  const aPhysical = await appt(P, -45, 9, 0, 60);
  const aSinus = await appt(P, -12, 14, 0, 30);
  const aDiabetes = await appt(extra[0]!, -20, 10, 0, 30);
  await appt(extra[0]!, 0, 9, 30, 30);
  await appt(extra[1]!, 0, 11, 0, 30);
  await appt(P, 0, 15, 30, 30);
  await appt(extra[2]!, 2, 10, 0, 30);
  await appt(P, 28, 13, 0, 30);

  const nf = O.notes.f;
  const note = (apptId: string, offset: number, n: number, values: { symptoms: string; diagnosis: string; plan: string; followUp: string; labs: string }) =>
    create(O.notes, {
      [nf('Appointment')]: [apptId],
      [nf('Doctor')]: [D],
      [nf('Date')]: dateOnly(workday(offset)),
      [nf('Medical Code')]: code(n),
      [nf('Symptoms')]: values.symptoms,
      [nf('Diagnosis')]: values.diagnosis,
      [nf('Treatment Plan')]: values.plan,
      [nf('Follow-Up Instructions')]: values.followUp,
      [nf('Labs Requested')]: values.labs,
    });
  await note(aPhysical, -45, 0, {
    symptoms: 'None. Annual wellness visit.',
    diagnosis: 'Healthy adult. Blood pressure mildly elevated (138/88).',
    plan: 'Start home blood pressure log. Reduce sodium. Lisinopril 10 mg daily.',
    followUp: 'Return in 6 weeks with BP log.',
    labs: 'CBC, lipid panel, A1C',
  });
  await note(aSinus, -12, 1, {
    symptoms: 'Congestion, facial pressure, 10 days.',
    diagnosis: 'Acute sinusitis, likely bacterial given duration.',
    plan: 'Amoxicillin-free regimen (penicillin allergy): doxycycline 100 mg twice daily for 7 days. Saline rinses.',
    followUp: 'Call if fever or no improvement in 72 hours.',
    labs: 'None',
  });
  await note(aDiabetes, -20, 2, {
    symptoms: 'Increased thirst. Routine diabetes check.',
    diagnosis: 'Type 2 diabetes, A1C above target.',
    plan: 'Increase metformin to 1000 mg twice daily. Nutrition referral.',
    followUp: 'Recheck A1C in 3 months.',
    labs: 'A1C, basic metabolic panel',
  });

  const xf = O.rx.f;
  const rx = (who: string, offset: number, name: string, dose: string, frequency: string) =>
    create(O.rx, { [xf('Name')]: name, [xf('Patient')]: [who], [xf('Doctor')]: [D], [xf('Date Ordered')]: dateOnly(workday(offset)), [xf('Dose')]: dose, [xf('Frequency')]: frequency });
  await rx(P, -45, 'Lisinopril', '10 mg', '1x day');
  await rx(P, -12, 'Doxycycline', '100 mg', '2x daily');
  await rx(P, -90, 'Loratadine', '10 mg', 'As needed ');
  await rx(extra[0]!, -20, 'Metformin', '1000 mg', '2x daily');

  const lf = O.labs.f;
  const lab = (who: string, offset: number, type: string, results: string) =>
    create(O.labs, { [lf('Type')]: type, [lf('Patient')]: [who], [lf('Doctor')]: [D], [lf('Date')]: dateOnly(workday(offset)), [lf('Results')]: results });
  await lab(P, -43, 'Lipid panel', 'Total cholesterol 212 mg/dL, LDL 128 mg/dL, HDL 52 mg/dL, triglycerides 160 mg/dL.');
  await lab(P, -43, 'Hemoglobin A1C', 'A1C 5.4% (normal).');
  await lab(P, -43, 'Complete blood count', 'Within normal limits.');
  await lab(extra[0]!, -18, 'Hemoglobin A1C', 'A1C 7.9% (above target of 7.0%).');

  const yf = O.allergies.f;
  await create(O.allergies, { [yf('Name')]: 'Penicillin', [yf('Patient')]: [P], [yf('Onset Date')]: { date: '06/01/2004' }, [yf('Symptoms')]: 'Hives and rash.' });
  await create(O.allergies, { [yf('Name')]: 'Tree pollen', [yf('Patient')]: [P], [yf('Onset Date')]: { date: '04/01/2015' }, [yf('Symptoms')]: 'Seasonal sneezing and itchy eyes.' });
  await create(O.allergies, { [yf('Name')]: 'Sulfa drugs', [yf('Patient')]: [extra[0]!], [yf('Symptoms')]: 'Rash.' });

  const vf = O.vaccines.f;
  for (const [name, offset] of [['Influenza (seasonal)', -60], ['Tdap', -900], ['COVID-19 booster', -400]] as const) {
    await create(O.vaccines, { [vf('Vaccination Name')]: name, [vf('Patient')]: [P], [vf('Date')]: dateOnly(offset) });
  }

  const ff = O.family.f;
  await create(O.family, { [ff('Family Member Name')]: { first: 'Pat', last: 'Patient' }, [ff('Family Member Relationship')]: 'Father', [ff('Issue')]: 'Hypertension', [ff('Date of Issue')]: { date: '01/01/2010' }, [ff('Living ')]: true, [ff('Patient')]: [P] });
  await create(O.family, { [ff('Family Member Name')]: { first: 'Lee', last: 'Patient' }, [ff('Family Member Relationship')]: 'Grandmother', [ff('Issue')]: 'Type 2 diabetes', [ff('Date of Issue')]: { date: '06/01/1992' }, [ff('Living ')]: false, [ff('Patient')]: [P] });

  const mf = O.messages.f;
  const patientAccount = await accountId(logins.find((l) => /patient/i.test(l.label))?.email.toLowerCase() ?? '');
  const doctorAccount = await accountId(logins.find((l) => /doctor/i.test(l.label))?.email.toLowerCase() ?? '');
  const msg = async (from: string | undefined, offset: number, h: number, text: string) => {
    if (!from) return;
    await create(O.messages, { [mf('Message')]: text, [mf('Patient')]: [P], [mf('Sender')]: [from], [mf('Date/Time')]: at(offset, h) });
  };
  await msg(doctorAccount, -42, 10, 'Your lab results are in. Cholesterol is a little high; we’ll talk about diet at your follow-up. Everything else looks good.');
  await msg(patientAccount, -42, 13, 'Thank you! Should I keep logging my blood pressure every day?');
  await msg(doctorAccount, -41, 9, 'Yes, once in the morning and once in the evening. Bring the log to your next visit.');
  await msg(patientAccount, -2, 18, 'Sinus symptoms are much better. Should I finish the whole course of doxycycline?');

  log(`  created ${created} records`);
  return { deleted, created, logins: Object.keys(ids) };
};
