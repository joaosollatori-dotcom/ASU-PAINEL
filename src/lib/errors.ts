const RESOLUTION_HINTS: Record<number, string> = {
  400: 'Revise os dados informados e tente novamente.',
  401: 'Entre novamente no sistema.',
  403: 'Solicite acesso ao administrador da unidade.',
  404: 'Atualize a página e selecione um registro existente.',
  409: 'Revise os campos informados e tente novamente.',
  413: 'Envie um arquivo menor.',
  422: 'Corrija o valor indicado e tente novamente.',
  500: 'Tente novamente; se o problema persistir, avise o suporte.',
};

const ACTION_HINT = /\b(selecione|informe|preencha|escolha|envie|remova|marque|atualize|solicite|use|aguarde|defira|matricule|cadastre|verifique|revise|aplique|tente|abra|corrija|reduza|aumente|ajuste|desfaça|exclua|ative|desative|defina|digite|localize|complete|aprove|devolva|inicie|encaminhe|confira|repita|reenvie|saia|volte|feche|salve|conclua|finalize|cancele|reabra|recarregue|descreva|justifique|identifique|regularize|transfira|arquive|crie|consulte|peça|evite|mantenha|prefira|faça|acesse|reconecte)\b/i;

export function withResolution(message: string, status: number): string {
  const text = message.trim();
  if (!text) return RESOLUTION_HINTS[status] ?? RESOLUTION_HINTS[400];
  if (ACTION_HINT.test(text)) return text;
  return `${text} ${RESOLUTION_HINTS[status] ?? RESOLUTION_HINTS[400]}`;
}

export class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly details: Record<string, unknown> = {},
  ) {
    super(withResolution(message, status));
    this.name = new.target.name;
  }
}

export class ValidationError extends HttpError {
  constructor(details: Record<string, string>, message = 'Revise os dados informados.') {
    super(
      400,
      message,
      Object.fromEntries(Object.entries(details).map(([field, detail]) => [field, withResolution(detail, 400)])),
    );
  }
}

export class UnauthorizedError extends HttpError {
  constructor(message = 'Autenticação necessária.') {
    super(401, message);
  }
}

export class AccessDeniedError extends HttpError {
  constructor(message = 'Você não tem permissão para esta ação.') {
    super(403, message);
  }
}

export class NotFoundError extends HttpError {
  constructor(message = 'Registro não encontrado.') {
    super(404, message);
  }
}

export class BusinessError extends HttpError {
  constructor(message: string) {
    super(422, message);
  }
}

export class PayloadTooLargeError extends HttpError {
  constructor(message = 'O arquivo deve possuir no máximo 10 MB.') {
    super(413, message);
  }
}

export class ConflictError extends HttpError {
  constructor(message = 'Já existe um registro com estes dados ou alguma informação relacionada é inválida.') {
    super(409, message);
  }
}

export interface DatabaseErrorInfo {
  code?: string;
  message?: string;
  constraint?: string;
}

export function unwrapDatabaseError(error: unknown): DatabaseErrorInfo {
  const info: DatabaseErrorInfo = { code: '', message: '', constraint: '' };
  let current: unknown = error;
  for (let depth = 0; depth < 5 && current; depth += 1) {
    const candidate = current as { code?: unknown; message?: unknown; constraint?: unknown; cause?: unknown };
    if (typeof candidate.code === 'string') {
      if (!info.code) info.code = candidate.code;
      info.message = typeof candidate.message === 'string' ? candidate.message : '';
    } else if (!info.message && typeof candidate.message === 'string') {
      info.message = candidate.message;
    }
    if (!info.constraint && typeof candidate.constraint === 'string') info.constraint = candidate.constraint;
    if (!info.constraint && info.message) {
      const match = info.message.match(/constraint\s+"([^"]+)"/i);
      if (match) info.constraint = match[1];
    }
    if (info.code && info.constraint) break;
    current = candidate.cause;
  }
  return info.code ? info : {};
}

export const CHECK_CONSTRAINT_MESSAGES: Record<string, string> = {
  access_invitations_status_check: 'A situação do convite deve ser Pendente de aprovação, Aprovado, Enviado, Aceito, Expirado ou Cancelado.',
  access_profiles_scope_check: 'O escopo do perfil deve ser Rede, Unidade, Turma ou Próprio.',
  access_requests_status_check: 'A situação da solicitação de acesso deve ser Pendente, Aprovada ou Rejeitada.',
  app_users_status_check: 'A situação do usuário deve ser Pendente, Ativo, Suspenso ou Desativado.',
  application_documents_check: 'Para dispensar um documento, informe o motivo e não envie arquivo; nos demais casos, anexe o arquivo.',
  application_documents_status_check: 'A situação do documento deve ser Entregue, Validado ou Dispensado.',
  book_loans_check: 'A data de devolução não pode ser anterior à data do empréstimo.',
  class_schedules_weekday_check: 'O dia da semana deve estar entre 1 (segunda) e 7 (domingo).',
  classes_capacity_check: 'A capacidade da turma deve ser maior que zero.',
  classes_evaluation_mode_check: 'Informe pelo menos uma forma de acompanhamento da turma.',
  classroom_occurrences_severity_check: 'A gravidade da ocorrência deve ser Baixa, Média ou Alta.',
  diary_entries_attendance_check: 'A presença deve ser P (presente) ou F (falta).',
  diary_entries_grade_check: 'A nota deve estar entre 0 e 10.',
  enrollment_applications_kind_check: 'O tipo da inscrição deve ser Nova matrícula ou Rematrícula.',
  enrollment_applications_status_check: 'A situação da inscrição deve ser Recebida, Em análise, Deferida, Indeferida, Convertida ou Cancelada.',
  enrollment_events_check: 'O evento de matrícula precisa estar vinculado a uma matrícula ou a uma inscrição.',
  enrollment_phases_phase_type_check: 'O tipo da fase deve ser Cadastro, Documentos, Análise, Financeiro, Enturmação ou Conclusão.',
  enrollment_phases_position_check: 'A ordem da fase deve estar entre 1 e 99.',
  enrollments_document_status_check: 'A situação dos documentos deve ser Pendente, Incompleto, Completo ou Validado.',
  enrollments_financial_status_check: 'A situação financeira deve ser Não informado, Pendente, Aprovado ou Isento.',
  feature_catalog_code_check: 'O código da funcionalidade deve seguir o formato ASU-000.',
  feature_catalog_delivery_status_check: 'A situação de entrega deve ser Planejado, Em andamento, Entregue ou Bloqueado.',
  guardians_priority_check: 'A prioridade do responsável deve estar entre 1 e 99.',
  lesson_material_files_size_bytes_check: 'O arquivo do material deve ter tamanho maior que zero.',
  lesson_plan_attachments_size_bytes_check: 'O anexo do planejamento deve ter tamanho maior que zero.',
  lesson_plan_reviews_action_check: 'A ação de revisão deve ser Enviar, Iniciar análise, Aprovar, Devolver ou Comentar.',
  lesson_plans_level_check: 'O nível do planejamento deve ser Anual, Período, Mensal, Semanal ou Aula.',
  lesson_plans_status_check: 'A situação do planejamento deve ser Rascunho, Enviado, Em análise, Aprovado, Devolvido ou Arquivado.',
  permission_scopes_code_check: 'O código do escopo deve ser OWN, CLASS, UNIT ou NETWORK.',
  person_roles_role_check: 'O papel da pessoa deve ser Aluno, Responsável, Professor, Voluntário, Funcionário, Fornecedor ou Outro.',
  reenrollment_invitations_channel_check: 'O canal do convite deve ser Link, E-mail ou WhatsApp.',
  reenrollment_invitations_status_check: 'A situação do convite deve ser Criado, Enviado, Aceito, Expirado ou Cancelado.',
  required_documents_applies_to_check: 'O documento deve ser aplicável a Aluno, Responsável ou Matrícula.',
  roles_scope_check: 'O escopo do papel deve ser Rede ou Unidade.',
  scheduled_lessons_status_check: 'A situação da aula programada deve ser Planejada, Realizada ou Cancelada.',
  stock_items_variations_array: 'As variações devem ser uma lista com no máximo 50 itens.',
  stock_movements_delta_check: 'A quantidade da movimentação deve ser diferente de zero.',
  student_document_expectations_status_check: 'A situação da pendência deve ser Não entregue ou Dispensado.',
  student_documents_size_bytes_check: 'O arquivo do documento deve ter entre 1 byte e 10 MB.',
  student_documents_status_check: 'A situação do documento deve ser Pendente, Entregue, Validado, Devolvido, Rejeitado ou Arquivado.',
  student_documents_version_check: 'A versão do documento deve ser maior que zero.',
  student_profiles_rg_state_check: 'A UF do RG deve ter duas letras maiúsculas ou ficar vazia.',
  student_profiles_state_check: 'A UF do endereço deve ter duas letras maiúsculas ou ficar vazia.',
  subjects_evaluation_mode_check: 'Informe pelo menos uma forma de acompanhamento da matéria.',
  uniform_requests_quantity_check: 'A quantidade solicitada deve estar entre 1 e 20.',
  uniform_requests_status_check: 'A situação da solicitação deve ser Solicitado, Separado, Entregue, Devolvido ou Cancelado.',
  unit_events_status_check: 'A situação do evento deve ser Planejado, Em andamento, Concluído ou Cancelado.',
  unit_gallery_media_type_check: 'O tipo da mídia deve ser Imagem ou Vídeo.',
  user_access_scope_check: 'O escopo do acesso deve ser OWN, CLASS, UNIT ou NETWORK.',
  user_permission_overrides_effect_check: 'O efeito da permissão deve ser GRANT (conceder) ou DENY (negar).',
  user_permission_overrides_scope_check: 'O escopo da permissão deve ser OWN, CLASS, UNIT, NETWORK ou vazio.',
  years_min_attendance_check: 'A frequência mínima deve estar entre 0 e 100.',
  years_min_grade_check: 'A média mínima deve estar entre 0 e 10.',
};

export function checkConstraintMessage(constraint?: string): string {
  if (constraint && CHECK_CONSTRAINT_MESSAGES[constraint]) return CHECK_CONSTRAINT_MESSAGES[constraint];
  return constraint
    ? `O valor informado não atende à regra de validação “${constraint.replaceAll('_', ' ')}”. Revise os campos do cadastro.`
    : 'Um valor informado não atende às regras do cadastro.';
}
