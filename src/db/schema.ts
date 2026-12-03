import { bigint,
  bigserial,
  boolean,
  customType,
  date,
  doublePrecision,
  integer,
  jsonb,
  numeric,
  pgTable,
  primaryKey,
  serial,
  text,
  timestamp,
  uuid,
} from 'drizzle-orm/pg-core';

const bytea = customType<{ data: Uint8Array }>({ dataType: () => 'bytea' });
const inet = customType<{ data: string }>({ dataType: () => 'inet' });

export const units = pgTable('units', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  address: text('address'),
  logo: text('logo'),
});

export const sectors = pgTable('sectors', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
});

export const roles = pgTable('roles', {
  id: serial('id').primaryKey(),
  name: text('name').notNull(),
  sector: integer('sector').notNull(),
  parent: integer('parent'),
  scope: text('scope').notNull(),
});

export const people = pgTable('people', {
  id: serial('id').primaryKey(),
  unit: integer('unit').notNull(),
  name: text('name').notNull(),
  category: text('category').notNull(),
  email: text('email'),
  phone: text('phone'),
  birth: text('birth'),
  education: text('education'),
  contract: text('contract'),
  photo: bytea('photo'),
  photoMime: text('photo_mime').notNull().default(''),
  photoUpdatedAt: timestamp('photo_updated_at', { withTimezone: true }),
});

export const guardians = pgTable('guardians', {
  id: serial('id').primaryKey(),
  unit: integer('unit').notNull(),
  student: integer('student').notNull(),
  guardian: integer('guardian').notNull(),
  relationship: text('relationship').notNull(),
  legalResponsible: boolean('legal_responsible').notNull().default(false),
  financialResponsible: boolean('financial_responsible').notNull().default(false),
  authorizedPickup: boolean('authorized_pickup').notNull().default(true),
  livesWithStudent: boolean('lives_with_student').notNull().default(false),
  priority: integer('priority').notNull().default(1),
  notes: text('notes').notNull().default(''),
});

export const assignments = pgTable('assignments', {
  id: serial('id').primaryKey(),
  unit: integer('unit').notNull(),
  person: integer('person').notNull(),
  role: integer('role').notNull(),
  job: text('job'),
});

export const years = pgTable('years', {
  id: serial('id').primaryKey(),
  unit: integer('unit').notNull(),
  name: text('name').notNull(),
  periods: integer('periods').notNull(),
  minGrade: doublePrecision('min_grade').notNull(),
  minAttendance: doublePrecision('min_attendance').notNull(),
});

export const classes = pgTable('classes', {
  id: serial('id').primaryKey(),
  unit: integer('unit').notNull(),
  year: integer('year').notNull(),
  name: text('name').notNull(),
  groupName: text('group_name').notNull().default(''),
  section: text('section').notNull().default(''),
  course: text('course').notNull(),
  stage: text('stage').notNull(),
  grade: text('grade').notNull(),
  shift: text('shift').notNull(),
  capacity: integer('capacity').notNull(),
  evaluationMode: text('evaluation_mode').notNull().default('Notas'),
});

export const subjects = pgTable('subjects', {
  id: serial('id').primaryKey(),
  unit: integer('unit').notNull(),
  class: integer('class').notNull(),
  name: text('name').notNull(),
  teacher: integer('teacher'),
  evaluationMode: text('evaluation_mode').notNull().default('Notas'),
});

export const enrollments = pgTable('enrollments', {
  id: serial('id').primaryKey(),
  unit: integer('unit').notNull(),
  student: integer('student').notNull(),
  class: integer('class').notNull(),
  year: integer('year').notNull(),
  origin: text('origin').notNull(),
  status: text('status').notNull(),
  previous: integer('previous'),
  application: bigint('application', { mode: 'number' }),
  notes: text('notes').notNull().default(''),
  financialStatus: text('financial_status').notNull().default('Não informado'),
  documentStatus: text('document_status').notNull().default('Pendente'),
  enrolledOn: date('enrolled_on').notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const marks = pgTable(
  'marks',
  {
    enrollment: integer('enrollment').notNull(),
    subject: integer('subject').notNull(),
    period: integer('period').notNull(),
    grade: doublePrecision('grade').notNull(),
    lessons: integer('lessons').notNull(),
    absences: integer('absences').notNull(),
  },
  (table) => [primaryKey({ columns: [table.enrollment, table.subject, table.period] })],
);

export const closures = pgTable(
  'closures',
  {
    class: integer('class').notNull(),
    period: integer('period').notNull(),
  },
  (table) => [primaryKey({ columns: [table.class, table.period] })],
);

export const featureCatalog = pgTable('feature_catalog', {
  code: text('code').primaryKey(),
  area: text('area').notNull(),
  name: text('name').notNull(),
  source: text('source').notNull().default(''),
  moduleKey: text('module_key').notNull(),
  deliveryStatus: text('delivery_status').notNull().default('PLANNED'),
  acceptanceCriteria: jsonb('acceptance_criteria').notNull().default([]),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const accessProfiles = pgTable('access_profiles', {
  id: serial('id').primaryKey(),
  code: text('code').notNull(),
  name: text('name').notNull(),
  scope: text('scope').notNull(),
  description: text('description').notNull().default(''),
  rank: integer('rank').notNull().default(0),
  active: boolean('active').notNull().default(true),
  managementScope: text('management_scope').notNull().default('UNIDADE'),
});

export const permissions = pgTable('permissions', {
  id: serial('id').primaryKey(),
  code: text('code').notNull(),
  moduleKey: text('module_key').notNull(),
  description: text('description').notNull(),
});

export const profilePermissions = pgTable(
  'profile_permissions',
  {
    profile: integer('profile').notNull(),
    permission: integer('permission').notNull(),
  },
  (table) => [primaryKey({ columns: [table.profile, table.permission] })],
);

export const userAccess = pgTable('user_access', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: uuid('user_id').notNull(),
  profile: integer('profile').notNull(),
  unit: integer('unit'),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  appUser: bigint('app_user', { mode: 'number' }),
  managerUserId: uuid('manager_user_id'),
  validFrom: date('valid_from'),
  validUntil: date('valid_until'),
  status: text('status').notNull().default('ACTIVE'),
  approvedBy: uuid('approved_by'),
  createdBy: uuid('created_by'),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const auditLog = pgTable('audit_log', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
  userId: uuid('user_id'),
  unit: integer('unit'),
  action: text('action').notNull(),
  entityType: text('entity_type').notNull(),
  entityId: text('entity_id'),
  beforeData: jsonb('before_data'),
  afterData: jsonb('after_data'),
  requestId: uuid('request_id'),
  ipAddress: inet('ip_address'),
  actorUserId: uuid('actor_user_id'),
  actorPersonId: bigint('actor_person_id', { mode: 'number' }),
  userAgent: text('user_agent'),
});

export const profileManagement = pgTable(
  'profile_management',
  {
    managerProfile: integer('manager_profile').notNull(),
    managedProfile: integer('managed_profile').notNull(),
    requiresApproval: boolean('requires_approval').notNull().default(false),
  },
  (table) => [primaryKey({ columns: [table.managerProfile, table.managedProfile] })],
);

export const personIdentity = pgTable('person_identity', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  fullName: text('full_name').notNull(),
  cpfDigits: text('cpf_digits'),
  email: text('email'),
  phoneDigits: text('phone_digits'),
  birthDate: date('birth_date'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const appUsers = pgTable('app_users', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  userId: uuid('user_id').notNull(),
  personIdentity: bigint('person_identity', { mode: 'number' }),
  displayName: text('display_name').notNull().default(''),
  status: text('status').notNull().default('ACTIVE'),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  disabledAt: timestamp('disabled_at', { withTimezone: true }),
  photo: bytea('photo'),
  photoMime: text('photo_mime').notNull().default(''),
  photoUpdatedAt: timestamp('photo_updated_at', { withTimezone: true }),
});

export const userPeople = pgTable(
  'user_people',
  {
    appUser: bigint('app_user', { mode: 'number' }).notNull(),
    person: bigint('person', { mode: 'number' }).notNull(),
    unit: integer('unit').notNull(),
  },
  (table) => [primaryKey({ columns: [table.appUser, table.person] })],
);

export const accessInvitations = pgTable('access_invitations', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  tokenHash: text('token_hash').notNull(),
  codeHash: text('code_hash').notNull(),
  appUser: bigint('app_user', { mode: 'number' }),
  personIdentity: bigint('person_identity', { mode: 'number' }),
  person: integer('person'),
  unit: integer('unit').notNull(),
  profile: integer('profile').notNull(),
  validFrom: date('valid_from'),
  validUntil: date('valid_until'),
  status: text('status').notNull().default('PENDING_APPROVAL'),
  createdBy: uuid('created_by'),
  approvedBy: uuid('approved_by'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  attempts: integer('attempts').notNull().default(0),
});

export const loginChallenges = pgTable('login_challenges', {
  id: uuid('id').primaryKey(),
  email: text('email').notNull(),
  appUser: bigint('app_user', { mode: 'number' }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  consumedAt: timestamp('consumed_at', { withTimezone: true }),
  attempts: integer('attempts').notNull().default(0),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const accessRequests = pgTable('access_requests', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  fullName: text('full_name').notNull(),
  cpfDigits: text('cpf_digits'),
  email: text('email'),
  phoneDigits: text('phone_digits'),
  birthDate: date('birth_date'),
  unit: integer('unit').notNull(),
  requestedProfile: integer('requested_profile'),
  message: text('message').notNull().default(''),
  status: text('status').notNull().default('PENDING'),
  reviewedBy: uuid('reviewed_by'),
  reviewNotes: text('review_notes').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
});

export const userPermissionOverrides = pgTable(
  'user_permission_overrides',
  {
    userAccess: bigint('user_access', { mode: 'number' }).notNull(),
    permission: integer('permission').notNull(),
    effect: text('effect').notNull(),
    createdBy: uuid('created_by'),
    createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.userAccess, table.permission] })],
);

export const trustedDevices = pgTable('trusted_devices', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  appUser: bigint('app_user', { mode: 'number' }).notNull(),
  tokenHash: text('token_hash').notNull(),
  userAgent: text('user_agent').notNull().default(''),
  ipAddress: inet('ip_address'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastUsedAt: timestamp('last_used_at', { withTimezone: true }),
});

export const userSessions = pgTable('user_sessions', {
  id: uuid('id').primaryKey(),
  appUser: bigint('app_user', { mode: 'number' }).notNull(),
  tokenHash: text('token_hash').notNull(),
  userAgent: text('user_agent').notNull().default(''),
  ipAddress: inet('ip_address'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  lastSeenAt: timestamp('last_seen_at', { withTimezone: true }).notNull().defaultNow(),
  revokedAt: timestamp('revoked_at', { withTimezone: true }),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
});

export const books = pgTable('books', {
  id: serial('id').primaryKey(),
  unit: integer('unit').notNull(),
  name: text('name').notNull(),
  author: text('author').notNull(),
  publisher: text('publisher').notNull().default(''),
  media: text('media').notNull().default(''),
  language: text('language').notNull().default(''),
  collection: text('collection').notNull().default(''),
  subject: text('subject').notNull().default(''),
  digitalUrl: text('digital_url').notNull().default(''),
  videoUrl: text('video_url').notNull().default(''),
});

export const bookCopies = pgTable('book_copies', {
  id: serial('id').primaryKey(),
  unit: integer('unit').notNull(),
  book: integer('book').notNull(),
  name: text('name').notNull(),
});

export const bookLoans = pgTable('book_loans', {
  id: serial('id').primaryKey(),
  unit: integer('unit').notNull(),
  copy: integer('copy').notNull(),
  student: integer('student').notNull(),
  dueOn: date('due_on').notNull(),
  loanedAt: timestamp('loaned_at', { withTimezone: true }).notNull().defaultNow(),
  returnedAt: timestamp('returned_at', { withTimezone: true }),
});

export const stockItems = pgTable('stock_items', {
  id: serial('id').primaryKey(),
  unit: integer('unit').notNull(),
  name: text('name').notNull(),
  code: text('code').notNull(),
  measure: text('measure').notNull(),
  variations: jsonb('variations').$type<string[]>().notNull().default([]),
});

export const stockMovements = pgTable('stock_movements', {
  id: serial('id').primaryKey(),
  unit: integer('unit').notNull(),
  item: integer('item').notNull(),
  delta: numeric('delta', { precision: 15, scale: 3 }).notNull(),
  note: text('note').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  purpose: text('purpose').notNull().default('Movimento'),
  recipientType: text('recipient_type').notNull().default(''),
  person: integer('person'),
  recipientReference: text('recipient_reference').notNull().default(''),
});

export const studentProfiles = pgTable('student_profiles', {
  student: integer('student').primaryKey(),
  unit: integer('unit').notNull(),
  cpf: text('cpf').notNull().default(''),
  rgNumber: text('rg_number').notNull().default(''),
  rgIssuer: text('rg_issuer').notNull().default(''),
  rgState: text('rg_state').notNull().default(''),
  rgIssuedOn: date('rg_issued_on'),
  nationality: text('nationality').notNull().default('Brasileira'),
  birthPlace: text('birth_place').notNull().default(''),
  gender: text('gender').notNull().default(''),
  raceColor: text('race_color').notNull().default(''),
  currentSchool: text('current_school').notNull().default(''),
  previousSchool: text('previous_school').notNull().default(''),
  postalCode: text('postal_code').notNull().default(''),
  street: text('street').notNull().default(''),
  houseNumber: text('house_number').notNull().default(''),
  complement: text('complement').notNull().default(''),
  district: text('district').notNull().default(''),
  city: text('city').notNull().default(''),
  state: text('state').notNull().default(''),
  emergencyContactName: text('emergency_contact_name').notNull().default(''),
  emergencyContactPhone: text('emergency_contact_phone').notNull().default(''),
  bloodType: text('blood_type').notNull().default(''),
  allergies: text('allergies').notNull().default(''),
  medications: text('medications').notNull().default(''),
  disabilities: text('disabilities').notNull().default(''),
  specialNeeds: text('special_needs').notNull().default(''),
  transportRequired: boolean('transport_required').notNull().default(false),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const guardianProfiles = pgTable('guardian_profiles', {
  guardian: integer('guardian').primaryKey(),
  unit: integer('unit').notNull(),
  cpf: text('cpf').notNull().default(''),
  rgNumber: text('rg_number').notNull().default(''),
  occupation: text('occupation').notNull().default(''),
  workplace: text('workplace').notNull().default(''),
  postalCode: text('postal_code').notNull().default(''),
  street: text('street').notNull().default(''),
  houseNumber: text('house_number').notNull().default(''),
  complement: text('complement').notNull().default(''),
  district: text('district').notNull().default(''),
  city: text('city').notNull().default(''),
  state: text('state').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const enrollmentSettings = pgTable(
  'enrollment_settings',
  {
    unit: integer('unit').notNull(),
    year: integer('year').notNull(),
    portalEnabled: boolean('portal_enabled').notNull().default(false),
    reenrollmentEnabled: boolean('reenrollment_enabled').notNull().default(false),
    financialStageRequired: boolean('financial_stage_required').notNull().default(false),
    documentsRequiredBeforeApproval: boolean('documents_required_before_approval').notNull().default(false),
    instructions: text('instructions').notNull().default(''),
    terms: text('terms').notNull().default(''),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.unit, table.year] })],
);

export const enrollmentPhases = pgTable('enrollment_phases', {
  id: serial('id').primaryKey(),
  unit: integer('unit').notNull(),
  year: integer('year').notNull(),
  name: text('name').notNull(),
  phaseType: text('phase_type').notNull().default('Cadastro'),
  position: integer('position').notNull(),
  required: boolean('required').notNull().default(true),
  active: boolean('active').notNull().default(true),
});

export const enrollmentApplications = pgTable('enrollment_applications', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  token: uuid('token').notNull().defaultRandom(),
  unit: integer('unit').notNull(),
  year: integer('year').notNull(),
  desiredClass: integer('desired_class'),
  kind: text('kind').notNull().default('Nova matrícula'),
  studentName: text('student_name').notNull(),
  birthDate: date('birth_date'),
  cpf: text('cpf').notNull().default(''),
  currentSchool: text('current_school').notNull().default(''),
  guardianName: text('guardian_name').notNull(),
  guardianRelationship: text('guardian_relationship').notNull().default('Responsável'),
  guardianPhone: text('guardian_phone').notNull(),
  guardianEmail: text('guardian_email').notNull().default(''),
  origin: text('origin').notNull().default('Portal de pré-matrícula'),
  status: text('status').notNull().default('Recebida'),
  formData: jsonb('form_data').notNull().default({}),
  reviewNotes: text('review_notes').notNull().default(''),
  submittedAt: timestamp('submitted_at', { withTimezone: true }).notNull().defaultNow(),
  reviewedAt: timestamp('reviewed_at', { withTimezone: true }),
  createdStudent: integer('created_student'),
  createdEnrollment: integer('created_enrollment'),
  student: integer('student'),
});

export const requiredDocuments = pgTable('required_documents', {
  id: serial('id').primaryKey(),
  unit: integer('unit').notNull(),
  name: text('name').notNull(),
  appliesTo: text('applies_to').notNull().default('Aluno'),
  required: boolean('required').notNull().default(true),
  active: boolean('active').notNull().default(true),
  notes: text('notes').notNull().default(''),
});

export const studentDocuments = pgTable('student_documents', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  student: integer('student').notNull(),
  enrollment: integer('enrollment'),
  documentType: text('document_type').notNull(),
  displayName: text('display_name').notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull().default('application/octet-stream'),
  sizeBytes: integer('size_bytes').notNull(),
  content: bytea('content').notNull(),
  version: integer('version').notNull().default(1),
  status: text('status').notNull().default('Entregue'),
  receivedOn: date('received_on').notNull().defaultNow(),
  returnedOn: date('returned_on'),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const uniformRequests = pgTable('uniform_requests', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  student: integer('student').notNull(),
  enrollment: integer('enrollment'),
  item: text('item').notNull(),
  size: text('size').notNull(),
  quantity: integer('quantity').notNull().default(1),
  status: text('status').notNull().default('Solicitado'),
  requestedOn: date('requested_on').notNull().defaultNow(),
  deliveredOn: date('delivered_on'),
  returnedOn: date('returned_on'),
  conditionOnReturn: text('condition_on_return').notNull().default(''),
  notes: text('notes').notNull().default(''),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  stockItem: integer('stock_item'),
  deliveredMovement: integer('delivered_movement'),
  returnedMovement: integer('returned_movement'),
});

export const reenrollmentInvitations = pgTable('reenrollment_invitations', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  enrollment: integer('enrollment').notNull(),
  guardian: integer('guardian'),
  token: uuid('token').notNull().defaultRandom(),
  channel: text('channel').notNull().default('Link'),
  destinationClass: integer('destination_class'),
  status: text('status').notNull().default('Criado'),
  expiresAt: timestamp('expires_at', { withTimezone: true }).notNull(),
  sentAt: timestamp('sent_at', { withTimezone: true }),
  acceptedAt: timestamp('accepted_at', { withTimezone: true }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const enrollmentEvents = pgTable('enrollment_events', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  enrollment: integer('enrollment'),
  application: bigint('application', { mode: 'number' }),
  student: integer('student'),
  eventType: text('event_type').notNull(),
  description: text('description').notNull().default(''),
  details: jsonb('details').notNull().default({}),
  occurredAt: timestamp('occurred_at', { withTimezone: true }).notNull().defaultNow(),
});

export const studentDocumentVersions = pgTable(
  'student_document_versions',
  {
    document: bigint('document', { mode: 'number' }).notNull(),
    version: integer('version').notNull(),
    fileName: text('file_name').notNull(),
    mimeType: text('mime_type').notNull(),
    sizeBytes: integer('size_bytes').notNull(),
    content: bytea('content').notNull(),
    archivedAt: timestamp('archived_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.document, table.version] })],
);

export const studentDocumentExpectations = pgTable(
  'student_document_expectations',
  {
    unit: integer('unit').notNull(),
    student: integer('student').notNull(),
    requirement: integer('requirement').notNull(),
    status: text('status').notNull(),
    notes: text('notes').notNull().default(''),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.student, table.requirement] })],
);

export const applicationDocuments = pgTable('application_documents', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  application: bigint('application', { mode: 'number' }).notNull(),
  documentType: text('document_type').notNull(),
  status: text('status').notNull(),
  notes: text('notes').notNull().default(''),
  fileName: text('file_name'),
  mimeType: text('mime_type'),
  content: bytea('content'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const meetings = pgTable('meetings', {
  id: serial('id').primaryKey(),
  unit: integer('unit').notNull(),
  class: integer('class').notNull(),
  heldOn: date('held_on').notNull(),
  topic: text('topic').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  subject: integer('subject'),
});

export const meetingAttendance = pgTable(
  'meeting_attendance',
  {
    meeting: integer('meeting').notNull(),
    enrollment: integer('enrollment').notNull(),
    status: text('status').notNull().default('Não registrada'),
    notes: text('notes').notNull().default(''),
    updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
  },
  (table) => [primaryKey({ columns: [table.meeting, table.enrollment] })],
);

export const meetingAttendanceHistory = pgTable('meeting_attendance_history', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  meeting: integer('meeting').notNull(),
  enrollment: integer('enrollment').notNull(),
  previousStatus: text('previous_status').notNull(),
  previousNotes: text('previous_notes').notNull(),
  changedAt: timestamp('changed_at', { withTimezone: true }).notNull().defaultNow(),
});

export const personRoles = pgTable(
  'person_roles',
  {
    person: integer('person').notNull(),
    role: text('role').notNull(),
  },
  (table) => [primaryKey({ columns: [table.person, table.role] })],
);

export const unitEvents = pgTable('unit_events', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  startsAt: timestamp('starts_at', { withTimezone: true }),
  endsAt: timestamp('ends_at', { withTimezone: true }),
  location: text('location').notNull().default(''),
  status: text('status').notNull().default('PLANEJADO'),
  checklist: text('checklist').notNull().default(''),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const lessonPlanAttachments = pgTable('lesson_plan_attachments', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  lessonPlan: bigint('lesson_plan', { mode: 'number' }).notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull().default(''),
  sizeBytes: integer('size_bytes').notNull(),
  content: bytea('content').notNull(),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const unitGallery = pgTable('unit_gallery', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  eventId: bigint('event_id', { mode: 'number' }),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  eventDate: date('event_date'),
  mediaType: text('media_type').notNull().default('IMAGE'),
  url: text('url').notNull().default(''),
  mimeType: text('mime_type').notNull().default(''),
  data: bytea('data'),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const lessonPlans = pgTable('lesson_plans', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  class: integer('class'),
  subject: integer('subject'),
  teacher: integer('teacher'),
  title: text('title').notNull(),
  scheduledOn: date('scheduled_on'),
  status: text('status').notNull().default('RASCUNHO'),
  level: text('level').notNull().default('LESSON'),
  parent: bigint('parent', { mode: 'number' }),
  period: bigint('period', { mode: 'number' }),
  referenceStart: date('reference_start'),
  referenceEnd: date('reference_end'),
  schoolClass: integer('school_class'),
  periodType: text('period_type').notNull(),
  startsOn: date('starts_on').notNull(),
  endsOn: date('ends_on').notNull(),
  section: text('section').notNull().default(''),
  bnccSkills: jsonb('bncc_skills').notNull().default([]),
  methodology: text('methodology').notNull().default(''),
  activities: text('activities').notNull().default(''),
  currentVersion: integer('current_version').notNull().default(1),
  approvedVersion: integer('approved_version'),
  submittedAt: timestamp('submitted_at', { withTimezone: true }),
  approvedAt: timestamp('approved_at', { withTimezone: true }),
  returnedAt: timestamp('returned_at', { withTimezone: true }),
  reviewedBy: uuid('reviewed_by'),
  objective: text('objective').notNull().default(''),
  provocation: text('provocation').notNull().default(''),
  referencesText: text('references_text').notNull().default(''),
  warmup: text('warmup').notNull().default(''),
  creation: text('creation').notNull().default(''),
  sharing: text('sharing').notNull().default(''),
  resources: text('resources').notNull().default(''),
  evaluation: text('evaluation').notNull().default(''),
  notes: text('notes').notNull().default(''),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});


export const permissionScopes = pgTable('permission_scopes', {
  code: text('code').primaryKey(),
  name: text('name').notNull(),
  rank: integer('rank').notNull(),
});

export const academicPeriods = pgTable('academic_periods', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  year: integer('year').notNull(),
  name: text('name').notNull(),
  position: integer('position').notNull(),
  kind: text('kind').notNull().default('ETAPA'),
  startsOn: date('starts_on'),
  endsOn: date('ends_on'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const academicCalendars = pgTable('academic_calendars', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  year: integer('year').notNull(),
  name: text('name').notNull(),
  startsOn: date('starts_on'),
  endsOn: date('ends_on'),
  events: jsonb('events').notNull().default([]),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const classSchedules = pgTable('class_schedules', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  class: integer('class').notNull(),
  subject: integer('subject').notNull(),
  weekday: integer('weekday').notNull(),
  startsAt: text('starts_at').notNull(),
  endsAt: text('ends_at').notNull(),
  room: text('room').notNull().default(''),
  active: boolean('active').notNull().default(true),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const scheduledLessons = pgTable('scheduled_lessons', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  class: integer('class').notNull(),
  subject: integer('subject').notNull(),
  teacher: integer('teacher'),
  schedule: bigint('schedule', { mode: 'number' }),
  lessonDate: date('lesson_date').notNull(),
  startsAt: text('starts_at'),
  endsAt: text('ends_at'),
  status: text('status').notNull().default('PLANEJADA'),
  plan: bigint('plan', { mode: 'number' }),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const lessonPlanVersions = pgTable('lesson_plan_versions', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  plan: bigint('plan', { mode: 'number' }).notNull(),
  version: integer('version').notNull(),
  snapshot: jsonb('snapshot').notNull(),
  status: text('status').notNull(),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const lessonPlanReviews = pgTable('lesson_plan_reviews', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  plan: bigint('plan', { mode: 'number' }).notNull(),
  version: integer('version').notNull(),
  action: text('action').notNull(),
  comment: text('comment').notNull().default(''),
  reviewer: uuid('reviewer'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const lessonPlanComments = pgTable('lesson_plan_comments', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  plan: bigint('plan', { mode: 'number' }).notNull(),
  version: integer('version').notNull(),
  comment: text('comment').notNull(),
  author: uuid('author'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const lessonPlanSkills = pgTable('lesson_plan_skills', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  plan: bigint('plan', { mode: 'number' }).notNull(),
  code: text('code').notNull(),
  description: text('description').notNull().default(''),
});

export const lessonPlanResources = pgTable('lesson_plan_resources', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  plan: bigint('plan', { mode: 'number' }).notNull(),
  name: text('name').notNull(),
  url: text('url').notNull().default(''),
});

export const lessonMaterials = pgTable('lesson_materials', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  source: text('source').notNull().default(''),
  author: text('author').notNull().default(''),
  youtubeUrl: text('youtube_url').notNull().default(''),
  instagramUrl: text('instagram_url').notNull().default(''),
  siteUrl: text('site_url').notNull().default(''),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const lessonMaterialFiles = pgTable('lesson_material_files', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  material: bigint('material', { mode: 'number' }).notNull(),
  fileName: text('file_name').notNull(),
  mimeType: text('mime_type').notNull().default(''),
  sizeBytes: integer('size_bytes').notNull(),
  content: bytea('content').notNull(),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const lessonPlanMaterials = pgTable('lesson_plan_materials', {
  unit: integer('unit').notNull(),
  lessonPlan: bigint('lesson_plan', { mode: 'number' }).notNull(),
  material: bigint('material', { mode: 'number' }).notNull(),
}, (table) => [primaryKey({ columns: [table.lessonPlan, table.material] })]);

export const lessonRecords = pgTable('lesson_records', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  plan: bigint('plan', { mode: 'number' }),
  class: integer('class').notNull(),
  subject: integer('subject'),
  teacher: integer('teacher'),
  lessonDate: date('lesson_date').notNull(),
  content: text('content').notNull().default(''),
  activities: text('activities').notNull().default(''),
  homework: text('homework').notNull().default(''),
  occurrences: text('occurrences').notNull().default(''),
  notes: text('notes').notNull().default(''),
  meeting: bigint('meeting', { mode: 'number' }),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
  updatedAt: timestamp('updated_at', { withTimezone: true }).notNull().defaultNow(),
});

export const homeworkAssignments = pgTable('homework_assignments', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  record: bigint('record', { mode: 'number' }).notNull(),
  class: integer('class').notNull(),
  subject: integer('subject'),
  title: text('title').notNull(),
  description: text('description').notNull().default(''),
  dueOn: date('due_on'),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});

export const classroomOccurrences = pgTable('classroom_occurrences', {
  id: bigserial('id', { mode: 'number' }).primaryKey(),
  unit: integer('unit').notNull(),
  record: bigint('record', { mode: 'number' }).notNull(),
  class: integer('class').notNull(),
  student: integer('student'),
  description: text('description').notNull(),
  severity: text('severity').notNull().default('BAIXA'),
  createdBy: uuid('created_by'),
  createdAt: timestamp('created_at', { withTimezone: true }).notNull().defaultNow(),
});
