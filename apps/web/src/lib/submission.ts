// Regras puras do dialog de entrega (design.md §12).
import type { SubmissionFormResponse } from '@faculdoug/core';

/** Teto do servidor local para o upload (§12): `min(maxBytes, 100 MB)`. */
export const MAX_UPLOAD_BYTES = 100 * 1024 * 1024;
export const uploadLimit = (maxBytes: number) => (maxBytes > 0 ? Math.min(maxBytes, MAX_UPLOAD_BYTES) : MAX_UPLOAD_BYTES);

/** Tipo aceito: o nome termina com a extensão, sem diferenciar maiúsculas (filetypes_util.php). */
const matchesType = (name: string, types: string[]) => types.some((t) => name.toLowerCase().endsWith(t.toLowerCase()));

const num = (n: number) => (Number.isInteger(n) ? String(n) : n.toFixed(1).replace('.', ','));

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} bytes`;
  if (bytes < 1024 * 1024) return `${num(Math.round((bytes / 1024) * 10) / 10)} KB`;
  return `${num(Math.round((bytes / (1024 * 1024)) * 10) / 10)} MB`;
}

export const acceptedLabel = (types: string[]) => (types.length === 0 ? 'Qualquer tipo de arquivo' : types.join(', '));

/** Bloqueio no passo Escolher, ou `null` quando o arquivo pode seguir para a revisão. */
export function choiceError(form: SubmissionFormResponse, file: { name: string; size: number }): string | null {
  if (form.acceptedTypes.length > 0 && !matchesType(file.name, form.acceptedTypes)) return 'Tipo de arquivo não aceito nesta tarefa.';
  const limit = uploadLimit(form.maxBytes);
  if (file.size > limit) return `O arquivo passa do tamanho máximo de ${formatBytes(limit)}.`;
  if (form.maxFiles > 1 && form.existingFiles.length >= form.maxFiles && !form.existingFiles.includes(file.name)) {
    return `A tarefa já tem o máximo de ${form.maxFiles} arquivos. Remova um no Moodle antes de enviar.`;
  }
  return null;
}

/** Aviso do passo Revisar sobre o rascunho (§12). */
export function replaceWarning(form: SubmissionFormResponse, name: string): string | null {
  if (form.existingFiles.length === 0) return null;
  if (form.maxFiles === 1) return 'O arquivo atual no Moodle será substituído.';
  if (form.existingFiles.includes(name)) return `O arquivo "${name}" no Moodle será substituído.`;
  return 'O arquivo será adicionado aos que já estão no Moodle.';
}

const STEP_LABEL: Record<string, string> = {
  validate: 'validação',
  delete: 'remoção do arquivo anterior',
  upload: 'upload',
  save: 'salvar',
  verify: 'verificação',
  submit: 'envio para avaliação',
};

/** Mensagem de erro do envio, com o passo em que falhou (§16). */
export function errorMessage(code: string | null, step: string | null): string {
  const where = step && STEP_LABEL[step] ? ` (passo: ${STEP_LABEL[step]})` : '';
  switch (code) {
    case 'not_persisted':
      return `O Moodle não listou o arquivo depois de salvar (not_persisted)${where}. Nada foi reenviado; confira na página da tarefa.`;
    case 'upload_failed':
      return `O Moodle recusou o arquivo${where}. Nada foi reenviado.`;
    case 'not_submitted':
      return `O Moodle não confirmou o envio para avaliação (not_submitted)${where}. Confira na página da tarefa.`;
    case 'invalid_file':
      return 'Tipo de arquivo não aceito nesta tarefa.';
    case 'file_too_large':
      return 'O arquivo passa do tamanho máximo desta tarefa.';
    case 'too_many_files':
      return 'A tarefa já tem o máximo de arquivos. Remova um no Moodle antes de enviar.';
    case 'statement_required':
      return 'Marque a declaração para enviar.';
    case 'moodle_unreachable':
      return `Não consegui falar com o Moodle${where}. Nada foi reenviado.`;
    default:
      return where ? `Não consegui concluir o envio${where}. Nada foi reenviado.` : 'Não consegui concluir o envio. Nada foi reenviado.';
  }
}
