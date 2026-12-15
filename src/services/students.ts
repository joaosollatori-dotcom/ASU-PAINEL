import { exists, query, row, scalar, sql, withTransaction, type Database } from '../db/client';
import { BusinessError, NotFoundError } from '../lib/errors';
import { clean, digits, defaulted } from '../lib/values';
import { requireUnit } from './network';
import { ageAtToday } from './people';

export interface StudentSummary {
  id: number;
  unit: number;
  name: string;
  category: string;
  birth: string;
  age: number | null;
  cpf: string;
  rgNumber: string;
  phone: string;
  email: string;
  currentSchool: string;
  motherName: string;
  fatherName: string;
  hasPhoto: boolean;
}

export interface Student {
  id: number;
  unit: number;
  name: string;
  category: string;
  email: string;
  phone: string;
  birth: string;
  age: number | null;
  cpf: string;
  rgNumber: string;
  rgIssuer: string;
  rgState: string;
  rgIssuedOn: string | null;
  nationality: string;
  birthPlace: string;
  gender: string;
  raceColor: string;
  currentSchool: string;
  previousSchool: string;
  postalCode: string;
  street: string;
  houseNumber: string;
  complement: string;
  district: string;
  city: string;
  state: string;
  emergencyContactName: string;
  emergencyContactPhone: string;
  bloodType: string;
  allergies: string;
  medications: string;
  disabilities: string;
  specialNeeds: string;
  transportRequired: boolean;
  notes: string;
  hasPhoto: boolean;
}

export interface Guardian {
  id: number;
  relationship: string;
  name: string;
  email: string;
  phone: string;
  cpf: string;
  rgNumber: string;
  occupation: string;
  workplace: string;
  legalResponsible: boolean;
  financialResponsible: boolean;
  authorizedPickup: boolean;
  livesWithStudent: boolean;
  priority: number;
  notes: string;
  hasPhoto: boolean;
}

export interface GuardianInput {
  name: string;
  email?: string;
  phone?: string;
  cpf?: string;
  rgNumber?: string;
  occupation?: string;
  workplace?: string;
  legalResponsible?: boolean;
  financialResponsible?: boolean;
  authorizedPickup?: boolean;
  livesWithStudent?: boolean;
  priority?: number | null;
  notes?: string;
}

export interface AdditionalGuardianInput {
  relationship: string;
  person: GuardianInput;
}

export interface StudentInput {
  name: string;
  email?: string;
  phone?: string;
  birth?: string | null;
  cpf?: string;
  rgNumber?: string;
  rgIssuer?: string;
  rgState?: string;
  rgIssuedOn?: string | null;
  nationality?: string;
  birthPlace?: string;
  gender?: string;
  raceColor?: string;
  currentSchool?: string;
  previousSchool?: string;
  postalCode?: string;
  street?: string;
  houseNumber?: string;
  complement?: string;
  district?: string;
  city?: string;
  state?: string;
  emergencyContactName?: string;
  emergencyContactPhone?: string;
  bloodType?: string;
  allergies?: string;
  medications?: string;
  disabilities?: string;
  specialNeeds?: string;
  transportRequired?: boolean;
  notes?: string;
  mother?: GuardianInput | null;
  father?: GuardianInput | null;
  additionalGuardians?: AdditionalGuardianInput[] | null;
}

export interface StudentDetail {
  student: Student;
  guardians: Guardian[];
}

export interface StarRating {
  stars: number;
  score: number;
  label: string;
  averageGrade: number | null;
  attendance: number | null;
}

export async function search(db: Database, unit: number, queryText: string): Promise<StudentSummary[]> {
  await requireUnit(db, unit);
  const normalizedQuery = clean(queryText).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const terms = normalizedQuery.split(/\s+/).filter(Boolean);
  const accentChars = 'áàãâäéèêëíìîïóòõôöúùûüç';
  const plainChars = 'aaaaaeeeeiiiiooooouuuuc';
  const nameMatch = terms.length
    ? sql`(${sql.join(terms.map((term) => sql`(
        translate(lower(coalesce(p.name, '')), ${accentChars}, ${plainChars}) LIKE ${`%${term}%`}
        OR translate(lower(coalesce(m.name, '')), ${accentChars}, ${plainChars}) LIKE ${`%${term}%`}
        OR translate(lower(coalesce(f.name, '')), ${accentChars}, ${plainChars}) LIKE ${`%${term}%`}
      )`), sql` AND `)})`
    : sql`true`;
  const queryDigits = digits(queryText);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT p.id, p.unit, p.name, p.category, coalesce(p.birth, '') birth,
      coalesce(sp.cpf, '') cpf, coalesce(sp.rg_number, '') "rgNumber",
      coalesce(p.phone, '') phone, coalesce(p.email, '') email,
      coalesce(sp.current_school, '') "currentSchool",
      coalesce(m.name, '') "motherName", coalesce(f.name, '') "fatherName",
      (p.photo IS NOT NULL) "hasPhoto"
    FROM people p
    LEFT JOIN student_profiles sp ON sp.student = p.id
    LEFT JOIN LATERAL (
      SELECT gp.name FROM guardians g JOIN people gp ON gp.id = g.guardian
      WHERE g.student = p.id AND g.relationship = 'Mãe' ORDER BY g.priority LIMIT 1
    ) m ON true
    LEFT JOIN LATERAL (
      SELECT gp.name FROM guardians g JOIN people gp ON gp.id = g.guardian
      WHERE g.student = p.id AND g.relationship = 'Pai' ORDER BY g.priority LIMIT 1
    ) f ON true
    WHERE p.unit = ${unit} AND (p.category = 'Aluno' OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person = p.id AND pr.role = 'Aluno'))
      AND (${clean(queryText) === ''} OR ${nameMatch}
           OR (${queryDigits} <> '' AND regexp_replace(coalesce(sp.cpf, ''), '[^0-9]', '', 'g') LIKE ${`%${queryDigits}%`}))
    ORDER BY p.name
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    unit: Number(entry.unit),
    name: String(entry.name ?? ''),
    category: String(entry.category ?? ''),
    birth: String(entry.birth ?? ''),
    age: ageAtToday(String(entry.birth ?? '')),
    cpf: String(entry.cpf ?? ''),
    rgNumber: String(entry.rgNumber ?? ''),
    phone: String(entry.phone ?? ''),
    email: String(entry.email ?? ''),
    currentSchool: String(entry.currentSchool ?? ''),
    motherName: String(entry.motherName ?? ''),
    fatherName: String(entry.fatherName ?? ''),
    hasPhoto: Boolean(entry.hasPhoto),
  }));
}

export async function stars(db: Database, unit: number, studentId: number): Promise<StarRating> {
  await requireStudent(db, unit, studentId);
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT
      (SELECT avg(de.grade) FROM diary_entries de
       JOIN diary_days dd ON dd.id = de.day AND dd.unit = ${unit}
       JOIN enrollments e ON e.id = de.enrollment
       WHERE e.unit = ${unit} AND e.student = ${studentId} AND dd.had_class) average_grade,
      (SELECT 100.0 * count(*) FILTER (WHERE de.attendance = 'P') / nullif(count(*), 0)
       FROM diary_entries de JOIN enrollments e ON e.id = de.enrollment
       WHERE e.unit = ${unit} AND e.student = ${studentId}) attendance
  `);
  const grade = decimal(found?.average_grade);
  const attendance = decimal(found?.attendance);
  const gradeScore = grade == null ? 0 : Math.max(0, Math.min(5, grade / 2.0));
  const attendanceScore = attendance == null ? 0 : Math.max(0, Math.min(5, attendance / 20.0));
  const components = (grade == null ? 0 : 1) + (attendance == null ? 0 : 1);
  let score = components === 0 ? 0 : (gradeScore * 0.5 + attendanceScore * 0.5)
    / (0.5 * (grade == null ? 0 : 1) + 0.5 * (attendance == null ? 0 : 1));
  score = Math.round(score * 10) / 10;
  const stars = Math.max(0, Math.min(5, Math.round(score)));
  const label = components === 0 ? 'Sem dados suficientes'
    : score >= 4.5 ? 'Excelente' : score >= 3.5 ? 'Muito bom' : score >= 2.5 ? 'Bom'
    : score >= 1.5 ? 'Atenção' : 'Em construção';
  return { stars, score, label, averageGrade: round(grade), attendance: round(attendance) };
}

function decimal(value: unknown): number | null {
  if (value == null || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function round(value: number | null): number | null {
  return value == null ? null : Math.round(value * 10) / 10;
}

export async function requireStudent(db: Database, unit: number, studentId: number): Promise<StudentDetail> {
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT p.id, p.unit, p.name, p.category, coalesce(p.email, '') email, coalesce(p.phone, '') phone,
      coalesce(p.birth, '') birth,
      coalesce(sp.cpf, '') cpf, coalesce(sp.rg_number, '') "rgNumber",
      coalesce(sp.rg_issuer, '') "rgIssuer", coalesce(sp.rg_state, '') "rgState", sp.rg_issued_on "rgIssuedOn",
      coalesce(sp.nationality, '') nationality, coalesce(sp.birth_place, '') "birthPlace",
      coalesce(sp.gender, '') gender, coalesce(sp.race_color, '') "raceColor",
      coalesce(sp.current_school, '') "currentSchool", coalesce(sp.previous_school, '') "previousSchool",
      coalesce(sp.postal_code, '') "postalCode", coalesce(sp.street, '') street,
      coalesce(sp.house_number, '') "houseNumber", coalesce(sp.complement, '') complement,
      coalesce(sp.district, '') district, coalesce(sp.city, '') city, coalesce(sp.state, '') state,
      coalesce(sp.emergency_contact_name, '') "emergencyContactName",
      coalesce(sp.emergency_contact_phone, '') "emergencyContactPhone",
      coalesce(sp.blood_type, '') "bloodType", coalesce(sp.allergies, '') allergies,
      coalesce(sp.medications, '') medications, coalesce(sp.disabilities, '') disabilities,
      coalesce(sp.special_needs, '') "specialNeeds", coalesce(sp.transport_required, false) "transportRequired",
      coalesce(sp.notes, '') notes, (p.photo IS NOT NULL) "hasPhoto"
    FROM people p LEFT JOIN student_profiles sp ON sp.student = p.id
    WHERE p.unit = ${unit} AND p.id = ${studentId}
      AND (p.category = 'Aluno' OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person = p.id AND pr.role = 'Aluno'))
  `);
  if (!found) throw new NotFoundError('Aluno não encontrado nesta unidade.');
  return { student: toStudent(found), guardians: await guardians(db, unit, studentId) };
}

function toStudent(entry: Record<string, unknown>): Student {
  return {
    id: Number(entry.id),
    unit: Number(entry.unit),
    name: String(entry.name ?? ''),
    category: String(entry.category ?? ''),
    email: String(entry.email ?? ''),
    phone: String(entry.phone ?? ''),
    birth: String(entry.birth ?? ''),
    age: ageAtToday(String(entry.birth ?? '')),
    cpf: String(entry.cpf ?? ''),
    rgNumber: String(entry.rgNumber ?? ''),
    rgIssuer: String(entry.rgIssuer ?? ''),
    rgState: String(entry.rgState ?? ''),
    rgIssuedOn: entry.rgIssuedOn == null ? null : String(entry.rgIssuedOn).slice(0, 10),
    nationality: String(entry.nationality ?? ''),
    birthPlace: String(entry.birthPlace ?? ''),
    gender: String(entry.gender ?? ''),
    raceColor: String(entry.raceColor ?? ''),
    currentSchool: String(entry.currentSchool ?? ''),
    previousSchool: String(entry.previousSchool ?? ''),
    postalCode: String(entry.postalCode ?? ''),
    street: String(entry.street ?? ''),
    houseNumber: String(entry.houseNumber ?? ''),
    complement: String(entry.complement ?? ''),
    district: String(entry.district ?? ''),
    city: String(entry.city ?? ''),
    state: String(entry.state ?? ''),
    emergencyContactName: String(entry.emergencyContactName ?? ''),
    emergencyContactPhone: String(entry.emergencyContactPhone ?? ''),
    bloodType: String(entry.bloodType ?? ''),
    allergies: String(entry.allergies ?? ''),
    medications: String(entry.medications ?? ''),
    disabilities: String(entry.disabilities ?? ''),
    specialNeeds: String(entry.specialNeeds ?? ''),
    transportRequired: Boolean(entry.transportRequired),
    notes: String(entry.notes ?? ''),
    hasPhoto: Boolean(entry.hasPhoto),
  };
}

export async function guardians(db: Database, unit: number, studentId: number): Promise<Guardian[]> {
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT p.id, g.relationship, p.name, coalesce(p.email, '') email, coalesce(p.phone, '') phone,
      coalesce(gp.cpf, '') cpf, coalesce(gp.rg_number, '') "rgNumber",
      coalesce(gp.occupation, '') occupation, coalesce(gp.workplace, '') workplace,
      g.legal_responsible "legalResponsible", g.financial_responsible "financialResponsible",
      g.authorized_pickup "authorizedPickup", g.lives_with_student "livesWithStudent",
      g.priority, g.notes, (p.photo IS NOT NULL) "hasPhoto"
    FROM guardians g JOIN people p ON p.id = g.guardian
    LEFT JOIN guardian_profiles gp ON gp.guardian = p.id
    WHERE g.unit = ${unit} AND g.student = ${studentId} ORDER BY g.priority, p.name
  `);
  return rows.map((entry) => ({
    id: Number(entry.id),
    relationship: String(entry.relationship ?? ''),
    name: String(entry.name ?? ''),
    email: String(entry.email ?? ''),
    phone: String(entry.phone ?? ''),
    cpf: String(entry.cpf ?? ''),
    rgNumber: String(entry.rgNumber ?? ''),
    occupation: String(entry.occupation ?? ''),
    workplace: String(entry.workplace ?? ''),
    legalResponsible: Boolean(entry.legalResponsible),
    financialResponsible: Boolean(entry.financialResponsible),
    authorizedPickup: Boolean(entry.authorizedPickup),
    livesWithStudent: Boolean(entry.livesWithStudent),
    priority: Number(entry.priority ?? 1),
    notes: String(entry.notes ?? ''),
    hasPhoto: Boolean(entry.hasPhoto),
  }));
}

export interface ResponsibilityInput {
  person: number;
  relationship: string;
  legalResponsible?: boolean;
  authorizedPickup?: boolean;
  livesWithStudent?: boolean;
  priority: number;
}

async function linkGuardianImpl(db: Database, unit: number, student: number, input: ResponsibilityInput): Promise<StudentDetail> {
  await requireStudent(db, unit, student);
  if (student === input.person) throw new BusinessError('Selecione outra pessoa como responsável.');
  if (!(await exists(db, sql`SELECT EXISTS(SELECT 1 FROM people WHERE unit = ${unit} AND id = ${input.person})`))) {
    throw new BusinessError('Responsável não encontrado nesta unidade.');
  }
  await db.execute(sql`
    INSERT INTO guardians(unit, student, guardian, relationship, legal_responsible, authorized_pickup, lives_with_student, priority)
    VALUES (${unit}, ${student}, ${input.person}, ${input.relationship.trim()}, ${Boolean(input.legalResponsible)},
      ${Boolean(input.authorizedPickup)}, ${Boolean(input.livesWithStudent)}, ${input.priority})
    ON CONFLICT (student, guardian) DO UPDATE SET relationship = excluded.relationship,
      legal_responsible = excluded.legal_responsible, authorized_pickup = excluded.authorized_pickup,
      lives_with_student = excluded.lives_with_student, priority = excluded.priority
  `);
  return requireStudent(db, unit, student);
}

async function createStudentImpl(db: Database, unit: number, input: StudentInput, options: { allowIncomplete?: boolean } = {}): Promise<StudentDetail> {
  await requireUnit(db, unit);
  validate(input, options.allowIncomplete);
  const cpf = digits(input.cpf);
  if (cpf !== '' && (await exists(db, sql`
    SELECT EXISTS(SELECT 1 FROM student_profiles WHERE unit = ${unit} AND regexp_replace(cpf, '[^0-9]', '', 'g') = ${cpf})
  `))) {
    throw new BusinessError('Já existe participante com este CPF. Localize a ficha para continuar o atendimento.');
  }
  const id = await scalar<number>(db, sql`
    INSERT INTO people(unit, category, name, email, phone, birth, education, contract)
    VALUES (${unit}, 'Aluno', ${input.name.trim()}, ${clean(input.email)}, ${clean(input.phone)},
      ${input.birth ?? ''}, '', '') RETURNING id
  `);
  const studentId = Number(id);
  await upsertProfile(db, unit, studentId, input);
  await syncGuardian(db, unit, studentId, 'Mãe', input.mother ?? null, 1);
  await syncGuardian(db, unit, studentId, 'Pai', input.father ?? null, 2);
  await syncAdditionalGuardians(db, unit, studentId, input);
  return requireStudent(db, unit, studentId);
}

async function updateStudentImpl(db: Database, unit: number, studentId: number, input: StudentInput): Promise<StudentDetail> {
  const previous = await requireStudent(db, unit, studentId);
  validate(input, false, previous.student.birth);
  await db.execute(sql`
    UPDATE people SET name = ${input.name.trim()}, email = ${clean(input.email)}, phone = ${clean(input.phone)},
      birth = ${input.birth ?? ''}
    WHERE id = ${studentId} AND unit = ${unit}
      AND (category = 'Aluno' OR EXISTS(SELECT 1 FROM person_roles pr WHERE pr.person = people.id AND pr.role = 'Aluno'))
  `);
  await upsertProfile(db, unit, studentId, input);
  await syncGuardian(db, unit, studentId, 'Mãe', input.mother ?? null, 1);
  await syncGuardian(db, unit, studentId, 'Pai', input.father ?? null, 2);
  await syncAdditionalGuardians(db, unit, studentId, input);
  return requireStudent(db, unit, studentId);
}

async function upsertProfile(db: Database, unit: number, student: number, input: StudentInput): Promise<void> {
  await db.execute(sql`
    INSERT INTO student_profiles(student, unit, cpf, rg_number, rg_issuer, rg_state, rg_issued_on,
      nationality, birth_place, gender, race_color, current_school, previous_school, postal_code,
      street, house_number, complement, district, city, state, emergency_contact_name,
      emergency_contact_phone, blood_type, allergies, medications, disabilities, special_needs,
      transport_required, notes)
    VALUES (${student}, ${unit}, ${clean(input.cpf)}, ${clean(input.rgNumber)}, ${clean(input.rgIssuer)},
      ${clean(input.rgState).toUpperCase()}, ${input.rgIssuedOn ?? null}, ${defaulted(input.nationality, 'Brasileira')},
      ${clean(input.birthPlace)}, ${clean(input.gender)}, ${clean(input.raceColor)}, ${clean(input.currentSchool)},
      ${clean(input.previousSchool)}, ${clean(input.postalCode)}, ${clean(input.street)}, ${clean(input.houseNumber)},
      ${clean(input.complement)}, ${clean(input.district)}, ${clean(input.city)}, ${clean(input.state).toUpperCase()},
      ${clean(input.emergencyContactName)}, ${clean(input.emergencyContactPhone)}, ${clean(input.bloodType)},
      ${clean(input.allergies)}, ${clean(input.medications)}, ${clean(input.disabilities)}, ${clean(input.specialNeeds)},
      ${Boolean(input.transportRequired)}, ${clean(input.notes)})
    ON CONFLICT (student) DO UPDATE SET cpf = excluded.cpf, rg_number = excluded.rg_number,
      rg_issuer = excluded.rg_issuer, rg_state = excluded.rg_state, rg_issued_on = excluded.rg_issued_on,
      nationality = excluded.nationality, birth_place = excluded.birth_place, gender = excluded.gender,
      race_color = excluded.race_color, current_school = excluded.current_school,
      previous_school = excluded.previous_school, postal_code = excluded.postal_code, street = excluded.street,
      house_number = excluded.house_number, complement = excluded.complement, district = excluded.district,
      city = excluded.city, state = excluded.state, emergency_contact_name = excluded.emergency_contact_name,
      emergency_contact_phone = excluded.emergency_contact_phone, blood_type = excluded.blood_type,
      allergies = excluded.allergies, medications = excluded.medications, disabilities = excluded.disabilities,
      special_needs = excluded.special_needs, transport_required = excluded.transport_required,
      notes = excluded.notes, updated_at = now()
  `);
}

async function syncAdditionalGuardians(db: Database, unit: number, student: number, input: StudentInput): Promise<void> {
  if (!input.additionalGuardians) return;
  for (const guardian of input.additionalGuardians) {
    if (!guardian.relationship || !guardian.relationship.trim() || !guardian.person) {
      throw new BusinessError('Informe o vínculo e os dados do responsável adicional.');
    }
    await syncGuardian(db, unit, student, guardian.relationship.trim(), guardian.person, 3);
  }
}

async function syncGuardian(
  db: Database,
  unit: number,
  student: number,
  relationship: string,
  input: GuardianInput | null,
  defaultPriority: number,
): Promise<void> {
  if (!input || clean(input.name) === '') return;
  let guardian = await scalar<number>(db, sql`
    SELECT guardian FROM guardians WHERE unit = ${unit} AND student = ${student} AND relationship = ${relationship} LIMIT 1
  `);
  if (guardian == null) guardian = await findGuardian(db, unit, input);
  if (guardian == null) {
    guardian = await scalar<number>(db, sql`
      INSERT INTO people(unit, category, name, email, phone, birth, education, contract)
      VALUES (${unit}, 'Responsável', ${input.name.trim()}, ${clean(input.email)}, ${clean(input.phone)}, '', '', '') RETURNING id
    `);
  } else {
    await db.execute(sql`
      UPDATE people SET name = ${input.name.trim()}, email = ${clean(input.email)}, phone = ${clean(input.phone)}
      WHERE id = ${Number(guardian)} AND unit = ${unit}
    `);
  }
  const guardianId = Number(guardian);
  await db.execute(sql`
    INSERT INTO guardian_profiles(guardian, unit, cpf, rg_number, occupation, workplace)
    VALUES (${guardianId}, ${unit}, ${clean(input.cpf)}, ${clean(input.rgNumber)}, ${clean(input.occupation)}, ${clean(input.workplace)})
    ON CONFLICT (guardian) DO UPDATE SET cpf = excluded.cpf, rg_number = excluded.rg_number,
      occupation = excluded.occupation, workplace = excluded.workplace, updated_at = now()
  `);
  await db.execute(sql`
    INSERT INTO guardians(unit, student, guardian, relationship, legal_responsible, financial_responsible,
      authorized_pickup, lives_with_student, priority, notes)
    VALUES (${unit}, ${student}, ${guardianId}, ${relationship}, ${Boolean(input.legalResponsible)},
      ${Boolean(input.financialResponsible)}, ${Boolean(input.authorizedPickup)}, ${Boolean(input.livesWithStudent)},
      ${input.priority ?? defaultPriority}, ${clean(input.notes)})
    ON CONFLICT (student, guardian) DO UPDATE SET relationship = excluded.relationship,
      legal_responsible = excluded.legal_responsible, financial_responsible = excluded.financial_responsible,
      authorized_pickup = excluded.authorized_pickup, lives_with_student = excluded.lives_with_student,
      priority = excluded.priority, notes = excluded.notes
  `);
}

async function findGuardian(db: Database, unit: number, input: GuardianInput): Promise<number | null> {
  const cpf = digits(input.cpf);
  if (cpf !== '') {
    const byCpf = await scalar<number>(db, sql`
      SELECT gp.guardian FROM guardian_profiles gp
      WHERE gp.unit = ${unit} AND regexp_replace(gp.cpf, '[^0-9]', '', 'g') = ${cpf} LIMIT 1
    `);
    if (byCpf != null) return Number(byCpf);
  }
  if (clean(input.email) !== '') {
    const byEmail = await scalar<number>(db, sql`
      SELECT id FROM people WHERE unit = ${unit} AND category = 'Responsável' AND lower(email) = lower(${clean(input.email)}) LIMIT 1
    `);
    if (byEmail != null) return Number(byEmail);
  }
  return null;
}

function validate(input: StudentInput, allowIncomplete = false, previousBirth?: string): void {
  // Preserva a edição de outros campos em fichas com nascimento legado inválido.
  if (input.birth && input.birth !== previousBirth && ageAtToday(input.birth) == null) {
    throw new BusinessError('Confira a data de nascimento do aluno. Informe uma data válida, com idade entre 0 e 125 anos.');
  }
  if (!input.birth && !allowIncomplete) throw new BusinessError('Informe a data de nascimento do aluno.');
  const cpf = digits(input.cpf);
  if (cpf !== '' && !validCpf(cpf)) throw new BusinessError('CPF do aluno inválido. Confira os 11 dígitos.');
  const cep = digits(input.postalCode);
  if (cep !== '' && cep.length !== 8) throw new BusinessError('CEP deve possuir 8 números. Informe os 8 dígitos.');
  if (clean(input.state).toUpperCase() !== '' && clean(input.state).toUpperCase().length !== 2) {
    throw new BusinessError('UF do endereço deve possuir 2 letras. Informe a sigla do estado.');
  }
}

export function validCpf(cpf: string | null | undefined): boolean {
  if (!cpf || cpf.length !== 11 || new Set(cpf.split('')).size === 1) return false;
  let first = 0;
  let second = 0;
  for (let i = 0; i < 9; i++) {
    const digit = cpf.charCodeAt(i) - 48;
    first += digit * (10 - i);
    second += digit * (11 - i);
  }
  let check1 = 11 - (first % 11);
  if (check1 >= 10) check1 = 0;
  second += check1 * 2;
  let check2 = 11 - (second % 11);
  if (check2 >= 10) check2 = 0;
  return cpf.charCodeAt(9) - 48 === check1 && cpf.charCodeAt(10) - 48 === check2;
}

export const linkGuardian = withTransaction(linkGuardianImpl);
export const createStudent = withTransaction(createStudentImpl);
export const updateStudent = withTransaction(updateStudentImpl);
