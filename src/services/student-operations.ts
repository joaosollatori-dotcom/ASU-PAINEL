import { exists, query, row, scalar, sql, withTransaction, type Database } from '../db/client';
import { BusinessError, NotFoundError } from '../lib/errors';
import { clean, dateOnly, defaulted, timestamp } from '../lib/values';
import { safeFileName } from '../lib/http';
import { requireStudent } from './students';
import { items as stockItems, move as stockMove } from './stock';

const DOCUMENT_STATUSES = ['Pendente', 'Entregue', 'Validado', 'Devolvido', 'Rejeitado', 'Arquivado'];
const UNIFORM_STATUSES = ['Solicitado', 'Separado', 'Entregue', 'Devolvido', 'Cancelado'];
const MAX_FILE_SIZE = 10 * 1024 * 1024;

export interface RequiredDocument {
  id: number;
  unit: number;
  name: string;
  appliesTo: string;
  required: boolean;
  active: boolean;
  notes: string;
}

export interface Document {
  id: number;
  unit: number;
  student: number;
  enrollment: number | null;
  documentType: string;
  displayName: string;
  fileName: string;
  mimeType: string;
  sizeBytes: number;
  version: number;
  status: string;
  receivedOn: string | null;
  returnedOn: string | null;
  notes: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface UniformRequest {
  id: number;
  unit: number;
  student: number;
  studentName: string;
  enrollment: number | null;
  item: string;
  size: string;
  quantity: number;
  status: string;
  stockItem: number | null;
  deliveredMovement: number | null;
  returnedMovement: number | null;
  requestedOn: string | null;
  deliveredOn: string | null;
  returnedOn: string | null;
  conditionOnReturn: string;
  notes: string;
  createdAt: string | null;
  updatedAt: string | null;
}

export interface DocumentInput {
  documentType: string;
  displayName: string;
  status: string;
  returnedOn?: string | null;
  notes?: string | null;
  enrollment?: number | null;
}

export async function requiredDocuments(db: Database, unit: number): Promise<RequiredDocument[]> {
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT id, unit, name, applies_to "appliesTo", required, active, notes
    FROM required_documents WHERE unit = ${unit} ORDER BY applies_to, name
  `);
  return rows.map(toRequiredDocument);
}

function toRequiredDocument(entry: Record<string, unknown>): RequiredDocument {
  return {
    id: Number(entry.id),
    unit: Number(entry.unit),
    name: String(entry.name ?? ''),
    appliesTo: String(entry.appliesTo ?? ''),
    required: Boolean(entry.required),
    active: Boolean(entry.active),
    notes: String(entry.notes ?? ''),
  };
}

async function createRequiredDocumentImpl(
  db: Database,
  unit: number,
  input: { name: string; appliesTo: string; required?: boolean; active?: boolean; notes?: string },
): Promise<RequiredDocument> {
  validateAppliesTo(input.appliesTo);
  const id = await scalar<number>(db, sql`
    INSERT INTO required_documents(unit, name, applies_to, required, active, notes)
    VALUES (${unit}, ${input.name.trim()}, ${input.appliesTo}, ${Boolean(input.required)}, ${Boolean(input.active)}, ${clean(input.notes)})
    RETURNING id
  `);
  return requireRequiredDocument(db, unit, Number(id));
}

async function updateRequiredDocumentImpl(
  db: Database,
  unit: number,
  id: number,
  input: { name: string; appliesTo: string; required?: boolean; active?: boolean; notes?: string },
): Promise<RequiredDocument> {
  await requireRequiredDocument(db, unit, id);
  validateAppliesTo(input.appliesTo);
  await db.execute(sql`
    UPDATE required_documents SET name = ${input.name.trim()}, applies_to = ${input.appliesTo},
      required = ${Boolean(input.required)}, active = ${Boolean(input.active)}, notes = ${clean(input.notes)}
    WHERE unit = ${unit} AND id = ${id}
  `);
  return requireRequiredDocument(db, unit, id);
}

async function requireRequiredDocument(db: Database, unit: number, id: number): Promise<RequiredDocument> {
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT id, unit, name, applies_to "appliesTo", required, active, notes FROM required_documents WHERE unit = ${unit} AND id = ${id}
  `);
  if (!found) throw new NotFoundError('Tipo de documento não encontrado.');
  return toRequiredDocument(found);
}

export interface Expectation {
  requirement: number;
  status: string;
  notes: string;
}

export async function expectationsOverview(db: Database, unit: number) {
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT student, requirement, status FROM student_document_expectations WHERE unit = ${unit}
  `);
  return rows.map((entry) => ({
    student: Number(entry.student),
    requirement: Number(entry.requirement),
    status: String(entry.status),
  }));
}

export async function expectations(db: Database, unit: number, student: number): Promise<Expectation[]> {
  await requireStudent(db, unit, student);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT requirement, status, notes FROM student_document_expectations WHERE unit = ${unit} AND student = ${student}
  `);
  return rows.map((entry) => ({ requirement: Number(entry.requirement), status: String(entry.status ?? ''), notes: String(entry.notes ?? '') }));
}

async function saveExpectationImpl(
  db: Database,
  unit: number,
  student: number,
  input: { requirement: number; status: string; notes?: string },
): Promise<Expectation[]> {
  await requireStudent(db, unit, student);
  const required = await requiredDocuments(db, unit);
  if (!required.some((entry) => entry.id === input.requirement && entry.active)) throw new BusinessError('Exigência não encontrada nesta unidade.');
  if (!['Não entregue', 'Dispensado'].includes(input.status)) throw new BusinessError('Situação inválida. Escolha Não entregue ou Dispensado.');
  if (input.status === 'Dispensado' && clean(input.notes) === '') throw new BusinessError('Informe o motivo da dispensa.');
  await db.execute(sql`
    INSERT INTO student_document_expectations(unit, student, requirement, status, notes)
    VALUES (${unit}, ${student}, ${input.requirement}, ${input.status}, ${clean(input.notes)})
    ON CONFLICT (student, requirement) DO UPDATE SET status = excluded.status, notes = excluded.notes, updated_at = now()
  `);
  return expectations(db, unit, student);
}

export async function documents(db: Database, unit: number, student: number): Promise<Document[]> {
  await requireStudent(db, unit, student);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT id, unit, student, enrollment, document_type "documentType", display_name "displayName",
      file_name "fileName", mime_type "mimeType", size_bytes "sizeBytes", version, status,
      received_on "receivedOn", returned_on "returnedOn", notes, created_at "createdAt", updated_at "updatedAt"
    FROM student_documents WHERE unit = ${unit} AND student = ${student} ORDER BY updated_at DESC, id DESC
  `);
  return rows.map(toDocument);
}

export async function documentsOverview(db: Database, unit: number): Promise<Document[]> {
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT id, unit, student, enrollment, document_type "documentType", display_name "displayName",
      file_name "fileName", mime_type "mimeType", size_bytes "sizeBytes", version, status,
      received_on "receivedOn", returned_on "returnedOn", notes, created_at "createdAt", updated_at "updatedAt"
    FROM student_documents WHERE unit = ${unit} ORDER BY student, updated_at DESC, id DESC
  `);
  return rows.map(toDocument);
}

function toDocument(entry: Record<string, unknown>): Document {
  return {
    id: Number(entry.id),
    unit: Number(entry.unit),
    student: Number(entry.student),
    enrollment: entry.enrollment == null ? null : Number(entry.enrollment),
    documentType: String(entry.documentType ?? ''),
    displayName: String(entry.displayName ?? ''),
    fileName: String(entry.fileName ?? ''),
    mimeType: String(entry.mimeType ?? ''),
    sizeBytes: Number(entry.sizeBytes ?? 0),
    version: Number(entry.version ?? 1),
    status: String(entry.status ?? ''),
    receivedOn: dateOnly(entry.receivedOn),
    returnedOn: dateOnly(entry.returnedOn),
    notes: String(entry.notes ?? ''),
    createdAt: timestamp(entry.createdAt),
    updatedAt: timestamp(entry.updatedAt),
  };
}

async function uploadImpl(db: Database, unit: number, student: number, input: DocumentInput, file: File | null): Promise<Document> {
  await requireStudent(db, unit, student);
  validateDocument(input, file);
  const content = new Uint8Array(await file!.arrayBuffer());
  const id = await scalar<number>(db, sql`
    INSERT INTO student_documents(unit, student, enrollment, document_type, display_name, file_name,
      mime_type, size_bytes, content, status, returned_on, notes)
    VALUES (${unit}, ${student}, ${input.enrollment ?? null}, ${input.documentType.trim()}, ${input.displayName.trim()},
      ${safeFileName(file!.name)}, ${defaulted(file!.type, 'application/octet-stream')}, ${file!.size}, ${content},
      ${input.status}, ${input.returnedOn ?? null}, ${clean(input.notes)}) RETURNING id
  `);
  return requireDocument(db, unit, student, Number(id));
}

async function updateDocumentImpl(db: Database, unit: number, student: number, documentId: number, input: DocumentInput): Promise<Document> {
  const current = await requireDocument(db, unit, student, documentId);
  validateDocumentStatus(input.status);
  await db.execute(sql`
    UPDATE student_documents SET enrollment = ${input.enrollment == null ? current.enrollment : input.enrollment},
      document_type = ${input.documentType.trim()}, display_name = ${input.displayName.trim()}, status = ${input.status},
      returned_on = ${input.returnedOn == null ? current.returnedOn : input.returnedOn},
      notes = ${input.notes == null ? current.notes : clean(input.notes)}, updated_at = now()
    WHERE id = ${documentId} AND unit = ${unit} AND student = ${student}
  `);
  return requireDocument(db, unit, student, documentId);
}

async function replaceFileImpl(db: Database, unit: number, student: number, documentId: number, file: File | null): Promise<Document> {
  await requireDocument(db, unit, student, documentId);
  validateFile(file);
  await db.execute(sql`SELECT id FROM student_documents WHERE id = ${documentId} AND unit = ${unit} AND student = ${student} FOR UPDATE`);
  await db.execute(sql`
    INSERT INTO student_document_versions(document, version, file_name, mime_type, size_bytes, content)
    SELECT id, version, file_name, mime_type, size_bytes, content FROM student_documents WHERE id = ${documentId}
  `);
  const content = new Uint8Array(await file!.arrayBuffer());
  await db.execute(sql`
    UPDATE student_documents SET file_name = ${safeFileName(file!.name)}, mime_type = ${defaulted(file!.type, 'application/octet-stream')},
      size_bytes = ${file!.size}, content = ${content}, version = version + 1, updated_at = now()
    WHERE id = ${documentId} AND unit = ${unit} AND student = ${student}
  `);
  return requireDocument(db, unit, student, documentId);
}

export async function download(db: Database, unit: number, student: number, documentId: number): Promise<{ fileName: string; mimeType: string; content: Uint8Array }> {
  await requireDocument(db, unit, student, documentId);
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT file_name "fileName", mime_type "mimeType", content
    FROM student_documents WHERE id = ${documentId} AND unit = ${unit} AND student = ${student}
  `);
  if (!found) throw new NotFoundError('Documento do aluno não encontrado.');
  return { fileName: String(found.fileName ?? 'documento.bin'), mimeType: String(found.mimeType ?? 'application/octet-stream'), content: toBytes(found.content) };
}

export interface FileVersion {
  version: number;
  fileName: string;
  sizeBytes: number;
  archivedAt: string | null;
}

export async function versions(db: Database, unit: number, student: number, documentId: number): Promise<FileVersion[]> {
  await requireDocument(db, unit, student, documentId);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT version, file_name "fileName", size_bytes "sizeBytes", archived_at "archivedAt"
    FROM student_document_versions WHERE document = ${documentId} ORDER BY version DESC
  `);
  return rows.map((entry) => ({
    version: Number(entry.version),
    fileName: String(entry.fileName ?? ''),
    sizeBytes: Number(entry.sizeBytes ?? 0),
    archivedAt: timestamp(entry.archivedAt),
  }));
}

export async function downloadVersion(
  db: Database,
  unit: number,
  student: number,
  documentId: number,
  version: number,
): Promise<{ fileName: string; mimeType: string; content: Uint8Array }> {
  await requireDocument(db, unit, student, documentId);
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT file_name "fileName", mime_type "mimeType", content FROM student_document_versions
    WHERE document = ${documentId} AND version = ${version}
  `);
  if (!found) throw new NotFoundError('Versão não encontrada.');
  return { fileName: String(found.fileName ?? 'documento.bin'), mimeType: String(found.mimeType ?? 'application/octet-stream'), content: toBytes(found.content) };
}

async function requireDocument(db: Database, unit: number, student: number, id: number): Promise<Document> {
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT id, unit, student, enrollment, document_type "documentType", display_name "displayName",
      file_name "fileName", mime_type "mimeType", size_bytes "sizeBytes", version, status,
      received_on "receivedOn", returned_on "returnedOn", notes, created_at "createdAt", updated_at "updatedAt"
    FROM student_documents WHERE id = ${id} AND unit = ${unit} AND student = ${student}
  `);
  if (!found) throw new NotFoundError('Documento do aluno não encontrado.');
  return toDocument(found);
}

export async function uniforms(db: Database, unit: number, student: number | null): Promise<UniformRequest[]> {
  const filter = student == null ? sql`` : sql` AND u.student = ${student}`;
  if (student != null) await requireStudent(db, unit, student);
  const rows = await query<Record<string, unknown>>(db, sql`
    SELECT u.id, u.unit, u.student, p.name "studentName", u.enrollment, u.item, u.size, u.quantity, u.status,
      u.stock_item "stockItem", u.delivered_movement "deliveredMovement", u.returned_movement "returnedMovement",
      u.requested_on "requestedOn", u.delivered_on "deliveredOn", u.returned_on "returnedOn",
      u.condition_on_return "conditionOnReturn", u.notes, u.created_at "createdAt", u.updated_at "updatedAt"
    FROM uniform_requests u JOIN people p ON p.id = u.student WHERE u.unit = ${unit} ${filter}
    ORDER BY u.requested_on DESC, u.id DESC
  `);
  return rows.map(toUniform);
}

function toUniform(entry: Record<string, unknown>): UniformRequest {
  return {
    id: Number(entry.id),
    unit: Number(entry.unit),
    student: Number(entry.student),
    studentName: String(entry.studentName ?? ''),
    enrollment: entry.enrollment == null ? null : Number(entry.enrollment),
    item: String(entry.item ?? ''),
    size: String(entry.size ?? ''),
    quantity: Number(entry.quantity ?? 1),
    status: String(entry.status ?? ''),
    stockItem: entry.stockItem == null ? null : Number(entry.stockItem),
    deliveredMovement: entry.deliveredMovement == null ? null : Number(entry.deliveredMovement),
    returnedMovement: entry.returnedMovement == null ? null : Number(entry.returnedMovement),
    requestedOn: dateOnly(entry.requestedOn),
    deliveredOn: dateOnly(entry.deliveredOn),
    returnedOn: dateOnly(entry.returnedOn),
    conditionOnReturn: String(entry.conditionOnReturn ?? ''),
    notes: String(entry.notes ?? ''),
    createdAt: timestamp(entry.createdAt),
    updatedAt: timestamp(entry.updatedAt),
  };
}

async function deleteDocumentImpl(
  db: Database,
  unit: number,
  student: number,
  documentId: number,
): Promise<void> {
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT id FROM student_documents WHERE id = ${documentId} AND unit = ${unit} AND student = ${student} FOR UPDATE
  `);
  if (!found) throw new NotFoundError('Documento do aluno não encontrado.');
  await db.execute(sql`DELETE FROM student_document_versions WHERE document = ${documentId}`);
  await db.execute(sql`DELETE FROM student_documents WHERE id = ${documentId} AND unit = ${unit} AND student = ${student}`);
}

async function requestUniformImpl(
  db: Database,
  unit: number,
  student: number,
  input: { item: string; size: string; quantity: number; enrollment?: number | null; notes?: string; stockItem?: number | null },
): Promise<UniformRequest> {
  await requireStudent(db, unit, student);
  const stock = await stockItems(db, unit);
  const linked = input.stockItem != null
    ? stock.find((entry) => entry.id === input.stockItem)
    : stock.find((entry) => entry.name.trim().toLocaleLowerCase('pt-BR') === input.item.trim().toLocaleLowerCase('pt-BR'));
  if (!linked) throw new BusinessError('Material não encontrado no estoque desta unidade. Cadastre o material ou selecione outro item.');
  if (linked.audience !== 'Para alunos') throw new BusinessError('Somente materiais para alunos podem ser solicitados como uniforme. Ajuste a destinação do material.');
  const id = await scalar<number>(db, sql`
    INSERT INTO uniform_requests(unit, student, enrollment, item, size, quantity, notes, stock_item)
    VALUES (${unit}, ${student}, ${input.enrollment ?? null}, ${input.item.trim()}, ${input.size.trim()},
      ${input.quantity}, ${clean(input.notes)}, ${linked?.id ?? null}) RETURNING id
  `);
  if (linked) {
    const movement = await stockMove(db, unit, {
      item: linked.id,
      direction: 'Saída',
      quantity: input.quantity,
      note: `Uniforme: solicitação ${id}`,
      purpose: 'Distribuição',
      recipientType: 'Pessoa',
      person: student,
      recipientReference: '',
    });
    await db.execute(sql`UPDATE uniform_requests SET delivered_movement = ${movement.id} WHERE unit = ${unit} AND id = ${id}`);
  }
  return requireUniform(db, unit, Number(id));
}

async function updateUniformStatusImpl(
  db: Database,
  unit: number,
  id: number,
  input: { status: string; conditionOnReturn?: string; notes?: string },
): Promise<UniformRequest> {
  await db.execute(sql`SELECT id FROM uniform_requests WHERE unit = ${unit} AND id = ${id} FOR UPDATE`);
  const current = await requireUniform(db, unit, id);
  if (input.status === 'Entregue' && !['Solicitado', 'Separado'].includes(current.status)) {
    throw new BusinessError('Entrega já registrada ou solicitação indisponível. Atualize a página e verifique a situação.');
  }
  if (input.status === 'Devolvido' && current.status !== 'Entregue') {
    throw new BusinessError('Somente uniforme entregue pode ser devolvido. Verifique a situação da solicitação.');
  }
  if (current.stockItem != null && input.status === 'Entregue' && current.deliveredMovement == null) {
    const movement = await stockMove(db, unit, {
      item: current.stockItem,
      direction: 'Saída',
      quantity: current.quantity,
      note: `Uniforme: solicitação ${id}`,
      purpose: 'Distribuição',
      recipientType: 'Pessoa',
      person: current.student,
      recipientReference: '',
    });
    await db.execute(sql`UPDATE uniform_requests SET delivered_movement = ${movement.id} WHERE unit = ${unit} AND id = ${id}`);
  } else if (current.stockItem != null && input.status === 'Devolvido' && current.returnedMovement == null) {
    const movement = await stockMove(db, unit, {
      item: current.stockItem,
      direction: 'Entrada',
      quantity: current.quantity,
      note: `Uniforme: solicitação ${id}`,
      purpose: 'Movimento',
      recipientType: '',
      person: null,
      recipientReference: '',
    });
    await db.execute(sql`UPDATE uniform_requests SET returned_movement = ${movement.id} WHERE unit = ${unit} AND id = ${id}`);
  }
  if (!UNIFORM_STATUSES.includes(input.status)) throw new BusinessError('Situação de uniforme inválida. Escolha Solicitado, Separado, Entregue, Devolvido ou Cancelado.');
  const delivered = input.status === 'Entregue' ? new Date().toISOString().slice(0, 10) : current.deliveredOn;
  const returned = input.status === 'Devolvido' ? new Date().toISOString().slice(0, 10) : current.returnedOn;
  await db.execute(sql`
    UPDATE uniform_requests SET status = ${input.status}, delivered_on = ${delivered}, returned_on = ${returned},
      condition_on_return = ${clean(input.conditionOnReturn)},
      notes = ${clean(input.notes) === '' ? current.notes : clean(input.notes)}, updated_at = now()
    WHERE unit = ${unit} AND id = ${id}
  `);
  return requireUniform(db, unit, id);
}

async function deleteUniformImpl(db: Database, unit: number, id: number): Promise<void> {
  await db.execute(sql`SELECT id FROM uniform_requests WHERE unit = ${unit} AND id = ${id} FOR UPDATE`);
  const current = await requireUniform(db, unit, id);
  if (current.stockItem != null && current.deliveredMovement != null && current.returnedMovement == null) {
    await stockMove(db, unit, {
      item: current.stockItem,
      direction: 'Entrada',
      quantity: current.quantity,
      note: `Uniforme: exclusão da solicitação ${id}`,
      purpose: 'Movimento',
      recipientType: '',
      person: null,
      recipientReference: '',
    });
  }
  await db.execute(sql`DELETE FROM uniform_requests WHERE unit = ${unit} AND id = ${id}`);
}

async function swapUniformImpl(
  db: Database,
  unit: number,
  id: number,
  input: { item: string; size: string; quantity: number; stockItem?: number | null },
): Promise<UniformRequest> {
  await db.execute(sql`SELECT id FROM uniform_requests WHERE unit = ${unit} AND id = ${id} FOR UPDATE`);
  const current = await requireUniform(db, unit, id);
  if (['Devolvido', 'Cancelado'].includes(current.status)) throw new BusinessError('Não é possível alternar uma solicitação devolvida ou cancelada. Crie uma nova solicitação.');
  const stock = await stockItems(db, unit);
  const linked = input.stockItem != null
    ? stock.find((entry) => entry.id === input.stockItem)
    : stock.find((entry) => entry.name.trim().toLocaleLowerCase('pt-BR') === input.item.trim().toLocaleLowerCase('pt-BR'));
  if (!linked) throw new BusinessError('Material não encontrado no estoque desta unidade. Cadastre o material ou selecione outro item.');
  if (linked.audience !== 'Para alunos') throw new BusinessError('Somente materiais para alunos podem ser solicitados como uniforme. Ajuste a destinação do material.');
  if (current.stockItem != null && current.deliveredMovement != null) {
    await stockMove(db, unit, {
      item: current.stockItem,
      direction: 'Entrada',
      quantity: current.quantity,
      note: `Uniforme: alternância da solicitação ${id}`,
      purpose: 'Movimento',
      recipientType: '',
      person: null,
      recipientReference: '',
    });
  }
  let deliveredMovement: number | null = null;
  if (linked) {
    const movement = await stockMove(db, unit, {
      item: linked.id,
      direction: 'Saída',
      quantity: input.quantity,
      note: `Uniforme: alternância da solicitação ${id}`,
      purpose: 'Distribuição',
      recipientType: 'Pessoa',
      person: current.student,
      recipientReference: '',
    });
    deliveredMovement = movement.id;
  }
  await db.execute(sql`
    UPDATE uniform_requests SET item = ${input.item.trim()}, size = ${input.size.trim()}, quantity = ${input.quantity},
      stock_item = ${linked?.id ?? null}, delivered_movement = ${deliveredMovement}, updated_at = now()
    WHERE unit = ${unit} AND id = ${id}
  `);
  return requireUniform(db, unit, id);
}

async function requireUniform(db: Database, unit: number, id: number): Promise<UniformRequest> {
  const found = await row<Record<string, unknown>>(db, sql`
    SELECT u.id, u.unit, u.student, p.name "studentName", u.enrollment, u.item, u.size, u.quantity, u.status,
      u.stock_item "stockItem", u.delivered_movement "deliveredMovement", u.returned_movement "returnedMovement",
      u.requested_on "requestedOn", u.delivered_on "deliveredOn", u.returned_on "returnedOn",
      u.condition_on_return "conditionOnReturn", u.notes, u.created_at "createdAt", u.updated_at "updatedAt"
    FROM uniform_requests u JOIN people p ON p.id = u.student WHERE u.unit = ${unit} AND u.id = ${id}
  `);
  if (!found) throw new NotFoundError('Solicitação de uniforme não encontrada.');
  return toUniform(found);
}

function validateDocument(input: DocumentInput, file: File | null): void {
  validateDocumentStatus(input.status);
  validateFile(file);
}

function validateFile(file: File | null): void {
  if (!file || file.size === 0) throw new BusinessError('Selecione um arquivo.');
  if (file.size > MAX_FILE_SIZE) throw new BusinessError('O arquivo deve possuir no máximo 10 MB. Envie um arquivo menor.');
}

function validateDocumentStatus(status: string): void {
  if (!DOCUMENT_STATUSES.includes(status)) throw new BusinessError('Situação de documento inválida. Escolha Pendente, Entregue, Validado, Devolvido, Rejeitado ou Arquivado.');
}

function validateAppliesTo(value: string): void {
  if (!['Aluno', 'Responsável', 'Matrícula'].includes(value)) throw new BusinessError('Aplicação do documento inválida. Escolha Aluno, Responsável ou Matrícula.');
}

function toBytes(value: unknown): Uint8Array {
  if (value instanceof Uint8Array) return value;
  if (value instanceof ArrayBuffer) return new Uint8Array(value);
  return new Uint8Array();
}

export const createRequiredDocument = withTransaction(createRequiredDocumentImpl);
export const updateRequiredDocument = withTransaction(updateRequiredDocumentImpl);
export const saveExpectation = withTransaction(saveExpectationImpl);
export const upload = withTransaction(uploadImpl);
export const updateDocument = withTransaction(updateDocumentImpl);
export const replaceFile = withTransaction(replaceFileImpl);
export const deleteDocument = withTransaction(deleteDocumentImpl);
export const requestUniform = withTransaction(requestUniformImpl);
export const deleteUniform = withTransaction(deleteUniformImpl);
export const swapUniform = withTransaction(swapUniformImpl);
export const updateUniformStatus = withTransaction(updateUniformStatusImpl);
